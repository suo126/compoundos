import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { ApiErrorResponse } from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  fetchAllRowsPaginated,
  getSupabaseClient,
  getTodayDateString,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

const restoreRequestSchema = z.object({
  dry_run: z.boolean().optional().default(true),
  data: z.object({
    app_settings: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
    user_stats: z.array(z.record(z.string(), z.unknown())).max(5).optional(),
    daily_logs: z.array(z.record(z.string(), z.unknown())).max(10_000).optional(),
    focus_sessions: z.array(z.record(z.string(), z.unknown())).max(10_000).optional(),
    vocab_queue: z.array(z.record(z.string(), z.unknown())).max(10_000).optional(),
    vocab_cards: z.array(z.record(z.string(), z.unknown())).max(10_000).optional(),
    coding_milestones: z.array(z.record(z.string(), z.unknown())).max(500).optional(),
    books: z.array(z.record(z.string(), z.unknown())).max(1000).optional(),
    reading_inbox: z.array(z.record(z.string(), z.unknown())).max(5000).optional(),
    workout_logs: z.array(z.record(z.string(), z.unknown())).max(10_000).optional(),
    fitness_daily: z.array(z.record(z.string(), z.unknown())).max(2000).optional(),
    weekly_commitments: z.array(z.record(z.string(), z.unknown())).max(1000).optional(),
  }),
});

/**
 * GET /api/settings/backup
 * 导出全站结构化 JSON 数据备份快照（分页突破 1000 行截断、显式暴露分表错误与截断状态、no-store 禁止缓存）。
 */
export async function GET(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

  const exportedAt = new Date().toISOString();
  const today = getTodayDateString();
  const supabase = getSupabaseClient();

  if (!supabase) {
    return NextResponse.json(
      {
        ok: true,
        version: 'compoundos-v8',
        exported_at: exportedAt,
        date: today,
        configured: false,
        warning: 'Supabase 未配置，当前仅导出浏览器端工作台偏好快照。',
        counts: {
          daily_logs: 0,
          focus_sessions: 0,
          vocab_queue: 0,
          vocab_cards: 0,
          coding_milestones: 0,
          books: 0,
          reading_inbox: 0,
          workout_logs: 0,
          fitness_daily: 0,
          weekly_commitments: 0,
        },
        errors: {},
        truncated: {},
        data: {
          app_settings: [],
          user_stats: [],
          daily_logs: [],
          focus_sessions: [],
          vocab_queue: [],
          vocab_cards: [],
          coding_milestones: [],
          books: [],
          reading_inbox: [],
          workout_logs: [],
          fitness_daily: [],
          weekly_commitments: [],
        },
      },
      { headers: NO_STORE_HEADERS },
    );
  }

  try {
    const [
      settingsRes,
      statsRes,
      logsRes,
      sessionsRes,
      vocabQueueRes,
      vocabCardsRes,
      milestonesRes,
      booksRes,
      inboxRes,
      workoutsRes,
      fitnessDailyRes,
      commitmentsRes,
    ] = await Promise.all([
      supabase.from('app_settings').select('*'),
      supabase.from('user_stats').select('*'),
      fetchAllRowsPaginated(
        (from, to) =>
          supabase
            .from('daily_logs')
            .select('*')
            .order('log_date', { ascending: false })
            .order('created_at', { ascending: false })
            .range(from, to),
        { maxRows: 10_000 },
      ),
      fetchAllRowsPaginated(
        (from, to) =>
          supabase
            .from('focus_sessions')
            .select('*')
            .order('created_at', { ascending: false })
            .range(from, to),
        { maxRows: 10_000 },
      ),
      fetchAllRowsPaginated(
        (from, to) =>
          supabase
            .from('vocab_queue')
            .select('*')
            .order('created_at', { ascending: false })
            .range(from, to),
        { maxRows: 5000 },
      ),
      fetchAllRowsPaginated(
        (from, to) =>
          supabase
            .from('vocab_cards')
            .select('*')
            .order('created_at', { ascending: false })
            .range(from, to),
        { maxRows: 10_000 },
      ),
      supabase.from('coding_milestones').select('*').order('sort_order', { ascending: true }),
      supabase.from('books').select('*').order('updated_at', { ascending: false }),
      fetchAllRowsPaginated(
        (from, to) =>
          supabase
            .from('reading_inbox')
            .select('*')
            .order('created_at', { ascending: false })
            .range(from, to),
        { maxRows: 5000 },
      ),
      fetchAllRowsPaginated(
        (from, to) =>
          supabase
            .from('workout_logs')
            .select('*')
            .order('log_date', { ascending: false })
            .range(from, to),
        { maxRows: 10_000 },
      ),
      fetchAllRowsPaginated(
        (from, to) =>
          supabase
            .from('fitness_daily')
            .select('*')
            .order('log_date', { ascending: false })
            .range(from, to),
        { maxRows: 2000 },
      ),
      supabase
        .from('weekly_commitments')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(500),
    ]);

    const errors: Record<string, string> = {};
    const checkDirect = <T>(
      name: string,
      res: { data: T[] | null; error: { message: string; code?: string } | null },
      optional = false,
    ): T[] => {
      if (res.error) {
        const missingTable = res.error.code === '42P01' || res.error.code === 'PGRST205';
        if (!optional || !missingTable) {
          errors[name] = res.error.message;
        }
        return [];
      }
      return Array.isArray(res.data) ? res.data : [];
    };

    const checkPaged = <T>(
      name: string,
      res: { rows: T[]; truncated: boolean; error: { message: string; code?: string } | null },
      optional = false,
    ): T[] => {
      if (res.error) {
        const missingTable = res.error.code === '42P01' || res.error.code === 'PGRST205';
        if (!optional || !missingTable) {
          errors[name] = res.error.message;
        }
        return [];
      }
      return res.rows;
    };

    const data = {
      app_settings: checkDirect('app_settings', settingsRes),
      user_stats: checkDirect('user_stats', statsRes),
      daily_logs: checkPaged('daily_logs', logsRes),
      focus_sessions: checkPaged('focus_sessions', sessionsRes),
      vocab_queue: checkPaged('vocab_queue', vocabQueueRes, true),
      vocab_cards: checkPaged('vocab_cards', vocabCardsRes, true),
      coding_milestones: checkDirect('coding_milestones', milestonesRes, true),
      books: checkDirect('books', booksRes, true),
      reading_inbox: checkPaged('reading_inbox', inboxRes, true),
      workout_logs: checkPaged('workout_logs', workoutsRes, true),
      fitness_daily: checkPaged('fitness_daily', fitnessDailyRes, true),
      weekly_commitments: checkDirect('weekly_commitments', commitmentsRes, true),
    };

    const truncated: Record<string, boolean> = {};
    if (logsRes.truncated) truncated.daily_logs = true;
    if (sessionsRes.truncated) truncated.focus_sessions = true;
    if (vocabQueueRes.truncated) truncated.vocab_queue = true;
    if (vocabCardsRes.truncated) truncated.vocab_cards = true;
    if (inboxRes.truncated) truncated.reading_inbox = true;
    if (workoutsRes.truncated) truncated.workout_logs = true;
    if (fitnessDailyRes.truncated) truncated.fitness_daily = true;

    const hasErrors = Object.keys(errors).length > 0;
    const hasTruncated = Object.keys(truncated).length > 0;

    return NextResponse.json(
      {
        ok: true,
        version: 'compoundos-v8',
        exported_at: exportedAt,
        date: today,
        configured: true,
        warning: hasErrors
          ? `部分数据表读取失败（${Object.keys(errors).join(', ')}），请检查 errors 明细`
          : hasTruncated
            ? `部分超大数据表已达单次导出上限（${Object.keys(truncated).join(', ')}）`
            : null,
        counts: {
          daily_logs: data.daily_logs.length,
          focus_sessions: data.focus_sessions.length,
          vocab_queue: data.vocab_queue.length,
          vocab_cards: data.vocab_cards.length,
          coding_milestones: data.coding_milestones.length,
          books: data.books.length,
          reading_inbox: data.reading_inbox.length,
          workout_logs: data.workout_logs.length,
          fitness_daily: data.fitness_daily.length,
          weekly_commitments: data.weekly_commitments.length,
        },
        errors,
        truncated,
        data,
      },
      { headers: NO_STORE_HEADERS },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : '生成全站数据备份失败';
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: message, code: 'INTERNAL_ERROR' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

/**
 * POST /api/settings/backup
 * 幂等恢复全站 JSON 备份快照（支持 dry_run 预览与分批 upsert 恢复）。
 */
export async function POST(request: NextRequest) {
  const authError = requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('恢复全站数据备份');
  }

  let rawBody: unknown;
  try {
    const text = await request.text();
    if (text.length > 15 * 1024 * 1024) {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '备份文件超过 15MB 限制，请分批导入', code: 'PAYLOAD_TOO_LARGE' },
        { status: 413 },
      );
    }
    rawBody = JSON.parse(text);
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '备份内容必须是有效的 JSON 格式', code: 'INVALID_JSON' },
      { status: 400 },
    );
  }

  const parsed = restoreRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '备份文件结构校验失败，请确认使用 CompoundOS 导出的标准 JSON',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  const { dry_run, data } = parsed.data;
  const previewCounts: Record<string, number> = {
    app_settings: data.app_settings?.length ?? 0,
    user_stats: data.user_stats?.length ?? 0,
    daily_logs: data.daily_logs?.length ?? 0,
    focus_sessions: data.focus_sessions?.length ?? 0,
    vocab_queue: data.vocab_queue?.length ?? 0,
    vocab_cards: data.vocab_cards?.length ?? 0,
    coding_milestones: data.coding_milestones?.length ?? 0,
    books: data.books?.length ?? 0,
    reading_inbox: data.reading_inbox?.length ?? 0,
    workout_logs: data.workout_logs?.length ?? 0,
    fitness_daily: data.fitness_daily?.length ?? 0,
    weekly_commitments: data.weekly_commitments?.length ?? 0,
  };

  if (dry_run) {
    return NextResponse.json(
      {
        ok: true,
        dry_run: true,
        counts: previewCounts,
        total_rows: Object.values(previewCounts).reduce((a, b) => a + b, 0),
      },
      { headers: NO_STORE_HEADERS },
    );
  }

  const restored: Record<string, number> = {};
  const errors: Record<string, string> = {};

  const upsertBatches = async (
    table: string,
    rows: Array<Record<string, unknown>> | undefined,
    onConflict: string,
  ) => {
    if (!rows || rows.length === 0) {
      restored[table] = 0;
      return;
    }
    let done = 0;
    for (let i = 0; i < rows.length; i += 200) {
      const chunk = rows.slice(i, i + 200);
      const { error } = await supabase.from(table).upsert(chunk, { onConflict });
      if (error) {
        errors[table] = error.message;
        break;
      }
      done += chunk.length;
    }
    restored[table] = done;
  };

  await upsertBatches('app_settings', data.app_settings, 'key');
  await upsertBatches('user_stats', data.user_stats, 'id');
  await upsertBatches('daily_logs', data.daily_logs, 'id');
  await upsertBatches('focus_sessions', data.focus_sessions, 'id');
  await upsertBatches('vocab_queue', data.vocab_queue, 'id');
  await upsertBatches('vocab_cards', data.vocab_cards, 'id');
  await upsertBatches('coding_milestones', data.coding_milestones, 'id');
  await upsertBatches('books', data.books, 'id');
  await upsertBatches('reading_inbox', data.reading_inbox, 'id');
  await upsertBatches('workout_logs', data.workout_logs, 'id');
  await upsertBatches('fitness_daily', data.fitness_daily, 'log_date');
  await upsertBatches('weekly_commitments', data.weekly_commitments, 'id');

  const ok = Object.keys(errors).length === 0;
  return NextResponse.json(
    {
      ok,
      dry_run: false,
      restored,
      errors,
      error: ok ? undefined : `部分表恢复失败: ${Object.keys(errors).join(', ')}`,
    },
    { status: ok ? 200 : 207, headers: NO_STORE_HEADERS },
  );
}
