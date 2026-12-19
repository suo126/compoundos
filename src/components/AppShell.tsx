'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookA,
  BookOpen,
  CheckCircle2,
  Clock,
  Code2,
  Crown,
  Dumbbell,
  Flame,
  LayoutDashboard,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  Sparkles,
  Timer,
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
  type SyncStatus,
  type TabCommonProps,
  type VocabQueueRecord,
} from '@/types/compound';
import { CheckoutModal, type CheckoutTab } from './CheckoutModal';
import { MotivationPanel } from './MotivationPanel';
import { PinGate } from './PinGate';
import {
  PomodoroTimer,
  usePomodoroTimer,
  type LastSettledSession,
} from './PomodoroTimer';
import { ReviewBlindBox } from './ReviewBlindBox';
import { SettingsModal } from './SettingsModal';
import { ToastStack, type ToastItem } from './ToastStack';
import {
  CORE_PILLAR_ORDER,
  PILLAR_META,
  formatClockMs,
  formatDateHeader,
  parseGeminiCheckoutJson,
} from './ui-meta';
import { CodingTab } from './tabs/CodingTab';
import { EnglishTab } from './tabs/EnglishTab';
import { FitnessTab } from './tabs/FitnessTab';
import { ReadingTab } from './tabs/ReadingTab';

// ============================================================================
// Navigation Registry (Desktop Sidebar + Mobile 5-Slot Native Tab Bar)
// ============================================================================

interface NavItemConfig {
  id: NavTab;
  label: string;
  title: string;
  pillar?: DailyCorePillar;
  activeText: string;
  activeBg: string;
  activeBorder: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: readonly NavItemConfig[] = [
  {
    id: 'today',
    label: '今日',
    title: '今日指挥舱',
    activeText: 'text-amber-300',
    activeBg: 'bg-amber-500/12',
    activeBorder: 'border-amber-500/30',
    icon: LayoutDashboard,
  },
  {
    id: 'english',
    label: '英语',
    title: '英语实战',
    pillar: 'english',
    activeText: 'text-sky-300',
    activeBg: 'bg-sky-500/12',
    activeBorder: 'border-sky-500/30',
    icon: BookA,
  },
  {
    id: 'coding',
    label: '编程',
    title: '硬核编程',
    pillar: 'coding',
    activeText: 'text-violet-300',
    activeBg: 'bg-violet-500/12',
    activeBorder: 'border-violet-500/30',
    icon: Code2,
  },
  {
    id: 'reading',
    label: '阅读',
    title: '深度阅读',
    pillar: 'reading',
    activeText: 'text-amber-300',
    activeBg: 'bg-amber-500/12',
    activeBorder: 'border-amber-500/30',
    icon: BookOpen,
  },
  {
    id: 'fitness',
    label: '健身',
    title: '体能健身',
    pillar: 'fitness',
    activeText: 'text-emerald-300',
    activeBg: 'bg-emerald-500/12',
    activeBorder: 'border-emerald-500/30',
    icon: Dumbbell,
  },
] as const;

interface CheckoutModalState {
  open: boolean;
  initialTab: CheckoutTab;
  initialPillar: Pillar;
  initialPresetText?: string;
  fromPomodoro: boolean;
}

export function AppShell() {
  const [activeTab, setActiveTab] = useState<NavTab>('today');
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [pendingVocab, setPendingVocab] = useState<VocabQueueRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [requiresPin, setRequiresPin] = useState(false);

  const [lastSyncStatus, setLastSyncStatus] = useState<SyncStatus | null>(null);
  const [reviewsRefreshSignal, setReviewsRefreshSignal] = useState(0);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastCounterRef = useRef(0);

  const [pomodoroOpen, setPomodoroOpen] = useState(false);
  const [settingsState, setSettingsState] = useState<{
    open: boolean;
    focusEnglishUrl: boolean;
  }>({ open: false, focusEnglishUrl: false });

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
      toastCounterRef.current += 1;
      const id = `toast-${Date.now()}-${toastCounterRef.current}`;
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
    setRequiresPin(true);
  }, []);

  // ==========================================================================
  // Data Fetching (Dashboard + Pending Vocab)
  // ==========================================================================

  const fetchDashboard = useCallback(async () => {
    try {
      const res = await fetch('/api/dashboard', { cache: 'no-store' });
      if (res.status === 401) {
        setRequiresPin(true);
        setLoading(false);
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | DashboardData
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        setFetchError(
          data && !data.ok && data.error
            ? data.error
            : `仪表盘加载失败（HTTP ${res.status}）`,
        );
        setLoading(false);
        return;
      }

      setDashboard(data);
      setFetchError(null);
      setRequiresPin(false);
      setLoading(false);
    } catch {
      setFetchError('无法连接到 CompoundOS 服务，请检查网络或后端状态');
      setLoading(false);
    }
  }, []);

  const fetchPendingVocab = useCallback(async () => {
    try {
      const res = await fetch('/api/vocab/import?practiced=false&limit=20', {
        cache: 'no-store',
      });
      if (res.status === 401) {
        setRequiresPin(true);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json().catch(() => null)) as
        | GetVocabResponse
        | ApiErrorResponse
        | null;
      if (data && data.ok && Array.isArray(data.items)) {
        setPendingVocab(data.items);
      }
    } catch {
      // Non-blocking secondary fetch
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([fetchDashboard(), fetchPendingVocab()]);
  }, [fetchDashboard, fetchPendingVocab]);

  useEffect(() => {
    let cancelled = false;

    async function initLoad() {
      try {
        const [dashRes, vocabRes] = await Promise.all([
          fetch('/api/dashboard', { cache: 'no-store' }),
          fetch('/api/vocab/import?practiced=false&limit=20', {
            cache: 'no-store',
          }).catch(() => null),
        ]);

        if (cancelled) return;

        if (dashRes.status === 401 || vocabRes?.status === 401) {
          setRequiresPin(true);
          setLoading(false);
          return;
        }

        const dashData = (await dashRes.json().catch(() => null)) as
          | DashboardData
          | ApiErrorResponse
          | null;

        if (cancelled) return;

        if (!dashRes.ok || !dashData || !dashData.ok) {
          setFetchError(
            dashData && !dashData.ok && dashData.error
              ? dashData.error
              : `仪表盘加载失败（HTTP ${dashRes.status}）`,
          );
          setLoading(false);
          return;
        }

        setDashboard(dashData);
        setFetchError(null);
        setRequiresPin(false);
        setLoading(false);

        if (vocabRes && vocabRes.ok) {
          const vocabData = (await vocabRes.json().catch(() => null)) as
            | GetVocabResponse
            | ApiErrorResponse
            | null;
          if (!cancelled && vocabData && vocabData.ok && Array.isArray(vocabData.items)) {
            setPendingVocab(vocabData.items);
          }
        }
      } catch {
        if (!cancelled) {
          setFetchError('无法连接到 CompoundOS 服务，请检查网络或后端状态');
          setLoading(false);
        }
      }
    }

    void initLoad();
    return () => {
      cancelled = true;
    };
  }, []);

  // ==========================================================================
  // Top-Level Persistent Pomodoro State (Never Interrupted Across Tabs)
  // ==========================================================================

  const handlePomodoroSettled = useCallback(
    (result: LastSettledSession) => {
      void fetchDashboard();
      setPomodoroOpen(true);
      pushToast({
        message: `完成 ${result.durationMinutes}m「${PILLAR_META[result.pillar].shortLabel}」专注！`,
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
      const effectiveMinutes =
        typeof minutes === 'number' && Number.isFinite(minutes) && minutes > 0
          ? Math.min(240, Math.round(minutes))
          : undefined;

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
    [pomodoro, pushToast],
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
    },
    [],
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
      await fetchDashboard();
      pushToast({
        message:
          action === 'remembered'
            ? '旧知巩固成功，复习间隔已推进！'
            : '已标记为模糊，明天盲盒再次抽检',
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
    pushToast({ message: '指挥舱已解锁，欢迎回来', tone: 'success' });
  }, [pushToast, refreshAll]);

  // ==========================================================================
  // Derived Telemetry
  // ==========================================================================

  const currentTargets: DailyTargets = useMemo(() => {
    if (!dashboard) return DEFAULT_DAILY_TARGETS;
    return {
      english:
        dashboard.pillars.english?.target_minutes ?? DEFAULT_DAILY_TARGETS.english,
      coding:
        dashboard.pillars.coding?.target_minutes ?? DEFAULT_DAILY_TARGETS.coding,
      reading:
        dashboard.pillars.reading?.target_minutes ?? DEFAULT_DAILY_TARGETS.reading,
      fitness:
        dashboard.pillars.fitness?.target_minutes ?? DEFAULT_DAILY_TARGETS.fitness,
    };
  }, [dashboard]);

  const tabCommonProps: TabCommonProps = useMemo(
    () => ({
      dashboard,
      onRefresh: refreshAll,
      onStartFocus: handleStartFocus,
      onOpenCheckout: handleTabOpenCheckout,
      onToast: handleTabToast,
    }),
    [
      dashboard,
      refreshAll,
      handleStartFocus,
      handleTabOpenCheckout,
      handleTabToast,
    ],
  );

  const clampedProgress = dashboard
    ? Math.max(0, Math.min(100, Math.round(dashboard.overall_progress_percent)))
    : 0;
  const isPerfect = clampedProgress >= 100;

  const totalFocusedMinutes = dashboard
    ? CORE_PILLAR_ORDER.reduce(
        (acc, key) => acc + (dashboard.pillars[key]?.focused_minutes ?? 0),
        0,
      )
    : 0;
  const totalTargetMinutes = dashboard
    ? CORE_PILLAR_ORDER.reduce(
        (acc, key) => acc + (dashboard.pillars[key]?.target_minutes ?? 60),
        0,
      )
    : 240;
  const completedPillarsCount = dashboard
    ? CORE_PILLAR_ORDER.filter((key) => dashboard.pillars[key]?.completed).length
    : 0;

  const xpPercent =
    dashboard && dashboard.stats.next_level_xp > 0
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round(
              (dashboard.stats.current_level_xp /
                dashboard.stats.next_level_xp) *
                100,
            ),
          ),
        )
      : 0;

  const syncHasError = lastSyncStatus
    ? Object.values(lastSyncStatus).some((ch) => ch.status === 'error')
    : false;
  const syncHasOk = lastSyncStatus
    ? Object.values(lastSyncStatus).some((ch) => ch.status === 'ok')
    : false;

  const dateHeader = formatDateHeader(
    dashboard?.date ?? new Date().toISOString().slice(0, 10),
  );

  const isTimerActive =
    pomodoro.state.status === 'running' || pomodoro.state.status === 'paused';
  const showFloatingCapsule =
    isTimerActive || pomodoro.state.status === 'completed';

  const activeNavMeta =
    NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  const defaultCheckoutPillar: Pillar =
    activeTab === 'today' ? 'english' : activeTab;

  const handleSelectTab = useCallback(
    (tab: NavTab) => {
      setActiveTab(tab);
      if (tab === 'today') {
        void fetchDashboard();
      }
      if (typeof window !== 'undefined' && window.scrollY > 0) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    },
    [fetchDashboard],
  );

  const shellStyle = useMemo(
    () =>
      ({
        '--floating-capsule-offset': showFloatingCapsule ? '72px' : '0px',
        '--desktop-capsule-offset': showFloatingCapsule ? '84px' : '0px',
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
        <div className="mx-auto max-w-[1280px] space-y-5 px-4 py-6 sm:px-6 lg:pl-[244px] lg:pr-8">
          <div className="h-20 animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/60" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-32 animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50"
              />
            ))}
          </div>
          <div className="h-56 animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50" />
        </div>
      )}

      {/* Error Fallback */}
      {!loading && !dashboard && !requiresPin && fetchError && (
        <div className="flex min-h-screen items-center justify-center px-4">
          <div className="surface-elevated w-full max-w-md rounded-2xl border border-zinc-800 p-6 text-center">
            <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h1 className="text-base font-semibold text-zinc-100">
              指挥舱初始化受阻
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
              {fetchError}
            </p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void refreshAll();
              }}
              className="mt-5 inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>重新加载</span>
            </button>
          </div>
        </div>
      )}

      {/* Main V2.0 Shell */}
      {dashboard && (
        <>
          {/* ============================================================== */}
          {/* DESKTOP LEFT FIXED SIDEBAR (220px, lg+)                        */}
          {/* ============================================================== */}
          <aside
            aria-label="主导航侧边栏"
            className="fixed inset-y-0 left-0 z-30 hidden w-[220px] flex-col border-r border-zinc-800/80 bg-zinc-950/92 backdrop-blur-xl lg:flex"
          >
            {/* Brand */}
            <div className="flex items-center gap-2.5 border-b border-zinc-800/70 px-4 py-4">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-gradient-to-br from-amber-500/20 via-amber-500/5 to-emerald-500/10 text-amber-400">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-semibold tracking-tight text-zinc-100">
                    CompoundOS
                  </span>
                  <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1 py-0.5 font-mono text-[9px] font-semibold text-amber-300">
                    V2
                  </span>
                </div>
                <p className="truncate font-mono text-[10px] text-zinc-500">
                  {dateHeader.monthDay} · {dateHeader.weekday}
                </p>
              </div>
            </div>

            {/* 5 Navigation Tabs */}
            <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
              <p className="mb-2 px-2 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                Workspace
              </p>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const pillarProgress = item.pillar
                  ? dashboard.pillars[item.pillar]
                  : null;
                const isCompleted = Boolean(pillarProgress?.completed);

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`group flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition ${
                      isActive
                        ? `${item.activeBorder} ${item.activeBg} ${item.activeText}`
                        : 'border-transparent text-zinc-400 hover:bg-zinc-900/80 hover:text-zinc-100'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </span>

                    {item.id === 'today' ? (
                      <span
                        className={`font-mono text-[10px] font-semibold tabular-nums ${
                          isPerfect ? 'text-amber-300' : 'text-zinc-500'
                        }`}
                      >
                        {clampedProgress}%
                      </span>
                    ) : pillarProgress ? (
                      isCompleted ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      ) : (
                        <span className="font-mono text-[10px] tabular-nums text-zinc-500">
                          {pillarProgress.focused_minutes}m
                        </span>
                      )
                    ) : null}
                  </button>
                );
              })}

              {/* Quick Actions in Sidebar */}
              <div className="space-y-2 border-t border-zinc-800/70 pt-4">
                <button
                  type="button"
                  onClick={() => openCheckoutModal(defaultCheckoutPillar)}
                  className="flex h-9 w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.98]"
                >
                  <Plus className="h-3.5 w-3.5 stroke-[2.6]" />
                  <span>结账 / 快记</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPomodoroOpen(true)}
                  className={`flex h-9 w-full items-center justify-between rounded-xl border px-3 text-xs font-medium transition ${
                    isTimerActive
                      ? 'border-amber-500/40 bg-amber-500/12 text-amber-200'
                      : 'border-zinc-800 bg-zinc-900/75 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Timer className="h-3.5 w-3.5 text-amber-400" />
                    <span>
                      {isTimerActive
                        ? PILLAR_META[pomodoro.state.pillar].shortLabel
                        : '番茄钟'}
                    </span>
                  </span>
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-amber-300">
                    {isTimerActive
                      ? formatClockMs(pomodoro.state.remainingMs)
                      : `${pomodoro.state.durationMinutes}m`}
                  </span>
                </button>
              </div>
            </nav>

            {/* Sidebar Bottom: Level / Streak Status + Settings */}
            <div className="border-t border-zinc-800/80 p-3">
              <div className="rounded-xl bg-zinc-900/75 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-md bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300 ring-1 ring-inset ring-amber-400/25">
                    LV.{dashboard.stats.level}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-zinc-300">
                    {dashboard.stats.total_xp.toLocaleString()} XP
                  </span>
                </div>

                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300 transition-all duration-500"
                    style={{ width: `${xpPercent}%` }}
                  />
                </div>

                <div className="mt-2 flex items-center justify-between text-[11px]">
                  <div
                    title={`当前连胜 ${dashboard.stats.current_streak} 天 · 最佳 ${dashboard.stats.best_streak} 天 · 护盾 ${dashboard.stats.shield_remaining}`}
                    className="flex items-center gap-1.5 font-mono tabular-nums text-zinc-300"
                  >
                    <Flame
                      className={`h-3.5 w-3.5 ${
                        dashboard.stats.current_streak > 0
                          ? 'fill-amber-400/30 text-amber-400'
                          : 'text-zinc-500'
                      }`}
                    />
                    <span>{dashboard.stats.current_streak}天</span>
                    <span className="text-zinc-700">·</span>
                    <Shield
                      className={`h-3 w-3 ${
                        dashboard.stats.shield_active
                          ? 'fill-emerald-400/20 text-emerald-400'
                          : 'text-zinc-600'
                      }`}
                    />
                    <span className="text-zinc-400">
                      {dashboard.stats.shield_remaining}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setSettingsState({ open: true, focusEnglishUrl: false })
                    }
                    aria-label="打开设置"
                    title="系统设置与同步状态"
                    className="relative flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    {(syncHasError || syncHasOk) && (
                      <span
                        className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${
                          syncHasError ? 'bg-rose-400' : 'bg-emerald-400'
                        }`}
                      />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </aside>

          {/* ============================================================== */}
          {/* MOBILE ULTRA-MINIMAL STICKY TOP BAR (< lg)                     */}
          {/* ============================================================== */}
          <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/88 pt-safe backdrop-blur-xl lg:hidden">
            <div className="flex h-13 items-center justify-between gap-2 px-3.5">
              {/* Left: Active Tab Title + Today Progress Pill */}
              <div className="flex min-w-0 items-center gap-2">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/12 text-amber-400">
                  <Sparkles className="h-3.5 w-3.5" />
                </div>
                <span className="truncate text-sm font-semibold tracking-tight text-zinc-100">
                  {activeTab === 'today' ? 'CompoundOS' : activeNavMeta.title}
                </span>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                    isPerfect
                      ? 'border-amber-400/45 bg-amber-500/15 text-amber-300'
                      : 'border-zinc-800 bg-zinc-900 text-zinc-300'
                  }`}
                >
                  {isPerfect && <Crown className="h-3 w-3 text-amber-400" />}
                  {clampedProgress}%
                </span>
              </div>

              {/* Right: Quick + Checkout & Settings Icon */}
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openCheckoutModal(defaultCheckoutPillar)}
                  className="inline-flex h-8 items-center gap-1 rounded-xl bg-amber-500 px-2.5 text-xs font-bold text-zinc-950 transition hover:bg-amber-400 active:scale-95"
                >
                  <Plus className="h-3.5 w-3.5 stroke-[2.6]" />
                  <span>结账</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setSettingsState({ open: true, focusEnglishUrl: false })
                  }
                  aria-label="打开设置"
                  className="relative flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 text-zinc-400 transition active:scale-95"
                >
                  <Settings className="h-4 w-4" />
                  {(syncHasError || syncHasOk) && (
                    <span
                      className={`absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full ${
                        syncHasError ? 'bg-rose-400' : 'bg-emerald-400'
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
          <main className="pb-28 pb-mobile-shell min-h-[calc(100vh-52px)] w-full lg:min-h-screen lg:pb-12 lg:pl-[220px]">
            <div className="mx-auto max-w-[1280px] px-3.5 py-4 sm:px-6 lg:px-8 lg:py-6">
              {activeTab === 'today' && (
                <div className="space-y-4 lg:space-y-5">
                  {/* Slim Today Progress Bar Header Card */}
                  <section className="surface-card rounded-2xl border border-zinc-800/90 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <h1 className="text-sm font-semibold text-zinc-100 sm:text-base">
                          今日复利进度
                        </h1>
                        <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                          {completedPillarsCount}/4 支柱亮灯
                        </span>
                        {isPerfect && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                            <Crown className="h-3 w-3 text-amber-400" />
                            全满贯
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2.5">
                        {/* Mobile Compact Level & Streak */}
                        <div className="flex items-center gap-1.5 font-mono text-[11px] lg:hidden">
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                            LV.{dashboard.stats.level}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-zinc-300">
                            <Flame className="h-3 w-3 text-amber-400" />
                            {dashboard.stats.current_streak}d
                          </span>
                        </div>

                        <div className="hidden items-center gap-1 font-mono text-xs tabular-nums text-zinc-400 sm:flex">
                          <Clock className="h-3.5 w-3.5 text-emerald-400" />
                          <span className="font-semibold text-zinc-100">
                            {totalFocusedMinutes}
                          </span>
                          <span>/{totalTargetMinutes}m</span>
                        </div>

                        <span
                          className={`font-mono text-base font-bold tabular-nums ${
                            isPerfect ? 'text-amber-300' : 'text-zinc-100'
                          }`}
                        >
                          {clampedProgress}%
                        </span>
                      </div>
                    </div>

                    <div
                      className={`relative mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-zinc-900 ${
                        isPerfect ? 'ring-1 ring-amber-400/50' : ''
                      }`}
                    >
                      <div
                        className={`relative h-full rounded-full transition-all duration-700 ease-out ${
                          isPerfect
                            ? 'progress-shimmer bg-gradient-to-r from-emerald-400 to-amber-400'
                            : 'bg-amber-400'
                        }`}
                        style={{ width: `${clampedProgress}%` }}
                      />
                    </div>
                  </section>

                  {/* Today Main 2-Column Cockpit */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,62fr)_minmax(0,38fr)] lg:items-start lg:gap-5">
                    {/* Left Column: 4 Pillar Status Quick-Switch Cards + 3-Min Blind Box */}
                    <div className="min-w-0 space-y-4 lg:space-y-5">
                      <section aria-label="四大支柱快切卡">
                        <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                          {CORE_PILLAR_ORDER.map((pillarKey) => {
                            const meta = PILLAR_META[pillarKey];
                            const prog = dashboard.pillars[pillarKey];
                            const focused = prog?.focused_minutes ?? 0;
                            const target = prog?.target_minutes ?? 60;
                            const pct = Math.max(
                              0,
                              Math.min(100, Math.round(prog?.completion_percent ?? 0)),
                            );
                            const completed = Boolean(prog?.completed);
                            const logsCount = prog?.logs_count ?? 0;
                            const isThisTimerActive =
                              isTimerActive && pomodoro.state.pillar === pillarKey;

                            return (
                              <div
                                key={pillarKey}
                                role="button"
                                tabIndex={0}
                                onClick={() => handleSelectTab(pillarKey)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    handleSelectTab(pillarKey);
                                  }
                                }}
                                className={`surface-card group relative min-w-0 cursor-pointer rounded-2xl border p-3.5 transition hover:border-zinc-700 active:scale-[0.99] sm:p-4 ${
                                  completed
                                    ? 'border-emerald-500/40 bg-emerald-500/[0.04]'
                                    : isThisTimerActive
                                      ? `${meta.accentBorder} ring-1 ${meta.ringColor}`
                                      : 'border-zinc-800/85'
                                }`}
                              >
                                {/* Top row: Pillar Name + Status Light */}
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <span
                                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                                        completed
                                          ? 'bg-emerald-400'
                                          : meta.dotColor
                                      }`}
                                    />
                                    <span className="truncate text-sm font-semibold text-zinc-100">
                                      {meta.shortLabel}
                                    </span>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1">
                                    {completed ? (
                                      <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                        <CheckCircle2 className="h-3 w-3" />
                                        <span className="sm:hidden">已亮</span>
                                        <span className="hidden sm:inline">已点亮</span>
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleStartFocus(pillarKey);
                                        }}
                                        title={`开始${meta.shortLabel}专注`}
                                        className="flex h-6 w-6 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/90 text-zinc-400 transition hover:border-amber-500/40 hover:text-amber-300"
                                      >
                                        <Play className="h-3 w-3 fill-current" />
                                      </button>
                                    )}
                                    <ArrowUpRight className="h-3.5 w-3.5 text-zinc-600 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-zinc-300" />
                                  </div>
                                </div>

                                {/* Middle telemetry */}
                                <div className="mt-3 flex items-baseline justify-between gap-1 font-mono">
                                  <span className="text-base font-bold tabular-nums text-zinc-100">
                                    {focused}
                                    <span className="ml-0.5 text-[11px] font-normal text-zinc-500">
                                      /{target}
                                      {meta.targetSuffix}
                                    </span>
                                  </span>
                                  <span
                                    className={`text-[10px] ${
                                      logsCount > 0
                                        ? 'font-medium text-emerald-300'
                                        : 'text-zinc-500'
                                    }`}
                                  >
                                    {logsCount} 战果
                                  </span>
                                </div>

                                {/* Mini Progress Bar */}
                                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800/90">
                                  <div
                                    className={`h-full rounded-full transition-all duration-500 ${
                                      completed ? 'bg-emerald-400' : meta.barColor
                                    }`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>

                      {/* 3-Min Old Knowledge Blind Box */}
                      <ReviewBlindBox
                        refreshSignal={reviewsRefreshSignal}
                        onReviewed={handleReviewDone}
                        onUnauthorized={handleUnauthorized}
                        onNotify={pushToast}
                      />
                    </div>

                    {/* Right Column: Today Loot Receipt + (Desktop Expanded / Mobile Collapsible) 90d Heatmap */}
                    <MotivationPanel
                      dashboard={dashboard}
                      collapsibleAnalyticsOnMobile
                      onOpenQuickLoot={() =>
                        openCheckoutModal('fitness', { tab: 'quick_loot' })
                      }
                    />
                  </div>
                </div>
              )}

              {activeTab === 'english' && <EnglishTab {...tabCommonProps} />}
              {activeTab === 'coding' && <CodingTab {...tabCommonProps} />}
              {activeTab === 'reading' && <ReadingTab {...tabCommonProps} />}
              {activeTab === 'fitness' && <FitnessTab {...tabCommonProps} />}
            </div>
          </main>

          {/* ============================================================== */}
          {/* CROSS-TAB FLOATING POMODORO CAPSULE                            */}
          {/* Mobile: exactly 12px above bottom nav bar                      */}
          {/* Desktop: bottom-right corner                                   */}
          {/* ============================================================== */}
          {showFloatingCapsule && (
            <div className="mobile-floating-capsule pointer-events-none fixed inset-x-0 z-40 px-3 lg:inset-x-auto lg:bottom-6 lg:right-6 lg:px-0">
              <div className="pointer-events-auto mx-auto flex max-w-sm items-center justify-between gap-2 rounded-2xl border border-amber-500/35 bg-zinc-950/95 px-3 py-2 shadow-xl shadow-black/75 backdrop-blur-xl lg:min-w-[248px]">
                <button
                  type="button"
                  onClick={() => setPomodoroOpen(true)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <span className="relative flex h-2.5 w-2.5 shrink-0">
                    {pomodoro.state.status === 'running' && (
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
                    )}
                    <span
                      className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                        pomodoro.state.status === 'completed'
                          ? 'bg-emerald-400'
                          : pomodoro.state.status === 'running'
                            ? 'bg-amber-400'
                            : 'bg-zinc-400'
                      }`}
                    />
                  </span>

                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-zinc-100">
                      {PILLAR_META[pomodoro.state.pillar].shortLabel}
                      {pomodoro.state.status === 'completed'
                        ? '专注已完成'
                        : pomodoro.state.status === 'paused'
                          ? '专注已暂停'
                          : '专注进行中'}
                    </p>
                    <p className="truncate font-mono text-[10px] text-zinc-400">
                      跨栏目不中断 · 点击展开
                    </p>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPomodoroOpen(true)}
                    className="font-mono text-sm font-bold tabular-nums text-amber-300"
                  >
                    {pomodoro.state.status === 'completed'
                      ? 'DONE'
                      : formatClockMs(pomodoro.state.remainingMs)}
                  </button>

                  {pomodoro.state.status !== 'completed' && (
                    <button
                      type="button"
                      onClick={() =>
                        pomodoro.state.status === 'running'
                          ? pomodoro.pause()
                          : pomodoro.start()
                      }
                      aria-label={
                        pomodoro.state.status === 'running'
                          ? '暂停番茄钟'
                          : '继续番茄钟'
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-500/35 bg-amber-500/15 text-amber-300 transition hover:bg-amber-500/25 active:scale-95"
                    >
                      {pomodoro.state.status === 'running' ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5 fill-amber-300" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* MOBILE FIXED 5-SLOT NATIVE BOTTOM NAVIGATION BAR (< lg)        */}
          {/* ============================================================== */}
          <nav
            aria-label="底部栏目导航"
            className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800/90 bg-zinc-950/95 backdrop-blur-xl lg:hidden"
          >
            <div className="grid h-[var(--mobile-tabbar-height)] grid-cols-5 items-center px-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                const isDone = item.pillar
                  ? Boolean(dashboard.pillars[item.pillar]?.completed)
                  : isPerfect;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`relative flex h-full touch-manipulation flex-col items-center justify-center gap-1 rounded-xl transition active:scale-95 ${
                      isActive ? item.activeText : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    <span
                      className={`relative flex h-7 w-11 items-center justify-center rounded-full transition ${
                        isActive ? item.activeBg : ''
                      }`}
                    >
                      <Icon className="h-[19px] w-[19px]" />
                      {isDone && (
                        <span className="absolute right-2 top-1 h-1.5 w-1.5 rounded-full bg-emerald-400 ring-2 ring-zinc-950" />
                      )}
                    </span>
                    <span className="text-[10px] font-semibold leading-none">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* ============================================================== */}
          {/* MODALS (V1.0 Pomodoro / Checkout / Settings Preserved Intact)  */}
          {/* ============================================================== */}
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
              onUnauthorized={handleUnauthorized}
              onNotify={pushToast}
            />
          )}

          {settingsState.open && (
            <SettingsModal
              open={settingsState.open}
              focusEnglishUrl={settingsState.focusEnglishUrl}
              initialEnglishUrl={dashboard.english_site_url}
              initialTargets={currentTargets}
              lastSyncStatus={lastSyncStatus}
              onClose={() =>
                setSettingsState({ open: false, focusEnglishUrl: false })
              }
              onSettingsSaved={fetchDashboard}
              onUnauthorized={handleUnauthorized}
              onNotify={pushToast}
            />
          )}
        </>
      )}
    </div>
  );
}
