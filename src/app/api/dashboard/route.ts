import { NextResponse, type NextRequest } from 'next/server';
import {
  ALL_PILLARS,
  DAILY_CORE_PILLARS,
  DEFAULT_DAILY_TARGETS,
  DEFAULT_WORKBENCH_PREFERENCES,
  type ApiErrorResponse,
  type DailyCorePillar,
  type DashboardResponse,
  type HeatmapDay,
  type Pillar,
  type TodayLootReceipt,
  type UserStatsRecord,
  type WeeklyPillarDay,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { logApiError } from '@/lib/v2/api-log';
import {
  DEFAULT_ENGLISH_SITE_URL,
  addDaysToDateString,
  buildDashboardUserStats,
  evaluateDailyPillars,
  fetchAllRowsPaginated,
  getAppSettingsWithMeta,
  getAppTimeZone,
  getDateRangeStrings,
  getEmptyUserStats,
  getOrInitUserStats,
  getSupabaseClient,
  getTodayDateString,
  toLocalDateString,
  type DailyPillarMetrics,
} from '@/lib/supabase';

const CORE_PILLAR_SET = new Set<string>(DAILY_CORE_PILLARS);
const ALL_PILLAR_SET = new Set<string>(ALL_PILLARS);

interface DayBucket {
  totalMinutes: number;
  xpEarned: number;
  logsCount: number;
  thinkingLogsCount: number;
  pillarMinutesAll: Record<Pillar, number>;
  metrics: DailyPillarMetrics;
}

function createEmptyDayBucket(): DayBucket {
  return {
    totalMinutes: 0,
    xpEarned: 0,
    logsCount: 0,
    thinkingLogsCount: 0,
    pillarMinutesAll: {
      english: 0,
      coding: 0,
      reading: 0,
      thinking: 0,
      fitness: 0,
    },
    metrics: {
      minutesByPillar: { english: 0, coding: 0, reading: 0, fitness: 0 },
      logsCountByPillar: { english: 0, coding: 0, reading: 0, fitness: 0 },
      sessionsCountByPillar: { english: 0, coding: 0, reading: 0, fitness: 0 },
    },
  };
}

function computeHeatmapLevel(
  bucket: DayBucket,
  isPerfectDay: boolean,
): 0 | 1 | 2 | 3 | 4 {
  if (isPerfectDay) return 4;
  if (bucket.totalMinutes === 0 && bucket.logsCount === 0 && bucket.xpEarned === 0) {
    return 0;
  }
  if (bucket.totalMinutes >= 150 || bucket.logsCount >= 3) {
    return 3;
  }
  if (bucket.totalMinutes >= 60 || bucket.logsCount >= 2) {
    return 2;
  }
  return 1;
}

function buildEmptyDashboardResponse(today: string): DashboardResponse & {
  configured: boolean;
  warning: string;
} {
  const emptyEvaluation = evaluateDailyPillars(DEFAULT_DAILY_TARGETS, {
    minutesByPillar: { english: 0, coding: 0, reading: 0, fitness: 0 },
    logsCountByPillar: { english: 0, coding: 0, reading: 0, fitness: 0 },
    sessionsCountByPillar: { english: 0, coding: 0, reading: 0, fitness: 0 },
  });

  const heatmap90d: HeatmapDay[] = getDateRangeStrings(today, 90).map((date) => ({
    date,
    total_minutes: 0,
    xp_earned: 0,
    logs_count: 0,
    level: 0,
  }));

  const weeklyDistribution: WeeklyPillarDay[] = getDateRangeStrings(today, 7).map((date) => ({
    date,
    english: 0,
    coding: 0,
    reading: 0,
    thinking: 0,
    fitness: 0,
    total_minutes: 0,
  }));

  return {
    ok: true,
    date: today,
    pillars: emptyEvaluation.pillars,
    overall_progress_percent: 0,
    stats: getEmptyUserStats(today),
    today_loot: [],
    heatmap_90d: heatmap90d,
    weekly_pillar_distribution: weeklyDistribution,
    weekly_pillar_totals: {
      english: 0,
      coding: 0,
      reading: 0,
      thinking: 0,
      fitness: 0,
    },
    english_site_url: DEFAULT_ENGLISH_SITE_URL,
    pending_vocab_count: 0,
    timezone: getAppTimeZone(),
    preferences: DEFAULT_WORKBENCH_PREFERENCES,
    configured: false,
    warning: 'Supabase 环境变量尚未配置，当前返回空仪表盘结构供前端调试。',
  };
}

/**
 * GET /api/dashboard — 聚合返回今日进度、四大支柱状态、90 天热力图、近 7 天分布、今日战利品、英语站点与待练生词数
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const today = getTodayDateString();
  const supabase = getSupabaseClient();
  if (!supabase) {
    return NextResponse.json(buildEmptyDashboardResponse(today));
  }

  try {
    const startDate90 = addDaysToDateString(today, -89);
    // 给 focus_sessions 查询多留 1 天缓冲以兼容 UTC 与本地时区偏移
    const sessionsSinceIso = `${addDaysToDateString(startDate90, -1)}T00:00:00.000Z`;

    const [
      settingsMeta,
      userStatsRowRes,
      sessionsRes,
      logsRes,
      pendingVocabRes,
      dueCardsRes,
    ] = await Promise.all([
      getAppSettingsWithMeta(supabase),
      supabase
        .from('user_stats')
        .select('*')
        .eq('id', 1)
        .maybeSingle<UserStatsRecord>(),
      fetchAllRowsPaginated<{
        pillar: string;
        duration_minutes: number;
        xp_earned: number;
        created_at: string;
      }>(
        (from, to) =>
          supabase
            .from('focus_sessions')
            .select('pillar, duration_minutes, xp_earned, created_at')
            .gte('created_at', sessionsSinceIso)
            .order('created_at', { ascending: false })
            .range(from, to),
        { maxRows: 5000 },
      ),
      fetchAllRowsPaginated<{
        id: string;
        log_date: string;
        pillar: string;
        title: string;
        loot_summary: string;
        xp_earned: number;
        notion_url: string | null;
        doc_ref: string | null;
        created_at: string;
      }>(
        (from, to) =>
          supabase
            .from('daily_logs')
            .select(
              'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, created_at',
            )
            .gte('log_date', startDate90)
            .order('created_at', { ascending: false })
            .range(from, to),
        { maxRows: 5000 },
      ),
      supabase
        .from('vocab_queue')
        .select('id', { count: 'exact', head: true })
        .eq('practiced', false),
      supabase
        .from('vocab_cards')
        .select('id', { count: 'exact', head: true })
        .lte('next_review_date', today),
    ]);

    if (userStatsRowRes.error) {
      throw new Error(`读取 user_stats 失败: ${userStatsRowRes.error.message}`);
    }
    const settings = settingsMeta.settings;
    const userStats = await getOrInitUserStats(supabase, today, {
      prefetchedRow: userStatsRowRes.data,
      prefetchedLastRefillWeek: settingsMeta.shieldLastRefillWeek,
    });

    if (sessionsRes.error) {
      throw new Error(`查询 focus_sessions 失败: ${sessionsRes.error.message}`);
    }
    if (logsRes.error) {
      throw new Error(`查询 daily_logs 失败: ${logsRes.error.message}`);
    }

    const dates90 = getDateRangeStrings(today, 90);
    const dates7 = getDateRangeStrings(today, 7);

    const buckets = new Map<string, DayBucket>();
    for (const date of dates90) {
      buckets.set(date, createEmptyDayBucket());
    }

    // 聚合 90 天内番茄钟与专注记录
    for (const session of sessionsRes.rows) {
      const localDate = toLocalDateString(session.created_at);
      const bucket = buckets.get(localDate);
      if (!bucket) continue;

      const minutes = Number(session.duration_minutes) || 0;
      const xp = Number(session.xp_earned) || 0;
      bucket.totalMinutes += minutes;
      bucket.xpEarned += xp;

      if (ALL_PILLAR_SET.has(session.pillar)) {
        const p = session.pillar as Pillar;
        bucket.pillarMinutesAll[p] += minutes;
      }
      if (CORE_PILLAR_SET.has(session.pillar)) {
        const cp = session.pillar as DailyCorePillar;
        bucket.metrics.minutesByPillar[cp] += minutes;
        bucket.metrics.sessionsCountByPillar[cp] += 1;
      }
    }

    // 聚合 90 天内每日战利品与结账记录
    const todayLoot: TodayLootReceipt[] = [];
    for (const log of logsRes.rows) {
      const logDate = String(log.log_date).slice(0, 10);
      const bucket = buckets.get(logDate);
      if (bucket) {
        bucket.logsCount += 1;
        bucket.xpEarned += Number(log.xp_earned) || 0;
        if (CORE_PILLAR_SET.has(log.pillar)) {
          const cp = log.pillar as DailyCorePillar;
          bucket.metrics.logsCountByPillar[cp] += 1;
        } else if (log.pillar === 'thinking') {
          bucket.thinkingLogsCount += 1;
          // thinking 归并阅读口径以计入阅读支柱破冰，同时保留 thinkingLogsCount 细分
          bucket.metrics.logsCountByPillar.reading += 1;
        }
      }

      if (logDate === today) {
        todayLoot.push({
          id: log.id,
          log_date: logDate,
          pillar: log.pillar as Pillar,
          title: log.title,
          loot_summary: log.loot_summary,
          xp_earned: Number(log.xp_earned) || 0,
          notion_url: log.notion_url ?? null,
          doc_ref: log.doc_ref ?? null,
          created_at: log.created_at,
        });
      }
    }

    // 1) 今日四大支柱进度（应用防自欺规则）
    const todayBucket = buckets.get(today) ?? createEmptyDayBucket();
    const todayEval = evaluateDailyPillars(settings.daily_targets, todayBucket.metrics);

    // 2) 90 天热力图（含每日专注分钟、产出数、XP 与是否完美日）
    const heatmap90d: HeatmapDay[] = dates90.map((date) => {
      const bucket = buckets.get(date) ?? createEmptyDayBucket();
      const dayEval = evaluateDailyPillars(settings.daily_targets, bucket.metrics);
      const isPerfectDay = dayEval.allCompleted || date === userStats.last_perfect_date;
      return {
        date,
        total_minutes: bucket.totalMinutes,
        xp_earned: bucket.xpEarned,
        logs_count: bucket.logsCount,
        level: computeHeatmapLevel(bucket, isPerfectDay),
      };
    });

    // 3) 近 7 天支柱分布与累计汇总
    const weeklyTotals: Record<Pillar, number> = {
      english: 0,
      coding: 0,
      reading: 0,
      thinking: 0,
      fitness: 0,
    };

    const weeklyDistribution: WeeklyPillarDay[] = dates7.map((date) => {
      const bucket = buckets.get(date) ?? createEmptyDayBucket();
      const dayEval = evaluateDailyPillars(settings.daily_targets, bucket.metrics);
      const pm = bucket.pillarMinutesAll;
      weeklyTotals.english += pm.english;
      weeklyTotals.coding += pm.coding;
      weeklyTotals.reading += pm.reading;
      weeklyTotals.thinking += pm.thinking;
      weeklyTotals.fitness += pm.fitness;

      return {
        date,
        english: pm.english,
        coding: pm.coding,
        reading: pm.reading,
        thinking: pm.thinking,
        fitness: pm.fitness,
        total_minutes: bucket.totalMinutes,
        logs_by_pillar: {
          english: bucket.metrics.logsCountByPillar.english,
          coding: bucket.metrics.logsCountByPillar.coding,
          reading: bucket.metrics.logsCountByPillar.reading,
          thinking: bucket.thinkingLogsCount,
          fitness: bucket.metrics.logsCountByPillar.fitness,
        },
        completed_pillars: DAILY_CORE_PILLARS.filter(
          (cp) => dayEval.pillars[cp].completed,
        ),
      };
    });

    const v1PendingVocab = pendingVocabRes.error ? 0 : (pendingVocabRes.count ?? 0);
    const v2DueVocabCards = dueCardsRes.error ? 0 : (dueCardsRes.count ?? 0);

    const response: DashboardResponse = {
      ok: true,
      date: today,
      pillars: todayEval.pillars,
      overall_progress_percent: todayEval.overallProgressPercent,
      stats: buildDashboardUserStats(userStats, today),
      today_loot: todayLoot,
      heatmap_90d: heatmap90d,
      weekly_pillar_distribution: weeklyDistribution,
      weekly_pillar_totals: weeklyTotals,
      english_site_url: settings.english_site_url,
      pending_vocab_count: Math.max(v2DueVocabCards, v1PendingVocab),
      timezone: getAppTimeZone(),
      preferences: settings.preferences,
    };

    return NextResponse.json(response);
  } catch (err) {
    logApiError({
      route: 'GET /api/dashboard',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '加载仪表盘聚合数据失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
