'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  BookA,
  BookOpen,
  Check,
  Code2,
  Dumbbell,
  LayoutDashboard,
  Library,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  WifiOff,
  Zap,
} from 'lucide-react';
import {
  DEFAULT_DAILY_TARGETS,
  type ApiErrorResponse,
  type CheckoutRequest,
  type CheckoutResponse,
  type DailyTargets,
  type DashboardData,
  type GetVocabResponse,
  type NavTab,
  type Pillar,
  type ReviewAction,
  type SettingsSectionTab,
  type StartFocusOptions,
  type SyncStatus,
  type TabCommonProps,
  type VocabQueueRecord,
} from '@/types/compound';
import {
  API_CACHE_KEYS,
  clearApiCache,
  fetchCachedJson,
  invalidateApiCache,
  subscribeUnauthorized,
} from '@/lib/client-cache';
import {
  usePomodoroTimer,
  type LastSettledSession,
} from '@/lib/pomodoro-store';
import {
  getClientWorkbenchPreferences,
  saveLocalWorkbenchPreferences,
  useLocalCoreSettingsOverride,
  useWorkbenchPreferences,
} from '@/lib/preferences';
import {
  clearEnglishLabLocalAuth,
  useCodingCompanionStore,
} from '@/lib/v8-storage';
import {
  computeIdentityVotes,
  computeWeeklyLogsCountFromHeatmap,
} from '@/lib/atomic-habits';
import {
  isValidSubTab,
  readSavedSubTabs,
  saveSubTabPreference,
  syncSubTabToUrl,
  type TodaySubTab,
  type VaultSubTab,
} from '@/lib/subtab-memory';
import {
  computeTodayPillarPreviews,
  computeTodayStatsBadge,
} from '@/lib/v10-discoverability';
import { AtomicHabitsCockpit } from './AtomicHabitsCockpit';
import { initPushOnLoad } from '@/lib/push-client';
import {
  enqueueOfflineWrite,
  flushOfflineOutbox,
  listOfflineOutbox,
  subscribeOutboxCount,
} from '@/lib/offline-outbox';
import type { CheckoutTab } from './CheckoutModal';
import { MotivationPanel } from './MotivationPanel';
import { ReviewBlindBox } from './ReviewBlindBox';
import {
  CompoundBrandGlyph,
  FlameStreakSvg,
  PillarEmblemSvg,
} from './TactileIcons';
import { ToastStack, type ToastItem } from './ToastStack';
import { TabErrorBoundary } from './TabErrorBoundary';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { SubViewQuickDock } from './ui/SubViewQuickDock';
import { WeeklyCommitmentsBar } from './WeeklyCommitmentsBar';
import {
  TodayActionDock,
  type QuickCheckinInput,
  type QuickCheckinResult,
} from './TodayActionDock';
import {
  CORE_PILLAR_ORDER,
  PILLAR_META,
  formatDateHeader,
  getPillarMetricDisplay,
  getTodaySGT,
  getTodayXpSummary,
  primeAudioContext,
} from './ui-meta';
import { DesktopSidebar, type SidebarNavItem } from './sidebar/DesktopSidebar';
import {
  savePersistedSyncStatus,
  usePersistedSyncStatus,
  useSidebarCollapsed,
  useSidebarContext,
} from './sidebar/useSidebarContext';

function TabChunkSkeleton() {
  return (
    <div className="space-y-5">
      <div className="tactile-card h-20 animate-pulse rounded-2xl" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="tactile-card h-56 animate-pulse rounded-2xl" />
        <div className="tactile-card h-56 animate-pulse rounded-2xl" />
      </div>
    </div>
  );
}

const loadEnglishTab = () =>
  import('./tabs/EnglishTab').then((m) => m.EnglishTab);
const loadCodingTab = () =>
  import('./tabs/CodingTab').then((m) => m.CodingTab);
const loadReadingTab = () =>
  import('./tabs/ReadingTab').then((m) => m.ReadingTab);
const loadFitnessTab = () =>
  import('./tabs/FitnessTab').then((m) => m.FitnessTab);
const loadVaultTab = () =>
  import('./tabs/VaultTab').then((m) => m.VaultTab);

const EnglishTab = dynamic(loadEnglishTab, {
  ssr: false,
  loading: () => <TabChunkSkeleton />,
});
const CodingTab = dynamic(loadCodingTab, {
  ssr: false,
  loading: () => <TabChunkSkeleton />,
});
const ReadingTab = dynamic(loadReadingTab, {
  ssr: false,
  loading: () => <TabChunkSkeleton />,
});
const FitnessTab = dynamic(loadFitnessTab, {
  ssr: false,
  loading: () => <TabChunkSkeleton />,
});
const VaultTab = dynamic(loadVaultTab, {
  ssr: false,
  loading: () => <TabChunkSkeleton />,
});

const CheckoutModal = dynamic(
  () => import('./CheckoutModal').then((m) => m.CheckoutModal),
  { ssr: false },
);
const SettingsModal = dynamic(
  () => import('./SettingsModal').then((m) => m.SettingsModal),
  { ssr: false },
);
const PomodoroTimer = dynamic(
  () => import('./PomodoroTimer').then((m) => m.PomodoroTimer),
  { ssr: false },
);
const PomodoroFloatingCapsule = dynamic(
  () => import('./PomodoroTimer').then((m) => m.PomodoroFloatingCapsule),
  { ssr: false },
);
const PinGate = dynamic(() => import('./PinGate').then((m) => m.PinGate), {
  ssr: false,
});

function prefetchTabChunk(tab: NavTab) {
  switch (tab) {
    case 'english':
      void loadEnglishTab();
      break;
    case 'coding':
      void loadCodingTab();
      break;
    case 'reading':
      void loadReadingTab();
      break;
    case 'fitness':
      void loadFitnessTab();
      break;
    case 'vault':
      void loadVaultTab();
      break;
    default:
      break;
  }
}

// ============================================================================
// Navigation Registry (Desktop Sidebar + Mobile 5-Slot Native Tab Bar)
// ============================================================================

const MOBILE_NAV_ITEMS: readonly SidebarNavItem[] = [
  {
    id: 'today',
    label: '今日',
    title: '今日工作台',
    icon: LayoutDashboard,
  },
  {
    id: 'english',
    label: '英语',
    title: '英语实战',
    pillar: 'english',
    icon: BookA,
  },
  {
    id: 'coding',
    label: '编程',
    title: '硬核编程',
    pillar: 'coding',
    icon: Code2,
  },
  {
    id: 'reading',
    label: '阅读',
    title: '深度阅读',
    pillar: 'reading',
    icon: BookOpen,
  },
  {
    id: 'fitness',
    label: '健身',
    title: '体能健身',
    pillar: 'fitness',
    icon: Dumbbell,
  },
] as const;

const DESKTOP_NAV_ITEMS: readonly SidebarNavItem[] = [
  ...MOBILE_NAV_ITEMS,
  {
    id: 'vault',
    label: '复利库',
    title: '复利资产库',
    icon: Library,
  },
] as const;

const MOBILE_TAB_ACTIVE_PILL: Record<NavTab, string> = {
  today: 'border-[#ffb627]/35 bg-[#ffb627]/16 text-[#ffc44d]',
  english: 'border-[#4da6ff]/35 bg-[#4da6ff]/16 text-[#62b3ff]',
  coding: 'border-[#a78bfa]/35 bg-[#a78bfa]/16 text-[#b79dff]',
  reading: 'border-[#ffb627]/35 bg-[#ffb627]/16 text-[#ffc44d]',
  fitness: 'border-[#2dd4a8]/35 bg-[#2dd4a8]/16 text-[#3de0b6]',
  vault: 'border-[#ffb627]/35 bg-[#ffb627]/16 text-[#ffc44d]',
};

interface CheckoutModalState {
  open: boolean;
  initialTab: CheckoutTab;
  initialPillar: Pillar;
  initialPresetText?: string;
  fromPomodoro: boolean;
}

let toastSeq = 0;

const VALID_NAV_TABS = new Set<NavTab>([
  'today',
  'english',
  'coding',
  'reading',
  'fitness',
  'vault',
]);

function readRouteFromUrl(): {
  tab: NavTab;
  view: string | null;
  vaultView: VaultSubTab | null;
  date: string | null;
  focusReviews: boolean;
  sharePreset: string | null;
} {
  if (typeof window === 'undefined') {
    return {
      tab: 'today',
      view: null,
      vaultView: null,
      date: null,
      focusReviews: false,
      sharePreset: null,
    };
  }
  const params = new URLSearchParams(window.location.search);
  const rawTab = (params.get('tab') ?? '').trim().toLowerCase() as NavTab;
  const rawDate = (params.get('date') ?? '').trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
  const tab: NavTab = VALID_NAV_TABS.has(rawTab)
    ? rawTab
    : date
      ? 'vault'
      : 'today';
  const rawView = (params.get('view') ?? '').trim().toLowerCase() || null;
  const vaultView: VaultSubTab | null = isValidSubTab('vault', rawView)
    ? rawView
    : null;
  const focusReviews =
    params.get('focus') === 'reviews' ||
    window.location.hash === '#review-blind-box';
  const shareTitle = params.get('share_title')?.trim() ?? '';
  const shareText = params.get('share_text')?.trim() ?? '';
  const shareUrl = params.get('share_url')?.trim() ?? '';
  const shareParts = [shareTitle, shareText, shareUrl].filter(Boolean);
  const sharePreset = shareParts.length > 0 ? shareParts.join('\n') : null;
  return { tab, view: rawView, vaultView, date, focusReviews, sharePreset };
}

function pushRouteToUrl(
  tab: NavTab,
  options?: { view?: string | null; date?: string | null },
  replace = false,
): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams();
  if (tab !== 'today') {
    params.set('tab', tab);
  }
  if (options?.view && isValidSubTab(tab, options.view)) {
    if (
      !(tab === 'today' && options.view === 'action') &&
      !(tab === 'vault' && options.view === 'due')
    ) {
      params.set('view', options.view);
    }
  }
  if (tab === 'vault' && options?.date) {
    params.set('date', options.date);
  }
  const qs = params.toString();
  const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (nextUrl === currentUrl) return;
  try {
    if (replace) {
      window.history.replaceState({ tab, options }, '', nextUrl);
    } else {
      window.history.pushState({ tab, options }, '', nextUrl);
    }
  } catch {
    // ignore history errors in sandboxed iframes
  }
}

export function AppShell() {
  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [todaySubTab, setTodaySubTabState] = useState<TodaySubTab>('action');
  const handleChangeTodaySubTab = useCallback((next: TodaySubTab) => {
    setTodaySubTabState(next);
    saveSubTabPreference('today', next);
    syncSubTabToUrl('today', next);
  }, []);
  const [isOffline, setIsOffline] = useState(false);
  const [outboxCount, setOutboxCount] = useState(0);
  const [flushingOutbox, setFlushingOutbox] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [pendingVocab, setPendingVocab] = useState<VocabQueueRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [requiresPin, setRequiresPin] = useState(false);

  const [lastSyncStatus, setLastSyncStatus] = useState<SyncStatus | null>(null);
  const [reviewsRefreshSignal, setReviewsRefreshSignal] = useState(0);
  const [sidebarRefreshSignal, setSidebarRefreshSignal] = useState(0);
  const [focusBlindBoxSeq, setFocusBlindBoxSeq] = useState(0);
  const [blindBoxHighlighted, setBlindBoxHighlighted] = useState(false);
  const [vaultNavState, setVaultNavState] = useState<{
    view: VaultSubTab | null;
    date: string | null;
    searchFocusSeq: number;
    navSeq: number;
  }>({ view: null, date: null, searchFocusSeq: 0, navSeq: 0 });

  const { collapsed: sidebarCollapsed, toggleCollapsed: toggleSidebarCollapsed } =
    useSidebarCollapsed();
  const persistedSyncStatus = usePersistedSyncStatus();
  const workbenchPrefs = useWorkbenchPreferences();
  const localCoreOverride = useLocalCoreSettingsOverride();
  const { companion: codingCompanion } = useCodingCompanionStore();

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [pomodoroOpen, setPomodoroOpen] = useState(false);
  const [settingsState, setSettingsState] = useState<{
    open: boolean;
    section: SettingsSectionTab;
    focusEnglishUrl: boolean;
  }>({ open: false, section: 'targets', focusEnglishUrl: false });

  const [checkoutSyncing, setCheckoutSyncing] = useState(false);

  const [checkoutState, setCheckoutState] = useState<CheckoutModalState>({
    open: false,
    initialTab: 'quick_loot',
    initialPillar: 'english',
    initialPresetText: undefined,
    fromPomodoro: false,
  });

  // ==========================================================================
  // Toasts & Auth
  // ==========================================================================

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (payload: {
      message: string;
      xp?: number;
      tone?: 'success' | 'info' | 'error';
    }) => {
      toastSeq += 1;
      const id = `toast-${Date.now()}-${toastSeq}`;
      const durationMs =
        typeof payload.xp === 'number' && payload.xp > 0 ? 4200 : 3800;
      setToasts((prev) => [...prev.slice(-3), { id, durationMs, ...payload }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
    },
    [],
  );

  const handleTabToast = useCallback(
    (msg: string, xp?: number) => {
      pushToast({ message: msg, xp, tone: 'success' });
    },
    [pushToast],
  );

  const handleUnauthorized = useCallback(() => {
    clearApiCache();
    clearEnglishLabLocalAuth();
    setRequiresPin(true);
  }, []);

  // ==========================================================================
  // Data Fetching (Unified SWR Cache — Zero Waterfall, Lazy Pending Vocab)
  // ==========================================================================

  const fetchDashboard = useCallback(async (force = true) => {
    const res = await fetchCachedJson<
      (DashboardData & { configured?: boolean }) | ApiErrorResponse
    >(API_CACHE_KEYS.dashboard, { staleMs: 30_000, force });

    if (res.status === 401) {
      clearApiCache();
      setRequiresPin(true);
      setLoading(false);
      return;
    }

    const data = res.data;
    if (!res.ok || !data || !data.ok) {
      setFetchError(
        data && !data.ok && data.error
          ? data.error
          : res.status === 0
            ? '无法连接到 CompoundOS 服务，请检查网络或后端状态'
            : `仪表盘加载失败（HTTP ${res.status}）`,
      );
      setLoading(false);
      return;
    }

    if (data.configured !== false && data.preferences) {
      const localCues = getClientWorkbenchPreferences().atomic_cues;
      const remoteCues = data.preferences.atomic_cues;
      saveLocalWorkbenchPreferences({
        ...data.preferences,
        atomic_cues: {
          english: remoteCues?.english || localCues.english,
          coding: remoteCues?.coding || localCues.coding,
          reading: remoteCues?.reading || localCues.reading,
          fitness: remoteCues?.fitness || localCues.fitness,
        },
      });
    }

    setDashboard(data);
    setFetchError(null);
    setRequiresPin(false);
    setLoading(false);
  }, []);

  const fetchPendingVocab = useCallback(async (force = false) => {
    const res = await fetchCachedJson<GetVocabResponse | ApiErrorResponse>(
      API_CACHE_KEYS.pendingVocab,
      { staleMs: 30_000, force },
    );
    if (res.status === 401) {
      clearApiCache();
      setRequiresPin(true);
      return;
    }
    if (res.ok && res.data && res.data.ok && Array.isArray(res.data.items)) {
      setPendingVocab(res.data.items);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    invalidateApiCache([
      API_CACHE_KEYS.dashboard,
      API_CACHE_KEYS.readingOverview,
      API_CACHE_KEYS.codingRoadmap,
      API_CACHE_KEYS.fitnessOverview,
      API_CACHE_KEYS.pendingVocab,
      API_CACHE_KEYS.weeklyInsights,
      '/api/vault',
    ]);
    setSidebarRefreshSignal((n) => n + 1);
    await fetchDashboard(true);
  }, [fetchDashboard]);

  // Start cross-pillar snapshot fetch in parallel immediately (eliminating 2-stage waterfall)
  const sidebarContext = useSidebarContext({
    enabled: !requiresPin && (!loading || dashboard !== null),
    refreshSignal: sidebarRefreshSignal,
    deferReviewsFetch: activeTab === 'today',
    preferredSplitScheme: workbenchPrefs.fitness_default_scheme,
    onUnauthorized: handleUnauthorized,
  });

  useEffect(() => {
    return subscribeUnauthorized(handleUnauthorized);
  }, [handleUnauthorized]);

  useEffect(() => {
    // If background push was enabled on this device, make sure /sw.js stays registered.
    initPushOnLoad();
  }, []);

  // Hydrate initial route from URL query params + saved sub-tab preference + popstate
  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      const initial = readRouteFromUrl();
      const savedSubTabs = readSavedSubTabs();
      if (initial.tab !== 'today') {
        setActiveTab(initial.tab);
      } else if (initial.focusReviews) {
        setTodaySubTabState('action');
      } else if (initial.view && isValidSubTab('today', initial.view)) {
        setTodaySubTabState(initial.view);
      } else if (savedSubTabs.today) {
        setTodaySubTabState(savedSubTabs.today);
      }

      if (initial.tab === 'vault') {
        setVaultNavState((prev) => ({
          ...prev,
          view: initial.vaultView,
          date: initial.date,
          navSeq: prev.navSeq + 1,
        }));
      }
      if (initial.focusReviews) {
        setActiveTab('today');
        setTodaySubTabState('action');
        setFocusBlindBoxSeq((n) => n + 1);
      }
      if (initial.sharePreset) {
        setCheckoutState({
          open: true,
          initialTab: 'quick_loot',
          initialPillar: 'reading',
          initialPresetText: initial.sharePreset,
          fromPomodoro: false,
        });
        pushRouteToUrl(
          initial.tab,
          { view: initial.view, date: initial.date },
          true,
        );
      }
    });

    const onPopState = () => {
      const route = readRouteFromUrl();
      setActiveTab(route.tab);
      if (route.tab === 'today') {
        if (route.focusReviews) {
          setTodaySubTabState('action');
        } else if (route.view && isValidSubTab('today', route.view)) {
          setTodaySubTabState(route.view);
        } else {
          setTodaySubTabState(readSavedSubTabs().today ?? 'action');
        }
      }
      if (route.tab === 'vault') {
        setVaultNavState((prev) => ({
          ...prev,
          view: route.vaultView,
          date: route.date,
          navSeq: prev.navSeq + 1,
        }));
      }
      if (route.focusReviews) {
        setTodaySubTabState('action');
        setFocusBlindBoxSeq((n) => n + 1);
      }
    };
    const onHashChange = () => {
      if (window.location.hash === '#review-blind-box') {
        setActiveTab('today');
        setTodaySubTabState('action');
        setFocusBlindBoxSeq((n) => n + 1);
      }
    };
    window.addEventListener('popstate', onPopState);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  const handleFlushOutbox = useCallback(
    async (silentIfEmpty = true) => {
      setFlushingOutbox(true);
      try {
        const res = await flushOfflineOutbox();
        setOutboxCount(res.remaining);
        if (res.unauthorized) {
          handleUnauthorized();
          return;
        }
        if (res.replayed > 0) {
          invalidateApiCache([
            API_CACHE_KEYS.dashboard,
            API_CACHE_KEYS.reviews,
            API_CACHE_KEYS.weeklyInsights,
            '/api/vault',
          ]);
          await refreshAll();
          setReviewsRefreshSignal((n) => n + 1);
          pushToast({
            message: `已自动同步 ${res.replayed} 条离线暂存记录！`,
            tone: 'success',
          });
        } else if (!silentIfEmpty && res.remaining === 0) {
          pushToast({ message: '离线队列已全部清空', tone: 'info' });
        }
      } finally {
        setFlushingOutbox(false);
      }
    },
    [handleUnauthorized, pushToast, refreshAll],
  );

  // Track online/offline network status + auto-flush offline write outbox on reconnect
  useEffect(() => {
    const updateOnline = () => {
      const offlineNow =
        typeof navigator !== 'undefined' && navigator.onLine === false;
      setIsOffline(offlineNow);
      if (!offlineNow) {
        void handleFlushOutbox(true);
      }
    };
    const rafId = window.requestAnimationFrame(() => {
      void listOfflineOutbox().then((items) => setOutboxCount(items.length));
      updateOnline();
    });
    const unsubscribeOutbox = subscribeOutboxCount((count) => {
      setOutboxCount(count);
    });
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    return () => {
      window.cancelAnimationFrame(rafId);
      unsubscribeOutbox();
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, [handleFlushOutbox]);

  useEffect(() => {
    let cancelled = false;

    async function initLoad() {
      const res = await fetchCachedJson<
        (DashboardData & { configured?: boolean }) | ApiErrorResponse
      >(API_CACHE_KEYS.dashboard, { staleMs: 30_000, force: false });

      if (cancelled) return;

      if (res.status === 401) {
        clearApiCache();
        setRequiresPin(true);
        setLoading(false);
        return;
      }

      const dashData = res.data;
      if (!res.ok || !dashData || !dashData.ok) {
        setFetchError(
          dashData && !dashData.ok && dashData.error
            ? dashData.error
            : res.status === 0
              ? '无法连接到 CompoundOS 服务，请检查网络或后端状态'
              : `仪表盘加载失败（HTTP ${res.status}）`,
        );
        setLoading(false);
        return;
      }

      if (dashData.configured !== false && dashData.preferences) {
        saveLocalWorkbenchPreferences(dashData.preferences);
      }

      setDashboard(dashData);
      setFetchError(null);
      setRequiresPin(false);
      setLoading(false);
    }

    void initLoad();
    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch pendingVocab lazily right when CheckoutModal opens (event handler, zero init cost)

  // ==========================================================================
  // Top-Level Persistent Pomodoro State (Never Interrupted Across Tabs)
  // ==========================================================================

  const handlePomodoroCompleted = useCallback(() => {
    setPomodoroOpen(true);
  }, []);

  const handlePomodoroSettled = useCallback(
    (result: LastSettledSession) => {
      invalidateApiCache([API_CACHE_KEYS.weeklyInsights, '/api/vault']);
      if (!result.localOnly) {
        void fetchDashboard();
      }
      setPomodoroOpen(true);
      pushToast({
        message: result.localOnly
          ? `本地演示模式：已完成 ${result.durationMinutes}m「${PILLAR_META[result.pillar].shortLabel}」专注`
          : `完成 ${result.durationMinutes}m「${PILLAR_META[result.pillar].shortLabel}」专注`,
        xp: result.localOnly ? undefined : result.xpEarned,
        tone: result.localOnly ? 'info' : 'success',
      });
    },
    [fetchDashboard, pushToast],
  );

  const pomodoro = usePomodoroTimer({
    onSettled: handlePomodoroSettled,
    onCompleted: handlePomodoroCompleted,
    onUnauthorized: handleUnauthorized,
    onNotify: pushToast,
  });

  const handleStartFocus = useCallback(
    (pillar: Pillar, minutes?: number, options?: StartFocusOptions) => {
      // Unlock AudioContext synchronously in the click gesture for iOS Safari
      primeAudioContext();
      const preferredDefault = workbenchPrefs.focus_defaults[pillar];
      const effectiveMinutes =
        typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0
          ? Math.min(240, Math.round(minutes))
          : preferredDefault;
      const isTwoMinIcebreaker = effectiveMinutes === 2;
      const shouldOpenModal = options?.openModal ?? isTwoMinIcebreaker;

      if (
        isTwoMinIcebreaker &&
        pillar !== 'thinking' &&
        (activeTab === 'today' || activeTab === 'vault')
      ) {
        setActiveTab(pillar);
        pushRouteToUrl(pillar);
      }

      if (
        pomodoro.state.status === 'idle' ||
        pomodoro.state.status === 'completed'
      ) {
        pomodoro.start(pillar, effectiveMinutes);
        if (shouldOpenModal) {
          setPomodoroOpen(true);
        }
        pushToast({
          message:
            options?.toastMessage ??
            (isTwoMinIcebreaker
              ? `已开启「${PILLAR_META[pillar].shortLabel}」2 分钟破冰倒计时，完成后可一键续接常规番茄钟`
              : `已开启「${PILLAR_META[pillar].shortLabel}」${
                  effectiveMinutes ?? pomodoro.state.durationMinutes
                }m 专注计时`),
          tone: 'info',
        });
      } else if (pomodoro.state.pillar !== pillar) {
        pushToast({
          message: `当前正在进行「${PILLAR_META[pomodoro.state.pillar].shortLabel}」计时，可在弹窗中切换`,
          tone: 'info',
        });
        if (options?.openModal !== false) {
          setPomodoroOpen(true);
        }
      } else if (options?.toastMessage) {
        pushToast({
          message: `${options.toastMessage}（当前「${PILLAR_META[pillar].shortLabel}」计时继续进行）`,
          tone: 'info',
        });
      } else {
        setPomodoroOpen(true);
      }
    },
    [activeTab, pomodoro, pushToast, workbenchPrefs.focus_defaults],
  );

  const handleOpenSettings = useCallback(
    (section: SettingsSectionTab = 'targets', focusEnglishUrl = false) => {
      setSettingsState({
        open: true,
        section: focusEnglishUrl ? 'focus' : section,
        focusEnglishUrl,
      });
    },
    [],
  );

  // ==========================================================================
  // Checkout & Review & Unlock Handlers
  // ==========================================================================

  const openCheckoutModal = useCallback(
    (
      pillar: Pillar = 'english',
      options?: {
        tab?: CheckoutTab;
        presetText?: string;
        fromPomodoro?: boolean;
      },
    ) => {
      const preset = options?.presetText?.trim();
      let resolvedTab: CheckoutTab;

      if (options?.tab) {
        resolvedTab = options.tab;
      } else if (preset) {
        const looksLikeJson =
          preset.startsWith('{') ||
          preset.includes('```json') ||
          (preset.includes('"title"') && preset.includes('"pillar"'));
        resolvedTab = looksLikeJson ? 'gemini_json' : 'quick_loot';
      } else {
        resolvedTab = 'quick_loot';
      }

      setCheckoutState({
        open: true,
        initialTab: resolvedTab,
        initialPillar: pillar,
        initialPresetText: preset,
        fromPomodoro: options?.fromPomodoro ?? false,
      });
      void fetchPendingVocab(false);
    },
    [fetchPendingVocab],
  );

  const handleOpenQuickCapture = useCallback(
    (pillar: Pillar) => {
      openCheckoutModal(pillar, { tab: 'quick_loot' });
    },
    [openCheckoutModal],
  );

  const handleQuickCheckin = useCallback(
    async (input: QuickCheckinInput): Promise<QuickCheckinResult> => {
      const summary = input.summary.trim();
      if (!summary) {
        return { ok: false, error: '请先输入一句简短收获再入账' };
      }

      const title = (input.title?.trim() || summary).slice(0, 40);
      const reqBody: CheckoutRequest = {
        mode: 'quick_loot',
        pillar: input.pillar,
        title,
        loot_summary: summary,
        duration_minutes: input.durationMinutes,
      };

      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `quick-${Date.now()}`;

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        await enqueueOfflineWrite({
          url: '/api/checkout',
          method: 'POST',
          body: reqBody as unknown as Record<string, unknown>,
          label: title,
          idempotencyKey,
        });
        pushToast({
          message: `已离线暂存「${title}」，联网后自动幂等入账`,
          tone: 'info',
        });
        return { ok: true, xpEarned: 0, title, queuedOffline: true };
      }

      setCheckoutSyncing(true);
      try {
        const res = await fetch('/api/checkout', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': idempotencyKey,
          },
          body: JSON.stringify(reqBody),
        });

        if (res.status === 401) {
          handleUnauthorized();
          return { ok: false, error: '请先解锁访问 PIN 后再提交' };
        }

        const data = (await res.json().catch(() => null)) as
          | CheckoutResponse
          | ApiErrorResponse
          | null;

        if (!res.ok || !data || !data.ok) {
          const errMsg =
            data && !data.ok && data.error
              ? data.error
              : '随手记入账失败，请稍后重试';
          pushToast({ message: errMsg, tone: 'error' });
          return { ok: false, error: errMsg };
        }

        setLastSyncStatus(data.sync_status);
        savePersistedSyncStatus(data.sync_status);
        invalidateApiCache([
          API_CACHE_KEYS.reviews,
          API_CACHE_KEYS.vocabDecksAll,
          API_CACHE_KEYS.weeklyInsights,
          '/api/vault',
        ]);
        await refreshAll();
        setReviewsRefreshSignal((n) => n + 1);
        pushToast({
          message: `随手记入账：「${data.payload.title}」`,
          xp: data.xp_earned,
          tone: 'success',
        });
        return {
          ok: true,
          xpEarned: data.xp_earned,
          title: data.payload.title,
        };
      } catch {
        await enqueueOfflineWrite({
          url: '/api/checkout',
          method: 'POST',
          body: reqBody as unknown as Record<string, unknown>,
          label: title,
          idempotencyKey,
        });
        pushToast({
          message: `弱网已自动暂存「${title}」到离线队列，联网即刻同步`,
          tone: 'info',
        });
        return { ok: true, xpEarned: 0, title, queuedOffline: true };
      } finally {
        setCheckoutSyncing(false);
      }
    },
    [handleUnauthorized, pushToast, refreshAll],
  );

  const handleTabOpenCheckout = useCallback(
    (pillar: Pillar, presetText?: string, preferredTab?: CheckoutTab) => {
      openCheckoutModal(pillar, { presetText, tab: preferredTab });
    },
    [openCheckoutModal],
  );

  const handleOpenIntegrationsSettings = useCallback(() => {
    handleOpenSettings('integrations');
  }, [handleOpenSettings]);

  const handleOpenQuickFitnessLoot = useCallback(() => {
    openCheckoutModal('fitness', { tab: 'quick_loot' });
  }, [openCheckoutModal]);

  const handleCheckoutSuccess = useCallback(
    async (res: CheckoutResponse) => {
      setLastSyncStatus(res.sync_status);
      savePersistedSyncStatus(res.sync_status);
      invalidateApiCache([
        API_CACHE_KEYS.reviews,
        API_CACHE_KEYS.vocabDecksAll,
        API_CACHE_KEYS.weeklyInsights,
        '/api/vault',
      ]);
      await refreshAll();
      setReviewsRefreshSignal((n) => n + 1);
      pushToast({
        message: `结账入库：「${res.payload.title}」`,
        xp: res.xp_earned,
        tone: 'success',
      });
    },
    [pushToast, refreshAll],
  );

  const handleReviewDone = useCallback(
    async (xpEarned: number, action: ReviewAction) => {
      invalidateApiCache([API_CACHE_KEYS.weeklyInsights, '/api/vault']);
      await fetchDashboard(true);
      pushToast({
        message:
          action === 'remembered'
            ? '旧知巩固完成，复习间隔已推进'
            : '已标记为模糊，明天再次抽检',
        xp: xpEarned,
        tone: 'success',
      });
    },
    [fetchDashboard, pushToast],
  );

  const handleUnlocked = useCallback(() => {
    setRequiresPin(false);
    setLoading(true);
    void refreshAll();
    void pomodoro.retrySettlement();
    setReviewsRefreshSignal((n) => n + 1);
    pushToast({ message: '工作台已解锁', tone: 'success' });
  }, [pomodoro, pushToast, refreshAll]);

  // ==========================================================================
  // Derived Telemetry
  // ==========================================================================

  // Merge local overrides smoothly when running in unconfigured/demo mode
  const effectiveDashboard: DashboardData | null = useMemo(() => {
    if (!dashboard) return null;
    const isUnconfigured =
      (dashboard as DashboardData & { configured?: boolean }).configured === false;
    if (!isUnconfigured || !localCoreOverride) return dashboard;

    const nextPillars = { ...dashboard.pillars };
    if (localCoreOverride.daily_targets) {
      for (const p of CORE_PILLAR_ORDER) {
        const cur = nextPillars[p];
        const nextTarget = localCoreOverride.daily_targets[p] ?? cur.target_minutes;
        const rawPct = Math.min(
          100,
          Math.round((cur.focused_minutes / Math.max(1, nextTarget)) * 100),
        );
        nextPillars[p] = {
          ...cur,
          target_minutes: nextTarget,
          completion_percent: cur.completed ? 100 : rawPct,
        };
      }
    }

    return {
      ...dashboard,
      english_site_url:
        localCoreOverride.english_site_url || dashboard.english_site_url,
      pillars: nextPillars,
    };
  }, [dashboard, localCoreOverride]);

  const currentTargets: DailyTargets = useMemo(() => {
    if (!effectiveDashboard) return DEFAULT_DAILY_TARGETS;
    return {
      english:
        effectiveDashboard.pillars.english?.target_minutes ??
        DEFAULT_DAILY_TARGETS.english,
      coding:
        effectiveDashboard.pillars.coding?.target_minutes ??
        DEFAULT_DAILY_TARGETS.coding,
      reading:
        effectiveDashboard.pillars.reading?.target_minutes ??
        DEFAULT_DAILY_TARGETS.reading,
      fitness:
        effectiveDashboard.pillars.fitness?.target_minutes ??
        DEFAULT_DAILY_TARGETS.fitness,
    };
  }, [effectiveDashboard]);

  const tabCommonProps: TabCommonProps = useMemo(
    () => ({
      dashboard: effectiveDashboard,
      onRefresh: refreshAll,
      onStartFocus: handleStartFocus,
      onOpenCheckout: handleTabOpenCheckout,
      onOpenSettings: handleOpenSettings,
      onToast: handleTabToast,
    }),
    [
      effectiveDashboard,
      refreshAll,
      handleStartFocus,
      handleTabOpenCheckout,
      handleOpenSettings,
      handleTabToast,
    ],
  );

  const clampedProgress = effectiveDashboard
    ? Math.max(
        0,
        Math.min(100, Math.round(effectiveDashboard.overall_progress_percent)),
      )
    : 0;
  const isPerfect = clampedProgress >= 100;

  const totalFocusedMinutes = effectiveDashboard
    ? CORE_PILLAR_ORDER.reduce(
        (acc, key) =>
          acc + (effectiveDashboard.pillars[key]?.focused_minutes ?? 0),
        0,
      )
    : 0;
  const totalTargetMinutes = effectiveDashboard
    ? CORE_PILLAR_ORDER.reduce(
        (acc, key) =>
          acc + (effectiveDashboard.pillars[key]?.target_minutes ?? 60),
        0,
      )
    : 240;
  const completedPillarsCount = effectiveDashboard
    ? CORE_PILLAR_ORDER.filter(
        (key) => effectiveDashboard.pillars[key]?.completed,
      ).length
    : 0;
  const todayXp = useMemo(
    () =>
      effectiveDashboard
        ? getTodayXpSummary(effectiveDashboard)
        : { lootXp: 0, focusXp: 0, totalTodayXp: 0 },
    [effectiveDashboard],
  );

  const xpPercent =
    effectiveDashboard && effectiveDashboard.stats.next_level_xp > 0
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round(
              (effectiveDashboard.stats.current_level_xp /
                effectiveDashboard.stats.next_level_xp) *
                100,
            ),
          ),
        )
      : 0;

  const effectiveSyncStatus = lastSyncStatus ?? persistedSyncStatus;
  const syncHasError = effectiveSyncStatus
    ? Object.values(effectiveSyncStatus).some((ch) => ch.status === 'error')
    : false;
  const syncHasOk = effectiveSyncStatus
    ? Object.values(effectiveSyncStatus).some((ch) => ch.status === 'ok')
    : false;

  const dateHeader = formatDateHeader(effectiveDashboard?.date ?? getTodaySGT());

  const isTimerActive =
    pomodoro.state.status === 'running' || pomodoro.state.status === 'paused';
  const showFloatingCapsule =
    isTimerActive || pomodoro.state.status === 'completed';

  const activeNavMeta =
    DESKTOP_NAV_ITEMS.find((item) => item.id === activeTab) ??
    DESKTOP_NAV_ITEMS[0];

  const defaultCheckoutPillar: Pillar =
    activeTab === 'today' || activeTab === 'vault' ? 'english' : activeTab;

  const handleOpenDefaultCheckout = useCallback(() => {
    openCheckoutModal(defaultCheckoutPillar);
  }, [defaultCheckoutPillar, openCheckoutModal]);

  const handleOpenSidebarSettings = useCallback(
    (sec?: SettingsSectionTab) => {
      handleOpenSettings(sec ?? 'targets');
    },
    [handleOpenSettings],
  );

  const handlePomodoroPlay = useCallback(() => {
    pomodoro.start();
  }, [pomodoro]);

  const handleOpenPomodoroModal = useCallback(() => {
    setPomodoroOpen(true);
  }, []);

  const handlePomodoroLootSaved = useCallback(() => {
    invalidateApiCache([
      API_CACHE_KEYS.reviews,
      API_CACHE_KEYS.vocabDecksAll,
      API_CACHE_KEYS.weeklyInsights,
      '/api/vault',
    ]);
    void refreshAll();
    setReviewsRefreshSignal((n) => n + 1);
  }, [refreshAll]);

  const handleSettingsSaved = useCallback(async () => {
    await fetchDashboard(true);
  }, [fetchDashboard]);

  const handleSelectTab = useCallback(
    (tab: NavTab) => {
      const savedSubTab = readSavedSubTabs()[tab] ?? null;
      setActiveTab(tab);
      if (tab === 'today') {
        if (savedSubTab && isValidSubTab('today', savedSubTab)) {
          setTodaySubTabState(savedSubTab);
        }
        void fetchDashboard(false);
      } else if (tab === 'vault') {
        setVaultNavState((prev) => ({
          ...prev,
          view: null,
          date: null,
          navSeq: prev.navSeq + 1,
        }));
      }
      pushRouteToUrl(tab, { view: savedSubTab });
      if (typeof window !== 'undefined' && window.scrollY > 0) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    },
    [fetchDashboard],
  );

  const handleOpenBlindBox = useCallback(() => {
    setActiveTab('today');
    setTodaySubTabState('action');
    pushRouteToUrl('today', { view: 'action' });
    void fetchDashboard(false);
    setFocusBlindBoxSeq((n) => n + 1);
  }, [fetchDashboard]);

  const handleOpenVault = useCallback(
    (options?: {
      view?: VaultSubTab | null;
      date?: string | null;
      focusSearch?: boolean;
    }) => {
      const keepMounted =
        activeTab === 'vault' &&
        options?.focusSearch &&
        options?.view === undefined &&
        options?.date === undefined;

      const resolvedView =
        options?.view !== undefined
          ? options.view
          : keepMounted
            ? vaultNavState.view
            : null;
      const resolvedDate =
        options?.date !== undefined
          ? options.date
          : keepMounted
            ? vaultNavState.date
            : null;

      setVaultNavState((prev) => ({
        view: resolvedView,
        date: resolvedDate,
        searchFocusSeq: options?.focusSearch
          ? prev.searchFocusSeq + 1
          : prev.searchFocusSeq,
        navSeq: keepMounted ? prev.navSeq : prev.navSeq + 1,
      }));
      setActiveTab('vault');
      pushRouteToUrl('vault', {
        view: resolvedView ?? (readSavedSubTabs().vault ?? null),
        date: resolvedDate,
      });
      if (typeof window !== 'undefined' && window.scrollY > 0 && !keepMounted) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    },
    [activeTab, vaultNavState.date, vaultNavState.view],
  );

  const handleInspectHeatmapDate = useCallback(
    (date: string) => {
      handleOpenVault({ view: 'archive', date });
    },
    [handleOpenVault],
  );

  const handleVaultClearDate = useCallback(() => {
    setVaultNavState((prev) => ({ ...prev, date: null }));
    pushRouteToUrl('vault', { view: vaultNavState.view, date: null }, true);
  }, [vaultNavState.view]);

  const handleVaultViewChange = useCallback(
    (view: VaultSubTab) => {
      setVaultNavState((prev) => ({ ...prev, view }));
      pushRouteToUrl(
        'vault',
        { view, date: view === 'weekly' ? null : vaultNavState.date },
        true,
      );
    },
    [vaultNavState.date],
  );

  const handleVaultReviewsMutated = useCallback(() => {
    setReviewsRefreshSignal((n) => n + 1);
  }, []);

  const handleOpenFitnessTab = useCallback(() => {
    handleSelectTab('fitness');
  }, [handleSelectTab]);

  const handleOpenVaultDefault = useCallback(() => {
    handleOpenVault({ view: null, date: null });
  }, [handleOpenVault]);

  useEffect(() => {
    if (focusBlindBoxSeq === 0 || activeTab !== 'today') return;
    let highlightTimer: number | undefined;
    const rafId = window.requestAnimationFrame(() => {
      const el = document.getElementById('review-blind-box');
      if (el) {
        const reduceMotion = window.matchMedia(
          '(prefers-reduced-motion: reduce)',
        ).matches;
        el.scrollIntoView({
          behavior: reduceMotion ? 'auto' : 'smooth',
          block: 'center',
        });
      }
      setBlindBoxHighlighted(true);
      highlightTimer = window.setTimeout(() => {
        setBlindBoxHighlighted(false);
      }, 1200);
    });
    return () => {
      window.cancelAnimationFrame(rafId);
      if (highlightTimer !== undefined) {
        window.clearTimeout(highlightTimer);
      }
    };
  }, [focusBlindBoxSeq, activeTab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (requiresPin || e.shiftKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]')) return;

      const target = e.target as HTMLElement | null;
      const isEditable = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable),
      );

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openCheckoutModal(
          activeTab === 'today' || activeTab === 'vault' ? 'english' : activeTab,
        );
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j' && !isEditable) {
        e.preventDefault();
        handleOpenVault({ focusSearch: true });
      } else if (!e.metaKey && !e.ctrlKey && e.key === '/' && !isEditable) {
        e.preventDefault();
        handleOpenVault({ focusSearch: true });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, handleOpenVault, openCheckoutModal, requiresPin]);

  const shellStyle = useMemo(
    () =>
      ({
        '--floating-capsule-offset': showFloatingCapsule ? '68px' : '0px',
        '--desktop-capsule-offset': showFloatingCapsule ? '80px' : '0px',
      }) as CSSProperties,
    [showFloatingCapsule],
  );

  // ==========================================================================
  // Render
  // ==========================================================================

  return (
    <div style={shellStyle} className="w-full overflow-x-clip">
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      {requiresPin && <PinGate onUnlocked={handleUnlocked} />}

      {/* Initial Loading Skeleton */}
      {loading && !dashboard && !requiresPin && (
        <div
          className={`mx-auto max-w-[1440px] space-y-6 px-4 py-8 sm:px-8 lg:pr-10 ${
            sidebarCollapsed ? 'lg:pl-[96px]' : 'lg:pl-[276px]'
          }`}
        >
          <div className="tactile-card h-24 animate-pulse rounded-2xl" />
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            <div className="tactile-card h-40 animate-pulse rounded-2xl" />
            <div className="tactile-card h-40 animate-pulse rounded-2xl" />
            <div className="tactile-card h-40 animate-pulse rounded-2xl" />
            <div className="tactile-card h-40 animate-pulse rounded-2xl" />
          </div>
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,58fr)_minmax(0,42fr)]">
            <div className="tactile-card h-64 animate-pulse rounded-2xl" />
            <div className="tactile-card h-64 animate-pulse rounded-2xl" />
          </div>
        </div>
      )}

      {/* Error Fallback */}
      {!loading && !dashboard && !requiresPin && fetchError && (
        <div className="flex min-h-screen items-center justify-center px-4">
          <div className="surface-elevated w-full max-w-sm rounded-2xl p-6 text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[#ff5c5c]/30 bg-[#ff5c5c]/14 text-[#ff8080]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h1 className="text-base font-bold text-[#f7f8fc]">
              工作台初始化受阻
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-[#c4cbe0]">
              {fetchError}
            </p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void refreshAll();
              }}
              className="btn-primary mt-5 inline-flex min-h-[40px] h-10 items-center justify-center gap-1.5 rounded-[11px] px-4 text-xs font-bold text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>重新加载</span>
            </button>
          </div>
        </div>
      )}

      {/* Main V5 Tactile Dopamine Studio Shell */}
      {effectiveDashboard && (
        <>
          {/* ============================================================== */}
          {/* DESKTOP TACTILE RAIL SIDEBAR (lg+)                             */}
          {/* ============================================================== */}
          <DesktopSidebar
            navItems={DESKTOP_NAV_ITEMS}
            activeTab={activeTab}
            dashboard={effectiveDashboard}
            clampedProgress={clampedProgress}
            isPerfect={isPerfect}
            xpPercent={xpPercent}
            todayXp={todayXp}
            collapsed={sidebarCollapsed}
            onToggleCollapsed={toggleSidebarCollapsed}
            onSelectTab={handleSelectTab}
            onPrefetchTab={prefetchTabChunk}
            onOpenCheckout={handleOpenDefaultCheckout}
            onOpenBlindBox={handleOpenBlindBox}
            onOpenVault={handleOpenVaultDefault}
            onOpenSettings={handleOpenSidebarSettings}
            codingMicroNotesCount={codingCompanion.notes.length}
            context={sidebarContext}
            sessionSyncStatus={lastSyncStatus}
            persistedSyncStatus={persistedSyncStatus}
            syncing={checkoutSyncing}
            pomodoroState={pomodoro.state}
            onPomodoroPlay={handlePomodoroPlay}
            onPomodoroPause={pomodoro.pause}
            onPomodoroFinishEarly={pomodoro.finishEarly}
            onPomodoroDismiss={pomodoro.dismissCompleted}
            onOpenPomodoroModal={handleOpenPomodoroModal}
          />

          {/* ============================================================== */}
          {/* MOBILE STICKY TOP BAR (< lg)                                   */}
          {/* ============================================================== */}
          <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#11131b]/[0.98] pt-safe lg:hidden">
            <div className="flex h-14 items-center justify-between gap-1.5 px-3">
              {/* Left: Brand / Pillar Emblem + Title + Progress Pill */}
              <div className="flex min-w-0 items-center gap-1.5">
                {activeTab === 'today' ? (
                  <CompoundBrandGlyph className="h-7 w-7 shrink-0" />
                ) : activeTab === 'vault' ? (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#ffb627]/35 bg-[#ffb627]/14 text-[#ffb627]">
                    <Library className="h-4 w-4" />
                  </span>
                ) : activeNavMeta.pillar ? (
                  <PillarEmblemSvg
                    pillar={activeNavMeta.pillar}
                    className="h-7 w-7 shrink-0"
                  />
                ) : null}
                <span className="truncate text-[14px] font-bold tracking-tight text-[#f7f8fc]">
                  {activeTab === 'today' ? 'CompoundOS' : activeNavMeta.title}
                </span>
                {activeTab !== 'today' && (
                  <span
                    title={`4 大支柱达成 ${clampedProgress}%`}
                    className={`shrink-0 rounded-lg border border-white/[0.09] bg-[#1d202e] px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                      isPerfect ? 'text-[#3de0b6]' : 'text-[#ffc44d]'
                    }`}
                  >
                    {clampedProgress}%
                  </span>
                )}
              </div>

              {/* Right: Juicy Coral + 结账 Keycap, >=40px Vault Icon & Settings Icon */}
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openCheckoutModal(defaultCheckoutPillar)}
                  title="打开结账与快记"
                  className="btn-primary inline-flex min-h-[40px] h-10 items-center gap-1 rounded-[11px] px-3 text-xs font-bold text-white"
                >
                  <Plus className="h-3.5 w-3.5 stroke-[2.5] text-white" />
                  <span>结账</span>
                </button>

                <button
                  type="button"
                  onMouseEnter={() => prefetchTabChunk('vault')}
                  onTouchStart={() => prefetchTabChunk('vault')}
                  onClick={handleOpenVaultDefault}
                  aria-label="打开复利资产库与周复盘"
                  aria-current={activeTab === 'vault' ? 'page' : undefined}
                  title="复利资产库与周复盘"
                  className={`flex h-10 w-10 min-h-[40px] items-center justify-center rounded-[11px] border transition ${
                    activeTab === 'vault'
                      ? 'border-[#ffb627]/45 bg-[#ffb627]/18 text-[#ffc44d]'
                      : 'btn-secondary text-[#c4cbe0] hover:text-[#f7f8fc]'
                  }`}
                >
                  <Library className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenSettings('targets')}
                  aria-label="打开设置与同步状态"
                  title="系统设置与同步状态"
                  className="btn-secondary relative flex h-10 w-10 min-h-[40px] items-center justify-center rounded-[11px] text-[#c4cbe0] hover:text-[#f7f8fc]"
                >
                  <Settings className="h-4 w-4" />
                  {(syncHasError || syncHasOk) && (
                    <span
                      className={`absolute right-2 top-2 h-1.5 w-1.5 rounded-full ${
                        syncHasError ? 'bg-[#ff5c5c]' : 'bg-[#2dd4a8]'
                      }`}
                    />
                  )}
                </button>
              </div>
            </div>
          </header>

          {/* ============================================================== */}
          {/* MAIN CONTENT AREA                                              */}
          {/* ============================================================== */}
          <main
            className={`pb-20 pb-mobile-shell w-full transition-[padding-left] duration-200 ease-out motion-reduce:transition-none lg:pb-5 ${
              sidebarCollapsed ? 'lg:pl-16' : 'lg:pl-[244px]'
            }`}
          >
            <div className="mx-auto max-w-[1440px] px-3.5 py-3 sm:px-6 lg:px-8 lg:py-3.5 xl:px-10">
              {(isOffline || outboxCount > 0) && (
                <div
                  role="status"
                  className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ffb627]/35 bg-[#ffb627]/12 px-3.5 py-2.5 text-xs font-medium text-[#ffd275]"
                >
                  <span className="inline-flex items-center gap-2">
                    <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
                    <span>
                      {isOffline
                        ? `当前处于离线/弱网模式${outboxCount > 0 ? ` · ${outboxCount} 条待同步` : ' · 已启用本地快照与离线写队列'}`
                        : `离线队列中有 ${outboxCount} 条暂存记录待同步到云端`}
                    </span>
                  </span>
                  {!isOffline && outboxCount > 0 && (
                    <button
                      type="button"
                      disabled={flushingOutbox}
                      onClick={() => void handleFlushOutbox(false)}
                      className="btn-mango inline-flex min-h-[34px] items-center gap-1 rounded-lg px-3 text-[11px] font-bold"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${flushingOutbox ? 'animate-spin' : ''}`}
                      />
                      <span>{flushingOutbox ? '同步中…' : '立即同步'}</span>
                    </button>
                  )}
                </div>
              )}
              {activeTab === 'today' && (() => {
                const pillarMetrics = CORE_PILLAR_ORDER.map((pillarKey) => {
                  const prog = effectiveDashboard.pillars[pillarKey];
                  return {
                    pillarKey,
                    meta: PILLAR_META[pillarKey],
                    prog,
                    metric: getPillarMetricDisplay(
                      pillarKey,
                      prog,
                      effectiveDashboard.today_loot,
                    ),
                  };
                });

                const level = effectiveDashboard.stats.level;
                const shieldRemaining =
                  effectiveDashboard.stats.shield_remaining ?? 0;
                const shieldActive = Boolean(
                  effectiveDashboard.stats.shield_active || shieldRemaining > 0,
                );
                const levelBarWidth =
                  xpPercent > 0
                    ? xpPercent
                    : effectiveDashboard.stats.current_level_xp > 0
                      ? 3
                      : 0;

                const todayIdentityVotesCount = computeIdentityVotes(
                  effectiveDashboard,
                ).reduce((sum, item) => sum + item.todayVotes, 0);
                const weeklyLogsTotal = computeWeeklyLogsCountFromHeatmap(
                  effectiveDashboard.heatmap_90d,
                );
                const todayStatsBadge = computeTodayStatsBadge({
                  dueReviewsCount: sidebarContext.reviews.dueCount,
                  todayLootCount: effectiveDashboard.today_loot.length,
                  todayVotesCount: todayIdentityVotesCount,
                });
                const pillarPreviews = computeTodayPillarPreviews(
                  effectiveDashboard,
                  {
                    pendingVocabCount: effectiveDashboard.pending_vocab_count ?? 0,
                    codingDoneCount: sidebarContext.codingDoneCount,
                    codingTotalCount: sidebarContext.codingTotalCount,
                    codingMicroNotesCount: codingCompanion.notes.length,
                    nextMilestoneTitle: sidebarContext.nextMilestone?.title ?? null,
                    activeBookTitle: sidebarContext.activeBook?.title ?? null,
                    activeBookChapter: sidebarContext.activeBookChapter,
                    pendingInboxCount: sidebarContext.pendingInboxCount,
                    todaySplit: sidebarContext.todaySplit,
                    recommendedSplit: sidebarContext.recommendedSplit,
                    todayFitnessSets: sidebarContext.todayFitnessSets,
                    supplementsCompletedCount:
                      sidebarContext.supplementsCompletedCount,
                  },
                );

                return (
                  <div className="space-y-2.5 lg:space-y-3">
                    {/* ====================================================== */}
                    {/* 1. V9 COMPACT 1-LINE STATUS BAR + SEGMENTED TABS       */}
                    {/* ====================================================== */}
                    <section
                      aria-label="今日状态概览"
                      className="tactile-card rounded-2xl border-[#ffb627]/18 px-3.5 py-2 sm:px-4"
                    >
                      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                        {/* Left: Date · Lv · XP Progress Bar · Pillar % · Shield · Weekly Review */}
                        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-xs min-[1420px]:gap-x-2">
                          <h1 className="sr-only">今日复利工作台</h1>
                          <span className="font-mono text-xs font-bold tabular-nums text-[#f7f8fc]">
                            {dateHeader.monthDay} {dateHeader.weekday}
                          </span>

                          <span
                            title={`当前等级进度 ${xpPercent}% · 累计 ${effectiveDashboard.stats.total_xp.toLocaleString()} XP`}
                            className="inline-flex items-center rounded-md border border-[#ffb627]/42 bg-[#ffb627]/16 px-1.5 py-0.5 font-mono text-[11px] font-extrabold tabular-nums text-[#ffd275]"
                          >
                            Lv.{level}
                          </span>

                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[11px] font-semibold tabular-nums text-[#c4cbe0]">
                              {effectiveDashboard.stats.current_level_xp}/
                              {effectiveDashboard.stats.next_level_xp} XP
                            </span>
                            <div
                              role="progressbar"
                              aria-label={`Lv.${level} 升级进度`}
                              aria-valuenow={xpPercent}
                              aria-valuemin={0}
                              aria-valuemax={100}
                              className="h-2 w-14 overflow-hidden rounded-full border border-white/[0.08] bg-[#131621] sm:w-16 min-[1420px]:w-24"
                            >
                              <div
                                className="level-progress-fill h-full rounded-full transition-[width] duration-500 ease-out"
                                style={{ width: `${levelBarWidth}%` }}
                              />
                            </div>
                          </div>

                          <span
                            title={`四支柱参考总目标 ${totalTargetMinutes} 分钟 · 今日总 XP +${todayXp.totalTodayXp}`}
                            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                              isPerfect
                                ? 'border-[#2dd4a8]/35 bg-[#2dd4a8]/14 text-[#3de0b6]'
                                : 'border-white/[0.08] bg-[#131621] text-[#c4cbe0]'
                            }`}
                          >
                            <span>{completedPillarsCount}/4</span>
                            <span className="text-white/25">·</span>
                            <span>{totalFocusedMinutes}m</span>
                            {todayXp.totalTodayXp > 0 && (
                              <>
                                <span className="text-white/25">·</span>
                                <span className="text-[#ffc44d]">
                                  +{todayXp.totalTodayXp}
                                </span>
                              </>
                            )}
                          </span>

                          <span
                            title={`连胜 ${effectiveDashboard.stats.current_streak} 天 · 最佳 ${effectiveDashboard.stats.best_streak} 天`}
                            className="hidden items-center gap-1 rounded-md border border-[#ffb627]/28 bg-[#ffb627]/10 px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#ffb627] sm:inline-flex"
                          >
                            <FlameStreakSvg className="h-3 w-3 shrink-0" />
                            <span>{effectiveDashboard.stats.current_streak}天</span>
                          </span>

                          <span
                            title={
                              shieldActive
                                ? `持有 ${shieldRemaining} 枚连胜护盾`
                                : '当前暂无可用护盾'
                            }
                            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                              shieldActive
                                ? 'border-[#2dd4a8]/32 bg-[#2dd4a8]/12 text-[#3de0b6]'
                                : 'border-white/[0.08] bg-[#131621] text-[#98a2be]'
                            }`}
                          >
                            <Shield className="h-3 w-3 shrink-0" />
                            <span>护盾 {shieldRemaining}</span>
                          </span>

                          <button
                            type="button"
                            onClick={() =>
                              handleOpenVault({ view: 'weekly', date: null })
                            }
                            title="打开 14 天环比周复盘透视"
                            className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border border-[#4da6ff]/30 bg-[#4da6ff]/12 px-2 py-0.5 text-[11px] font-bold text-[#8ac6ff] transition hover:border-[#4da6ff]/55 hover:bg-[#4da6ff]/20 hover:text-white sm:min-h-[26px]"
                          >
                            <BarChart3 className="h-3 w-3 shrink-0" />
                            <span>周复盘</span>
                          </button>
                        </div>

                        {/* Right: SegmentedTabs (今日行动 | 统计与回顾) */}
                        <SegmentedTabs
                          idPrefix="today-view"
                          ariaLabel="今日工作台视图切换"
                          value={todaySubTab}
                          onChange={handleChangeTodaySubTab}
                          fullWidthOnMobile
                          items={[
                            {
                              id: 'action',
                              label: '今日行动',
                              icon: <Zap className="h-3.5 w-3.5" />,
                              badge:
                                completedPillarsCount < 4
                                  ? `${completedPillarsCount}/4`
                                  : '满贯',
                              badgeTone:
                                completedPillarsCount >= 4 ? 'mint' : 'amber',
                            },
                            {
                              id: 'stats',
                              label: '统计与回顾',
                              icon: <BarChart3 className="h-3.5 w-3.5" />,
                              badge: todayStatsBadge.text,
                              badgeTone: todayStatsBadge.tone,
                            },
                          ]}
                        />
                      </div>
                    </section>

                    {/* ====================================================== */}
                    {/* TAB 1: 今日行动 (Default 1-Screen Main Focus)          */}
                    {/* ====================================================== */}
                    {todaySubTab === 'action' ? (
                      <>
                      <div
                        role="tabpanel"
                        id="today-view-panel-action"
                        aria-labelledby="today-view-tab-action"
                        className="space-y-2.5"
                      >
                        {/* 1 & 2. Never Miss Twice (1-line) + 继续上次 · 2 分钟启动 */}
                        <AtomicHabitsCockpit
                          mode="action"
                          dashboard={effectiveDashboard}
                          context={sidebarContext}
                          codingMicroNotesCount={codingCompanion.notes.length}
                          onSelectTab={handleSelectTab}
                          onStartFocus={handleStartFocus}
                          onOpenVault={handleOpenVaultDefault}
                          onOpenBlindBox={handleOpenBlindBox}
                          onToast={handleTabToast}
                        />

                        {/* 3. 4-Pillar Compact Matrix (Desktop 4-Col / Mobile 2x2) */}
                        <section
                          aria-label="四大支柱快切卡"
                          className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3"
                        >
                          {pillarMetrics.map(
                            ({ pillarKey, meta, prog, metric }) => {
                              const isThisTimerActive =
                                isTimerActive &&
                                pomodoro.state.pillar === pillarKey;
                              const focused = prog?.focused_minutes ?? 0;
                              const target = prog?.target_minutes ?? 60;
                              const remainingMins = Math.max(
                                0,
                                target - focused,
                              );

                              let statusBadge: {
                                label: string;
                                className: string;
                                kind: 'done' | 'live' | 'progress' | 'idle';
                              };

                              if (metric.completed) {
                                statusBadge = {
                                  label: '已完成',
                                  className:
                                    'border-[#2dd4a8]/35 bg-[#2dd4a8]/14 text-[#3de0b6]',
                                  kind: 'done',
                                };
                              } else if (isThisTimerActive) {
                                statusBadge = {
                                  label: '专注中',
                                  className:
                                    'border-[#ffb627]/35 bg-[#ffb627]/15 text-[#ffc44d]',
                                  kind: 'live',
                                };
                              } else if (focused > 0 && remainingMins > 0) {
                                statusBadge = {
                                  label: `差 ${remainingMins}m`,
                                  className: `${meta.accentBorder} ${meta.accentBgSoft} ${meta.accentText}`,
                                  kind: 'progress',
                                };
                              } else {
                                statusBadge = {
                                  label:
                                    pillarKey === 'fitness'
                                      ? '待开练'
                                      : '未开始',
                                  className:
                                    'border-white/[0.08] bg-[#131621] text-[#c4cbe0]',
                                  kind: 'idle',
                                };
                              }

                              return (
                                <article
                                  key={pillarKey}
                                  onMouseEnter={() =>
                                    prefetchTabChunk(pillarKey)
                                  }
                                  onTouchStart={() =>
                                    prefetchTabChunk(pillarKey)
                                  }
                                  className={`tactile-card group relative flex min-w-0 flex-col justify-between rounded-2xl p-2.5 transition hover:border-white/[0.15] sm:p-3 ${
                                    isThisTimerActive
                                      ? 'ring-1 ring-[#ffb627]/55'
                                      : ''
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleSelectTab(pillarKey)}
                                    aria-label={`进入${meta.label}专栏`}
                                    className="w-full text-left focus-visible:rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ffb627]/60"
                                  >
                                    <div className="flex items-center justify-between gap-1.5">
                                      <div className="flex min-w-0 items-center gap-2">
                                        <PillarEmblemSvg
                                          pillar={pillarKey}
                                          className="h-7 w-7 shrink-0"
                                        />
                                        <span className="truncate text-[13px] font-bold tracking-tight text-[#f7f8fc]">
                                          {meta.shortLabel}
                                        </span>
                                      </div>

                                      <span
                                        className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${statusBadge.className}`}
                                      >
                                        {statusBadge.kind === 'done' && (
                                          <Check className="h-2.5 w-2.5 stroke-[2.8]" />
                                        )}
                                        {statusBadge.kind === 'live' && (
                                          <span
                                            aria-hidden="true"
                                            className="live-pulse-dot h-1.5 w-1.5 rounded-full bg-[#ffb627] text-[#ffb627]"
                                          />
                                        )}
                                        <span>{statusBadge.label}</span>
                                      </span>
                                    </div>

                                    <div className="mt-2 flex items-baseline justify-between gap-1.5">
                                      <div className="min-w-0 truncate tabular-nums">
                                        <span className="font-mono text-[22px] font-bold leading-none tracking-[-0.03em] text-[#f7f8fc] sm:text-[23px]">
                                          {metric.primaryValue}
                                        </span>
                                        {metric.primaryUnit && (
                                          <span className="ml-0.5 font-mono text-[11px] font-medium text-[#98a2be]">
                                            {metric.primaryUnit}
                                          </span>
                                        )}
                                      </div>
                                      <span
                                        className={`truncate text-[10.5px] font-medium tabular-nums ${
                                          metric.completed
                                            ? 'text-[#3de0b6]'
                                            : 'text-[#98a2be]'
                                        }`}
                                      >
                                        {metric.secondaryText}
                                      </span>
                                    </div>

                                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full border border-white/[0.06] bg-[#131621]">
                                      <div
                                        className={`h-full rounded-full transition-[width] duration-500 ${meta.barColor}`}
                                        style={{
                                          width: `${metric.barPercent}%`,
                                        }}
                                      />
                                    </div>

                                    {/* V10 1-Glance Next Action + Hidden Items Telemetry */}
                                    <div className="mt-1.5 flex items-center justify-between gap-1.5">
                                      <p
                                        title={pillarPreviews[pillarKey].nextAction}
                                        className="min-w-0 flex-1 truncate text-[11px] font-medium text-[#b8c1da]"
                                      >
                                        {pillarPreviews[pillarKey].nextAction}
                                      </p>
                                      {pillarPreviews[pillarKey].hiddenCountText && (
                                        <span
                                          className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[9.5px] font-bold leading-none tabular-nums ${
                                            pillarPreviews[pillarKey].hiddenCountTone === 'alert'
                                              ? 'bg-[#ff5c5c]/18 text-[#ff9999]'
                                              : pillarPreviews[pillarKey].hiddenCountTone === 'amber'
                                                ? 'bg-[#ffb627]/16 text-[#ffd275]'
                                                : pillarPreviews[pillarKey].hiddenCountTone === 'mint'
                                                  ? 'bg-[#2dd4a8]/16 text-[#74edd0]'
                                                  : 'bg-white/[0.06] text-[#9fa9c6]'
                                          }`}
                                        >
                                          {pillarPreviews[pillarKey].hiddenCountText}
                                        </span>
                                      )}
                                    </div>
                                  </button>

                                  <div className="mt-2 flex items-center justify-between gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleSelectTab(pillarKey)}
                                      className="inline-flex min-h-[40px] items-center gap-0.5 text-[11px] font-medium text-[#98a2be] transition hover:text-[#f7f8fc] sm:min-h-[26px]"
                                    >
                                      <span>进入</span>
                                      <ArrowUpRight className="h-3 w-3 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleStartFocus(pillarKey)
                                      }
                                      title={`开始${meta.shortLabel}专注计时`}
                                      aria-label={`开始${meta.shortLabel}专注`}
                                      className={`inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1 rounded-[9px] px-2 text-[11px] font-bold sm:min-h-[26px] sm:px-2.5 ${
                                        isThisTimerActive
                                          ? 'btn-mint'
                                          : 'btn-secondary text-[#f7f8fc]'
                                      }`}
                                    >
                                      <Play className="h-2.5 w-2.5 shrink-0 fill-current" />
                                      <span>
                                        {isThisTimerActive
                                          ? '进行中'
                                          : `${workbenchPrefs.focus_defaults[pillarKey]}m`}
                                      </span>
                                    </button>
                                  </div>
                                </article>
                              );
                            },
                          )}
                        </section>

                        {/* 4. Compact 「3 秒起手」 Quick Checkin Bar (micro-actions collapsed) */}
                        <TodayActionDock
                          dashboard={effectiveDashboard}
                          context={sidebarContext}
                          onSelectTab={handleSelectTab}
                          onStartFocus={handleStartFocus}
                          onOpenQuickCapture={handleOpenQuickCapture}
                          onQuickCheckin={handleQuickCheckin}
                        />

                        {/* 5. Collapsible 1-Line Review Blind Box Strip */}
                        <ReviewBlindBox
                          sectionId="review-blind-box"
                          defaultCollapsed
                          forceExpandSignal={focusBlindBoxSeq}
                          highlighted={blindBoxHighlighted}
                          refreshSignal={reviewsRefreshSignal}
                          onReviewed={handleReviewDone}
                          onSummaryChange={sidebarContext.applyLiveReviewSummary}
                          onUnauthorized={handleUnauthorized}
                          onOpenSettings={handleOpenIntegrationsSettings}
                          onOpenVault={handleOpenVaultDefault}
                          onNotify={pushToast}
                        />

                        {/* 6. Compact 「本栏还有」 Quick-Jump Preview Dock */}
                        <SubViewQuickDock
                          ariaLabel="今日工作台更多功能直达"
                          items={[
                            {
                              id: 'today-stats-heatmap',
                              label: '90天热力图 & 7日趋势',
                              detail:
                                weeklyLogsTotal > 0
                                  ? `本周 ${weeklyLogsTotal} 条战果`
                                  : '查看复利轨迹',
                              badge:
                                effectiveDashboard.today_loot.length > 0
                                  ? `今日 ${effectiveDashboard.today_loot.length}条`
                                  : '图表',
                              badgeTone:
                                effectiveDashboard.today_loot.length > 0
                                  ? 'mint'
                                  : 'muted',
                              icon: (
                                <BarChart3 className="h-3.5 w-3.5 text-[#ffb627]" />
                              ),
                              onClick: () => handleChangeTodaySubTab('stats'),
                            },
                            {
                              id: 'today-identity-votes',
                              label: '身份投票 & 周承诺',
                              detail: '原子习惯闭环与 If-Then',
                              badge:
                                todayIdentityVotesCount > 0
                                  ? `+${todayIdentityVotesCount}票`
                                  : '闭环',
                              badgeTone:
                                todayIdentityVotesCount > 0 ? 'amber' : 'muted',
                              icon: <Zap className="h-3.5 w-3.5 text-[#4da6ff]" />,
                              onClick: () => handleChangeTodaySubTab('stats'),
                            },
                            {
                              id: 'today-vault-jump',
                              label: '复利资产库 & 周复盘',
                              detail: '档案检索与 14 日环比',
                              badge:
                                sidebarContext.reviews.dueCount > 0
                                  ? `${sidebarContext.reviews.dueCount}到期`
                                  : '档案',
                              badgeTone:
                                sidebarContext.reviews.dueCount > 0
                                  ? 'alert'
                                  : 'default',
                              icon: (
                                <Library className="h-3.5 w-3.5 text-[#2dd4a8]" />
                              ),
                              onClick: handleOpenVaultDefault,
                            },
                          ]}
                        />
                      </div>
                      <div
                        role="tabpanel"
                        id="today-view-panel-stats"
                        aria-labelledby="today-view-tab-stats"
                        hidden
                      />
                      </>
                    ) : (
                      /* ====================================================== */
                      /* TAB 2: 统计与回顾 (Full Analytics + Review + Habits)    */
                      /* ====================================================== */
                      <>
                      <div
                        role="tabpanel"
                        id="today-view-panel-action"
                        aria-labelledby="today-view-tab-action"
                        hidden
                      />
                      <div
                        role="tabpanel"
                        id="today-view-panel-stats"
                        aria-labelledby="today-view-tab-stats"
                        className="space-y-4"
                      >
                        <ReviewBlindBox
                          sectionId="review-blind-box"
                          highlighted={blindBoxHighlighted}
                          refreshSignal={reviewsRefreshSignal}
                          onReviewed={handleReviewDone}
                          onSummaryChange={sidebarContext.applyLiveReviewSummary}
                          onUnauthorized={handleUnauthorized}
                          onOpenSettings={handleOpenIntegrationsSettings}
                          onOpenVault={handleOpenVaultDefault}
                          onNotify={pushToast}
                        />

                        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
                          <div className="min-w-0 space-y-4">
                            <MotivationPanel
                              dashboard={effectiveDashboard}
                              sections="loot"
                              onOpenQuickLoot={handleOpenQuickFitnessLoot}
                              onOpenVault={handleOpenVaultDefault}
                            />

                            <MotivationPanel
                              dashboard={effectiveDashboard}
                              sections="weekly"
                              onOpenQuickLoot={handleOpenQuickFitnessLoot}
                            />

                            <WeeklyCommitmentsBar
                              mode="full"
                              onToast={handleTabToast}
                            />
                          </div>

                          <div className="min-w-0 space-y-4">
                            <MotivationPanel
                              dashboard={effectiveDashboard}
                              sections="heatmap_studio"
                              onOpenQuickLoot={handleOpenQuickFitnessLoot}
                              onInspectDate={handleInspectHeatmapDate}
                            />

                            <AtomicHabitsCockpit
                              mode="stats"
                              dashboard={effectiveDashboard}
                              context={sidebarContext}
                              codingMicroNotesCount={
                                codingCompanion.notes.length
                              }
                              onSelectTab={handleSelectTab}
                              onStartFocus={handleStartFocus}
                              onOpenVault={handleOpenVaultDefault}
                              onOpenBlindBox={handleOpenBlindBox}
                              onToast={handleTabToast}
                            />
                          </div>
                        </div>
                      </div>
                      </>
                    )}
                  </div>
                );
              })()}

              {activeTab === 'english' && (
                <TabErrorBoundary tabName="english" onResetToToday={() => handleSelectTab('today')}>
                  <EnglishTab {...tabCommonProps} />
                </TabErrorBoundary>
              )}
              {activeTab === 'coding' && (
                <TabErrorBoundary tabName="coding" onResetToToday={() => handleSelectTab('today')}>
                  <CodingTab {...tabCommonProps} />
                </TabErrorBoundary>
              )}
              {activeTab === 'reading' && (
                <TabErrorBoundary tabName="reading" onResetToToday={() => handleSelectTab('today')}>
                  <ReadingTab {...tabCommonProps} />
                </TabErrorBoundary>
              )}
              {activeTab === 'fitness' && (
                <TabErrorBoundary tabName="fitness" onResetToToday={() => handleSelectTab('today')}>
                  <FitnessTab {...tabCommonProps} />
                </TabErrorBoundary>
              )}
              {activeTab === 'vault' && (
                <TabErrorBoundary tabName="vault" onResetToToday={() => handleSelectTab('today')}>
                  <VaultTab
                    key={vaultNavState.navSeq}
                    {...tabCommonProps}
                    initialView={vaultNavState.view}
                    initialDate={vaultNavState.date}
                    searchFocusSeq={vaultNavState.searchFocusSeq}
                    onClearInitialDate={handleVaultClearDate}
                    onViewChange={handleVaultViewChange}
                    onReviewsMutated={handleVaultReviewsMutated}
                    onOpenFitnessTab={handleOpenFitnessTab}
                    onUnauthorized={handleUnauthorized}
                  />
                </TabErrorBoundary>
              )}
            </div>
          </main>

          {/* ============================================================== */}
          {/* MOBILE CROSS-TAB FLOATING POMODORO CAPSULE (< lg)              */}
          {/* (Desktop uses the docked mini focus player inside the sidebar) */}
          {/* ============================================================== */}
          {showFloatingCapsule && (
            <PomodoroFloatingCapsule
              state={pomodoro.state}
              settling={pomodoro.settling}
              syncError={pomodoro.syncError}
              onRetrySettlement={pomodoro.retrySettlement}
              onExpand={handleOpenPomodoroModal}
              onStart={handlePomodoroPlay}
              onPause={pomodoro.pause}
              onDismiss={pomodoro.dismissCompleted}
              onFinishEarly={pomodoro.finishEarly}
              modalOpen={pomodoroOpen}
            />
          )}

          {/* ============================================================== */}
          {/* MOBILE FIXED 5-SLOT TACTILE BOTTOM NAVIGATION BAR (< lg)       */}
          {/* ============================================================== */}
          <nav
            aria-label="底部栏目导航"
            className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-[#11131b]/[0.98] lg:hidden"
          >
            <div className="grid h-[var(--mobile-tabbar-height)] grid-cols-5 items-center px-1.5">
              {MOBILE_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const isDone = item.pillar
                  ? Boolean(effectiveDashboard.pillars[item.pillar]?.completed)
                  : isPerfect;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => prefetchTabChunk(item.id)}
                    onTouchStart={() => prefetchTabChunk(item.id)}
                    onClick={() => handleSelectTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`relative flex min-h-[44px] h-full touch-manipulation flex-col items-center justify-center gap-1 transition active:scale-95 ${
                      isActive
                        ? 'text-[#f7f8fc]'
                        : 'text-[#98a2be] hover:text-[#c4cbe0]'
                    }`}
                  >
                    <span
                      className={`relative flex h-7 w-12 items-center justify-center rounded-xl border transition-colors ${
                        isActive
                          ? `${MOBILE_TAB_ACTIVE_PILL[item.id]} shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`
                          : 'border-transparent bg-transparent'
                      }`}
                    >
                      <Icon
                        className="h-[18px] w-[18px]"
                        strokeWidth={isActive ? 2.2 : 1.8}
                      />
                      {isDone && (
                        <span className="absolute right-2 top-1 h-1.5 w-1.5 rounded-full bg-[#2dd4a8]" />
                      )}
                    </span>
                    <span
                      className={`text-[10.5px] leading-none ${
                        isActive ? 'font-bold text-[#f7f8fc]' : 'font-medium'
                      }`}
                    >
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* ============================================================== */}
          {/* MODALS                                                         */}
          {/* ============================================================== */}
          {pomodoroOpen && (
            <PomodoroTimer
              open={pomodoroOpen}
              state={pomodoro.state}
              settling={pomodoro.settling}
              lastSettled={pomodoro.lastSettled}
              syncError={pomodoro.syncError}
              onRetrySettlement={pomodoro.retrySettlement}
              onUnauthorized={handleUnauthorized}
              onClose={() => setPomodoroOpen(false)}
              onStart={pomodoro.start}
              onPause={pomodoro.pause}
              onReset={() => pomodoro.reset()}
              onChangePillar={pomodoro.setPillar}
              onChangeDuration={pomodoro.setDuration}
              onToggleMute={pomodoro.toggleMute}
              onGoToCheckout={(pillar) =>
                openCheckoutModal(pillar, {
                  tab: 'quick_loot',
                  fromPomodoro: true,
                })
              }
              onFinishEarly={pomodoro.finishEarly}
              onDismissCompleted={pomodoro.dismissCompleted}
              onChangeMode={pomodoro.setMode}
              onLootSaved={handlePomodoroLootSaved}
              onNotify={pushToast}
            />
          )}

          {checkoutState.open && (
            <CheckoutModal
              open={checkoutState.open}
              initialTab={checkoutState.initialTab}
              initialPillar={checkoutState.initialPillar}
              initialPresetText={checkoutState.initialPresetText}
              fromPomodoro={checkoutState.fromPomodoro}
              pendingVocab={pendingVocab}
              onClose={() =>
                setCheckoutState((prev) => ({
                  ...prev,
                  open: false,
                  initialPresetText: undefined,
                }))
              }
              onCheckoutSuccess={handleCheckoutSuccess}
              onSyncingChange={setCheckoutSyncing}
              onUnauthorized={handleUnauthorized}
              onNotify={pushToast}
            />
          )}

          {settingsState.open && (
            <SettingsModal
              open={settingsState.open}
              initialSection={settingsState.section}
              focusEnglishUrl={settingsState.focusEnglishUrl}
              initialEnglishUrl={effectiveDashboard.english_site_url}
              initialTargets={currentTargets}
              lastSyncStatus={effectiveSyncStatus}
              onClose={() =>
                setSettingsState((prev) => ({
                  ...prev,
                  open: false,
                  focusEnglishUrl: false,
                }))
              }
              onSettingsSaved={handleSettingsSaved}
              onUnauthorized={handleUnauthorized}
              onLocked={() => {
                clearEnglishLabLocalAuth();
                setRequiresPin(true);
              }}
              onResetPomodoro={() => pomodoro.reset()}
              onNotify={pushToast}
            />
          )}
        </>
      )}
    </div>
  );
}
