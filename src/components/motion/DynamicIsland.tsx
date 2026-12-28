'use client';

import {
  memo,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  AlertTriangle,
  Check,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  MAX_STOPWATCH_MS,
  formatElapsedClockMs,
  getElapsedWholeMinutes,
  usePomodoroElapsedMs,
  type LastSettledSession,
  type PomodoroState,
} from '@/lib/pomodoro-store';
import { resolveDynamicIslandState } from '@/lib/motion';
import { PILLAR_META, formatClockMs } from '@/lib/ui-meta';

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

export interface DynamicIslandProps {
  state: PomodoroState;
  settling?: boolean;
  syncError?: string | null;
  lastSettled?: LastSettledSession | null;
  onRetrySettlement?: () => void;
  onExpand: () => void;
  onStart: () => void;
  onPause: () => void;
  onDismiss?: () => void;
  onFinishEarly?: () => void;
  modalOpen?: boolean;
  /** Suppresses idle mini-capsule on mobile viewports where another fixed bottom bar (e.g. Fitness RestTimer) occupies the slot */
  suppressIdle?: boolean;
  /** P0-20: On mobile (< lg), yields the single bottom activity slot when Fitness RestTimer owns it (desktop lg+ unaffected) */
  hideOnMobile?: boolean;
  /** Centers desktop fixed capsule cleanly within the main workspace pane */
  sidebarCollapsed?: boolean;
}

/**
 * CompoundOS V13 — Dynamic Island Morphing Capsule (3 States: idle -> active -> completed)
 * Lives strictly in a `fixed` layer so it adds ZERO document flow height.
 * Smoothly transitions width, height, border-radius, and background-color (480ms cubic-bezier(0.22,1,0.36,1)).
 */
export const DynamicIsland = memo(function DynamicIsland({
  state,
  settling,
  syncError,
  lastSettled,
  onRetrySettlement,
  onExpand,
  onStart,
  onPause,
  onDismiss,
  onFinishEarly,
  modalOpen,
  suppressIdle = false,
  hideOnMobile = false,
  sidebarCollapsed = false,
}: DynamicIslandProps) {
  const isMobileViewport = useIsMobileViewport();
  const isIdle = state.status === 'idle';
  const isRunning = state.status === 'running';
  const isPaused = state.status === 'paused';
  const isCompleted = state.status === 'completed';
  const isStopwatch = state.mode === 'stopwatch';

  const liveElapsedMs = usePomodoroElapsedMs(state, !isIdle);
  const [localDismissedKey, setLocalDismissedKey] = useState<string | null>(
    null,
  );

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

  const isDismissedCompleted =
    isCompleted &&
    !isUnsyncedCompleted &&
    completedKey !== null &&
    localDismissedKey === completedKey;

  // Auto-return from completed state back to idle after brief celebration display
  useEffect(() => {
    if (
      !isCompleted ||
      modalOpen ||
      settling ||
      effectiveSyncError ||
      hasPendingSettlement ||
      isDismissedCompleted
    ) {
      return;
    }

    const timeoutMs = isMobileViewport ? 8_000 : 5_500;
    const timerId = window.setTimeout(() => {
      if (onDismiss) {
        onDismiss();
      } else if (completedKey) {
        setLocalDismissedKey(completedKey);
      }
    }, timeoutMs);

    return () => window.clearTimeout(timerId);
  }, [
    isCompleted,
    modalOpen,
    settling,
    effectiveSyncError,
    hasPendingSettlement,
    isDismissedCompleted,
    isMobileViewport,
    onDismiss,
    completedKey,
  ]);

  const morphState = isDismissedCompleted
    ? 'idle'
    : resolveDynamicIslandState(state.status);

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

  const progressPercent = isIdle
    ? 0
    : isStopwatch
      ? Math.max(0, Math.min(100, (liveElapsedMs / (60 * 60 * 1000)) * 100))
      : Math.max(0, Math.min(100, (liveElapsedMs / totalMs) * 100));

  const xpEarned = lastSettled?.xpEarned ?? 0;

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

  // Mobile (< lg) idle docks as a quiet top-rim ear flush onto the floating dock's right shoulder
  // (0px extra vertical occlusion above the center '+' FAB crown), while desktop (>= lg) preserves
  // the centered floating mini-capsule. Active & completed morph smoothly into the full center island.
  const isIdleHiddenOnMobile =
    morphState === 'idle' && suppressIdle && isMobileViewport;
  const isMobileIdleDocked = morphState === 'idle';

  const islandSizeClass =
    morphState === 'idle'
      ? suppressIdle
        ? 'h-[20px] w-[76px] rounded-t-lg rounded-b-none opacity-0 pointer-events-none lg:h-[28px] lg:w-[128px] lg:rounded-full lg:opacity-100 lg:pointer-events-auto'
        : 'h-[20px] w-[76px] rounded-t-lg rounded-b-none opacity-100 pointer-events-auto lg:h-[28px] lg:w-[128px] lg:rounded-full'
      : morphState === 'completed'
        ? 'h-[60px] w-[332px] sm:w-[356px] rounded-[20px] opacity-100 pointer-events-auto'
        : 'h-[56px] w-[312px] sm:w-[344px] rounded-[20px] opacity-100 pointer-events-auto';

  const islandSurfaceClass =
    morphState === 'completed'
      ? effectiveSyncError
        ? 'border border-[#FFB5A0]/22 bg-[#3B1E1B] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_18px_38px_-12px_rgba(59,30,27,0.72)]'
        : 'border border-[#86F2C9]/22 bg-[#19382F] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_18px_38px_-12px_rgba(25,56,47,0.72)]'
      : morphState === 'idle'
        ? 'border border-b-0 border-white/[0.12] bg-[rgba(28,42,43,0.95)] dark:bg-[rgba(20,24,38,0.95)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] lg:border-b lg:border-white/[0.15] lg:bg-[rgba(24,38,40,0.92)] dark:lg:bg-[rgba(21,26,41,0.94)] lg:shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_8px_22px_-8px_rgba(12,20,24,0.52)] hover:bg-[rgba(28,42,43,0.99)] dark:hover:bg-[rgba(27,33,52,0.98)]'
        : 'border border-white/[0.14] bg-[rgba(24,38,40,0.95)] dark:bg-[rgba(19,23,36,0.96)] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_18px_38px_-12px_rgba(12,20,24,0.68)]';

  const srStatusAnnouncement =
    morphState === 'completed'
      ? effectiveSyncError
        ? `${meta.shortLabel}专注同步失败`
        : settling
          ? `正在同步 ${meta.shortLabel} 专注 ${completedMinutes} 分钟`
          : `${meta.shortLabel}专注 ${completedMinutes} 分钟已完成${xpEarned > 0 ? `，获得 ${xpEarned} XP` : ''}`
      : morphState === 'active'
        ? isStopwatchCapped
          ? `${meta.shortLabel}正计时已达 4 小时上限`
          : isPaused
            ? `${meta.shortLabel}专注已暂停`
            : `${meta.shortLabel}专注进行中`
        : '';

  return (
    <div
      data-island-expanded={morphState !== 'idle' ? 'true' : 'false'}
      className={`mobile-floating-capsule pointer-events-none fixed z-40 ${
        isMobileIdleDocked
          ? 'inset-x-3 mx-auto max-w-md justify-end pr-7 lg:inset-x-0 lg:mx-0 lg:max-w-none lg:justify-center lg:px-3'
          : 'inset-x-0 justify-center px-3'
      } lg:right-0 ${
        hideOnMobile ? 'hidden lg:flex' : 'flex'
      } ${
        sidebarCollapsed ? 'lg:left-[64px]' : 'lg:left-[240px]'
      }`}
    >
      {/* 仅在离散状态切换时播报，避免 1Hz 倒计时每秒轰炸读屏器 */}
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {srStatusAnnouncement}
      </span>
      <div
        data-v13-morph-state={morphState}
        data-v13-mobile-docked={isMobileIdleDocked ? 'true' : 'false'}
        data-v13-idle-suppressed={suppressIdle && morphState === 'idle' ? 'mobile' : 'false'}
        data-dark-surface="true"
        data-testid="v13-dynamic-island"
        className={`v13-dynamic-island relative flex max-w-[calc(100vw-24px)] items-center overflow-hidden backdrop-blur-md lg:backdrop-blur-xl ${islandSizeClass} ${islandSurfaceClass}`}
      >
        {morphState === 'idle' ? (
          <button
            type="button"
            tabIndex={isIdleHiddenOnMobile ? -1 : 0}
            aria-hidden={isIdleHiddenOnMobile ? 'true' : undefined}
            aria-label="打开专注番茄钟"
            title="点击展开专注番茄钟"
            onClick={onExpand}
            className="v13-jelly flex h-full w-full items-center justify-center gap-1.5 px-2 text-[10px] font-semibold tracking-[0.01em] text-white/90 lg:px-3 lg:text-[11px] lg:font-bold lg:text-white"
          >
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#E6A94D] shadow-[0_0_6px_rgba(230,169,77,0.75)]"
            />
            <span className="whitespace-nowrap lg:hidden">专注</span>
            <span className="hidden whitespace-nowrap lg:inline">专注就绪</span>
          </button>
        ) : morphState === 'completed' ? (
          <div className="flex w-full items-center justify-between gap-2 px-3">
            <button
              type="button"
              onClick={onExpand}
              className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 text-left"
            >
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
                  effectiveSyncError
                    ? 'bg-[#E07A5F]/25 text-[#FFB5A0]'
                    : 'bg-[#4B8B73]/35 text-[#86F2C9]'
                }`}
              >
                {settling ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : effectiveSyncError ? (
                  <AlertTriangle className="h-3.5 w-3.5" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
              </span>

              <div className="min-w-0">
                <p className="truncate text-xs font-extrabold leading-tight text-white">
                  {effectiveSyncError
                    ? `${meta.shortLabel} · 同步失败`
                    : settling
                      ? `正在同步 ${completedMinutes}m…`
                      : `已入账${xpEarned > 0 ? ` +${xpEarned} XP` : ''}`}
                </p>
                <p className="mt-0.5 truncate font-mono text-[10.5px] leading-tight tabular-nums text-white/80">
                  {effectiveSyncError
                    ? effectiveSyncError
                    : `${meta.shortLabel}专注 ${completedMinutes}m`}
                </p>
              </div>
            </button>

            <div className="flex shrink-0 items-center gap-1.5">
              {effectiveSyncError || hasPendingSettlement ? (
                <button
                  type="button"
                  disabled={Boolean(settling)}
                  onClick={() =>
                    onRetrySettlement ? onRetrySettlement() : onExpand()
                  }
                  className="v13-jelly inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[#E6A94D] px-2.5 text-xs font-extrabold text-[#1C2A2B] disabled:opacity-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>重试</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onExpand}
                    className="v13-jelly inline-flex min-h-[36px] items-center justify-center whitespace-nowrap rounded-xl bg-[#4B8B73] px-2.5 text-xs font-bold text-white"
                  >
                    记一笔
                  </button>
                  <button
                    type="button"
                    onClick={handleDismissCapsule}
                    title="收下并关闭"
                    aria-label="收下并关闭"
                    className="v13-jelly flex h-10 w-10 items-center justify-center rounded-xl bg-white/12 text-white/90 hover:bg-white/20 sm:h-9 sm:w-9"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="flex w-full items-center justify-between gap-2 px-3">
            <button
              type="button"
              onClick={onExpand}
              className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 text-left"
            >
              <span
                className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                  isRunning
                    ? 'live-pulse-dot bg-[#E6A94D] text-[var(--brand-amber)]'
                    : isStopwatchCapped
                      ? 'bg-[#E6A94D]'
                      : 'bg-white/55'
                }`}
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-bold leading-tight text-white">
                  {meta.shortLabel}
                  {isStopwatchCapped
                    ? ' · 已达 4h 上限'
                    : isPaused
                      ? ' · 已暂停'
                      : isStopwatch
                        ? ' · 正计时'
                        : ' · 专注中'}
                </p>
                <p className="mt-0.5 truncate font-mono text-[10.5px] leading-tight tabular-nums text-white/75">
                  {isStopwatch
                    ? `已专注 ${formatElapsedClockMs(liveElapsedMs)}`
                    : `目标 ${state.durationMinutes}m`}
                </p>
              </div>
            </button>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={onExpand}
                title="展开番茄钟面板"
                aria-label="展开番茄钟面板"
                className="min-h-[38px] min-w-[46px] px-1 font-mono text-sm font-extrabold tabular-nums text-[#F8D48B]"
              >
                {isStopwatch
                  ? formatElapsedClockMs(liveElapsedMs)
                  : formatClockMs(liveRemainingMs)}
              </button>

              {canFinishEarly && onFinishEarly && (
                <button
                  type="button"
                  onClick={onFinishEarly}
                  title={
                    isTwoMinuteIcebreaker
                      ? '提前完成 2 分钟破冰'
                      : `提前结算 ${elapsedMinutes} 分钟`
                  }
                  aria-label={
                    isTwoMinuteIcebreaker
                      ? '提前完成 2 分钟破冰'
                      : `提前结算 ${elapsedMinutes} 分钟`
                  }
                  className="v13-jelly flex h-10 w-10 items-center justify-center rounded-xl bg-[#4B8B73] text-white sm:h-9 sm:w-9"
                >
                  <Check className="h-4 w-4 stroke-[2.6]" />
                </button>
              )}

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
                      ? '已达 4 小时上限，展开处理'
                      : '继续番茄钟'
                }
                aria-label={
                  isRunning
                    ? '暂停番茄钟'
                    : isStopwatchCapped
                      ? '展开确认结算或重置'
                      : '继续番茄钟'
                }
                className={`v13-jelly flex h-10 w-10 items-center justify-center rounded-xl sm:h-9 sm:w-9 ${
                  isRunning
                    ? 'bg-white/14 text-[#F8D48B]'
                    : 'bg-[#E6A94D] text-[#1C2A2B]'
                }`}
              >
                {isRunning ? (
                  <Pause className="h-4 w-4" />
                ) : isStopwatchCapped ? (
                  <AlertTriangle className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4 fill-current" />
                )}
              </button>
            </div>
          </div>
        )}

        {/* Bottom Elapsed Hairline */}
        {morphState !== 'idle' && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 block h-[2.5px] bg-white/12"
          >
            <span
              className={`block h-full transition-[width] duration-300 ease-linear motion-reduce:transition-none ${
                morphState === 'completed'
                  ? effectiveSyncError
                    ? 'bg-[#E07A5F]'
                    : 'bg-[#74D8B3]'
                  : isRunning
                    ? 'bg-gradient-to-r from-[#E6A94D] to-[#F7D48C]'
                    : 'bg-white/55'
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </span>
        )}
      </div>
    </div>
  );
});
