import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  ApiErrorResponse,
  GetReviewsResponse,
  PatchReviewResponse,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  computeNextReviewSchedule,
  getDueNotionReviewCards,
  updateNotionReviewStatus,
} from '@/lib/notion';
import {
  XP_REWARDS,
  addXpToUserStats,
  getSupabaseClient,
  getTodayDateString,
} from '@/lib/supabase';

const patchReviewSchema = z.object({
  card_id: z.string({ error: '缺少 card_id' }).trim().min(1, 'card_id 不能为空'),
  action: z.enum(['remembered', 'forgot'], {
    error: 'action 必须是 remembered 或 forgot',
  }),
  source: z.enum(['notion', 'local']).optional().default('notion'),
  current_stage: z.number().int().min(0).max(100).optional(),
});

/**
 * GET /api/reviews — 拉取今日到期旧知复习卡片（NextReviewDate <= 今天，升序最多 3 条）
 * 若 Notion 尚未配置，返回空数组 + configured: false，绝不 500 崩溃。
 */
export async function GET(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

  const { searchParams } = new URL(request.url);
  const limitParam = searchParams.get('limit')?.trim();
  const limitRaw = limitParam ? Number(limitParam) : 3;
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(10, Math.floor(limitRaw)))
    : 3;

  const today = getTodayDateString();
  const result = await getDueNotionReviewCards(today, limit);

  const response: GetReviewsResponse & { configured: boolean } = {
    ok: true,
    cards: result.cards,
    due_count: result.cards.length,
    source: result.cards.length > 0 ? 'notion' : 'empty',
    warning: result.warning,
    configured: result.configured,
  };

  return NextResponse.json(response);
}

/**
 * PATCH /api/reviews — 回写复习状态（间隔阶梯 [1, 3, 7, 14, 30] 天）并奖励 +10 XP
 */
export async function PATCH(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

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
        error: '复习回写参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const { card_id, action, source, current_stage } = parsed.data;
  const today = getTodayDateString();

  let newStage: number;
  let nextReviewDate: string;

  if (source === 'notion') {
    const notionRes = await updateNotionReviewStatus(card_id, action, {
      currentStage: current_stage,
      today,
    });

    if (!notionRes.ok) {
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: notionRes.error,
          code: notionRes.configured ? 'NOTION_ERROR' : 'NOTION_NOT_CONFIGURED',
        },
        { status: notionRes.configured ? 502 : 503 },
      );
    }

    newStage = notionRes.newStage;
    nextReviewDate = notionRes.nextReviewDate;
  } else {
    const schedule = computeNextReviewSchedule(action, current_stage ?? 0, today);
    newStage = schedule.newStage;
    nextReviewDate = schedule.nextReviewDate;
  }

  // 奖励 +10 XP（Supabase 未配置时优雅降级，不拖垮回写）
  let totalXp: number = XP_REWARDS.REVIEW;
  const supabase = getSupabaseClient();
  if (supabase) {
    try {
      const updatedStats = await addXpToUserStats(supabase, XP_REWARDS.REVIEW, today);
      totalXp = updatedStats.total_xp;
    } catch {
      // 保留 Notion 已成功回写的状态，降级返回本次奖励值
    }
  }

  return NextResponse.json<PatchReviewResponse>({
    ok: true,
    card_id,
    action,
    new_stage: newStage,
    next_review_date: nextReviewDate,
    xp_earned: XP_REWARDS.REVIEW,
    total_xp: totalXp,
  });
}
