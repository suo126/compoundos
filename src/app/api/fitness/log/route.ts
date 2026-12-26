import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  WORKOUT_SPLIT_TYPES,
  type ApiErrorResponse,
  type DeleteWorkoutLogResponse,
  type WorkoutSplitType,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  getSupabaseClient,
  getTodayDateString,
  isValidDateString,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';
import { recordCompoundActivity } from '@/lib/xp';
import {
  SPLIT_META,
  calcEpley1RM,
  calcEpley1RMRaw,
  formatLiftDisplay,
  normalizeExerciseKey,
  normalizeWorkoutLogRow,
  type CreateWorkoutLogExtendedResponse,
} from '@/components/fitness/fitness-meta';

const WORKOUT_XP_NORMAL = 20;
const WORKOUT_XP_PR = 40;

const dateStringSchema = z
  .string()
  .trim()
  .refine(isValidDateString, { message: 'log_date 必须是 YYYY-MM-DD 格式' });

const createWorkoutLogSchema = z.object({
  log_date: dateStringSchema.optional(),
  split_type: z.enum(
    WORKOUT_SPLIT_TYPES as readonly [WorkoutSplitType, ...WorkoutSplitType[]],
    {
      error: 'split_type 必须是有效的训练分化类型',
    },
  ),
  exercise_name: z
    .string({ error: '请输入动作名称' })
    .trim()
    .min(1, '动作名称不能为空')
    .max(80, '动作名称不能超过 80 个字符'),
  weight_kg: z
    .number({ error: '重量必须是数字' })
    .min(0, '重量不能为负数')
    .max(1000, '重量不能超过 1000 kg'),
  reps: z
    .number({ error: '次数必须是整数' })
    .int('次数必须是整数')
    .min(1, '次数至少为 1 次')
    .max(500, '次数不能超过 500 次'),
  sets: z
    .number({ error: '组数必须是整数' })
    .int('组数必须是整数')
    .min(1, '组数至少为 1 组')
    .max(50, '组数不能超过 50 组')
    .optional()
    .default(1),
  notes: z
    .string()
    .trim()
    .max(300, '备注不能超过 300 字')
    .nullable()
    .optional(),
  focus_minutes: z
    .number()
    .int()
    .min(0)
    .max(600)
    .optional(),
});

const deleteIdSchema = z.string().trim().uuid('无效的训练记录 ID');

function escapeIlikeExact(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * POST /api/fitness/log
 * 记录一组王牌动作，自动比对历史同动作 Epley 估算 1RM 与最大重量判断是否刷新 PR，
 * 并调用 recordCompoundActivity 写入今日健身战利品（新 PR +40 XP，普通 +20 XP）。
 */
export async function POST(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('记录力量训练');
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

  const parsed = createWorkoutLogSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '训练记录参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const today = getTodayDateString();
  const targetDate = parsed.data.log_date ?? today;
  if (targetDate > today) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: `训练日期不能晚于今天（${today}）`,
        code: 'VALIDATION_ERROR',
      },
      { status: 400 },
    );
  }
  const splitType = parsed.data.split_type;
  const cleanExerciseName = parsed.data.exercise_name.trim().replace(/\s+/g, ' ');
  const normalizedTargetKey = normalizeExerciseKey(cleanExerciseName);
  const weightKg = Math.round(parsed.data.weight_kg * 100) / 100;
  const reps = parsed.data.reps;
  const sets = parsed.data.sets;
  const cleanNotes =
    parsed.data.notes && parsed.data.notes.trim().length > 0
      ? parsed.data.notes.trim()
      : null;

  try {
    // 1) 查询历史同动作记录以计算估算 1RM (Epley) 与最大重量
    const { data: historyRows, error: historyError } = await supabase
      .from('workout_logs')
      .select('id, exercise_name, weight_kg, reps')
      .ilike('exercise_name', escapeIlikeExact(cleanExerciseName));

    if (historyError) {
      throw new Error(`查询历史动作纪录失败: ${historyError.message}`);
    }

    const matchedHistory = (historyRows ?? []).filter(
      (row) => normalizeExerciseKey(String(row.exercise_name ?? '')) === normalizedTargetKey,
    );

    const newRaw1RM = calcEpley1RMRaw(weightKg, reps);
    const newEst1RM = calcEpley1RM(weightKg, reps);

    let prevBestRaw1RM = 0;
    let prevMaxWeight = 0;
    let prevMaxRepsAtZero = 0;

    for (const row of matchedHistory) {
      const w = Number(row.weight_kg) || 0;
      const r = Math.max(0, Math.round(Number(row.reps) || 0));
      const rowRaw1RM = calcEpley1RMRaw(w, r);
      if (rowRaw1RM > prevBestRaw1RM) {
        prevBestRaw1RM = rowRaw1RM;
      }
      if (w > prevMaxWeight) {
        prevMaxWeight = w;
      }
      if (w === 0 && r > prevMaxRepsAtZero) {
        prevMaxRepsAtZero = r;
      }
    }

    let isPr = false;
    if (matchedHistory.length > 0) {
      if (weightKg > 0) {
        isPr =
          newRaw1RM > prevBestRaw1RM + 1e-6 ||
          weightKg > prevMaxWeight + 1e-6;
      } else {
        // 自重动作（0kg）：在历史同为自重时按次数刷新 PR
        isPr = prevMaxWeight === 0 && reps > prevMaxRepsAtZero;
      }
    }

    // 2) 写入 workout_logs
    const { data: insertedRow, error: insertError } = await supabase
      .from('workout_logs')
      .insert({
        log_date: targetDate,
        split_type: splitType,
        exercise_name: cleanExerciseName,
        weight_kg: weightKg,
        reps,
        sets,
        is_pr: isPr,
        notes: cleanNotes,
      })
      .select(
        'id, log_date, split_type, exercise_name, weight_kg, reps, sets, is_pr, notes, created_at',
      )
      .single();

    if (insertError || !insertedRow) {
      throw new Error(`写入 workout_logs 失败: ${insertError?.message ?? '未知错误'}`);
    }

    const workoutLog = normalizeWorkoutLogRow(insertedRow as Record<string, unknown>);

    // 3) 若当日 fitness_daily 尚未设定分化，自动补齐今日分化
    const { data: existingDaily } = await supabase
      .from('fitness_daily')
      .select('log_date, split_type')
      .eq('log_date', targetDate)
      .maybeSingle<{ log_date: string; split_type: string | null }>();

    if (!existingDaily) {
      await supabase.from('fitness_daily').upsert(
        {
          log_date: targetDate,
          split_type: splitType,
        },
        { onConflict: 'log_date' },
      );
    } else if (!existingDaily.split_type) {
      await supabase
        .from('fitness_daily')
        .update({ split_type: splitType })
        .eq('log_date', targetDate);
    }

    // 4) 调用 recordCompoundActivity 写入今日健身战利品并结算 XP / 全满贯
    const splitLabel = SPLIT_META[splitType].label;
    const liftDisplay = formatLiftDisplay(weightKg, reps);
    const setsText = sets > 1 ? ` × ${sets}组` : '';
    const est1RmText = newEst1RM > 0 ? ` · 估算 1RM ${newEst1RM}kg` : '';
    const notesText = cleanNotes ? ` · ${cleanNotes}` : '';

    const title = isPr
      ? `🔥新PR · ${cleanExerciseName} ${liftDisplay}`
      : `${splitLabel}日 · ${cleanExerciseName} ${liftDisplay}`;

    const lootSummary = isPr
      ? `🔥新PR！${splitLabel}分化 · ${cleanExerciseName} ${liftDisplay}${setsText}${est1RmText}${notesText}`
      : `${splitLabel}分化 · ${cleanExerciseName} ${liftDisplay}${setsText}${est1RmText}${notesText}`;

    const xpToAward = isPr ? WORKOUT_XP_PR : WORKOUT_XP_NORMAL;

    const activity = await recordCompoundActivity({
      supabase,
      pillar: 'fitness',
      title,
      lootSummary,
      xp: xpToAward,
      focusMinutes: parsed.data.focus_minutes,
      logDate: targetDate,
      rawPayload: {
        source: 'v2_fitness_log',
        workout_log_id: workoutLog.id,
        split_type: splitType,
        exercise_name: cleanExerciseName,
        weight_kg: weightKg,
        reps,
        sets,
        is_pr: isPr,
        estimated_1rm: newEst1RM,
      },
    });

    const response: CreateWorkoutLogExtendedResponse = {
      ok: true,
      log: workoutLog,
      is_pr: isPr,
      xp_earned: activity.xpEarned,
      total_xp: activity.totalXp,
      grand_slam_triggered: activity.grandSlamTriggered,
      estimated_1rm: newEst1RM,
      previous_best_1rm:
        matchedHistory.length > 0 ? Math.round(prevBestRaw1RM * 10) / 10 : null,
      previous_max_weight: matchedHistory.length > 0 ? prevMaxWeight : null,
    };

    return NextResponse.json(response, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : '保存力量训练记录失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/fitness/log?id=<uuid> (同时兼容 JSON body { id })
 * 删除误记的某条训练记录，并同步清理由该记录生成的 daily_logs 战利品，回退对应 XP。
 */
export async function DELETE(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('删除训练记录');
  }

  let candidateId = request.nextUrl.searchParams.get('id');
  if (!candidateId) {
    try {
      const body = (await request.json().catch(() => null)) as { id?: unknown } | null;
      if (body && typeof body.id === 'string') {
        candidateId = body.id;
      }
    } catch {
      // Ignore empty body
    }
  }

  const parsedId = deleteIdSchema.safeParse(candidateId ?? '');
  if (!parsedId.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '请提供有效的训练记录 id（UUID）',
        code: 'VALIDATION_ERROR',
      },
      { status: 400 },
    );
  }

  try {
    // 1) 先读取训练记录，拿到 log_date 与动作名以严格匹配 daily_logs
    const { data: existingWorkout, error: fetchError } = await supabase
      .from('workout_logs')
      .select('id, log_date, exercise_name')
      .eq('id', parsedId.data)
      .maybeSingle<{ id: string; log_date: string; exercise_name: string }>();

    if (fetchError) {
      throw new Error(`查询 workout_logs 失败: ${fetchError.message}`);
    }

    if (!existingWorkout) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '未找到该条训练记录或已被删除', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    // 2) 查找同一条训练记录生成的 daily_logs（只按 raw_payload.workout_log_id 严格匹配）
    const { data: linkedLogRows, error: linkedError } = await supabase
      .from('daily_logs')
      .select('id, log_date, pillar, xp_earned, raw_payload')
      .eq('pillar', 'fitness')
      .eq('log_date', existingWorkout.log_date)
      .eq('raw_payload->>workout_log_id', parsedId.data);

    if (linkedError) {
      throw new Error(`查询关联战利品失败: ${linkedError.message}`);
    }

    const normalizedWorkoutKey = normalizeExerciseKey(existingWorkout.exercise_name);
    const linkedLogs = (linkedLogRows ?? []).filter(
      (row) => {
        const payload = row.raw_payload as Record<string, unknown> | null;
        if (!payload || payload.source !== 'v2_fitness_log') return false;
        if (String(payload.workout_log_id ?? '') !== parsedId.data) return false;
        return normalizeExerciseKey(String(payload.exercise_name ?? '')) === normalizedWorkoutKey;
      },
    );

    // 3) 先删除关联 daily_logs，避免遗留孤儿战利品导致首页与健身页组数不一致
    const linkedIds = linkedLogs.map((row) => String(row.id));
    let removedXp = 0;
    if (linkedIds.length > 0) {
      const { error: linkedDeleteError } = await supabase
        .from('daily_logs')
        .delete()
        .in('id', linkedIds);

      if (linkedDeleteError) {
        throw new Error(`删除关联战利品失败: ${linkedDeleteError.message}`);
      }
      removedXp = linkedLogs.reduce((sum, row) => sum + (Number(row.xp_earned) || 0), 0);
    }

    // 4) 删除 workout_logs 主记录
    const { data: deleted, error } = await supabase
      .from('workout_logs')
      .delete()
      .eq('id', parsedId.data)
      .select('id')
      .maybeSingle<{ id: string }>();

    if (error) {
      throw new Error(`删除 workout_logs 失败: ${error.message}`);
    }

    if (!deleted) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '未找到该条训练记录或已被删除', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    // 5) 回退被删战利品对应的 user_stats.total_xp（与 daily_logs/focus_sessions 汇总口径保持一致）
    if (removedXp > 0) {
      const { data: statsRow, error: statsReadError } = await supabase
        .from('user_stats')
        .select('total_xp')
        .eq('id', 1)
        .maybeSingle<{ total_xp: number }>();

      if (statsReadError) {
        throw new Error(`读取 user_stats 失败: ${statsReadError.message}`);
      }

      if (statsRow) {
        const nextTotalXp = Math.max(0, (Number(statsRow.total_xp) || 0) - removedXp);
        const { error: statsUpdateError } = await supabase
          .from('user_stats')
          .update({ total_xp: nextTotalXp })
          .eq('id', 1);

        if (statsUpdateError) {
          throw new Error(`回退 user_stats XP 失败: ${statsUpdateError.message}`);
        }
      }
    }

    return NextResponse.json<DeleteWorkoutLogResponse>({
      ok: true,
      id: deleted.id,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '删除训练记录失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
