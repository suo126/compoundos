import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { ApiErrorResponse, DailyLogRecord } from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  fetchAllRowsPaginated,
  getSupabaseClient,
  getTodayDateString,
  supabaseNotConfiguredResponse,
  toLocalDateString,
  addDaysToDateString,
} from '@/lib/supabase';
import {
  HEATMAP_WEEKS,
  buildCardInsertRow,
  computeOutputStats,
  createCardSchema,
  mergeCardUpdate,
  rowToKnowledgeCard,
  updateCardSchema,
  type CardsResponse,
  type KnowledgeCard,
} from '@/lib/v2/output';
import { logApiError } from '@/lib/v2/api-log';
import { readJsonBody } from '@/lib/v2/route-helpers';

export const dynamic = 'force-dynamic';

const ROW_COLUMNS =
  'id, log_date, pillar, title, loot_summary, xp_earned, notion_url, doc_ref, raw_payload, created_at';

function internalError(route: string, err: unknown, fallback: string) {
  logApiError({ route, status: 500, code: 'INTERNAL_ERROR', error: err });
  const message = err instanceof Error ? err.message : fallback;
  return NextResponse.json<ApiErrorResponse>(
    { ok: false, error: message, code: 'INTERNAL_ERROR' },
    { status: 500 },
  );
}

/**
 * GET /api/output/cards — 知识库全部卡片（v2 输出 + 旧复利库卡片，排除健身组等微日志）
 * 以及首页进度：连续输出天数、本周输出、本周学习时长（focus_sessions + 手填时长）、热力图、今日到期数。
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const today = getTodayDateString();
  const supabase = getSupabaseClient();
  if (!supabase) {
    const empty: CardsResponse = {
      ok: true,
      today,
      cards: [],
      stats: computeOutputStats({ today, outputDates: [], focusSessions: [], dueCount: 0 }),
      configured: false,
      warning: '还没连接 Supabase，卡片暂时存不进去',
    };
    return NextResponse.json(empty);
  }

  try {
    const sinceForSessions = addDaysToDateString(today, -7 * HEATMAP_WEEKS);
    const [logs, sessions] = await Promise.all([
      fetchAllRowsPaginated<DailyLogRecord>(
        (from, to) =>
          supabase
            .from('daily_logs')
            .select(ROW_COLUMNS)
            .order('created_at', { ascending: false })
            .range(from, to),
        { pageSize: 1000, maxRows: 5000 },
      ),
      supabase
        .from('focus_sessions')
        .select('duration_minutes, created_at')
        .gte('created_at', `${sinceForSessions}T00:00:00Z`)
        .limit(5000),
    ]);

    if (logs.error) throw new Error(`读取知识库失败：${logs.error.message}`);

    const cards: KnowledgeCard[] = [];
    for (const row of logs.rows) {
      const card = rowToKnowledgeCard(row, today);
      if (card) cards.push(card);
    }

    const focusSessions = (sessions.data ?? []).map((s) => ({
      date: toLocalDateString(String(s.created_at)),
      minutes: Number(s.duration_minutes) || 0,
    }));

    const stats = computeOutputStats({
      today,
      outputDates: cards.map((c) => ({
        date: c.date,
        minutes: c.minutes,
        minutes_from_timer: c.minutes_from_timer,
      })),
      focusSessions,
      dueCount: cards.filter((c) => c.srs.is_due).length,
    });

    const body: CardsResponse = {
      ok: true,
      today,
      cards,
      stats,
      configured: true,
      warning: sessions.error ? '学习时长暂时读不到' : null,
    };
    return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return internalError('GET /api/output/cards', err, '读取知识库失败');
  }
}

/**
 * POST /api/output/cards — 确认入库一张知识卡片（AI 整理过的，或 AI 不可用时的原话卡片）
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const body = await readJsonBody(request, createCardSchema);
  if (!body.ok) return body.response;

  const supabase = getSupabaseClient();
  if (!supabase) return supabaseNotConfiguredResponse('保存知识卡片');

  const today = getTodayDateString();
  const row = buildCardInsertRow(body.data, today);
  const key = body.data.idempotency_key ? `v2card:${body.data.idempotency_key}` : null;

  try {
    // 幂等：同一草稿重复提交（弱网重试）直接返回已存在的卡片
    if (key) {
      const { data: existing } = await supabase
        .from('daily_logs')
        .select(ROW_COLUMNS)
        .eq('idempotency_key', key)
        .maybeSingle<DailyLogRecord>();
      if (existing) {
        return NextResponse.json({ ok: true, card: rowToKnowledgeCard(existing, today), deduped: true });
      }
    }

    const rowWithKey: Record<string, unknown> = key ? { ...row, idempotency_key: key } : row;
    let insert = await supabase
      .from('daily_logs')
      .insert(rowWithKey)
      .select(ROW_COLUMNS)
      .single<DailyLogRecord>();

    // 未执行 migration_v6（没有 idempotency_key 列）时降级为普通插入
    if (insert.error && key && /idempotency_key/i.test(insert.error.message)) {
      insert = await supabase.from('daily_logs').insert(row).select(ROW_COLUMNS).single<DailyLogRecord>();
    }
    if (insert.error || !insert.data) {
      throw new Error(`保存失败：${insert.error?.message ?? '未知错误'}`);
    }
    return NextResponse.json({ ok: true, card: rowToKnowledgeCard(insert.data, today) }, { status: 201 });
  } catch (err) {
    return internalError('POST /api/output/cards', err, '保存知识卡片失败');
  }
}

/**
 * PATCH /api/output/cards — 修改卡片内容（如稍后补 AI 整理）。保留排程 _srs 不动。
 */
export async function PATCH(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const body = await readJsonBody(request, updateCardSchema);
  if (!body.ok) return body.response;

  const supabase = getSupabaseClient();
  if (!supabase) return supabaseNotConfiguredResponse('更新知识卡片');

  const today = getTodayDateString();
  try {
    const { data: existing, error } = await supabase
      .from('daily_logs')
      .select(ROW_COLUMNS)
      .eq('id', body.data.id)
      .maybeSingle<DailyLogRecord>();
    if (error) throw new Error(`读取卡片失败：${error.message}`);
    if (!existing) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '卡片不存在或已删除', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }
    const merged = mergeCardUpdate(existing, body.data, today);
    const { data: updated, error: updateError } = await supabase
      .from('daily_logs')
      .update(merged)
      .eq('id', body.data.id)
      .select(ROW_COLUMNS)
      .single<DailyLogRecord>();
    if (updateError || !updated) throw new Error(`更新失败：${updateError?.message ?? '未知错误'}`);
    return NextResponse.json({ ok: true, card: rowToKnowledgeCard(updated, today) });
  } catch (err) {
    return internalError('PATCH /api/output/cards', err, '更新知识卡片失败');
  }
}

/**
 * DELETE /api/output/cards?id= — 删除一张卡片
 */
export async function DELETE(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const id = z.string().uuid().safeParse(new URL(request.url).searchParams.get('id') ?? '');
  if (!id.success) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '无效的卡片 ID', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }
  const supabase = getSupabaseClient();
  if (!supabase) return supabaseNotConfiguredResponse('删除知识卡片');

  const { error } = await supabase.from('daily_logs').delete().eq('id', id.data);
  if (error) return internalError('DELETE /api/output/cards', new Error(`删除失败：${error.message}`), '删除失败');
  return NextResponse.json({ ok: true, id: id.data });
}
