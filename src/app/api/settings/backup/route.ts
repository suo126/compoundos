import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { ApiErrorResponse } from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import {
  deduplicateVocabCardsForRestore,
  deduplicateVocabQueueForRestore,
  isForbiddenBackupSettingKey,
  MAX_BACKUP_BYTES,
  restoreRequestSchema,
} from '@/lib/backup-schema';
import {
  fetchAllRowsPaginated,
  getSupabaseClient,
  getTodayDateString,
  supabaseNotConfiguredResponse,
} from '@/lib/supabase';

const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' };

/**
 * GET /api/settings/backup
 * 导出全站结构化 JSON 数据备份快照（全表分页突破 1000 行截断、显式暴露分表错误与截断状态、no-store 禁止缓存）。
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request, { forceSessionVersionSync: true });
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
      fetchAllRowsPaginated(
        (from, to) =>
          supabase.from('app_settings').select('*').order('key', { ascending: true }).range(from, to),
        { maxRows: 2500 },
      ),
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
        { maxRows: 10_000 },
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
      fetchAllRowsPaginated(
        (from, to) =>
          supabase
            .from('coding_milestones')
            .select('*')
            .order('sort_order', { ascending: true })
            .range(from, to),
        { maxRows: 1000 },
      ),
      fetchAllRowsPaginated(
        (from, to) =>
          supabase
            .from('books')
            .select('*')
            .order('updated_at', { ascending: false })
            .range(from, to),
        { maxRows: 2000 },
      ),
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
        { maxRows: 4000 },
      ),
      fetchAllRowsPaginated(
        (from, to) =>
          supabase
            .from('weekly_commitments')
            .select('*')
            .order('created_at', { ascending: false })
            .range(from, to),
        { maxRows: 2000 },
      ),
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
          console.error(`[backup:export] ${name} error:`, res.error.message);
          errors[name] = '读取失败';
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
          console.error(`[backup:export] ${name} error:`, res.error.message);
          errors[name] = '读取失败';
        }
        return [];
      }
      return res.rows;
    };

    const rawAppSettings = checkPaged<{ key?: unknown }>('app_settings', settingsRes);
    const data = {
      app_settings: rawAppSettings.filter(
        (row) => typeof row.key === 'string' && !isForbiddenBackupSettingKey(row.key),
      ),
      user_stats: checkDirect('user_stats', statsRes),
      daily_logs: checkPaged('daily_logs', logsRes),
      focus_sessions: checkPaged('focus_sessions', sessionsRes),
      vocab_queue: checkPaged('vocab_queue', vocabQueueRes, true),
      vocab_cards: checkPaged('vocab_cards', vocabCardsRes, true),
      coding_milestones: checkPaged('coding_milestones', milestonesRes, true),
      books: checkPaged('books', booksRes, true),
      reading_inbox: checkPaged('reading_inbox', inboxRes, true),
      workout_logs: checkPaged('workout_logs', workoutsRes, true),
      fitness_daily: checkPaged('fitness_daily', fitnessDailyRes, true),
      weekly_commitments: checkPaged('weekly_commitments', commitmentsRes, true),
    };

    const truncated: Record<string, boolean> = {};
    if (settingsRes.truncated) truncated.app_settings = true;
    if (logsRes.truncated) truncated.daily_logs = true;
    if (sessionsRes.truncated) truncated.focus_sessions = true;
    if (vocabQueueRes.truncated) truncated.vocab_queue = true;
    if (vocabCardsRes.truncated) truncated.vocab_cards = true;
    if (milestonesRes.truncated) truncated.coding_milestones = true;
    if (booksRes.truncated) truncated.books = true;
    if (inboxRes.truncated) truncated.reading_inbox = true;
    if (workoutsRes.truncated) truncated.workout_logs = true;
    if (fitnessDailyRes.truncated) truncated.fitness_daily = true;
    if (commitmentsRes.truncated) truncated.weekly_commitments = true;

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
    console.error('[backup:export] internal error:', err);
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '生成全站数据备份失败，请稍后重试', code: 'INTERNAL_ERROR' },
      { status: 500, headers: NO_STORE_HEADERS },
    );
  }
}

/**
 * POST /api/settings/backup
 * 严格列白名单校验 + 规范化去重 + 大批次 upsert 恢复全站 JSON 备份快照（支持 dry_run 预览）。
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request, { forceSessionVersionSync: true });
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('恢复全站数据备份');
  }

  // 先检查 Content-Length，避免超大请求体先读入内存引发 Worker OOM
  const contentLength = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_BACKUP_BYTES) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '备份文件超过 15MB 限制，请分批导入', code: 'PAYLOAD_TOO_LARGE' },
      { status: 413 },
    );
  }

  let rawBody: unknown;
  try {
    const text = await request.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_BACKUP_BYTES) {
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
        error: '备份文件字段校验失败，请确认使用 CompoundOS 导出的标准 JSON 且未包含非法链接或字段',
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

  // 使用 500 行/批减少 Workers 子请求数量，避免超过单次请求子请求限额
  const upsertBatches = async (
    table: string,
    rows: Array<Record<string, unknown>> | undefined,
    onConflict: string,
    optionalFallbackColumns?: string[],
  ) => {
    if (!rows || rows.length === 0) {
      restored[table] = 0;
      return;
    }
    let done = 0;
    for (let i = 0; i < rows.length; i += 500) {
      let chunk = rows.slice(i, i + 500);
      let { error } = await supabase.from(table).upsert(chunk, { onConflict });

      // 兼容尚未执行 migration_v6 的旧表结构（剔除新增可选列重试一次）
      if (
        error &&
        optionalFallbackColumns &&
        optionalFallbackColumns.length > 0 &&
        (error.code === '42703' || error.code === 'PGRST204')
      ) {
        chunk = chunk.map((r) => {
          const copy = { ...r };
          for (const col of optionalFallbackColumns) {
            delete copy[col];
          }
          return copy;
        });
        const retry = await supabase.from(table).upsert(chunk, { onConflict });
        error = retry.error;
      }

      if (error) {
        console.error(`[backup:restore] ${table} upsert error:`, error.message);
        errors[table] = '写入失败，请检查表结构迁移是否最新';
        break;
      }
      done += chunk.length;
    }
    restored[table] = done;
  };

  // 对 vocab_queue 与 vocab_cards 先按规范化词条映射到现有 UUID，消除 23505 中途崩溃
  let safeVocabQueue = data.vocab_queue;
  if (safeVocabQueue && safeVocabQueue.length > 0) {
    const existingQueue = await fetchAllRowsPaginated<{ id: string; word: string }>(
      (from, to) => supabase.from('vocab_queue').select('id, word').range(from, to),
      { maxRows: 10_000 },
    );
    if (!existingQueue.error) {
      safeVocabQueue = deduplicateVocabQueueForRestore(safeVocabQueue, existingQueue.rows);
    }
  }

  let safeVocabCards = data.vocab_cards;
  if (safeVocabCards && safeVocabCards.length > 0) {
    const existingCards = await fetchAllRowsPaginated<{ id: string; deck: string; word: string }>(
      (from, to) => supabase.from('vocab_cards').select('id, deck, word').range(from, to),
      { maxRows: 10_000 },
    );
    if (!existingCards.error) {
      safeVocabCards = deduplicateVocabCardsForRestore(safeVocabCards, existingCards.rows);
    }
  }

  await upsertBatches('app_settings', data.app_settings, 'key');
  await upsertBatches('user_stats', data.user_stats, 'id');
  await upsertBatches('daily_logs', data.daily_logs, 'id', ['idempotency_key']);
  await upsertBatches('focus_sessions', data.focus_sessions, 'id', ['idempotency_key']);
  await upsertBatches('vocab_queue', safeVocabQueue, 'id');
  await upsertBatches('vocab_cards', safeVocabCards, 'id');
  await upsertBatches('coding_milestones', data.coding_milestones, 'id', ['source_url']);
  await upsertBatches('books', data.books, 'id', ['toc_json']);
  await upsertBatches('reading_inbox', data.reading_inbox, 'id');
  await upsertBatches('workout_logs', data.workout_logs, 'id');
  await upsertBatches('fitness_daily', data.fitness_daily, 'log_date', ['supplement_bonus_awarded']);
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
