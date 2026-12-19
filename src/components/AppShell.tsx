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
  getTodaySGT,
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
        <div className="mx-auto max-w-[1260px] space-y-4 px-4 py-6 sm:px-6 lg:pl-[240px] lg:pr-8">
          <div className="h-20 animate-pulse rounded-xl bg-[#141518]" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-xl bg-[#141518]"
              />
            ))}
          </div>
          <div className="h-44 animate-pulse rounded-xl bg-[#141518]" />
        </div>
      )}

      {/* Error Fallback */}
      {!loading && !dashboard && !requiresPin && fetchError && (
        <div className="flex min-h-screen items-center justify-center px-4">
          <div className="surface-elevated w-full max-w-sm rounded-xl p-6 text-center ring-1 ring-white/[0.06]">
            <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg bg-[#1c1e22] text-[#d97777]">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <h1 className="text-sm font-semibold text-[#f2f3f5]">
              工作台初始化受阻
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-[#8a8f98]">
              {fetchError}
            </p>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                void refreshAll();
              }}
              className="mt-5 inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#f2f3f5] px-4 text-xs font-semibold text-[#0c0d0f] transition hover:bg-white"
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
          {/* DESKTOP LEFT FIXED SIDEBAR (216px, lg+)                        */}
          {/* ============================================================== */}
          <aside
            aria-label="主导航侧边栏"
            className="fixed inset-y-0 left-0 z-30 hidden w-[216px] flex-col border-r border-white/[0.06] bg-[#0c0d0f] lg:flex"
          >
            {/* Brand */}
            <div className="px-4 pb-3 pt-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[15px] font-semibold tracking-tight text-[#f2f3f5]">
                  CompoundOS
                </span>
                <span className="text-[11px] tabular-nums text-[#6c727f]">
                  {dateHeader.monthDay}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-[#6c727f]">
                {dateHeader.weekday} · 个人复利工作台
              </p>
            </div>

            {/* Navigation + Quick Actions (Tight vertical rhythm, no empty chasm) */}
            <nav className="flex-1 overflow-y-auto px-2.5 py-2">
              <div className="space-y-0.5">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  const pillarProgress = item.pillar
                    ? dashboard.pillars[item.pillar]
                    : null;
                  const isCompleted = Boolean(pillarProgress?.completed);
                  const pillarMeta = item.pillar ? PILLAR_META[item.pillar] : null;
                  const metric = item.pillar
                    ? getPillarMetricDisplay(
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
                          ? 'bg-[#1c1e22] font-medium text-[#f2f3f5]'
                          : 'text-[#8a8f98] hover:bg-[#141518] hover:text-[#d4d7de]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            isActive ? 'text-[#f2f3f5]' : 'text-[#6c727f] group-hover:text-[#a1a6b0]'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                        {pillarMeta && (
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${pillarMeta.dotColor} ${
                              isActive ? 'opacity-100' : 'opacity-65'
                            }`}
                          />
                        )}
                      </span>

                      {item.id === 'today' ? (
                        <span
                          className={`text-[11px] font-medium tabular-nums ${
                            isPerfect
                              ? 'text-[#d99b43]'
                              : isActive
                                ? 'text-[#a1a6b0]'
                                : 'text-[#6c727f]'
                          }`}
                        >
                          {clampedProgress}%
                        </span>
                      ) : isCompleted ? (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[#d99b43]" />
                      ) : metric ? (
                        <span className="text-[11px] tabular-nums text-[#6c727f]">
                          {pillarProgress?.focused_minutes ?? 0}m
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {/* Compact Quick Actions (Restrained solid button — never competes with page CTAs) */}
              <div className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-3">
                <button
                  type="button"
                  onClick={() => openCheckoutModal(defaultCheckoutPillar)}
                  className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#22252b] text-xs font-medium text-[#f2f3f5] ring-1 ring-white/[0.08] transition hover:bg-[#2b2f37] active:scale-[0.98]"
                >
                  <Plus className="h-3.5 w-3.5 stroke-[2.4] text-[#d99b43]" />
                  <span>结账 / 快记</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPomodoroOpen(true)}
                  className={`flex h-9 w-full items-center justify-between rounded-lg px-2.5 text-xs font-medium transition ${
                    isTimerActive
                      ? 'bg-[#d99b43]/14 text-[#e5b363]'
                      : 'bg-[#141518] text-[#a1a6b0] hover:bg-[#1c1e22] hover:text-[#f2f3f5]'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <Timer
                      className={`h-3.5 w-3.5 ${
                        isTimerActive ? 'text-[#d99b43]' : 'text-[#6c727f]'
                      }`}
                    />
                    <span>
                      {isTimerActive
                        ? PILLAR_META[pomodoro.state.pillar].shortLabel
                        : '番茄钟'}
                    </span>
                  </span>
                  <span
                    className={`tabular-nums ${
                      isTimerActive
                        ? 'font-semibold text-[#e5b363]'
                        : 'text-[#6c727f]'
                    }`}
                  >
                    {isTimerActive
                      ? formatClockMs(pomodoro.state.remainingMs)
                      : `${pomodoro.state.durationMinutes}m`}
                  </span>
                </button>
              </div>
            </nav>

            {/* Sidebar Footer: Quiet Level / Streak + Settings */}
            <div className="border-t border-white/[0.06] p-2.5">
              <div className="rounded-xl bg-[#141518] p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold tabular-nums text-[#f2f3f5]">
                    Lv.{dashboard.stats.level}
                  </span>
                  <span className="text-[11px] tabular-nums text-[#8a8f98]">
                    {dashboard.stats.total_xp.toLocaleString()} XP
                  </span>
                </div>

                <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-[#1c1e22]">
                  <div
                    className="h-full rounded-full bg-[#d99b43] transition-all duration-500"
                    style={{ width: `${xpPercent}%` }}
                  />
                </div>

                <div className="mt-2.5 flex items-center justify-between text-[11px]">
                  <div
                    title={`当前连胜 ${dashboard.stats.current_streak} 天 · 最佳 ${dashboard.stats.best_streak} 天 · 护盾 ${dashboard.stats.shield_remaining}`}
                    className="flex items-center gap-2 tabular-nums text-[#8a8f98]"
                  >
                    <span className="inline-flex items-center gap-1">
                      <Flame
                        className={`h-3.5 w-3.5 ${
                          dashboard.stats.current_streak > 0
                            ? 'text-[#d99b43]'
                            : 'text-[#5c616b]'
                        }`}
                      />
                      <span className="text-[#d4d7de]">
                        {dashboard.stats.current_streak}天
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-[#6c727f]">
                      <Shield className="h-3 w-3" />
                      <span>{dashboard.stats.shield_remaining}</span>
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setSettingsState({ open: true, focusEnglishUrl: false })
                    }
                    aria-label="打开设置"
                    title="系统设置与同步状态"
                    className="relative flex h-7 w-7 items-center justify-center rounded-md text-[#8a8f98] transition hover:bg-[#1c1e22] hover:text-[#f2f3f5]"
                  >
                    <Settings className="h-3.5 w-3.5" />
                    {(syncHasError || syncHasOk) && (
                      <span
                        className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${
                          syncHasError ? 'bg-[#d97777]' : 'bg-[#6fb38a]'
                        }`}
                      />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </aside>

          {/* ============================================================== */}
          {/* MOBILE MINIMAL STICKY TOP BAR (< lg)                           */}
          {/* ============================================================== */}
          <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-[#0c0d0f]/92 pt-safe backdrop-blur-md lg:hidden">
            <div className="flex h-12 items-center justify-between gap-2 px-3.5">
              {/* Left: Active Tab Title + Quiet Progress */}
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-[15px] font-semibold tracking-tight text-[#f2f3f5]">
                  {activeTab === 'today' ? 'CompoundOS' : activeNavMeta.title}
                </span>
                <span
                  className={`shrink-0 rounded-md bg-[#141518] px-1.5 py-0.5 text-[11px] font-medium tabular-nums ${
                    isPerfect ? 'text-[#d99b43]' : 'text-[#8a8f98]'
                  }`}
                >
                  {clampedProgress}%
                </span>
              </div>

              {/* Right: Restrained Primary Checkout & Settings */}
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openCheckoutModal(defaultCheckoutPillar)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#22252b] px-2.5 text-xs font-medium text-[#f2f3f5] ring-1 ring-white/[0.08] transition hover:bg-[#2b2f37] active:scale-95"
                >
                  <Plus className="h-3.5 w-3.5 stroke-[2.4] text-[#d99b43]" />
                  <span>结账</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setSettingsState({ open: true, focusEnglishUrl: false })
                  }
                  aria-label="打开设置"
                  className="relative flex h-8 w-8 items-center justify-center rounded-lg bg-[#141518] text-[#8a8f98] transition hover:bg-[#1c1e22] hover:text-[#f2f3f5] active:scale-95"
                >
                  <Settings className="h-4 w-4" />
                  {(syncHasError || syncHasOk) && (
                    <span
                      className={`absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full ${
                        syncHasError ? 'bg-[#d97777]' : 'bg-[#6fb38a]'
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
          <main className="pb-24 pb-mobile-shell min-h-[calc(100vh-48px)] w-full lg:min-h-screen lg:pb-10 lg:pl-[216px]">
            <div className="mx-auto max-w-[1224px] px-3.5 py-4 sm:px-6 lg:px-8 lg:py-6">
              {activeTab === 'today' && (
                <div className="space-y-4 lg:space-y-5">
                  {/* Slim Today Progress Bar Surface */}
                  <section className="surface-card rounded-xl px-4 py-4 sm:px-5 sm:py-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex items-baseline gap-2.5">
                        <h1 className="text-sm font-semibold tracking-tight text-[#f2f3f5] sm:text-[15px]">
                          今日复利进度
                        </h1>
                        <span className="text-xs tabular-nums text-[#8a8f98]">
                          {completedPillarsCount}/4 支柱达成
                        </span>
                        {isPerfect && (
                          <span className="text-xs font-medium text-[#d99b43]">
                            全满贯
                          </span>
                        )}
                      </div>

                      <div className="flex items-baseline gap-3">
                        {/* Mobile Compact Level & Streak */}
                        <div className="flex items-center gap-2 text-[11px] tabular-nums text-[#8a8f98] lg:hidden">
                          <span>Lv.{dashboard.stats.level}</span>
                          <span className="inline-flex items-center gap-0.5 text-[#d4d7de]">
                            <Flame className="h-3 w-3 text-[#d99b43]" />
                            {dashboard.stats.current_streak}d
                          </span>
                        </div>

                        <span className="hidden text-xs tabular-nums text-[#8a8f98] sm:inline">
                          <strong className="font-medium text-[#d4d7de]">
                            {totalFocusedMinutes}
                          </strong>
                          /{totalTargetMinutes}m
                        </span>

                        <span
                          className={`text-xl font-semibold tracking-tight tabular-nums sm:text-2xl ${
                            isPerfect ? 'text-[#d99b43]' : 'text-[#f2f3f5]'
                          }`}
                        >
                          {clampedProgress}%
                        </span>
                      </div>
                    </div>

                    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#1c1e22]">
                      <div
                        className="h-full rounded-full bg-[#d99b43] transition-all duration-500 ease-out"
                        style={{ width: `${clampedProgress}%` }}
                      />
                    </div>
                  </section>

                  {/* Today Main 2-Column Cockpit */}
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,60fr)_minmax(0,40fr)] lg:items-start lg:gap-5">
                    {/* Left Column: 4 Pillar Quick-Switch Cards + Compact Blind Box */}
                    <div className="min-w-0 space-y-4">
                      <section aria-label="四大支柱快切卡">
                        <div className="grid grid-cols-2 gap-3">
                          {CORE_PILLAR_ORDER.map((pillarKey) => {
                            const meta = PILLAR_META[pillarKey];
                            const prog = dashboard.pillars[pillarKey];
                            const metric = getPillarMetricDisplay(
                              pillarKey,
                              prog,
                              dashboard.today_loot,
                            );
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
                                className={`surface-card group relative min-w-0 cursor-pointer rounded-xl p-4 transition-colors hover:bg-[#181a1f] active:scale-[0.99] sm:p-4.5 ${
                                  isThisTimerActive
                                    ? 'ring-1 ring-[#d99b43]/45'
                                    : ''
                                }`}
                              >
                                {/* Top row: Micro-dot + Pillar Name + Quiet Status/Play */}
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <span
                                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotColor}`}
                                    />
                                    <span className="truncate text-[13px] font-medium text-[#d4d7de] group-hover:text-[#f2f3f5]">
                                      {meta.shortLabel}
                                    </span>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1.5">
                                    {metric.completed ? (
                                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#d99b43]">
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
                                        title={`开始${meta.shortLabel}专注`}
                                        aria-label={`开始${meta.shortLabel}专注`}
                                        className="flex h-6 w-6 items-center justify-center rounded-md bg-[#1c1e22] text-[#8a8f98] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
                                      >
                                        <Play className="h-2.5 w-2.5 fill-current" />
                                      </button>
                                    )}
                                    <ArrowUpRight className="h-3.5 w-3.5 text-[#5c616b] transition group-hover:text-[#a1a6b0]" />
                                  </div>
                                </div>

                                {/* Core Metric (Real Sets/Duration, Never Contradictory 0/60m+) */}
                                <div className="mt-4 flex items-baseline justify-between gap-2">
                                  <div className="min-w-0 truncate tabular-nums">
                                    <span className="text-2xl font-semibold tracking-tight text-[#f2f3f5]">
                                      {metric.primaryValue}
                                    </span>
                                    {metric.primaryUnit && (
                                      <span className="ml-0.5 text-xs font-normal text-[#6c727f]">
                                        {metric.primaryUnit}
                                      </span>
                                    )}
                                  </div>
                                  <span
                                    className={`shrink-0 text-[11px] tabular-nums ${
                                      metric.completed
                                        ? 'text-[#a1a6b0]'
                                        : 'text-[#6c727f]'
                                    }`}
                                  >
                                    {metric.secondaryText}
                                  </span>
                                </div>

                                {/* Slim Single-Accent Progress Bar */}
                                <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-[#1c1e22]">
                                  <div
                                    className={`h-full rounded-full transition-all duration-500 ${
                                      metric.completed
                                        ? 'bg-[#d99b43]/85'
                                        : 'bg-[#d99b43]'
                                    }`}
                                    style={{ width: `${metric.barPercent}%` }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>

                      {/* 3-Min Old Knowledge Blind Box (Collapses to 1-line bar when unconfigured/empty) */}
                      <ReviewBlindBox
                        refreshSignal={reviewsRefreshSignal}
                        onReviewed={handleReviewDone}
                        onUnauthorized={handleUnauthorized}
                        onOpenSettings={() =>
                          setSettingsState({ open: true, focusEnglishUrl: false })
                        }
                        onNotify={pushToast}
                      />
                    </div>

                    {/* Right Column: Today Loot Ledger */}
                    <MotivationPanel
                      dashboard={dashboard}
                      sections="loot"
                      onOpenQuickLoot={() =>
                        openCheckoutModal('fitness', { tab: 'quick_loot' })
                      }
                    />
                  </div>

                  {/* Row 3: Balanced 7-Day Pillar Bars (60%) + Compact 90-Day Heatmap (40%) */}
                  <MotivationPanel
                    dashboard={dashboard}
                    sections="analytics"
                    collapsibleAnalyticsOnMobile
                    onOpenQuickLoot={() =>
                      openCheckoutModal('fitness', { tab: 'quick_loot' })
                    }
                  />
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
          {/* ============================================================== */}
          {showFloatingCapsule && (
            <div className="mobile-floating-capsule pointer-events-none fixed inset-x-0 z-40 px-3 lg:inset-x-auto lg:bottom-5 lg:right-5 lg:px-0">
              <div className="pointer-events-auto mx-auto flex max-w-sm items-center justify-between gap-3 rounded-xl bg-[#1c1e22]/95 px-3.5 py-2.5 shadow-2xl shadow-black/75 ring-1 ring-white/[0.08] backdrop-blur-md lg:min-w-[240px]">
                <button
                  type="button"
                  onClick={() => setPomodoroOpen(true)}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      pomodoro.state.status === 'running'
                        ? 'bg-[#d99b43]'
                        : pomodoro.state.status === 'completed'
                          ? 'bg-[#6fb38a]'
                          : 'bg-[#6c727f]'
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
                    className="text-sm font-semibold tabular-nums text-[#e5b363]"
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
                      aria-label={
                        pomodoro.state.status === 'running'
                          ? '暂停番茄钟'
                          : '继续番茄钟'
                      }
                      className="flex h-7 w-7 items-center justify-center rounded-md bg-[#262930] text-[#f2f3f5] transition hover:bg-[#30343d] active:scale-95"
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
            className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.06] bg-[#0c0d0f]/95 backdrop-blur-md lg:hidden"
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
                      isActive ? 'text-[#f2f3f5]' : 'text-[#6c727f] hover:text-[#a1a6b0]'
                    }`}
                  >
                    <span className="relative flex h-6 w-10 items-center justify-center">
                      <Icon className="h-[18px] w-[18px]" />
                      {isDone && (
                        <span className="absolute right-1.5 top-0.5 h-1.5 w-1.5 rounded-full bg-[#d99b43]" />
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
