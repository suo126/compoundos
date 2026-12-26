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
} from '@/components/ui-meta';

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
              stroke="rgba(255,255,255,0.1)"
              strokeWidth="2.4"
            />
            {progressPercent > 0 && (
              <circle
                cx="20"
                cy="20"
                r={ringRadius}
                fill="none"
                stroke={isRunning || isCompleted ? '#2dd4a8' : '#ffb627'}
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
            className={`relative flex h-7 w-7 items-center justify-center rounded-full transition active:translate-y-[1px] ${
              isRunning
                ? 'border border-[#beffee]/45 border-b-2 border-b-[#12785d] bg-gradient-to-b from-[#3de0b6] to-[#22bd94] text-[#081e18] hover:brightness-105'
                : isCompleted
                  ? 'border border-[#2dd4a8]/40 border-b-2 border-b-[#0d4a3a] bg-[#173b33] text-[#3de0b6] hover:bg-[#1e4b41]'
                  : 'border border-[#ffaeb2]/35 border-b-2 border-b-[#841b24] bg-gradient-to-b from-[#e2434c] to-[#c42c37] text-white hover:brightness-105'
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
            className={`pointer-events-none absolute right-0 top-0 h-2 w-2 rounded-full ring-2 ring-[#11131b] ${
              isRunning
                ? 'live-pulse-dot bg-[#2dd4a8] text-[#2dd4a8]'
                : isCompleted
                  ? 'bg-[#2dd4a8]'
                  : isPaused
                    ? 'bg-[#ffb627]'
                    : 'bg-[#98a2be]/50'
            }`}
          />
        </div>

        <button
          type="button"
          onClick={onOpenModal}
          aria-label="打开完整番茄钟面板"
          title={`${statusLabel} · ${clockText}（${elapsedMetaText}，点击打开面板）`}
          className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums transition hover:bg-white/[0.07] ${
            isRunning || isCompleted
              ? 'text-[#3de0b6]'
              : isPaused
                ? 'text-[#ffc44d]'
                : 'text-[#c4cbe0] hover:text-[#f7f8fc]'
          }`}
        >
          {clockText}
        </button>
      </div>
    );
  }

  // Expanded Tactile Sculpted Focus Player Module
  return (
    <div className="px-3 pb-2.5 pt-2.5">
      <div
        className={`rounded-2xl border border-b-[3px] border-b-black/55 bg-[#1d202e] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_8px_20px_-10px_rgba(4,6,14,0.65)] transition-colors ${
          hasSyncError
            ? 'border-[#ff5c5c]/45'
            : isRunning
              ? 'border-[#2dd4a8]/35'
              : isCompleted && !hasPendingSettlement
                ? 'border-[#2dd4a8]/40'
                : isPaused || hasPendingSettlement
                  ? 'border-[#ffb627]/35'
                  : 'border-white/[0.1] hover:border-white/[0.15]'
        }`}
      >
        <div className="flex items-center gap-2.5">
          {/* 3D-Lip Play / Pause Keycap (Coral when idle/paused, Mint when running) */}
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
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:translate-y-[1.5px] active:border-b ${
              isRunning
                ? 'border border-[#beffee]/45 border-b-[3px] border-b-[#12785d] bg-gradient-to-b from-[#3de0b6] to-[#22bd94] text-[#081e18] shadow-[inset_0_1px_0_rgba(255,255,255,0.36),0_4px_10px_-3px_rgba(45,212,168,0.38)] hover:brightness-105'
                : isCompleted
                  ? 'border border-[#2dd4a8]/40 border-b-[3px] border-b-[#0d4a3a] bg-[#173b33] text-[#3de0b6] hover:bg-[#1e4b41]'
                  : 'border border-[#ffaeb2]/35 border-b-[3px] border-b-[#841b24] bg-gradient-to-b from-[#e2434c] to-[#c42c37] text-white shadow-[inset_0_1px_0_rgba(255,218,220,0.28),0_4px_10px_-3px_rgba(215,49,60,0.38)] hover:brightness-107'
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
                    ? 'live-pulse-dot bg-[#2dd4a8] text-[#2dd4a8]'
                    : isCompleted
                      ? 'bg-[#2dd4a8]'
                      : isPaused
                        ? 'bg-[#ffb627]'
                        : pillarMeta.dotColor
                }`}
              />
              <span
                className={`truncate transition-colors ${
                  isRunning || isCompleted
                    ? 'text-[#3de0b6]'
                    : isPaused
                      ? 'text-[#ffc44d]'
                      : 'text-[#c4cbe0] group-hover/body:text-[#f7f8fc]'
                }`}
              >
                {statusLabel}
              </span>
            </span>

            <span className="mt-1 flex items-baseline gap-1.5 overflow-hidden">
              <span
                className={`shrink-0 font-mono text-[15px] font-bold leading-none tracking-[-0.02em] tabular-nums ${
                  isRunning || isCompleted
                    ? 'text-[#3de0b6]'
                    : isPaused
                      ? 'text-[#ffc44d]'
                      : 'text-[#f7f8fc]'
                }`}
              >
                {clockText}
              </span>
              <span className="truncate font-mono text-[10px] leading-none tabular-nums text-[#98a2be]">
                {elapsedMetaText}
              </span>
            </span>
          </button>

          {/* Contextual Right Button: Early Finish (when >=1m), Unsynced Alert, Dismiss (when cleanly completed), or Sound Test */}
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
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#2dd4a8]/16 text-[#3de0b6] transition hover:bg-[#2dd4a8]/28 active:scale-95"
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
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#ff5c5c]/16 text-[#ff8080] transition hover:bg-[#ff5c5c]/26 active:scale-95"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
            </button>
          ) : isCompleted && onDismiss ? (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="收下并重置番茄钟"
              title="收下并重置番茄钟状态"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#98a2be] transition hover:bg-white/[0.08] hover:text-[#f7f8fc] active:scale-95"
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
                  ? 'bg-[#ffb627]/18 text-[#ffc44d]'
                  : 'text-[#98a2be] hover:bg-white/[0.07] hover:text-[#f7f8fc]'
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
          className="mt-2.5 block w-full py-0.5 text-left"
        >
          <span className="block h-1.5 w-full overflow-hidden rounded-full border border-white/[0.06] bg-[#131621] shadow-[inset_0_1px_2px_rgba(0,0,0,0.45)]">
            <span
              className={`block h-full rounded-full transition-[width] duration-300 ease-linear ${
                isRunning || isCompleted
                  ? 'bg-gradient-to-r from-[#1eb88f] to-[#3de0b6]'
                  : isPaused
                    ? 'progress-fill'
                    : 'bg-[#98a2be]/50'
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </span>
        </button>
      </div>
    </div>
  );
});
