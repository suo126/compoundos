'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type {
  ApiErrorResponse,
  BookItem,
  CodingMilestone,
  GetBooksResponse,
  GetReviewsResponse,
  SyncChannelResult,
  SyncStatus,
} from '@/types/compound';
import type { GetCodingRoadmapResponse } from '@/components/coding/coding-utils';

// ============================================================================
// Persisted Sidebar Collapse State (Hydration-Safe via useSyncExternalStore)
// ============================================================================

const SIDEBAR_COLLAPSED_KEY = 'compoundos_sidebar_collapsed_v1';
const LAST_SYNC_STORAGE_KEY = 'compoundos_last_sync_v1';

const collapseListeners = new Set<() => void>();

function subscribeCollapseStore(callback: () => void): () => void {
  collapseListeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (e.key === SIDEBAR_COLLAPSED_KEY) {
      callback();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    collapseListeners.delete(callback);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

function getCollapseSnapshot(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function getCollapseServerSnapshot(): boolean {
  return false;
}

export function useSidebarCollapsed(): {
  collapsed: boolean;
  toggleCollapsed: () => void;
  setCollapsed: (next: boolean) => void;
} {
  const collapsed = useSyncExternalStore(
    subscribeCollapseStore,
    getCollapseSnapshot,
    getCollapseServerSnapshot,
  );

  const setCollapsed = useCallback((next: boolean) => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
    } catch {
      // Ignore storage quota errors
    }
    for (const listener of collapseListeners) {
      listener();
    }
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed(!getCollapseSnapshot());
  }, [setCollapsed]);

  return { collapsed, toggleCollapsed, setCollapsed };
}

// ============================================================================
// Persisted Sync Status Cache (Honest Cross-Reload Sync Memory)
// ============================================================================

function isValidChannelResult(val: unknown): val is SyncChannelResult {
  if (!val || typeof val !== 'object') return false;
  const status = (val as { status?: unknown }).status;
  return status === 'ok' || status === 'skipped' || status === 'error';
}

const syncListeners = new Set<() => void>();
let cachedSyncRaw: string | null | undefined;
let cachedSyncValue: SyncStatus | null = null;

function subscribeSyncStore(callback: () => void): () => void {
  syncListeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (e.key === LAST_SYNC_STORAGE_KEY) {
      cachedSyncRaw = undefined;
      callback();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    syncListeners.delete(callback);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

function getSyncSnapshot(): SyncStatus | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAST_SYNC_STORAGE_KEY);
    if (raw === cachedSyncRaw) {
      return cachedSyncValue;
    }
    cachedSyncRaw = raw;
    if (!raw) {
      cachedSyncValue = null;
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<SyncStatus>;
    if (
      isValidChannelResult(parsed.notion) &&
      isValidChannelResult(parsed.sheets) &&
      isValidChannelResult(parsed.docs) &&
      isValidChannelResult(parsed.n8n)
    ) {
      cachedSyncValue = {
        notion: parsed.notion,
        sheets: parsed.sheets,
        docs: parsed.docs,
        n8n: parsed.n8n,
      };
      return cachedSyncValue;
    }
    cachedSyncValue = null;
    return null;
  } catch {
    cachedSyncValue = null;
    return null;
  }
}

function getSyncServerSnapshot(): SyncStatus | null {
  return null;
}

export function usePersistedSyncStatus(): SyncStatus | null {
  return useSyncExternalStore(
    subscribeSyncStore,
    getSyncSnapshot,
    getSyncServerSnapshot,
  );
}

export function savePersistedSyncStatus(status: SyncStatus): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = JSON.stringify(status);
    window.localStorage.setItem(LAST_SYNC_STORAGE_KEY, raw);
    cachedSyncRaw = raw;
    cachedSyncValue = status;
  } catch {
    // Ignore storage quota errors
  }
  for (const listener of syncListeners) {
    listener();
  }
}

// ============================================================================
// Sidebar Read-Only Context Data (Active Book, Next Lesson, Reviews & Sync Proof)
// ============================================================================

export interface SidebarReviewSummary {
  loading: boolean;
  dueCount: number;
  configured: boolean | null;
  warning: string | null;
}

export interface SidebarContextData {
  reviews: SidebarReviewSummary;
  readingLoading: boolean;
  activeBook: BookItem | null;
  codingLoading: boolean;
  nextMilestone: CodingMilestone | null;
  allMilestonesDone: boolean;
  hasVerifiedDocRef: boolean;
  hasVerifiedNotionUrl: boolean;
  applyLiveReviewSummary: (summary: {
    dueCount: number;
    configured: boolean | null;
    warning: string | null;
  }) => void;
}

type ExtendedReviewsResponse = GetReviewsResponse & {
  configured?: boolean;
};

interface UseSidebarContextOptions {
  enabled: boolean;
  refreshSignal: number;
  /** When true, ReviewBlindBox on Today tab already fetches /api/reviews and reports upward */
  deferReviewsFetch: boolean;
  onUnauthorized?: () => void;
}

export function useSidebarContext({
  enabled,
  refreshSignal,
  deferReviewsFetch,
  onUnauthorized,
}: UseSidebarContextOptions): SidebarContextData {
  const [reviews, setReviews] = useState<SidebarReviewSummary>({
    loading: true,
    dueCount: 0,
    configured: null,
    warning: null,
  });
  const [readingLoading, setReadingLoading] = useState(true);
  const [activeBook, setActiveBook] = useState<BookItem | null>(null);
  const [codingLoading, setCodingLoading] = useState(true);
  const [nextMilestone, setNextMilestone] = useState<CodingMilestone | null>(
    null,
  );
  const [allMilestonesDone, setAllMilestonesDone] = useState(false);
  const [hasVerifiedDocRef, setHasVerifiedDocRef] = useState(false);
  const [hasVerifiedNotionUrl, setHasVerifiedNotionUrl] = useState(false);

  const applyLiveReviewSummary = useCallback(
    (summary: {
      dueCount: number;
      configured: boolean | null;
      warning: string | null;
    }) => {
      setReviews((prev) => ({
        loading: false,
        dueCount: Math.max(0, summary.dueCount),
        configured:
          summary.configured !== null ? summary.configured : prev.configured,
        warning: summary.warning,
      }));
    },
    [],
  );

  // Fetch active reading book + next coding milestone from existing read-only APIs
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    async function loadReadingAndCoding() {
      const [booksRes, roadmapRes] = await Promise.all([
        fetch('/api/reading/books', { cache: 'no-store' }).catch(() => null),
        fetch('/api/coding/roadmap', { cache: 'no-store' }).catch(() => null),
      ]);

      if (cancelled) return;

      if (booksRes?.status === 401 || roadmapRes?.status === 401) {
        onUnauthorized?.();
        setReadingLoading(false);
        setCodingLoading(false);
        return;
      }

      if (booksRes && booksRes.ok) {
        const booksData = (await booksRes.json().catch(() => null)) as
          | GetBooksResponse
          | ApiErrorResponse
          | null;
        if (!cancelled && booksData && booksData.ok && Array.isArray(booksData.books)) {
          const topReading =
            booksData.books.find((b) => b.status === 'reading') ?? null;
          setActiveBook(topReading);
        }
      }
      if (!cancelled) {
        setReadingLoading(false);
      }

      if (roadmapRes && roadmapRes.ok) {
        const roadmapData = (await roadmapRes.json().catch(() => null)) as
          | GetCodingRoadmapResponse
          | ApiErrorResponse
          | null;
        if (!cancelled && roadmapData && roadmapData.ok) {
          const milestones = Array.isArray(roadmapData.milestones)
            ? roadmapData.milestones
            : [];
          const inProgress =
            milestones.find((m) => m.status === 'in_progress') ?? null;
          const firstTodo =
            milestones.find((m) => m.status === 'todo') ?? null;
          const picked = inProgress ?? firstTodo;
          setNextMilestone(picked);
          setAllMilestonesDone(milestones.length > 0 && picked === null);

          if (Array.isArray(roadmapData.knowledge_cards)) {
            if (roadmapData.knowledge_cards.some((c) => Boolean(c.doc_ref))) {
              setHasVerifiedDocRef(true);
            }
            if (roadmapData.knowledge_cards.some((c) => Boolean(c.notion_url))) {
              setHasVerifiedNotionUrl(true);
            }
          }
        }
      }
      if (!cancelled) {
        setCodingLoading(false);
      }
    }

    void loadReadingAndCoding();

    return () => {
      cancelled = true;
    };
  }, [enabled, refreshSignal, onUnauthorized]);

  // Fetch /api/reviews directly when ReviewBlindBox is not mounted on Today tab
  useEffect(() => {
    if (!enabled || deferReviewsFetch) return;
    let cancelled = false;

    async function loadReviews() {
      try {
        const res = await fetch('/api/reviews', { cache: 'no-store' });
        if (cancelled) return;
        if (res.status === 401) {
          onUnauthorized?.();
          setReviews((prev) => ({ ...prev, loading: false }));
          return;
        }
        const data = (await res.json().catch(() => null)) as
          | ExtendedReviewsResponse
          | ApiErrorResponse
          | null;
        if (cancelled) return;
        if (res.ok && data && data.ok) {
          setReviews({
            loading: false,
            dueCount:
              typeof data.due_count === 'number'
                ? data.due_count
                : Array.isArray(data.cards)
                  ? data.cards.length
                  : 0,
            configured: data.configured !== false,
            warning: data.warning ?? null,
          });
        } else {
          setReviews((prev) => ({
            ...prev,
            loading: false,
            warning:
              data && !data.ok && data.error ? data.error : prev.warning,
          }));
        }
      } catch {
        if (!cancelled) {
          setReviews((prev) => ({ ...prev, loading: false }));
        }
      }
    }

    void loadReviews();

    return () => {
      cancelled = true;
    };
  }, [enabled, deferReviewsFetch, refreshSignal, onUnauthorized]);

  return {
    reviews,
    readingLoading,
    activeBook,
    codingLoading,
    nextMilestone,
    allMilestonesDone,
    hasVerifiedDocRef,
    hasVerifiedNotionUrl,
    applyLiveReviewSummary,
  };
}
