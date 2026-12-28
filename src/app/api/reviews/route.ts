import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  ALL_PILLARS,
  type ApiErrorResponse,
  type DailyLogRecord,
  type GetReviewsResponse,
  type PatchReviewResponse,
  type Pillar,
  type ReviewCard,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  buildLocalReviewCard,
  computeUpdatedSrsPayload,
  extractVaultItem,
  mergeAndDedupReviewCards,
} from '@/lib/local-srs';
import {
  getDueNotionReviewCards,
  isNotionConfigured,
  updateNotionReviewStatus,
} from '@/lib/notion';
import {
  XP_REWARDS,
  addXpToUserStats,
  addDaysToDateString,
  fetchAllRowsPaginated,
  getSupabaseClient,
  getTodayDateString,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';

const PILLAR_SET = new Set<string>(ALL_PILLARS);

const patchReviewSchema = z.object({
  card_id: z.string({ error: '缺少 card_id' }).trim().min(1, 'card_id 不能为空'),
  action: z.enum(['remembered', 'hard', 'forgot', 'enqueue_today'], {
    error: 'action 必须是 remembered、hard、forgot 或 enqueue_today',
  }),
  source: z.enum(['notion', 'local']).optional().default('notion'),
  current_stage: z
    .number({ error: 'current_stage 必须是整数' })
    .int('current_stage 必须是整数')
    .min(0, 'current_stage 不能小于 0')
    .max(100, 'current_stage 不能超过 100')
    .optional(),
});

/**
 * GET /api/reviews — 合并拉取 Notion 与本地原生 SRS（daily_logs.raw_payload._srs）到期盲盒卡片
 * - 无 Notion 时只要有 Supabase 数据即可独立运转，且独立返回 `notion_configured` 避免侧边栏误报绿灯；
 * - 二者均未配置时返回空数组 + configured: false，绝不 500 崩溃。
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const { searchParams } = new URL(request.url);
  const limitParam = searchParams.get('limit')?.trim();
  const limitRaw = limitParam ? Number(limitParam) : 5;
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(20, Math.floor(limitRaw)))
    : 5;

  const pillarParam = searchParams.get('pillar')?.trim().toLowerCase() ?? '';
  const pillarFilter: Pillar | null = PILLAR_SET.has(pillarParam)
    ? (pillarParam as Pillar)
    : null;

  const today = getTodayDateString();
  const threeDaysLater = addDaysToDateString(today, 3);

  const notionConfigured = isNotionConfigured();
  const supabase = getSupabaseClient();
  const supabaseConfigured = Boolean(supabase);

  const [notionResult, localQuery] = await Promise.all([
    notionConfigured
      ? getDueNotionReviewCards(today, Math.min(20, limit), pillarFilter ?? undefined)
      : Promise.resolve({ configured: false, cards: [] as ReviewCard[], warning: null }),
    supabase
      ? fetchAllRowsPaginated<DailyLogRecord>(
          (from, to) =>
            supabase
              .from('daily_logs')
              .select(
                'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, raw_payload, created_at',
              )
              .order('created_at', { ascending: false })
              .range(from, to),
          { pageSize: 1000, maxRows: 3000 },
        )
      : Promise.resolve(null),
  ]);

  const localDueCards: ReviewCard[] = [];
  let localPoolCount = 0;
  let upcoming3dCount = 0;
  let localWarning: string | null = null;

  if (localQuery) {
    if (localQuery.error) {
      localWarning = `读取本地记忆库失败：${localQuery.error.message}`;
    } else {
      const rows = localQuery.rows;
      for (const row of rows) {
        const item = extractVaultItem(row, today);
        if (!item.srs.eligible) continue;
        if (pillarFilter && item.pillar !== pillarFilter) continue;
        localPoolCount += 1;
        if (item.srs.is_due) {
          localDueCards.push(buildLocalReviewCard(item));
        } else if (
          item.srs.next_review_date > today &&
          item.srs.next_review_date <= threeDaysLater
        ) {
          upcoming3dCount += 1;
        }
      }
    }
  }

  const notionCardsFiltered = pillarFilter
    ? notionResult.cards.filter((c) => c.pillar === pillarFilter)
    : notionResult.cards;

  const allMergedCards = mergeAndDedupReviewCards(
    notionCardsFiltered,
    localDueCards,
    100,
  );
  const totalDueCount = allMergedCards.length;
  const mergedCards = allMergedCards.slice(0, limit);

  const hasNotionCard = mergedCards.some((c) => c.source === 'notion');
  const source: GetReviewsResponse['source'] =
    mergedCards.length === 0 ? 'empty' : hasNotionCard ? 'notion' : 'local';

  const notionWarning = notionConfigured ? notionResult.warning : null;
  // 若本地 SRS 可用，则不把 Notion 未配置当成阻断性警告
  const warning = supabaseConfigured
    ? notionWarning ?? localWarning
    : notionConfigured
      ? notionResult.warning
      : '尚未配置 Supabase 或 Notion，旧知盲盒暂为空。';

  const response: GetReviewsResponse & { configured: boolean } = {
    ok: true,
    cards: mergedCards,
    due_count: mergedCards.length,
    total_due_count: totalDueCount,
    source,
    configured: notionConfigured || supabaseConfigured,
    notion_configured: notionConfigured,
    notion_warning: notionWarning,
    local_pool_count: localPoolCount,
    upcoming_3d_count: upcoming3dCount,
    warning,
  };

  return NextResponse.json(response);
}

/**
 * PATCH /api/reviews — 回写复习状态（间隔阶梯 [1, 3, 7, 14, 30] 天）或将本地卡片排入今日盲盒
 */
export async function PATCH(request: NextRequest) {
  const authError = await requireAuth(request);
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

  const { card_id, action, source } = parsed.data;
  const today = getTodayDateString();

  if (source === 'notion') {
    if (action === 'enqueue_today') {
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: '仅本地复利档案卡片支持一键排入今日盲盒',
          code: 'VALIDATION_ERROR',
        },
        { status: 400 },
      );
    }

    const notionRes = await updateNotionReviewStatus(card_id, action, {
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

    let totalXp: number = XP_REWARDS.REVIEW;
    const supabase = getSupabaseClient();
    if (supabase) {
      // 按 notion_url 精准检索并同步 Notion 计算出的真实排期（消除 [1,3,7,14,30] 与 FSRS 日期分叉）
      try {
        const cleanPageId = card_id.replace(/-/g, '').toLowerCase();
        if (cleanPageId.length >= 12) {
          const { data: matchingLogs } = await supabase
            .from('daily_logs')
            .select('id, notion_url, raw_payload')
            .ilike('notion_url', `%${cleanPageId}%`)
            .limit(5);
          const match = (matchingLogs ?? []).find((row) => {
            const url = String(row.notion_url ?? '').replace(/-/g, '').toLowerCase();
            return url.includes(cleanPageId);
          });
          if (match) {
            const basePayload =
              match.raw_payload && typeof match.raw_payload === 'object' && !Array.isArray(match.raw_payload)
                ? (match.raw_payload as Record<string, unknown>)
                : {};
            const prevSrs =
              basePayload._srs && typeof basePayload._srs === 'object' && !Array.isArray(basePayload._srs)
                ? (basePayload._srs as Record<string, unknown>)
                : {};
            const nextRawPayload = {
              ...basePayload,
              _srs: {
                ...prevSrs,
                stage: notionRes.newStage,
                next_review_date: notionRes.nextReviewDate,
                last_reviewed_at: new Date().toISOString(),
                review_count: (Number(prevSrs.review_count) || 0) + 1,
                ...(action === 'forgot'
                  ? { lapse_count: (Number(prevSrs.lapse_count) || 0) + 1 }
                  : {}),
              },
            };
            await supabase
              .from('daily_logs')
              .update({ raw_payload: nextRawPayload })
              .eq('id', match.id);
          }
        }
      } catch {
        // 最佳努力同步本地副本，不影响 Notion 复习结果
      }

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
      new_stage: notionRes.newStage,
      next_review_date: notionRes.nextReviewDate,
      xp_earned: XP_REWARDS.REVIEW,
      total_xp: totalXp,
    });
  }

  // source === 'local': 严格持久化到 daily_logs.raw_payload._srs
  const uuidCheck = z.string().uuid().safeParse(card_id);
  if (!uuidCheck.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '本地复习卡片 ID 必须是有效的 UUID',
        code: 'VALIDATION_ERROR',
      },
      { status: 400 },
    );
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('更新本地记忆卡片复习进度');
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from('daily_logs')
      .select('id, raw_payload')
      .eq('id', uuidCheck.data)
      .maybeSingle<{ id: string; raw_payload: unknown }>();

    if (fetchError) {
      throw new Error(`查询本地复习卡片失败: ${fetchError.message}`);
    }

    if (!existing) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '未找到该本地复习卡片或已被删除', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    // Always derive current SRS stage from authoritative DB row (never trust client current_stage override)
    const { nextRawPayload, newStage, nextReviewDate } = computeUpdatedSrsPayload(
      existing.raw_payload,
      action,
      today,
    );

    const { error: updateError } = await supabase
      .from('daily_logs')
      .update({ raw_payload: nextRawPayload })
      .eq('id', uuidCheck.data);

    if (updateError) {
      throw new Error(`回写本地复习状态失败: ${updateError.message}`);
    }

    const xpEarned = action === 'enqueue_today' ? 0 : XP_REWARDS.REVIEW;
    let totalXp = 0;

    if (xpEarned > 0) {
      const updatedStats = await addXpToUserStats(supabase, xpEarned, today);
      totalXp = updatedStats.total_xp;
    } else {
      const { data: statsRow } = await supabase
        .from('user_stats')
        .select('total_xp')
        .eq('id', 1)
        .maybeSingle<{ total_xp: number }>();
      totalXp = Number(statsRow?.total_xp) || 0;
    }

    return NextResponse.json<PatchReviewResponse>({
      ok: true,
      card_id: uuidCheck.data,
      action,
      new_stage: newStage,
      next_review_date: nextReviewDate,
      xp_earned: xpEarned,
      total_xp: totalXp,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '更新本地复习进度失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
