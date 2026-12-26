// ============================================================================
// CompoundOS V8 — Local-First Offline Write Outbox (IndexedDB + localStorage fallback)
// Queues quick check-ins / checkouts during subway/gym weak-network gaps and
// replays them idempotently using Idempotency-Key as soon as connectivity returns.
// ============================================================================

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
const MAX_OUTBOX_ITEMS = 50;

const listeners = new Set<(count: number) => void>();

function notifyListeners(count: number): void {
  for (const fn of listeners) {
    try {
      fn(count);
    } catch {
      // isolate subscriber errors
    }
  }
}

export function subscribeOutboxCount(listener: (count: number) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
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
    return Array.isArray(parsed) ? (parsed as OutboxItem[]) : [];
  } catch {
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

export async function listOfflineOutbox(): Promise<OutboxItem[]> {
  const db = await openOutboxDb();
  if (!db) {
    return readLocalFallback().sort((a, b) => a.createdAt - b.createdAt);
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = (Array.isArray(req.result) ? req.result : []) as OutboxItem[];
        db.close();
        resolve(rows.sort((a, b) => a.createdAt - b.createdAt));
      };
      req.onerror = () => {
        db.close();
        resolve(readLocalFallback());
      };
    } catch {
      db.close();
      resolve(readLocalFallback());
    }
  });
}

async function putItem(item: OutboxItem): Promise<void> {
  const db = await openOutboxDb();
  if (!db) {
    const existing = readLocalFallback().filter(
      (x) => x.id !== item.id && x.idempotencyKey !== item.idempotencyKey,
    );
    existing.push(item);
    writeLocalFallback(existing);
    return;
  }
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(item);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function deleteItem(id: string): Promise<void> {
  const db = await openOutboxDb();
  if (!db) {
    writeLocalFallback(readLocalFallback().filter((x) => x.id !== id));
    return;
  }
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
  return item;
}

export interface OutboxReplaySummary {
  replayed: number;
  failed: number;
  remaining: number;
  unauthorized: boolean;
}

/**
 * 纯函数重放引擎（可被浏览器端或单测注入自定义 fetch 驱动）。
 */
export async function replayOutboxItems(
  items: readonly OutboxItem[],
  fetchFn: typeof fetch,
  hooks: {
    onSuccess: (item: OutboxItem) => Promise<void>;
    onDropPermanent: (item: OutboxItem) => Promise<void>;
    onRetryLater: (item: OutboxItem, error: string) => Promise<void>;
  },
): Promise<OutboxReplaySummary> {
  let replayed = 0;
  let failed = 0;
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

      // Permanent validation errors (400/404/409/422) shouldn't block the queue forever
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        await hooks.onDropPermanent(item);
        failed += 1;
        remaining = Math.max(0, remaining - 1);
        continue;
      }

      await hooks.onRetryLater(item, `HTTP ${res.status}`);
      failed += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : '网络中断';
      await hooks.onRetryLater(item, msg);
      failed += 1;
      break; // Offline again; stop burning through queue
    }
  }

  return { replayed, failed, remaining, unauthorized };
}

let replayInProgress = false;

export async function flushOfflineOutbox(): Promise<OutboxReplaySummary> {
  if (replayInProgress) {
    const items = await listOfflineOutbox();
    return { replayed: 0, failed: 0, remaining: items.length, unauthorized: false };
  }
  replayInProgress = true;
  try {
    const items = await listOfflineOutbox();
    if (items.length === 0) {
      notifyListeners(0);
      return { replayed: 0, failed: 0, remaining: 0, unauthorized: false };
    }

    const summary = await replayOutboxItems(items, fetch, {
      onSuccess: async (item) => {
        await deleteItem(item.id);
      },
      onDropPermanent: async (item) => {
        await deleteItem(item.id);
      },
      onRetryLater: async (item, error) => {
        await putItem({ ...item, attempts: item.attempts + 1, lastError: error });
      },
    });

    const leftover = await listOfflineOutbox();
    notifyListeners(leftover.length);
    return { ...summary, remaining: leftover.length };
  } finally {
    replayInProgress = false;
  }
}
