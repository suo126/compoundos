// ============================================================================
// CompoundOS V8 — Local-First Offline Write Outbox (IndexedDB + localStorage fallback)
// Features:
//  - Multi-tab flush mutex via Web Locks (navigator.locks) + BroadcastChannel sync
//  - IDB error/abort fallback to localStorage with split-brain reconciliation
//  - Quarantine ("失败箱") for permanent 4xx errors instead of silent deletion
//  - Exponential backoff retry on 5xx server failures
// ============================================================================

import { sanitizeOutboxItems } from '@/lib/storage-hygiene';

export interface OutboxItem {
  id: string;
  idempotencyKey: string;
  url: string;
  method: 'POST' | 'PATCH';
  body: Record<string, unknown>;
  label: string;
  createdAt: number;
  attempts: number;
  lastError?: string | null;
}

const DB_NAME = 'compoundos_outbox_db';
const DB_VERSION = 1;
const STORE_NAME = 'pending_writes';
const FALLBACK_STORAGE_KEY = 'compoundos_offline_outbox_v1';
const QUARANTINE_STORAGE_KEY = 'compoundos_offline_outbox_failed_v1';
const BROADCAST_CHANNEL_NAME = 'compoundos_outbox_sync';
const MAX_OUTBOX_ITEMS = 50;
const MAX_QUARANTINE_ITEMS = 30;

const listeners = new Set<(count: number) => void>();
const quarantineListeners = new Set<(items: OutboxItem[]) => void>();
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let consecutiveServerFailures = 0;

function broadcastOutboxChange(): void {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    ch.postMessage({ type: 'changed', ts: Date.now() });
    ch.close();
  } catch {
    // ignore unsupported environments
  }
}

function notifyListeners(count: number): void {
  for (const fn of listeners) {
    try {
      fn(count);
    } catch {
      // isolate subscriber errors
    }
  }
}

function notifyQuarantineListeners(items: OutboxItem[]): void {
  for (const fn of quarantineListeners) {
    try {
      fn(items);
    } catch {
      // isolate subscriber errors
    }
  }
}

export function subscribeOutboxCount(listener: (count: number) => void): () => void {
  listeners.add(listener);
  let channel: BroadcastChannel | null = null;
  if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      channel.onmessage = () => {
        void listOfflineOutbox().then((rows) => listener(rows.length));
      };
    } catch {
      channel = null;
    }
  }
  return () => {
    listeners.delete(listener);
    channel?.close();
  };
}

export function subscribeOutboxQuarantine(
  listener: (items: OutboxItem[]) => void,
): () => void {
  quarantineListeners.add(listener);
  return () => {
    quarantineListeners.delete(listener);
  };
}

function createId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `outbox-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function hasIndexedDb(): boolean {
  return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
}

function openOutboxDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readLocalFallback(): OutboxItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(FALLBACK_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    const { items, dirty } = sanitizeOutboxItems(parsed, MAX_OUTBOX_ITEMS);
    if (dirty) {
      if (items.length === 0) {
        window.localStorage.removeItem(FALLBACK_STORAGE_KEY);
      } else {
        writeLocalFallback(items);
      }
    }
    return items;
  } catch {
    try {
      window.localStorage.removeItem(FALLBACK_STORAGE_KEY);
    } catch {
      // ignore cleanup failure
    }
    return [];
  }
}

function writeLocalFallback(items: OutboxItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      FALLBACK_STORAGE_KEY,
      JSON.stringify(items.slice(-MAX_OUTBOX_ITEMS)),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function listQuarantinedOutbox(): OutboxItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(QUARANTINE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    const { items, dirty } = sanitizeOutboxItems(parsed, MAX_QUARANTINE_ITEMS);
    if (dirty) {
      try {
        if (items.length === 0) {
          window.localStorage.removeItem(QUARANTINE_STORAGE_KEY);
        } else {
          window.localStorage.setItem(QUARANTINE_STORAGE_KEY, JSON.stringify(items));
        }
      } catch {
        // ignore cleanup failure
      }
    }
    return items;
  } catch {
    try {
      window.localStorage.removeItem(QUARANTINE_STORAGE_KEY);
    } catch {
      // ignore cleanup failure
    }
    return [];
  }
}

function writeQuarantinedOutbox(items: OutboxItem[]): void {
  if (typeof window === 'undefined') return;
  const trimmed = items.slice(-MAX_QUARANTINE_ITEMS);
  try {
    window.localStorage.setItem(QUARANTINE_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore quota errors
  }
  notifyQuarantineListeners(trimmed);
}

export function quarantineOutboxItem(item: OutboxItem, errorMessage: string): void {
  const existing = listQuarantinedOutbox().filter(
    (x) => x.id !== item.id && x.idempotencyKey !== item.idempotencyKey,
  );
  existing.push({
    ...item,
    attempts: item.attempts + 1,
    lastError: errorMessage,
  });
  writeQuarantinedOutbox(existing);
}

export function discardQuarantinedOutboxItem(id: string): void {
  const next = listQuarantinedOutbox().filter((x) => x.id !== id);
  writeQuarantinedOutbox(next);
}

export async function retryQuarantinedOutboxItem(id: string): Promise<OutboxReplaySummary> {
  const list = listQuarantinedOutbox();
  const target = list.find((x) => x.id === id);
  if (!target) {
    const pending = await listOfflineOutbox();
    return { replayed: 0, failed: 0, remaining: pending.length, unauthorized: false, quarantined: list.length };
  }
  writeQuarantinedOutbox(list.filter((x) => x.id !== id));
  await putItem({ ...target, lastError: null });
  return flushOfflineOutbox();
}

function mergeByKey(idbRows: OutboxItem[], fallbackRows: OutboxItem[]): OutboxItem[] {
  const map = new Map<string, OutboxItem>();
  for (const row of fallbackRows) {
    map.set(row.idempotencyKey || row.id, row);
  }
  for (const row of idbRows) {
    map.set(row.idempotencyKey || row.id, row);
  }
  return Array.from(map.values()).sort((a, b) => a.createdAt - b.createdAt);
}

export async function listOfflineOutbox(): Promise<OutboxItem[]> {
  const fallbackRows = readLocalFallback();
  const db = await openOutboxDb();
  if (!db) {
    return fallbackRows.sort((a, b) => a.createdAt - b.createdAt);
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const { items: rows } = sanitizeOutboxItems(req.result, MAX_OUTBOX_ITEMS);
        db.close();
        resolve(mergeByKey(rows, fallbackRows));
      };
      req.onerror = () => {
        db.close();
        resolve(fallbackRows.sort((a, b) => a.createdAt - b.createdAt));
      };
    } catch {
      db.close();
      resolve(fallbackRows.sort((a, b) => a.createdAt - b.createdAt));
    }
  });
}

function putToLocalFallback(item: OutboxItem): void {
  const existing = readLocalFallback().filter(
    (x) => x.id !== item.id && x.idempotencyKey !== item.idempotencyKey,
  );
  existing.push(item);
  writeLocalFallback(existing);
}

async function putItem(item: OutboxItem): Promise<void> {
  const db = await openOutboxDb();
  if (!db) {
    putToLocalFallback(item);
    return;
  }
  const ok = await new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
  if (!ok) {
    // IndexedDB 写入失败或中止时立即降级写入 localStorage，杜绝静默丢数
    putToLocalFallback(item);
  }
}

async function deleteItem(id: string): Promise<void> {
  // 同时清理 localStorage 降级槽，避免双库脑裂复活
  const fallback = readLocalFallback();
  if (fallback.some((x) => x.id === id)) {
    writeLocalFallback(fallback.filter((x) => x.id !== id));
  }
  const db = await openOutboxDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function enqueueOfflineWrite(params: {
  url: string;
  method?: 'POST' | 'PATCH';
  body: Record<string, unknown>;
  label: string;
  idempotencyKey?: string;
}): Promise<OutboxItem> {
  const key = params.idempotencyKey ?? createId();
  const current = await listOfflineOutbox();
  const dup = current.find((i) => i.idempotencyKey === key);
  if (dup) return dup;

  const item: OutboxItem = {
    id: createId(),
    idempotencyKey: key,
    url: params.url,
    method: params.method ?? 'POST',
    body: params.body,
    label: params.label.slice(0, 100),
    createdAt: Date.now(),
    attempts: 0,
    lastError: null,
  };

  await putItem(item);
  const nextCount = Math.min(MAX_OUTBOX_ITEMS, current.length + 1);
  notifyListeners(nextCount);
  broadcastOutboxChange();
  return item;
}

export interface OutboxReplaySummary {
  replayed: number;
  failed: number;
  remaining: number;
  unauthorized: boolean;
  quarantined?: number;
}

/**
 * 纯函数重放引擎（可被浏览器端或单测注入自定义 fetch 驱动）。
 */
export async function replayOutboxItems(
  items: readonly OutboxItem[],
  fetchFn: typeof fetch,
  hooks: {
    onSuccess: (item: OutboxItem) => Promise<void>;
    onDropPermanent: (item: OutboxItem, errorMessage?: string) => Promise<void>;
    onRetryLater: (item: OutboxItem, error: string) => Promise<void>;
  },
): Promise<OutboxReplaySummary> {
  let replayed = 0;
  let failed = 0;
  let quarantined = 0;
  let unauthorized = false;
  let remaining = items.length;

  for (const item of items) {
    try {
      const res = await fetchFn(item.url, {
        method: item.method,
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': item.idempotencyKey,
        },
        body: JSON.stringify(item.body),
      });

      if (res.status === 401) {
        unauthorized = true;
        break;
      }

      if (res.ok) {
        await hooks.onSuccess(item);
        replayed += 1;
        remaining = Math.max(0, remaining - 1);
        continue;
      }

      // Permanent 4xx errors -> move out of active queue into visible quarantine ("失败箱")
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
        const msg = errJson?.error ? `HTTP ${res.status}: ${errJson.error}` : `HTTP ${res.status}`;
        await hooks.onDropPermanent(item, msg);
        failed += 1;
        quarantined += 1;
        remaining = Math.max(0, remaining - 1);
        continue;
      }

      await hooks.onRetryLater(item, `HTTP ${res.status}`);
      failed += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '网络中断';
      await hooks.onRetryLater(item, msg);
      failed += 1;
      break;
    }
  }

  return { replayed, failed, remaining, unauthorized, quarantined };
}

let replayInProgress = false;

function scheduleServerBackoffRetry(): void {
  if (typeof window === 'undefined' || retryTimer !== null) return;
  const delayMs = Math.min(60_000, 4_000 * Math.pow(2, Math.min(consecutiveServerFailures, 4)));
  consecutiveServerFailures += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (typeof navigator === 'undefined' || navigator.onLine !== false) {
      void flushOfflineOutbox();
    }
  }, delayMs);
}

async function runExclusiveOutboxFlush(): Promise<OutboxReplaySummary> {
  if (replayInProgress) {
    const items = await listOfflineOutbox();
    return { replayed: 0, failed: 0, remaining: items.length, unauthorized: false, quarantined: 0 };
  }
  replayInProgress = true;
  try {
    const items = await listOfflineOutbox();
    if (items.length === 0) {
      notifyListeners(0);
      consecutiveServerFailures = 0;
      return { replayed: 0, failed: 0, remaining: 0, unauthorized: false, quarantined: 0 };
    }

    const summary = await replayOutboxItems(items, fetch, {
      onSuccess: async (item) => {
        await deleteItem(item.id);
      },
      onDropPermanent: async (item, errorMessage) => {
        // 移入失败箱而非静默丢弃，保留用户记录以便排查、重发或导出
        quarantineOutboxItem(item, errorMessage ?? '请求参数校验失败');
        await deleteItem(item.id);
      },
      onRetryLater: async (item, error) => {
        await putItem({ ...item, attempts: item.attempts + 1, lastError: error });
      },
    });

    const leftover = await listOfflineOutbox();
    notifyListeners(leftover.length);
    broadcastOutboxChange();

    if (leftover.length === 0) {
      consecutiveServerFailures = 0;
    } else if (!summary.unauthorized && summary.failed > 0) {
      scheduleServerBackoffRetry();
    }

    return { ...summary, remaining: leftover.length };
  } finally {
    replayInProgress = false;
  }
}

export async function flushOfflineOutbox(): Promise<OutboxReplaySummary> {
  // 多标签页互斥锁：优先使用 Web Locks API 避免多标签页重连时并发重放同一队列
  if (
    typeof navigator !== 'undefined' &&
    navigator.locks &&
    typeof navigator.locks.request === 'function'
  ) {
    try {
      let result: OutboxReplaySummary | null = null;
      await navigator.locks.request(
        'compoundos-outbox-flush',
        { ifAvailable: true },
        async (lock) => {
          if (!lock) return;
          result = await runExclusiveOutboxFlush();
        },
      );
      if (result) return result;
      const items = await listOfflineOutbox();
      return { replayed: 0, failed: 0, remaining: items.length, unauthorized: false, quarantined: 0 };
    } catch {
      // Fallback if Web Locks unavailable in private contexts
    }
  }
  return runExclusiveOutboxFlush();
}
