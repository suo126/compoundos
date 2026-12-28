'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { SyncChannel } from '@/types/compound';
import type { SyncOutboxChannel } from '@/lib/sync-outbox-helpers';
import {
  discardQuarantinedOutboxItem,
  flushOfflineOutbox,
  listOfflineOutbox,
  listQuarantinedOutbox,
  retryQuarantinedOutboxItem,
  subscribeOutboxCount,
  subscribeOutboxQuarantine,
  type OutboxItem,
} from '@/lib/offline-outbox';

interface ServerSyncOutboxItem {
  id: string;
  channel: SyncOutboxChannel;
  daily_log_id: string | null;
  title: string;
  log_date: string;
  last_error: string | null;
  attempts: number;
  status: 'pending' | 'processing' | 'abandoned';
  created_at: string;
  updated_at: string;
}

const CHANNEL_LABELS: Record<SyncOutboxChannel, string> = {
  notion: 'Notion',
  sheets: 'Google Sheets',
  docs: 'Google Docs',
};

interface SyncOutboxManagerProps {
  onUnauthorized?: () => void;
  onNotify?: (payload: {
    message: string;
    tone?: 'success' | 'info' | 'error';
  }) => void;
  onSyncResolved?: () => void;
}

export function SyncOutboxManager({
  onUnauthorized,
  onNotify,
  onSyncResolved,
}: SyncOutboxManagerProps) {
  const [serverItems, setServerItems] = useState<ServerSyncOutboxItem[]>([]);
  const [serverConfigured, setServerConfigured] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loadingServer, setLoadingServer] = useState(true);
  const [replayingKey, setReplayingKey] = useState<string | null>(null);
  const [deletingServerId, setDeletingServerId] = useState<string | null>(null);

  const [offlinePending, setOfflinePending] = useState<OutboxItem[]>([]);
  const [quarantinedItems, setQuarantinedItems] = useState<OutboxItem[]>(() =>
    listQuarantinedOutbox(),
  );
  const [flushingLocal, setFlushingLocal] = useState(false);
  const [retryingLocalId, setRetryingLocalId] = useState<string | null>(null);

  const loadServerOutbox = useCallback(async () => {
    setLoadingServer(true);
    try {
      const res = await fetch('/api/sync-outbox', { cache: 'no-store' });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        configured?: boolean;
        migration_pending?: boolean;
        items?: ServerSyncOutboxItem[];
      } | null;
      if (res.ok && data?.ok) {
        setServerConfigured(data.configured !== false);
        setMigrationPending(Boolean(data.migration_pending));
        setServerItems(Array.isArray(data.items) ? data.items : []);
      }
    } catch {
      // Offline: keep existing snapshot
    } finally {
      setLoadingServer(false);
    }
  }, [onUnauthorized]);

  const loadLocalOutbox = useCallback(async () => {
    const pending = await listOfflineOutbox();
    setOfflinePending(pending);
    setQuarantinedItems(listQuarantinedOutbox());
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function initLoad() {
      try {
        const res = await fetch('/api/sync-outbox', { cache: 'no-store' });
        if (cancelled) return;
        if (res.status === 401) {
          onUnauthorized?.();
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          configured?: boolean;
          migration_pending?: boolean;
          items?: ServerSyncOutboxItem[];
        } | null;
        if (res.ok && data?.ok) {
          setServerConfigured(data.configured !== false);
          setMigrationPending(Boolean(data.migration_pending));
          setServerItems(Array.isArray(data.items) ? data.items : []);
        }
      } catch {
        // Offline: keep existing snapshot
      } finally {
        if (!cancelled) setLoadingServer(false);
      }
    }

    async function initLocal() {
      const pending = await listOfflineOutbox();
      if (cancelled) return;
      setOfflinePending(pending);
      setQuarantinedItems(listQuarantinedOutbox());
    }

    void initLoad();
    void initLocal();

    const unsubCount = subscribeOutboxCount(() => {
      void loadLocalOutbox();
    });
    const unsubQuarantine = subscribeOutboxQuarantine((items) => {
      setQuarantinedItems(items);
    });
    return () => {
      cancelled = true;
      unsubCount();
      unsubQuarantine();
    };
  }, [loadLocalOutbox, onUnauthorized]);

  async function handleReplayServer(target: {
    key: string;
    id?: string;
    channel?: SyncOutboxChannel;
    includeAbandoned?: boolean;
  }) {
    if (replayingKey) return;
    setReplayingKey(target.key);
    try {
      const res = await fetch('/api/sync-outbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(target.id ? { id: target.id } : {}),
          ...(target.channel ? { channel: target.channel } : {}),
          ...(target.includeAbandoned ? { include_abandoned: true } : {}),
        }),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        resolved?: number;
        skipped?: number;
        failed?: number;
        abandoned?: number;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        onNotify?.({
          message: data?.error ?? '重放同步失败，请稍后重试',
          tone: 'error',
        });
        return;
      }

      const resolved = data.resolved ?? 0;
      const skipped = data.skipped ?? 0;
      const failed = (data.failed ?? 0) + (data.abandoned ?? 0);

      if (resolved > 0) {
        onNotify?.({
          message: `已成功补发 ${resolved} 条外部同步任务${skipped > 0 ? `（${skipped} 条通道未配置跳过）` : ''}`,
          tone: 'success',
        });
        onSyncResolved?.();
      } else if (skipped > 0 && failed === 0) {
        onNotify?.({
          message: `${skipped} 条任务因目标通道未配置环境变量已保留（未计入失败次数）`,
          tone: 'info',
        });
      } else if (failed > 0) {
        onNotify?.({
          message: `仍有 ${failed} 条同步任务失败，请展开检查报错信息`,
          tone: 'error',
        });
      } else {
        onNotify?.({ message: '当前暂无可重放的待同步任务', tone: 'info' });
      }
      await loadServerOutbox();
    } catch {
      onNotify?.({ message: '网络异常，未能连接同步队列服务', tone: 'error' });
    } finally {
      setReplayingKey(null);
    }
  }

  async function handleDeleteServerItem(id: string) {
    if (deletingServerId) return;
    setDeletingServerId(id);
    try {
      const res = await fetch(`/api/sync-outbox?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (res.ok) {
        setServerItems((prev) => prev.filter((item) => item.id !== id));
        onNotify?.({ message: '已移除该条同步死信任务', tone: 'info' });
      }
    } finally {
      setDeletingServerId(null);
    }
  }

  async function handleFlushLocalPending() {
    if (flushingLocal) return;
    setFlushingLocal(true);
    try {
      const summary = await flushOfflineOutbox();
      await loadLocalOutbox();
      if (summary.unauthorized) {
        onUnauthorized?.();
        return;
      }
      if (summary.replayed > 0) {
        onNotify?.({
          message: `已同步 ${summary.replayed} 条本机离线记录到云端`,
          tone: 'success',
        });
        onSyncResolved?.();
      } else if ((summary.quarantined ?? 0) > 0) {
        onNotify?.({
          message: '部分记录校验失败已转入下方失败箱，请查看详情',
          tone: 'error',
        });
      } else if (summary.remaining > 0) {
        onNotify?.({
          message: `网络仍不可达，剩余 ${summary.remaining} 条待联网同步`,
          tone: 'info',
        });
      }
    } finally {
      setFlushingLocal(false);
    }
  }

  async function handleRetryQuarantined(id: string) {
    if (retryingLocalId) return;
    setRetryingLocalId(id);
    try {
      const summary = await retryQuarantinedOutboxItem(id);
      await loadLocalOutbox();
      if (summary.unauthorized) {
        onUnauthorized?.();
        return;
      }
      if (summary.replayed > 0) {
        onNotify?.({ message: '离线失败箱记录已重新提交成功', tone: 'success' });
        onSyncResolved?.();
      } else {
        onNotify?.({
          message: '该记录重新提交仍未通过，已保留在失败箱中',
          tone: 'error',
        });
      }
    } finally {
      setRetryingLocalId(null);
    }
  }

  function handleDiscardQuarantined(id: string) {
    discardQuarantinedOutboxItem(id);
    setQuarantinedItems(listQuarantinedOutbox());
    onNotify?.({ message: '已从本机失败箱移除该条目', tone: 'info' });
  }

  const channelsWithItems = (['notion', 'sheets', 'docs'] as const).filter(
    (ch) => serverItems.some((item) => item.channel === ch),
  );

  return (
    <div className="space-y-4">
      {/* 1. Server Sync Outbox (Notion / Sheets / Docs Dead-Letter Queue) */}
      <section
        aria-label="同步死信队列"
        className="tactile-well space-y-3 rounded-2xl p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-ink">
              同步死信队列（Notion · Sheets · Docs）
            </h4>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              外部知识库偶发失败的任务会自动入队，支持按单通道或单条定向补发
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={loadingServer}
              onClick={() => void loadServerOutbox()}
              className="btn-tertiary inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-[11px] sm:min-h-[30px]"
            >
              <RefreshCw
                className={`h-3 w-3 ${loadingServer ? 'animate-spin' : ''}`}
              />
              <span>刷新</span>
            </button>
            {serverItems.length > 0 && (
              <button
                type="button"
                disabled={Boolean(replayingKey)}
                onClick={() =>
                  void handleReplayServer({
                    key: 'all',
                    includeAbandoned: true,
                  })
                }
                className="btn-mango inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-[11px] font-bold sm:min-h-[30px]"
              >
                {replayingKey === 'all' ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <RotateCcw className="h-3 w-3" />
                )}
                <span>重放全部 ({serverItems.length})</span>
              </button>
            )}
          </div>
        </div>

        {/* Single-Channel Quick Retry Buttons */}
        {channelsWithItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-ink-muted">
              单通道补发：
            </span>
            {channelsWithItems.map((ch) => {
              const count = serverItems.filter((i) => i.channel === ch).length;
              const busy = replayingKey === `ch:${ch}`;
              return (
                <button
                  key={ch}
                  type="button"
                  disabled={Boolean(replayingKey)}
                  onClick={() =>
                    void handleReplayServer({
                      key: `ch:${ch}`,
                      channel: ch,
                      includeAbandoned: true,
                    })
                  }
                  className="btn-secondary inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold sm:min-h-[28px]"
                >
                  {busy ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3 w-3 text-amber-ink" />
                  )}
                  <span>
                    重试 {CHANNEL_LABELS[ch]} ({count})
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {!serverConfigured ? (
          <p className="text-xs text-ink-muted">
            Supabase 未配置，当前无云端同步死信队列。
          </p>
        ) : migrationPending ? (
          <p className="text-xs text-amber-ink">
            sync_outbox 表尚未初始化（请执行 migration_v5_atomic_and_v8.sql 与 migration_v6_reliability_and_security.sql）。
          </p>
        ) : loadingServer && serverItems.length === 0 ? (
          <div className="flex items-center gap-2 py-2 text-xs text-ink-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>正在读取同步死信队列…</span>
          </div>
        ) : serverItems.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-mint-accent/25 bg-mint-accent/10 px-3 py-2 text-xs text-mint-ink">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>云端同步死信队列为空，所有外部通道同步健康。</span>
          </div>
        ) : (
          <ul className="space-y-2">
            {serverItems.map((item) => {
              const busy = replayingKey === `id:${item.id}`;
              return (
                <li
                  key={item.id}
                  className="rounded-xl border border-hairline bg-surface p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="rounded-md border border-amber-accent/35 bg-amber-accent/14 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-ink">
                        {CHANNEL_LABELS[item.channel]}
                      </span>
                      <span className="truncate font-bold text-ink">
                        {item.title}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                        {item.log_date} · 已试 {item.attempts} 次
                      </span>
                      {item.status === 'abandoned' && (
                        <span className="rounded bg-coral-accent/15 px-1.5 py-0.5 text-[10px] font-bold text-coral-ink">
                          达上限已暂停
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={Boolean(replayingKey)}
                        onClick={() =>
                          void handleReplayServer({
                            key: `id:${item.id}`,
                            id: item.id,
                            includeAbandoned: true,
                          })
                        }
                        className="btn-secondary inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold sm:min-h-[28px]"
                      >
                        {busy ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <RotateCcw className="h-3 w-3 text-mint-ink" />
                        )}
                        <span>单条重试</span>
                      </button>
                      <button
                        type="button"
                        disabled={deletingServerId === item.id}
                        onClick={() => void handleDeleteServerItem(item.id)}
                        aria-label="删除同步死信条目"
                        className="btn-tertiary inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-coral-ink sm:min-h-[28px] sm:min-w-[28px]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {item.last_error && (
                    <p className="mt-1.5 break-all rounded-lg bg-well px-2.5 py-1.5 font-mono text-[10.5px] text-coral-ink">
                      {item.last_error}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 2. Local Offline Outbox + Quarantine (失败箱) */}
      <section
        aria-label="本机离线队列与失败箱"
        className="tactile-well space-y-3 rounded-2xl p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-ink">
              本机离线队列与失败箱（Quarantine）
            </h4>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              断网暂存的结账/打卡会自动在此排队；遇到 4xx 校验失败的条目不会静默丢失，可检查后重试或清除
            </p>
          </div>
          {offlinePending.length > 0 && (
            <button
              type="button"
              disabled={flushingLocal}
              onClick={() => void handleFlushLocalPending()}
              className="btn-mint inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-[11px] font-bold sm:min-h-[30px]"
            >
              <RefreshCw
                className={`h-3 w-3 ${flushingLocal ? 'animate-spin' : ''}`}
              />
              <span>同步本机队列 ({offlinePending.length})</span>
            </button>
          )}
        </div>

        {offlinePending.length === 0 && quarantinedItems.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-mint-accent/25 bg-mint-accent/10 px-3 py-2 text-xs text-mint-ink">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>本机离线队列与失败箱均为空。</span>
          </div>
        ) : (
          <div className="space-y-2.5">
            {offlinePending.length > 0 && (
              <div className="space-y-1.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-ink">
                  <CloudOff className="h-3.5 w-3.5" />
                  <span>待联网同步（{offlinePending.length} 条）</span>
                </p>
                {offlinePending.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-amber-accent/30 bg-surface px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold text-ink">
                        {item.label || item.url}
                      </span>
                      <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                        {item.method} {item.url}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {quarantinedItems.length > 0 && (
              <div className="space-y-1.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-bold text-coral-ink">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>失败箱（{quarantinedItems.length} 条校验异常）</span>
                </p>
                {quarantinedItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-coral-accent/35 bg-surface p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-bold text-ink">
                          {item.label || item.url}
                        </p>
                        <p className="font-mono text-[10px] text-ink-muted">
                          {item.method} {item.url} · 已重试 {item.attempts} 次
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={retryingLocalId === item.id}
                          onClick={() => void handleRetryQuarantined(item.id)}
                          className="btn-secondary inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold sm:min-h-[28px]"
                        >
                          {retryingLocalId === item.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3 w-3 text-mint-ink" />
                          )}
                          <span>重试</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDiscardQuarantined(item.id)}
                          aria-label="丢弃失败箱条目"
                          className="btn-tertiary inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-coral-ink sm:min-h-[28px] sm:min-w-[28px]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    {item.lastError && (
                      <p className="mt-1.5 break-all rounded-lg bg-well px-2.5 py-1.5 font-mono text-[10.5px] text-coral-ink">
                        {item.lastError}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

/**
 * 供 CheckoutModal 等结账回执条直接触发单通道同步重放的工具函数。
 */
export async function replaySyncOutboxChannel(
  channel: SyncChannel,
): Promise<{
  ok: boolean;
  resolved: number;
  skipped: number;
  failed: number;
  error?: string;
}> {
  if (channel === 'n8n') {
    return {
      ok: false,
      resolved: 0,
      skipped: 0,
      failed: 0,
      error: 'n8n 为非阻塞旁路 Webhook，不进入死信队列',
    };
  }
  try {
    const res = await fetch('/api/sync-outbox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channel, include_abandoned: true }),
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      resolved?: number;
      skipped?: number;
      failed?: number;
      abandoned?: number;
      error?: string;
    } | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        resolved: 0,
        skipped: 0,
        failed: 1,
        error: data?.error ?? `单通道重放失败（HTTP ${res.status}）`,
      };
    }
    return {
      ok: true,
      resolved: data.resolved ?? 0,
      skipped: data.skipped ?? 0,
      failed: (data.failed ?? 0) + (data.abandoned ?? 0),
    };
  } catch {
    return {
      ok: false,
      resolved: 0,
      skipped: 0,
      failed: 1,
      error: '网络异常，未能重放该同步通道',
    };
  }
}
