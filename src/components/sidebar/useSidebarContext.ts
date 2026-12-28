'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  API_CACHE_KEYS,
  fetchCachedJson,
} from '@/lib/client-cache';
import type {
  ApiErrorResponse,
  BookItem,
  CodingMilestone,
  FitnessDefaultScheme,
  GetReviewsResponse,
  SyncChannelResult,
  SyncStatus,
  WorkoutSplitType,
} from '@/types/compound';
import type { GetCodingRoadmapResponse } from '@/lib/coding-utils';
import {
  SPLIT_SCHEME_GROUPS,
  isWorkoutSplitType,
} from '@/lib/fitness-split-meta';
import type {
  FitnessOverviewData,
  RecentSplitDay,
} from '@/lib/fitness-meta';
import {
  loadLocalBookChapters,
  mergeBookChapterMaps,
  resolveBookChapterSnapshot,
  type ReadingOverviewResponse,
} from '@/lib/reading-domain';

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

  return useMemo(
    () => ({ collapsed, toggleCollapsed, setCollapsed }),
    [collapsed, toggleCollapsed, setCollapsed],
  );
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
    const rawParsed = JSON.parse(raw) as unknown;
    if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
      cachedSyncValue = null;
      return null;
    }
    const parsed = rawParsed as Partial<SyncStatus>;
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
// Smart Rotation Split Recommender
// ============================================================================

export function computeRecommendedSplit(
  scheme: FitnessDefaultScheme,
  recentDays: readonly RecentSplitDay[],
  todayDate?: string,
): WorkoutSplitType {
  const candidates = SPLIT_SCHEME_GROUPS[scheme];
  const fallback = candidates[0] ?? 'chest';
  if (recentDays.length === 0) return fallback;

  // Map each candidate split to the most recent date it was actually trained
  const lastTrainedDate = new Map<WorkoutSplitType, string>();
  for (const day of recentDays) {
    const hasSets = (day.sets_count ?? day.logs_count ?? 0) > 0;
    if (!day.split_type || !hasSets) continue;
    if (todayDate && day.date === todayDate) continue;
    const prev = lastTrainedDate.get(day.split_type);
    if (!prev || day.date > prev) {
      lastTrainedDate.set(day.split_type, day.date);
    }
  }

  // Pick the first candidate never trained in last 7 days, otherwise the oldest trained
  let oldestSplit: WorkoutSplitType = fallback;
  let oldestDate = '9999-99-99';
  for (const split of candidates) {
    const trainedAt = lastTrainedDate.get(split);
    if (!trainedAt) {
      return split;
    }
    if (trainedAt < oldestDate) {
      oldestDate = trainedAt;
      oldestSplit = split;
    }
  }
  return oldestSplit;
}

// ============================================================================
// Cross-Pillar Read-Only Context (Sidebar + TodayActionDock)
// ============================================================================

export interface SidebarReviewSummary {
  loading: boolean;
  dueCount: number;
  configured: boolean | null;
  /** Independently tracks whether Notion env vars are set (never faked green by Local SRS) */
  notionConfigured: boolean | null;
  notionWarning: string | null;
  warning: string | null;
}

export interface SidebarContextData {
  reviews: SidebarReviewSummary;
  readingLoading: boolean;
  activeBook: BookItem | null;
  activeBookChapter: string | null;
  pendingInboxCount: number;
  codingLoading: boolean;
  nextMilestone: CodingMilestone | null;
  codingDoneCount: number;
  codingTotalCount: number;
  allMilestonesDone: boolean;
  fitnessLoading: boolean;
  todaySplit: WorkoutSplitType | null;
  recommendedSplit: WorkoutSplitType;
  todayFitnessSets: number;
  supplementsCompletedCount: number;
  hasVerifiedDocRef: boolean;
  hasVerifiedNotionUrl: boolean;
  applyLiveReviewSummary: (summary: {
    dueCount: number;
    configured: boolean | null;
    notionConfigured?: boolean | null;
    notionWarning?: string | null;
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
  preferredSplitScheme?: FitnessDefaultScheme;
  onUnauthorized?: () => void;
}

export function useSidebarContext({
  enabled,
  refreshSignal,
  deferReviewsFetch,
  preferredSplitScheme = 'bro4',
  onUnauthorized,
}: UseSidebarContextOptions): SidebarContextData {
  const [reviews, setReviews] = useState<SidebarReviewSummary>({
    loading: true,
    dueCount: 0,
    configured: null,
    notionConfigured: null,
    notionWarning: null,
    warning: null,
  });
  const [readingLoading, setReadingLoading] = useState(true);
  const [activeBook, setActiveBook] = useState<BookItem | null>(null);
  const [activeBookChapter, setActiveBookChapter] = useState<string | null>(null);
  const [pendingInboxCount, setPendingInboxCount] = useState(0);

  const [codingLoading, setCodingLoading] = useState(true);
  const [nextMilestone, setNextMilestone] = useState<CodingMilestone | null>(null);
  const [codingDoneCount, setCodingDoneCount] = useState(0);
  const [codingTotalCount, setCodingTotalCount] = useState(0);
  const [allMilestonesDone, setAllMilestonesDone] = useState(false);

  const [fitnessLoading, setFitnessLoading] = useState(true);
  const [todaySplit, setTodaySplit] = useState<WorkoutSplitType | null>(null);
  const [recentSplits7d, setRecentSplits7d] = useState<RecentSplitDay[]>([]);
  const [fitnessDate, setFitnessDate] = useState<string | undefined>(undefined);
  const [todayFitnessSets, setTodayFitnessSets] = useState(0);
  const [supplementsCompletedCount, setSupplementsCompletedCount] = useState(0);

  const [hasVerifiedDocRef, setHasVerifiedDocRef] = useState(false);
  const [hasVerifiedNotionUrl, setHasVerifiedNotionUrl] = useState(false);
  const lastPillarSignalRef = useRef(0);
  const lastReviewSignalRef = useRef(0);

  const applyLiveReviewSummary = useCallback(
    (summary: {
      dueCount: number;
      configured: boolean | null;
      notionConfigured?: boolean | null;
      notionWarning?: string | null;
      warning: string | null;
    }) => {
      setReviews((prev) => ({
        loading: false,
        dueCount: Math.max(0, summary.dueCount),
        configured:
          summary.configured !== null ? summary.configured : prev.configured,
        notionConfigured:
          summary.notionConfigured !== undefined &&
          summary.notionConfigured !== null
            ? summary.notionConfigured
            : prev.notionConfigured,
        notionWarning:
          summary.notionWarning !== undefined
            ? summary.notionWarning
            : prev.notionWarning,
        warning: summary.warning,
      }));
    },
    [],
  );

  // Fetch cross-pillar snapshots in parallel via shared SWR cache (shared with Reading/Coding/Fitness tabs!)
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const forceRefresh = refreshSignal !== lastPillarSignalRef.current;
    lastPillarSignalRef.current = refreshSignal;

    async function loadPillarSnapshots() {
      const [readingRes, roadmapRes, fitnessRes] = await Promise.all([
        fetchCachedJson<ReadingOverviewResponse | ApiErrorResponse>(
          API_CACHE_KEYS.readingOverview,
          { staleMs: 45_000, force: forceRefresh },
        ),
        fetchCachedJson<GetCodingRoadmapResponse | ApiErrorResponse>(
          API_CACHE_KEYS.codingRoadmap,
          { staleMs: 45_000, force: forceRefresh },
        ),
        fetchCachedJson<FitnessOverviewData | ApiErrorResponse>(
          API_CACHE_KEYS.fitnessOverview,
          { staleMs: 45_000, force: forceRefresh },
        ),
      ]);

      if (cancelled) return;

      if (
        readingRes.status === 401 ||
        roadmapRes.status === 401 ||
        fitnessRes.status === 401
      ) {
        onUnauthorized?.();
        setReadingLoading(false);
        setCodingLoading(false);
        setFitnessLoading(false);
        return;
      }

      if (readingRes.ok && readingRes.data && readingRes.data.ok) {
        const readingData = readingRes.data;
        const books = Array.isArray(readingData.books) ? readingData.books : [];
        const topReading = books.find((b) => b.status === 'reading') ?? null;
        setActiveBook(topReading);
        if (topReading) {
          const mergedChapters = mergeBookChapterMaps(
            readingData.book_chapters,
            loadLocalBookChapters(),
          );
          const snap = resolveBookChapterSnapshot(mergedChapters, topReading);
          setActiveBookChapter(snap?.chapter ?? null);
        } else {
          setActiveBookChapter(null);
        }
        setPendingInboxCount(
          Array.isArray(readingData.inbox) ? readingData.inbox.length : 0,
        );
      }
      if (!cancelled) {
        setReadingLoading(false);
      }

      if (roadmapRes.ok && roadmapRes.data && roadmapRes.data.ok) {
        const roadmapData = roadmapRes.data;
        const milestones = Array.isArray(roadmapData.milestones)
          ? roadmapData.milestones
          : [];
        const inProgress =
          milestones.find((m) => m.status === 'in_progress') ?? null;
        const firstTodo =
          milestones.find((m) => m.status === 'todo') ?? null;
        const picked = inProgress ?? firstTodo;
        setNextMilestone(picked);
        setCodingTotalCount(milestones.length);
        setCodingDoneCount(milestones.filter((m) => m.status === 'done').length);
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
      if (!cancelled) {
        setCodingLoading(false);
      }

      if (fitnessRes.ok && fitnessRes.data && fitnessRes.data.ok) {
        const fitnessData = fitnessRes.data;
        setFitnessDate(fitnessData.date);
        setRecentSplits7d(
          Array.isArray(fitnessData.recent_splits_7d)
            ? fitnessData.recent_splits_7d
            : [],
        );
        const todayLogs = Array.isArray(fitnessData.today_logs)
          ? fitnessData.today_logs
          : [];
        const totalSets = todayLogs.reduce(
          (sum, log) => sum + (log.sets || 1),
          0,
        );
        setTodayFitnessSets(totalSets);

        const dailySplit = fitnessData.daily?.split_type;
        if (isWorkoutSplitType(dailySplit)) {
          setTodaySplit(dailySplit);
        } else if (todayLogs.length > 0) {
          setTodaySplit(todayLogs[0].split_type);
        } else {
          setTodaySplit(null);
        }

        const supps =
          (fitnessData.daily?.protein_taken ? 1 : 0) +
          (fitnessData.daily?.creatine_taken ? 1 : 0);
        setSupplementsCompletedCount(supps);
      }
      if (!cancelled) {
        setFitnessLoading(false);
      }
    }

    void loadPillarSnapshots();

    return () => {
      cancelled = true;
    };
  }, [enabled, refreshSignal, onUnauthorized]);

  // Fetch /api/reviews via shared 2-min cache when ReviewBlindBox is not mounted on Today tab
  useEffect(() => {
    if (!enabled || deferReviewsFetch) return;
    let cancelled = false;
    const forceRefresh = refreshSignal !== lastReviewSignalRef.current;
    lastReviewSignalRef.current = refreshSignal;

    async function loadReviews() {
      const res = await fetchCachedJson<ExtendedReviewsResponse | ApiErrorResponse>(
        API_CACHE_KEYS.reviews,
        { staleMs: 120_000, force: forceRefresh },
      );
      if (cancelled) return;
      if (res.status === 401) {
        onUnauthorized?.();
        setReviews((prev) => ({ ...prev, loading: false }));
        return;
      }
      const data = res.data;
      if (res.ok && data && data.ok) {
        setReviews({
          loading: false,
          dueCount:
            typeof data.total_due_count === 'number'
              ? data.total_due_count
              : typeof data.due_count === 'number'
                ? data.due_count
                : Array.isArray(data.cards)
                  ? data.cards.length
                  : 0,
          configured: data.configured !== false,
          notionConfigured:
            typeof data.notion_configured === 'boolean'
              ? data.notion_configured
              : data.configured !== false,
          notionWarning: data.notion_warning ?? null,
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
    }

    void loadReviews();

    return () => {
      cancelled = true;
    };
  }, [enabled, deferReviewsFetch, refreshSignal, onUnauthorized]);

  const recommendedSplit = useMemo(
    () =>
      computeRecommendedSplit(
        preferredSplitScheme,
        recentSplits7d,
        fitnessDate,
      ),
    [preferredSplitScheme, recentSplits7d, fitnessDate],
  );

  return useMemo<SidebarContextData>(
    () => ({
      reviews,
      readingLoading,
      activeBook,
      activeBookChapter,
      pendingInboxCount,
      codingLoading,
      nextMilestone,
      codingDoneCount,
      codingTotalCount,
      allMilestonesDone,
      fitnessLoading,
      todaySplit,
      recommendedSplit,
      todayFitnessSets,
      supplementsCompletedCount,
      hasVerifiedDocRef,
      hasVerifiedNotionUrl,
      applyLiveReviewSummary,
    }),
    [
      reviews,
      readingLoading,
      activeBook,
      activeBookChapter,
      pendingInboxCount,
      codingLoading,
      nextMilestone,
      codingDoneCount,
      codingTotalCount,
      allMilestonesDone,
      fitnessLoading,
      todaySplit,
      recommendedSplit,
      todayFitnessSets,
      supplementsCompletedCount,
      hasVerifiedDocRef,
      hasVerifiedNotionUrl,
      applyLiveReviewSummary,
    ],
  );
}
