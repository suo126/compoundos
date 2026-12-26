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
  getOrInitUserStats,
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
const IDEMPOTENT_DUPLICATE_WINDOW_MS = 10_000;

async function computePillarTodayMinutes(
  supabase: NonNullable<ReturnType<typeof getSupabaseClient>>,
  pillar: string,
  sessionLocalDate: string,
): Promise<number> {
  const windowStartIso = `${addDaysToDateString(sessionLocalDate, -1)}T00:00:00.000Z`;
  const windowEndIso = `${addDaysToDateString(sessionLocalDate, 2)}T00:00:00.000Z`;
  const { data: rows } = await supabase
    .from('focus_sessions')
    .select('duration_minutes, created_at')
    .eq('pillar', pillar)
    .gte('created_at', windowStartIso)
    .lt('created_at', windowEndIso);

  let total = 0;
  for (const row of rows ?? []) {
    if (toLocalDateString(row.created_at) === sessionLocalDate) {
      total += Number(row.duration_minutes) || 0;
    }
  }
  return total;
}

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
  const nowMs = Date.now();
  const maxFutureMs = nowMs + 5 * 60 * 1000;
  const minPastMs = nowMs - 30 * 24 * 60 * 60 * 1000;
  let completedDate =
    completed_at && !Number.isNaN(Date.parse(completed_at))
      ? new Date(completed_at)
      : new Date(nowMs);
  if (completedDate.getTime() > maxFutureMs || completedDate.getTime() < minPastMs) {
    completedDate = new Date(nowMs);
  }
  const completedIso = completedDate.toISOString();
  const sessionLocalDate = toLocalDateString(completedDate) || getTodayDateString();

  try {
    // 0) 幂等去重：拦截多标签页竞态或重试导致的重复写入（同支柱 + 同分钟 + ±10s 时间窗）
    const dedupStartIso = new Date(
      completedDate.getTime() - IDEMPOTENT_DUPLICATE_WINDOW_MS,
    ).toISOString();
    const dedupEndIso = new Date(
      completedDate.getTime() + IDEMPOTENT_DUPLICATE_WINDOW_MS,
    ).toISOString();

    const { data: duplicateRows, error: duplicateCheckError } = await supabase
      .from('focus_sessions')
      .select('id, pillar, duration_minutes, xp_earned, created_at')
      .eq('pillar', pillar)
      .eq('duration_minutes', duration_minutes)
      .gte('created_at', dedupStartIso)
      .lte('created_at', dedupEndIso)
      .order('created_at', { ascending: false })
      .limit(1);

    if (duplicateCheckError) {
      throw new Error(`检查重复 focus_sessions 失败: ${duplicateCheckError.message}`);
    }

    const existingSession = (duplicateRows?.[0] ?? null) as FocusSessionRecord | null;
    if (existingSession) {
      const [stats, pillarTodayMinutes] = await Promise.all([
        getOrInitUserStats(supabase, sessionLocalDate),
        computePillarTodayMinutes(supabase, pillar, sessionLocalDate),
      ]);
      const levelInfo = calculateLevelInfo(stats.total_xp);

      return NextResponse.json<PomodoroResponse>({
        ok: true,
        session: existingSession,
        xp_earned: Number(existingSession.xp_earned) || XP_REWARDS.POMODORO,
        total_xp: stats.total_xp,
        level: levelInfo.level,
        pillar_today_minutes: pillarTodayMinutes,
      });
    }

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

    // 2.5) 若触发全满贯追加 XP，回填 focus_sessions.xp_earned（与 /api/checkout 对齐）
    let finalSession: FocusSessionRecord = session;
    if (totalXpAwarded > XP_REWARDS.POMODORO) {
      const { data: updatedSession } = await supabase
        .from('focus_sessions')
        .update({ xp_earned: totalXpAwarded })
        .eq('id', session.id)
        .select('id, pillar, duration_minutes, xp_earned, created_at')
        .single<FocusSessionRecord>();

      finalSession = updatedSession ?? {
        ...session,
        xp_earned: totalXpAwarded,
      };
    }

    // 3) 计算该支柱今日累计专注分钟
    const pillarTodayMinutes = CORE_PILLAR_SET.has(pillar)
      ? pillarMinutes[pillar as DailyCorePillar]
      : await computePillarTodayMinutes(supabase, pillar, sessionLocalDate);

    const levelInfo = calculateLevelInfo(stats.total_xp);

    return NextResponse.json<PomodoroResponse>({
      ok: true,
      session: finalSession,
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
