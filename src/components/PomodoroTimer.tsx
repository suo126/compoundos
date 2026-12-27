'use client';

import {
  memo,
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  Flag,
  Loader2,
  Pause,
  Play,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useWorkbenchPreferences } from '@/lib/preferences';
import { TWO_MINUTE_ICEBREAKERS } from '@/lib/atomic-habits';
import {
  MAX_STOPWATCH_MINUTES,
  MAX_STOPWATCH_MS,
  formatElapsedClockMs,
  getElapsedWholeMinutes,
  getLiveElapsedMs,
  getLiveRemainingMs,
  usePomodoroElapsedMs,
  usePomodoroRemainingMs,
  usePomodoroTimer,
  type LastSettledSession,
  type PendingPomodoroSettlement,
  type PomodoroMode,
  type PomodoroState,
  type PomodoroStatus,
} from '@/lib/pomodoro-store';
import {
  ALL_PILLARS,
  type ApiErrorResponse,
  type CheckoutResponse,
  type Pillar,
  type QuickLootCheckoutRequest,
} from '@/types/compound';
import { ModalShell } from './ModalShell';
import { PillarEmblemSvg } from './TactileIcons';
import { PILLAR_META, formatClockMs, testTimerChime } from './ui-meta';

export {
  MAX_STOPWATCH_MINUTES,
  MAX_STOPWATCH_MS,
  formatElapsedClockMs,
  getElapsedWholeMinutes,
  getLiveElapsedMs,
  getLiveRemainingMs,
  usePomodoroElapsedMs,
  usePomodoroRemainingMs,
  usePomodoroTimer,
  type LastSettledSession,
  type PendingPomodoroSettlement,
  type PomodoroMode,
  type PomodoroState,
  type PomodoroStatus,
};

const MOBILE_VIEWPORT_QUERY = '(max-width: 1023px)';

function subscribeMobileViewport(callback: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return () => {};
  }
  const mql = window.matchMedia(MOBILE_VIEWPORT_QUERY);
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', callback);
    return () => mql.removeEventListener('change', callback);
  }
  mql.addListener(callback);
  return () => mql.removeListener(callback);
}

function getMobileViewportSnapshot(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia(MOBILE_VIEWPORT_QUERY).matches;
}

function getMobileViewportServerSnapshot(): boolean {
  return false;
}

function useIsMobileViewport(): boolean {
  return useSyncExternalStore(
    subscribeMobileViewport,
    getMobileViewportSnapshot,
    getMobileViewportServerSnapshot,
  );
}

const PILLAR_QUICK_NOTE_CHIPS: Record<Pillar, readonly string[]> = {
  english: ['背完一组生词', '精读 1 篇外刊', '造句与跟读实战'],
  coding: ['排雷修完 1 个 Bug', '完成 1 个功能模块', '源码与文档精读'],
  reading: ['精读完 1 个章节', '提炼 1 条核心概念', '整理读书闪记笔记'],
  fitness: ['完成今日力量训练', '有氧燃脂打卡', '核心与拉伸恢复'],
  thinking: ['拆解 1 条高价值观点', '复盘 1 个决策模型', '梳理今日行动清单'],
};

function formatElapsedShortLabel(
  elapsedMs: number,
  durationMinutes: number,
  isStopwatch: boolean,
): string {
  if (isStopwatch) {
    return `已专注 ${formatElapsedClockMs(elapsedMs)}`;
  }
  const elapsedMins = getElapsedWholeMinutes(elapsedMs);
  if (elapsedMins >= 1) {
    return `已专注 ${elapsedMins}m / ${durationMinutes}m`;
  }
  const elapsedSecs = Math.max(0, Math.floor(elapsedMs / 1000));
  return `已专注 ${elapsedSecs}s / ${durationMinutes}m`;
}

// ============================================================================
// Reusable Tactile Floating Capsule (Mobile Safe-Area CSS Var Offset)
// ============================================================================

export interface PomodoroFloatingCapsuleProps {
  state: PomodoroState;
  settling?: boolean;
  syncError?: string | null;
  onRetrySettlement?: () => void;
  onExpand: () => void;
  onStart: () => void;
  onPause: () => void;
  onDismiss?: () => void;
  onFinishEarly?: () => void;
  modalOpen?: boolean;
}

export const PomodoroFloatingCapsule = memo(function PomodoroFloatingCapsule({
  state,
  settling,
  syncError,
  onRetrySettlement,
  onExpand,
  onStart,
  onPause,
  onDismiss,
  onFinishEarly,
  modalOpen,
}: PomodoroFloatingCapsuleProps) {
  const isMobileViewport = useIsMobileViewport();
  const liveElapsedMs = usePomodoroElapsedMs(state, isMobileViewport);
  const [localDismissedKey, setLocalDismissedKey] = useState<string | null>(
    null,
  );

  const isRunning = state.status === 'running';
  const isPaused = state.status === 'paused';
  const isCompleted = state.status === 'completed';
  const isStopwatch = state.mode === 'stopwatch';
  const effectiveSyncError =
    syncError !== undefined ? syncError : (state.syncError ?? null);
  const hasPendingSettlement = Boolean(state.pendingSettlement);
  const isUnsyncedCompleted =
    isCompleted &&
    (Boolean(settling) || Boolean(effectiveSyncError) || hasPendingSettlement);
  const isStopwatchCapped =
    isStopwatch &&
    isPaused &&
    (Boolean(state.stopwatchCapped) || liveElapsedMs >= MAX_STOPWATCH_MS);
  const meta = PILLAR_META[state.pillar];

  const completedKey = isCompleted
    ? `${state.startedAtIso ?? 'done'}-${state.elapsedMs}-${state.pillar}`
    : null;

  // Auto-dismiss safety: ONLY on mobile viewport, when cleanly synced & ignored for 12s while modal is closed
  useEffect(() => {
    if (
      !isMobileViewport ||
      !isCompleted ||
      modalOpen ||
      settling ||
      effectiveSyncError ||
      hasPendingSettlement
    ) {
      return;
    }

    let timerId: number | null = null;
    const scheduleDismiss = () => {
      timerId = window.setTimeout(() => {
        if (
          modalOpen === undefined &&
          typeof document !== 'undefined' &&
          document.querySelector('[role="dialog"][aria-label="专注番茄钟"]')
        ) {
          scheduleDismiss();
          return;
        }
        if (onDismiss) {
          onDismiss();
        } else if (completedKey) {
          setLocalDismissedKey(completedKey);
        }
      }, 12_000);
    };

    scheduleDismiss();
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [
    isMobileViewport,
    isCompleted,
    modalOpen,
    settling,
    effectiveSyncError,
    hasPendingSettlement,
    onDismiss,
    completedKey,
  ]);

  // Do not mount hidden mobile capsule on desktop (>= 1024px)
  if (!isMobileViewport || state.status === 'idle') {
    return null;
  }

  if (
    isCompleted &&
    !isUnsyncedCompleted &&
    completedKey !== null &&
    localDismissedKey === completedKey
  ) {
    return null;
  }

  const totalMs = Math.max(1, state.durationMinutes * 60 * 1000);
  const liveRemainingMs =
    isStopwatch || isCompleted ? 0 : Math.max(0, totalMs - liveElapsedMs);
  const isTwoMinuteIcebreaker = !isStopwatch && state.durationMinutes <= 2;
  const elapsedMinutes = getElapsedWholeMinutes(liveElapsedMs);
  const completedMinutes = Math.max(1, elapsedMinutes);
  const canFinishEarly =
    (isRunning || isPaused) &&
    (isTwoMinuteIcebreaker || liveElapsedMs >= 60_000) &&
    Boolean(onFinishEarly);

  const progressPercent = isStopwatch
    ? Math.max(0, Math.min(100, (liveElapsedMs / (60 * 60 * 1000)) * 100))
    : Math.max(0, Math.min(100, (liveElapsedMs / totalMs) * 100));

  const subtitleText = isCompleted
    ? effectiveSyncError
      ? `未入库 · ${effectiveSyncError}`
      : settling
        ? `正在同步 ${completedMinutes}m 专注时长…`
        : hasPendingSettlement
          ? `已完成 ${completedMinutes}m · 待同步确认`
          : isStopwatch
            ? `已专注 ${completedMinutes}m · 已入库`
            : `已专注 ${completedMinutes}m / ${state.durationMinutes}m · 已入库`
    : isStopwatchCapped
      ? '已达 4 小时上限自动暂停 · 请确认结算'
      : formatElapsedShortLabel(liveElapsedMs, state.durationMinutes, isStopwatch);

  function handleDismissCapsule() {
    if (isUnsyncedCompleted) {
      onExpand();
      return;
    }
    if (onDismiss) {
      onDismiss();
    } else if (completedKey) {
      setLocalDismissedKey(completedKey);
    }
  }

  return (
    <div className="mobile-floating-capsule pointer-events-none fixed inset-x-0 z-40 px-3 lg:hidden">
      <div
        className={`pointer-events-auto relative mx-auto max-w-sm overflow-hidden rounded-2xl border dark:border-b-[3px] dark:border-b-black/55 bg-surface px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_18px_36px_-12px_rgba(4,6,14,0.85)] ${
          isCompleted && effectiveSyncError
            ? 'border-coral-accent/45'
            : isStopwatchCapped
              ? 'border-amber-accent/45'
              : 'border-hairline'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onExpand}
            className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 text-left"
          >
            <span
              className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                isRunning
                  ? 'live-pulse-dot bg-amber-accent text-amber-ink'
                  : isCompleted
                    ? effectiveSyncError
                      ? 'bg-coral-accent'
                      : settling || hasPendingSettlement
                        ? 'live-pulse-dot bg-amber-accent text-amber-ink'
                        : 'bg-mint-accent'
                    : isStopwatchCapped
                      ? 'bg-amber-accent'
                      : 'bg-ink-muted'
              }`}
            />

            <div className="min-w-0">
              <p className="truncate text-xs font-bold leading-tight text-ink">
                {meta.shortLabel}
                {isCompleted
                  ? effectiveSyncError
                    ? ' · 同步失败'
                    : settling
                      ? ' · 同步中'
                      : hasPendingSettlement
                        ? ' · 待同步'
                        : ' · 专注完成'
                  : isStopwatchCapped
                    ? ' · 已达 4h 上限'
                    : isPaused
                      ? ' · 已暂停'
                      : isStopwatch
                        ? ' · 正计时'
                        : ' · 专注中'}
              </p>
              <p
                className={`mt-0.5 truncate font-mono text-[11px] leading-tight tabular-nums ${
                  isCompleted && effectiveSyncError
                    ? 'text-coral-ink'
                    : isStopwatchCapped
                      ? 'text-amber-ink'
                      : 'text-ink-muted'
                }`}
              >
                {subtitleText}
              </p>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1.5">
            {!isCompleted && (
              <button
                type="button"
                onClick={onExpand}
                title="展开番茄钟面板"
                aria-label="展开番茄钟面板"
                className="min-h-[40px] min-w-[44px] px-1 font-mono text-sm font-bold tabular-nums text-amber-ink"
              >
                {isStopwatch
                  ? formatElapsedClockMs(liveElapsedMs)
                  : formatClockMs(liveRemainingMs)}
              </button>
            )}

            {canFinishEarly && onFinishEarly && (
              <button
                type="button"
                onClick={onFinishEarly}
                title={
                  isTwoMinuteIcebreaker
                    ? '提前完成 2 分钟破冰并解锁续接常规番茄钟'
                    : `提前结算 ${elapsedMinutes} 分钟`
                }
                aria-label={
                  isTwoMinuteIcebreaker
                    ? '提前完成 2 分钟破冰'
                    : `提前结算 ${elapsedMinutes} 分钟`
                }
                className="btn-mint flex h-10 w-10 items-center justify-center rounded-xl"
              >
                <Check className="h-4 w-4 stroke-[2.5]" />
              </button>
            )}

            {isCompleted ? (
              effectiveSyncError || hasPendingSettlement ? (
                <button
                  type="button"
                  disabled={Boolean(settling)}
                  onClick={() => {
                    if (onRetrySettlement) {
                      onRetrySettlement();
                    } else {
                      onExpand();
                    }
                  }}
                  className="btn-mango flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-xl px-2.5 text-xs font-bold disabled:opacity-50"
                >
                  {settling ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>{settling ? '同步中' : '重试同步'}</span>
                </button>
              ) : settling ? (
                <span className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-amber-accent/35 bg-amber-accent/14 px-2.5 text-xs font-semibold text-amber-ink">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>同步中</span>
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onExpand}
                    className="btn-mint flex min-h-[40px] min-w-[40px] items-center justify-center whitespace-nowrap rounded-xl px-2.5 text-xs font-bold"
                  >
                    记一笔
                  </button>
                  <button
                    type="button"
                    onClick={handleDismissCapsule}
                    title="收下并关闭"
                    aria-label="收下并关闭"
                    className="btn-secondary flex h-10 w-10 items-center justify-center rounded-xl text-ink-2"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </>
              )
            ) : (
              <button
                type="button"
                onClick={() =>
                  isRunning
                    ? onPause()
                    : isStopwatchCapped
                      ? onExpand()
                      : onStart()
                }
                title={
                  isRunning
                    ? '暂停番茄钟'
                    : isStopwatchCapped
                      ? '已达 4 小时上限，点击展开确认结算或重置'
                      : '继续番茄钟'
                }
                aria-label={
                  isRunning
                    ? '暂停番茄钟'
                    : isStopwatchCapped
                      ? '展开确认结算或重置'
                      : '继续番茄钟'
                }
                className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                  isRunning || isStopwatchCapped
                    ? 'btn-secondary'
                    : 'btn-primary'
                }`}
              >
                {isRunning ? (
                  <Pause className="h-4 w-4 text-amber-ink" />
                ) : isStopwatchCapped ? (
                  <AlertTriangle className="h-4 w-4 text-amber-ink" />
                ) : (
                  <Play className="h-4 w-4 fill-current" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Honest Bottom Elapsed Progress Hairline */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 block h-[2.5px] bg-[var(--surface-tint-soft)]"
        >
          <span
            className={`block h-full transition-[width] duration-300 ease-linear ${
              isCompleted
                ? effectiveSyncError
                  ? 'bg-coral-accent'
                  : settling || hasPendingSettlement
                    ? 'bg-amber-accent'
                    : 'bg-mint-accent'
                : isRunning
                  ? 'progress-fill'
                  : isStopwatchCapped
                    ? 'bg-amber-accent'
                    : 'bg-ink-muted/60'
            }`}
            style={{ width: `${progressPercent}%` }}
          />
        </span>
      </div>
    </div>
  );
});

// ============================================================================
// PomodoroTimer Modal UI Component (Tactile Dopamine Studio)
// ============================================================================

export interface PomodoroTimerProps {
  open: boolean;
  state: PomodoroState;
  settling: boolean;
  lastSettled: LastSettledSession | null;
  syncError?: string | null;
  onRetrySettlement?: () => void;
  onUnauthorized?: () => void;
  onClose: () => void;
  onStart: (pillar?: Pillar, minutes?: number) => void;
  onPause: () => void;
  onReset: () => void;
  onChangePillar: (pillar: Pillar) => void;
  onChangeDuration: (minutes: number) => void;
  onToggleMute: () => void;
  onGoToCheckout: (pillar: Pillar) => void;
  onFinishEarly?: () => void;
  onDismissCompleted?: () => void;
  onChangeMode?: (mode: PomodoroMode) => void;
  onLootSaved?: () => void;
  onNotify?: (payload: {
    message: string;
    xp?: number;
    tone?: 'success' | 'info' | 'error';
  }) => void;
}

const PRESET_DURATIONS = [25, 45] as const;
const DIAL_TICKS = Array.from({ length: 12 }, (_, idx) => idx);

export function PomodoroTimer({
  open,
  state,
  settling,
  lastSettled,
  syncError,
  onRetrySettlement,
  onUnauthorized,
  onClose,
  onStart,
  onPause,
  onReset,
  onChangePillar,
  onChangeDuration,
  onToggleMute,
  onGoToCheckout,
  onFinishEarly,
  onDismissCompleted,
  onChangeMode,
  onLootSaved,
  onNotify,
}: PomodoroTimerProps) {
  const prefs = useWorkbenchPreferences();
  const liveElapsedMs = usePomodoroElapsedMs(state, open);
  const [customMinutesDraft, setCustomMinutesDraft] = useState<string | null>(
    null,
  );
  const [quickNote, setQuickNote] = useState('');
  const [savingLoot, setSavingLoot] = useState(false);
  const [lootError, setLootError] = useState<string | null>(null);

  const isCompleted = state.status === 'completed';
  const effectiveSyncError =
    syncError !== undefined ? syncError : (state.syncError ?? null);
  const hasPendingSettlement = Boolean(state.pendingSettlement);
  const isSynced =
    isCompleted &&
    !settling &&
    !effectiveSyncError &&
    !hasPendingSettlement &&
    Boolean(lastSettled);
  const preservePendingOnClose =
    isCompleted &&
    (settling || Boolean(effectiveSyncError) || hasPendingSettlement);

  const handleDismissAndClose = useCallback(() => {
    setQuickNote('');
    setLootError(null);
    if (isCompleted && !preservePendingOnClose) {
      if (onDismissCompleted) {
        onDismissCompleted();
      } else {
        onReset();
      }
    }
    onClose();
  }, [
    isCompleted,
    preservePendingOnClose,
    onClose,
    onDismissCompleted,
    onReset,
  ]);

  if (!open) return null;

  const customMinutes = customMinutesDraft ?? String(state.durationMinutes);
  const pillarDefaultMinutes = prefs.focus_defaults[state.pillar];
  const presetDurations = Array.from(
    new Set([2, pillarDefaultMinutes, ...PRESET_DURATIONS]),
  ).sort((a, b) => a - b);

  const isStopwatch = state.mode === 'stopwatch';
  const isLocked = state.status === 'running' || state.status === 'paused';
  const isRunning = state.status === 'running';
  const isPaused = state.status === 'paused';
  const isStopwatchCapped =
    isStopwatch &&
    isPaused &&
    (Boolean(state.stopwatchCapped) || liveElapsedMs >= MAX_STOPWATCH_MS);

  const totalMs = Math.max(1, state.durationMinutes * 60 * 1000);
  const liveRemainingMs =
    isStopwatch || isCompleted ? 0 : Math.max(0, totalMs - liveElapsedMs);
  const elapsedMinutes = getElapsedWholeMinutes(liveElapsedMs);
  const settledMinutes =
    lastSettled?.durationMinutes ??
    state.pendingSettlement?.durationMinutes ??
    Math.max(1, elapsedMinutes);

  // Honest elapsed progress fraction (NEVER fakes 100% / 25m when only 10m elapsed)
  const elapsedFraction =
    state.status === 'idle'
      ? 0
      : isStopwatch
        ? Math.max(
            liveElapsedMs > 0 ? 0.02 : 0,
            Math.min(1, liveElapsedMs / (60 * 60 * 1000)),
          )
        : Math.max(0, Math.min(1, liveElapsedMs / totalMs));

  const ringRadius = 84;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const strokeDashoffset = ringCircumference * (1 - elapsedFraction);

  const meta = PILLAR_META[state.pillar];
  const quickChips = PILLAR_QUICK_NOTE_CHIPS[state.pillar];
  const isTwoMinuteIcebreaker = !isStopwatch && state.durationMinutes <= 2;
  const icebreakerSpec =
    state.pillar === 'thinking' ? null : TWO_MINUTE_ICEBREAKERS[state.pillar];
  const canSettleEarly =
    isLocked && (isTwoMinuteIcebreaker || liveElapsedMs >= 60_000);

  const mainClockText = isStopwatch
    ? formatElapsedClockMs(liveElapsedMs)
    : isCompleted
      ? formatElapsedClockMs(liveElapsedMs)
      : formatClockMs(liveRemainingMs);

  const dialSubtitle = isStopwatch
    ? isRunning
      ? `正计时 · 已专注 ${formatElapsedClockMs(liveElapsedMs)}`
      : isStopwatchCapped
        ? `已达 4 小时上限 · ${formatElapsedClockMs(liveElapsedMs)}`
        : isPaused
          ? `已暂停 · 已专注 ${formatElapsedClockMs(liveElapsedMs)}`
          : isCompleted
            ? `本轮已专注 ${settledMinutes} 分钟`
            : '自由正计时 · 满 1 分钟可结算'
    : isRunning
      ? formatElapsedShortLabel(liveElapsedMs, state.durationMinutes, false)
      : isPaused
        ? `已暂停 · ${formatElapsedShortLabel(liveElapsedMs, state.durationMinutes, false)}`
        : isCompleted
          ? `已专注 ${settledMinutes}m / ${state.durationMinutes}m`
          : `目标 ${state.durationMinutes} 分钟`;

  function handleApplyCustom() {
    const parsed = Number(customMinutes);
    setCustomMinutesDraft(null);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 240) return;
    onChangeDuration(Math.round(parsed));
  }

  async function handleSaveQuickLoot() {
    const trimmed = quickNote.trim();
    if (!trimmed || savingLoot) return;

    setSavingLoot(true);
    setLootError(null);
    try {
      // Omit duration_minutes because /api/pomodoro already recorded focus_sessions
      const body: QuickLootCheckoutRequest = {
        mode: 'quick_loot',
        pillar: state.pillar,
        title: trimmed.slice(0, 60),
        loot_summary: `${meta.shortLabel}专注 ${settledMinutes}m：${trimmed}`.slice(
          0,
          500,
        ),
        tags: [state.pillar, 'pomodoro', 'quick_loot'],
        notes: `来自 ${settledMinutes} 分钟专注番茄钟随手速记。`,
      };

      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (res.status === 401) {
        setLootError('登录已失效，解锁后可继续保存速记');
        onUnauthorized?.();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | CheckoutResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        setLootError(
          data && !data.ok && data.error
            ? data.error
            : '速记入库失败，请稍后重试',
        );
        return;
      }

      onNotify?.({
        message: `已顺手记一笔「${meta.shortLabel}」战利品`,
        xp: data.xp_earned,
        tone: 'success',
      });
      onLootSaved?.();
      handleDismissAndClose();
    } catch {
      setLootError('网络异常，速记暂未保存');
    } finally {
      setSavingLoot(false);
    }
  }

  function handleOpenFullCheckout() {
    const targetPillar = state.pillar;
    setQuickNote('');
    setLootError(null);
    if (isCompleted) {
      if (onDismissCompleted) {
        onDismissCompleted();
      } else {
        onReset();
      }
    }
    onClose();
    onGoToCheckout(targetPillar);
  }

  function handleStartOrResume() {
    setQuickNote('');
    setLootError(null);
    onStart();
  }

  return (
    <ModalShell
      open={open}
      onClose={handleDismissAndClose}
      ariaLabel="专注番茄钟"
      panelClassName="surface-elevated relative max-h-[92dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-t-3xl p-5 pb-safe sm:rounded-2xl sm:p-6"
    >
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <PillarEmblemSvg pillar={state.pillar} className="h-9 w-9" />
            <div>
              <h2 className="text-sm font-bold text-ink sm:text-base">
                专注番茄钟
              </h2>
              <p className="text-[11px] text-ink-muted">
                真实耗时追踪 · 切屏与锁屏零漂移
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => testTimerChime()}
              title="立即解锁音频并试听计时结束提示音"
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center gap-1.5 whitespace-nowrap px-2.5 text-xs text-ink sm:min-h-0 sm:min-w-0 sm:h-8 sm:text-[11px]"
            >
              <BellRing className="h-3.5 w-3.5 text-amber-ink" />
              <span>试听</span>
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              title={state.muted ? '取消静音' : '静音提示音'}
              aria-label={state.muted ? '取消静音' : '静音提示音'}
              className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-ink-2 sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
            >
              {state.muted ? (
                <VolumeX className="h-4 w-4 text-coral-ink" />
              ) : (
                <Volume2 className="h-4 w-4 text-mint-ink" />
              )}
            </button>
            <button
              type="button"
              onClick={handleDismissAndClose}
              title={isCompleted ? '收下并关闭番茄钟' : '收起番茄钟'}
              aria-label={isCompleted ? '收下并关闭番茄钟' : '收起番茄钟'}
              className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-ink-2 sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Mode Toggle: Countdown vs Stopwatch (disabled when running, paused, or completed) */}
        {onChangeMode && !isLocked && !isCompleted && (
          <div className="tactile-well mt-3.5 grid grid-cols-2 gap-1 rounded-2xl p-1">
            <button
              type="button"
              disabled={isLocked || isCompleted}
              onClick={() => onChangeMode('countdown')}
              aria-pressed={!isStopwatch}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition disabled:opacity-50 sm:min-h-0 sm:h-8 ${
                !isStopwatch
                  ? 'border border-amber-accent/45 bg-amber-accent/16 text-amber-ink dark:shadow-[inset_0_1px_0_rgba(255,236,184,0.2)]'
                  : 'border border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              <Timer className="h-3.5 w-3.5" />
              <span>倒计时</span>
            </button>
            <button
              type="button"
              disabled={isLocked || isCompleted}
              onClick={() => onChangeMode('stopwatch')}
              aria-pressed={isStopwatch}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition disabled:opacity-50 sm:min-h-0 sm:h-8 ${
                isStopwatch
                  ? 'border border-mint-accent/45 bg-mint-accent/16 text-mint-ink dark:shadow-[inset_0_1px_0_rgba(190,255,238,0.2)]'
                  : 'border border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>正计时</span>
            </button>
          </div>
        )}

        {/* Colorful Pillar Chips */}
        <div className="mt-3.5">
          <div className="grid grid-cols-5 gap-1.5">
            {ALL_PILLARS.map((p) => {
              const pMeta = PILLAR_META[p];
              const selected = state.pillar === p;
              return (
                <button
                  key={p}
                  type="button"
                  disabled={isRunning || isCompleted}
                  onClick={() => onChangePillar(p)}
                  className={`flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 rounded-xl border px-1 text-xs font-semibold transition disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-9 ${
                    selected
                      ? `${pMeta.accentBorder} ${pMeta.accentBgSoft} text-ink dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`
                      : 'border-hairline bg-well text-ink-muted hover:border-hairline-strong hover:text-ink'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${pMeta.dotColor}`}
                  />
                  <span className="truncate">{pMeta.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2-Minute Icebreaker Concrete Micro-Action Guide (Atomic Habits · Easy) */}
        {isTwoMinuteIcebreaker && !isCompleted && icebreakerSpec && (
          <div className="mt-3 rounded-2xl border border-amber-accent/35 bg-amber-accent/[0.09] px-3.5 py-2.5 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <p className="font-bold text-amber-ink">
                  2 分钟破冰目标 · {icebreakerSpec.label}
                </p>
                <p className="leading-snug text-ink">
                  {icebreakerSpec.microAction}
                </p>
              </div>
              {isRunning && (
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center whitespace-nowrap px-2.5 text-[11px] font-bold text-ink sm:min-h-[30px]"
                >
                  去实操
                </button>
              )}
            </div>
          </div>
        )}

        {/* Sculpted Circular Progress Ring Dial */}
        <div className="my-4 flex flex-col items-center justify-center">
          <div className="tactile-well relative flex h-52 w-52 items-center justify-center rounded-full p-2 sm:h-56 sm:w-56">
            <svg
              className="h-full w-full -rotate-90"
              viewBox="0 0 200 200"
              aria-hidden="true"
            >
              <defs>
                <linearGradient
                  id="pomo-ring-active"
                  x1="0%"
                  y1="0%"
                  x2="100%"
                  y2="100%"
                >
                  <stop offset="0%" stopColor="#ffb627" />
                  <stop offset="100%" stopColor="#ff5c5c" />
                </linearGradient>
                <linearGradient
                  id="pomo-ring-done"
                  x1="0%"
                  y1="0%"
                  x2="100%"
                  y2="100%"
                >
                  <stop offset="0%" stopColor="#1eb88f" />
                  <stop offset="100%" stopColor="#3de0b6" />
                </linearGradient>
              </defs>

              {/* Subtle 12-hour studio dial ticks */}
              {DIAL_TICKS.map((idx) => (
                <line
                  key={idx}
                  x1="100"
                  y1="7"
                  x2="100"
                  y2={idx % 3 === 0 ? '13' : '10.5'}
                  stroke="var(--border-strong)"
                  strokeWidth={idx % 3 === 0 ? '1.8' : '1.2'}
                  strokeLinecap="round"
                  transform={`rotate(${idx * 30} 100 100)`}
                />
              ))}

              {/* Track ring */}
              <circle
                cx="100"
                cy="100"
                r={ringRadius}
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="8"
              />

              {/* Honest Elapsed Progress Ring */}
              <circle
                cx="100"
                cy="100"
                r={ringRadius}
                fill="none"
                stroke={
                  isCompleted
                    ? effectiveSyncError
                      ? '#ff5c5c'
                      : isSynced
                        ? 'url(#pomo-ring-done)'
                        : '#ffb627'
                    : isRunning
                      ? isStopwatch
                        ? 'url(#pomo-ring-done)'
                        : 'url(#pomo-ring-active)'
                      : isStopwatchCapped
                        ? '#ffb627'
                        : 'rgba(152,162,190,0.48)'
                }
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={strokeDashoffset}
                className="transition-[stroke-dashoffset] duration-300 ease-linear"
              />
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
              <span
                className={`mb-1.5 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.accentBorder} ${meta.accentBgSoft} ${meta.accentText}`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isRunning
                      ? 'live-pulse-dot bg-amber-accent text-amber-ink'
                      : meta.dotColor
                  }`}
                />
                <span>{meta.shortLabel}</span>
              </span>

              <span className="font-mono text-[40px] font-bold leading-none tracking-tight tabular-nums text-ink sm:text-[42px]">
                {mainClockText}
              </span>

              <span className="mt-2 font-mono text-[11.5px] font-medium tabular-nums text-ink-2">
                {dialSubtitle}
              </span>
            </div>
          </div>
        </div>

        {/* Duration Selector (Countdown Idle) or Stopwatch Hint */}
        {!isLocked && !isCompleted && (
          isStopwatch ? (
            <div className="tactile-well mb-4 rounded-2xl px-3.5 py-2.5 text-center text-xs text-ink-muted">
              自由正计时：专注满 1 分钟后随时可点击「结算」按实际分钟入库
            </div>
          ) : (
            <div className="tactile-well mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl p-2">
              <div className="flex items-center gap-1.5">
                {presetDurations.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      setCustomMinutesDraft(null);
                      onChangeDuration(mins);
                    }}
                    title={
                      mins === 2
                        ? '2 分钟破冰版（原子习惯 · 简便易行）'
                        : mins === pillarDefaultMinutes
                          ? `${meta.shortLabel}默认专注时长`
                          : `设定为 ${mins} 分钟`
                    }
                    className={`min-h-[40px] min-w-[40px] whitespace-nowrap rounded-xl px-3 text-xs font-bold tabular-nums transition sm:min-h-0 sm:min-w-0 sm:h-8 sm:px-3.5 ${
                      state.durationMinutes === mins
                        ? 'border border-amber-accent/45 bg-amber-accent/18 text-amber-ink dark:shadow-[inset_0_1px_0_rgba(255,236,184,0.2)]'
                        : 'border border-transparent text-ink-muted hover:text-ink'
                    }`}
                  >
                    {mins === 2 ? '2m 破冰' : `${mins}m`}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={240}
                  value={customMinutes}
                  onChange={(e) => setCustomMinutesDraft(e.target.value)}
                  onBlur={handleApplyCustom}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleApplyCustom();
                    }
                  }}
                  aria-label="自定义专注分钟数"
                  className="input-obsidian h-10 w-16 rounded-xl px-2 text-center font-mono text-xs font-semibold tabular-nums sm:h-8"
                />
                <button
                  type="button"
                  onClick={handleApplyCustom}
                  className="btn-secondary min-h-[40px] min-w-[40px] whitespace-nowrap px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-8"
                >
                  设定
                </button>
              </div>
            </div>
          )
        )}

        {/* Stopwatch 4-Hour Overnight Cap Inline Notice */}
        {isStopwatchCapped && (
          <div
            role="status"
            className="mb-4 flex items-start gap-2 rounded-2xl border border-amber-accent/45 bg-amber-accent/12 px-3.5 py-2.5 text-xs text-amber-ink"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-ink" />
            <span className="leading-relaxed">
              正计时已达 4 小时上限并自动暂停，请确认结算或重置丢弃
            </span>
          </div>
        )}

        {/* Completion Settlement + Sync Retry OR Zero-Friction Inline Quick-Loot Banner */}
        {isCompleted && (
          <div
            className={`tactile-card mb-4 rounded-2xl p-3.5 ${
              effectiveSyncError
                ? 'border-coral-accent/45'
                : isSynced
                  ? 'border-mint-accent/40'
                  : 'border-amber-accent/40'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {settling ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-ink" />
                ) : effectiveSyncError ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-coral-ink" />
                ) : isSynced ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-mint-ink" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-ink" />
                )}
                <span className="truncate text-xs font-semibold text-ink">
                  {settling
                    ? '正在结算实际专注时长…'
                    : effectiveSyncError
                      ? `${settledMinutes}m「${meta.shortLabel}」专注尚未同步`
                      : isSynced
                        ? lastSettled?.localOnly
                          ? `本地已完成 ${settledMinutes}m「${meta.shortLabel}」专注`
                          : `已完成 ${settledMinutes}m「${meta.shortLabel}」专注并入库`
                        : `${settledMinutes}m「${meta.shortLabel}」专注待同步确认`}
                </span>
              </div>

              {effectiveSyncError ? (
                <span className="shrink-0 rounded-lg border border-coral-accent/40 bg-coral-accent/16 px-2 py-0.5 text-[11px] font-bold text-coral-ink">
                  未入库
                </span>
              ) : isSynced && lastSettled ? (
                lastSettled.localOnly ? (
                  <span className="shrink-0 rounded-lg border border-sky-accent/35 bg-sky-accent/14 px-2 py-0.5 text-[11px] font-bold text-sky-ink">
                    本地完成
                  </span>
                ) : (
                  <span className="shrink-0 rounded-lg border border-amber-accent/35 bg-amber-accent/16 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-amber-ink">
                    +{lastSettled.xpEarned} XP
                  </span>
                )
              ) : !settling ? (
                <span className="shrink-0 rounded-lg border border-amber-accent/35 bg-amber-accent/14 px-2 py-0.5 text-[11px] font-bold text-amber-ink">
                  待同步
                </span>
              ) : null}
            </div>

            {(state.durationMinutes <= 2 || settledMinutes <= 2) &&
              pillarDefaultMinutes > 2 && (
                <button
                  type="button"
                  onClick={() => {
                    setQuickNote('');
                    setLootError(null);
                    onStart(state.pillar, pillarDefaultMinutes);
                    onNotify?.({
                      message: `已破冰！无缝续接 ${pillarDefaultMinutes}m 常规「${meta.shortLabel}」番茄钟`,
                      tone: 'info',
                    });
                  }}
                  className="btn-mango mt-3 flex min-h-[44px] w-full items-center justify-center gap-1.5 px-3 text-xs font-extrabold sm:min-h-0 sm:h-10"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>
                    已破冰！顺势续接 {pillarDefaultMinutes}m 常规「{meta.shortLabel}」番茄钟
                  </span>
                </button>
              )}

            {(effectiveSyncError || (!settling && !isSynced)) && (
              <div className="mt-2.5 space-y-2.5">
                {effectiveSyncError && (
                  <p className="rounded-xl border border-coral-accent/25 bg-coral-accent/10 px-3 py-2 text-xs leading-relaxed text-coral-ink">
                    {effectiveSyncError}
                  </p>
                )}

                <div className="flex flex-col gap-2 sm:flex-row">
                  {onRetrySettlement && (
                    <button
                      type="button"
                      disabled={settling}
                      onClick={() => void onRetrySettlement()}
                      className="btn-mango flex min-h-[44px] flex-1 items-center justify-center gap-1.5 px-3 text-xs font-bold disabled:opacity-50 sm:min-h-0 sm:h-9"
                    >
                      {settling ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      <span>重试同步</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClose}
                    className="btn-secondary flex min-h-[44px] flex-1 items-center justify-center gap-1.5 px-3 text-xs font-semibold text-ink sm:min-h-0 sm:h-9"
                  >
                    <span>先收起（保留记录）</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setQuickNote('');
                    setLootError(null);
                    if (onDismissCompleted) {
                      onDismissCompleted();
                    } else {
                      onReset();
                    }
                    onClose();
                  }}
                  className="btn-tertiary flex min-h-[40px] w-full items-center justify-center rounded-xl text-[11.5px] text-ink-muted hover:text-ink sm:min-h-0 sm:h-8"
                >
                  忽略本次同步并关闭
                </button>
              </div>
            )}

            {isSynced && (
              <>
                {/* 1-Tap Pillar Quick-Note Chips */}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {quickChips.map((chip) => {
                    const active = quickNote.trim() === chip;
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => {
                          setLootError(null);
                          setQuickNote(active ? '' : chip);
                        }}
                        className={`min-h-[40px] min-w-[40px] rounded-xl border px-2.5 text-xs font-medium transition sm:min-h-0 sm:min-w-0 sm:h-7 sm:text-[11px] ${
                          active
                            ? `${meta.accentBorder} ${meta.accentBgSoft} text-ink`
                            : 'border-hairline bg-well text-ink-2 hover:border-hairline-strong hover:text-ink'
                        }`}
                      >
                        {chip}
                      </button>
                    );
                  })}
                </div>

                {/* Compact 1-Line Quick-Note Input */}
                <div className="mt-2.5">
                  <input
                    type="text"
                    value={quickNote}
                    onChange={(e) => {
                      setLootError(null);
                      setQuickNote(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && quickNote.trim()) {
                        e.preventDefault();
                        void handleSaveQuickLoot();
                      }
                    }}
                    placeholder={`刚才这 ${settledMinutes} 分钟做了什么？选填`}
                    aria-label="顺手记录本次专注战利品"
                    className="input-obsidian h-10 w-full rounded-xl px-3 text-xs"
                  />
                  {lootError && (
                    <p className="mt-1.5 text-[11px] font-medium text-coral-ink">
                      {lootError}
                    </p>
                  )}
                </div>

                {/* Primary Post-Focus Actions: Save Quick-Loot OR Claim & Close */}
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    disabled={!quickNote.trim() || savingLoot}
                    onClick={() => void handleSaveQuickLoot()}
                    className="btn-mint flex min-h-[42px] flex-1 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-45 sm:min-h-0 sm:h-9"
                  >
                    {savingLoot ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>顺手记一笔 +30 XP</span>
                  </button>

                  <button
                    type="button"
                    disabled={savingLoot}
                    onClick={handleDismissAndClose}
                    className={`${
                      quickNote.trim()
                        ? 'btn-secondary text-ink'
                        : 'btn-mango'
                    } flex min-h-[42px] flex-1 items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-9`}
                  >
                    <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                    <span>
                      {lastSettled && !lastSettled.localOnly
                        ? `收下 +${lastSettled.xpEarned} XP 并关闭`
                        : '收下并关闭'}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleOpenFullCheckout}
                  className="btn-tertiary mt-2 flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl text-xs sm:min-h-0 sm:h-8 sm:text-[11px]"
                >
                  <ReceiptText className="h-3.5 w-3.5" />
                  <span>打开「{meta.shortLabel}」完整结账框深度复盘</span>
                </button>
              </>
            )}
          </div>
        )}

        {/* Tactile 3D-Lip Controls */}
        <div className="flex items-center gap-2">
          {isRunning ? (
            <button
              type="button"
              onClick={onPause}
              className="btn-secondary flex h-11 flex-1 items-center justify-center gap-2 text-xs font-bold text-ink"
            >
              <Pause className="h-4 w-4 text-amber-ink" />
              <span>暂停计时</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={isStopwatchCapped || preservePendingOnClose}
              onClick={handleStartOrResume}
              className={`${
                isCompleted || isStopwatchCapped
                  ? 'btn-secondary text-ink'
                  : 'btn-primary'
              } flex h-11 flex-1 items-center justify-center gap-2 text-xs font-bold disabled:opacity-45`}
            >
              <Play className="h-4 w-4 fill-current" />
              <span>
                {isStopwatchCapped
                  ? '已达 4 小时上限'
                  : isPaused
                    ? '继续专注'
                    : isCompleted
                      ? '再来一轮'
                      : isStopwatch
                        ? '开始正计时专注'
                        : `开始 ${state.durationMinutes} 分钟专注`}
              </span>
            </button>
          )}

          {isLocked && onFinishEarly && (
            <button
              type="button"
              onClick={onFinishEarly}
              title={
                canSettleEarly
                  ? isTwoMinuteIcebreaker
                    ? '提前完成 2 分钟破冰并解锁续接常规番茄钟'
                    : `按实际已专注的 ${elapsedMinutes} 分钟提前结算入库`
                  : '专注不足 1 分钟，点击取消本次计时'
              }
              className={`${
                canSettleEarly
                  ? 'btn-mint'
                  : 'btn-secondary text-ink-2'
              } flex h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs font-bold`}
            >
              {canSettleEarly ? (
                <Flag className="h-3.5 w-3.5" />
              ) : (
                <X className="h-3.5 w-3.5" />
              )}
              <span>
                {canSettleEarly
                  ? isTwoMinuteIcebreaker
                    ? '提前完成破冰'
                    : isStopwatch
                      ? `结算 ${elapsedMinutes}m`
                      : `提前结算 ${elapsedMinutes}m`
                  : '取消计时'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setQuickNote('');
              setLootError(null);
              onReset();
            }}
            title="重置计时器"
            aria-label="重置计时器"
            className="btn-secondary flex h-11 w-11 shrink-0 items-center justify-center text-ink-2"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-center text-[11px] text-ink-muted">
          {!prefs.timer_sound_enabled && !prefs.timer_vibration_enabled
            ? '提示音与震动已在设置中关闭'
            : !prefs.timer_sound_enabled
              ? '提示音已在设置中关闭 · 震动提醒已开启'
              : 'iPhone 开启侧边静音拨片时网页音会被静音'}
        </p>
    </ModalShell>
  );
}
