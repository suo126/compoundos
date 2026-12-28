'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type {
  BookTocChapter,
  BookTocMetaMap,
  CodingCompanionState,
  CodingMicroNote,
  CodingMicroNoteTag,
  CodingStudyMode,
  LearningLoopPayload,
} from '@/types/compound';
import { normalizeBookTocKey } from '@/lib/book-toc';
import { migrateBookTocOnRename } from '@/lib/reading-domain';
import {
  DEFAULT_CODING_COMPANION_STATE,
  mergeBookTocState,
  mergeCodingCompanionState,
  normalizeBookTocMap,
  normalizeBookTocMeta,
  requeueFailedLearningLoopPatch,
  sanitizeCodingCompanionState,
  sanitizeLearningLoopHttpUrl,
  type BookTocMap,
  type LearningLoopPatchBody,
} from '@/lib/learning-loop-sync';

export type { BookTocMap, LearningLoopPatchBody };
export {
  mergeBookTocState,
  mergeCodingCompanionState,
  requeueFailedLearningLoopPatch,
};

// ============================================================================
// CompoundOS V8 — Client Persistence Bridge (localStorage + /api/learning-loop)
// ============================================================================

const BOOK_TOC_STORAGE_KEY = 'compoundos_v8_book_toc_v1';
const BOOK_TOC_META_STORAGE_KEY = 'compoundos_v8_book_toc_meta_v1';
const CODING_COMPANION_STORAGE_KEY = 'compoundos_v8_coding_companion_v1';

/**
 * 英语实验精学区（CET-4 Lab）本地可选认证码存储键：
 * 仅存于当前浏览器 sessionStorage（关闭标签页或锁定工作台即清除），绝不写入数据库、绝不发送到服务端、绝无默认值。
 */
export const ENGLISH_LAB_LOCAL_AUTH_KEY = 'compoundos_english_lab_local_auth_v1';

const MAX_KEEPALIVE_BODY_BYTES = 60_000;
const BASE_RETRY_DELAY_MS = 3_000;
const MAX_RETRY_DELAY_MS = 30_000;

// Shared singleton sync guard so multiple mounted tabs don't double-fetch
let remoteHydrated = false;
let remoteConfigured: boolean | null = null;
let remoteFetchPromise: Promise<void> | null = null;
let pendingRemotePatch: LearningLoopPatchBody = {};
let remotePatchTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
let lifecycleListenersBound = false;

// --- Book TOC Store ---
const tocListeners = new Set<() => void>();
let cachedTocRaw: string | null | undefined;
let cachedTocValue: BookTocMap = {};
const EMPTY_TOC: BookTocMap = {};

function notifyToc() {
  for (const l of tocListeners) l();
}

function subscribeToc(cb: () => void): () => void {
  tocListeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === BOOK_TOC_STORAGE_KEY || e.key === BOOK_TOC_META_STORAGE_KEY) {
      cachedTocRaw = undefined;
      cb();
    }
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    tocListeners.delete(cb);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

function readLocalToc(): BookTocMap {
  if (typeof window === 'undefined') return EMPTY_TOC;
  try {
    const raw = window.localStorage.getItem(BOOK_TOC_STORAGE_KEY);
    if (raw === cachedTocRaw) return cachedTocValue;
    cachedTocRaw = raw;
    if (!raw) {
      cachedTocValue = EMPTY_TOC;
      return EMPTY_TOC;
    }
    const parsed = JSON.parse(raw) as unknown;
    cachedTocValue = normalizeBookTocMap(parsed);
    return cachedTocValue;
  } catch {
    return EMPTY_TOC;
  }
}

function readLocalTocMeta(): BookTocMetaMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(BOOK_TOC_META_STORAGE_KEY);
    if (!raw) return {};
    return normalizeBookTocMeta(JSON.parse(raw));
  } catch {
    return {};
  }
}

function writeLocalToc(next: BookTocMap, nextMeta?: BookTocMetaMap): void {
  if (typeof window === 'undefined') return;
  const normalized = normalizeBookTocMap(next);
  try {
    const raw = JSON.stringify(normalized);
    window.localStorage.setItem(BOOK_TOC_STORAGE_KEY, raw);
    cachedTocRaw = raw;
    cachedTocValue = normalized;
    if (nextMeta !== undefined) {
      window.localStorage.setItem(
        BOOK_TOC_META_STORAGE_KEY,
        JSON.stringify(normalizeBookTocMeta(nextMeta)),
      );
    }
  } catch {
    // ignore quota errors
  }
  notifyToc();
}

// --- Coding Companion Store ---
const companionListeners = new Set<() => void>();
let cachedCompanionRaw: string | null | undefined;
let cachedCompanionValue: CodingCompanionState = DEFAULT_CODING_COMPANION_STATE;

function notifyCompanion() {
  for (const l of companionListeners) l();
}

function subscribeCompanion(cb: () => void): () => void {
  companionListeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === CODING_COMPANION_STORAGE_KEY) {
      cachedCompanionRaw = undefined;
      cb();
    }
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    companionListeners.delete(cb);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

function readLocalCompanion(): CodingCompanionState {
  if (typeof window === 'undefined') return DEFAULT_CODING_COMPANION_STATE;
  try {
    const raw = window.localStorage.getItem(CODING_COMPANION_STORAGE_KEY);
    if (raw === cachedCompanionRaw) return cachedCompanionValue;
    cachedCompanionRaw = raw;
    if (!raw) {
      cachedCompanionValue = DEFAULT_CODING_COMPANION_STATE;
      return DEFAULT_CODING_COMPANION_STATE;
    }
    cachedCompanionValue = sanitizeCodingCompanionState(JSON.parse(raw));
    return cachedCompanionValue;
  } catch {
    return DEFAULT_CODING_COMPANION_STATE;
  }
}

function writeLocalCompanion(next: CodingCompanionState): void {
  if (typeof window === 'undefined') return;
  const sanitized = sanitizeCodingCompanionState(next);
  try {
    const raw = JSON.stringify(sanitized);
    window.localStorage.setItem(CODING_COMPANION_STORAGE_KEY, raw);
    cachedCompanionRaw = raw;
    cachedCompanionValue = sanitized;
  } catch {
    // ignore quota errors
  }
  notifyCompanion();
}

function hasPendingPatch(patch: LearningLoopPatchBody): boolean {
  return (
    patch.book_toc !== undefined ||
    patch.book_toc_meta !== undefined ||
    patch.coding_companion !== undefined
  );
}

function bindLifecycleFlushListeners(): void {
  if (lifecycleListenersBound || typeof window === 'undefined') return;
  lifecycleListenersBound = true;

  const flushOnLeave = () => {
    if (remotePatchTimer !== null) {
      clearTimeout(remotePatchTimer);
      remotePatchTimer = null;
    }
    if (hasPendingPatch(pendingRemotePatch)) {
      void flushLearningLoopPatch({ keepalive: true });
    }
  };

  const onVisibilityChange = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden'
    ) {
      flushOnLeave();
    }
  };

  const onOnline = () => {
    if (hasPendingPatch(pendingRemotePatch) && remoteConfigured !== false) {
      retryAttempt = 0;
      void flushLearningLoopPatch({ keepalive: false });
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  window.addEventListener('pagehide', flushOnLeave);
  window.addEventListener('online', onOnline);
}

async function hydrateFromRemoteOnce(): Promise<void> {
  if (remoteHydrated || typeof window === 'undefined') return;
  bindLifecycleFlushListeners();
  if (remoteFetchPromise) return remoteFetchPromise;

  remoteFetchPromise = (async () => {
    try {
      const res = await fetch('/api/learning-loop', { cache: 'no-store' });
      if (res.status === 503) {
        remoteHydrated = true;
        remoteConfigured = false;
        return;
      }
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as LearningLoopPayload | null;
      if (!data || !data.ok) return;
      remoteHydrated = true;
      remoteConfigured = data.configured !== false;

      if (data.configured !== false) {
        const localToc = readLocalToc();
        const localTocMeta = readLocalTocMeta();
        const mergedTocResult = mergeBookTocState(
          { toc: localToc, meta: localTocMeta },
          { toc: data.book_toc ?? {}, meta: data.book_toc_meta ?? {} },
        );
        writeLocalToc(mergedTocResult.toc, mergedTocResult.meta);

        const localComp = readLocalCompanion();
        const remoteComp = sanitizeCodingCompanionState(data.coding_companion);
        const mergedCompResult = mergeCodingCompanionState(localComp, remoteComp);
        writeLocalCompanion(mergedCompResult.state);

        // Push local-newer edits/tombstones back to remote so deletions converge
        const pushBack: LearningLoopPatchBody = {};
        if (mergedTocResult.changedFromRemote) {
          pushBack.book_toc = mergedTocResult.toc;
          pushBack.book_toc_meta = mergedTocResult.meta;
        }
        if (mergedCompResult.changedFromRemote) {
          pushBack.coding_companion = mergedCompResult.state;
        }
        if (hasPendingPatch(pushBack)) {
          scheduleLearningLoopPatch(pushBack, 350);
        }
      }
    } catch {
      // Offline / unconfigured: keep localStorage cleanly
    } finally {
      remoteFetchPromise = null;
    }
  })();

  return remoteFetchPromise;
}

function scheduleRetryTimer(): void {
  if (
    typeof window === 'undefined' ||
    remoteConfigured === false ||
    !hasPendingPatch(pendingRemotePatch)
  ) {
    return;
  }
  if (remotePatchTimer !== null) return;
  const delay = Math.min(
    MAX_RETRY_DELAY_MS,
    BASE_RETRY_DELAY_MS * Math.pow(2, Math.min(retryAttempt, 4)),
  );
  retryAttempt += 1;
  remotePatchTimer = setTimeout(() => {
    remotePatchTimer = null;
    void flushLearningLoopPatch({ keepalive: false });
  }, delay);
}

function sanitizePatchBodyForWire(body: LearningLoopPatchBody): LearningLoopPatchBody {
  if (!body.coding_companion) return body;
  const comp = body.coding_companion;
  const cleanMilestoneUrls: Record<string, string> = {};
  for (const [id, rawUrl] of Object.entries(comp.milestoneSourceUrls ?? {})) {
    const safe = sanitizeLearningLoopHttpUrl(rawUrl);
    if (safe) cleanMilestoneUrls[id] = safe;
  }
  return {
    ...body,
    coding_companion: {
      ...comp,
      // 发送前剥离尚未输完或非法的 URL，避免后端 400 永久毒化后续 addMicroNote 同步
      activeSourceUrl: sanitizeLearningLoopHttpUrl(comp.activeSourceUrl),
      milestoneSourceUrls: cleanMilestoneUrls,
    },
  };
}

async function flushLearningLoopPatch(options?: {
  keepalive?: boolean;
}): Promise<void> {
  if (remoteConfigured === false) {
    pendingRemotePatch = {};
    return;
  }
  // 防止首次 hydration 尚未完成前发出旧快照 PATCH
  if (!options?.keepalive && remoteFetchPromise) {
    await remoteFetchPromise.catch(() => {});
  }
  const body = pendingRemotePatch;
  if (!hasPendingPatch(body)) {
    return;
  }
  pendingRemotePatch = {};

  const wireBody = sanitizePatchBodyForWire(body);
  const serialized = JSON.stringify(wireBody);
  const useKeepalive =
    Boolean(options?.keepalive) && serialized.length <= MAX_KEEPALIVE_BODY_BYTES;

  try {
    const res = await fetch('/api/learning-loop', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: serialized,
      ...(useKeepalive ? { keepalive: true } : {}),
    });

    if (res.status === 503) {
      const errJson = (await res.json().catch(() => null)) as {
        code?: string;
      } | null;
      if (errJson?.code === 'SUPABASE_NOT_CONFIGURED') {
        remoteConfigured = false;
        return;
      }
      pendingRemotePatch = requeueFailedLearningLoopPatch(
        body,
        pendingRemotePatch,
      );
      if (!useKeepalive) scheduleRetryTimer();
      return;
    }

    if (!res.ok) {
      if (res.status !== 400) {
        pendingRemotePatch = requeueFailedLearningLoopPatch(
          body,
          pendingRemotePatch,
        );
        if (res.status !== 401 && !useKeepalive) {
          scheduleRetryTimer();
        }
      }
      return;
    }

    retryAttempt = 0;

    // 吸收服务端合并后的最新多端状态（例如另一设备刚添加的微笔记或目录）
    if (!useKeepalive) {
      const mergedResp = (await res.json().catch(() => null)) as LearningLoopPayload | null;
      if (mergedResp && mergedResp.ok && mergedResp.configured !== false) {
        if (body.book_toc !== undefined || body.book_toc_meta !== undefined) {
          const reconciledToc = mergeBookTocState(
            { toc: readLocalToc(), meta: readLocalTocMeta() },
            { toc: mergedResp.book_toc ?? {}, meta: mergedResp.book_toc_meta ?? {} },
          );
          writeLocalToc(reconciledToc.toc, reconciledToc.meta);
        }
        if (body.coding_companion !== undefined && mergedResp.coding_companion) {
          const reconciledComp = mergeCodingCompanionState(
            readLocalCompanion(),
            sanitizeCodingCompanionState(mergedResp.coding_companion),
          );
          writeLocalCompanion(reconciledComp.state);
        }
      }
    }
  } catch {
    pendingRemotePatch = requeueFailedLearningLoopPatch(
      body,
      pendingRemotePatch,
    );
    if (!useKeepalive) {
      scheduleRetryTimer();
    }
  }
}

/**
 * PIN 解锁后恢复同步：重新触发未完成的远端拉取与 401 暂停的待发补丁。
 */
export function flushLearningLoopAfterUnlock(): void {
  if (typeof window === 'undefined' || remoteConfigured === false) return;
  retryAttempt = 0;
  if (!remoteHydrated) {
    void hydrateFromRemoteOnce();
  }
  if (hasPendingPatch(pendingRemotePatch)) {
    void flushLearningLoopPatch({ keepalive: false });
  }
}

function scheduleLearningLoopPatch(
  body: LearningLoopPatchBody,
  delayMs = 200,
): void {
  if (typeof window === 'undefined' || remoteConfigured === false) return;
  bindLifecycleFlushListeners();
  pendingRemotePatch = {
    ...pendingRemotePatch,
    ...body,
  };
  if (remotePatchTimer !== null) {
    clearTimeout(remotePatchTimer);
  }
  remotePatchTimer = setTimeout(() => {
    remotePatchTimer = null;
    void flushLearningLoopPatch({ keepalive: false });
  }, delayMs);
}

export function useBookTocStore() {
  const bookTocMap = useSyncExternalStore(
    subscribeToc,
    readLocalToc,
    () => EMPTY_TOC,
  );

  useEffect(() => {
    void hydrateFromRemoteOnce();
  }, []);

  const saveBookToc = useCallback(
    (
      bookKey: string,
      chapters: BookTocChapter[],
      legacyTitleKeyToClear?: string | null,
    ) => {
      const cleanKey = normalizeBookTocKey(bookKey);
      if (!cleanKey) return;
      const nowIso = new Date().toISOString();
      const current = readLocalToc();
      const currentMeta = readLocalTocMeta();
      const next: BookTocMap = { ...current };
      const nextMeta: BookTocMetaMap = { ...currentMeta };

      if (chapters.length === 0) {
        delete next[cleanKey];
        nextMeta[cleanKey] = { updatedAt: nowIso, deleted: true };
      } else {
        next[cleanKey] = chapters.slice(0, 200);
        nextMeta[cleanKey] = { updatedAt: nowIso };
      }

      const cleanLegacy = legacyTitleKeyToClear
        ? normalizeBookTocKey(legacyTitleKeyToClear)
        : '';
      if (cleanLegacy && cleanLegacy !== cleanKey && cleanLegacy in next) {
        delete next[cleanLegacy];
        nextMeta[cleanLegacy] = { updatedAt: nowIso, deleted: true };
      }

      writeLocalToc(next, nextMeta);
      scheduleLearningLoopPatch(
        { book_toc: next, book_toc_meta: nextMeta },
        200,
      );
    },
    [],
  );

  const migrateBookTocKey = useCallback(
    (params: { bookId: string; oldTitle: string; newTitle: string }) => {
      const current = readLocalToc();
      const currentMeta = readLocalTocMeta();
      const res = migrateBookTocOnRename(current, currentMeta, params);
      if (!res.migrated) return;
      writeLocalToc(res.toc, res.meta);
      scheduleLearningLoopPatch(
        { book_toc: res.toc, book_toc_meta: res.meta },
        200,
      );
    },
    [],
  );

  return { bookTocMap, saveBookToc, migrateBookTocKey };
}

export function useCodingCompanionStore(options?: { enabled?: boolean }) {
  const enabled = options?.enabled ?? true;
  const companion = useSyncExternalStore(
    subscribeCompanion,
    readLocalCompanion,
    () => DEFAULT_CODING_COMPANION_STATE,
  );

  useEffect(() => {
    if (!enabled) return;
    void hydrateFromRemoteOnce();
  }, [enabled]);

  const updateCompanion = useCallback(
    (
      patch: Partial<
        Pick<
          CodingCompanionState,
          'activeMode' | 'activeTopic' | 'activeSourceUrl'
        >
      >,
    ) => {
      const current = readLocalCompanion();
      const next: CodingCompanionState = {
        ...current,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      writeLocalCompanion(next);
      scheduleLearningLoopPatch({ coding_companion: next }, 650);
    },
    [],
  );

  const addMicroNote = useCallback(
    (input: {
      tag: CodingMicroNoteTag;
      content: string;
      topic?: string;
      mode?: CodingStudyMode;
    }) => {
      const cleanContent = input.content.trim().slice(0, 400);
      if (!cleanContent) return null;
      const nowIso = new Date().toISOString();
      const current = readLocalCompanion();
      const note: CodingMicroNote = {
        id:
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `mn-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        tag: input.tag,
        content: cleanContent,
        topic: (input.topic ?? current.activeTopic).trim().slice(0, 160),
        mode: input.mode ?? current.activeMode,
        createdAt: nowIso,
      };
      const nextDeletedNotes = current.deletedNoteIds
        ? { ...current.deletedNoteIds }
        : undefined;
      if (nextDeletedNotes && note.id in nextDeletedNotes) {
        delete nextDeletedNotes[note.id];
      }
      const next: CodingCompanionState = {
        ...current,
        notes: [...current.notes, note].slice(-200),
        updatedAt: nowIso,
        ...(nextDeletedNotes && Object.keys(nextDeletedNotes).length > 0
          ? { deletedNoteIds: nextDeletedNotes }
          : { deletedNoteIds: undefined }),
      };
      writeLocalCompanion(next);
      scheduleLearningLoopPatch({ coding_companion: next }, 250);
      return note;
    },
    [],
  );

  const deleteMicroNote = useCallback((noteId: string) => {
    const cleanId = noteId.trim();
    if (!cleanId) return;
    const nowIso = new Date().toISOString();
    const current = readLocalCompanion();
    const nextDeletedNotes: Record<string, string> = {
      ...(current.deletedNoteIds ?? {}),
      [cleanId]: nowIso,
    };
    const next: CodingCompanionState = {
      ...current,
      notes: current.notes.filter((n) => n.id !== cleanId),
      updatedAt: nowIso,
      deletedNoteIds: nextDeletedNotes,
    };
    writeLocalCompanion(next);
    scheduleLearningLoopPatch({ coding_companion: next }, 250);
  }, []);

  const clearNotesForTopic = useCallback((topic?: string) => {
    const nowIso = new Date().toISOString();
    const current = readLocalCompanion();
    const cleanTopic = (topic ?? '').trim().toLowerCase();
    const removedNotes = cleanTopic
      ? current.notes.filter(
          (n) => n.topic.trim().toLowerCase() === cleanTopic,
        )
      : current.notes;
    const nextDeletedNotes: Record<string, string> = {
      ...(current.deletedNoteIds ?? {}),
    };
    for (const n of removedNotes) {
      nextDeletedNotes[n.id] = nowIso;
    }
    const next: CodingCompanionState = {
      ...current,
      notes: cleanTopic
        ? current.notes.filter(
            (n) => n.topic.trim().toLowerCase() !== cleanTopic,
          )
        : [],
      updatedAt: nowIso,
      ...(Object.keys(nextDeletedNotes).length > 0
        ? { deletedNoteIds: nextDeletedNotes }
        : {}),
    };
    writeLocalCompanion(next);
    scheduleLearningLoopPatch({ coding_companion: next }, 250);
  }, []);

  const setMilestoneSourceUrl = useCallback(
    (milestoneId: string, url: string) => {
      const cleanId = milestoneId.trim();
      if (!cleanId) return;
      const nowIso = new Date().toISOString();
      const current = readLocalCompanion();
      const nextUrls = { ...current.milestoneSourceUrls };
      const nextDeletedUrls: Record<string, string> = {
        ...(current.deletedMilestoneUrls ?? {}),
      };
      const nextUrlUpdatedAt: Record<string, string> = {
        ...(current.milestoneSourceUrlUpdatedAt ?? {}),
      };
      const rawTrimmed = url.trim().slice(0, 500);
      const clean = rawTrimmed ? sanitizeLearningLoopHttpUrl(rawTrimmed) : '';
      if (clean) {
        nextUrls[cleanId] = clean;
        nextUrlUpdatedAt[cleanId] = nowIso;
        delete nextDeletedUrls[cleanId];
      } else {
        delete nextUrls[cleanId];
        delete nextUrlUpdatedAt[cleanId];
        nextDeletedUrls[cleanId] = nowIso;
      }
      const next: CodingCompanionState = {
        ...current,
        milestoneSourceUrls: nextUrls,
        updatedAt: nowIso,
        ...(Object.keys(nextDeletedUrls).length > 0
          ? { deletedMilestoneUrls: nextDeletedUrls }
          : { deletedMilestoneUrls: undefined }),
        ...(Object.keys(nextUrlUpdatedAt).length > 0
          ? { milestoneSourceUrlUpdatedAt: nextUrlUpdatedAt }
          : { milestoneSourceUrlUpdatedAt: undefined }),
      };
      writeLocalCompanion(next);
      scheduleLearningLoopPatch({ coding_companion: next }, 250);
    },
    [],
  );

  return {
    companion,
    updateCompanion,
    addMicroNote,
    deleteMicroNote,
    clearNotesForTopic,
    setMilestoneSourceUrl,
  };
}

// ============================================================================
// Pure Session-Only Browser Storage for CET-4 Lab Optional Code (Never Sent!)
// ============================================================================

const labAuthListeners = new Set<() => void>();

function notifyLabAuth() {
  for (const l of labAuthListeners) l();
}

function subscribeLabAuth(cb: () => void): () => void {
  labAuthListeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === ENGLISH_LAB_LOCAL_AUTH_KEY) cb();
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    labAuthListeners.delete(cb);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

function readLabLocalAuth(): string {
  if (typeof window === 'undefined') return '';
  try {
    const sessionVal = window.sessionStorage.getItem(ENGLISH_LAB_LOCAL_AUTH_KEY);
    if (sessionVal !== null) return sessionVal;
    // Migrate & purge any legacy localStorage value into sessionStorage
    const legacyVal = window.localStorage.getItem(ENGLISH_LAB_LOCAL_AUTH_KEY);
    if (legacyVal) {
      window.localStorage.removeItem(ENGLISH_LAB_LOCAL_AUTH_KEY);
      window.sessionStorage.setItem(ENGLISH_LAB_LOCAL_AUTH_KEY, legacyVal);
      return legacyVal;
    }
    return '';
  } catch {
    return '';
  }
}

/**
 * 清除当前浏览器中缓存的英语实验精学区认证码（同时清理 sessionStorage 与历史 localStorage）。
 * 工作台 PIN 锁定或用户手动点击「清除本机认证码」时调用。
 */
export function clearEnglishLabLocalAuth(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(ENGLISH_LAB_LOCAL_AUTH_KEY);
    window.localStorage.removeItem(ENGLISH_LAB_LOCAL_AUTH_KEY);
  } catch {
    // ignore storage errors
  }
  notifyLabAuth();
}

export function useEnglishLabLocalAuth(): [string, (val: string) => void] {
  const code = useSyncExternalStore(
    subscribeLabAuth,
    readLabLocalAuth,
    () => '',
  );

  const setCode = useCallback((val: string) => {
    if (typeof window === 'undefined') return;
    try {
      const trimmed = val.trim().slice(0, 128);
      // Always ensure legacy localStorage copy is removed
      window.localStorage.removeItem(ENGLISH_LAB_LOCAL_AUTH_KEY);
      if (trimmed) {
        window.sessionStorage.setItem(ENGLISH_LAB_LOCAL_AUTH_KEY, trimmed);
      } else {
        window.sessionStorage.removeItem(ENGLISH_LAB_LOCAL_AUTH_KEY);
      }
    } catch {
      // ignore storage errors
    }
    notifyLabAuth();
  }, []);

  return [code, setCode];
}
