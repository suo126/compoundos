'use client';

import { memo, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  Check,
  Pause,
  Play,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  MAX_STOPWATCH_MS,
  formatElapsedClockMs,
  getElapsedWholeMinutes,
  usePomodoroElapsedMs,
  type PomodoroState,
} from '@/lib/pomodoro-store';

const DESKTOP_VIEWPORT_QUERY = '(min-width: 1024px)';

function subscribeDesktopViewport(callback: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) {
    return () => {};
  }
  const mql = window.matchMedia(DESKTOP_VIEWPORT_QUERY);
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', callback);
    return () => mql.removeEventListener('change', callback);
  }
  mql.addListener(callback);
  return () => mql.removeListener(callback);
}

function getDesktopViewportSnapshot(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return window.matchMedia(DESKTOP_VIEWPORT_QUERY).matches;
}

function getDesktopViewportServerSnapshot(): boolean {
  return true;
}

function useIsDesktopViewport(): boolean {
  return useSyncExternalStore(
    subscribeDesktopViewport,
    getDesktopViewportSnapshot,
    getDesktopViewportServerSnapshot,
  );
}
import {
  PILLAR_META,
  formatClockMs,
  primeAudioContext,
  testTimerChime,
} from '@/lib/ui-meta';

export interface SidebarFocusPlayerProps {
  state: PomodoroState;
  collapsed: boolean;
  onPlay: () => void;
  onPause: () => void;
  onOpenModal: () => void;
  onFinishEarly?: () => void;
  onDismiss?: () => void;
}

export const SidebarFocusPlayer = memo(function SidebarFocusPlayer({
  state,
  collapsed,
  onPlay,
  onPause,
  onOpenModal,
  onFinishEarly,
  onDismiss,
}: SidebarFocusPlayerProps) {
  const isDesktopViewport = useIsDesktopViewport();
  const liveElapsedMs = usePomodoroElapsedMs(state, isDesktopViewport);
  const [chimeFeedback, setChimeFeedback] = useState(false);
  const chimeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (chimeTimerRef.current !== null) {
        window.clearTimeout(chimeTimerRef.current);
      }
    };
  }, []);

  const isRunning = state.status === 'running';
  const isPaused = state.status === 'paused';
  const isCompleted = state.status === 'completed';
  const isIdle = state.status === 'idle';
  const isStopwatch = state.mode === 'stopwatch';
  const hasSyncError = isCompleted && Boolean(state.syncError);
  const hasPendingSettlement = isCompleted && Boolean(state.pendingSettlement);
  const isUnsyncedCompleted = hasSyncError || hasPendingSettlement;
  const isStopwatchCapped =
    isStopwatch &&
    isPaused &&
    (Boolean(state.stopwatchCapped) || liveElapsedMs >= MAX_STOPWATCH_MS);

  const totalMs = Math.max(1, state.durationMinutes * 60 * 1000);
  const liveRemainingMs =
    isStopwatch || isCompleted ? 0 : Math.max(0, totalMs - liveElapsedMs);
  const isTwoMinuteIcebreaker = !isStopwatch && state.durationMinutes <= 2;
  const elapsedMinutes = getElapsedWholeMinutes(liveElapsedMs);
  const elapsedSeconds = Math.max(0, Math.floor(liveElapsedMs / 1000));
  const completedMinutes = Math.max(1, elapsedMinutes);
  const canFinishEarly =
    (isRunning || isPaused) &&
    (isTwoMinuteIcebreaker || liveElapsedMs >= 60_000) &&
    Boolean(onFinishEarly);

  // Honest elapsed progress bar (NEVER fakes 100% / 25m when only 10m elapsed)
  const progressPercent = isIdle
    ? 0
    : isStopwatch
      ? Math.max(0, Math.min(100, (liveElapsedMs / (60 * 60 * 1000)) * 100))
      : Math.max(0, Math.min(100, (liveElapsedMs / totalMs) * 100));

  const clockText = isStopwatch
    ? isIdle
      ? '00:00'
      : formatElapsedClockMs(liveElapsedMs)
    : isIdle
      ? formatClockMs(totalMs)
      : isCompleted
        ? formatElapsedClockMs(liveElapsedMs)
        : formatClockMs(liveRemainingMs);

  const elapsedMetaText = isStopwatch
    ? isIdle
      ? '正计时'
      : isCompleted
        ? `已专注 ${completedMinutes}m`
        : '正计时'
    : isIdle
      ? '倒计时'
      : isCompleted
        ? `已专注 ${completedMinutes}m/${state.durationMinutes}m`
        : elapsedMinutes >= 1
          ? `已专注 ${elapsedMinutes}m/${state.durationMinutes}m`
          : `已专注 ${elapsedSeconds}s/${state.durationMinutes}m`;

  const pillarMeta = PILLAR_META[state.pillar];
  const statusLabel = isRunning
    ? `${pillarMeta.shortLabel} · ${isStopwatch ? '正计时' : '专注中'}`
    : isStopwatchCapped
      ? `${pillarMeta.shortLabel} · 已达4h上限`
      : isPaused
        ? `${pillarMeta.shortLabel} · 已暂停`
        : isCompleted
          ? hasSyncError
            ? `${pillarMeta.shortLabel} · 同步失败`
            : hasPendingSettlement
              ? `${pillarMeta.shortLabel} · 待同步`
              : `${pillarMeta.shortLabel} · 已完成`
          : `专注 · ${pillarMeta.shortLabel}`;

  function handleTogglePlay() {
    if (isUnsyncedCompleted || isStopwatchCapped) {
      onOpenModal();
      return;
    }
    if (isRunning) {
      onPause();
      return;
    }
    // Synchronously unlock Web Audio inside the user gesture before starting
    primeAudioContext();
    onPlay();
  }

  function handleSoundTest() {
    testTimerChime();
    setChimeFeedback(true);
    if (chimeTimerRef.current !== null) {
      window.clearTimeout(chimeTimerRef.current);
    }
    chimeTimerRef.current = window.setTimeout(() => {
      setChimeFeedback(false);
    }, 1100);
  }

  // Collapsed w-16 Icon-Rail Mini Player
  if (collapsed) {
    const ringRadius = 17;
    const ringCircumference = 2 * Math.PI * ringRadius;
    const ringOffset = ringCircumference * (1 - progressPercent / 100);

    return (
      <div className="flex flex-col items-center gap-1.5 px-2 py-2.5">
        <div className="relative flex h-10 w-10 items-center justify-center">
          <svg
            viewBox="0 0 40 40"
            className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="20"
              cy="20"
              r={ringRadius}
              fill="none"
              className="stroke-brand-teal/12 dark:stroke-white/12"
              strokeWidth="2.4"
            />
            {progressPercent > 0 && (
              <circle
                cx="20"
                cy="20"
                r={ringRadius}
                fill="none"
                stroke={isRunning || isCompleted ? '#4B8B73' : '#E6A94D'}
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringOffset}
                className="transition-[stroke-dashoffset] duration-300 ease-linear"
              />
            )}
          </svg>

          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label={isRunning ? '暂停专注番茄钟' : '开始专注番茄钟'}
            title={
              isRunning
                ? `暂停专注（${pillarMeta.shortLabel} · ${elapsedMetaText}）`
                : `开始专注（${pillarMeta.shortLabel} ${clockText}）`
            }
            className={`relative flex h-7 w-7 items-center justify-center rounded-full transition active:scale-95 ${
              isRunning
                ? 'bg-[#3E7F68] text-white dark:border dark:border-[#beffee]/45 dark:border-b-2 dark:border-b-[#12785d] dark:bg-gradient-to-b dark:from-[#3de0b6] dark:to-[#22bd94] dark:text-[var(--ink-dark)] hover:brightness-105'
                : isCompleted
                  ? 'bg-[#EDF4F0] text-[#2B6650] dark:border dark:border-[#2dd4a8]/40 dark:bg-[#173b33] dark:text-[#3de0b6]'
                  : 'bg-brand-teal text-white dark:border dark:border-[#E07A5F]/40 dark:border-b-2 dark:border-b-[#7A2F1D] dark:bg-gradient-to-b dark:from-[#C4573B] dark:to-[#AD472E] hover:brightness-105'
            }`}
          >
            {isRunning ? (
              <Pause className="h-3 w-3 fill-current" />
            ) : (
              <Play className="h-3 w-3 translate-x-[0.5px] fill-current" />
            )}
          </button>

          <span
            aria-hidden="true"
            className={`pointer-events-none absolute right-0 top-0 h-2 w-2 rounded-full ring-2 ring-rail ${
              isRunning
                ? 'live-pulse-dot bg-mint-accent text-mint-accent'
                : isCompleted
                  ? 'bg-mint-accent'
                  : isPaused
                    ? 'bg-amber-accent'
                    : 'bg-ink-muted/50'
            }`}
          />
        </div>

        <button
          type="button"
          onClick={onOpenModal}
          aria-label="打开完整番茄钟面板"
          title={`${statusLabel} · ${clockText}（${elapsedMetaText}，点击打开面板）`}
          className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums transition hover:bg-[var(--surface-tint-hover)] ${
            isRunning || isCompleted
              ? 'text-mint-ink'
              : isPaused
                ? 'text-amber-ink'
                : 'text-ink-2 hover:text-ink'
          }`}
        >
          {clockText}
        </button>
      </div>
    );
  }

  // Expanded Focus Player Module
  return (
    <div className="px-3 py-2">
      <div
        className={`tactile-well rounded-2xl p-3 transition-colors dark:border dark:border-b-[3px] dark:border-b-black/55 dark:bg-surface dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_8px_20px_-10px_rgba(4,6,14,0.65)] ${
          hasSyncError
            ? 'ring-1 ring-inset ring-coral-accent/40'
            : isRunning
              ? 'ring-1 ring-inset ring-mint-accent/35'
              : isCompleted && !hasPendingSettlement
                ? 'ring-1 ring-inset ring-mint-accent/40'
                : isPaused || hasPendingSettlement
                  ? 'ring-1 ring-inset ring-amber-accent/35'
                  : ''
        }`}
      >
        <div className="flex items-center gap-2.5">
          {/* Play / Pause Button (Deep Pine Teal when idle/paused, Sage Mint when running) */}
          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label={isRunning ? '暂停专注计时' : '开始专注计时'}
            title={
              isRunning
                ? '暂停当前专注'
                : isPaused
                  ? '继续当前专注'
                  : isStopwatch
                    ? `开始「${pillarMeta.shortLabel}」正计时专注`
                    : `开始 ${state.durationMinutes} 分钟「${pillarMeta.shortLabel}」专注`
            }
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
              isRunning
                ? 'bg-[#3E7F68] text-white shadow-[0_4px_10px_-3px_rgba(62,127,104,0.4)] dark:border dark:border-[#beffee]/45 dark:border-b-[3px] dark:border-b-[#12785d] dark:bg-gradient-to-b dark:from-[#3de0b6] dark:to-[#22bd94] dark:text-[var(--ink-dark)] hover:brightness-105'
                : isCompleted
                  ? 'bg-[#EDF4F0] text-[#2B6650] dark:border dark:border-[#2dd4a8]/40 dark:bg-[#173b33] dark:text-[#3de0b6]'
                  : 'bg-brand-teal text-white shadow-[0_4px_10px_-3px_rgba(29,62,66,0.35)] dark:border dark:border-[#E07A5F]/40 dark:border-b-[3px] dark:border-b-[#7A2F1D] dark:bg-gradient-to-b dark:from-[#C4573B] dark:to-[#AD472E] hover:brightness-107'
            }`}
          >
            {isRunning ? (
              <Pause className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Play className="h-3.5 w-3.5 translate-x-[0.5px] fill-current" />
            )}
          </button>

          {/* Clickable Readout Body -> Opens Full Pomodoro Modal */}
          <button
            type="button"
            onClick={onOpenModal}
            title="点击展开完整专注番茄钟（切换支柱 / 正倒计时 / 提前结算）"
            className="group/body flex min-w-0 flex-1 flex-col rounded-md py-0.5 text-left transition"
          >
            <span className="flex items-center gap-1.5 text-[11px] font-medium leading-tight">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  isRunning
                    ? 'live-pulse-dot bg-mint-accent text-mint-accent'
                    : isCompleted
                      ? 'bg-mint-accent'
                      : isPaused
                        ? 'bg-amber-accent'
                        : pillarMeta.dotColor
                }`}
              />
              <span
                className={`truncate transition-colors ${
                  isRunning || isCompleted
                    ? 'text-mint-ink'
                    : isPaused
                      ? 'text-amber-ink'
                      : 'text-ink-2 group-hover/body:text-ink'
                }`}
              >
                {statusLabel}
              </span>
            </span>

            <span className="mt-1 flex items-baseline gap-1.5 overflow-hidden">
              <span
                className={`shrink-0 font-mono text-[15px] font-bold leading-none tracking-[-0.02em] tabular-nums ${
                  isRunning || isCompleted
                    ? 'text-mint-ink'
                    : isPaused
                      ? 'text-amber-ink'
                      : 'text-ink'
                }`}
              >
                {clockText}
              </span>
              <span className="truncate font-mono text-[10px] leading-none tabular-nums text-ink-muted">
                {elapsedMetaText}
              </span>
            </span>
          </button>

          {/* Contextual Right Button */}
          {canFinishEarly && onFinishEarly ? (
            <button
              type="button"
              onClick={onFinishEarly}
              aria-label={
                isTwoMinuteIcebreaker
                  ? '提前完成 2 分钟破冰'
                  : `提前结算 ${elapsedMinutes} 分钟`
              }
              title={
                isTwoMinuteIcebreaker
                  ? '提前完成 2 分钟破冰并解锁续接常规番茄钟'
                  : `按实际已专注的 ${elapsedMinutes} 分钟提前结算入库`
              }
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-mint-accent/16 text-mint-ink transition hover:bg-mint-accent/26 active:scale-95"
            >
              <Check className="h-3.5 w-3.5 stroke-[2.5]" />
            </button>
          ) : isUnsyncedCompleted ? (
            <button
              type="button"
              onClick={onOpenModal}
              aria-label="打开面板重试同步专注记录"
              title={
                state.syncError
                  ? `同步失败：${state.syncError}（点击打开面板重试）`
                  : '等待同步确认（点击打开面板）'
              }
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-coral-accent/16 text-coral-ink transition hover:bg-coral-accent/26 active:scale-95"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
            </button>
          ) : isCompleted && onDismiss ? (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="收下并重置番茄钟"
              title="收下并重置番茄钟状态"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-[var(--surface-tint-hover)] hover:text-ink active:scale-95"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSoundTest}
              aria-label="试听提示音"
              title={
                state.muted
                  ? '提示音当前已静音 · 点击试听并解锁音频'
                  : '试听结束提示音（同步解锁音频）'
              }
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition active:scale-95 ${
                chimeFeedback
                  ? 'bg-amber-accent/18 text-amber-ink'
                  : 'text-ink-muted hover:bg-[var(--surface-tint-hover)] hover:text-ink'
              }`}
            >
              {state.muted ? (
                <VolumeX className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </button>
          )}
        </div>

        {/* Honest Elapsed Pill Progress Bar */}
        <button
          type="button"
          onClick={onOpenModal}
          aria-label={`番茄钟已专注进度 ${Math.round(progressPercent)}%，${elapsedMetaText}，点击打开面板`}
          title={`${elapsedMetaText} · 点击打开专注番茄钟面板`}
          className="mt-2 block w-full py-0.5 text-left"
        >
          <span className="block h-1.5 w-full overflow-hidden rounded-full bg-brand-teal/[0.09] dark:bg-well">
            <span
              className={`block h-full rounded-full transition-[width] duration-300 ease-linear ${
                isRunning || isCompleted
                  ? 'bg-mint-accent'
                  : isPaused
                    ? 'progress-fill'
                    : 'bg-ink-muted/45'
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </span>
        </button>
      </div>
    </div>
  );
});
