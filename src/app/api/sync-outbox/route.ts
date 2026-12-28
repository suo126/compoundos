import { NextResponse, type NextRequest } from 'next/server';
import type { ApiErrorResponse, CheckoutPayload } from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { appendToGoogleSheets, appendToMonthlyGoogleDoc } from '@/lib/google';
import { createNotionKnowledgeCard } from '@/lib/notion';
import { getSupabaseClient, supabaseNotConfiguredResponse } from '@/lib/supabase';
import {
  classifySyncReplayResult,
  isProcessingLockStale,
  isValidSyncOutboxChannel,
  type SyncOutboxChannel,
  type SyncOutboxStatus,
} from '@/lib/sync-outbox-helpers';

interface SyncOutboxRow {
  id: string;
  channel: SyncOutboxChannel;
  daily_log_id: string | null;
  payload: Record<string, unknown>;
  last_error: string | null;
  attempts: number;
  status: SyncOutboxStatus;
  created_at: string;
  updated_at: string;
}

const MAX_REPLAY_BATCH = 10;
const MAX_ATTEMPTS = 5;
const PROCESSING_LOCK_TTL_MS = 2 * 60 * 1000;

// In-isolate guard preventing concurrent replays inside the same worker isolate
const inFlightOutboxIds = new Set<string>();

function isMissingOutboxTable(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return err.code === '42P01' || err.code === 'PGRST205';
}

function isStatusCheckConstraintError(
  err: { code?: string; message?: string } | null,
): boolean {
  if (!err) return false;
  return err.code === '23514' || /sync_outbox_status_check|violates check constraint/i.test(err.message ?? '');
}

function extractOutboxTitle(payload: Record<string, unknown> | null | undefined): string {
  const inner = payload?.payload as { title?: unknown } | undefined;
  return typeof inner?.title === 'string' && inner.title.trim()
    ? inner.title.trim().slice(0, 120)
    : '未命名同步任务';
}

function extractOutboxLogDate(payload: Record<string, unknown> | null | undefined, fallbackIso: string): string {
  return typeof payload?.logDate === 'string' && payload.logDate.trim()
    ? payload.logDate.trim()
    : fallbackIso.slice(0, 10);
}

/**
 * 原子抢占一条 sync_outbox 任务锁：
 * 1) 优先写入 status = 'processing'（需 migration_v6 扩展约束，乐观锁 WHERE status = expectedStatus）
 * 2) 若数据库尚未升级 CHECK 约束（23514），优雅降级为 updated_at 乐观 CAS + payload._processing_lock_until
 */
async function claimOutboxRowLock(
  supabase: NonNullable<ReturnType<typeof getSupabaseClient>>,
  row: SyncOutboxRow,
  expectedStatuses: readonly SyncOutboxStatus[],
): Promise<{ claimed: boolean; usedProcessingStatus: boolean }> {
  if (inFlightOutboxIds.has(row.id)) {
    return { claimed: false, usedProcessingStatus: false };
  }
  inFlightOutboxIds.add(row.id);

  const nowMs = Date.now();
  const lockUntilIso = new Date(nowMs + PROCESSING_LOCK_TTL_MS).toISOString();

  // Check fallback payload lock if row is still 'pending' on unmigrated DB
  const existingLockUntil =
    typeof row.payload?._processing_lock_until === 'string'
      ? Date.parse(row.payload._processing_lock_until)
      : 0;
  if (existingLockUntil > nowMs) {
    inFlightOutboxIds.delete(row.id);
    return { claimed: false, usedProcessingStatus: false };
  }

  try {
    const { data: claimedRows, error: claimErr } = await supabase
      .from('sync_outbox')
      .update({
        status: 'processing',
        updated_at: new Date(nowMs).toISOString(),
      })
      .eq('id', row.id)
      .in('status', [...expectedStatuses])
      .select('id');

    if (!claimErr) {
      const ok = Array.isArray(claimedRows) && claimedRows.length > 0;
      if (!ok) inFlightOutboxIds.delete(row.id);
      return { claimed: ok, usedProcessingStatus: ok };
    }

    if (isStatusCheckConstraintError(claimErr)) {
      const nextPayload = {
        ...(row.payload ?? {}),
        _processing_lock_until: lockUntilIso,
      };
      const { data: casRows, error: casErr } = await supabase
        .from('sync_outbox')
        .update({
          payload: nextPayload,
          updated_at: new Date(nowMs).toISOString(),
        })
        .eq('id', row.id)
        .eq('updated_at', row.updated_at)
        .in('status', [...expectedStatuses])
        .select('id');

      if (!casErr && Array.isArray(casRows) && casRows.length > 0) {
        return { claimed: true, usedProcessingStatus: false };
      }
    }

    inFlightOutboxIds.delete(row.id);
    return { claimed: false, usedProcessingStatus: false };
  } catch {
    inFlightOutboxIds.delete(row.id);
    return { claimed: false, usedProcessingStatus: false };
  }
}

function stripProcessingLockMeta(payload: Record<string, unknown> | null | undefined): Record<string, unknown> {
  const next = { ...(payload ?? {}) };
  delete next._processing_lock_until;
  return next;
}

/**
 * GET /api/sync-outbox — 查看外部同步死信队列中待补发 / 处理中 / 已放弃条目
 */
export async function GET(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return NextResponse.json({
      ok: true,
      configured: false,
      pending_count: 0,
      abandoned_count: 0,
      items: [],
    });
  }

  const channelParam = request.nextUrl.searchParams.get('channel')?.trim().toLowerCase();
  if (channelParam && !isValidSyncOutboxChannel(channelParam)) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '无效的同步通道，仅支持 notion / sheets / docs', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }

  try {
    let query = supabase
      .from('sync_outbox')
      .select('id, channel, daily_log_id, payload, last_error, attempts, status, created_at, updated_at')
      .in('status', ['pending', 'processing', 'abandoned'])
      .order('created_at', { ascending: true })
      .limit(50);

    if (channelParam) {
      query = query.eq('channel', channelParam);
    }

    const { data, error } = await query;

    if (error) {
      if (isMissingOutboxTable(error)) {
        return NextResponse.json({
          ok: true,
          configured: true,
          pending_count: 0,
          abandoned_count: 0,
          items: [],
          migration_pending: true,
        });
      }
      throw new Error(error.message);
    }

    const rows = (data ?? []) as SyncOutboxRow[];
    const pendingCount = rows.filter((r) => r.status === 'pending' || r.status === 'processing').length;
    const abandonedCount = rows.filter((r) => r.status === 'abandoned').length;

    const sanitizedItems = rows.map((row) => ({
      id: row.id,
      channel: row.channel,
      daily_log_id: row.daily_log_id,
      title: extractOutboxTitle(row.payload),
      log_date: extractOutboxLogDate(row.payload, row.created_at),
      last_error: row.last_error,
      attempts: row.attempts,
      status: row.status,
      created_at: row.created_at,
      updated_at: row.updated_at,
    }));

    return NextResponse.json({
      ok: true,
      configured: true,
      pending_count: pendingCount,
      abandoned_count: abandonedCount,
      items: sanitizedItems,
    });
  } catch (err) {
    console.error('[sync-outbox:GET] error:', err);
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '读取同步死信队列失败', code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * POST /api/sync-outbox — 原子加锁重放外部同步失败任务，支持按 channel 或单条 id 定向重放
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('重放外部同步队列');
  }

  let channelFilter: SyncOutboxChannel | null = null;
  let itemIdFilter: string | null = null;
  let includeAbandoned = false;

  const rawText = await request.text().catch(() => '');
  if (rawText.trim()) {
    try {
      const parsed = JSON.parse(rawText) as {
        channel?: unknown;
        id?: unknown;
        include_abandoned?: unknown;
      };
      if (parsed.channel !== undefined && parsed.channel !== null && parsed.channel !== '') {
        const ch = String(parsed.channel).trim().toLowerCase();
        if (!isValidSyncOutboxChannel(ch)) {
          return NextResponse.json<ApiErrorResponse>(
            { ok: false, error: '无效的同步通道，仅支持 notion / sheets / docs', code: 'VALIDATION_ERROR' },
            { status: 400 },
          );
        }
        channelFilter = ch;
      }
      if (typeof parsed.id === 'string' && parsed.id.trim()) {
        itemIdFilter = parsed.id.trim();
        includeAbandoned = true;
      }
      if (parsed.include_abandoned === true) {
        includeAbandoned = true;
      }
    } catch {
      return NextResponse.json<ApiErrorResponse>(
        { ok: false, error: '请求体必须是有效的 JSON 格式', code: 'INVALID_JSON' },
        { status: 400 },
      );
    }
  }

  try {
    const queryStatuses: SyncOutboxStatus[] = includeAbandoned
      ? ['pending', 'processing', 'abandoned']
      : ['pending', 'processing'];

    let query = supabase
      .from('sync_outbox')
      .select('id, channel, daily_log_id, payload, last_error, attempts, status, created_at, updated_at')
      .in('status', queryStatuses)
      .order('created_at', { ascending: true })
      .limit(MAX_REPLAY_BATCH);

    if (channelFilter) {
      query = query.eq('channel', channelFilter);
    }
    if (itemIdFilter) {
      query = query.eq('id', itemIdFilter);
    }

    const { data: rows, error } = await query;

    if (error) {
      if (isMissingOutboxTable(error)) {
        return NextResponse.json({
          ok: true,
          processed: 0,
          resolved: 0,
          skipped: 0,
          failed: 0,
          abandoned: 0,
          locked_skipped: 0,
        });
      }
      throw new Error(error.message);
    }

    const candidates = (rows ?? []) as SyncOutboxRow[];
    let processed = 0;
    let resolved = 0;
    let skipped = 0;
    let failed = 0;
    let abandoned = 0;
    let lockedSkipped = 0;
    const nowMs = Date.now();

    for (const row of candidates) {
      // Skip fresh 'processing' rows held by another worker; reclaim stale ones (>2min)
      if (
        row.status === 'processing' &&
        !isProcessingLockStale(row.updated_at, nowMs, PROCESSING_LOCK_TTL_MS)
      ) {
        lockedSkipped += 1;
        continue;
      }

      const expectedStatuses: SyncOutboxStatus[] =
        row.status === 'processing'
          ? ['processing']
          : row.status === 'abandoned'
            ? ['abandoned']
            : ['pending'];

      const { claimed, usedProcessingStatus } = await claimOutboxRowLock(
        supabase,
        row,
        expectedStatuses,
      );
      if (!claimed) {
        lockedSkipped += 1;
        continue;
      }

      processed += 1;
      const cleanPayload = stripProcessingLockMeta(row.payload);

      try {
        const checkoutPayload = cleanPayload.payload as CheckoutPayload | undefined;
        const logDate = extractOutboxLogDate(cleanPayload, row.created_at);
        const createdAt =
          typeof cleanPayload.createdAt === 'string'
            ? cleanPayload.createdAt
            : row.created_at;

        if (!checkoutPayload || typeof checkoutPayload.title !== 'string') {
          await supabase
            .from('sync_outbox')
            .update({
              status: 'abandoned',
              payload: cleanPayload,
              last_error: '缺少有效 CheckoutPayload',
            })
            .eq('id', row.id);
          abandoned += 1;
          continue;
        }

        // 幂等保护：检查关联 daily_logs 是否已写入对应外部引用（含 Sheets 去重标记）
        if (row.daily_log_id) {
          const { data: logRow } = await supabase
            .from('daily_logs')
            .select('notion_url, doc_ref, raw_payload')
            .eq('id', row.daily_log_id)
            .maybeSingle<{
              notion_url: string | null;
              doc_ref: string | null;
              raw_payload: Record<string, unknown> | null;
            }>();
          const alreadySyncedSheets = Boolean(
            logRow?.raw_payload &&
              typeof logRow.raw_payload === 'object' &&
              (logRow.raw_payload as Record<string, unknown>)._sheets_synced === true,
          );
          if (
            (row.channel === 'notion' && logRow?.notion_url) ||
            (row.channel === 'docs' && logRow?.doc_ref) ||
            (row.channel === 'sheets' && alreadySyncedSheets)
          ) {
            await supabase
              .from('sync_outbox')
              .update({
                status: 'resolved',
                payload: cleanPayload,
                last_error: null,
              })
              .eq('id', row.id);
            resolved += 1;
            continue;
          }
        }

        let result: {
          status: 'ok' | 'skipped' | 'error';
          error?: string | null;
          ref?: string | null;
        };
        try {
          if (row.channel === 'notion') {
            result = await createNotionKnowledgeCard(checkoutPayload, { logDate });
          } else if (row.channel === 'sheets') {
            result = await appendToGoogleSheets(checkoutPayload, {
              logDate,
              createdAt,
              xpEarned: Number(cleanPayload.xpEarned) || 30,
              durationMinutes:
                typeof cleanPayload.durationMinutes === 'number'
                  ? cleanPayload.durationMinutes
                  : undefined,
              dedupeBeforeAppend: true,
            });
          } else {
            result = await appendToMonthlyGoogleDoc(checkoutPayload, {
              logDate,
              createdAt,
            });
          }
        } catch (e) {
          result = {
            status: 'error',
            error: e instanceof Error ? e.message : '重放异常',
          };
        }

        const effectiveAttempts = row.status === 'abandoned' ? 0 : row.attempts;
        const classification = classifySyncReplayResult(
          result.status,
          effectiveAttempts,
          MAX_ATTEMPTS,
        );

        await supabase
          .from('sync_outbox')
          .update({
            status: classification.nextStatus,
            attempts: classification.nextAttempts,
            payload: cleanPayload,
            last_error: classification.clearError
              ? null
              : (result.error ?? (classification.outcome === 'skipped' ? '通道未配置，已保留待补发' : '外部同步重放失败')).slice(
                  0,
                  1000,
                ),
          })
          .eq('id', row.id);

        if (classification.outcome === 'resolved') {
          if (row.daily_log_id) {
            if (row.channel === 'notion' && result.ref) {
              await supabase
                .from('daily_logs')
                .update({ notion_url: result.ref })
                .eq('id', row.daily_log_id);
            } else if (row.channel === 'docs' && result.ref) {
              await supabase
                .from('daily_logs')
                .update({ doc_ref: result.ref })
                .eq('id', row.daily_log_id);
            } else if (row.channel === 'sheets') {
              const { data: logRow } = await supabase
                .from('daily_logs')
                .select('raw_payload')
                .eq('id', row.daily_log_id)
                .maybeSingle<{ raw_payload: Record<string, unknown> | null }>();
              if (logRow) {
                const baseRaw =
                  logRow.raw_payload && typeof logRow.raw_payload === 'object'
                    ? logRow.raw_payload
                    : {};
                await supabase
                  .from('daily_logs')
                  .update({
                    raw_payload: {
                      ...baseRaw,
                      _sheets_synced: true,
                      _sheets_ref: result.ref ?? 'Daily_Logs',
                    },
                  })
                  .eq('id', row.daily_log_id);
              }
            }
          }
          resolved += 1;
        } else if (classification.outcome === 'skipped') {
          skipped += 1;
        } else if (classification.outcome === 'abandoned') {
          abandoned += 1;
        } else {
          failed += 1;
        }
      } catch (rowErr) {
        // Ensure lock is released on unexpected exception
        await supabase
          .from('sync_outbox')
          .update({
            status: usedProcessingStatus ? 'pending' : row.status,
            payload: cleanPayload,
            last_error: (rowErr instanceof Error ? rowErr.message : '重放处理异常').slice(0, 1000),
          })
          .eq('id', row.id);
        failed += 1;
      } finally {
        inFlightOutboxIds.delete(row.id);
      }
    }

    return NextResponse.json({
      ok: true,
      processed,
      resolved,
      skipped,
      failed,
      abandoned,
      locked_skipped: lockedSkipped,
    });
  } catch (err) {
    console.error('[sync-outbox:POST] error:', err);
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '重放同步队列失败，请稍后重试', code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/sync-outbox?id=<uuid> — 手动丢弃已放弃或不再需要的同步死信条目
 */
export async function DELETE(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const id = request.nextUrl.searchParams.get('id')?.trim();
  if (!id) {
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '缺少待删除的同步任务 id', code: 'VALIDATION_ERROR' },
      { status: 400 },
    );
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('删除同步死信条目');
  }

  try {
    const { error } = await supabase.from('sync_outbox').delete().eq('id', id);
    if (error && !isMissingOutboxTable(error)) {
      throw new Error(error.message);
    }
    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error('[sync-outbox:DELETE] error:', err);
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '删除同步死信条目失败', code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
