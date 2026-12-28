import type {
  BookTocChapter,
  BookTocMetaEntry,
  BookTocMetaMap,
  CodingCompanionState,
  CodingMicroNote,
  CodingMicroNoteTag,
  CodingStudyMode,
} from '@/types/compound';
import { normalizeBookTocKey } from '@/lib/book-toc';

// ============================================================================
// CompoundOS V8 — Pure Sync, Timestamp LWW & Tombstone Reconciliation Helpers
// Pure module: zero React/DOM/Node/Supabase imports (unit-testable in Node).
// ============================================================================

export type BookTocMap = Record<string, BookTocChapter[]>;

export interface LearningLoopPatchBody {
  book_toc?: BookTocMap;
  book_toc_meta?: BookTocMetaMap;
  coding_companion?: CodingCompanionState;
}

export const DEFAULT_CODING_COMPANION_STATE: CodingCompanionState = {
  activeMode: 'project',
  activeTopic: '',
  activeSourceUrl: '',
  notes: [],
  milestoneSourceUrls: {},
};

const VALID_MODES = new Set<string>(['book', 'video', 'project', 'debug']);
const VALID_TAGS = new Set<string>(['blocker', 'error', 'api', 'insight']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_TOMBSTONES = 400;
const MAX_BOOK_META_ENTRIES = 200;

function isSafeKey(key: string): boolean {
  return Boolean(key) && !FORBIDDEN_KEYS.has(key);
}

export function sanitizeLearningLoopHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().slice(0, 500);
  if (!trimmed) return '';
  if (
    /^[a-zA-Z][a-zA-Z\d+\-.]*:(?!\d+(?:[/?#]|$))/.test(trimmed) &&
    !/^https?:\/\//i.test(trimmed)
  ) {
    return '';
  }
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      !parsed.username &&
      !parsed.password &&
      Boolean(parsed.hostname) &&
      parsed.hostname.includes('.')
    ) {
      return parsed.toString().slice(0, 500);
    }
    return '';
  } catch {
    return '';
  }
}

export function parseIsoTimestampMs(iso: unknown): number {
  if (typeof iso !== 'string' || !iso.trim()) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

function sanitizeTombstoneRecord(
  raw: unknown,
  maxEntries = MAX_TOMBSTONES,
): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: Array<[string, string, number]> = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = k.trim().slice(0, 120);
    if (!isSafeKey(cleanKey)) continue;
    const ms = parseIsoTimestampMs(v);
    if (ms > 0 && typeof v === 'string') {
      entries.push([cleanKey, v.trim().slice(0, 60), ms]);
    }
  }
  entries.sort((a, b) => b[2] - a[2]);
  const out: Record<string, string> = {};
  for (const [k, v] of entries.slice(0, maxEntries)) {
    out[k] = v;
  }
  return out;
}

export function normalizeBookTocMap(raw: unknown): BookTocMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: BookTocMap = {};
  for (const [rawKey, chapters] of Object.entries(raw as Record<string, unknown>)) {
    const key = normalizeBookTocKey(rawKey);
    if (!isSafeKey(key) || !Array.isArray(chapters)) continue;
    const cleanChapters = chapters
      .filter(
        (ch): ch is BookTocChapter =>
          Boolean(ch) &&
          typeof ch === 'object' &&
          !Array.isArray(ch) &&
          typeof (ch as { title?: unknown }).title === 'string' &&
          ((ch as { title: string }).title.trim().length > 0),
      )
      .slice(0, 200);
    if (cleanChapters.length === 0) continue;
    out[key] = cleanChapters;
  }
  return out;
}

export function normalizeBookTocMeta(raw: unknown): BookTocMetaMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries: Array<[string, BookTocMetaEntry, number]> = [];
  for (const [rawKey, val] of Object.entries(raw as Record<string, unknown>)) {
    const key = normalizeBookTocKey(rawKey);
    if (!isSafeKey(key) || !val || typeof val !== 'object' || Array.isArray(val)) {
      continue;
    }
    const obj = val as Record<string, unknown>;
    const ms = parseIsoTimestampMs(obj.updatedAt);
    if (ms <= 0 || typeof obj.updatedAt !== 'string') continue;
    entries.push([
      key,
      {
        updatedAt: obj.updatedAt.trim().slice(0, 60),
        ...(obj.deleted === true ? { deleted: true } : {}),
      },
      ms,
    ]);
  }
  entries.sort((a, b) => b[2] - a[2]);
  const out: BookTocMetaMap = {};
  for (const [key, entry] of entries.slice(0, MAX_BOOK_META_ENTRIES)) {
    const existing = out[key];
    if (!existing || parseIsoTimestampMs(entry.updatedAt) > parseIsoTimestampMs(existing.updatedAt)) {
      out[key] = entry;
    }
  }
  return out;
}

function stableJsonEqual(a: unknown, b: unknown): boolean {
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/**
 * 按书籍维度以 updatedAt + deleted tombstone 合并本地与远端目录地图。
 * - 本地更新更新时间戳更高时保留本地；
 * - 本地已清空/删除（tombstone）时不被旧远端或无时间戳远端复活；
 * - 兼容无 updatedAt 的旧数据（双向均无时间戳时优先保留本地已有目录，防止覆盖）。
 */
export function mergeBookTocState(
  local: { toc: BookTocMap; meta?: BookTocMetaMap },
  remote: { toc: BookTocMap; meta?: BookTocMetaMap },
): {
  toc: BookTocMap;
  meta: BookTocMetaMap;
  changedFromRemote: boolean;
} {
  const localToc = normalizeBookTocMap(local.toc);
  const localMeta = normalizeBookTocMeta(local.meta);
  const remoteToc = normalizeBookTocMap(remote.toc);
  const remoteMeta = normalizeBookTocMeta(remote.meta);

  const allKeys = new Set<string>([
    ...Object.keys(localToc),
    ...Object.keys(localMeta),
    ...Object.keys(remoteToc),
    ...Object.keys(remoteMeta),
  ]);

  const mergedToc: BookTocMap = {};
  const mergedMeta: BookTocMetaMap = {};

  for (const key of allKeys) {
    if (!isSafeKey(key)) continue;
    const lChapters = localToc[key];
    const rChapters = remoteToc[key];
    const lMeta = localMeta[key];
    const rMeta = remoteMeta[key];
    const lTs = parseIsoTimestampMs(lMeta?.updatedAt);
    const rTs = parseIsoTimestampMs(rMeta?.updatedAt);
    const lDeleted = Boolean(lMeta?.deleted);
    const rDeleted = Boolean(rMeta?.deleted);

    if (lTs > 0 || rTs > 0) {
      let useLocal: boolean;
      if (lTs > rTs) {
        useLocal = true;
      } else if (rTs > lTs) {
        useLocal = false;
      } else {
        // Equal timestamps: deletion wins to prevent resurrection; otherwise prefer local
        useLocal = rDeleted && !lDeleted ? false : true;
      }

      if (useLocal) {
        if (lMeta) mergedMeta[key] = lMeta;
        if (!lDeleted && lChapters && lChapters.length > 0) {
          mergedToc[key] = lChapters;
        }
      } else {
        if (rMeta) mergedMeta[key] = rMeta;
        if (!rDeleted && rChapters && rChapters.length > 0) {
          mergedToc[key] = rChapters;
        }
      }
    } else {
      // Legacy records (no updatedAt on either side): preserve local if present, else adopt remote
      if (lChapters && lChapters.length > 0) {
        mergedToc[key] = lChapters;
      } else if (rChapters && rChapters.length > 0) {
        mergedToc[key] = rChapters;
      }
    }
  }

  const changedFromRemote =
    !stableJsonEqual(mergedToc, remoteToc) ||
    !stableJsonEqual(mergedMeta, remoteMeta);

  return {
    toc: mergedToc,
    meta: mergedMeta,
    changedFromRemote,
  };
}

export function sanitizeCodingCompanionState(raw: unknown): CodingCompanionState {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_CODING_COMPANION_STATE,
      notes: [],
      milestoneSourceUrls: {},
    };
  }
  const obj = raw as Record<string, unknown>;
  const activeMode: CodingStudyMode =
    typeof obj.activeMode === 'string' && VALID_MODES.has(obj.activeMode)
      ? (obj.activeMode as CodingStudyMode)
      : 'project';
  const activeTopic =
    typeof obj.activeTopic === 'string' ? obj.activeTopic.slice(0, 160) : '';
  const activeSourceUrl =
    typeof obj.activeSourceUrl === 'string'
      ? obj.activeSourceUrl.slice(0, 500)
      : '';

  const deletedNoteIds = sanitizeTombstoneRecord(obj.deletedNoteIds);
  const deletedMilestoneUrls = sanitizeTombstoneRecord(obj.deletedMilestoneUrls);
  const milestoneSourceUrlUpdatedAt = sanitizeTombstoneRecord(
    obj.milestoneSourceUrlUpdatedAt,
    MAX_BOOK_META_ENTRIES,
  );

  const notes: CodingMicroNote[] = Array.isArray(obj.notes)
    ? obj.notes
        .filter((n): n is Record<string, unknown> =>
          Boolean(n && typeof n === 'object'),
        )
        .map((n) => ({
          id:
            typeof n.id === 'string' && n.id.trim()
              ? n.id.trim().slice(0, 80)
              : `mn-${Math.random().toString(36).slice(2, 8)}`,
          tag:
            typeof n.tag === 'string' && VALID_TAGS.has(n.tag)
              ? (n.tag as CodingMicroNoteTag)
              : 'blocker',
          content: typeof n.content === 'string' ? n.content.slice(0, 400) : '',
          topic: typeof n.topic === 'string' ? n.topic.slice(0, 160) : '',
          mode:
            typeof n.mode === 'string' && VALID_MODES.has(n.mode)
              ? (n.mode as CodingStudyMode)
              : 'project',
          createdAt:
            typeof n.createdAt === 'string' && n.createdAt.trim()
              ? n.createdAt.trim().slice(0, 60)
              : new Date().toISOString(),
        }))
        .filter((n) => n.content.trim().length > 0 && !(n.id in deletedNoteIds))
        .slice(-200)
    : [];

  const milestoneSourceUrls: Record<string, string> = {};
  if (
    obj.milestoneSourceUrls &&
    typeof obj.milestoneSourceUrls === 'object' &&
    !Array.isArray(obj.milestoneSourceUrls)
  ) {
    for (const [k, v] of Object.entries(
      obj.milestoneSourceUrls as Record<string, unknown>,
    )) {
      const cleanKey = k.trim().slice(0, 100);
      if (!isSafeKey(cleanKey)) continue;
      if (typeof v === 'string' && v.trim()) {
        milestoneSourceUrls[cleanKey] = v.trim().slice(0, 500);
      }
    }
  }

  const updatedAt =
    parseIsoTimestampMs(obj.updatedAt) > 0 && typeof obj.updatedAt === 'string'
      ? obj.updatedAt.trim().slice(0, 60)
      : undefined;

  return {
    activeMode,
    activeTopic,
    activeSourceUrl,
    notes,
    milestoneSourceUrls,
    ...(updatedAt ? { updatedAt } : {}),
    ...(Object.keys(deletedNoteIds).length > 0 ? { deletedNoteIds } : {}),
    ...(Object.keys(deletedMilestoneUrls).length > 0
      ? { deletedMilestoneUrls }
      : {}),
    ...(Object.keys(milestoneSourceUrlUpdatedAt).length > 0
      ? { milestoneSourceUrlUpdatedAt }
      : {}),
  };
}

function mergeTombstoneRecords(
  a?: Record<string, string>,
  b?: Record<string, string>,
): Record<string, string> {
  const combined: Record<string, string> = {};
  for (const src of [a, b]) {
    if (!src) continue;
    for (const [id, ts] of Object.entries(src)) {
      if (!isSafeKey(id)) continue;
      const ms = parseIsoTimestampMs(ts);
      if (ms <= 0) continue;
      const prevMs = parseIsoTimestampMs(combined[id]);
      if (ms > prevMs) {
        combined[id] = ts;
      }
    }
  }
  return sanitizeTombstoneRecord(combined, MAX_TOMBSTONES);
}

/**
 * 按 updatedAt + deletedNoteIds/deletedMilestoneUrls tombstone 合并本地与远端编程伴学状态。
 * 保证本地删除的微笔记/里程碑外链不会被远端 hydration 复活，同时保留双端新增笔记。
 */
export function mergeCodingCompanionState(
  localRaw: CodingCompanionState,
  remoteRaw: CodingCompanionState,
): {
  state: CodingCompanionState;
  changedFromRemote: boolean;
} {
  const local = sanitizeCodingCompanionState(localRaw);
  const remote = sanitizeCodingCompanionState(remoteRaw);

  const localTs = parseIsoTimestampMs(local.updatedAt);
  const remoteTs = parseIsoTimestampMs(remote.updatedAt);

  const mergedDeletedNoteIds = mergeTombstoneRecords(
    local.deletedNoteIds,
    remote.deletedNoteIds,
  );
  const mergedDeletedMilestoneUrls = mergeTombstoneRecords(
    local.deletedMilestoneUrls,
    remote.deletedMilestoneUrls,
  );

  // Merge notes: union minus tombstoned IDs (unless recreated strictly after tombstone)
  const mergedNotesMap = new Map<string, CodingMicroNote>();
  for (const n of remote.notes) {
    const deletedMs = parseIsoTimestampMs(mergedDeletedNoteIds[n.id]);
    const createdMs = parseIsoTimestampMs(n.createdAt);
    if (deletedMs > 0 && createdMs <= deletedMs) continue;
    mergedNotesMap.set(n.id, n);
  }
  for (const n of local.notes) {
    const deletedMs = parseIsoTimestampMs(mergedDeletedNoteIds[n.id]);
    const createdMs = parseIsoTimestampMs(n.createdAt);
    if (deletedMs > 0 && createdMs <= deletedMs) continue;
    mergedNotesMap.set(n.id, n);
  }
  const mergedNotes = Array.from(mergedNotesMap.values())
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .slice(-200);

  // Merge milestoneSourceUrls respecting tombstones & per-URL timestamps
  // 优先读取单条 URL 的独立 updatedAt，防止修改 activeTopic/notes 时误复活另一设备已删的里程碑链接
  const mergedUrls: Record<string, string> = {};
  const mergedUrlUpdatedAt: Record<string, string> = {};
  const hasLocalPerUrlMap = Boolean(
    local.milestoneSourceUrlUpdatedAt &&
      Object.keys(local.milestoneSourceUrlUpdatedAt).length > 0,
  );
  const hasRemotePerUrlMap = Boolean(
    remote.milestoneSourceUrlUpdatedAt &&
      Object.keys(remote.milestoneSourceUrlUpdatedAt).length > 0,
  );

  const allUrlKeys = new Set<string>([
    ...Object.keys(remote.milestoneSourceUrls),
    ...Object.keys(local.milestoneSourceUrls),
  ]);
  for (const key of allUrlKeys) {
    if (!isSafeKey(key)) continue;
    const deletedMs = parseIsoTimestampMs(mergedDeletedMilestoneUrls[key]);
    const lVal = local.milestoneSourceUrls[key];
    const rVal = remote.milestoneSourceUrls[key];

    const lUrlIso = local.milestoneSourceUrlUpdatedAt?.[key];
    const rUrlIso = remote.milestoneSourceUrlUpdatedAt?.[key];
    const lUrlTs =
      parseIsoTimestampMs(lUrlIso) || (hasLocalPerUrlMap ? 0 : localTs);
    const rUrlTs =
      parseIsoTimestampMs(rUrlIso) || (hasRemotePerUrlMap ? 0 : remoteTs);

    if (deletedMs > 0) {
      const localRevived = Boolean(lVal) && lUrlTs > deletedMs;
      const remoteRevived = Boolean(rVal) && rUrlTs > deletedMs;
      if (localRevived && (!remoteRevived || lUrlTs >= rUrlTs)) {
        mergedUrls[key] = lVal!;
        if (lUrlIso) mergedUrlUpdatedAt[key] = lUrlIso;
      } else if (remoteRevived) {
        mergedUrls[key] = rVal!;
        if (rUrlIso) mergedUrlUpdatedAt[key] = rUrlIso;
      }
      continue;
    }
    if (lVal && rVal) {
      if (rUrlTs > lUrlTs) {
        mergedUrls[key] = rVal;
        if (rUrlIso) mergedUrlUpdatedAt[key] = rUrlIso;
      } else {
        mergedUrls[key] = lVal;
        if (lUrlIso) mergedUrlUpdatedAt[key] = lUrlIso;
      }
    } else if (lVal) {
      mergedUrls[key] = lVal;
      if (lUrlIso) mergedUrlUpdatedAt[key] = lUrlIso;
    } else if (rVal) {
      mergedUrls[key] = rVal;
      if (rUrlIso) mergedUrlUpdatedAt[key] = rUrlIso;
    }
  }

  // Merge scalar fields by updatedAt (legacy fallback when neither has updatedAt)
  let activeMode: CodingStudyMode;
  let activeTopic: string;
  let activeSourceUrl: string;
  if (localTs > 0 || remoteTs > 0) {
    const useLocal = localTs >= remoteTs;
    activeMode = useLocal ? local.activeMode : remote.activeMode;
    activeTopic = useLocal ? local.activeTopic : remote.activeTopic;
    activeSourceUrl = useLocal ? local.activeSourceUrl : remote.activeSourceUrl;
  } else {
    activeMode = local.activeTopic ? local.activeMode : remote.activeMode;
    activeTopic = local.activeTopic || remote.activeTopic;
    activeSourceUrl = local.activeSourceUrl || remote.activeSourceUrl;
  }

  const maxUpdatedAt =
    localTs >= remoteTs ? local.updatedAt : remote.updatedAt;

  const state: CodingCompanionState = {
    activeMode,
    activeTopic,
    activeSourceUrl,
    notes: mergedNotes,
    milestoneSourceUrls: mergedUrls,
    ...(maxUpdatedAt ? { updatedAt: maxUpdatedAt } : {}),
    ...(Object.keys(mergedDeletedNoteIds).length > 0
      ? { deletedNoteIds: mergedDeletedNoteIds }
      : {}),
    ...(Object.keys(mergedDeletedMilestoneUrls).length > 0
      ? { deletedMilestoneUrls: mergedDeletedMilestoneUrls }
      : {}),
    ...(Object.keys(mergedUrlUpdatedAt).length > 0
      ? { milestoneSourceUrlUpdatedAt: mergedUrlUpdatedAt }
      : {}),
  };

  const changedFromRemote = !stableJsonEqual(state, remote);
  return { state, changedFromRemote };
}

/**
 * PATCH 失败/断网时，把未落库的 failedBody 安全合并回待重试队列，
 * 同时确保请求期间新产生的 currentPending 变更不被旧快照覆盖。
 */
export function requeueFailedLearningLoopPatch(
  failedBody: LearningLoopPatchBody,
  currentPending: LearningLoopPatchBody,
): LearningLoopPatchBody {
  const next: LearningLoopPatchBody = { ...currentPending };
  if (next.book_toc === undefined && failedBody.book_toc !== undefined) {
    next.book_toc = failedBody.book_toc;
    if (next.book_toc_meta === undefined && failedBody.book_toc_meta !== undefined) {
      next.book_toc_meta = failedBody.book_toc_meta;
    }
  } else if (
    next.book_toc_meta === undefined &&
    failedBody.book_toc_meta !== undefined
  ) {
    next.book_toc_meta = failedBody.book_toc_meta;
  }
  if (
    next.coding_companion === undefined &&
    failedBody.coding_companion !== undefined
  ) {
    next.coding_companion = failedBody.coding_companion;
  }
  return next;
}
