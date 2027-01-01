// ============================================================================
// CompoundOS v2.12 — 今日正式复习计数（localStorage 持久化）
// 零 React / DOM 依赖，Node 单测与浏览器共用；所有读写内部 try/catch。
// ============================================================================

export const REVIEWS_DONE_STORAGE_KEY = 'compoundos_v2_reviews_done_v1';
export const REVIEWS_DONE_CHANGE_EVENT = 'compoundos:reviews-done-change';
export const REVIEWS_DONE_RETENTION_DAYS = 60;

export type ReviewsDoneReadStorage = Pick<Storage, 'getItem'>;
export type ReviewsDoneWriteStorage = Pick<Storage, 'getItem' | 'setItem'>;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export function isIsoDateKey(date: unknown): date is string {
  if (typeof date !== 'string' || !ISO_DATE_RE.test(date)) return false;
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return false;
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

function dateKeyToUtcMs(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

function resolveDefaultStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readRawMap(storage: ReviewsDoneReadStorage | null): Record<string, number> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(REVIEWS_DONE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const clean: Record<string, number> = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (!isIsoDateKey(key)) continue;
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        clean[key] = Math.floor(val);
      }
    }
    return clean;
  } catch {
    return {};
  }
}

/**
 * 裁剪早于 referenceDate 超过 maxDays 天的历史计数，防止 localStorage 无限膨胀。
 */
export function pruneReviewsDoneMap(
  map: Record<string, number>,
  referenceDate: string,
  maxDays = REVIEWS_DONE_RETENTION_DAYS,
): Record<string, number> {
  const safeMaxDays =
    typeof maxDays === 'number' && Number.isFinite(maxDays) && maxDays >= 0
      ? Math.floor(maxDays)
      : REVIEWS_DONE_RETENTION_DAYS;
  const refValid = isIsoDateKey(referenceDate);
  const refMs = refValid ? dateKeyToUtcMs(referenceDate) : 0;

  const next: Record<string, number> = {};
  for (const [key, val] of Object.entries(map)) {
    if (!isIsoDateKey(key)) continue;
    if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) continue;
    if (refValid) {
      const diffDays = Math.round((refMs - dateKeyToUtcMs(key)) / DAY_MS);
      if (diffDays > safeMaxDays) continue;
    }
    next[key] = Math.floor(val);
  }
  return next;
}

/**
 * 读取指定日期（YYYY-MM-DD）的正式复习完成张数。
 */
export function getReviewsDoneCount(
  date: string,
  storage?: ReviewsDoneReadStorage | null,
): number {
  if (!isIsoDateKey(date)) return 0;
  const store = storage !== undefined ? storage : resolveDefaultStorage();
  if (!store) return 0;
  const map = readRawMap(store);
  return map[date] ?? 0;
}

/**
 * 将指定日期（YYYY-MM-DD）的正式复习计数 +1，自动裁剪 60 天前的旧记录。
 * 返回递增后的今日计数。
 */
export function incrementReviewsDone(
  date: string,
  storage?: ReviewsDoneWriteStorage | null,
): number {
  if (!isIsoDateKey(date)) return 0;
  const usingBrowserStorage = storage === undefined;
  const store = usingBrowserStorage ? resolveDefaultStorage() : storage;
  if (!store) return 0;

  const currentMap = readRawMap(store);
  const nextCount = (currentMap[date] ?? 0) + 1;
  const pruned = pruneReviewsDoneMap(
    { ...currentMap, [date]: nextCount },
    date,
    REVIEWS_DONE_RETENTION_DAYS,
  );

  try {
    store.setItem(REVIEWS_DONE_STORAGE_KEY, JSON.stringify(pruned));
    if (
      usingBrowserStorage &&
      typeof window !== 'undefined' &&
      typeof window.dispatchEvent === 'function' &&
      typeof CustomEvent !== 'undefined'
    ) {
      window.dispatchEvent(
        new CustomEvent(REVIEWS_DONE_CHANGE_EVENT, {
          detail: { date, count: nextCount },
        }),
      );
    }
  } catch {
    // 忽略配额或隐私模式异常
  }

  return nextCount;
}
