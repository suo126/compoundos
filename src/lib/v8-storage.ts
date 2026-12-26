'use client';

import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type {
  BookTocChapter,
  CodingCompanionState,
  CodingMicroNote,
  CodingMicroNoteTag,
  CodingStudyMode,
  LearningLoopPayload,
} from '@/types/compound';

// ============================================================================
// CompoundOS V8 — Client Persistence Bridge (localStorage + /api/learning-loop)
// ============================================================================

const BOOK_TOC_STORAGE_KEY = 'compoundos_v8_book_toc_v1';
const CODING_COMPANION_STORAGE_KEY = 'compoundos_v8_coding_companion_v1';

/**
 * 英语实验精学区（CET-4 Lab）本地可选认证码存储键：
 * 严格仅保存在当前浏览器 localStorage，绝不写入数据库、绝不发送到服务端、绝无默认值。
 */
const ENGLISH_LAB_LOCAL_AUTH_KEY = 'compoundos_english_lab_local_auth_v1';

const DEFAULT_CODING_COMPANION: CodingCompanionState = {
  activeMode: 'project',
  activeTopic: '',
  activeSourceUrl: '',
  notes: [],
  milestoneSourceUrls: {},
};

const VALID_MODES = new Set<string>(['book', 'video', 'project', 'debug']);
const VALID_TAGS = new Set<string>(['blocker', 'error', 'api', 'insight']);

export type BookTocMap = Record<string, BookTocChapter[]>;

// Shared singleton sync guard so multiple mounted tabs don't double-fetch
let remoteHydrated = false;
let remoteConfigured: boolean | null = null;
let remoteFetchPromise: Promise<void> | null = null;
let pendingRemotePatch: {
  book_toc?: BookTocMap;
  coding_companion?: CodingCompanionState;
} = {};
let remotePatchTimer: ReturnType<typeof setTimeout> | null = null;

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
    if (e.key === BOOK_TOC_STORAGE_KEY) {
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
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      cachedTocValue = EMPTY_TOC;
      return EMPTY_TOC;
    }
    cachedTocValue = parsed as BookTocMap;
    return cachedTocValue;
  } catch {
    return EMPTY_TOC;
  }
}

function writeLocalToc(next: BookTocMap): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = JSON.stringify(next);
    window.localStorage.setItem(BOOK_TOC_STORAGE_KEY, raw);
    cachedTocRaw = raw;
    cachedTocValue = next;
  } catch {
    // ignore quota errors
  }
  notifyToc();
}

// --- Coding Companion Store ---
const companionListeners = new Set<() => void>();
let cachedCompanionRaw: string | null | undefined;
let cachedCompanionValue: CodingCompanionState = DEFAULT_CODING_COMPANION;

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

function sanitizeCompanion(raw: unknown): CodingCompanionState {
  if (!raw || typeof raw !== 'object') return DEFAULT_CODING_COMPANION;
  const obj = raw as Record<string, unknown>;
  const activeMode: CodingStudyMode =
    typeof obj.activeMode === 'string' && VALID_MODES.has(obj.activeMode)
      ? (obj.activeMode as CodingStudyMode)
      : 'project';
  const activeTopic =
    typeof obj.activeTopic === 'string' ? obj.activeTopic.slice(0, 160) : '';
  const activeSourceUrl =
    typeof obj.activeSourceUrl === 'string' ? obj.activeSourceUrl.slice(0, 500) : '';

  const notes: CodingMicroNote[] = Array.isArray(obj.notes)
    ? obj.notes
        .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === 'object'))
        .map((n) => ({
          id: typeof n.id === 'string' ? n.id : `mn-${Math.random().toString(36).slice(2, 8)}`,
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
            typeof n.createdAt === 'string' ? n.createdAt : new Date().toISOString(),
        }))
        .filter((n) => n.content.trim().length > 0)
        .slice(-200)
    : [];

  const milestoneSourceUrls: Record<string, string> = {};
  if (obj.milestoneSourceUrls && typeof obj.milestoneSourceUrls === 'object') {
    for (const [k, v] of Object.entries(obj.milestoneSourceUrls as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) {
        milestoneSourceUrls[k] = v.trim().slice(0, 500);
      }
    }
  }

  return { activeMode, activeTopic, activeSourceUrl, notes, milestoneSourceUrls };
}

function readLocalCompanion(): CodingCompanionState {
  if (typeof window === 'undefined') return DEFAULT_CODING_COMPANION;
  try {
    const raw = window.localStorage.getItem(CODING_COMPANION_STORAGE_KEY);
    if (raw === cachedCompanionRaw) return cachedCompanionValue;
    cachedCompanionRaw = raw;
    if (!raw) {
      cachedCompanionValue = DEFAULT_CODING_COMPANION;
      return DEFAULT_CODING_COMPANION;
    }
    cachedCompanionValue = sanitizeCompanion(JSON.parse(raw));
    return cachedCompanionValue;
  } catch {
    return DEFAULT_CODING_COMPANION;
  }
}

function writeLocalCompanion(next: CodingCompanionState): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = JSON.stringify(next);
    window.localStorage.setItem(CODING_COMPANION_STORAGE_KEY, raw);
    cachedCompanionRaw = raw;
    cachedCompanionValue = next;
  } catch {
    // ignore quota errors
  }
  notifyCompanion();
}

async function hydrateFromRemoteOnce(): Promise<void> {
  if (remoteHydrated || typeof window === 'undefined') return;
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
        if (Object.keys(data.book_toc ?? {}).length > 0 || Object.keys(localToc).length === 0) {
          writeLocalToc({ ...localToc, ...(data.book_toc ?? {}) });
        }

        const localComp = readLocalCompanion();
        const remoteComp = sanitizeCompanion(data.coding_companion);
        const mergedNotesMap = new Map<string, CodingMicroNote>();
        for (const n of remoteComp.notes) mergedNotesMap.set(n.id, n);
        for (const n of localComp.notes) mergedNotesMap.set(n.id, n);
        const mergedNotes = Array.from(mergedNotesMap.values())
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
          .slice(-200);

        writeLocalCompanion({
          activeMode: localComp.activeTopic ? localComp.activeMode : remoteComp.activeMode,
          activeTopic: localComp.activeTopic || remoteComp.activeTopic,
          activeSourceUrl: localComp.activeSourceUrl || remoteComp.activeSourceUrl,
          notes: mergedNotes,
          milestoneSourceUrls: {
            ...remoteComp.milestoneSourceUrls,
            ...localComp.milestoneSourceUrls,
          },
        });
      }
    } catch {
      // Offline / unconfigured: keep localStorage cleanly
    } finally {
      remoteFetchPromise = null;
    }
  })();

  return remoteFetchPromise;
}

async function flushLearningLoopPatch(): Promise<void> {
  if (remoteConfigured === false) {
    pendingRemotePatch = {};
    return;
  }
  const body = pendingRemotePatch;
  pendingRemotePatch = {};
  if (body.book_toc === undefined && body.coding_companion === undefined) {
    return;
  }
  try {
    const res = await fetch('/api/learning-loop', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.status === 503) {
      remoteConfigured = false;
    }
  } catch {
    // Keep optimistic localStorage state if offline or unconfigured
  }
}

function scheduleLearningLoopPatch(
  body: {
    book_toc?: BookTocMap;
    coding_companion?: CodingCompanionState;
  },
  delayMs = 200,
): void {
  if (typeof window === 'undefined' || remoteConfigured === false) return;
  pendingRemotePatch = {
    ...pendingRemotePatch,
    ...body,
  };
  if (remotePatchTimer !== null) {
    clearTimeout(remotePatchTimer);
  }
  remotePatchTimer = setTimeout(() => {
    remotePatchTimer = null;
    void flushLearningLoopPatch();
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

  const saveBookToc = useCallback((bookKey: string, chapters: BookTocChapter[]) => {
    const cleanKey = bookKey.trim().slice(0, 120);
    if (!cleanKey) return;
    const current = readLocalToc();
    const next: BookTocMap = { ...current };
    if (chapters.length === 0) {
      delete next[cleanKey];
    } else {
      next[cleanKey] = chapters.slice(0, 200);
    }
    writeLocalToc(next);
    scheduleLearningLoopPatch({ book_toc: next }, 200);
  }, []);

  return { bookTocMap, saveBookToc };
}

export function useCodingCompanionStore() {
  const companion = useSyncExternalStore(
    subscribeCompanion,
    readLocalCompanion,
    () => DEFAULT_CODING_COMPANION,
  );

  useEffect(() => {
    void hydrateFromRemoteOnce();
  }, []);

  const updateCompanion = useCallback(
    (patch: Partial<Pick<CodingCompanionState, 'activeMode' | 'activeTopic' | 'activeSourceUrl'>>) => {
      const current = readLocalCompanion();
      const next: CodingCompanionState = {
        ...current,
        ...patch,
      };
      writeLocalCompanion(next);
      scheduleLearningLoopPatch({ coding_companion: next }, 650);
    },
    [],
  );

  const addMicroNote = useCallback(
    (input: { tag: CodingMicroNoteTag; content: string; topic?: string; mode?: CodingStudyMode }) => {
      const cleanContent = input.content.trim().slice(0, 400);
      if (!cleanContent) return null;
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
        createdAt: new Date().toISOString(),
      };
      const next: CodingCompanionState = {
        ...current,
        notes: [...current.notes, note].slice(-200),
      };
      writeLocalCompanion(next);
      scheduleLearningLoopPatch({ coding_companion: next }, 250);
      return note;
    },
    [],
  );

  const deleteMicroNote = useCallback((noteId: string) => {
    const current = readLocalCompanion();
    const next: CodingCompanionState = {
      ...current,
      notes: current.notes.filter((n) => n.id !== noteId),
    };
    writeLocalCompanion(next);
    scheduleLearningLoopPatch({ coding_companion: next }, 250);
  }, []);

  const clearNotesForTopic = useCallback((topic?: string) => {
    const current = readLocalCompanion();
    const cleanTopic = (topic ?? '').trim().toLowerCase();
    const next: CodingCompanionState = {
      ...current,
      notes: cleanTopic
        ? current.notes.filter((n) => n.topic.trim().toLowerCase() !== cleanTopic)
        : [],
    };
    writeLocalCompanion(next);
    scheduleLearningLoopPatch({ coding_companion: next }, 250);
  }, []);

  const setMilestoneSourceUrl = useCallback((milestoneId: string, url: string) => {
    const current = readLocalCompanion();
    const nextUrls = { ...current.milestoneSourceUrls };
    const clean = url.trim().slice(0, 500);
    if (clean) {
      nextUrls[milestoneId] = clean;
    } else {
      delete nextUrls[milestoneId];
    }
    const next: CodingCompanionState = {
      ...current,
      milestoneSourceUrls: nextUrls,
    };
    writeLocalCompanion(next);
    scheduleLearningLoopPatch({ coding_companion: next }, 250);
  }, []);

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
// Pure Local Browser-Only Storage for CET-4 Lab Optional Code (Never Sent!)
// ============================================================================

const labAuthListeners = new Set<() => void>();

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
    return window.localStorage.getItem(ENGLISH_LAB_LOCAL_AUTH_KEY) ?? '';
  } catch {
    return '';
  }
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
      if (trimmed) {
        window.localStorage.setItem(ENGLISH_LAB_LOCAL_AUTH_KEY, trimmed);
      } else {
        window.localStorage.removeItem(ENGLISH_LAB_LOCAL_AUTH_KEY);
      }
    } catch {
      // ignore storage errors
    }
    for (const l of labAuthListeners) l();
  }, []);

  return [code, setCode];
}
