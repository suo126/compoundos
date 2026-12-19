'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Play,
  Plus,
  RefreshCw,
  Timer,
} from 'lucide-react';
import {
  DEFAULT_DAILY_TARGETS,
  type ApiErrorResponse,
  type CheckoutResponse,
  type DailyCorePillar,
  type DailyTargets,
  type DashboardResponse,
  type GetVocabResponse,
  type Pillar,
  type ReviewAction,
  type SyncStatus,
  type VocabQueueRecord,
} from '@/types/compound';
import { CheckoutModal, type CheckoutTab } from './CheckoutModal';
import { HeroBar } from './HeroBar';
import { MotivationPanel } from './MotivationPanel';
import { PillarGrid } from './PillarGrid';
import { PinGate } from './PinGate';
import {
  PomodoroTimer,
  usePomodoroTimer,
  type LastSettledSession,
} from './PomodoroTimer';
import { ReviewBlindBox } from './ReviewBlindBox';
import { SettingsModal } from './SettingsModal';
import { ToastStack, type ToastItem } from './ToastStack';
import { PILLAR_META, formatClockMs } from './ui-meta';

interface CheckoutModalState {
  open: boolean;
  initialTab: CheckoutTab;
  initialPillar: Pillar;
  fromPomodoro: boolean;
}

export function CommandCenter() {
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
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
    fromPomodoro: false,
  });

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

  const handleUnauthorized = useCallback(() => {
    setRequiresPin(true);
  }, []);

  const fetchDashboard = useCallback(async () => {
    try {
      const res = await fetch('/api/dashboard', { cache: 'no-store' });
      if (res.status === 401) {
        setRequiresPin(true);
        setLoading(false);
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | DashboardResponse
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
          | DashboardResponse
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

  const handleStartFocusFromPillar = useCallback(
    (pillar: DailyCorePillar) => {
      if (
        pomodoro.state.status === 'idle' ||
        pomodoro.state.status === 'completed'
      ) {
        pomodoro.start(pillar);
        pushToast({
          message: `已开启「${PILLAR_META[pillar].shortLabel}」${pomodoro.state.durationMinutes}m 专注计时`,
          tone: 'info',
        });
      } else if (pomodoro.state.pillar !== pillar) {
        pushToast({
          message: `当前正在进行「${PILLAR_META[pomodoro.state.pillar].shortLabel}」计时，可在弹窗中切换`,
          tone: 'info',
        });
      }
      setPomodoroOpen(true);
    },
    [pomodoro, pushToast],
  );

  const handleOpenCheckout = useCallback(
    (
      pillar: Pillar = 'english',
      defaultTab: CheckoutTab = 'gemini_json',
      fromPomodoro = false,
    ) => {
      setCheckoutState({
        open: true,
        initialTab: defaultTab,
        initialPillar: pillar,
        fromPomodoro,
      });
    },
    [],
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

  const isTimerActive =
    pomodoro.state.status === 'running' || pomodoro.state.status === 'paused';

  return (
    <div className="min-h-screen w-full overflow-x-hidden">
      <ToastStack toasts={toasts} onDismiss={dismissToast} />

      {requiresPin && <PinGate onUnlocked={handleUnlocked} />}

      {/* Loading Skeleton */}
      {loading && !dashboard && !requiresPin && (
        <div className="mx-auto max-w-[1440px] space-y-5 px-4 py-6 sm:px-6 lg:px-8">
          <div className="h-24 animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/60" />
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]">
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-44 animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50"
                  />
                ))}
              </div>
              <div className="h-56 animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50" />
            </div>
            <div className="space-y-4">
              <div className="h-64 animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50" />
              <div className="h-52 animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50" />
            </div>
          </div>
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

      {/* Main Command Center Cockpit */}
      {dashboard && (
        <>
          <HeroBar
            dashboard={dashboard}
            activePomodoro={{
              status: pomodoro.state.status,
              pillar: pomodoro.state.pillar,
              remainingMs: pomodoro.state.remainingMs,
            }}
            lastSyncStatus={lastSyncStatus}
            onOpenSettings={() =>
              setSettingsState({ open: true, focusEnglishUrl: false })
            }
            onOpenPomodoro={() => setPomodoroOpen(true)}
            onOpenCheckout={() => handleOpenCheckout('english', 'gemini_json')}
          />

          <main className="mx-auto max-w-[1440px] px-3.5 py-5 pb-28 sm:px-6 lg:px-8 lg:py-6 lg:pb-12">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)] lg:items-start">
              {/* Left 65%: Core Pillars + 3-min Review Blind Box */}
              <div className="min-w-0 space-y-5">
                <PillarGrid
                  dashboard={dashboard}
                  pendingVocab={pendingVocab}
                  activeTimerPillar={
                    isTimerActive ? pomodoro.state.pillar : null
                  }
                  isTimerRunning={pomodoro.state.status === 'running'}
                  onStartFocus={handleStartFocusFromPillar}
                  onOpenCheckout={(pillar, tab) =>
                    handleOpenCheckout(pillar, tab ?? 'gemini_json')
                  }
                  onOpenSettingsForEnglishUrl={() =>
                    setSettingsState({ open: true, focusEnglishUrl: true })
                  }
                  onVocabImported={refreshAll}
                  onUnauthorized={handleUnauthorized}
                  onNotify={pushToast}
                />

                <ReviewBlindBox
                  refreshSignal={reviewsRefreshSignal}
                  onReviewed={handleReviewDone}
                  onUnauthorized={handleUnauthorized}
                  onNotify={pushToast}
                />
              </div>

              {/* Right 35%: Dual-Engine Motivation Board */}
              <MotivationPanel
                dashboard={dashboard}
                onOpenQuickLoot={() =>
                  handleOpenCheckout('fitness', 'quick_loot')
                }
              />
            </div>
          </main>

          {/* Mobile Persistent Bottom Floating Dock (One-Hand PWA Ergonomics) */}
          <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-safe pt-2 lg:hidden">
            <div className="pointer-events-auto mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-zinc-800/95 bg-zinc-950/92 p-1.5 shadow-[0_14px_40px_-8px_rgba(0,0,0,0.95)] backdrop-blur-xl">
              {/* Floating Pomodoro Capsule */}
              <button
                type="button"
                onClick={() => setPomodoroOpen(true)}
                className={`flex min-h-[46px] flex-1 items-center justify-between gap-2 rounded-xl px-3 text-left transition active:scale-[0.98] ${
                  isTimerActive
                    ? 'border border-amber-500/40 bg-amber-500/14 text-amber-200'
                    : 'border border-zinc-800 bg-zinc-900/90 text-zinc-200 hover:bg-zinc-800'
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {isTimerActive ? (
                    <span className="relative flex h-2.5 w-2.5 shrink-0">
                      {pomodoro.state.status === 'running' && (
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
                      )}
                      <span
                        className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                          pomodoro.state.status === 'running'
                            ? 'bg-amber-400'
                            : 'bg-zinc-400'
                        }`}
                      />
                    </span>
                  ) : (
                    <Timer className="h-4 w-4 shrink-0 text-amber-400" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold leading-tight">
                      {isTimerActive
                        ? `${PILLAR_META[pomodoro.state.pillar].shortLabel}专注`
                        : '番茄钟专注'}
                    </p>
                    <p className="truncate font-mono text-[10px] text-zinc-400">
                      {isTimerActive
                        ? pomodoro.state.status === 'running'
                          ? '点击展开'
                          : '已暂停'
                        : `${pomodoro.state.durationMinutes}m 就绪`}
                    </p>
                  </div>
                </div>

                <span className="shrink-0 font-mono text-sm font-bold tabular-nums text-amber-300">
                  {isTimerActive ? (
                    formatClockMs(pomodoro.state.remainingMs)
                  ) : (
                    <Play className="h-4 w-4 fill-amber-400/40 text-amber-400" />
                  )}
                </span>
              </button>

              {/* Quick Checkout / Quick Loot Button */}
              <button
                type="button"
                onClick={() => handleOpenCheckout('fitness', 'quick_loot')}
                className="flex min-h-[46px] shrink-0 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-emerald-400 px-4 text-xs font-bold text-zinc-950 shadow-[0_6px_18px_-4px_rgba(245,158,11,0.45)] transition active:scale-[0.98]"
              >
                <Plus className="h-4 w-4 stroke-[2.6]" />
                <span>结账/快记</span>
              </button>
            </div>
          </div>

          {/* Modals */}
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
              handleOpenCheckout(
                pillar,
                pillar === 'fitness' ? 'quick_loot' : 'gemini_json',
                true,
              )
            }
          />

          {checkoutState.open && (
            <CheckoutModal
              open={checkoutState.open}
              initialTab={checkoutState.initialTab}
              initialPillar={checkoutState.initialPillar}
              fromPomodoro={checkoutState.fromPomodoro}
              pendingVocab={pendingVocab}
              onClose={() =>
                setCheckoutState((prev) => ({ ...prev, open: false }))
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
