'use client';

// ============================================================================
// Lightweight Shared In-Memory SWR + In-Flight Dedup Cache
// Zero external dependencies, instant tab-switch hydration, strict mutation invalidation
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

const dataCache = new Map<string, CacheEntry>();
const inFlightMap = new Map<string, Promise<CachedFetchResult<unknown>>>();

export const API_CACHE_KEYS = {
  dashboard: '/api/dashboard',
  readingOverview: '/api/reading/overview',
  codingRoadmap: '/api/coding/roadmap',
  fitnessOverview: '/api/fitness/overview',
  vocabDecksAll: '/api/vocab/decks?deck=all&limit=1000',
  pendingVocab: '/api/vocab/import?practiced=false&limit=20',
  reviews: '/api/reviews',
  settings: '/api/settings',
} as const;

export function getCachedApiData<T>(key: string): T | null {
  const entry = dataCache.get(key);
  return entry ? (entry.data as T) : null;
}

export function isApiCacheFresh(key: string, staleMs: number): boolean {
  const entry = dataCache.get(key);
  if (!entry) return false;
  return Date.now() - entry.fetchedAt < staleMs;
}

export function setCachedApiData<T>(key: string, data: T): void {
  dataCache.set(key, { data, fetchedAt: Date.now() });
}

export function invalidateApiCache(prefixes?: readonly string[]): void {
  if (!prefixes || prefixes.length === 0) {
    dataCache.clear();
    return;
  }
  for (const key of dataCache.keys()) {
    if (prefixes.some((prefix) => key === prefix || key.startsWith(prefix))) {
      dataCache.delete(key);
    }
  }
}

export function clearApiCache(): void {
  dataCache.clear();
  inFlightMap.clear();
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

  const run = async (): Promise<CachedFetchResult<T>> => {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      const data = (await res.json().catch(() => null)) as T | null;

      if (res.status === 401) {
        clearApiCache();
        return { ok: false, status: 401, data, fromCache: false };
      }

      const ok = res.ok && data !== null;
      if (ok) {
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
