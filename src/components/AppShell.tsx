'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
} from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookA,
  BookOpen,
  Check,
  Code2,
  Dumbbell,
  Flame,
  LayoutDashboard,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Shield,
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
  getPillarMetricDisplay,
  getSidebarPillarStatText,
  getTodaySGT,
  getTodayXpSummary,
  parseGeminiCheckoutJson,
  primeAudioContext,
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
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: readonly NavItemConfig[] = [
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

  const [toasts, setToasts] = useState<ToastItem[]>([]);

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
  const todayXp = useMemo(
    () =>
      dashboard
        ? getTodayXpSummary(dashboard)
        : { lootXp: 0, focusXp: 0, totalTodayXp: 0 },
    [dashboard],
  );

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

  const dateHeader = formatDateHeader(dashboard?.date ?? getTodaySGT());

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
        <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-8 sm:px-8 lg:pl-[268px] lg:pr-10">
          <div className="h-20 animate-pulse rounded-2xl bg-white/[0.04]" />
          <div className="h-32 animate-pulse rounded-2xl bg-white/[0.04]" />
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,58fr)_minmax(0,42fr)]">
            <div className="h-64 animate-pulse rounded-2xl bg-white/[0.03]" />
            <div className="h-64 animate-pulse rounded-2xl bg-white/[0.04]" />
          </div>
        </div>
      )}

      {/* Error Fallback */}
      {!loading && !dashboard && !requiresPin && fetchError && (
        <div className="flex min-h-screen items-center justify-center px-4">
          <div className="surface-elevated w-full max-w-sm rounded-2xl p-6 text-center">
            <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#f87171]/12 text-[#f87171]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h1 className="text-sm font-semibold text-[#f2f3f5]">
              工作台初始化受阻
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-[#9aa0ad]">
              {fetchError}
            </p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void refreshAll();
              }}
              className="btn-primary mt-5 inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-semibold transition active:scale-[0.98]"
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
          {/* DESKTOP LEFT FIXED SIDEBAR (236px, lg+)                        */}
          {/* ============================================================== */}
          <aside
            aria-label="主导航侧边栏"
            className="fixed inset-y-0 left-0 z-30 hidden w-[236px] flex-col border-r border-white/[0.07] bg-[#0f1014] lg:flex"
          >
            {/* Brand Lockup */}
            <div className="px-4 pb-3 pt-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/[0.14] bg-[#f2f3f5] text-[#0d0e11] shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
                  >
                    <svg
                      viewBox="0 0 16 16"
                      className="h-3.5 w-3.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.85"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M8 2.2 13.4 5.3 8 8.4 2.6 5.3 8 2.2Z" />
                      <path d="M2.6 8.3 8 11.4 13.4 8.3" opacity="0.72" />
                      <path d="M2.6 11.1 8 14.2 13.4 11.1" opacity="0.42" />
                    </svg>
                  </span>
                  <span className="text-[14px] font-semibold tracking-tight text-[#f2f3f5]">
                    CompoundOS
                  </span>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-[#8e95a2]">
                  {dateHeader.monthDay}
                </span>
              </div>
            </div>

            {/* Raycast-Style Quick Command Trigger */}
            <div className="px-3 pb-2 pt-1">
              <button
                type="button"
                onClick={() => openCheckoutModal(defaultCheckoutPillar)}
                title="打开结账与快记弹窗 (⌘K)"
                className="btn-secondary flex h-9 w-full items-center justify-between gap-2 rounded-lg px-2.5 text-xs font-medium transition active:scale-[0.98]"
              >
                <span className="flex items-center gap-2">
                  <Plus className="h-3.5 w-3.5 stroke-[2.2] text-[#e5b15c]" />
                  <span>结账 / 快记</span>
                </span>
                <kbd className="rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] leading-none text-[#9aa0ad]">
                  ⌘K
                </kbd>
              </button>
            </div>

            {/* Navigation */}
            <nav className="flex-1 overflow-y-auto px-3 py-2">
              <div className="space-y-0.5">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  const pillarProgress = item.pillar
                    ? dashboard.pillars[item.pillar]
                    : null;
                  const isCompleted = Boolean(pillarProgress?.completed);
                  const pillarMeta = item.pillar ? PILLAR_META[item.pillar] : null;
                  const sidebarStat = item.pillar
                    ? getSidebarPillarStatText(
                        item.pillar,
                        pillarProgress ?? undefined,
                        dashboard.today_loot,
                      )
                    : null;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectTab(item.id)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`group flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors ${
                        isActive
                          ? 'bg-white/[0.08] font-medium text-[#f2f3f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                          : 'text-[#9aa0ad] hover:bg-white/[0.04] hover:text-[#f2f3f5]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            isActive
                              ? 'text-[#f2f3f5]'
                              : 'text-[#8e95a2] group-hover:text-[#bcc2ce]'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                        {pillarMeta && (
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${pillarMeta.dotColor} ${
                              isActive ? 'opacity-100' : 'opacity-70'
                            }`}
                          />
                        )}
                      </span>

                      {item.id === 'today' ? (
                        <span
                          title={`4 大支柱达成 ${clampedProgress}%`}
                          className={`font-mono text-[11px] font-medium tabular-nums ${
                            isPerfect
                              ? 'text-[#34d399]'
                              : isActive
                                ? 'text-[#e5b15c]'
                                : 'text-[#8e95a2]'
                          }`}
                        >
                          {clampedProgress}%
                        </span>
                      ) : isCompleted && sidebarStat ? (
                        <span
                          title={`今日已达标 · ${sidebarStat}`}
                          className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] tabular-nums text-[#9aa0ad]"
                        >
                          <span>{sidebarStat}</span>
                          <Check className="h-3.5 w-3.5 shrink-0 text-[#34d399]" />
                        </span>
                      ) : sidebarStat ? (
                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#8e95a2]">
                          {sidebarStat}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {/* Focus Timer Compact Row */}
              <div className="mt-4 border-t border-white/[0.07] pt-3">
                <button
                  type="button"
                  onClick={() => setPomodoroOpen(true)}
                  title="打开全局专注番茄钟"
                  className={`flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-xs font-medium transition ${
                    isTimerActive
                      ? 'border border-[#d99b43]/35 bg-[#d99b43]/12 text-[#f7dca8]'
                      : 'text-[#9aa0ad] hover:bg-white/[0.04] hover:text-[#f2f3f5]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Timer
                      className={`h-3.5 w-3.5 ${
                        isTimerActive ? 'text-[#e5b15c]' : 'text-[#8e95a2]'
                      }`}
                    />
                    <span>
                      {isTimerActive
                        ? PILLAR_META[pomodoro.state.pillar].shortLabel
                        : '番茄钟'}
                    </span>
                  </span>
                  <span
                    className={`font-mono tabular-nums ${
                      isTimerActive
                        ? 'font-semibold text-[#f7dca8]'
                        : 'text-[#8e95a2]'
                    }`}
                  >
                    {isTimerActive
                      ? formatClockMs(pomodoro.state.remainingMs)
                      : `${pomodoro.state.durationMinutes}m`}
                  </span>
                </button>
              </div>
            </nav>

            {/* Unboxed Rail Footer: Level / Today & Total XP / Streak + Settings */}
            <div className="border-t border-white/[0.07] px-4 py-3.5">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold tabular-nums text-[#f2f3f5]">
                  Lv.{dashboard.stats.level}
                </span>
                <span
                  title={`今日总 XP（战果 +${todayXp.lootXp}${
                    todayXp.focusXp > 0 ? ` + 专注 +${todayXp.focusXp}` : ''
                  }）`}
                  className="font-mono text-[11px] font-medium tabular-nums text-[#e5b15c]"
                >
                  今日 +{todayXp.totalTodayXp} XP
                </span>
              </div>

              <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className="progress-fill h-full rounded-full transition-all duration-500"
                  style={{ width: `${xpPercent}%` }}
                />
              </div>

              <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-[#8e95a2]">
                <span>累计 {dashboard.stats.total_xp.toLocaleString()} XP</span>
                <span>{xpPercent}%</span>
              </div>

              <div className="mt-2.5 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px]">
                <div
                  title={`当前连胜 ${dashboard.stats.current_streak} 天 · 最佳 ${dashboard.stats.best_streak} 天 · 护盾 ${dashboard.stats.shield_remaining}`}
                  className="flex items-center gap-2.5 tabular-nums text-[#9aa0ad]"
                >
                  <span className="inline-flex items-center gap-1">
                    <Flame
                      className={`h-3.5 w-3.5 ${
                        dashboard.stats.current_streak > 0
                          ? 'text-[#e5b15c]'
                          : 'text-[#8e95a2]'
                      }`}
                    />
                    <span className="text-[#e6e8ec]">
                      {dashboard.stats.current_streak}天
                    </span>
                  </span>
                  <span className="inline-flex items-center gap-0.5 text-[#8e95a2]">
                    <Shield className="h-3 w-3" />
                    <span>{dashboard.stats.shield_remaining}</span>
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setSettingsState({ open: true, focusEnglishUrl: false })
                  }
                  aria-label="打开设置与同步状态"
                  title="系统设置与外部同步状态"
                  className="btn-tertiary relative inline-flex h-7 items-center gap-1 px-2 text-[11px] font-medium transition"
                >
                  <Settings className="h-3.5 w-3.5" />
                  <span>设置</span>
                  {(syncHasError || syncHasOk) && (
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        syncHasError ? 'bg-[#f87171]' : 'bg-[#34d399]'
                      }`}
                    />
                  )}
                </button>
              </div>
            </div>
          </aside>

          {/* ============================================================== */}
          {/* MOBILE MINIMAL STICKY TOP BAR (< lg)                           */}
          {/* ============================================================== */}
          <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#0b0c0e]/92 pt-safe backdrop-blur-md lg:hidden">
            <div className="flex h-14 items-center justify-between gap-2 px-4">
              {/* Left: Brand / Tab Title + Progress */}
              <div className="flex min-w-0 items-center gap-2">
                {activeTab === 'today' && (
                  <span
                    aria-hidden="true"
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#f2f3f5] text-[#0d0e11]"
                  >
                    <svg
                      viewBox="0 0 16 16"
                      className="h-3 w-3"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M8 2.2 13.4 5.3 8 8.4 2.6 5.3 8 2.2Z" />
                      <path d="M2.6 8.6 8 11.7 13.4 8.6" opacity="0.7" />
                    </svg>
                  </span>
                )}
                <span className="truncate text-[15px] font-semibold tracking-tight text-[#f2f3f5]">
                  {activeTab === 'today' ? 'CompoundOS' : activeNavMeta.title}
                </span>
                <span
                  title={`4 大支柱达成 ${clampedProgress}%`}
                  className={`shrink-0 rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[11px] font-medium tabular-nums ${
                    isPerfect ? 'text-[#34d399]' : 'text-[#e5b15c]'
                  }`}
                >
                  {clampedProgress}%
                </span>
              </div>

              {/* Right: Restrained Checkout & Settings */}
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openCheckoutModal(defaultCheckoutPillar)}
                  title="打开结账与快记"
                  className="btn-secondary inline-flex h-10 items-center gap-1 rounded-lg px-3 text-xs font-medium transition active:scale-95"
                >
                  <Plus className="h-3.5 w-3.5 stroke-[2.2] text-[#e5b15c]" />
                  <span>结账</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setSettingsState({ open: true, focusEnglishUrl: false })
                  }
                  aria-label="打开设置与同步状态"
                  title="系统设置与同步状态"
                  className="btn-secondary relative flex h-10 w-10 items-center justify-center rounded-lg text-[#9aa0ad] transition hover:text-[#f2f3f5] active:scale-95"
                >
                  <Settings className="h-4 w-4" />
                  {(syncHasError || syncHasOk) && (
                    <span
                      className={`absolute right-2 top-2 h-1.5 w-1.5 rounded-full ${
                        syncHasError ? 'bg-[#f87171]' : 'bg-[#34d399]'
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
          <main className="pb-24 pb-mobile-shell min-h-[calc(100vh-48px)] w-full lg:min-h-screen lg:pb-12 lg:pl-[236px]">
            <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-7 lg:px-10 lg:py-8 xl:px-12">
              {activeTab === 'today' && (() => {
                const ringRadius = 29;
                const ringCircumference = 2 * Math.PI * ringRadius;
                const ringOffset =
                  ringCircumference * (1 - clampedProgress / 100);

                return (
                  <div className="space-y-6 lg:space-y-7">
                    {/* ====================================================== */}
                    {/* 1. OPEN EDITORIAL HERO WITH SCULPTED PRECISION RING    */}
                    {/* ====================================================== */}
                    <section className="flex flex-wrap items-center justify-between gap-4 pb-1">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#9aa0ad]">
                          <span className="font-mono tabular-nums">
                            {dateHeader.weekday} · {dateHeader.monthDay}
                          </span>
                          <span className="text-white/20">·</span>
                          <span
                            title={`四支柱参考总目标 ${totalTargetMinutes} 分钟`}
                            className="font-mono tabular-nums text-[#bcc2ce]"
                          >
                            <strong className="font-semibold text-[#f2f3f5]">
                              {totalFocusedMinutes}m
                            </strong>{' '}
                            专注
                          </span>
                          <span className="text-white/20 lg:hidden">·</span>
                          <span className="tabular-nums text-[#9aa0ad] lg:hidden">
                            Lv.{dashboard.stats.level} · {dashboard.stats.current_streak}天连胜
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
                          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[#f2f3f5] sm:text-[28px]">
                            今日复利进度
                          </h1>
                          <span
                            title="4 大支柱达成度为英语、编程、阅读、健身四项达成百分比的均值（达成任一支柱记 100%）"
                            className="text-xs font-medium tabular-nums text-[#9aa0ad]"
                          >
                            4 大支柱达成{' '}
                            <strong className="font-mono font-semibold text-[#f2f3f5]">
                              {clampedProgress}%
                            </strong>
                            <span className="mx-1.5 text-white/20">·</span>
                            {completedPillarsCount}/4 支柱达标
                            {isPerfect && (
                              <span className="ml-2 text-[#34d399]">· 今日全满贯</span>
                            )}
                          </span>
                        </div>
                      </div>

                      {/* Precision SVG Progress Ring + Unified Today Total XP */}
                      <div className="flex items-center gap-4">
                        <div
                          className="hidden text-right sm:block"
                          title={`战果流水 +${todayXp.lootXp} XP${
                            todayXp.focusXp > 0
                              ? ` · 番茄专注 +${todayXp.focusXp} XP`
                              : ''
                          }`}
                        >
                          <div className="text-xs font-medium text-[#9aa0ad]">
                            今日总 XP
                          </div>
                          <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#e5b15c]">
                            +{todayXp.totalTodayXp} XP
                          </div>
                          {todayXp.focusXp > 0 && (
                            <div className="mt-0.5 font-mono text-[10px] tabular-nums text-[#8e95a2]">
                              战果 {todayXp.lootXp} + 专注 {todayXp.focusXp}
                            </div>
                          )}
                        </div>

                        <div
                          className="relative flex h-[68px] w-[68px] shrink-0 items-center justify-center"
                          aria-label={`4 大支柱达成 ${clampedProgress}%`}
                          title={`4 大支柱达成 ${clampedProgress}%（${completedPillarsCount}/4 支柱达标）`}
                        >
                          <svg
                            viewBox="0 0 70 70"
                            className="h-full w-full -rotate-90"
                          >
                            <defs>
                              <linearGradient
                                id="compoundHeroRingGrad"
                                x1="0%"
                                y1="0%"
                                x2="100%"
                                y2="100%"
                              >
                                <stop offset="0%" stopColor="#c98a32" />
                                <stop offset="100%" stopColor="#e5b15c" />
                              </linearGradient>
                            </defs>
                            <circle
                              cx="35"
                              cy="35"
                              r={ringRadius}
                              fill="none"
                              stroke="rgba(255,255,255,0.08)"
                              strokeWidth="4.5"
                            />
                            <circle
                              cx="35"
                              cy="35"
                              r={ringRadius}
                              fill="none"
                              stroke="url(#compoundHeroRingGrad)"
                              strokeWidth="4.5"
                              strokeLinecap="round"
                              strokeDasharray={ringCircumference}
                              strokeDashoffset={ringOffset}
                              className="transition-all duration-700 ease-out"
                            />
                          </svg>
                          <span className="absolute text-[16px] font-semibold tracking-tight tabular-nums text-[#f2f3f5]">
                            {clampedProgress}
                            <span className="text-[11px] font-normal text-[#8e95a2]">
                              %
                            </span>
                          </span>
                        </div>
                      </div>
                    </section>

                    {/* ====================================================== */}
                    {/* 2. UNIFIED 4-PILLAR METRICS BAR (NO 4 HEAVY BOXES)     */}
                    {/* ====================================================== */}
                    <section
                      aria-label="四大支柱快切卡"
                      className="surface-glass overflow-hidden rounded-2xl"
                    >
                      <div className="grid grid-cols-2 lg:grid-cols-4">
                        {CORE_PILLAR_ORDER.map((pillarKey, idx) => {
                          const meta = PILLAR_META[pillarKey];
                          const prog = dashboard.pillars[pillarKey];
                          const metric = getPillarMetricDisplay(
                            pillarKey,
                            prog,
                            dashboard.today_loot,
                          );
                          const isThisTimerActive =
                            isTimerActive && pomodoro.state.pillar === pillarKey;

                          const dividerClass = [
                            idx % 2 === 1 ? 'border-l border-white/[0.07]' : '',
                            idx >= 2 ? 'border-t border-white/[0.07] lg:border-t-0' : '',
                            idx > 0 ? 'lg:border-l lg:border-white/[0.07]' : '',
                          ].join(' ');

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
                              className={`group relative min-w-0 cursor-pointer p-4 transition-colors hover:bg-white/[0.03] sm:p-5 ${dividerClass} ${
                                isThisTimerActive ? 'bg-[#d99b43]/[0.07]' : ''
                              }`}
                            >
                              {/* Top Row */}
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-2">
                                  <span
                                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotColor}`}
                                  />
                                  <span className="truncate text-[13px] font-medium text-[#bcc2ce] transition group-hover:text-[#f2f3f5]">
                                    {meta.shortLabel}
                                  </span>
                                </div>

                                <div className="flex shrink-0 items-center gap-1.5">
                                  {metric.completed ? (
                                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#34d399]">
                                      <Check className="h-3 w-3 stroke-[2.5]" />
                                      <span className="hidden sm:inline">已达成</span>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleStartFocus(pillarKey);
                                      }}
                                      title={`开始${meta.shortLabel}专注计时`}
                                      aria-label={`开始${meta.shortLabel}专注`}
                                      className="btn-secondary flex h-10 w-10 items-center justify-center gap-1 rounded-lg text-[#bcc2ce] transition hover:text-[#f2f3f5] sm:h-7 sm:w-auto sm:rounded-md sm:px-2 sm:text-[11px]"
                                    >
                                      <Play className="h-3 w-3 fill-current sm:h-2.5 sm:w-2.5" />
                                      <span className="hidden sm:inline">专注</span>
                                    </button>
                                  )}
                                  <ArrowUpRight className="h-3.5 w-3.5 text-[#8e95a2] transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-[#f2f3f5]" />
                                </div>
                              </div>

                              {/* Monumental Core Metric */}
                              <div className="mt-4 flex items-baseline justify-between gap-2">
                                <div className="min-w-0 truncate tabular-nums">
                                  <span className="text-[30px] font-semibold leading-none tracking-[-0.03em] text-[#f2f3f5] sm:text-[32px]">
                                    {metric.primaryValue}
                                  </span>
                                  {metric.primaryUnit && (
                                    <span className="ml-1 text-xs font-normal text-[#8e95a2]">
                                      {metric.primaryUnit}
                                    </span>
                                  )}
                                </div>
                                <span
                                  className={`shrink-0 text-[11px] tabular-nums ${
                                    metric.completed
                                      ? 'text-[#bcc2ce]'
                                      : 'text-[#8e95a2]'
                                  }`}
                                >
                                  {metric.secondaryText}
                                </span>
                              </div>

                              {/* Crisp 2.5px Progress Hairline */}
                              <div className="mt-4 h-[2.5px] w-full overflow-hidden rounded-full bg-white/[0.07]">
                                <div
                                  className="progress-fill h-full rounded-full transition-all duration-500"
                                  style={{ width: `${metric.barPercent}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>

                    {/* ====================================================== */}
                    {/* 3. COLLAPSIBLE 1-LINE REVIEW BLIND BOX RIBBON          */}
                    {/* ====================================================== */}
                    <ReviewBlindBox
                      refreshSignal={reviewsRefreshSignal}
                      onReviewed={handleReviewDone}
                      onUnauthorized={handleUnauthorized}
                      onOpenSettings={() =>
                        setSettingsState({ open: true, focusEnglishUrl: false })
                      }
                      onNotify={pushToast}
                    />

                    {/* ====================================================== */}
                    {/* 4. OPEN 2-COLUMN WORKSPACE (LEDGER + STUDIO ANALYTICS) */}
                    {/* ====================================================== */}
                    <div className="grid grid-cols-1 gap-7 lg:grid-cols-[minmax(0,57fr)_minmax(0,43fr)] lg:items-start lg:gap-9">
                      {/* Left Column (Open on Canvas): Today Loot Ledger + 7d Bars */}
                      <div className="min-w-0 space-y-8">
                        <MotivationPanel
                          dashboard={dashboard}
                          sections="loot"
                          onOpenQuickLoot={() =>
                            openCheckoutModal('fitness', { tab: 'quick_loot' })
                          }
                        />

                        <div className="hidden border-t border-white/[0.06] pt-6 lg:block">
                          <MotivationPanel
                            dashboard={dashboard}
                            sections="weekly"
                            onOpenQuickLoot={() =>
                              openCheckoutModal('fitness', { tab: 'quick_loot' })
                            }
                          />
                        </div>
                      </div>

                      {/* Right Column: One Sculpted Glass Studio Panel (90d Heatmap + Breakdown) */}
                      <MotivationPanel
                        dashboard={dashboard}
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
          {/* CROSS-TAB FLOATING POMODORO CAPSULE                            */}
          {/* ============================================================== */}
          {showFloatingCapsule && (
            <div className="mobile-floating-capsule pointer-events-none fixed inset-x-0 z-40 px-3 lg:inset-x-auto lg:bottom-5 lg:right-5 lg:px-0">
              <div className="surface-elevated pointer-events-auto mx-auto flex max-w-sm items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 lg:min-w-[240px]">
                <button
                  type="button"
                  onClick={() => setPomodoroOpen(true)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      pomodoro.state.status === 'running'
                        ? 'bg-[#e5b15c]'
                        : pomodoro.state.status === 'completed'
                          ? 'bg-[#34d399]'
                          : 'bg-[#8e95a2]'
                    }`}
                  />

                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-[#f2f3f5]">
                      {PILLAR_META[pomodoro.state.pillar].shortLabel}
                      {pomodoro.state.status === 'completed'
                        ? ' · 专注完成'
                        : pomodoro.state.status === 'paused'
                          ? ' · 已暂停'
                          : ' · 专注中'}
                    </p>
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPomodoroOpen(true)}
                    title="展开番茄钟面板"
                    className="font-mono text-sm font-semibold tabular-nums text-[#e5b15c]"
                  >
                    {pomodoro.state.status === 'completed'
                      ? '完成'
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
                      title={
                        pomodoro.state.status === 'running'
                          ? '暂停番茄钟'
                          : '继续番茄钟'
                      }
                      aria-label={
                        pomodoro.state.status === 'running'
                          ? '暂停番茄钟'
                          : '继续番茄钟'
                      }
                      className="btn-secondary flex h-8 w-8 items-center justify-center rounded-md transition active:scale-95"
                    >
                      {pomodoro.state.status === 'running' ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5 fill-current" />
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
            className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-[#0b0c0e]/94 backdrop-blur-md lg:hidden"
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
                    className={`relative flex h-full touch-manipulation flex-col items-center justify-center gap-1 transition active:scale-95 ${
                      isActive ? 'text-[#f2f3f5]' : 'text-[#8e95a2] hover:text-[#bcc2ce]'
                    }`}
                  >
                    <span className="relative flex h-6 w-10 items-center justify-center">
                      <Icon
                        className={`h-[18px] w-[18px] ${
                          isActive ? 'text-[#f2f3f5]' : ''
                        }`}
                      />
                      {isDone && (
                        <span className="absolute right-1.5 top-0.5 h-1.5 w-1.5 rounded-full bg-[#34d399]" />
                      )}
                    </span>
                    <span className="text-[10px] font-medium leading-none">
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
