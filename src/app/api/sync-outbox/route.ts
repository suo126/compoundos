import { NextResponse, type NextRequest } from 'next/server';
import type { ApiErrorResponse, CheckoutPayload } from '@/types/compound';
import { requireAuth } from '@/lib/auth';
import { appendToGoogleSheets, appendToMonthlyGoogleDoc } from '@/lib/google';
import { createNotionKnowledgeCard } from '@/lib/notion';
import { getSupabaseClient, supabaseNotConfiguredResponse } from '@/lib/supabase';

interface SyncOutboxRow {
  id: string;
  channel: 'notion' | 'sheets' | 'docs';
  daily_log_id: string | null;
  payload: Record<string, unknown>;
  last_error: string | null;
  attempts: number;
  status: 'pending' | 'resolved' | 'abandoned';
  created_at: string;
  updated_at: string;
}

const MAX_REPLAY_BATCH = 10;
const MAX_ATTEMPTS = 5;

function isMissingOutboxTable(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  return err.code === '42P01' || err.code === 'PGRST205';
}

/**
 * GET /api/sync-outbox — 查看外部同步死信队列中待补发条目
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
      items: [],
    });
  }

  try {
    const { data, error } = await supabase
      .from('sync_outbox')
      .select('id, channel, daily_log_id, last_error, attempts, status, created_at, updated_at')
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .limit(50);

    if (error) {
      if (isMissingOutboxTable(error)) {
        return NextResponse.json({
          ok: true,
          configured: true,
          pending_count: 0,
          items: [],
          migration_pending: true,
        });
      }
      throw new Error(error.message);
    }

    return NextResponse.json({
      ok: true,
      configured: true,
      pending_count: (data ?? []).length,
      items: data ?? [],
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
 * POST /api/sync-outbox — 消费并重放 pending 状态的 Notion / Google Sheets / Docs 同步失败任务
 */
export async function POST(request: NextRequest) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const supabase = getSupabaseClient();
  if (!supabase) {
    return supabaseNotConfiguredResponse('重放外部同步队列');
  }

  try {
    const { data: rows, error } = await supabase
      .from('sync_outbox')
      .select('id, channel, daily_log_id, payload, last_error, attempts, status, created_at, updated_at')
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .limit(MAX_REPLAY_BATCH);

    if (error) {
      if (isMissingOutboxTable(error)) {
        return NextResponse.json({
          ok: true,
          processed: 0,
          resolved: 0,
          failed: 0,
          abandoned: 0,
        });
      }
      throw new Error(error.message);
    }

    const pending = (rows ?? []) as SyncOutboxRow[];
    let resolved = 0;
    let failed = 0;
    let abandoned = 0;

    for (const row of pending) {
      const p = row.payload ?? {};
      const checkoutPayload = p.payload as CheckoutPayload | undefined;
      const logDate = typeof p.logDate === 'string' ? p.logDate : new Date().toISOString().slice(0, 10);
      const createdAt = typeof p.createdAt === 'string' ? p.createdAt : row.created_at;

      if (!checkoutPayload || typeof checkoutPayload.title !== 'string') {
        await supabase
          .from('sync_outbox')
          .update({ status: 'abandoned', last_error: '缺少有效 CheckoutPayload' })
          .eq('id', row.id);
        abandoned += 1;
        continue;
      }

      // 幂等保护：若关联 daily_logs 已有对应外链则直接标记 resolved，防重复建卡/建档
      if (row.daily_log_id && (row.channel === 'notion' || row.channel === 'docs')) {
        const { data: logRow } = await supabase
          .from('daily_logs')
          .select('notion_url, doc_ref')
          .eq('id', row.daily_log_id)
          .maybeSingle<{ notion_url: string | null; doc_ref: string | null }>();
        if (
          (row.channel === 'notion' && logRow?.notion_url) ||
          (row.channel === 'docs' && logRow?.doc_ref)
        ) {
          await supabase
            .from('sync_outbox')
            .update({ status: 'resolved', last_error: null })
            .eq('id', row.id);
          resolved += 1;
          continue;
        }
      }

      let result: { status: 'ok' | 'skipped' | 'error'; error?: string | null; ref?: string | null };
      try {
        if (row.channel === 'notion') {
          result = await createNotionKnowledgeCard(checkoutPayload, { logDate });
        } else if (row.channel === 'sheets') {
          result = await appendToGoogleSheets(checkoutPayload, {
            logDate,
            createdAt,
            xpEarned: Number(p.xpEarned) || 30,
            durationMinutes: typeof p.durationMinutes === 'number' ? p.durationMinutes : undefined,
          });
        } else {
          result = await appendToMonthlyGoogleDoc(checkoutPayload, {
            logDate,
            createdAt,
          });
        }
      } catch (e) {
        result = { status: 'error', error: e instanceof Error ? e.message : '重放异常' };
      }

      if (result.status === 'ok') {
        await supabase
          .from('sync_outbox')
          .update({ status: 'resolved', last_error: null, attempts: row.attempts + 1 })
          .eq('id', row.id);
        if (row.daily_log_id && result.ref) {
          if (row.channel === 'notion') {
            await supabase
              .from('daily_logs')
              .update({ notion_url: result.ref })
              .eq('id', row.daily_log_id);
          } else if (row.channel === 'docs') {
            await supabase
              .from('daily_logs')
              .update({ doc_ref: result.ref })
              .eq('id', row.daily_log_id);
          }
        }
        resolved += 1;
      } else {
        const nextAttempts = row.attempts + 1;
        const nextStatus = nextAttempts >= MAX_ATTEMPTS ? 'abandoned' : 'pending';
        await supabase
          .from('sync_outbox')
          .update({
            status: nextStatus,
            attempts: nextAttempts,
            last_error: (result.error ?? '外部同步重放失败').slice(0, 1000),
          })
          .eq('id', row.id);
        if (nextStatus === 'abandoned') abandoned += 1;
        else failed += 1;
      }
    }

    return NextResponse.json({
      ok: true,
      processed: pending.length,
      resolved,
      failed,
      abandoned,
    });
  } catch (err) {
    console.error('[sync-outbox:POST] error:', err);
    return NextResponse.json<ApiErrorResponse>(
      { ok: false, error: '重放同步队列失败，请稍后重试', code: 'INTERNAL_ERROR' },
      { status: 500 },
    );
  }
}
