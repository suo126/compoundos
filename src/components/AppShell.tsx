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
  TWO_MINUTE_ICEBREAKERS,
  computeIdentityVotes,
  computeWeeklyLogsCountFromHeatmap,
} from '@/lib/atomic-habits';
import { applyThemeToDocument, readStoredTheme } from '@/lib/theme-core';
import { V11_PILLAR_ASSETS } from '@/lib/v11-today';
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
import { CompoundBrandGlyph } from './TactileIcons';
import { ThemeToggleButton } from './ThemeToggleButton';
import {
  PillarIllustrationBadge,
  TodayHeroCard,
  TodayRingsAndWeekStrip,
} from './V11Visuals';
import { ToastStack, type ToastItem } from './ToastStack';
import { TabErrorBoundary } from './TabErrorBoundary';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { SubViewQuickDock } from './ui/SubViewQuickDock';
import { WeeklyCommitmentsBar } from './WeeklyCommitmentsBar';
import {
  GooeyFilterDefs,
  ParticleBurstLayer,
  triggerParticleBurst,
} from './v13/MotionPrimitives';
import { DynamicIsland } from './v13/DynamicIsland';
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

const MOBILE_DOCK_LEFT_ITEMS: readonly SidebarNavItem[] =
  DESKTOP_NAV_ITEMS.slice(0, 3);
const MOBILE_DOCK_RIGHT_ITEMS: readonly SidebarNavItem[] =
  DESKTOP_NAV_ITEMS.slice(3, 6);

const MOBILE_DOCK_DOT_COLOR: Record<NavTab, string> = {
  today: 'bg-[#E6A94D]',
  english: 'bg-[#5E8BB5]',
  coding: 'bg-[#4B8B73]',
  reading: 'bg-[#E6A94D]',
  fitness: 'bg-[#E07A5F]',
  vault: 'bg-[#8DA6D6]',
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
    // Keep <meta name="theme-color"> & html attributes synchronized after Next.js head hydration.
    applyThemeToDocument(readStoredTheme(window.localStorage), document);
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
      triggerParticleBurst(null, { count: 16, tone: 'celebration' });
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
        triggerParticleBurst(null, { count: 14, tone: 'amber' });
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
      triggerParticleBurst(null, { count: 16, tone: 'celebration' });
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
      if (action === 'remembered') {
        triggerParticleBurst(null, { count: 12, tone: 'mint' });
      }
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
      <GooeyFilterDefs />
      <ParticleBurstLayer />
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
          <div className="surface-elevated w-full max-w-sm rounded-[22px] p-6 text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-coral-accent/30 bg-coral-accent/14 text-coral-ink">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h1 className="text-base font-bold text-ink">
              工作台初始化受阻
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-2">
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
          <header className="sticky top-0 z-30 border-b border-hairline bg-canvas/[0.92] backdrop-blur-md pt-safe dark:border-white/[0.08] dark:bg-[#11131b]/[0.96] lg:hidden">
            <div className="flex h-14 items-center justify-between gap-1.5 px-3">
              {/* Left: Brand / Pillar 3D Badge + Title + Progress Pill */}
              <div className="flex min-w-0 items-center gap-2">
                {activeTab === 'today' ? (
                  <CompoundBrandGlyph className="h-7 w-7 shrink-0" />
                ) : activeTab === 'vault' ? (
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-accent/35 bg-amber-accent/14 text-amber-ink">
                    <Library className="h-4 w-4" />
                  </span>
                ) : activeNavMeta.pillar ? (
                  <PillarIllustrationBadge
                    pillar={activeNavMeta.pillar}
                    size="sm"
                  />
                ) : null}
                <span className="truncate text-[14.5px] font-bold tracking-tight text-ink">
                  {activeTab === 'today' ? 'CompoundOS' : activeNavMeta.title}
                </span>
                {activeTab !== 'today' && (
                  <span
                    title={`4 大支柱达成 ${clampedProgress}%`}
                    className={`shrink-0 rounded-lg border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                      isPerfect ? 'text-mint-ink' : 'text-amber-ink'
                    }`}
                  >
                    {clampedProgress}%
                  </span>
                )}
              </div>

              {/* Right: >=40px Theme Toggle, Vault Icon & Settings Icon */}
              <div className="flex shrink-0 items-center gap-1.5">
                <ThemeToggleButton variant="compact" />

                <button
                  type="button"
                  onMouseEnter={() => prefetchTabChunk('vault')}
                  onTouchStart={() => prefetchTabChunk('vault')}
                  onClick={handleOpenVaultDefault}
                  aria-label="打开复利资产库与周复盘"
                  aria-current={activeTab === 'vault' ? 'page' : undefined}
                  title="复利资产库与周复盘"
                  className={`flex h-10 w-10 min-h-[40px] items-center justify-center rounded-xl border transition ${
                    activeTab === 'vault'
                      ? 'border-[#1D3E42] bg-[#1D3E42] text-white dark:border-[#ffb627]/45 dark:bg-[#ffb627]/18 dark:text-[#ffc44d]'
                      : 'btn-secondary text-ink-2 hover:text-ink'
                  }`}
                >
                  <Library className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenSettings('targets')}
                  aria-label="打开设置与同步状态"
                  title="系统设置与同步状态"
                  className="btn-secondary relative flex h-10 w-10 min-h-[40px] items-center justify-center rounded-xl text-ink-2 hover:text-ink"
                >
                  <Settings className="h-4 w-4" />
                  {(syncHasError || syncHasOk) && (
                    <span
                      className={`absolute right-2 top-2 h-1.5 w-1.5 rounded-full ${
                        syncHasError ? 'bg-coral-accent' : 'bg-mint-accent'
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
            className={`pb-20 pb-mobile-shell w-full transition-[padding-left] duration-200 ease-out motion-reduce:transition-none lg:pb-3 wide:pb-5 ${
              sidebarCollapsed ? 'lg:pl-16' : 'lg:pl-[244px]'
            }`}
          >
            <div className="mx-auto max-w-[1440px] px-3.5 py-2.5 sm:px-6 lg:px-8 lg:py-2 xl:px-10 wide:py-2.5">
              {(isOffline || outboxCount > 0) && (
                <div
                  role="status"
                  className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-accent/35 bg-amber-accent/12 px-3.5 py-2.5 text-xs font-medium text-amber-ink"
                >
                  <span className="inline-flex items-center gap-2">
                    <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-accent" />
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
                  <div className="space-y-2">
                    {/* ====================================================== */}
                    {/* 1. V11 CLEAN TOP ROW: DATE + THEME TOGGLE + TABS       */}
                    {/* ====================================================== */}
                    <header
                      aria-label="今日工作台顶栏"
                      className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-baseline gap-2.5">
                        <h1 className="text-[17px] font-extrabold tracking-[-0.02em] text-ink sm:text-[18px]">
                          {dateHeader.monthDay} {dateHeader.weekday}
                        </h1>
                        <span className="truncate text-xs font-medium text-ink-muted">
                          今日复利工作台
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="hidden lg:inline-flex">
                          <ThemeToggleButton variant="compact" />
                        </span>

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
                    </header>

                    {/* ====================================================== */}
                    {/* TAB 1: 今日行动 (V11 Sage Warm 1-Screen Cockpit)       */}
                    {/* ====================================================== */}
                    {todaySubTab === 'action' ? (
                      <>
                      <div
                        role="tabpanel"
                        id="today-view-panel-action"
                        aria-labelledby="today-view-tab-action"
                        className="space-y-2"
                      >
                        {/* 1. Signature Deep Pine Teal Hero Card (hero-study.webp) */}
                        <TodayHeroCard
                          dashboard={effectiveDashboard}
                          completedPillarsCount={completedPillarsCount}
                          totalFocusedMinutes={totalFocusedMinutes}
                          totalTargetMinutes={totalTargetMinutes}
                          xpPercent={xpPercent}
                          todayXp={todayXp}
                          isPerfect={isPerfect}
                          onOpenWeeklyReview={() =>
                            handleOpenVault({ view: 'weekly', date: null })
                          }
                        />

                        {/* 2. Four-Color SVG Rings + Compact 7-Day Check-In Dots */}
                        <TodayRingsAndWeekStrip
                          dashboard={effectiveDashboard}
                          pillarMetrics={pillarMetrics}
                          todayXpTotal={todayXp.totalTodayXp}
                          onSelectTab={handleSelectTab}
                          onPrefetchTab={prefetchTabChunk}
                        />

                        {/* 2.5 Optional Never Miss Twice + If-Then Cue 1-Line Strip */}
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

                        {/* 3. Four Pastel 3D Illustration Pillar Cards (V10 Next Action + Count + 2m + Enter) */}
                        <section
                          aria-label="四大支柱快切卡"
                          className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3"
                        >
                          {pillarMetrics.map(
                            ({ pillarKey, meta, prog, metric }) => {
                              const spec = V11_PILLAR_ASSETS[pillarKey];
                              const icebreaker = TWO_MINUTE_ICEBREAKERS[pillarKey];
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
                                    'border-[#4B8B73]/30 bg-white/85 text-[#235A45] dark:border-[#2dd4a8]/35 dark:bg-[#2dd4a8]/14 dark:text-[#3de0b6]',
                                  kind: 'done',
                                };
                              } else if (isThisTimerActive) {
                                statusBadge = {
                                  label: '专注中',
                                  className:
                                    'border-[#C98E2E]/40 bg-white/90 text-[#734B0B] dark:border-[#ffb627]/35 dark:bg-[#ffb627]/15 dark:text-[#ffc44d]',
                                  kind: 'live',
                                };
                              } else if (focused > 0 && remainingMins > 0) {
                                statusBadge = {
                                  label: `差 ${remainingMins}m`,
                                  className: `bg-white/80 dark:bg-[#131621] ${meta.accentBorder} ${meta.accentText}`,
                                  kind: 'progress',
                                };
                              } else {
                                statusBadge = {
                                  label:
                                    pillarKey === 'fitness'
                                      ? '待开练'
                                      : '未开始',
                                  className:
                                    'border-[#1D3E42]/12 bg-white/80 text-ink-muted dark:border-white/[0.08] dark:bg-[#131621] dark:text-[#c4cbe0]',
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
                                  className={`group relative flex min-w-0 flex-col justify-between rounded-[20px] border p-2.5 shadow-[0_4px_20px_rgba(29,62,66,0.05)] transition-[border-color,box-shadow] duration-150 sm:p-3 dark:border-b-[3px] dark:border-b-black/48 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.09),0_12px_28px_-14px_rgba(4,6,14,0.64)] ${spec.cardClass} ${
                                    isThisTimerActive
                                      ? 'ring-2 ring-[#E6A94D]/70 dark:ring-[#ffb627]/55'
                                      : ''
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleSelectTab(pillarKey)}
                                    aria-label={`进入${meta.label}专栏`}
                                    className="w-full text-left focus-visible:rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D3E42]/45 dark:focus-visible:ring-[#ffb627]/60"
                                  >
                                    {/* Header + Seamless 3D Clay Illustration */}
                                    <div className="flex items-start justify-between gap-2">
                                      <div className="min-w-0 flex-1 space-y-1">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span className="truncate text-[13.5px] font-extrabold tracking-tight text-ink">
                                            {meta.shortLabel}
                                          </span>
                                          <span
                                            className={`inline-flex shrink-0 items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[9.5px] font-bold leading-none tabular-nums ${statusBadge.className}`}
                                          >
                                            {statusBadge.kind === 'done' && (
                                              <Check className="h-2.5 w-2.5 stroke-[2.8]" />
                                            )}
                                            {statusBadge.kind === 'live' && (
                                              <span
                                                aria-hidden="true"
                                                className="live-pulse-dot h-1.5 w-1.5 rounded-full bg-[#E6A94D] text-[#E6A94D]"
                                              />
                                            )}
                                            <span>{statusBadge.label}</span>
                                          </span>
                                        </div>

                                        <div className="flex items-baseline gap-1 tabular-nums">
                                          <span className="font-mono text-[20px] font-extrabold leading-none tracking-[-0.03em] text-ink sm:text-[22px]">
                                            {metric.primaryValue}
                                          </span>
                                          {metric.primaryUnit && (
                                            <span className="font-mono text-[11px] font-semibold text-ink-muted">
                                              {metric.primaryUnit}
                                            </span>
                                          )}
                                        </div>
                                      </div>

                                      <PillarIllustrationBadge
                                        pillar={pillarKey}
                                        size="lg"
                                        seamless
                                      />
                                    </div>

                                    {/* Sleek Progress Track */}
                                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#1D3E42]/[0.09] dark:border dark:border-white/[0.06] dark:bg-[#131621]">
                                      <div
                                        className={`h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none ${meta.barColor}`}
                                        style={{
                                          width: `${metric.barPercent}%`,
                                        }}
                                      />
                                    </div>

                                    {/* V10 1-Glance Next Action + Hidden Items Telemetry */}
                                    <div className="mt-1.5 flex items-center justify-between gap-1.5">
                                      <p
                                        title={pillarPreviews[pillarKey].nextAction}
                                        className="min-w-0 flex-1 truncate text-[11px] font-medium text-ink-2"
                                      >
                                        {pillarPreviews[pillarKey].nextAction}
                                      </p>
                                      {pillarPreviews[pillarKey].hiddenCountText && (
                                        <span
                                          className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-bold leading-none tabular-nums ${
                                            pillarPreviews[pillarKey].hiddenCountTone === 'alert'
                                              ? 'bg-[#C96045]/14 text-[#983921] dark:bg-[#E07A5F]/18 dark:text-[#F5B5A3]'
                                              : pillarPreviews[pillarKey].hiddenCountTone === 'amber'
                                                ? 'bg-[#C98E2E]/16 text-[#734B0B] dark:bg-[#ffb627]/16 dark:text-[#ffd275]'
                                                : pillarPreviews[pillarKey].hiddenCountTone === 'mint'
                                                  ? 'bg-[#4B8B73]/15 text-[#235A45] dark:bg-[#2dd4a8]/16 dark:text-[#74edd0]'
                                                  : 'bg-[#1D3E42]/[0.08] text-ink-muted dark:bg-white/[0.06] dark:text-[#9fa9c6]'
                                          }`}
                                        >
                                          {pillarPreviews[pillarKey].hiddenCountText}
                                        </span>
                                      )}
                                    </div>
                                  </button>

                                  {/* Footer Actions: Enter ↗ + 2m Quick Start */}
                                  <div className="mt-2 flex items-center justify-between gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleSelectTab(pillarKey)}
                                      className="inline-flex min-h-[40px] items-center gap-0.5 text-[11px] font-semibold text-ink-muted transition hover:text-ink sm:min-h-[26px]"
                                    >
                                      <span>进入</span>
                                      <ArrowUpRight className="h-3 w-3 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleStartFocus(pillarKey, 2)
                                      }
                                      title={`2 分钟破冰版：${icebreaker.microAction}`}
                                      aria-label={`开始${meta.shortLabel} 2 分钟启动`}
                                      className={`inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1 rounded-[10px] px-2.5 text-[11px] font-bold sm:min-h-[28px] ${
                                        isThisTimerActive
                                          ? 'btn-mint'
                                          : 'btn-secondary text-ink'
                                      }`}
                                    >
                                      <Play
                                        className={`h-2.5 w-2.5 shrink-0 fill-current ${
                                          isThisTimerActive ? '' : meta.accentText
                                        }`}
                                      />
                                      <span className="whitespace-nowrap">
                                        {isThisTimerActive ? '进行中' : '2m 启动'}
                                      </span>
                                    </button>
                                  </div>
                                </article>
                              );
                            },
                          )}
                        </section>

                        {/* 4. Compact 10-Second Quick Checkin Bar */}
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
                                <BarChart3 className="h-3.5 w-3.5 text-amber-accent" />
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
                              icon: <Zap className="h-3.5 w-3.5 text-sky-accent" />,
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
                                <Library className="h-3.5 w-3.5 text-mint-accent" />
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
          {/* V13 DYNAMIC ISLAND MORPH CAPSULE (fixed layer, 0 flow height)  */}
          {/* ============================================================== */}
          <DynamicIsland
            state={pomodoro.state}
            settling={pomodoro.settling}
            syncError={pomodoro.syncError}
            lastSettled={pomodoro.lastSettled}
            onRetrySettlement={pomodoro.retrySettlement}
            onExpand={handleOpenPomodoroModal}
            onStart={handlePomodoroPlay}
            onPause={pomodoro.pause}
            onDismiss={pomodoro.dismissCompleted}
            onFinishEarly={pomodoro.finishEarly}
            modalOpen={pomodoroOpen}
            suppressIdle={activeTab === 'fitness'}
            sidebarCollapsed={sidebarCollapsed}
          />

          {/* ============================================================== */}
          {/* V13 MOBILE FLOATING CAPSULE DOCK — 7-COL SYMMETRIC + FLOATING + */}
          {/* ============================================================== */}
          <nav
            aria-label="底部栏目导航"
            className="mobile-floating-dock-offset fixed inset-x-3 z-40 mx-auto grid h-[60px] max-w-md grid-cols-7 items-center overflow-visible rounded-[28px] border border-white/[0.12] bg-[rgba(28,42,43,0.95)] px-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_16px_38px_-8px_rgba(28,42,43,0.52)] backdrop-blur-2xl dark:border-white/[0.14] dark:bg-[rgba(20,24,38,0.95)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_18px_40px_-8px_rgba(0,0,0,0.72)] lg:hidden"
          >
            {MOBILE_DOCK_LEFT_ITEMS.map((item) => {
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
                  aria-label={item.title}
                  title={item.title}
                  aria-current={isActive ? 'page' : undefined}
                  className={`v13-jelly relative flex min-h-[48px] touch-manipulation flex-col items-center justify-center gap-1 rounded-2xl ${
                    isActive ? 'text-white' : 'text-white/75 hover:text-white'
                  }`}
                >
                  <span
                    className={`relative flex h-8 w-9 items-center justify-center rounded-xl transition-colors ${
                      isActive ? 'bg-white/[0.16]' : 'bg-transparent'
                    }`}
                  >
                    <Icon
                      className="h-[19px] w-[19px]"
                      strokeWidth={isActive ? 2.3 : 1.8}
                      aria-hidden="true"
                    />
                    {isDone && (
                      <span
                        aria-hidden="true"
                        className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#4B8B73] dark:bg-[#2dd4a8]"
                      />
                    )}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`h-1 w-1 rounded-full transition-opacity ${
                      isActive
                        ? `opacity-100 ${MOBILE_DOCK_DOT_COLOR[item.id]}`
                        : 'opacity-0'
                    }`}
                  />
                </button>
              );
            })}

            {/* Center Levitating Warm Amber (+) Quick Capture Button (20px above dock top) */}
            <div className="relative flex h-full items-center justify-center">
              <button
                type="button"
                onClick={() => openCheckoutModal(defaultCheckoutPillar)}
                aria-label="结账 / 快记"
                title="结账 / 快记"
                data-testid="mobile-dock-add-btn"
                data-v13-motion="liquid"
                className="v13-dock-fab v13-jelly absolute -top-[20px] left-1/2 flex h-14 w-14 -translate-x-1/2 items-center justify-center rounded-full"
              >
                <Plus className="h-6 w-6 stroke-[2.7]" aria-hidden="true" />
              </button>
            </div>

            {MOBILE_DOCK_RIGHT_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const isDone = item.pillar
                ? Boolean(effectiveDashboard.pillars[item.pillar]?.completed)
                : false;

              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => prefetchTabChunk(item.id)}
                  onTouchStart={() => prefetchTabChunk(item.id)}
                  onClick={() => handleSelectTab(item.id)}
                  aria-label={item.title}
                  title={item.title}
                  aria-current={isActive ? 'page' : undefined}
                  className={`v13-jelly relative flex min-h-[48px] touch-manipulation flex-col items-center justify-center gap-1 rounded-2xl ${
                    isActive ? 'text-white' : 'text-white/75 hover:text-white'
                  }`}
                >
                  <span
                    className={`relative flex h-8 w-9 items-center justify-center rounded-xl transition-colors ${
                      isActive ? 'bg-white/[0.16]' : 'bg-transparent'
                    }`}
                  >
                    <Icon
                      className="h-[19px] w-[19px]"
                      strokeWidth={isActive ? 2.3 : 1.8}
                      aria-hidden="true"
                    />
                    {isDone && (
                      <span
                        aria-hidden="true"
                        className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#4B8B73] dark:bg-[#2dd4a8]"
                      />
                    )}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`h-1 w-1 rounded-full transition-opacity ${
                      isActive
                        ? `opacity-100 ${MOBILE_DOCK_DOT_COLOR[item.id]}`
                        : 'opacity-0'
                    }`}
                  />
                </button>
              );
            })}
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
