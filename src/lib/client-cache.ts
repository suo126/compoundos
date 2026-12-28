'use client';

// ============================================================================
// Lightweight Shared In-Memory SWR + In-Flight Dedup Cache
// Features:
//  - Per-key monotonic generation token (prevents slow stale fetches overwriting force/invalidate)
//  - Bounded LRU eviction (MAX_CACHE_ENTRIES = 80) to stop dynamic query URL leaks
//  - Optional sessionStorage cold-start snapshot persistence for core read endpoints
//  - Global 401 unauthorized event bus so every tab consistently triggers PinGate
// ============================================================================

interface CacheEntry<T = unknown> {
  data: T;
  fetchedAt: number;
}

export interface CachedFetchResult<T> {
  ok: boolean;
  status: number;
  data: T | null;
  fromCache: boolean;
}

const MAX_CACHE_ENTRIES = 80;
const SESSION_SNAPSHOT_PREFIX = 'compoundos_cache_v1:';
const SESSION_SNAPSHOT_MAX_AGE_MS = 12 * 60 * 60 * 1000; // 12h offline fallback

const dataCache = new Map<string, CacheEntry>();
const inFlightMap = new Map<string, Promise<CachedFetchResult<unknown>>>();
const keyGenerationMap = new Map<string, number>();
const unauthorizedListeners = new Set<() => void>();

export const API_CACHE_KEYS = {
  dashboard: '/api/dashboard',
  readingOverview: '/api/reading/overview',
  codingRoadmap: '/api/coding/roadmap',
  fitnessOverview: '/api/fitness/overview',
  vocabDecksAll: '/api/vocab/decks?deck=all&limit=1000',
  pendingVocab: '/api/vocab/import?practiced=false&limit=20',
  reviews: '/api/reviews',
  settings: '/api/settings',
  vaultDefault: '/api/vault?limit=40&range=90d',
  weeklyInsights: '/api/insights/weekly',
} as const;

const PERSISTABLE_SNAPSHOT_KEYS = new Set<string>([
  API_CACHE_KEYS.dashboard,
  API_CACHE_KEYS.readingOverview,
  API_CACHE_KEYS.codingRoadmap,
  API_CACHE_KEYS.fitnessOverview,
  API_CACHE_KEYS.reviews,
  API_CACHE_KEYS.vaultDefault,
  API_CACHE_KEYS.weeklyInsights,
]);

function nextGeneration(key: string): number {
  const next = (keyGenerationMap.get(key) ?? 0) + 1;
  keyGenerationMap.set(key, next);
  return next;
}

function getGeneration(key: string): number {
  return keyGenerationMap.get(key) ?? 0;
}

function bumpAllGenerations(): void {
  const keys = new Set<string>([
    ...dataCache.keys(),
    ...inFlightMap.keys(),
    ...keyGenerationMap.keys(),
  ]);
  for (const key of keys) {
    nextGeneration(key);
  }
}

function readSessionSnapshot<T>(key: string): CacheEntry<T> | null {
  if (typeof window === 'undefined' || !PERSISTABLE_SNAPSHOT_KEYS.has(key)) {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(SESSION_SNAPSHOT_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry<T>;
    if (
      !parsed ||
      typeof parsed.fetchedAt !== 'number' ||
      Date.now() - parsed.fetchedAt > SESSION_SNAPSHOT_MAX_AGE_MS
    ) {
      window.sessionStorage.removeItem(SESSION_SNAPSHOT_PREFIX + key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeSessionSnapshot<T>(key: string, entry: CacheEntry<T>): void {
  if (typeof window === 'undefined' || !PERSISTABLE_SNAPSHOT_KEYS.has(key)) {
    return;
  }
  try {
    const serialized = JSON.stringify(entry);
    if (serialized.length <= 250_000) {
      window.sessionStorage.setItem(SESSION_SNAPSHOT_PREFIX + key, serialized);
    } else {
      // 新响应超限时清除旧快照，防止陈旧数据滞留 12 小时
      window.sessionStorage.removeItem(SESSION_SNAPSHOT_PREFIX + key);
    }
  } catch {
    // Ignore quota errors in private browsing
  }
}

function removeSessionSnapshot(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(SESSION_SNAPSHOT_PREFIX + key);
  } catch {
    // ignore
  }
}

function clearSessionSnapshots(): void {
  if (typeof window === 'undefined') return;
  try {
    const storage = window.sessionStorage;
    for (const key of PERSISTABLE_SNAPSHOT_KEYS) {
      storage.removeItem(SESSION_SNAPSHOT_PREFIX + key);
    }
    if (typeof storage.length === 'number' && typeof storage.key === 'function') {
      const dynamicKeys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && k.startsWith(SESSION_SNAPSHOT_PREFIX)) {
          dynamicKeys.push(k);
        }
      }
      for (const k of dynamicKeys) {
        storage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

export function subscribeUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

export function emitUnauthorized(): void {
  for (const listener of unauthorizedListeners) {
    try {
      listener();
    } catch {
      // isolate listener errors
    }
  }
}

export function getCachedApiData<T>(key: string): T | null {
  const entry = dataCache.get(key);
  if (entry) {
    // LRU touch
    dataCache.delete(key);
    dataCache.set(key, entry);
    return entry.data as T;
  }
  const snapshot = readSessionSnapshot<T>(key);
  if (snapshot) {
    dataCache.set(key, snapshot);
    return snapshot.data;
  }
  return null;
}

export function isApiCacheFresh(key: string, staleMs: number): boolean {
  const entry = dataCache.get(key);
  if (!entry) return false;
  return Date.now() - entry.fetchedAt < staleMs;
}

export function setCachedApiData<T>(key: string, data: T): void {
  const entry: CacheEntry<T> = { data, fetchedAt: Date.now() };
  if (dataCache.has(key)) {
    dataCache.delete(key);
  }
  dataCache.set(key, entry);
  while (dataCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = dataCache.keys().next().value;
    if (oldestKey === undefined) break;
    dataCache.delete(oldestKey);
  }
  writeSessionSnapshot(key, entry);
}

export function invalidateApiCache(prefixes?: readonly string[]): void {
  if (!prefixes || prefixes.length === 0) {
    bumpAllGenerations();
    dataCache.clear();
    inFlightMap.clear();
    clearSessionSnapshots();
    return;
  }
  const matchedKeys = new Set<string>();
  for (const key of [
    ...dataCache.keys(),
    ...inFlightMap.keys(),
    ...PERSISTABLE_SNAPSHOT_KEYS,
  ]) {
    if (prefixes.some((prefix) => key === prefix || key.startsWith(prefix))) {
      matchedKeys.add(key);
    }
  }
  for (const key of matchedKeys) {
    nextGeneration(key);
    dataCache.delete(key);
    // 清理变更前残留的 inFlight Promise，避免紧随其后的非 force 请求复用陈旧响应
    inFlightMap.delete(key);
    removeSessionSnapshot(key);
  }
}

export function clearApiCache(): void {
  bumpAllGenerations();
  dataCache.clear();
  inFlightMap.clear();
  clearSessionSnapshots();
}

export async function fetchCachedJson<T>(
  url: string,
  options?: {
    staleMs?: number;
    force?: boolean;
    /** Only cache payload if predicate passes (default checks data?.ok === true) */
    shouldCache?: (data: T) => boolean;
  },
): Promise<CachedFetchResult<T>> {
  const staleMs = options?.staleMs ?? 30_000;
  const force = options?.force ?? false;

  if (!force && isApiCacheFresh(url, staleMs)) {
    const cached = getCachedApiData<T>(url);
    if (cached !== null) {
      return { ok: true, status: 200, data: cached, fromCache: true };
    }
  }

  const existing = inFlightMap.get(url);
  if (existing && !force) {
    return (await existing) as CachedFetchResult<T>;
  }

  const reqGen = force ? nextGeneration(url) : getGeneration(url);

  const run = async (): Promise<CachedFetchResult<T>> => {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      const data = (await res.json().catch(() => null)) as T | null;

      if (res.status === 401) {
        clearApiCache();
        emitUnauthorized();
        return { ok: false, status: 401, data, fromCache: false };
      }

      const ok = res.ok && data !== null;
      if (ok && getGeneration(url) === reqGen) {
        const shouldCache = options?.shouldCache
          ? options.shouldCache(data)
          : Boolean(
              typeof data === 'object' &&
                data !== null &&
                (data as { ok?: unknown }).ok === true,
            );
        if (shouldCache) {
          setCachedApiData(url, data);
        }
      }

      return { ok, status: res.status, data, fromCache: false };
    } catch {
      const offlineFallback = getCachedApiData<T>(url);
      if (offlineFallback !== null) {
        return { ok: true, status: 200, data: offlineFallback, fromCache: true };
      }
      return { ok: false, status: 0, data: null, fromCache: false };
    }
  };

  const requestPromise = run();
  inFlightMap.set(url, requestPromise as Promise<CachedFetchResult<unknown>>);
  void requestPromise.finally(() => {
    if (inFlightMap.get(url) === requestPromise) {
      inFlightMap.delete(url);
    }
  });
  return requestPromise;
}
