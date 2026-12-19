import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  WORKOUT_SPLIT_TYPES,
  type ApiErrorResponse,
  type FitnessDaily,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  addXpToUserStats,
  getSupabaseClient,
  getTodayDateString,
  isValidDateString,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';
import {
  normalizeFitnessDailyRow,
  type UpsertFitnessDailyExtendedResponse,
} from '@/components/fitness/fitness-meta';

const DUAL_SUPPLEMENT_BONUS_XP = 10;

const dateStringSchema = z
  .string()
  .trim()
  .refine(isValidDateString, { message: 'log_date 必须是 YYYY-MM-DD 格式' });

const splitTypeFieldSchema = z
  .union([
    z.enum(WORKOUT_SPLIT_TYPES as readonly [string, ...string[]]),
    z.string().trim().max(40),
    z.null(),
  ])
  .optional();

const patchFitnessDailySchema = z
  .object({
    log_date: dateStringSchema.optional(),
    bodyweight_kg: z
      .number({ error: '体重必须是有效数字' })
      .min(20, '体重不能低于 20 kg')
      .max(300, '体重不能超过 300 kg')
      .nullable()
      .optional(),
    protein_taken: z.boolean().optional(),
    creatine_taken: z.boolean().optional(),
    split_type: splitTypeFieldSchema,
  })
  .refine(
    (data) =>
      data.bodyweight_kg !== undefined ||
      data.protein_taken !== undefined ||
      data.creatine_taken !== undefined ||
      data.split_type !== undefined,
    { message: '请至少提供一项需要更新的字段（split_type / bodyweight_kg / protein_taken / creatine_taken）' },
  );

/**
 * PATCH /api/fitness/daily
 * 一键更新今日分化、体重（kg）、蛋白粉与肌酸补剂开关；
 * 当日首次双补剂全部打卡额外奖励 +10 XP（基于 app_settings 主键原子防重）。
 */
export async function PATCH(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('更新每日健身状态');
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

  const parsed = patchFitnessDailySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '每日健身状态参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const targetDate = parsed.data.log_date ?? getTodayDateString();

  try {
    const { data: existingRaw, error: fetchError } = await supabase
      .from('fitness_daily')
      .select('log_date, bodyweight_kg, protein_taken, creatine_taken, split_type, updated_at')
      .eq('log_date', targetDate)
      .maybeSingle();

    if (fetchError) {
      throw new Error(`读取 fitness_daily 失败: ${fetchError.message}`);
    }

    const existing: FitnessDaily | null = existingRaw
      ? normalizeFitnessDailyRow(existingRaw as Record<string, unknown>)
      : null;

    const wasBothTaken = Boolean(
      existing?.protein_taken && existing?.creatine_taken,
    );

    const nextBodyweight =
      parsed.data.bodyweight_kg !== undefined
        ? parsed.data.bodyweight_kg === null
          ? null
          : Math.round(parsed.data.bodyweight_kg * 100) / 100
        : (existing?.bodyweight_kg ?? null);

    const nextProtein =
      parsed.data.protein_taken !== undefined
        ? parsed.data.protein_taken
        : (existing?.protein_taken ?? false);

    const nextCreatine =
      parsed.data.creatine_taken !== undefined
        ? parsed.data.creatine_taken
        : (existing?.creatine_taken ?? false);

    const nextSplit =
      parsed.data.split_type !== undefined
        ? parsed.data.split_type === null || parsed.data.split_type.trim() === ''
          ? null
          : parsed.data.split_type.trim()
        : (existing?.split_type ?? null);

    const { data: savedRaw, error: upsertError } = await supabase
      .from('fitness_daily')
      .upsert(
        {
          log_date: targetDate,
          bodyweight_kg: nextBodyweight,
          protein_taken: nextProtein,
          creatine_taken: nextCreatine,
          split_type: nextSplit,
        },
        { onConflict: 'log_date' },
      )
      .select('log_date, bodyweight_kg, protein_taken, creatine_taken, split_type, updated_at')
      .single();

    if (upsertError || !savedRaw) {
      throw new Error(`保存 fitness_daily 失败: ${upsertError?.message ?? '未知错误'}`);
    }

    const savedDaily = normalizeFitnessDailyRow(savedRaw as Record<string, unknown>);

    let xpEarned = 0;
    let totalXp: number | undefined;
    let supplementBonusAwarded = false;

    const isBothTakenNow = savedDaily.protein_taken && savedDaily.creatine_taken;

    // 当日首次双补剂全部打卡：原子占坑 app_settings 唯一主键，防止重复刷分或并发双发
    if (!wasBothTaken && isBothTakenNow) {
      const bonusKey = `fitness_dual_supp_bonus:${targetDate}`;
      const { error: claimError } = await supabase
        .from('app_settings')
        .insert({
          key: bonusKey,
          value: new Date().toISOString(),
        });

      if (!claimError) {
        const updatedStats = await addXpToUserStats(
          supabase,
          DUAL_SUPPLEMENT_BONUS_XP,
          targetDate,
        );
        xpEarned = DUAL_SUPPLEMENT_BONUS_XP;
        totalXp = updatedStats.total_xp;
        supplementBonusAwarded = true;
      } else if (claimError.code !== '23505') {
        // 非唯一键冲突（已有记录）时才记录异常，避免阻断主流程保存
        console.error('Claim dual supplement bonus failed:', claimError.message);
      }
    }

    const response: UpsertFitnessDailyExtendedResponse = {
      ok: true,
      daily: savedDaily,
      ...(xpEarned > 0 ? { xp_earned: xpEarned } : {}),
      ...(totalXp !== undefined ? { total_xp: totalXp } : {}),
      supplement_bonus_awarded: supplementBonusAwarded,
    };

    return NextResponse.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : '更新每日健身状态失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
