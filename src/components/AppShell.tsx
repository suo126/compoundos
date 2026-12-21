'use client';

import {
  memo,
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
  BookA,
  BookOpen,
  Check,
  Code2,
  Dumbbell,
  LayoutDashboard,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Settings,
} from 'lucide-react';
import {
  DEFAULT_DAILY_TARGETS,
  type ApiErrorResponse,
  type CheckoutResponse,
  type DailyCorePillar,
  type DailyTargets,
  type DashboardData,
  type GetVocabResponse,
  type NavTab,
  type Pillar,
  type ReviewAction,
  type SettingsSectionTab,
  type SyncStatus,
  type TabCommonProps,
  type VocabQueueRecord,
} from '@/types/compound';
import {
  API_CACHE_KEYS,
  clearApiCache,
  fetchCachedJson,
  invalidateApiCache,
} from '@/lib/client-cache';
import {
  usePomodoroRemainingMs,
  usePomodoroTimer,
  type LastSettledSession,
  type PomodoroState,
} from '@/lib/pomodoro-store';
import {
  saveLocalWorkbenchPreferences,
  useLocalCoreSettingsOverride,
  useWorkbenchPreferences,
} from '@/lib/preferences';
import { initPushOnLoad } from '@/lib/push-client';
import type { CheckoutTab } from './CheckoutModal';
import { MotivationPanel } from './MotivationPanel';
import { ReviewBlindBox } from './ReviewBlindBox';
import {
  CompoundBrandGlyph,
  FlameStreakSvg,
  PillarEmblemSvg,
} from './TactileIcons';
import { ToastStack, type ToastItem } from './ToastStack';
import { TodayActionDock } from './TodayActionDock';
import {
  CORE_PILLAR_ORDER,
  PILLAR_META,
  formatClockMs,
  formatDateHeader,
  getPillarMetricDisplay,
  getTodaySGT,
  getTodayXpSummary,
  parseGeminiCheckoutJson,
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
    default:
      break;
  }
}

const MobileFloatingPomodoroCapsule = memo(
  function MobileFloatingPomodoroCapsule({
    state,
    onExpand,
    onStart,
    onPause,
  }: {
    state: PomodoroState;
    onExpand: () => void;
    onStart: () => void;
    onPause: () => void;
  }) {
    const liveRemainingMs = usePomodoroRemainingMs(state);

    return (
      <div className="mobile-floating-capsule pointer-events-none fixed inset-x-0 z-40 px-3 lg:hidden">
        <div className="surface-elevated pointer-events-auto mx-auto flex max-w-sm items-center justify-between gap-2.5 rounded-2xl px-3 py-2">
          <button
            type="button"
            onClick={onExpand}
            className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <span
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                state.status === 'running'
                  ? 'live-pulse-dot bg-[#2dd4a8] text-[#2dd4a8]'
                  : state.status === 'completed'
                    ? 'bg-[#2dd4a8]'
                    : 'bg-[#ffb627]'
              }`}
            />

            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[#f7f8fc]">
                {PILLAR_META[state.pillar].shortLabel}
                {state.status === 'completed'
                  ? ' · 专注完成'
                  : state.status === 'paused'
                    ? ' · 已暂停'
                    : ' · 专注中'}
              </p>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onExpand}
              title="展开番茄钟面板"
              className={`inline-flex min-h-[40px] items-center px-1.5 font-mono text-sm font-bold tabular-nums ${
                state.status === 'running' || state.status === 'completed'
                  ? 'text-[#3de0b6]'
                  : 'text-[#ffc44d]'
              }`}
            >
              {state.status === 'completed'
                ? '完成'
                : formatClockMs(liveRemainingMs)}
            </button>

            {state.status !== 'completed' && (
              <button
                type="button"
                onClick={() =>
                  state.status === 'running' ? onPause() : onStart()
                }
                title={
                  state.status === 'running' ? '暂停番茄钟' : '继续番茄钟'
                }
                aria-label={
                  state.status === 'running' ? '暂停番茄钟' : '继续番茄钟'
                }
                className={`flex h-10 w-10 min-h-[40px] items-center justify-center rounded-[11px] ${
                  state.status === 'running'
                    ? 'btn-mint'
                    : 'btn-primary text-white'
                }`}
              >
                {state.status === 'running' ? (
                  <Pause className="h-4 w-4 fill-current" />
                ) : (
                  <Play className="h-4 w-4 translate-x-[0.5px] fill-current" />
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  },
);

// ============================================================================
// Navigation Registry (Desktop Sidebar + Mobile 5-Slot Native Tab Bar)
// ============================================================================

const NAV_ITEMS: readonly SidebarNavItem[] = [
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

// 4-Pillar Concentric Compound Ring Geometry (outer -> inner)
const CONCENTRIC_RINGS: ReadonlyArray<{
  pillar: DailyCorePillar;
  radius: number;
  stroke: string;
  track: string;
}> = [
  {
    pillar: 'english',
    radius: 50,
    stroke: '#4da6ff',
    track: 'rgba(77, 166, 255, 0.16)',
  },
  {
    pillar: 'coding',
    radius: 43,
    stroke: '#a78bfa',
    track: 'rgba(167, 139, 250, 0.16)',
  },
  {
    pillar: 'reading',
    radius: 36,
    stroke: '#ffb627',
    track: 'rgba(255, 182, 39, 0.16)',
  },
  {
    pillar: 'fitness',
    radius: 29,
    stroke: '#2dd4a8',
    track: 'rgba(45, 212, 168, 0.16)',
  },
];

const MOBILE_TAB_ACTIVE_PILL: Record<NavTab, string> = {
  today: 'border-[#ffb627]/35 bg-[#ffb627]/16 text-[#ffc44d]',
  english: 'border-[#4da6ff]/35 bg-[#4da6ff]/16 text-[#62b3ff]',
  coding: 'border-[#a78bfa]/35 bg-[#a78bfa]/16 text-[#b79dff]',
  reading: 'border-[#ffb627]/35 bg-[#ffb627]/16 text-[#ffc44d]',
  fitness: 'border-[#2dd4a8]/35 bg-[#2dd4a8]/16 text-[#3de0b6]',
};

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

  const { collapsed: sidebarCollapsed, toggleCollapsed: toggleSidebarCollapsed } =
    useSidebarCollapsed();
  const persistedSyncStatus = usePersistedSyncStatus();
  const workbenchPrefs = useWorkbenchPreferences();
  const localCoreOverride = useLocalCoreSettingsOverride();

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
    initialTab: 'gemini_json',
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
      setToasts((prev) => [...prev.slice(-3), { id, ...payload }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3800);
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
      saveLocalWorkbenchPreferences(data.preferences);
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
    ]);
    setSidebarRefreshSignal((n) => n + 1);
    await fetchDashboard(true);
  }, [fetchDashboard]);

  // Start cross-pillar snapshot fetch in parallel immediately (eliminating 2-stage waterfall)
  const sidebarContext = useSidebarContext({
    enabled: !requiresPin,
    refreshSignal: sidebarRefreshSignal,
    deferReviewsFetch: activeTab === 'today',
    preferredSplitScheme: workbenchPrefs.fitness_default_scheme,
    onUnauthorized: handleUnauthorized,
  });

  useEffect(() => {
    // If background push was enabled on this device, make sure /sw.js stays registered.
    initPushOnLoad();
  }, []);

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

  const handlePomodoroSettled = useCallback(
    (result: LastSettledSession) => {
      void fetchDashboard();
      setPomodoroOpen(true);
      pushToast({
        message: `完成 ${result.durationMinutes}m「${PILLAR_META[result.pillar].shortLabel}」专注`,
        xp: result.xpEarned,
        tone: 'success',
      });
    },
    [fetchDashboard, pushToast],
  );

  const pomodoro = usePomodoroTimer({
    onSettled: handlePomodoroSettled,
    onUnauthorized: handleUnauthorized,
    onNotify: pushToast,
  });

  const handleStartFocus = useCallback(
    (pillar: Pillar, minutes?: number) => {
      // Unlock AudioContext synchronously in the click gesture for iOS Safari
      primeAudioContext();
      const preferredDefault = workbenchPrefs.focus_defaults[pillar];
      const effectiveMinutes =
        typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0
          ? Math.min(240, Math.round(minutes))
          : preferredDefault;

      if (
        pomodoro.state.status === 'idle' ||
        pomodoro.state.status === 'completed'
      ) {
        pomodoro.start(pillar, effectiveMinutes);
        pushToast({
          message: `已开启「${PILLAR_META[pillar].shortLabel}」${
            effectiveMinutes ?? pomodoro.state.durationMinutes
          }m 专注计时`,
          tone: 'info',
        });
      } else if (pomodoro.state.pillar !== pillar) {
        pushToast({
          message: `当前正在进行「${PILLAR_META[pomodoro.state.pillar].shortLabel}」计时，可在弹窗中切换`,
          tone: 'info',
        });
        setPomodoroOpen(true);
      } else {
        setPomodoroOpen(true);
      }
    },
    [pomodoro, pushToast, workbenchPrefs.focus_defaults],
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
          parseGeminiCheckoutJson(preset, pillar).ok;
        resolvedTab = looksLikeJson ? 'gemini_json' : 'quick_loot';
      } else {
        resolvedTab = pillar === 'fitness' ? 'quick_loot' : 'gemini_json';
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

  const handleTabOpenCheckout = useCallback(
    (pillar: Pillar, presetText?: string) => {
      openCheckoutModal(pillar, { presetText });
    },
    [openCheckoutModal],
  );

  const handleCheckoutSuccess = useCallback(
    async (res: CheckoutResponse) => {
      setLastSyncStatus(res.sync_status);
      savePersistedSyncStatus(res.sync_status);
      invalidateApiCache([API_CACHE_KEYS.reviews, API_CACHE_KEYS.vocabDecksAll]);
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
    setReviewsRefreshSignal((n) => n + 1);
    pushToast({ message: '工作台已解锁', tone: 'success' });
  }, [pushToast, refreshAll]);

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
    NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  const defaultCheckoutPillar: Pillar =
    activeTab === 'today' ? 'english' : activeTab;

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

  const handleSettingsSaved = useCallback(async () => {
    await fetchDashboard(true);
  }, [fetchDashboard]);

  const handleSelectTab = useCallback(
    (tab: NavTab) => {
      setActiveTab(tab);
      if (tab === 'today') {
        void fetchDashboard(false);
      }
      if (typeof window !== 'undefined' && window.scrollY > 0) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    },
    [fetchDashboard],
  );

  const handleOpenBlindBox = useCallback(() => {
    setActiveTab('today');
    void fetchDashboard(false);
    setFocusBlindBoxSeq((n) => n + 1);
  }, [fetchDashboard]);

  useEffect(() => {
    if (focusBlindBoxSeq === 0 || activeTab !== 'today') return;
    let highlightTimer: number | undefined;
    const rafId = window.requestAnimationFrame(() => {
      const el = document.getElementById('review-blind-box');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        openCheckoutModal(activeTab === 'today' ? 'english' : activeTab);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, openCheckoutModal]);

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
    <div style={shellStyle} className="min-h-screen w-full overflow-x-clip">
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
            navItems={NAV_ITEMS}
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
            onOpenSettings={handleOpenSidebarSettings}
            context={sidebarContext}
            sessionSyncStatus={lastSyncStatus}
            persistedSyncStatus={persistedSyncStatus}
            syncing={checkoutSyncing}
            pomodoroState={pomodoro.state}
            onPomodoroPlay={handlePomodoroPlay}
            onPomodoroPause={pomodoro.pause}
            onOpenPomodoroModal={handleOpenPomodoroModal}
          />

          {/* ============================================================== */}
          {/* MOBILE STICKY TOP BAR (< lg)                                   */}
          {/* ============================================================== */}
          <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#11131b]/[0.98] pt-safe lg:hidden">
            <div className="flex h-14 items-center justify-between gap-2 px-4">
              {/* Left: Brand / Pillar Emblem + Title + Progress Pill */}
              <div className="flex min-w-0 items-center gap-2.5">
                {activeTab === 'today' ? (
                  <CompoundBrandGlyph className="h-7 w-7" />
                ) : activeNavMeta.pillar ? (
                  <PillarEmblemSvg
                    pillar={activeNavMeta.pillar}
                    className="h-7 w-7"
                  />
                ) : null}
                <span className="truncate text-[15px] font-bold tracking-tight text-[#f7f8fc]">
                  {activeTab === 'today' ? 'CompoundOS' : activeNavMeta.title}
                </span>
                <span
                  title={`4 大支柱达成 ${clampedProgress}%`}
                  className={`shrink-0 rounded-lg border border-white/[0.09] bg-[#1d202e] px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                    isPerfect ? 'text-[#3de0b6]' : 'text-[#ffc44d]'
                  }`}
                >
                  {clampedProgress}%
                </span>
              </div>

              {/* Right: Juicy Coral + 结账 Keycap & >=40px Settings Icon */}
              <div className="flex shrink-0 items-center gap-2">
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
            className={`pb-24 pb-mobile-shell min-h-[calc(100vh-56px)] w-full transition-[padding-left] duration-200 ease-out lg:min-h-screen lg:pb-12 ${
              sidebarCollapsed ? 'lg:pl-16' : 'lg:pl-[244px]'
            }`}
          >
            <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-7 lg:px-10 lg:py-8 xl:px-12">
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

                const barPercentByPillar: Record<DailyCorePillar, number> = {
                  english:
                    pillarMetrics.find((m) => m.pillarKey === 'english')?.metric
                      .barPercent ?? 0,
                  coding:
                    pillarMetrics.find((m) => m.pillarKey === 'coding')?.metric
                      .barPercent ?? 0,
                  reading:
                    pillarMetrics.find((m) => m.pillarKey === 'reading')?.metric
                      .barPercent ?? 0,
                  fitness:
                    pillarMetrics.find((m) => m.pillarKey === 'fitness')?.metric
                      .barPercent ?? 0,
                };

                return (
                  <div className="space-y-6 lg:space-y-7">
                    {/* ====================================================== */}
                    {/* 1. HOME HERO HEADER + 4-PILLAR CONCENTRIC SVG RING     */}
                    {/* (Always flex-row so mobile ring stays pinned right)    */}
                    {/* ====================================================== */}
                    <section className="flex flex-row items-center justify-between gap-3 pb-1 sm:gap-6">
                      {/* Left: Bold Heading First (Zero Eyebrow Above!) + Meta Row */}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <h1 className="text-[22px] font-bold leading-tight tracking-[-0.025em] text-[#f7f8fc] sm:text-[28px]">
                            今日复利进度
                          </h1>
                          {isPerfect && (
                            <span className="inline-flex items-center rounded-lg border border-[#2dd4a8]/35 bg-[#2dd4a8]/14 px-2 py-0.5 text-[11px] font-bold text-[#3de0b6]">
                              今日全满贯
                            </span>
                          )}
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs sm:gap-2">
                          <span className="font-mono text-[11.5px] font-medium tabular-nums text-[#c4cbe0] sm:text-xs">
                            {dateHeader.monthDay} {dateHeader.weekday}
                          </span>

                          <span
                            title={`四支柱参考总目标 ${totalTargetMinutes} 分钟`}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#1d202e] px-2 py-0.5 font-mono text-[11px] tabular-nums text-[#c4cbe0]"
                          >
                            <strong className="font-bold text-[#f7f8fc]">
                              {totalFocusedMinutes}m
                            </strong>
                            <span>专注</span>
                          </span>

                          <span
                            title={`当前连胜 ${effectiveDashboard.stats.current_streak} 天 · 历史最佳 ${effectiveDashboard.stats.best_streak} 天`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#ffb627]/28 bg-[#ffb627]/12 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#ffb627]"
                          >
                            <FlameStreakSvg className="h-3.5 w-3.5" />
                            <span>{effectiveDashboard.stats.current_streak}天</span>
                          </span>

                          <span
                            title={`当前等级进度 ${xpPercent}% · 总计 ${effectiveDashboard.stats.total_xp.toLocaleString()} XP`}
                            className="inline-flex items-center rounded-lg border border-[#ffb627]/28 bg-[#ffb627]/14 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#ffc44d]"
                          >
                            Lv.{effectiveDashboard.stats.level}
                          </span>

                          <span className="hidden font-mono text-[11.5px] tabular-nums text-[#98a2be] sm:inline">
                            {completedPillarsCount}/4 支柱达标
                          </span>
                        </div>
                      </div>

                      {/* Right: Desktop XP Telemetry + 4-Pillar Concentric Ring */}
                      <div className="flex shrink-0 flex-col items-center gap-1.5 sm:flex-row sm:items-center sm:gap-4">
                        <div
                          className="hidden text-right sm:block"
                          title={`战果流水 +${todayXp.lootXp} XP${
                            todayXp.focusXp > 0
                              ? ` · 番茄专注 +${todayXp.focusXp} XP`
                              : ''
                          }`}
                        >
                          <div className="text-xs font-medium text-[#98a2be]">
                            今日总 XP
                          </div>
                          <div className="mt-1 inline-flex items-center rounded-lg border border-[#ffb627]/32 bg-[#ffb627]/14 px-2.5 py-1 font-mono text-sm font-bold tabular-nums text-[#ffc44d]">
                            +{todayXp.totalTodayXp} XP
                          </div>
                          {todayXp.focusXp > 0 && (
                            <div className="mt-1 font-mono text-[10.5px] tabular-nums text-[#98a2be]">
                              战果 {todayXp.lootXp} + 专注 {todayXp.focusXp}
                            </div>
                          )}
                        </div>

                        <div
                          className="relative flex h-[86px] w-[86px] shrink-0 items-center justify-center sm:h-[108px] sm:w-[108px]"
                          aria-label={`4 大支柱达成 ${clampedProgress}%`}
                          title={`4 大支柱达成 ${clampedProgress}%（${completedPillarsCount}/4 支柱达标）`}
                        >
                          <svg
                            viewBox="0 0 112 112"
                            className="h-full w-full -rotate-90"
                            aria-hidden="true"
                          >
                            {CONCENTRIC_RINGS.map((ring) => {
                              const circumference = 2 * Math.PI * ring.radius;
                              const pct = barPercentByPillar[ring.pillar];
                              const offset = circumference * (1 - pct / 100);
                              return (
                                <g key={ring.pillar}>
                                  <circle
                                    cx="56"
                                    cy="56"
                                    r={ring.radius}
                                    fill="none"
                                    stroke={ring.track}
                                    strokeWidth="4.8"
                                  />
                                  {pct > 0 && (
                                    <circle
                                      cx="56"
                                      cy="56"
                                      r={ring.radius}
                                      fill="none"
                                      stroke={ring.stroke}
                                      strokeWidth="4.8"
                                      strokeLinecap="round"
                                      strokeDasharray={circumference}
                                      strokeDashoffset={offset}
                                      className="transition-[stroke-dashoffset] duration-700 ease-out"
                                    />
                                  )}
                                </g>
                              );
                            })}
                          </svg>

                          <span className="absolute flex items-baseline justify-center font-mono text-[17px] font-bold leading-none tracking-tight tabular-nums text-[#f7f8fc] sm:text-[21px]">
                            {clampedProgress}
                            <span className="ml-[1px] text-[10px] font-semibold text-[#98a2be] sm:text-[11px]">
                              %
                            </span>
                          </span>
                        </div>

                        {/* Mobile compact Mango +XX XP pill pinned under concentric ring */}
                        <span
                          title={`战果流水 +${todayXp.lootXp} XP${
                            todayXp.focusXp > 0
                              ? ` · 番茄专注 +${todayXp.focusXp} XP`
                              : ''
                          }`}
                          className="inline-flex items-center rounded-full border border-[#ffb627]/32 bg-[#ffb627]/14 px-2 py-0.5 font-mono text-[10.5px] font-bold leading-none tabular-nums text-[#ffc44d] sm:hidden"
                        >
                          +{todayXp.totalTodayXp} XP
                        </span>
                      </div>
                    </section>

                    {/* ====================================================== */}
                    {/* 2. 4-PILLAR TACTILE CARD MATRIX                        */}
                    {/* ====================================================== */}
                    <section
                      aria-label="四大支柱快切卡"
                      className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4"
                    >
                      {pillarMetrics.map(({ pillarKey, meta, prog, metric }) => {
                        const isThisTimerActive =
                          isTimerActive && pomodoro.state.pillar === pillarKey;
                        const focused = prog?.focused_minutes ?? 0;
                        const target = prog?.target_minutes ?? 60;
                        const remainingMins = Math.max(0, target - focused);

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
                            label: pillarKey === 'fitness' ? '待开练' : '未开始',
                            className:
                              'border-white/[0.08] bg-[#131621] text-[#c4cbe0]',
                            kind: 'idle',
                          };
                        }

                        return (
                          <div
                            key={pillarKey}
                            role="button"
                            tabIndex={0}
                            onMouseEnter={() => prefetchTabChunk(pillarKey)}
                            onTouchStart={() => prefetchTabChunk(pillarKey)}
                            onClick={() => handleSelectTab(pillarKey)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleSelectTab(pillarKey);
                              }
                            }}
                            className={`tactile-card group relative flex min-w-0 cursor-pointer flex-col justify-between rounded-2xl p-4 transition hover:border-white/[0.15] sm:p-5 ${
                              isThisTimerActive
                                ? 'ring-1 ring-[#ffb627]/55'
                                : ''
                            }`}
                          >
                            {/* Top Row: Custom Tactile Emblem + Pillar Label + Status Pill */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <PillarEmblemSvg
                                  pillar={pillarKey}
                                  className="h-9 w-9"
                                />
                                <div className="min-w-0">
                                  <div className="truncate text-[14px] font-bold tracking-tight text-[#f7f8fc]">
                                    {meta.label}
                                  </div>
                                </div>
                              </div>

                              <span
                                className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${statusBadge.className}`}
                              >
                                {statusBadge.kind === 'done' && (
                                  <Check className="h-3 w-3 stroke-[2.6]" />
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

                            {/* Big Tabular Metric Readout */}
                            <div className="mt-4 flex items-baseline justify-between gap-2">
                              <div className="min-w-0 truncate tabular-nums">
                                <span className="font-mono text-[30px] font-bold leading-none tracking-[-0.03em] text-[#f7f8fc] sm:text-[32px]">
                                  {metric.primaryValue}
                                </span>
                                {metric.primaryUnit && (
                                  <span className="ml-1 font-mono text-xs font-medium text-[#98a2be]">
                                    {metric.primaryUnit}
                                  </span>
                                )}
                              </div>
                              <span
                                className={`shrink-0 text-xs font-medium tabular-nums ${
                                  metric.completed
                                    ? 'text-[#3de0b6]'
                                    : 'text-[#98a2be]'
                                }`}
                              >
                                {metric.secondaryText}
                              </span>
                            </div>

                            {/* Juicy Rounded Colored Progress Bar */}
                            <div className="mt-3.5 h-2 w-full overflow-hidden rounded-full border border-white/[0.06] bg-[#131621] shadow-[inset_0_1px_2px_rgba(0,0,0,0.45)]">
                              <div
                                className={`h-full rounded-full transition-[width] duration-500 ${meta.barColor}`}
                                style={{ width: `${metric.barPercent}%` }}
                              />
                            </div>

                            {/* Footer Row: Pillar Link Cue + Tactile ▶ 专注 Button */}
                            <div className="mt-4 flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#98a2be] transition group-hover:text-[#f7f8fc]">
                                <span>进入专栏</span>
                                <ArrowUpRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                              </span>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleStartFocus(pillarKey);
                                }}
                                title={`开始${meta.shortLabel}专注计时`}
                                aria-label={`开始${meta.shortLabel}专注`}
                                className={`inline-flex min-h-[40px] h-10 shrink-0 items-center justify-center gap-1.5 rounded-[10px] px-3 text-xs font-bold sm:min-h-0 sm:h-8 sm:px-2.5 sm:text-[11.5px] ${
                                  isThisTimerActive
                                    ? 'btn-mint'
                                    : 'btn-secondary text-[#f7f8fc]'
                                }`}
                              >
                                <Play className="h-3 w-3 shrink-0 fill-current" />
                                <span>
                                  {isThisTimerActive
                                    ? '进行中'
                                    : `专注 ${workbenchPrefs.focus_defaults[pillarKey]}m`}
                                </span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </section>

                    {/* ====================================================== */}
                    {/* 3. TODAY NEXT-UP ACTION DOCK                           */}
                    {/* ====================================================== */}
                    <TodayActionDock
                      dashboard={effectiveDashboard}
                      context={sidebarContext}
                      onSelectTab={handleSelectTab}
                    />

                    {/* ====================================================== */}
                    {/* 4. REVIEW BLIND BOX RIBBON / ACTIVE CARD               */}
                    {/* ====================================================== */}
                    <ReviewBlindBox
                      sectionId="review-blind-box"
                      highlighted={blindBoxHighlighted}
                      refreshSignal={reviewsRefreshSignal}
                      onReviewed={handleReviewDone}
                      onSummaryChange={sidebarContext.applyLiveReviewSummary}
                      onUnauthorized={handleUnauthorized}
                      onOpenSettings={() => handleOpenSettings('integrations')}
                      onNotify={pushToast}
                    />

                    {/* ====================================================== */}
                    {/* 5. 2-COLUMN WORKSPACE (LOOT + 7D CURVE + 90D HEATMAP)  */}
                    {/* ====================================================== */}
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,57fr)_minmax(0,43fr)] lg:items-start lg:gap-7">
                      {/* Left Column: Today Loot Ledger + Near 7-Day Area Curve */}
                      <div className="min-w-0 space-y-6">
                        <MotivationPanel
                          dashboard={effectiveDashboard}
                          sections="loot"
                          onOpenQuickLoot={() =>
                            openCheckoutModal('fitness', { tab: 'quick_loot' })
                          }
                        />

                        <div className="hidden lg:block">
                          <MotivationPanel
                            dashboard={effectiveDashboard}
                            sections="weekly"
                            onOpenQuickLoot={() =>
                              openCheckoutModal('fitness', { tab: 'quick_loot' })
                            }
                          />
                        </div>
                      </div>

                      {/* Right Column: 90-Day Compounding Heatmap Studio Panel */}
                      <MotivationPanel
                        dashboard={effectiveDashboard}
                        sections="heatmap_studio"
                        collapsibleAnalyticsOnMobile
                        onOpenQuickLoot={() =>
                          openCheckoutModal('fitness', { tab: 'quick_loot' })
                        }
                      />
                    </div>
                  </div>
                );
              })()}

              {activeTab === 'english' && <EnglishTab {...tabCommonProps} />}
              {activeTab === 'coding' && <CodingTab {...tabCommonProps} />}
              {activeTab === 'reading' && <ReadingTab {...tabCommonProps} />}
              {activeTab === 'fitness' && <FitnessTab {...tabCommonProps} />}
            </div>
          </main>

          {/* ============================================================== */}
          {/* MOBILE CROSS-TAB FLOATING POMODORO CAPSULE (< lg)              */}
          {/* (Desktop uses the docked mini focus player inside the sidebar) */}
          {/* ============================================================== */}
          {showFloatingCapsule && (
            <MobileFloatingPomodoroCapsule
              state={pomodoro.state}
              onExpand={() => setPomodoroOpen(true)}
              onStart={() => pomodoro.start()}
              onPause={pomodoro.pause}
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
              {NAV_ITEMS.map((item) => {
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
              onClose={() => setPomodoroOpen(false)}
              onStart={pomodoro.start}
              onPause={pomodoro.pause}
              onReset={() => pomodoro.reset()}
              onChangePillar={pomodoro.setPillar}
              onChangeDuration={pomodoro.setDuration}
              onToggleMute={pomodoro.toggleMute}
              onGoToCheckout={(pillar) =>
                openCheckoutModal(pillar, {
                  tab: pillar === 'fitness' ? 'quick_loot' : 'gemini_json',
                  fromPomodoro: true,
                })
              }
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
              onLocked={() => setRequiresPin(true)}
              onResetPomodoro={() => pomodoro.reset()}
              onNotify={pushToast}
            />
          )}
        </>
      )}
    </div>
  );
}
