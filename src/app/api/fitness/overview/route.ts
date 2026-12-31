import { NextResponse, type NextRequest } from 'next/server';
import type { ApiErrorResponse, FitnessDaily, WorkoutLog, WorkoutSplitType } from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  addDaysToDateString,
  getDateRangeStrings,
  getSupabaseClient,
  getTodayDateString,
} from '@/lib/supabase';
import { logApiError } from '@/lib/v2/api-log';
import {
  aggregateMuscleLoadByDateWindow,
  calcEpley1RM,
  compareAttemptForPR,
  isWorkoutSplitType,
  normalizeExerciseKey,
  normalizeFitnessDailyRow,
  normalizeWorkoutLogRow,
  type BodyweightPoint,
  type ExerciseAttemptSnapshot,
  type ExerciseHistorySummary,
  type FitnessOverviewData,
  type RecentSplitDay,
} from '@/lib/fitness-meta';

function toAttemptSnapshot(log: WorkoutLog): ExerciseAttemptSnapshot {
  return {
    log_id: log.id,
    log_date: log.log_date,
    weight_kg: log.weight_kg,
    reps: log.reps,
    sets: log.sets,
    estimated_1rm: calcEpley1RM(log.weight_kg, log.reps),
    created_at: log.created_at,
  };
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205') return true;
  const msg = (error.message ?? '').toLowerCase();
  return msg.includes('does not exist') || msg.includes('could not find the table');
}

function buildEmptyOverview(today: string, warning?: string): FitnessOverviewData {
  const dates7 = getDateRangeStrings(today, 7);
  const startDate7 = dates7[0] ?? addDaysToDateString(today, -6);
  const startDate14 = addDaysToDateString(today, -13);
  return {
    ok: true,
    date: today,
    daily: null,
    recent_daily: [],
    today_logs: [],
    recent_logs: [],
    pr_records: [],
    exerciseHistoryMap: {},
    bodyweight_trend_30d: [],
    recent_splits_7d: dates7.map((date) => ({
      date,
      split_type: null,
      logs_count: 0,
      sets_count: 0,
      has_pr: false,
      protein_taken: false,
      creatine_taken: false,
      bodyweight_kg: null,
    })),
    muscle_load_7d: aggregateMuscleLoadByDateWindow([], startDate7, today),
    muscle_load_14d: aggregateMuscleLoadByDateWindow([], startDate14, today),
    latest_bodyweight_kg: null,
    bodyweight_delta_30d: null,
    configured: false,
    warning:
      warning ??
      'Supabase 环境变量尚未配置，当前处于本地演示模式（组间倒计时仍可正常使用）。',
  };
}

/**
 * GET /api/fitness/overview
 * 返回今日 fitness_daily、今日 workout_logs、全历史动作 exerciseHistoryMap（上次与最佳 PR）、
 * 近 30 天体重趋势数组及近 7 天训练分化记录。
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const today = getTodayDateString();
  const supabase = getSupabaseClient();
  if (!supabase) {
    return NextResponse.json<FitnessOverviewData>(buildEmptyOverview(today));
  }

  try {
    const startDate30 = addDaysToDateString(today, -29);
    const dates7 = getDateRangeStrings(today, 7);

    const [dailyRes, logsRes] = await Promise.all([
      supabase
        .from('fitness_daily')
        .select('log_date, bodyweight_kg, protein_taken, creatine_taken, split_type, updated_at')
        .gte('log_date', startDate30)
        .order('log_date', { ascending: true }),
      supabase
        .from('workout_logs')
        .select(
          'id, log_date, split_type, exercise_name, weight_kg, reps, sets, is_pr, notes, created_at',
        )
        .order('log_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(2000),
    ]);

    const missingWarnings: string[] = [];
    if (dailyRes.error) {
      if (isMissingTableError(dailyRes.error)) {
        missingWarnings.push('fitness_daily 表尚未初始化');
      } else {
        throw new Error(`查询 fitness_daily 失败: ${dailyRes.error.message}`);
      }
    }
    if (logsRes.error) {
      if (isMissingTableError(logsRes.error)) {
        missingWarnings.push('workout_logs 表尚未初始化');
      } else {
        throw new Error(`查询 workout_logs 失败: ${logsRes.error.message}`);
      }
    }

    if (missingWarnings.length > 0) {
      return NextResponse.json<FitnessOverviewData>({
        ...buildEmptyOverview(
          today,
          `${missingWarnings.join('、')}，请先在 Supabase SQL Editor 执行 supabase/migration_v2.sql（组间倒计时仍可正常使用）。`,
        ),
        configured: true,
      });
    }

    const recentDailyAsc: FitnessDaily[] = (dailyRes.data ?? []).map((row) =>
      normalizeFitnessDailyRow(row as Record<string, unknown>),
    );
    const recentDailyDesc = [...recentDailyAsc].reverse();

    const dailyByDate = new Map<string, FitnessDaily>();
    for (const row of recentDailyAsc) {
      dailyByDate.set(row.log_date, row);
    }
    const todayDaily = dailyByDate.get(today) ?? null;

    const allLogs: WorkoutLog[] = (logsRes.data ?? []).map((row) =>
      normalizeWorkoutLogRow(row as Record<string, unknown>),
    );

    const todayLogs: WorkoutLog[] = [];
    const logsByDate = new Map<string, WorkoutLog[]>();

    // Build exerciseHistoryMap & per-exercise best PR WorkoutLog
    const exerciseHistoryMap: Record<string, ExerciseHistorySummary> = {};
    const bestPrLogByExercise = new Map<string, WorkoutLog>();

    for (const log of allLogs) {
      if (log.log_date === today) {
        todayLogs.push(log);
      }

      const existingDayLogs = logsByDate.get(log.log_date);
      if (existingDayLogs) {
        existingDayLogs.push(log);
      } else {
        logsByDate.set(log.log_date, [log]);
      }

      const key = normalizeExerciseKey(log.exercise_name);
      if (!key) continue;

      const snapshot = toAttemptSnapshot(log);
      const existing = exerciseHistoryMap[key];

      if (!existing) {
        exerciseHistoryMap[key] = {
          exercise_name: log.exercise_name,
          normalized_key: key,
          last: snapshot,
          previous_session: log.log_date < today ? snapshot : null,
          best_pr: snapshot,
          max_weight: snapshot,
          total_entries: 1,
        };
        bestPrLogByExercise.set(key, log);
      } else {
        existing.total_entries += 1;

        if (!existing.previous_session && log.log_date < today) {
          existing.previous_session = snapshot;
        }

        if (compareAttemptForPR(log, existing.best_pr) > 0) {
          existing.best_pr = snapshot;
          bestPrLogByExercise.set(key, log);
        }

        if (
          log.weight_kg > existing.max_weight.weight_kg + 1e-6 ||
          (Math.abs(log.weight_kg - existing.max_weight.weight_kg) <= 1e-6 &&
            log.reps > existing.max_weight.reps)
        ) {
          existing.max_weight = snapshot;
        }
      }
    }

    const prRecords = Array.from(bestPrLogByExercise.values()).sort((a, b) => {
      if (a.log_date !== b.log_date) return b.log_date.localeCompare(a.log_date);
      return b.created_at.localeCompare(a.created_at);
    });

    const bodyweightTrend30d: BodyweightPoint[] = [];
    for (const row of recentDailyAsc) {
      if (row.bodyweight_kg !== null && Number.isFinite(row.bodyweight_kg)) {
        bodyweightTrend30d.push({
          date: row.log_date,
          bodyweight_kg: row.bodyweight_kg,
        });
      }
    }

    const latestBodyweightKg =
      bodyweightTrend30d.length > 0
        ? bodyweightTrend30d[bodyweightTrend30d.length - 1].bodyweight_kg
        : null;
    const bodyweightDelta30d =
      bodyweightTrend30d.length >= 2
        ? Math.round(
            (bodyweightTrend30d[bodyweightTrend30d.length - 1].bodyweight_kg -
              bodyweightTrend30d[0].bodyweight_kg) *
              100,
          ) / 100
        : null;

    const recentSplits7d: RecentSplitDay[] = dates7.map((date) => {
      const dailyRow = dailyByDate.get(date);
      const dayLogs = logsByDate.get(date) ?? [];

      let resolvedSplit: WorkoutSplitType | null = null;
      if (dailyRow?.split_type && isWorkoutSplitType(dailyRow.split_type)) {
        resolvedSplit = dailyRow.split_type;
      } else if (dayLogs.length > 0) {
        resolvedSplit = dayLogs[0].split_type;
      }

      const totalSets = dayLogs.reduce((sum, l) => sum + (l.sets || 1), 0);

      return {
        date,
        split_type: resolvedSplit,
        logs_count: dayLogs.length,
        sets_count: totalSets,
        has_pr: dayLogs.some((l) => l.is_pr),
        protein_taken: Boolean(dailyRow?.protein_taken),
        creatine_taken: Boolean(dailyRow?.creatine_taken),
        bodyweight_kg: dailyRow?.bodyweight_kg ?? null,
      };
    });

    const startDate7 = dates7[0] ?? addDaysToDateString(today, -6);
    const startDate14 = addDaysToDateString(today, -13);
    const muscleLoad7d = aggregateMuscleLoadByDateWindow(
      allLogs,
      startDate7,
      today,
    );
    const muscleLoad14d = aggregateMuscleLoadByDateWindow(
      allLogs,
      startDate14,
      today,
    );

    const response: FitnessOverviewData = {
      ok: true,
      date: today,
      daily: todayDaily,
      recent_daily: recentDailyDesc,
      today_logs: todayLogs,
      recent_logs: allLogs.slice(0, 30),
      pr_records: prRecords,
      exerciseHistoryMap,
      bodyweight_trend_30d: bodyweightTrend30d,
      recent_splits_7d: recentSplits7d,
      muscle_load_7d: muscleLoad7d,
      muscle_load_14d: muscleLoad14d,
      latest_bodyweight_kg: latestBodyweightKg,
      bodyweight_delta_30d: bodyweightDelta30d,
      configured: true,
    };

    return NextResponse.json(response);
  } catch (err) {
    logApiError({
      route: 'GET /api/fitness/overview',
      status: 500,
      code: 'INTERNAL_ERROR',
      error: err,
    });
    const message = err instanceof Error ? err.message : '加载健身工作台数据失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
