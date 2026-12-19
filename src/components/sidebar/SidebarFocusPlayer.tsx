'use client';

import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import type { PomodoroState } from '@/components/PomodoroTimer';
import {
  PILLAR_META,
  formatClockMs,
  primeAudioContext,
  testTimerChime,
} from '@/components/ui-meta';

interface SidebarFocusPlayerProps {
  state: PomodoroState;
  collapsed: boolean;
  onPlay: () => void;
  onPause: () => void;
  onOpenModal: () => void;
}

export function SidebarFocusPlayer({
  state,
  collapsed,
  onPlay,
  onPause,
  onOpenModal,
}: SidebarFocusPlayerProps) {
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

  const totalMs = Math.max(1, state.durationMinutes * 60 * 1000);
  const progressPercent = isCompleted
    ? 100
    : isIdle
      ? 0
      : Math.max(
          0,
          Math.min(100, ((totalMs - state.remainingMs) / totalMs) * 100),
        );

  const clockText = isIdle
    ? formatClockMs(totalMs)
    : isCompleted
      ? '00:00'
      : formatClockMs(state.remainingMs);

  const pillarMeta = PILLAR_META[state.pillar];
  const statusLabel = isRunning
    ? `${pillarMeta.shortLabel} · 专注中`
    : isPaused
      ? `${pillarMeta.shortLabel} · 已暂停`
      : isCompleted
        ? `${pillarMeta.shortLabel} · 已完成`
        : `专注 · ${pillarMeta.shortLabel}`;

  function handleTogglePlay() {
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
    const ringRadius = 16;
    const ringCircumference = 2 * Math.PI * ringRadius;
    const ringOffset = ringCircumference * (1 - progressPercent / 100);

    return (
      <div className="flex flex-col items-center gap-1 px-2 py-2.5">
        <div className="relative flex h-9 w-9 items-center justify-center">
          <svg
            viewBox="0 0 36 36"
            className="pointer-events-none absolute inset-0 h-full w-full -rotate-90"
            aria-hidden="true"
          >
            <circle
              cx="18"
              cy="18"
              r={ringRadius}
              fill="none"
              stroke="rgba(255,255,255,0.09)"
              strokeWidth="2"
            />
            {progressPercent > 0 && (
              <circle
                cx="18"
                cy="18"
                r={ringRadius}
                fill="none"
                stroke={
                  isCompleted
                    ? '#34d399'
                    : isRunning
                      ? '#e5b15c'
                      : 'rgba(154,160,173,0.7)'
                }
                strokeWidth="2"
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
                ? `暂停专注（${pillarMeta.shortLabel} ${clockText}）`
                : `开始专注（${pillarMeta.shortLabel} ${clockText}）`
            }
            className={`relative flex h-7 w-7 items-center justify-center rounded-full transition active:scale-95 ${
              isRunning
                ? 'bg-[#e5b15c] text-[#0d0e11] hover:bg-[#efc274]'
                : isCompleted
                  ? 'bg-[#34d399]/20 text-[#6ee7b7] hover:bg-[#34d399]/30'
                  : 'bg-white/[0.07] text-[#f2f3f5] hover:bg-white/[0.14]'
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
            className={`pointer-events-none absolute right-0 top-0 h-1.5 w-1.5 rounded-full ${
              isRunning
                ? 'live-pulse-dot bg-[#e5b15c] text-[#d99b43]'
                : isCompleted
                  ? 'bg-[#34d399]'
                  : 'bg-[#8e95a2]/45'
            }`}
          />
        </div>

        <button
          type="button"
          onClick={onOpenModal}
          aria-label="打开完整番茄钟面板"
          title={`${statusLabel} · ${clockText}（点击打开番茄钟）`}
          className={`rounded px-1 py-0.5 font-mono text-[10px] font-medium leading-none tabular-nums transition hover:bg-white/[0.06] ${
            isRunning
              ? 'text-[#f7dca8]'
              : isCompleted
                ? 'text-[#6ee7b7]'
                : 'text-[#8e95a2] hover:text-[#f2f3f5]'
          }`}
        >
          {clockText}
        </button>
      </div>
    );
  }

  // Expanded Embedded Mini Focus Player Card (Voxwell Bottom Player Style)
  return (
    <div className="px-3 pb-2.5 pt-2">
      <div
        className={`rounded-xl border p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-colors ${
          isRunning
            ? 'border-[#d99b43]/30 bg-[#161411]'
            : isCompleted
              ? 'border-[#34d399]/30 bg-[#111714]'
              : 'border-white/[0.07] bg-[#141518] hover:border-white/[0.11]'
        }`}
      >
        <div className="flex items-center gap-2.5">
          {/* Play / Pause Round Control */}
          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label={isRunning ? '暂停专注计时' : '开始专注计时'}
            title={
              isRunning
                ? '暂停当前专注'
                : isPaused
                  ? '继续当前专注'
                  : `开始 ${state.durationMinutes} 分钟「${pillarMeta.shortLabel}」专注`
            }
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
              isRunning
                ? 'bg-[#e5b15c] text-[#0d0e11] shadow-[0_1px_4px_rgba(217,155,67,0.32)] hover:bg-[#efc274]'
                : isCompleted
                  ? 'border border-[#34d399]/35 bg-[#34d399]/16 text-[#6ee7b7] hover:bg-[#34d399]/24'
                  : 'border border-white/[0.12] bg-white/[0.07] text-[#f2f3f5] hover:border-white/[0.2] hover:bg-white/[0.13]'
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
            title="点击展开完整专注番茄钟（切换支柱 / 自定义时长）"
            className="group/body flex min-w-0 flex-1 flex-col rounded-md py-0.5 text-left transition"
          >
            <span className="flex items-center gap-1.5 text-[10.5px] leading-tight">
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                  isRunning
                    ? 'live-pulse-dot bg-[#e5b15c] text-[#d99b43]'
                    : isCompleted
                      ? 'bg-[#34d399]'
                      : pillarMeta.dotColor
                }`}
              />
              <span
                className={`truncate transition-colors ${
                  isRunning
                    ? 'text-[#e5b15c]'
                    : isCompleted
                      ? 'text-[#6ee7b7]'
                      : 'text-[#9aa0ad] group-hover/body:text-[#e6e8ec]'
                }`}
              >
                {statusLabel}
              </span>
            </span>

            <span className="mt-1 flex items-baseline gap-1.5">
              <span
                className={`font-mono text-[15px] font-semibold leading-none tracking-[-0.02em] tabular-nums ${
                  isRunning
                    ? 'text-[#f7dca8]'
                    : isCompleted
                      ? 'text-[#6ee7b7]'
                      : 'text-[#f2f3f5]'
                }`}
              >
                {clockText}
              </span>
              {!isIdle && !isCompleted && (
                <span className="font-mono text-[10px] leading-none tabular-nums text-[#8e95a2]">
                  /{state.durationMinutes}m
                </span>
              )}
            </span>
          </button>

          {/* Subtle Sound-Test Icon Button */}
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
                ? 'bg-[#d99b43]/16 text-[#e5b15c]'
                : 'text-[#8e95a2] hover:bg-white/[0.06] hover:text-[#f2f3f5]'
            }`}
          >
            {state.muted ? (
              <VolumeX className="h-3.5 w-3.5" />
            ) : (
              <Volume2 className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* Thin Horizontal Amber / Neutral Progress Track */}
        <button
          type="button"
          onClick={onOpenModal}
          aria-label={`番茄钟进度 ${Math.round(progressPercent)}%，点击打开面板`}
          title="点击打开专注番茄钟面板"
          className="mt-2.5 block w-full py-0.5 text-left"
        >
          <span className="block h-[3px] w-full overflow-hidden rounded-full bg-white/[0.08]">
            <span
              className={`block h-full rounded-full transition-[width] duration-300 ease-linear ${
                isCompleted
                  ? 'bg-[#34d399]'
                  : isRunning
                    ? 'progress-fill'
                    : 'bg-[#9aa0ad]/75'
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </span>
        </button>
      </div>
    </div>
  );
}
