import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type {
  ApiErrorResponse,
  CodingMilestone,
  CreateCodingMilestoneResponse,
  DailyLogRecord,
  DeleteCodingMilestoneResponse,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { getSupabaseClient, supabaseNotConfiguredResponse } from '@/lib/supabase';
import { recordCompoundActivity } from '@/lib/xp';
import {
  computeAvailableTags,
  computeRoadmapSummary,
  extractDailyLogToCodingCard,
  matchesPitfallQuery,
  matchesPitfallTag,
  normalizeHttpUrlOrNull,
  type GetCodingRoadmapResponse,
  type PatchCodingRoadmapResponse,
} from '@/lib/coding-utils';

const CODING_MILESTONE_XP = 40;

const milestoneStatusSchema = z.enum(['todo', 'in_progress', 'done'], {
  error: '状态必须是 todo、in_progress 或 done',
});

const createMilestoneSchema = z.object({
  phase: z
    .string({ error: '所属阶段 phase 不能为空' })
    .trim()
    .min(1, '所属阶段不能为空')
    .max(80, '阶段名称最多 80 字'),
  title: z
    .string({ error: '里程碑标题 title 不能为空' })
    .trim()
    .min(1, '里程碑标题不能为空')
    .max(160, '里程碑标题最多 160 字'),
  description: z.string().trim().max(1000).nullable().optional(),
  sort_order: z.number().int().min(0).max(100000).optional(),
  status: milestoneStatusSchema.optional().default('todo'),
  key_takeaway: z.string().trim().max(4000).nullable().optional(),
  notion_url: z.string().trim().max(1000).nullable().optional(),
  isBackfill: z.boolean().optional(),
});

const patchSingleMilestoneSchema = z.object({
  id: z.string({ error: '缺少节点 id' }).uuid('节点 id 必须是合法 UUID'),
  status: milestoneStatusSchema.optional(),
  phase: z.string().trim().min(1, '所属阶段不能为空').max(80).optional(),
  title: z.string().trim().min(1, '里程碑标题不能为空').max(160).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  sort_order: z.number().int().min(0).max(100000).optional(),
  key_takeaway: z.string().trim().max(4000).nullable().optional(),
  notion_url: z.string().trim().max(1000).nullable().optional(),
  isBackfill: z.boolean().optional(),
  focus_minutes: z.number().int().min(0).max(600).optional(),
});

const reorderMilestonesSchema = z.object({
  reorder: z
    .array(
      z.object({
        id: z.string().uuid('节点 id 必须是合法 UUID'),
        sort_order: z.number().int().min(0).max(100000),
      }),
    )
    .min(1, 'reorder 列表不能为空')
    .max(200),
});

const deleteMilestoneSchema = z.object({
  id: z.string({ error: '缺少待删除的节点 id' }).uuid('节点 id 必须是合法 UUID'),
});

const MILESTONE_SELECT =
  'id, sort_order, phase, title, description, status, completed_at, key_takeaway, notion_url';

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205') return true;
  const msg = (error.message ?? '').toLowerCase();
  return msg.includes('coding_milestones') && (msg.includes('does not exist') || msg.includes('schema cache'));
}

function buildMilestoneAwardPayload(
  milestone: CodingMilestone,
  isBackfill: boolean,
): Record<string, unknown> {
  const cleanTakeaway = milestone.key_takeaway?.trim() || '';
  const takeaways = cleanTakeaway
    ? cleanTakeaway
        .split('\n')
        .map((line) => line.replace(/^[-*•\d.)、\s]+/, '').trim())
        .filter(Boolean)
    : [];

  return {
    source: 'coding_milestone',
    milestone_id: milestone.id,
    phase: milestone.phase,
    is_backfill: isBackfill,
    title: milestone.title,
    key_takeaway: cleanTakeaway || null,
    takeaways,
    tags: ['里程碑通关', milestone.phase],
    source_type: 'coding',
    full_notes: cleanTakeaway || milestone.description || milestone.title,
  };
}

/**
 * GET /api/coding/roadmap
 * 返回按 sort_order 排序的编程路线图节点与通关汇总，
 * 同时拉取 daily_logs 中 pillar = 'coding' 的历史知识卡片（踩坑博物馆，支持 ?tag= 与 ?q=）。
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return NextResponse.json<GetCodingRoadmapResponse>({
      ok: true,
      milestones: [],
      summary: computeRoadmapSummary([]),
      knowledge_cards: [],
      total_cards_count: 0,
      available_tags: [],
      configured: false,
      warning: 'Supabase 环境变量尚未配置，当前展示空状态。',
    });
  }

  const { searchParams } = new URL(request.url);
  const tagFilter = searchParams.get('tag')?.trim() ?? '';
  const queryFilter = searchParams.get('q')?.trim() ?? '';

  try {
    const [milestonesRes, logsRes] = await Promise.all([
      supabase
        .from('coding_milestones')
        .select(MILESTONE_SELECT)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true }),
      supabase
        .from('daily_logs')
        .select(
          'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, raw_payload, created_at',
        )
        .eq('pillar', 'coding')
        .order('log_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(200),
    ]);

    let warning: string | null = null;
    let milestones: CodingMilestone[] = [];

    if (milestonesRes.error) {
      if (isMissingTableError(milestonesRes.error)) {
        warning =
          '尚未在 Supabase 执行 V2.0 迁移脚本（supabase/migration_v2.sql），coding_milestones 表暂未就绪。';
      } else {
        throw new Error(`读取编程路线图失败: ${milestonesRes.error.message}`);
      }
    } else {
      milestones = (milestonesRes.data ?? []) as CodingMilestone[];
    }

    if (logsRes.error) {
      throw new Error(`读取编程知识卡片失败: ${logsRes.error.message}`);
    }

    const rawLogs = (logsRes.data ?? []) as DailyLogRecord[];
    const allCards = rawLogs
      .map((log) => extractDailyLogToCodingCard(log))
      .filter((card): card is NonNullable<typeof card> => card !== null);

    const availableTags = computeAvailableTags(allCards);

    const filteredCards = allCards.filter(
      (card) =>
        matchesPitfallTag(card, tagFilter) && matchesPitfallQuery(card, queryFilter),
    );

    return NextResponse.json<GetCodingRoadmapResponse>({
      ok: true,
      milestones,
      summary: computeRoadmapSummary(milestones),
      knowledge_cards: filteredCards,
      total_cards_count: allCards.length,
      available_tags: availableTags,
      configured: true,
      warning,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '加载编程工作台数据失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/coding/roadmap
 * 新增自定义课程或项目里程碑节点。
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('新增编程路线图节点');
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

  const parsed = createMilestoneSchema.safeParse(rawBody);
  if (!parsed.success) {
    const flattened = z.flattenError(parsed.error);
    const firstMsg =
      Object.values(flattened.fieldErrors).flat()[0] ||
      flattened.formErrors[0] ||
      '新增里程碑参数校验失败';
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: firstMsg,
        code: 'VALIDATION_ERROR',
        details: flattened,
      },
      { status: 400 },
    );
  }

  const input = parsed.data;
  const notionUrlCheck = normalizeHttpUrlOrNull(input.notion_url);
  if (!notionUrlCheck.ok) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: 'notion_url 必须是合法的 http:// 或 https:// 链接',
        code: 'VALIDATION_ERROR',
      },
      { status: 400 },
    );
  }

  try {
    let sortOrder = input.sort_order;
    if (sortOrder === undefined) {
      const { data: maxRow, error: maxErr } = await supabase
        .from('coding_milestones')
        .select('sort_order')
        .order('sort_order', { ascending: false })
        .limit(1)
        .maybeSingle<{ sort_order: number }>();

      if (maxErr) {
        throw new Error(`查询路线图排序失败: ${maxErr.message}`);
      }
      sortOrder = typeof maxRow?.sort_order === 'number' ? maxRow.sort_order + 1 : 1;
    }

    const nowIso = new Date().toISOString();
    const { data: inserted, error: insertError } = await supabase
      .from('coding_milestones')
      .insert({
        sort_order: sortOrder,
        phase: input.phase,
        title: input.title,
        description: input.description?.trim() || null,
        status: input.status,
        completed_at: input.status === 'done' ? nowIso : null,
        key_takeaway: input.key_takeaway?.trim() || null,
        notion_url: notionUrlCheck.value,
      })
      .select(MILESTONE_SELECT)
      .single<CodingMilestone>();

    if (insertError || !inserted) {
      throw new Error(`写入 coding_milestones 失败: ${insertError?.message ?? '未知错误'}`);
    }

    let xpEarned: number | undefined;
    let totalXp: number | undefined;
    let level: number | undefined;
    let previousLevel: number | undefined;
    let levelUp: boolean | undefined;
    let grandSlamTriggered: boolean | undefined;
    let shieldConsumed: boolean | undefined;
    let shieldRemaining: number | undefined;

    // 若新建节点直接标记为已通关，同样记录成就并发放 +40 XP（不叠加今日专注时长）
    if (inserted.status === 'done') {
      const isBackfill = Boolean(input.isBackfill);
      const cleanTakeaway = inserted.key_takeaway?.trim() || '';
      const activity = await recordCompoundActivity({
        supabase,
        pillar: 'coding',
        title: isBackfill
          ? `补勾已学课程：${inserted.title}`
          : `通关编程里程碑：${inserted.title}`,
        lootSummary: cleanTakeaway
          ? cleanTakeaway.slice(0, 120)
          : `${isBackfill ? '历史已学补录' : '新增已通关节点'}「${inserted.title}」（${inserted.phase}）`,
        xp: CODING_MILESTONE_XP,
        focusMinutes: 0,
        notionUrl: inserted.notion_url ?? undefined,
        rawPayload: buildMilestoneAwardPayload(inserted, isBackfill),
      });
      xpEarned = activity.xpEarned;
      totalXp = activity.totalXp;
      level = activity.level;
      previousLevel = activity.previousLevel;
      levelUp = activity.levelUp;
      grandSlamTriggered = activity.grandSlamTriggered;
      shieldConsumed = activity.shieldConsumed;
      shieldRemaining = activity.shieldRemaining;
    }

    const response: CreateCodingMilestoneResponse & {
      xp_earned?: number;
      total_xp?: number;
      level?: number;
      previous_level?: number;
      level_up?: boolean;
      grand_slam_triggered?: boolean;
      shield_consumed?: boolean;
      shield_remaining?: number;
    } = {
      ok: true,
      milestone: inserted,
      ...(xpEarned !== undefined ? { xp_earned: xpEarned } : {}),
      ...(totalXp !== undefined ? { total_xp: totalXp } : {}),
      ...(level !== undefined ? { level } : {}),
      ...(previousLevel !== undefined ? { previous_level: previousLevel } : {}),
      ...(levelUp !== undefined ? { level_up: levelUp } : {}),
      ...(grandSlamTriggered !== undefined
        ? { grand_slam_triggered: grandSlamTriggered }
        : {}),
      ...(shieldConsumed !== undefined ? { shield_consumed: shieldConsumed } : {}),
      ...(shieldRemaining !== undefined
        ? { shield_remaining: shieldRemaining }
        : {}),
    };

    return NextResponse.json(response, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : '新增编程里程碑失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/coding/roadmap
 * 1) 更新单个里程碑状态（todo / in_progress / done）、标题、核心笔记、Notion 链接或顺序；
 *    首次切换为 done 时，调用 recordCompoundActivity 写入战利品并发放 +40 XP
 *    （支持 isBackfill: true 标记历史补勾，不叠加当日专注时长）。
 * 2) 支持传入 `{ reorder: [{ id, sort_order }, ...] }` 批量调整顺序。
 */
export async function PATCH(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('更新编程路线图节点');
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

  // 分支 A：批量排序模式
  if (
    rawBody &&
    typeof rawBody === 'object' &&
    'reorder' in rawBody &&
    Array.isArray((rawBody as { reorder?: unknown }).reorder)
  ) {
    const parsedReorder = reorderMilestonesSchema.safeParse(rawBody);
    if (!parsedReorder.success) {
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: '路线图排序参数校验失败',
          code: 'VALIDATION_ERROR',
          details: z.flattenError(parsedReorder.error),
        },
        { status: 400 },
      );
    }

    try {
      const rpcRes = await supabase.rpc('reorder_coding_milestones_atomic', {
        p_items: parsedReorder.data.reorder,
      });

      if (rpcRes.error) {
        // 兼容尚未执行 migration_v5 的环境
        const updates = await Promise.all(
          parsedReorder.data.reorder.map((entry) =>
            supabase
              .from('coding_milestones')
              .update({ sort_order: entry.sort_order })
              .eq('id', entry.id),
          ),
        );

        const firstError = updates.find((res) => res.error)?.error;
        if (firstError) {
          throw new Error(`更新排序失败: ${firstError.message}`);
        }
      }

      const { data: milestones, error: fetchErr } = await supabase
        .from('coding_milestones')
        .select(MILESTONE_SELECT)
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true });

      if (fetchErr) {
        throw new Error(`重读路线图失败: ${fetchErr.message}`);
      }

      return NextResponse.json({
        ok: true,
        updated_count: parsedReorder.data.reorder.length,
        milestones: (milestones ?? []) as CodingMilestone[],
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '调整路线图顺序失败';
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: message, code: 'INTERNAL_ERROR' },
        { status: 500 },
      );
    }
  }

  // 分支 B：单节点更新模式
  const parsed = patchSingleMilestoneSchema.safeParse(rawBody);
  if (!parsed.success) {
    const flattened = z.flattenError(parsed.error);
    const firstMsg =
      Object.values(flattened.fieldErrors).flat()[0] ||
      flattened.formErrors[0] ||
      '更新里程碑参数校验失败';
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: firstMsg,
        code: 'VALIDATION_ERROR',
        details: flattened,
      },
      { status: 400 },
    );
  }

  const input = parsed.data;

  let normalizedNotionUrl: string | null | undefined;
  if (input.notion_url !== undefined) {
    const urlCheck = normalizeHttpUrlOrNull(input.notion_url);
    if (!urlCheck.ok) {
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: 'notion_url 必须是合法的 http:// 或 https:// 链接',
          code: 'VALIDATION_ERROR',
        },
        { status: 400 },
      );
    }
    normalizedNotionUrl = urlCheck.value;
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from('coding_milestones')
      .select(MILESTONE_SELECT)
      .eq('id', input.id)
      .maybeSingle<CodingMilestone>();

    if (fetchError) {
      throw new Error(`查询目标里程碑失败: ${fetchError.message}`);
    }
    if (!existing) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '未找到对应的编程里程碑节点', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    const nextStatus = input.status ?? existing.status;
    const becomingDone = existing.status !== 'done' && nextStatus === 'done';
    const leavingDone = existing.status === 'done' && nextStatus !== 'done';

    const updatePatch: Record<string, unknown> = {};
    if (input.status !== undefined) updatePatch.status = input.status;
    if (input.phase !== undefined) updatePatch.phase = input.phase;
    if (input.title !== undefined) updatePatch.title = input.title;
    if (input.description !== undefined) {
      updatePatch.description = input.description?.trim() || null;
    }
    if (input.sort_order !== undefined) updatePatch.sort_order = input.sort_order;
    if (input.key_takeaway !== undefined) {
      updatePatch.key_takeaway = input.key_takeaway?.trim() || null;
    }
    if (normalizedNotionUrl !== undefined) {
      updatePatch.notion_url = normalizedNotionUrl;
    }

    if (becomingDone) {
      updatePatch.completed_at = new Date().toISOString();
    } else if (leavingDone) {
      updatePatch.completed_at = null;
    }

    if (Object.keys(updatePatch).length === 0) {
      return NextResponse.json<PatchCodingRoadmapResponse>({
        ok: true,
        milestone: existing,
      });
    }

    const { data: updated, error: updateError } = await supabase
      .from('coding_milestones')
      .update(updatePatch)
      .eq('id', input.id)
      .select(MILESTONE_SELECT)
      .single<CodingMilestone>();

    if (updateError || !updated) {
      throw new Error(`更新 coding_milestones 失败: ${updateError?.message ?? '未知错误'}`);
    }

    if (!becomingDone) {
      return NextResponse.json<PatchCodingRoadmapResponse>({
        ok: true,
        milestone: updated,
      });
    }

    // 检查是否首次通关该节点（防重复勾选刷 XP）
    const { data: priorAwards, error: priorErr } = await supabase
      .from('daily_logs')
      .select('id')
      .eq('pillar', 'coding')
      .contains('raw_payload', {
        source: 'coding_milestone',
        milestone_id: existing.id,
      })
      .limit(1);

    if (priorErr) {
      throw new Error(`检查里程碑成就记录失败: ${priorErr.message}`);
    }

    const isFirstCompletion = !priorAwards || priorAwards.length === 0;
    const isBackfill = Boolean(input.isBackfill);

    if (!isFirstCompletion) {
      return NextResponse.json<PatchCodingRoadmapResponse>({
        ok: true,
        milestone: updated,
        xp_earned: 0,
        is_first_completion: false,
        is_backfill: isBackfill,
      });
    }

    const cleanTakeaway = updated.key_takeaway?.trim() || '';
    const focusMinutesToRecord = isBackfill ? 0 : (input.focus_minutes ?? 0);

    const activity = await recordCompoundActivity({
      supabase,
      pillar: 'coding',
      title: isBackfill
        ? `补勾已学课程：${updated.title}`
        : `通关编程里程碑：${updated.title}`,
      lootSummary: cleanTakeaway
        ? cleanTakeaway.slice(0, 120)
        : isBackfill
          ? `历史已学补勾「${updated.title}」（${updated.phase}）`
          : `完成编程实战节点「${updated.title}」（${updated.phase}）`,
      xp: CODING_MILESTONE_XP,
      focusMinutes: focusMinutesToRecord,
      notionUrl: updated.notion_url ?? undefined,
      rawPayload: buildMilestoneAwardPayload(updated, isBackfill),
    });

    return NextResponse.json<PatchCodingRoadmapResponse>({
      ok: true,
      milestone: updated,
      xp_earned: activity.xpEarned,
      total_xp: activity.totalXp,
      level: activity.level,
      previous_level: activity.previousLevel,
      level_up: activity.levelUp,
      grand_slam_triggered: activity.grandSlamTriggered,
      shield_consumed: activity.shieldConsumed,
      shield_remaining: activity.shieldRemaining,
      is_first_completion: true,
      is_backfill: isBackfill,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '更新编程里程碑失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/coding/roadmap
 * 删除里程碑节点（支持 ?id=UUID 查询参数或 JSON Body `{ id }`）。
 */
export async function DELETE(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('删除编程路线图节点');
  }

  const { searchParams } = new URL(request.url);
  let candidateId: unknown = searchParams.get('id')?.trim() || undefined;

  if (!candidateId) {
    try {
      const body = (await request.json()) as { id?: unknown };
      candidateId = body?.id;
    } catch {
      // 无 body 或非 JSON 时保持 undefined，由 Zod 返回清晰错误
    }
  }

  const parsed = deleteMilestoneSchema.safeParse({ id: candidateId });
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '请提供合法的里程碑节点 UUID',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  try {
    const { data: deleted, error } = await supabase
      .from('coding_milestones')
      .delete()
      .eq('id', parsed.data.id)
      .select('id')
      .maybeSingle<{ id: string }>();

    if (error) {
      throw new Error(`删除 coding_milestones 失败: ${error.message}`);
    }
    if (!deleted) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '未找到待删除的里程碑节点', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json<DeleteCodingMilestoneResponse>({
      ok: true,
      id: deleted.id,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '删除编程里程碑失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
