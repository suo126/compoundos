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
  evaluateDailyPillars,
  getAppSettings,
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
  started_at: z.string().max(64).optional(),
  completed_at: z.string().max(64).optional(),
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

async function computeProjectedPomodoroAllCompleted(
  supabase: NonNullable<ReturnType<typeof getSupabaseClient>>,
  targetDate: string,
  incomingPillar: string,
  incomingMinutes: number,
): Promise<{
  allCompleted: boolean;
  pillarTodayMinutes: number;
  previousShieldRemaining: number | null;
}> {
  const [settings, sessionsRes, logsRes, statsRes] = await Promise.all([
    getAppSettings(supabase),
    supabase
      .from('focus_sessions')
      .select('pillar, duration_minutes, created_at')
      .gte('created_at', `${addDaysToDateString(targetDate, -1)}T00:00:00.000Z`)
      .lt('created_at', `${addDaysToDateString(targetDate, 2)}T00:00:00.000Z`),
    supabase.from('daily_logs').select('pillar').eq('log_date', targetDate),
    supabase
      .from('user_stats')
      .select('shield_remaining')
      .eq('id', 1)
      .maybeSingle<{ shield_remaining: number }>(),
  ]);

  const minutesByPillar: Record<DailyCorePillar, number> = {
    english: 0,
    coding: 0,
    reading: 0,
    fitness: 0,
  };
  const sessionsCountByPillar: Record<DailyCorePillar, number> = {
    english: 0,
    coding: 0,
    reading: 0,
    fitness: 0,
  };
  const logsCountByPillar: Record<DailyCorePillar, number> = {
    english: 0,
    coding: 0,
    reading: 0,
    fitness: 0,
  };

  for (const s of sessionsRes.data ?? []) {
    if (toLocalDateString(s.created_at) !== targetDate) continue;
    if (s.pillar in minutesByPillar) {
      const p = s.pillar as DailyCorePillar;
      minutesByPillar[p] += Number(s.duration_minutes) || 0;
      sessionsCountByPillar[p] += 1;
    }
  }
  for (const l of logsRes.data ?? []) {
    if (l.pillar in logsCountByPillar) {
      logsCountByPillar[l.pillar as DailyCorePillar] += 1;
    } else if (l.pillar === 'thinking') {
      logsCountByPillar.reading += 1;
    }
  }

  let pillarTodayMinutes = incomingMinutes;
  if (CORE_PILLAR_SET.has(incomingPillar)) {
    const p = incomingPillar as DailyCorePillar;
    minutesByPillar[p] += incomingMinutes;
    sessionsCountByPillar[p] += 1;
    pillarTodayMinutes = minutesByPillar[p];
  } else {
    pillarTodayMinutes =
      (await computePillarTodayMinutes(supabase, incomingPillar, targetDate)) + incomingMinutes;
  }

  const evaluation = evaluateDailyPillars(settings.daily_targets, {
    minutesByPillar,
    logsCountByPillar,
    sessionsCountByPillar,
  });

  const previousShieldRemaining =
    statsRes.data && typeof statsRes.data.shield_remaining === 'number'
      ? statsRes.data.shield_remaining
      : null;

  return {
    allCompleted: evaluation.allCompleted,
    pillarTodayMinutes,
    previousShieldRemaining,
  };
}

/**
 * POST /api/pomodoro — 番茄钟结算（单事务原子幂等 RPC，防多标签页竞态双记分）
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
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
  const headerIdempotencyKey = request.headers.get('idempotency-key')?.trim().slice(0, 128);
  const derivedBucket = Math.floor(completedDate.getTime() / IDEMPOTENT_DUPLICATE_WINDOW_MS);
  const idempotencyKey =
    headerIdempotencyKey || `pomo:${pillar}:${duration_minutes}:${derivedBucket}`;

  try {
    // 1) 优先通过单事务原子 RPC 结算（数据库级 UNIQUE(idempotency_key) 杜绝竞态双记分）
    const projected = await computeProjectedPomodoroAllCompleted(
      supabase,
      sessionLocalDate,
      pillar,
      duration_minutes,
    );

    const atomicRes = await supabase.rpc('pomodoro_session_and_xp_atomic', {
      p_idempotency_key: idempotencyKey,
      p_session_date: sessionLocalDate,
      p_pillar: pillar,
      p_duration_minutes: duration_minutes,
      p_base_xp: XP_REWARDS.POMODORO,
      p_created_at: completedIso,
      p_all_completed: projected.allCompleted,
      p_grand_slam_bonus: XP_REWARDS.GRAND_SLAM,
    });

    if (!atomicRes.error && atomicRes.data) {
      const row = (Array.isArray(atomicRes.data) ? atomicRes.data[0] : atomicRes.data) as
        | {
            is_duplicate: boolean;
            session_id: string;
            pillar: FocusSessionRecord['pillar'];
            duration_minutes: number;
            xp_earned: number;
            created_at: string;
            total_xp: number;
            shield_remaining?: number;
            grand_slam_triggered?: boolean;
            total_xp_awarded: number;
          }
        | undefined;

      if (row && row.session_id) {
        const sessionObj: FocusSessionRecord = {
          id: row.session_id,
          pillar: row.pillar,
          duration_minutes: Number(row.duration_minutes) || duration_minutes,
          xp_earned: Number(row.xp_earned) || XP_REWARDS.POMODORO,
          created_at: row.created_at,
        };
        const totalXp = Number(row.total_xp) || 0;
        const levelInfo = calculateLevelInfo(totalXp);
        const shieldRemaining =
          typeof row.shield_remaining === 'number'
            ? row.shield_remaining
            : (projected.previousShieldRemaining ?? 0);
        const pillarTodayMinutes = row.is_duplicate
          ? await computePillarTodayMinutes(supabase, pillar, sessionLocalDate)
          : projected.pillarTodayMinutes;

        if (row.is_duplicate) {
          return NextResponse.json<PomodoroResponse>(
            {
              ok: true,
              session: sessionObj,
              xp_earned: Number(sessionObj.xp_earned) || XP_REWARDS.POMODORO,
              total_xp: totalXp,
              level: levelInfo.level,
              previous_level: levelInfo.level,
              level_up: false,
              grand_slam_triggered: false,
              shield_consumed: false,
              shield_remaining: shieldRemaining,
              pillar_today_minutes: pillarTodayMinutes,
            },
            { headers: { 'X-Idempotent-Replay': 'true' } },
          );
        }

        const xpAwarded = Number(row.total_xp_awarded) || XP_REWARDS.POMODORO;
        const grandSlamTriggered = Boolean(row.grand_slam_triggered);
        const shieldConsumed =
          grandSlamTriggered &&
          projected.previousShieldRemaining !== null &&
          projected.previousShieldRemaining > 0 &&
          shieldRemaining === projected.previousShieldRemaining - 1;
        const previousTotalXp = Math.max(0, totalXp - xpAwarded);
        const previousLevel = calculateLevelInfo(previousTotalXp).level;
        const levelUp = levelInfo.level > previousLevel;

        return NextResponse.json<PomodoroResponse>({
          ok: true,
          session: sessionObj,
          xp_earned: xpAwarded,
          total_xp: totalXp,
          level: levelInfo.level,
          previous_level: previousLevel,
          level_up: levelUp,
          grand_slam_triggered: grandSlamTriggered,
          shield_consumed: shieldConsumed,
          shield_remaining: shieldRemaining,
          pillar_today_minutes: pillarTodayMinutes,
        });
      }
    } else if (
      atomicRes.error &&
      atomicRes.error.code !== '42883' &&
      atomicRes.error.code !== 'PGRST202'
    ) {
      throw new Error(`原子番茄钟 RPC 失败: ${atomicRes.error.message}`);
    }

    // 2) 降级路径（尚未执行 migration_v6 时保留原逻辑并增加失败回滚补偿）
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

      return NextResponse.json<PomodoroResponse>(
        {
          ok: true,
          session: existingSession,
          xp_earned: Number(existingSession.xp_earned) || XP_REWARDS.POMODORO,
          total_xp: stats.total_xp,
          level: levelInfo.level,
          previous_level: levelInfo.level,
          level_up: false,
          grand_slam_triggered: false,
          shield_consumed: false,
          shield_remaining: stats.shield_remaining,
          pillar_today_minutes: pillarTodayMinutes,
        },
        { headers: { 'X-Idempotent-Replay': 'true' } },
      );
    }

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

    let stats;
    let totalXpAwarded: number = XP_REWARDS.POMODORO;
    let grandSlamTriggered = false;
    let shieldConsumed = false;
    let pillarMinutes: Record<DailyCorePillar, number>;
    try {
      const xpRes = await applyXpAndCheckGrandSlam(
        supabase,
        sessionLocalDate,
        XP_REWARDS.POMODORO,
      );
      stats = xpRes.stats;
      totalXpAwarded = xpRes.totalXpAwarded;
      grandSlamTriggered = xpRes.grandSlamTriggered;
      shieldConsumed = xpRes.shieldConsumed;
      pillarMinutes = xpRes.pillarMinutes;
    } catch (xpErr) {
      await supabase.from('focus_sessions').delete().eq('id', session.id);
      throw xpErr;
    }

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

    const pillarTodayMinutes = CORE_PILLAR_SET.has(pillar)
      ? pillarMinutes[pillar as DailyCorePillar]
      : await computePillarTodayMinutes(supabase, pillar, sessionLocalDate);

    const levelInfo = calculateLevelInfo(stats.total_xp);
    const previousTotalXp = Math.max(0, stats.total_xp - totalXpAwarded);
    const previousLevel = calculateLevelInfo(previousTotalXp).level;
    const levelUp = levelInfo.level > previousLevel;

    return NextResponse.json<PomodoroResponse>({
      ok: true,
      session: finalSession,
      xp_earned: totalXpAwarded,
      total_xp: stats.total_xp,
      level: levelInfo.level,
      previous_level: previousLevel,
      level_up: levelUp,
      grand_slam_triggered: grandSlamTriggered,
      shield_consumed: shieldConsumed,
      shield_remaining: stats.shield_remaining,
      pillar_today_minutes: pillarTodayMinutes,
    });
  } catch (err) {
    console.error('[pomodoro] internal error:', err);
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '番茄钟提交失败，请稍后重试', code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
