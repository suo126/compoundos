import { NextResponse, type NextRequest } from 'next/server';
import type {
  ApiErrorResponse,
  DailyLogRecord,
  UserStatsRecord,
  WeeklyInsightsResponse,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { buildWeeklyReviewPrompt } from '@/lib/prompts';
import {
  addDaysToDateString,
  getAppSettingsWithMeta,
  getOrInitUserStats,
  getSupabaseClient,
  getTodayDateString,
} from '@/lib/supabase';
import {
  buildEmptyWeeklyInsights,
  computeWeeklyInsights,
  type WeeklyFitnessDailyInput,
  type WeeklySessionInput,
  type WeeklyVocabCardInput,
  type WeeklyWorkoutInput,
} from '@/lib/weekly-insights';

function safeRows<T>(res: { data: T[] | null; error: unknown }): T[] {
  return !res.error && Array.isArray(res.data) ? res.data : [];
}

/**
 * GET /api/insights/weekly — 14 天环比透视、四支柱强弱诊断、跨支柱里程碑与 Gemini 周复盘提示词
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const today = getTodayDateString();
  const supabase = getSupabaseClient();

  if (!supabase) {
    const emptyCore = buildEmptyWeeklyInsights(today);
    return NextResponse.json<WeeklyInsightsResponse>({
      ok: true,
      ...emptyCore,
      weekly_review_prompt: buildWeeklyReviewPrompt(emptyCore),
      configured: false,
      warning: 'Supabase 环境变量尚未配置，当前展示空周复盘快照。',
    });
  }

  try {
    const start14d = addDaysToDateString(today, -13);
    const start7d = addDaysToDateString(today, -6);
    const sessionsSinceIso = `${addDaysToDateString(start14d, -1)}T00:00:00.000Z`;

    const [
      settingsMeta,
      statsRowRes,
      sessionsRes,
      logsRes,
      workoutsRes,
      fitnessDailyRes,
      vocabCardsRes,
      milestonesRes,
      booksRes,
      inboxRes,
    ] = await Promise.all([
      getAppSettingsWithMeta(supabase),
      supabase
        .from('user_stats')
        .select('*')
        .eq('id', 1)
        .maybeSingle<UserStatsRecord>(),
      supabase
        .from('focus_sessions')
        .select('pillar, duration_minutes, xp_earned, created_at')
        .gte('created_at', sessionsSinceIso)
        .range(0, 4999),
      supabase
        .from('daily_logs')
        .select(
          'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, raw_payload, created_at',
        )
        .gte('log_date', start14d)
        .order('log_date', { ascending: false })
        .order('created_at', { ascending: false })
        .range(0, 1999),
      supabase
        .from('workout_logs')
        .select('log_date, exercise_name, weight_kg, reps, sets, is_pr')
        .gte('log_date', start7d)
        .range(0, 999),
      supabase
        .from('fitness_daily')
        .select('log_date, bodyweight_kg, protein_taken, creatine_taken')
        .gte('log_date', start7d)
        .order('log_date', { ascending: true }),
      supabase
        .from('vocab_cards')
        .select('stage, next_review_date')
        .range(0, 4999),
      supabase
        .from('coding_milestones')
        .select('status'),
      supabase
        .from('books')
        .select('status'),
      supabase
        .from('reading_inbox')
        .select('id', { count: 'exact', head: true })
        .eq('processed', false),
    ]);

    if (statsRowRes.error) {
      throw new Error(`读取 user_stats 失败: ${statsRowRes.error.message}`);
    }
    if (sessionsRes.error) {
      throw new Error(`查询 focus_sessions 失败: ${sessionsRes.error.message}`);
    }
    if (logsRes.error) {
      throw new Error(`查询 daily_logs 失败: ${logsRes.error.message}`);
    }

    const userStats = await getOrInitUserStats(supabase, today, {
      prefetchedRow: statsRowRes.data,
      prefetchedLastRefillWeek: settingsMeta.shieldLastRefillWeek,
    });

    const core = computeWeeklyInsights({
      today,
      dailyTargets: settingsMeta.settings.daily_targets,
      userStats,
      focusSessions: safeRows<WeeklySessionInput>(sessionsRes),
      dailyLogs: safeRows<DailyLogRecord>(logsRes),
      workoutLogs: safeRows<WeeklyWorkoutInput>(workoutsRes),
      fitnessDaily: safeRows<WeeklyFitnessDailyInput>(fitnessDailyRes),
      vocabCards: safeRows<WeeklyVocabCardInput>(vocabCardsRes),
      codingMilestones: safeRows<{ status: string }>(milestonesRes),
      books: safeRows<{ status: string }>(booksRes),
      inboxPendingCount: inboxRes.error ? 0 : (inboxRes.count ?? 0),
    });

    const optionalMissingWarning =
      workoutsRes.error ||
      fitnessDailyRes.error ||
      vocabCardsRes.error ||
      milestonesRes.error ||
      booksRes.error ||
      inboxRes.error
        ? '部分 V2 扩展数据表尚未初始化，已自动忽略并汇总核心复利数据。'
        : null;

    return NextResponse.json<WeeklyInsightsResponse>({
      ok: true,
      ...core,
      weekly_review_prompt: buildWeeklyReviewPrompt(core),
      configured: true,
      warning: optionalMissingWarning,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '生成周复盘洞察失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
