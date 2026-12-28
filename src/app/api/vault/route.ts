import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  ALL_PILLARS,
  type ApiErrorResponse,
  type DailyLogRecord,
  type DeleteVaultResponse,
  type FocusSessionRecord,
  type GetVaultResponse,
  type PatchVaultResponse,
  type Pillar,
} from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  aggregateVaultTags,
  computeUpdatedSrsPayload,
  extractVaultItem,
  filterAndSortDueVaultItems,
  isWorkoutLinkedLog,
  matchesVaultQuery,
} from '@/lib/local-srs';
import {
  addDaysToDateString,
  addXpToUserStats,
  fetchAllRowsPaginated,
  getSupabaseClient,
  getTodayDateString,
  isValidDateString,
  supabaseNotConfiguredResponse,
  toLocalDateString,
} from '@/lib/supabase';

const PILLAR_SET = new Set<string>(ALL_PILLARS);

const uuidSchema = z.string().uuid('记录 id 必须是有效的 UUID');

const patchVaultSchema = z
  .object({
    id: uuidSchema,
    title: z.string().trim().min(1, '标题不能为空').max(200, '标题最多 200 字').optional(),
    loot_summary: z.string().trim().min(1, '摘要不能为空').max(500, '摘要最多 500 字').optional(),
    pillar: z.enum(['english', 'coding', 'reading', 'thinking', 'fitness']).optional(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
    takeaways: z.array(z.string().trim().min(1).max(400)).max(20).optional(),
    action_scenario: z.string().trim().max(1000).optional(),
    review_question: z.string().trim().max(600).optional(),
    full_notes: z.string().max(12000).optional(),
    enqueue_review: z.boolean().optional(),
  })
  .refine(
    (d) =>
      d.title !== undefined ||
      d.loot_summary !== undefined ||
      d.pillar !== undefined ||
      d.tags !== undefined ||
      d.takeaways !== undefined ||
      d.action_scenario !== undefined ||
      d.review_question !== undefined ||
      d.full_notes !== undefined ||
      d.enqueue_review !== undefined,
    { message: '请至少提供一项待更新字段' },
  );

function createEmptyPillarCounts(): Record<Pillar, number> {
  return { english: 0, coding: 0, reading: 0, fitness: 0, thinking: 0 };
}

/**
 * GET /api/vault — 复利档案库跨支柱全文检索、标签过滤与热力图单日时间回放
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const { searchParams } = new URL(request.url);
  const queryText = (searchParams.get('q') ?? '').trim().slice(0, 120);
  const pillarParam = (searchParams.get('pillar') ?? 'all').trim().toLowerCase();
  const tagParam = (searchParams.get('tag') ?? '').trim();
  const dateParam = (searchParams.get('date') ?? '').trim();
  const rangeParam = (searchParams.get('range') ?? '90d').trim().toLowerCase();
  const includeMicroParam = searchParams.get('include_micro');
  const dueOnly = searchParams.get('due_only') === 'true';

  const limitRaw = Number(searchParams.get('limit') ?? '40');
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(100, Math.floor(limitRaw)))
    : 40;
  const offsetRaw = Number(searchParams.get('offset') ?? '0');
  const offset = Number.isFinite(offsetRaw) ? Math.max(0, Math.floor(offsetRaw)) : 0;

  let dateFilter: string | null = null;
  if (dateParam) {
    if (!isValidDateString(dateParam)) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: 'date 参数必须是合法的 YYYY-MM-DD 日期', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }
    dateFilter = dateParam;
  }

  const pillarFilter: Pillar | null =
    pillarParam && pillarParam !== 'all' && PILLAR_SET.has(pillarParam)
      ? (pillarParam as Pillar)
      : null;

  if (pillarParam && pillarParam !== 'all' && !pillarFilter) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: 'pillar 参数不合法', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }

  const includeMicro =
    includeMicroParam === 'true'
      ? true
      : includeMicroParam === 'false'
        ? false
        : Boolean(dateFilter);

  const today = getTodayDateString();
  const supabase = getSupabaseClient();
  if (!supabase) {
    return NextResponse.json<GetVaultResponse>({
      ok: true,
      items: [],
      total_count: 0,
      due_count: 0,
      has_more: false,
      pillar_counts: createEmptyPillarCounts(),
      top_tags: [],
      date_filter: dateFilter,
      day_sessions: dateFilter ? [] : undefined,
      configured: false,
      warning: 'Supabase 环境变量尚未配置，当前展示空复利档案库。',
    });
  }

  try {
    const startDateBound = dateFilter
      ? null
      : rangeParam === '7d'
        ? addDaysToDateString(today, -6)
        : rangeParam === '30d'
          ? addDaysToDateString(today, -29)
          : rangeParam === 'all'
            ? null
            : addDaysToDateString(today, -89);

    const logsPromise = fetchAllRowsPaginated<DailyLogRecord>(
      (from, to) => {
        let q = supabase
          .from('daily_logs')
          .select(
            'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, raw_payload, created_at',
          )
          .order('log_date', { ascending: false })
          .order('created_at', { ascending: false })
          .range(from, to);

        if (dateFilter) {
          q = q.eq('log_date', dateFilter);
        } else if (startDateBound) {
          q = q.gte('log_date', startDateBound);
        }
        return q;
      },
      { pageSize: 1000, maxRows: 3000 },
    );

    const sessionsPromise = dateFilter
      ? supabase
          .from('focus_sessions')
          .select('id, pillar, duration_minutes, xp_earned, created_at')
          .gte('created_at', `${addDaysToDateString(dateFilter, -1)}T00:00:00.000Z`)
          .lt('created_at', `${addDaysToDateString(dateFilter, 2)}T00:00:00.000Z`)
          .order('created_at', { ascending: false })
      : Promise.resolve(null);

    const [logsRes, sessionsRes] = await Promise.all([logsPromise, sessionsPromise]);

    if (logsRes.error) {
      throw new Error(`查询复利档案失败: ${logsRes.error.message}`);
    }

    const rawRows = logsRes.rows;
    const hitRowCap = logsRes.truncated;
    const allNormalized = rawRows.map((row) => extractVaultItem(row, today));
    const visiblePool = includeMicro
      ? allNormalized
      : allNormalized.filter((item) => !item.is_micro_log);

    const dueCount = visiblePool.filter((item) => item.srs.is_due).length;
    const topTags = aggregateVaultTags(visiblePool, 16);

    const tagLower = tagParam.toLowerCase();
    const searchTagPool = visiblePool.filter((item) => {
      if (tagLower && !item.tags.some((t) => t.toLowerCase() === tagLower)) return false;
      if (queryText && !matchesVaultQuery(item, queryText)) return false;
      return true;
    });

    // Compute pillar counts AFTER search/tag filter so chip counts stay honest
    const pillarCounts = createEmptyPillarCounts();
    for (const item of searchTagPool) {
      pillarCounts[item.pillar] += 1;
    }

    const pillarFiltered = pillarFilter
      ? searchTagPool.filter((item) => item.pillar === pillarFilter)
      : searchTagPool;

    const filtered = dueOnly
      ? filterAndSortDueVaultItems(pillarFiltered)
      : pillarFiltered;

    const totalCount = filtered.length;
    const paged = filtered.slice(offset, offset + limit);
    const hasMore = offset + paged.length < totalCount;

    let daySessions: FocusSessionRecord[] | undefined;
    if (dateFilter && sessionsRes && !sessionsRes.error) {
      daySessions = ((sessionsRes.data ?? []) as FocusSessionRecord[]).filter(
        (s) => toLocalDateString(s.created_at) === dateFilter,
      );
    } else if (dateFilter) {
      daySessions = [];
    }

    return NextResponse.json<GetVaultResponse>({
      ok: true,
      items: paged,
      total_count: totalCount,
      due_count: dueCount,
      has_more: hasMore,
      pillar_counts: pillarCounts,
      top_tags: topTags,
      date_filter: dateFilter,
      day_sessions: daySessions,
      configured: true,
      warning: hitRowCap
        ? '当前范围记录已超过 3000 条，仅展示最新 3000 条；建议缩小时间范围或使用关键词检索。'
        : null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '加载复利档案库失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * PATCH /api/vault — 编辑复利卡片内容或一键加入今日盲盒（严格保留 _srs 与同步元数据）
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

  const parsed = patchVaultSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '编辑复利卡片参数校验失败',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('编辑复利档案卡片');
  }

  const input = parsed.data;
  const today = getTodayDateString();

  try {
    const { data: existing, error: fetchError } = await supabase
      .from('daily_logs')
      .select(
        'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, raw_payload, created_at',
      )
      .eq('id', input.id)
      .maybeSingle<DailyLogRecord>();

    if (fetchError) {
      throw new Error(`查询待编辑卡片失败: ${fetchError.message}`);
    }

    if (!existing) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '未找到该复利卡片或已被删除', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    const basePayload =
      existing.raw_payload && typeof existing.raw_payload === 'object' && !Array.isArray(existing.raw_payload)
        ? { ...(existing.raw_payload as Record<string, unknown>) }
        : {};

    const nextTitle = input.title ?? existing.title;
    const nextSummary = input.loot_summary ?? existing.loot_summary;
    const nextPillar = input.pillar ?? existing.pillar;

    basePayload.title = nextTitle;
    basePayload.loot_summary = nextSummary;
    basePayload.pillar = nextPillar;

    if (input.tags !== undefined) {
      const dedupTags = [...new Set(input.tags.map((t) => t.trim()).filter(Boolean))];
      basePayload.tags = dedupTags;
    }
    if (input.takeaways !== undefined) {
      basePayload.takeaways = input.takeaways.map((t) => t.trim()).filter(Boolean);
    }
    if (input.action_scenario !== undefined) {
      basePayload.action_scenario = input.action_scenario;
    }
    if (input.review_question !== undefined) {
      basePayload.review_question = input.review_question;
    }
    if (input.full_notes !== undefined) {
      basePayload.full_notes = input.full_notes;
    }

    const finalPayload = input.enqueue_review
      ? computeUpdatedSrsPayload(basePayload, 'enqueue_today', today).nextRawPayload
      : basePayload;

    const { data: updated, error: updateError } = await supabase
      .from('daily_logs')
      .update({
        title: nextTitle,
        loot_summary: nextSummary,
        pillar: nextPillar,
        raw_payload: finalPayload,
      })
      .eq('id', input.id)
      .select(
        'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, raw_payload, created_at',
      )
      .single<DailyLogRecord>();

    if (updateError || !updated) {
      throw new Error(`保存复利卡片失败: ${updateError?.message ?? '未知错误'}`);
    }

    return NextResponse.json<PatchVaultResponse>({
      ok: true,
      item: extractVaultItem(updated, today),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '编辑复利卡片失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/vault?id=<uuid> — 安全删除复利卡片并回退 XP（禁止直接删健身关联战利品）
 */
export async function DELETE(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  let candidateId = request.nextUrl.searchParams.get('id');
  if (!candidateId) {
    const rawText = await request.text().catch(() => '');
    if (rawText.trim()) {
      let body: unknown;
      try {
        body = JSON.parse(rawText);
      } catch {
        return NextResponse.json<ApiErrorResponse>(
          { ok: false, error: '请求体必须是有效的 JSON 格式', code: 'INVALID_JSON' },
          { status: 400 },
        );
      }
      if (body && typeof body === 'object' && 'id' in body && typeof (body as { id?: unknown }).id === 'string') {
        candidateId = (body as { id: string }).id;
      }
    }
  }

  const parsedId = uuidSchema.safeParse(candidateId ?? '');
  if (!parsedId.success) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '请提供有效的复利卡片 id（UUID）', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('删除复利档案卡片');
  }

  try {
    const { data: existing, error: fetchError } = await supabase
      .from('daily_logs')
      .select('id, xp_earned, raw_payload')
      .eq('id', parsedId.data)
      .maybeSingle<{ id: string; xp_earned: number; raw_payload: unknown }>();

    if (fetchError) {
      throw new Error(`查询待删除卡片失败: ${fetchError.message}`);
    }

    if (!existing) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '未找到该复利卡片或已被删除', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    if (isWorkoutLinkedLog(existing.raw_payload)) {
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: '该记录关联健身训练组，请前往「健身」栏目删除对应组数以保持数据一致',
          code: 'LINKED_WORKOUT_LOG',
        },
        { status: 409 },
      );
    }

    const { data: deleted, error: deleteError } = await supabase
      .from('daily_logs')
      .delete()
      .eq('id', parsedId.data)
      .select('id')
      .maybeSingle<{ id: string }>();

    if (deleteError) {
      throw new Error(`删除复利卡片失败: ${deleteError.message}`);
    }

    if (!deleted) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '未找到该复利卡片或已被删除', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    const xpToRevert = Math.max(0, Number(existing.xp_earned) || 0);
    let totalXp = 0;
    if (xpToRevert > 0) {
      const updatedStats = await addXpToUserStats(
        supabase,
        -xpToRevert,
        getTodayDateString(),
      );
      totalXp = updatedStats.total_xp;
    } else {
      const { data: statsRow } = await supabase
        .from('user_stats')
        .select('total_xp')
        .eq('id', 1)
        .maybeSingle<{ total_xp: number }>();
      totalXp = Number(statsRow?.total_xp) || 0;
    }

    return NextResponse.json<DeleteVaultResponse>({
      ok: true,
      id: parsedId.data,
      xp_reverted: xpToRevert,
      total_xp: totalXp,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '删除复利卡片失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
