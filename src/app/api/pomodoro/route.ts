import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  DAILY_CORE_PILLARS,
  type ApiErrorResponse,
  type DailyCorePillar,
  type FocusSessionRecord,
  type PomodoroResponse,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  XP_REWARDS,
  addDaysToDateString,
  applyXpAndCheckGrandSlam,
  calculateLevelInfo,
  getSupabaseClient,
  getTodayDateString,
  supabaseNotConfiguredResponse,
  toLocalDateString,
} from '@/lib/supabase';

const pomodoroBodySchema = z.object({
  pillar: z.enum(['english', 'coding', 'reading', 'thinking', 'fitness'], {
    error: 'pillar 必须是 english | coding | reading | thinking | fitness 之一',
  }),
  duration_minutes: z
    .number({ error: 'duration_minutes 必须是正整数' })
    .int('duration_minutes 必须是整数')
    .min(1, '专注时长至少 1 分钟')
    .max(600, '单次专注时长不能超过 600 分钟'),
  started_at: z.string().optional(),
  completed_at: z.string().optional(),
});

const CORE_PILLAR_SET = new Set<string>(DAILY_CORE_PILLARS);

/**
 * POST /api/pomodoro — 番茄钟结算（服务端强制 +15 XP，触发全满贯额外 +50 XP 与连胜推进）
 */
export async function POST(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('记录番茄钟专注时长');
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '请求体必须是有效的 JSON 格式', code: 'INVALID_JSON' },
      { status: 400 },
    );
  }

  const parsed = pomodoroBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '番茄钟参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const { pillar, duration_minutes, completed_at } = parsed.data;
  const completedDate =
    completed_at && !Number.isNaN(Date.parse(completed_at))
      ? new Date(completed_at)
      : new Date();
  const completedIso = completedDate.toISOString();
  const sessionLocalDate = toLocalDateString(completedDate) || getTodayDateString();

  try {
    // 1) 写入 focus_sessions（XP 严格由服务端赋值，防前端作弊）
    const { data: session, error: insertError } = await supabase
      .from('focus_sessions')
      .insert({
        pillar,
        duration_minutes,
        xp_earned: XP_REWARDS.POMODORO,
        created_at: completedIso,
      })
      .select('id, pillar, duration_minutes, xp_earned, created_at')
      .single<FocusSessionRecord>();

    if (insertError || !session) {
      throw new Error(`写入 focus_sessions 失败: ${insertError?.message ?? '未知错误'}`);
    }

    // 2) 更新 user_stats（+15 XP，若本次完成触发四大支柱全满贯则追加 +50 XP 并推进连胜）
    const { stats, totalXpAwarded, pillarMinutes } = await applyXpAndCheckGrandSlam(
      supabase,
      sessionLocalDate,
      XP_REWARDS.POMODORO,
    );

    // 3) 计算该支柱今日累计专注分钟
    let pillarTodayMinutes = 0;
    if (CORE_PILLAR_SET.has(pillar)) {
      pillarTodayMinutes = pillarMinutes[pillar as DailyCorePillar];
    } else {
      const windowStartIso = `${addDaysToDateString(sessionLocalDate, -1)}T00:00:00.000Z`;
      const windowEndIso = `${addDaysToDateString(sessionLocalDate, 2)}T00:00:00.000Z`;
      const { data: thinkingSessions } = await supabase
        .from('focus_sessions')
        .select('duration_minutes, created_at')
        .eq('pillar', pillar)
        .gte('created_at', windowStartIso)
        .lt('created_at', windowEndIso);

      for (const row of thinkingSessions ?? []) {
        if (toLocalDateString(row.created_at) === sessionLocalDate) {
          pillarTodayMinutes += Number(row.duration_minutes) || 0;
        }
      }
    }

    const levelInfo = calculateLevelInfo(stats.total_xp);

    return NextResponse.json<PomodoroResponse>({
      ok: true,
      session,
      xp_earned: totalXpAwarded,
      total_xp: stats.total_xp,
      level: levelInfo.level,
      pillar_today_minutes: pillarTodayMinutes,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '番茄钟提交失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
