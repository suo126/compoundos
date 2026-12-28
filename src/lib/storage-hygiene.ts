import { ALL_PILLARS, type Pillar } from '@/types/compound';

// ============================================================================
// Pure Storage Hygiene, Malformed Payload Sanitization & Chunk Error Detection
// Zero React/DOM/server imports so every sanitizer is unit-testable in Node.
// ============================================================================

const PILLAR_SET = new Set<string>(ALL_PILLARS);

export interface SanitizedWeeklyCommitment {
  id: string;
  week_key: string;
  pillar: Pillar | null;
  trigger_if: string;
  action_then: string;
  completed: boolean;
  completed_at: string | null;
  created_at: string;
}

export interface SanitizedOutboxItem {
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

export interface SanitizedBookChapterSnapshot {
  book_title: string;
  chapter: string;
  summary: string;
  updated_at: string;
  log_id?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 清洗 localStorage 中的周承诺数组，彻底免疫 `[null]`、`[{}]` 或类型损坏引发的渲染崩溃死循环。
 */
export function sanitizeWeeklyCommitments(raw: unknown): {
  items: SanitizedWeeklyCommitment[];
  dirty: boolean;
} {
  if (!Array.isArray(raw)) {
    return { items: [], dirty: raw !== null && raw !== undefined };
  }

  const items: SanitizedWeeklyCommitment[] = [];
  const seenIds = new Set<string>();
  let dirty = false;

  for (const entry of raw) {
    if (!isPlainObject(entry)) {
      dirty = true;
      continue;
    }

    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const triggerIf = typeof entry.trigger_if === 'string' ? entry.trigger_if.trim() : '';
    const actionThen = typeof entry.action_then === 'string' ? entry.action_then.trim() : '';

    if (!id || !triggerIf || !actionThen || seenIds.has(id)) {
      dirty = true;
      continue;
    }
    seenIds.add(id);

    const rawPillar = typeof entry.pillar === 'string' ? entry.pillar.trim() : '';
    const pillar: Pillar | null = PILLAR_SET.has(rawPillar) ? (rawPillar as Pillar) : null;
    if (entry.pillar !== null && entry.pillar !== undefined && pillar === null) {
      dirty = true;
    }

    const weekKey =
      typeof entry.week_key === 'string' && entry.week_key.trim()
        ? entry.week_key.trim().slice(0, 40)
        : 'local';
    const completed = typeof entry.completed === 'boolean' ? entry.completed : false;
    if (typeof entry.completed !== 'boolean') {
      dirty = true;
    }
    const completedAt =
      typeof entry.completed_at === 'string' && entry.completed_at.trim()
        ? entry.completed_at.trim()
        : null;
    const createdAt =
      typeof entry.created_at === 'string' && entry.created_at.trim()
        ? entry.created_at.trim()
        : new Date(0).toISOString();

    items.push({
      id,
      week_key: weekKey,
      pillar,
      trigger_if: triggerIf.slice(0, 500),
      action_then: actionThen.slice(0, 500),
      completed,
      completed_at: completedAt,
      created_at: createdAt,
    });
  }

  return { items: items.slice(0, 30), dirty };
}

/**
 * 清洗离线写队列与失败箱中的条目数组，彻底免疫 `[null]` / 缺字段脏条目引发的未捕获 Promise 异常。
 */
export function sanitizeOutboxItems(
  raw: unknown,
  maxItems = 50,
): {
  items: SanitizedOutboxItem[];
  dirty: boolean;
} {
  if (!Array.isArray(raw)) {
    return { items: [], dirty: raw !== null && raw !== undefined };
  }

  const items: SanitizedOutboxItem[] = [];
  const seenKeys = new Set<string>();
  let dirty = false;

  for (const entry of raw) {
    if (!isPlainObject(entry)) {
      dirty = true;
      continue;
    }

    const id = typeof entry.id === 'string' ? entry.id.trim() : '';
    const url = typeof entry.url === 'string' ? entry.url.trim() : '';
    const method = entry.method === 'POST' || entry.method === 'PATCH' ? entry.method : null;
    const body = isPlainObject(entry.body) ? entry.body : null;

    if (!id || !url.startsWith('/') || !method || !body) {
      dirty = true;
      continue;
    }

    const idempotencyKey =
      typeof entry.idempotencyKey === 'string' && entry.idempotencyKey.trim()
        ? entry.idempotencyKey.trim()
        : id;
    if (idempotencyKey !== entry.idempotencyKey) {
      dirty = true;
    }

    if (seenKeys.has(idempotencyKey)) {
      dirty = true;
      continue;
    }
    seenKeys.add(idempotencyKey);

    const createdAt =
      typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt) && entry.createdAt >= 0
        ? entry.createdAt
        : 0;
    const attempts =
      typeof entry.attempts === 'number' && Number.isFinite(entry.attempts) && entry.attempts >= 0
        ? Math.floor(entry.attempts)
        : 0;
    const label = typeof entry.label === 'string' ? entry.label.slice(0, 100) : '';
    const lastError =
      typeof entry.lastError === 'string'
        ? entry.lastError.slice(0, 500)
        : entry.lastError === null
          ? null
          : undefined;

    items.push({
      id,
      idempotencyKey,
      url,
      method,
      body,
      label,
      createdAt,
      attempts,
      ...(lastError !== undefined ? { lastError } : {}),
    });
  }

  if (items.length > maxItems) {
    dirty = true;
  }

  return { items: items.slice(-maxItems), dirty };
}

/**
 * 清洗本地书籍当前章节快照对象，拒绝数组、null 条目或缺失字段。
 */
export function sanitizeBookChaptersRecord(raw: unknown): {
  map: Record<string, SanitizedBookChapterSnapshot>;
  dirty: boolean;
} {
  if (!isPlainObject(raw)) {
    return { map: {}, dirty: raw !== null && raw !== undefined };
  }

  const map: Record<string, SanitizedBookChapterSnapshot> = {};
  let dirty = false;

  for (const [key, entry] of Object.entries(raw)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      dirty = true;
      continue;
    }
    if (!isPlainObject(entry)) {
      dirty = true;
      continue;
    }
    const bookTitle = typeof entry.book_title === 'string' ? entry.book_title.trim() : '';
    const chapter = typeof entry.chapter === 'string' ? entry.chapter.trim() : '';
    if (!bookTitle || !chapter) {
      dirty = true;
      continue;
    }
    map[key] = {
      book_title: bookTitle,
      chapter,
      summary: typeof entry.summary === 'string' ? entry.summary : '',
      updated_at:
        typeof entry.updated_at === 'string' && entry.updated_at.trim()
          ? entry.updated_at.trim()
          : new Date(0).toISOString(),
      ...(typeof entry.log_id === 'string' && entry.log_id.trim()
        ? { log_id: entry.log_id }
        : {}),
    };
  }

  return { map, dirty };
}

/**
 * 判断异常是否属于动态分包（next/dynamic / Webpack Chunk）离线加载失败。
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const name =
    typeof error === 'object' && 'name' in error
      ? String((error as { name?: unknown }).name ?? '')
      : '';
  const message =
    typeof error === 'string'
      ? error
      : typeof error === 'object' && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : '';

  if (name === 'ChunkLoadError') return true;
  return /ChunkLoadError|Loading chunk [\w-]+ failed|Loading CSS chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
    message,
  );
}

export interface StorageClearLike {
  length: number;
  key: (index: number) => string | null;
  removeItem: (key: string) => void;
}

const KNOWN_COMPOUNDOS_LOCAL_KEYS = [
  'compoundos_weekly_commitments_local_v1',
  'compoundos_offline_outbox_v1',
  'compoundos_offline_outbox_failed_v1',
  'compoundos_local_core_settings_v1',
  'compoundos_workbench_prefs_v1',
  'compoundos_pomodoro_v1',
  'compoundos_fitness_rest_timer_v1',
  'compoundos_last_sync_v1',
  'compoundos_v8_book_toc_v1',
  'compoundos_v8_book_toc_meta_v1',
  'compoundos_v8_coding_companion_v1',
  'compoundos_v10_subtab_v1',
  'compoundos_local_book_chapters_v1',
  'compoundos_daily_review_push_v1',
] as const;

function clearMatchingKeys(storage: StorageClearLike | null | undefined): number {
  if (!storage) return 0;
  let removed = 0;
  const toRemove = new Set<string>();

  try {
    if (typeof storage.length === 'number' && typeof storage.key === 'function') {
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && (k.startsWith('compoundos_') || k.startsWith('compoundos-'))) {
          toRemove.add(k);
        }
      }
    }
  } catch {
    // Fallback to known keys below
  }

  for (const k of KNOWN_COMPOUNDOS_LOCAL_KEYS) {
    toRemove.add(k);
  }

  for (const k of toRemove) {
    try {
      storage.removeItem(k);
      removed += 1;
    } catch {
      // ignore individual removal failure
    }
  }
  return removed;
}

/**
 * 清理本机所有 CompoundOS 浏览器缓存（用于 ErrorBoundary 一键自愈，绝不影响云端数据）。
 */
export function clearCompoundOsCorruptedCache(storages?: {
  localStorage?: StorageClearLike | null;
  sessionStorage?: StorageClearLike | null;
}): number {
  const ls =
    storages && 'localStorage' in storages
      ? storages.localStorage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  const ss =
    storages && 'sessionStorage' in storages
      ? storages.sessionStorage
      : typeof window !== 'undefined'
        ? window.sessionStorage
        : null;

  return clearMatchingKeys(ls) + clearMatchingKeys(ss);
}
