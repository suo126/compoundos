import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { ApiErrorResponse, VocabCard, VocabDeckKey } from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  addDaysToDateString,
  addXpToUserStats,
  calculateLevelInfo,
  getSupabaseClient,
  getTodayDateString,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';
import { V2_XP_REWARDS, recordCompoundActivity } from '@/lib/xp';
import {
  VOCAB_DECK_META,
  computeNextSrsStep,
  isVocabDeckKey,
  type PatchVocabReviewResponse,
  type PostVocabReviewSessionResponse,
  type VocabReviewRating,
} from '@/lib/vocab-utils';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const patchReviewSchema = z
  .object({
    id: z
      .string({ error: '缺少词汇卡片 id' })
      .trim()
      .regex(UUID_REGEX, 'id 必须是合法的 UUID'),
    rating: z
      .enum(['know', 'fuzzy', 'forgot'], {
        error: 'rating 必须是 know、fuzzy 或 forgot',
      })
      .optional(),
    /** 兼容 V2 契约 PatchVocabCardRequest.action */
    action: z.enum(['remembered', 'forgot']).optional(),
    /** 可选：单次复习直接写入 daily_logs（默认 false，批量完赛时由 POST /api/vocab/review 统一汇总入账） */
    log_activity: z.boolean().optional().default(false),
  })
  .refine((data) => data.rating !== undefined || data.action !== undefined, {
    message: '必须提供 rating（know | fuzzy | forgot）或 action',
  });

const postSessionSchema = z.object({
  deck: z.enum(['cet4', 'coding', 'tweet', 'daily', 'all']).default('all'),
  reviewed_count: z.number().int().min(1).max(500),
  know_count: z.number().int().min(0).max(500),
  fuzzy_count: z.number().int().min(0).max(500),
  forgot_count: z.number().int().min(0).max(500),
  duration_seconds: z.number().int().min(0).max(7200).optional(),
});

function normalizeVocabCard(row: Record<string, unknown>): VocabCard {
  const rawDeck = String(row.deck ?? 'daily');
  const deck: VocabDeckKey = isVocabDeckKey(rawDeck) ? rawDeck : 'daily';
  const stageNum = Number(row.stage);
  return {
    id: String(row.id),
    deck,
    word: String(row.word ?? '').trim(),
    phonetic: typeof row.phonetic === 'string' && row.phonetic.trim() ? row.phonetic.trim() : null,
    meaning: typeof row.meaning === 'string' && row.meaning.trim() ? row.meaning.trim() : null,
    example: typeof row.example === 'string' && row.example.trim() ? row.example.trim() : null,
    stage: Number.isFinite(stageNum) && stageNum >= 0 ? Math.floor(stageNum) : 0,
    next_review_date: String(row.next_review_date ?? '').slice(0, 10),
    created_at: String(row.created_at ?? ''),
  };
}

/**
 * PATCH /api/vocab/review
 * 执行轻量 SRS 遗忘间隔算法（阶梯 [1, 3, 7, 14, 30] 天）：
 * - know：阶段 +1，按阶梯推进下次复习日期
 * - fuzzy：阶段保持，明天再推
 * - forgot：重置为 0，明天再推
 * 每次复习发放 +5 XP（V2_XP_REWARDS.VOCAB_CARD_REVIEW）。
 */
export async function PATCH(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('提交单词复习结果');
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

  const parsed = patchReviewSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '复习评分参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const { id, log_activity } = parsed.data;
  const rating: VocabReviewRating =
    parsed.data.rating ?? (parsed.data.action === 'remembered' ? 'know' : 'forgot');
  const today = getTodayDateString();

  try {
    const { data: existing, error: fetchError } = await supabase
      .from('vocab_cards')
      .select('id, deck, word, phonetic, meaning, example, stage, next_review_date, created_at')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) {
      throw new Error(`查询词汇卡片失败: ${fetchError.message}`);
    }

    if (!existing) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '未找到该词汇卡片，可能已被删除', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    const currentCard = normalizeVocabCard(existing as Record<string, unknown>);
    const { newStage, intervalDays } = computeNextSrsStep(rating, currentCard.stage);
    const nextReviewDate = addDaysToDateString(today, intervalDays);

    const { data: updatedRow, error: updateError } = await supabase
      .from('vocab_cards')
      .update({
        stage: newStage,
        next_review_date: nextReviewDate,
      })
      .eq('id', id)
      .select('id, deck, word, phonetic, meaning, example, stage, next_review_date, created_at')
      .single();

    if (updateError || !updatedRow) {
      throw new Error(`更新 SRS 复习进度失败: ${updateError?.message ?? '未知错误'}`);
    }

    const updatedCard = normalizeVocabCard(updatedRow as Record<string, unknown>);

    let xpEarned: number = V2_XP_REWARDS.VOCAB_CARD_REVIEW;
    let totalXp: number = xpEarned;
    let level: number | undefined;
    let previousLevel: number | undefined;
    let levelUp = false;
    let grandSlamTriggered = false;
    let shieldConsumed = false;
    let shieldRemaining: number | undefined;

    if (log_activity) {
      const deckLabel = VOCAB_DECK_META[updatedCard.deck].name;
      const ratingLabel =
        rating === 'know' ? '秒认' : rating === 'fuzzy' ? '模糊' : '忘记';
      const activity = await recordCompoundActivity({
        supabase,
        pillar: 'english',
        title: `英语滑卡 · ${updatedCard.word}`,
        lootSummary: `${deckLabel}「${updatedCard.word}」${ratingLabel}，下次复习 ${nextReviewDate}`,
        xp: V2_XP_REWARDS.VOCAB_CARD_REVIEW,
        logDate: today,
        rawPayload: {
          source: 'vocab_card_review',
          card_id: updatedCard.id,
          deck: updatedCard.deck,
          rating,
          new_stage: newStage,
          next_review_date: nextReviewDate,
        },
      });
      xpEarned = activity.xpEarned;
      totalXp = activity.totalXp;
      level = activity.level;
      previousLevel = activity.previousLevel;
      levelUp = activity.levelUp;
      grandSlamTriggered = activity.grandSlamTriggered;
      shieldConsumed = activity.shieldConsumed;
      shieldRemaining = activity.shieldRemaining;
    } else {
      const updatedStats = await addXpToUserStats(
        supabase,
        V2_XP_REWARDS.VOCAB_CARD_REVIEW,
        today,
      );
      totalXp = updatedStats.total_xp;
      const nextLv = calculateLevelInfo(totalXp).level;
      const prevLv = calculateLevelInfo(
        Math.max(0, totalXp - V2_XP_REWARDS.VOCAB_CARD_REVIEW),
      ).level;
      level = nextLv;
      previousLevel = prevLv;
      levelUp = nextLv > prevLv;
      shieldRemaining = updatedStats.shield_remaining;
    }

    return NextResponse.json<PatchVocabReviewResponse>({
      ok: true,
      card: updatedCard,
      rating,
      previous_stage: currentCard.stage,
      new_stage: newStage,
      interval_days: intervalDays,
      next_review_date: nextReviewDate,
      xp_earned: xpEarned,
      total_xp: totalXp,
      level,
      previous_level: previousLevel,
      level_up: levelUp,
      grand_slam_triggered: grandSlamTriggered,
      shield_consumed: shieldConsumed,
      shield_remaining: shieldRemaining,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '复习状态回写失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/vocab/review
 * 1 分钟滑卡复习完赛汇总：通过 recordCompoundActivity 写入一条干净的今日战利品记录，
 * 避免每张词卡刷屏 daily_logs；单轮完成 >= 3 词额外发放完赛激励 +15 XP（V2_XP_REWARDS.VOCAB_DECK_BATCH）。
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('记录滑卡复习战利品');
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

  const parsed = postSessionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '复习汇总参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const { deck, reviewed_count, know_count, fuzzy_count, forgot_count, duration_seconds } =
    parsed.data;
  const deckName = deck === 'all' ? '全词库联合' : VOCAB_DECK_META[deck].name;
  const cardsXp = reviewed_count * V2_XP_REWARDS.VOCAB_CARD_REVIEW;
  const batchBonusXp =
    reviewed_count >= 3
      ? V2_XP_REWARDS.VOCAB_DECK_BATCH
      : V2_XP_REWARDS.VOCAB_CARD_REVIEW;
  const focusMinutes =
    typeof duration_seconds === 'number' && duration_seconds >= 30
      ? Math.min(30, Math.max(1, Math.round(duration_seconds / 60)))
      : undefined;

  try {
    const result = await recordCompoundActivity({
      supabase,
      pillar: 'english',
      title: `英语滑卡冲刺 · ${deckName}（${reviewed_count} 词）`,
      lootSummary: `完成 ${deckName} ${reviewed_count} 词主动回忆：秒认 ${know_count} · 模糊 ${fuzzy_count} · 忘记 ${forgot_count}（含翻卡 +${cardsXp} 与完赛 +${batchBonusXp} XP）`,
      xp: batchBonusXp,
      focusMinutes,
      rawPayload: {
        source: 'vocab_flashcard_session',
        deck,
        reviewed_count,
        know_count,
        fuzzy_count,
        forgot_count,
        duration_seconds: duration_seconds ?? 0,
        cards_xp: cardsXp,
        batch_bonus_xp: batchBonusXp,
        sprint_total_xp: cardsXp + batchBonusXp,
      },
    });

    // PATCH /api/vocab/review 已逐卡累加 cardsXp 到 user_stats.total_xp，
    // recordCompoundActivity 只对 user_stats 叠加 batchBonusXp（+ 全满贯）避免双计；
    // 此处回填 daily_logs.xp_earned 为本轮完整 XP（cardsXp + result.xpEarned），
    // 确保首页「今日总 XP」与 user_stats.total_xp 增量严格一致。
    const totalSprintXp = result.xpEarned + cardsXp;
    if (cardsXp > 0 && result.log?.id) {
      const { error: syncLogError } = await supabase
        .from('daily_logs')
        .update({ xp_earned: totalSprintXp })
        .eq('id', result.log.id);
      if (syncLogError) {
        console.error(
          '同步英语滑卡单卡 XP 至 daily_logs 失败:',
          syncLogError.message,
        );
      }
    }

    return NextResponse.json<PostVocabReviewSessionResponse>({
      ok: true,
      xp_earned: result.xpEarned,
      total_xp: result.totalXp,
      level: result.level,
      previous_level: result.previousLevel,
      level_up: result.levelUp,
      grand_slam_triggered: result.grandSlamTriggered,
      shield_consumed: result.shieldConsumed,
      shield_remaining: result.shieldRemaining,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '写入滑卡复习战利品失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
