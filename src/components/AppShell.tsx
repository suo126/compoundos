'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  BookA,
  BookOpen,
  Code2,
  Dumbbell,
  LayoutDashboard,
  Library,
  RefreshCw,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import {
  DEFAULT_DAILY_TARGETS,
  type AiQuickDrawerContext,
  type AiQuickDrawerTask,
  type ApiErrorResponse,
  type CheckoutRequest,
  type CheckoutResponse,
  type DailyTargets,
  type DashboardData,
  type GetVocabResponse,
  type MilestoneFeedbackPayload,
  type NavTab,
  type Pillar,
  type ReviewAction,
  type SettingsSectionTab,
  type StartFocusOptions,
  type SyncStatus,
  type TabCommonProps,
  type ToastTone,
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
  resolveFocusStartAction,
  usePomodoroTimer,
  type LastSettledSession,
  type PendingFocusSwitchTarget,
} from '@/lib/pomodoro-store';
import {
  getClientWorkbenchPreferences,
  saveLocalWorkbenchPreferences,
  useLocalCoreSettingsOverride,
  useWorkbenchPreferences,
} from '@/lib/preferences';
import {
  clearEnglishLabLocalAuth,
  flushLearningLoopAfterUnlock,
  useCodingCompanionStore,
} from '@/lib/learning-loop-storage';
import { applyThemeToDocument, readStoredTheme } from '@/lib/theme-core';
import {
  isValidSubTab,
  readSavedSubTabs,
  saveSubTabPreference,
  syncSubTabToUrl,
  type TodaySubTab,
  type VaultSubTab,
} from '@/lib/subtab-memory';
import { pushRouteToUrl, readRouteFromUrl } from '@/lib/app-routing';
import { initPushOnLoad } from '@/lib/push-client';
import {
  enqueueOfflineWrite,
  flushOfflineOutbox,
  listOfflineOutbox,
  listQuarantinedOutbox,
  subscribeOutboxCount,
  subscribeOutboxQuarantine,
} from '@/lib/offline-outbox';
import {
  resolveMobileBottomActivitySlot,
  useGlobalRestTimer,
} from '@/lib/rest-timer-store';
import { GlobalMobileRestBar } from './fitness/GlobalMobileRestBar';
import type { CheckoutTab } from './CheckoutModal';
import { ToastStack, type ToastItem } from './ToastStack';
import {
  MilestoneFeedbackBanner,
  type ActiveMilestoneNotice,
} from './MilestoneFeedbackBanner';
import { TabErrorBoundary } from './TabErrorBoundary';
import { ModalErrorBoundary } from './ModalErrorBoundary';
import { resolveToastTone } from '@/lib/toast-tone';
import {
  MILESTONE_EVENT_NAME,
  buildMilestoneFeedback,
} from '@/lib/milestone-feedback';
import { shouldReduceMotion } from '@/lib/motion';
import {
  configureDisplayTimeZone,
  getTodayDateStringInTimeZone,
} from '@/lib/display-timezone';
import {
  GooeyFilterDefs,
  ParticleBurstLayer,
  triggerParticleBurst,
} from './motion/MotionPrimitives';
import { DynamicIsland } from './motion/DynamicIsland';
import type {
  QuickCheckinInput,
  QuickCheckinResult,
} from './TodayActionDock';
import { TodayTab } from './tabs/TodayTab';
import { MobileFloatingDock, MobileTopHeader } from './shell/MobileChrome';
import {
  CORE_PILLAR_ORDER,
  PILLAR_META,
  formatDateHeader,
  getTodaySGT,
  getTodayXpSummary,
  primeAudioContext,
} from '@/lib/ui-meta';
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

const loadCheckoutModal = () =>
  import('./CheckoutModal').then((m) => m.CheckoutModal);
const loadSettingsModal = () =>
  import('./SettingsModal').then((m) => m.SettingsModal);
const loadPomodoroTimer = () =>
  import('./PomodoroTimer').then((m) => m.PomodoroTimer);
const loadAiQuickDrawer = () =>
  import('./ai/AiQuickDrawer').then((m) => m.AiQuickDrawer);
const loadPinGate = () => import('./PinGate').then((m) => m.PinGate);

const CheckoutModal = dynamic(loadCheckoutModal, { ssr: false });
const SettingsModal = dynamic(loadSettingsModal, { ssr: false });
const PomodoroTimer = dynamic(loadPomodoroTimer, { ssr: false });
const AiQuickDrawer = dynamic(loadAiQuickDrawer, { ssr: false });
const PinGate = dynamic(loadPinGate, { ssr: false });

let modalChunksWarmed = false;
function warmCriticalModalChunks(): void {
  if (modalChunksWarmed) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const conn = (
    navigator as Navigator & { connection?: { saveData?: boolean } }
  ).connection;
  if (conn?.saveData) return;
  modalChunksWarmed = true;
  // 空闲态按序预热高频离线弹窗 Chunk，既不膨胀首屏体积又能被 SW 写入静态缓存
  void Promise.allSettled([
    loadPomodoroTimer(),
    loadCheckoutModal(),
    loadSettingsModal(),
    loadAiQuickDrawer(),
    loadPinGate(),
  ]);
}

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

interface CheckoutModalState {
  open: boolean;
  initialTab: CheckoutTab;
  initialPillar: Pillar;
  initialPresetText?: string;
  fromPomodoro: boolean;
}

let toastSeq = 0;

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
  const [quarantinedCount, setQuarantinedCount] = useState(0);
  const [flushingOutbox, setFlushingOutbox] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [pendingVocab, setPendingVocab] = useState<VocabQueueRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fetchErrorCode, setFetchErrorCode] = useState<string | null>(null);
  const [fetchErrorStatus, setFetchErrorStatus] = useState<number | null>(null);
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
  const { companion: codingCompanion } = useCodingCompanionStore({
    enabled: !requiresPin && dashboard !== null,
  });

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [milestoneNotice, setMilestoneNotice] =
    useState<ActiveMilestoneNotice | null>(null);
  const milestoneTimerRef = useRef<number | null>(null);

  const [pomodoroOpen, setPomodoroOpen] = useState(false);
  const [pendingFocusSwitch, setPendingFocusSwitch] =
    useState<PendingFocusSwitchTarget | null>(null);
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

  const [aiDrawerState, setAiDrawerState] = useState<{
    open: boolean;
    task: AiQuickDrawerTask;
    context?: AiQuickDrawerContext;
  }>({
    open: false,
    task: 'vault_polish',
    context: undefined,
  });

  // ==========================================================================
  // Toasts & Auth
  // ==========================================================================

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const dismissMilestoneNotice = useCallback(() => {
    if (milestoneTimerRef.current !== null) {
      window.clearTimeout(milestoneTimerRef.current);
      milestoneTimerRef.current = null;
    }
    setMilestoneNotice(null);
  }, []);

  const presentMilestoneFeedback = useCallback(
    (payload: MilestoneFeedbackPayload | null | undefined) => {
      const items = buildMilestoneFeedback(payload);
      if (items.length === 0) return;

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        shouldReduceMotion(
          window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        );

      if (!prefersReducedMotion) {
        triggerParticleBurst(null, { count: 20, tone: 'celebration' });
      }

      if (milestoneTimerRef.current !== null) {
        window.clearTimeout(milestoneTimerRef.current);
      }
      const id = `milestone-${Date.now()}`;
      setMilestoneNotice({ id, items });
      milestoneTimerRef.current = window.setTimeout(() => {
        setMilestoneNotice((cur) => (cur?.id === id ? null : cur));
        milestoneTimerRef.current = null;
      }, 6000);
    },
    [],
  );

  useEffect(() => {
    const onMilestoneEvent = (event: Event) => {
      const detail = (event as CustomEvent<MilestoneFeedbackPayload>).detail;
      presentMilestoneFeedback(detail);
    };
    window.addEventListener(MILESTONE_EVENT_NAME, onMilestoneEvent);
    return () => {
      window.removeEventListener(MILESTONE_EVENT_NAME, onMilestoneEvent);
      if (milestoneTimerRef.current !== null) {
        window.clearTimeout(milestoneTimerRef.current);
        milestoneTimerRef.current = null;
      }
    };
  }, [presentMilestoneFeedback]);

  const pushToast = useCallback(
    (payload: {
      message: string;
      xp?: number;
      tone?: ToastTone;
      durationMs?: number;
    }) => {
      toastSeq += 1;
      const id = `toast-${Date.now()}-${toastSeq}`;
      const resolvedTone = resolveToastTone(
        payload.message,
        payload.xp,
        payload.tone,
      );
      const durationMs =
        typeof payload.durationMs === 'number' && payload.durationMs > 0
          ? payload.durationMs
          : typeof payload.xp === 'number' && payload.xp > 0
            ? 4200
            : resolvedTone === 'error' || resolvedTone === 'warning'
              ? 4600
              : 3800;
      setToasts((prev) => [
        ...prev.slice(-3),
        { id, durationMs, ...payload, tone: resolvedTone },
      ]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
    },
    [],
  );

  const handleTabToast = useCallback(
    (msg: string, xp?: number, tone?: ToastTone) => {
      pushToast({ message: msg, xp, tone });
    },
    [pushToast],
  );

  const purgeSensitiveClientStateAndLock = useCallback(() => {
    clearApiCache();
    clearEnglishLabLocalAuth();
    setDashboard(null);
    setPendingVocab([]);
    setLastSyncStatus(null);
    setPomodoroOpen(false);
    setCheckoutState((prev) => ({
      ...prev,
      open: false,
      initialPresetText: undefined,
    }));
    setSettingsState((prev) => ({
      ...prev,
      open: false,
      focusEnglishUrl: false,
    }));
    setAiDrawerState((prev) => ({
      ...prev,
      open: false,
      context: undefined,
    }));
    setRequiresPin(true);
  }, []);

  const handleUnauthorized = useCallback(() => {
    purgeSensitiveClientStateAndLock();
  }, [purgeSensitiveClientStateAndLock]);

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
      setFetchErrorCode(data && !data.ok && data.code ? data.code : null);
      setFetchErrorStatus(res.status);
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

    if (data.timezone) {
      configureDisplayTimeZone(data.timezone);
    }

    setDashboard(data);
    setFetchError(null);
    setFetchErrorCode(null);
    setFetchErrorStatus(null);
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

  // Wait until /api/dashboard succeeds before firing concurrent sidebar fetches (prevents 503/401 error storm on cold start)
  const sidebarContext = useSidebarContext({
    enabled: !requiresPin && dashboard !== null,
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
        if ((res.quarantined ?? 0) > 0) {
          pushToast({
            message: `${res.quarantined} 条离线记录因校验失败已转入本机失败箱（未丢失），请检查后再重发`,
            tone: 'error',
          });
        } else if (res.replayed > 0) {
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
      void listOfflineOutbox().then((items) => {
        setOutboxCount(items.length);
        setQuarantinedCount(listQuarantinedOutbox().length);
      });
      updateOnline();
    });
    const unsubscribeOutbox = subscribeOutboxCount((count) => {
      setOutboxCount(count);
    });
    const unsubscribeQuarantine = subscribeOutboxQuarantine((items) => {
      setQuarantinedCount(items.length);
    });
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    return () => {
      window.cancelAnimationFrame(rafId);
      unsubscribeOutbox();
      unsubscribeQuarantine();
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
        setFetchErrorCode(dashData && !dashData.ok && dashData.code ? dashData.code : null);
        setFetchErrorStatus(res.status);
        setLoading(false);
        return;
      }

      if (dashData.configured !== false && dashData.preferences) {
        saveLocalWorkbenchPreferences(dashData.preferences);
      }

      if (dashData.timezone) {
        configureDisplayTimeZone(dashData.timezone);
      }

      setDashboard(dashData);
      setFetchError(null);
      setFetchErrorCode(null);
      setFetchErrorStatus(null);
      setRequiresPin(false);
      setLoading(false);
    }

    void initLoad();
    return () => {
      cancelled = true;
    };
  }, []);

  // Warm critical modal chunks during browser idle once online & dashboard ready so offline clicks never throw ChunkLoadError
  useEffect(() => {
    if (!dashboard || requiresPin || isOffline) return;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const idleId = win.requestIdleCallback(() => warmCriticalModalChunks(), {
        timeout: 2500,
      });
      return () => {
        win.cancelIdleCallback?.(idleId);
      };
    }
    const timerId = window.setTimeout(() => warmCriticalModalChunks(), 1200);
    return () => window.clearTimeout(timerId);
  }, [dashboard, requiresPin, isOffline]);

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
        presentMilestoneFeedback(result);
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
    [fetchDashboard, presentMilestoneFeedback, pushToast],
  );

  const handleGlobalRestFinished = useCallback(() => {
    pushToast({
      message: '组间休息结束，准备下一组',
      tone: 'success',
    });
  }, [pushToast]);

  const globalRestTimer = useGlobalRestTimer({
    onFinished: handleGlobalRestFinished,
  });

  const pomodoro = usePomodoroTimer({
    onSettled: handlePomodoroSettled,
    onCompleted: handlePomodoroCompleted,
    onUnauthorized: handleUnauthorized,
    onNotify: pushToast,
  });
  const {
    getState: getPomodoroState,
    start: startPomodoro,
    pause: pausePomodoro,
    retrySettlement: retryPomodoroSettlement,
  } = pomodoro;

  const handleConfirmFocusSwitch = useCallback(
    (target: PendingFocusSwitchTarget) => {
      primeAudioContext();
      pausePomodoro();
      startPomodoro(target.pillar, target.minutes);
      setPendingFocusSwitch(null);
      if (target.navigateToTab && target.pillar !== 'thinking') {
        setActiveTab(target.pillar);
        pushRouteToUrl(target.pillar);
      }
      pushToast({
        message: `已暂停原计时并切换至「${PILLAR_META[target.pillar].shortLabel}」${target.minutes}m 专注`,
        tone: 'info',
      });
    },
    [pausePomodoro, pushToast, startPomodoro],
  );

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
      const shouldNavigateToPillarTab =
        isTwoMinIcebreaker &&
        pillar !== 'thinking' &&
        (activeTab === 'today' || activeTab === 'vault');

      const currentPomo = getPomodoroState();
      const resolution = resolveFocusStartAction(currentPomo, pillar);

      if (resolution === 'blocked_unsynced_settlement') {
        setPendingFocusSwitch(null);
        setPomodoroOpen(true);
        pushToast({
          message: '上一轮专注尚未同步入库，请先点击「重试同步」后再开启新一轮',
          tone: 'error',
        });
        return;
      }

      if (resolution === 'conflict_active_pillar') {
        // 先判冲突，绝不强切 Tab；把切换意图交给弹窗内「暂停并切换」
        setPendingFocusSwitch({
          pillar,
          minutes: effectiveMinutes,
          navigateToTab: shouldNavigateToPillarTab,
        });
        pushToast({
          message: `当前正在进行「${PILLAR_META[currentPomo.pillar].shortLabel}」计时，可在弹窗内一键暂停并切换`,
          tone: 'info',
        });
        if (options?.openModal !== false) {
          setPomodoroOpen(true);
        }
        return;
      }

      setPendingFocusSwitch(null);

      if (resolution === 'start_now') {
        if (shouldNavigateToPillarTab) {
          setActiveTab(pillar);
          pushRouteToUrl(pillar);
        }
        startPomodoro(pillar, effectiveMinutes);
        if (shouldOpenModal) {
          setPomodoroOpen(true);
        }
        pushToast({
          message:
            options?.toastMessage ??
            (isTwoMinIcebreaker
              ? `已开启「${PILLAR_META[pillar].shortLabel}」2 分钟破冰倒计时，完成后可一键续接常规番茄钟`
              : `已开启「${PILLAR_META[pillar].shortLabel}」${
                  effectiveMinutes ?? currentPomo.durationMinutes
                }m 专注计时`),
          tone: 'info',
        });
      } else if (options?.toastMessage) {
        pushToast({
          message: `${options.toastMessage}（当前「${PILLAR_META[pillar].shortLabel}」计时继续进行）`,
          tone: 'info',
        });
      } else {
        setPomodoroOpen(true);
      }
    },
    [activeTab, getPomodoroState, startPomodoro, pushToast, workbenchPrefs.focus_defaults],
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
      // 入队前按服务端/工作台有效时区固化当日 log_date，防止断网跨午夜或美欧下午产生未来日期 400
      const reqBody: CheckoutRequest = {
        mode: 'quick_loot',
        pillar: input.pillar,
        title,
        loot_summary: summary,
        duration_minutes: input.durationMinutes,
        log_date: getTodayDateStringInTimeZone(new Date(), dashboard?.timezone),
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
        presentMilestoneFeedback(data);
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
    [dashboard?.timezone, handleUnauthorized, presentMilestoneFeedback, pushToast, refreshAll],
  );

  const handleTabOpenCheckout = useCallback(
    (pillar: Pillar, presetText?: string, preferredTab?: CheckoutTab) => {
      openCheckoutModal(pillar, { presetText, tab: preferredTab });
    },
    [openCheckoutModal],
  );

  const handleOpenAiQuickDrawer = useCallback(
    (
      task: AiQuickDrawerTask = 'vault_polish',
      context?: AiQuickDrawerContext,
    ) => {
      setAiDrawerState({ open: true, task, context });
    },
    [],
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
      presentMilestoneFeedback(res);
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
    [presentMilestoneFeedback, pushToast, refreshAll],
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
            : action === 'hard'
              ? '已标记为模糊，缩短间隔近期巩固'
              : '已标记为忘记，明天再次抽检',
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
    void retryPomodoroSettlement();
    void handleFlushOutbox(true);
    flushLearningLoopAfterUnlock();
    setReviewsRefreshSignal((n) => n + 1);
    pushToast({ message: '工作台已解锁', tone: 'success' });
  }, [handleFlushOutbox, pushToast, refreshAll, retryPomodoroSettlement]);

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
          completion_percent: rawPct,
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

  useEffect(() => {
    if (effectiveDashboard?.timezone) {
      configureDisplayTimeZone(effectiveDashboard.timezone);
    }
  }, [effectiveDashboard?.timezone]);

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
      onOpenAiQuickDrawer: handleOpenAiQuickDrawer,
      onOpenSettings: handleOpenSettings,
      onToast: handleTabToast,
    }),
    [
      effectiveDashboard,
      refreshAll,
      handleStartFocus,
      handleTabOpenCheckout,
      handleOpenAiQuickDrawer,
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
  const completedPillarsCount = effectiveDashboard
    ? CORE_PILLAR_ORDER.filter(
        (key) => effectiveDashboard.pillars[key]?.completed,
      ).length
    : 0;
  const isPerfect =
    completedPillarsCount >= CORE_PILLAR_ORDER.length || clampedProgress >= 100;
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
  const isRestTimerActive =
    globalRestTimer.state.status === 'running' ||
    globalRestTimer.state.status === 'paused' ||
    globalRestTimer.state.status === 'done';
  const mobileTimerSlot = resolveMobileBottomActivitySlot({
    activeTab,
    pomodoroActive: showFloatingCapsule,
    restStatus: globalRestTimer.state.status,
  });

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
    startPomodoro();
  }, [startPomodoro]);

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
      if (e.isComposing || e.keyCode === 229) return;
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
        '--floating-capsule-offset':
          showFloatingCapsule || isRestTimerActive || activeTab === 'fitness'
            ? '68px'
            : '0px',
        // P0-13: 桌面端灵动岛无论空闲(28px+6px)还是运行/完成(58px+14px)均提供足够底部安全留白
        '--desktop-capsule-offset': showFloatingCapsule ? '88px' : '48px',
      }) as CSSProperties,
    [activeTab, isRestTimerActive, showFloatingCapsule],
  );

  // ==========================================================================
  // Render
  // ==========================================================================

  return (
    <div style={shellStyle} className="w-full overflow-x-clip">
      <GooeyFilterDefs />
      <ParticleBurstLayer />
      <MilestoneFeedbackBanner
        notice={milestoneNotice}
        onDismiss={dismissMilestoneNotice}
      />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      {requiresPin && (
        <ModalErrorBoundary modalName="PIN 解锁界面" open closeDisabled>
          <PinGate onUnlocked={handleUnlocked} />
        </ModalErrorBoundary>
      )}

      {/* Initial Loading Skeleton */}
      {loading && !dashboard && !requiresPin && (
        <div
          className={`mx-auto max-w-[1440px] space-y-6 px-4 py-8 sm:px-8 lg:pr-10 ${
            sidebarCollapsed ? 'lg:pl-24' : 'lg:pl-[272px]'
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

      {/* Error / Cold-Start Setup Fallback */}
      {!loading && !dashboard && !requiresPin && fetchError && (
        <div className="flex min-h-screen items-center justify-center px-4 py-8">
          {fetchErrorCode === 'AUTH_NOT_CONFIGURED' || fetchErrorStatus === 503 ? (
            <section
              aria-label="首次部署安全配置引导"
              className="surface-elevated w-full max-w-lg rounded-[24px] p-6 text-left sm:p-7"
            >
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-accent/35 bg-amber-accent/14 text-amber-ink">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <span className="inline-block rounded-full border border-amber-accent/30 bg-amber-accent/12 px-2 py-0.5 font-mono text-[10.5px] font-bold text-amber-ink">
                    HTTP 503 · Fail-Closed 安全保护
                  </span>
                  <h1 className="mt-1.5 text-base font-extrabold tracking-tight text-ink">
                    首次部署环境变量配置引导
                  </h1>
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">
                    {fetchError}
                  </p>
                </div>
              </div>

              <div className="mt-4 space-y-2.5 text-xs">
                <div className="tactile-well rounded-xl p-3.5">
                  <p className="font-bold text-ink">
                    方案 A（推荐 · 开启 PIN 访问保护）
                  </p>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-ink-muted">
                    配置个人访问口令与独立会话签名密钥（至少 32 位随机字符，例如通过{' '}
                    <code className="rounded bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
                      openssl rand -hex 32
                    </code>{' '}
                    生成）：
                  </p>
                  <pre className="mt-2 overflow-x-auto rounded-lg border border-hairline bg-surface px-3 py-2 font-mono text-[11px] leading-relaxed text-ink">
{`APP_ACCESS_PIN=你的访问口令
APP_SESSION_SECRET=至少32字符的随机高熵密钥`}
                  </pre>
                </div>

                <div className="tactile-well rounded-xl p-3.5">
                  <p className="font-bold text-ink">
                    方案 B（仅限受控本地 / 内网评估）
                  </p>
                  <p className="mt-1 text-[11.5px] leading-relaxed text-ink-muted">
                    若确认仅在受控内网或本地无鉴权试用，可显式关闭访问门禁：
                  </p>
                  <pre className="mt-2 overflow-x-auto rounded-lg border border-hairline bg-surface px-3 py-2 font-mono text-[11px] leading-relaxed text-ink">
{`ALLOW_PUBLIC_UNAUTHENTICATED=true`}
                  </pre>
                </div>

                <p className="px-1 text-[11px] leading-relaxed text-ink-muted">
                  自部署到 Cloudflare Workers 时，请先复制仓库根目录的{' '}
                  <code className="rounded bg-well px-1 py-0.5 font-mono text-[10.5px] text-ink">
                    wrangler.example.jsonc
                  </code>{' '}
                  并替换为你自己的 Supabase 与域名，再通过{' '}
                  <code className="rounded bg-well px-1 py-0.5 font-mono text-[10.5px] text-ink">
                    wrangler secret put
                  </code>{' '}
                  注入上述密钥。
                </p>
              </div>

              <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setLoading(true);
                    void refreshAll();
                  }}
                  className="btn-primary inline-flex min-h-[40px] h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold text-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>配置完成后重新检测</span>
                </button>
              </div>
            </section>
          ) : (
            <div className="surface-elevated w-full max-w-sm rounded-[24px] p-6 text-center">
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-coral-accent/14 text-coral-ink">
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
                className="btn-primary mt-5 inline-flex min-h-[40px] h-10 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>重新加载</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main V5 Tactile Dopamine Studio Shell — unmounted while locked so zero plaintext data remains in DOM */}
      {effectiveDashboard && !requiresPin && (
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
          <MobileTopHeader
            activeTab={activeTab}
            activeNavMeta={activeNavMeta}
            clampedProgress={clampedProgress}
            isPerfect={isPerfect}
            syncHasError={syncHasError}
            syncHasOk={syncHasOk}
            onPrefetchTab={prefetchTabChunk}
            onOpenAiDrawer={() =>
              handleOpenAiQuickDrawer('vault_polish', {
                pillar: defaultCheckoutPillar,
              })
            }
            onOpenVaultDefault={handleOpenVaultDefault}
            onOpenSettings={handleOpenSettings}
          />

          {/* ============================================================== */}
          {/* MAIN CONTENT AREA                                              */}
          {/* ============================================================== */}
          <main
            className={`pb-mobile-shell w-full transition-[padding-left] duration-200 ease-out motion-reduce:transition-none ${
              sidebarCollapsed ? 'lg:pl-16' : 'lg:pl-[240px]'
            }`}
          >
            <div className="mx-auto max-w-[1440px] px-4 py-3 sm:px-6 lg:px-8 lg:pt-0 lg:pb-2 xl:px-10 wide:pt-0 wide:pb-3">
              {/* Desktop minimal top utility bar (lg+ only, 28px height -> <=20px net delta) */}
              <div className="hidden h-7 items-center justify-end lg:flex">
                <button
                  type="button"
                  onClick={() =>
                    handleOpenAiQuickDrawer('vault_polish', {
                      pillar: defaultCheckoutPillar,
                    })
                  }
                  aria-label="打开 AI 快捷助手"
                  title="AI 快捷助手（润色 / 费曼追问 / 编程拆解 / 报错速诊）"
                  data-testid="ai-quick-entry"
                  className="v13-jelly inline-flex h-[26px] items-center gap-1 rounded-full bg-brand-teal px-2.5 text-[11.5px] font-bold text-white shadow-[0_3px_10px_-4px_rgba(29,62,66,0.35)] transition hover:opacity-95 dark:border dark:border-amber-accent/35 dark:bg-amber-accent/18 dark:text-amber-ink"
                >
                  <Sparkles
                    className="h-3 w-3 shrink-0 text-[#FCE1A6] dark:text-amber-accent"
                    aria-hidden="true"
                  />
                  <span>AI</span>
                </button>
              </div>
              {(isOffline || outboxCount > 0 || quarantinedCount > 0) && (
                <div
                  role="status"
                  className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-accent/35 bg-amber-accent/12 px-3.5 py-2.5 text-xs font-medium text-amber-ink"
                >
                  <span className="inline-flex items-center gap-2">
                    <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-accent" />
                    <span>
                      {isOffline
                        ? `当前处于离线/弱网模式${outboxCount > 0 ? ` · ${outboxCount} 条待同步` : ' · 已启用本地快照与离线写队列'}`
                        : outboxCount > 0
                          ? `离线队列中有 ${outboxCount} 条暂存记录待同步到云端${quarantinedCount > 0 ? `（另有 ${quarantinedCount} 条在失败箱）` : ''}`
                          : `本机离线失败箱有 ${quarantinedCount} 条校验异常记录待处理`}
                    </span>
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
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
                    <button
                      type="button"
                      onClick={handleOpenIntegrationsSettings}
                      className="btn-secondary inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold text-ink"
                    >
                      <span>同步与离线失败箱</span>
                    </button>
                  </div>
                </div>
              )}
              {activeTab === 'today' && (
                <TabErrorBoundary tabName="today" onResetToToday={() => handleChangeTodaySubTab('action')}>
                  <TodayTab
                    dashboard={effectiveDashboard}
                    sidebarContext={sidebarContext}
                    todaySubTab={todaySubTab}
                    onChangeTodaySubTab={handleChangeTodaySubTab}
                    dateHeader={dateHeader}
                    completedPillarsCount={completedPillarsCount}
                    totalFocusedMinutes={totalFocusedMinutes}
                    totalTargetMinutes={totalTargetMinutes}
                    xpPercent={xpPercent}
                    todayXp={todayXp}
                    isPerfect={isPerfect}
                    isTimerActive={isTimerActive}
                    activePomodoroPillar={pomodoro.state.pillar}
                    codingMicroNotesCount={codingCompanion.notes.length}
                    focusBlindBoxSeq={focusBlindBoxSeq}
                    blindBoxHighlighted={blindBoxHighlighted}
                    reviewsRefreshSignal={reviewsRefreshSignal}
                    onSelectTab={handleSelectTab}
                    onPrefetchTab={prefetchTabChunk}
                    onStartFocus={handleStartFocus}
                    onOpenVault={handleOpenVault}
                    onOpenVaultDefault={handleOpenVaultDefault}
                    onOpenBlindBox={handleOpenBlindBox}
                    onOpenQuickCapture={handleOpenQuickCapture}
                    onOpenQuickFitnessLoot={handleOpenQuickFitnessLoot}
                    onQuickCheckin={handleQuickCheckin}
                    onReviewDone={handleReviewDone}
                    onUnauthorized={handleUnauthorized}
                    onOpenIntegrationsSettings={handleOpenIntegrationsSettings}
                    onInspectHeatmapDate={handleInspectHeatmapDate}
                    onTabToast={handleTabToast}
                    onNotify={pushToast}
                  />
                </TabErrorBoundary>
              )}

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
            hideOnMobile={mobileTimerSlot === 'rest'}
            sidebarCollapsed={sidebarCollapsed}
          />

          {/* P0-20: Top-level mobile Fitness Rest Timer bar sharing the single bottom slot */}
          {mobileTimerSlot === 'rest' && (
            <GlobalMobileRestBar
              restState={globalRestTimer.state}
              pomodoroState={pomodoro.state}
              onOpenPomodoroModal={handleOpenPomodoroModal}
              onToast={handleTabToast}
            />
          )}

          {/* ============================================================== */}
          {/* MOBILE FLOATING CAPSULE DOCK — 7-COL SYMMETRIC + FLOATING +    */}
          {/* ============================================================== */}
          <MobileFloatingDock
            leftItems={MOBILE_DOCK_LEFT_ITEMS}
            rightItems={MOBILE_DOCK_RIGHT_ITEMS}
            activeTab={activeTab}
            dashboard={effectiveDashboard}
            isPerfect={isPerfect}
            defaultCheckoutPillar={defaultCheckoutPillar}
            onPrefetchTab={prefetchTabChunk}
            onSelectTab={handleSelectTab}
            onOpenCheckout={openCheckoutModal}
          />

          {/* ============================================================== */}
          {/* MODALS (Isolated with ModalErrorBoundary against offline ChunkLoadError) */}
          {/* ============================================================== */}
          {pomodoroOpen && (
            <ModalErrorBoundary
              modalName="番茄专注计时器"
              open={pomodoroOpen}
              onClose={() => {
                setPendingFocusSwitch(null);
                setPomodoroOpen(false);
              }}
            >
              <PomodoroTimer
                open={pomodoroOpen}
                state={pomodoro.state}
                settling={pomodoro.settling}
                lastSettled={pomodoro.lastSettled}
                syncError={pomodoro.syncError}
                onRetrySettlement={pomodoro.retrySettlement}
                onUnauthorized={handleUnauthorized}
                onClose={() => {
                  setPendingFocusSwitch(null);
                  setPomodoroOpen(false);
                }}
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
                pendingSwitchTarget={pendingFocusSwitch}
                onConfirmSwitchTarget={handleConfirmFocusSwitch}
                onDismissSwitchTarget={() => setPendingFocusSwitch(null)}
                onNotify={pushToast}
              />
            </ModalErrorBoundary>
          )}

          {checkoutState.open && (
            <ModalErrorBoundary
              modalName="AI 结账与极速记录"
              open={checkoutState.open}
              onClose={() =>
                setCheckoutState((prev) => ({
                  ...prev,
                  open: false,
                  initialPresetText: undefined,
                }))
              }
            >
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
            </ModalErrorBoundary>
          )}

          {aiDrawerState.open && (
            <ModalErrorBoundary
              modalName="AI 快捷助手"
              open={aiDrawerState.open}
              onClose={() =>
                setAiDrawerState((prev) => ({
                  ...prev,
                  open: false,
                  context: undefined,
                }))
              }
            >
              <AiQuickDrawer
                open={aiDrawerState.open}
                initialTask={aiDrawerState.task}
                initialContext={aiDrawerState.context}
                onClose={() =>
                  setAiDrawerState((prev) => ({
                    ...prev,
                    open: false,
                    context: undefined,
                  }))
                }
                onOpenCheckout={handleTabOpenCheckout}
                onUnauthorized={handleUnauthorized}
                onToast={handleTabToast}
              />
            </ModalErrorBoundary>
          )}

          {settingsState.open && (
            <ModalErrorBoundary
              modalName="系统设置中心"
              open={settingsState.open}
              onClose={() =>
                setSettingsState((prev) => ({
                  ...prev,
                  open: false,
                  focusEnglishUrl: false,
                }))
              }
            >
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
                onLocked={purgeSensitiveClientStateAndLock}
                onResetPomodoro={() => pomodoro.reset()}
                onNotify={pushToast}
              />
            </ModalErrorBoundary>
          )}
        </>
      )}
    </div>
  );
}
