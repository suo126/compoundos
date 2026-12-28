'use client';

import { memo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Timer,
} from 'lucide-react';
import type { ToastTone } from '@/types/compound';
import { ModalShell } from '@/components/ModalShell';
import { formatRestClockMs } from '@/lib/fitness-meta';
import {
  resetGlobalRestTimer,
  toggleGlobalRestPauseResume,
  type PersistedRestState,
} from '@/lib/rest-timer-store';
import {
  saveLocalWorkbenchPreferences,
  useWorkbenchPreferences,
} from '@/lib/preferences';
import {
  formatElapsedClockMs,
  usePomodoroElapsedMs,
  type PomodoroState,
} from '@/lib/pomodoro-store';
import { formatClockMs } from '@/lib/ui-meta';
import { RestTimerCard } from './RestTimerCard';

interface GlobalMobileRestBarProps {
  restState: PersistedRestState;
  pomodoroState: PomodoroState;
  onOpenPomodoroModal: () => void;
  onToast?: (msg: string, xp?: number, tone?: ToastTone) => void;
}

/**
 * 顶层全局移动端组间休息条（< lg）：
 * - 挂载于 AppShell 顶层，切换健身子标签或任意主栏目都不会卸载失灵
 * - 与 DynamicIsland 共享移动端底部单一活动位（杜绝三层浮层叠压）
 * - 当番茄钟同时在运行时，内联一个轻量番茄胶囊直达按钮，单条掌控双计时器
 */
export const GlobalMobileRestBar = memo(function GlobalMobileRestBar({
  restState,
  pomodoroState,
  onOpenPomodoroModal,
  onToast,
}: GlobalMobileRestBarProps) {
  const prefs = useWorkbenchPreferences();
  const [mobileDialOpen, setMobileDialOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);

  const isRunning = restState.status === 'running';
  const isPaused = restState.status === 'paused';
  const isDone = restState.status === 'done';
  const isFinalTenSeconds = isRunning && restState.remainingMs <= 10_000;

  const pomodoroActive =
    pomodoroState.status === 'running' ||
    pomodoroState.status === 'paused' ||
    pomodoroState.status === 'completed';
  const pomodoroElapsedMs = usePomodoroElapsedMs(pomodoroState, pomodoroActive);
  const pomodoroLabel = (() => {
    if (!pomodoroActive) return null;
    if (pomodoroState.status === 'completed') return '番茄已完成';
    if (pomodoroState.mode === 'stopwatch') {
      return formatElapsedClockMs(pomodoroElapsedMs);
    }
    const totalMs = Math.max(1, pomodoroState.durationMinutes * 60 * 1000);
    return formatClockMs(Math.max(0, totalMs - pomodoroElapsedMs));
  })();

  const handleToggleAutoRest = () => {
    const next = !prefs.fitness_auto_rest;
    saveLocalWorkbenchPreferences({ fitness_auto_rest: next });
    onToast?.(
      next ? '已开启：记完一组自动启动组间倒计时' : '已关闭记完自动计时',
    );
  };

  return (
    <>
      {minimized ? (
        <div
          role="region"
          aria-label="组间休息快捷计时条"
          data-testid="global-mobile-rest-bar"
          className={`mobile-rest-bar surface-elevated fixed right-3 z-[35] flex items-center gap-1.5 rounded-full bg-surface/[0.96] px-2.5 py-1.5 backdrop-blur-md dark:bg-surface/95 lg:hidden ${
            isDone
              ? 'border-mint-accent/60 ring-1 ring-mint-accent/45'
              : isFinalTenSeconds
                ? 'border-amber-accent/60 ring-1 ring-amber-accent/45'
                : 'border-hairline-strong'
          }`}
        >
          <button
            type="button"
            onClick={toggleGlobalRestPauseResume}
            aria-label={isRunning ? '暂停组间休息' : '开始组间休息'}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3 text-xs font-extrabold ${
              isRunning ? 'btn-mint' : 'btn-primary'
            }`}
          >
            {isRunning ? (
              <Pause className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Play className="h-3.5 w-3.5 fill-current" />
            )}
            <span className="font-mono text-sm tabular-nums">
              {formatRestClockMs(restState.remainingMs)}
            </span>
          </button>

          {pomodoroLabel && (
            <button
              type="button"
              onClick={onOpenPomodoroModal}
              aria-label="展开正在运行的番茄钟"
              className="btn-secondary inline-flex min-h-[40px] items-center gap-1 rounded-full px-2.5 font-mono text-[11px] font-bold tabular-nums text-amber-ink"
            >
              <Timer className="h-3 w-3" />
              <span>{pomodoroLabel}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMinimized(false)}
            aria-label="展开组间休息计时条"
            title="展开计时条"
            className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-ink-2"
          >
            <ChevronUp className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div
          role="region"
          aria-label="组间休息快捷计时条"
          data-testid="global-mobile-rest-bar"
          className={`mobile-rest-bar surface-elevated fixed inset-x-3 z-[35] flex items-center justify-between gap-1.5 rounded-2xl bg-surface/[0.96] px-2.5 py-1.5 backdrop-blur-md dark:bg-surface/95 lg:hidden ${
            isDone
              ? 'border-mint-accent/60 ring-1 ring-mint-accent/45'
              : isFinalTenSeconds
                ? 'border-amber-accent/60 ring-1 ring-amber-accent/45'
                : 'border-hairline-strong'
          }`}
        >
          <button
            type="button"
            onClick={() => setMobileDialOpen(true)}
            aria-label="展开组间休息完整表盘"
            className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 rounded-xl px-1 text-left"
          >
            <span
              aria-hidden="true"
              className={`h-2 w-2 shrink-0 rounded-full ${
                isDone
                  ? 'bg-mint-accent'
                  : isRunning
                    ? isFinalTenSeconds
                      ? 'live-pulse-dot bg-amber-accent text-amber-ink'
                      : 'live-pulse-dot bg-coral-accent text-coral-ink'
                    : isPaused
                      ? 'bg-amber-accent'
                      : 'bg-mint-accent/75'
              }`}
            />
            <span
              className={`font-mono text-lg font-extrabold leading-none tracking-tight tabular-nums ${
                isDone
                  ? 'text-mint-ink'
                  : isFinalTenSeconds
                    ? 'text-amber-ink'
                    : 'text-ink'
              }`}
            >
              {formatRestClockMs(restState.remainingMs)}
            </span>
            <span className="truncate text-[11px] font-semibold text-ink-muted">
              {isDone
                ? '开下一组'
                : isRunning
                  ? '休息中'
                  : isPaused
                    ? '已暂停'
                    : `休${restState.presetSeconds}s`}
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            {pomodoroLabel && (
              <button
                type="button"
                onClick={onOpenPomodoroModal}
                aria-label="打开正在运行的番茄钟"
                className="btn-secondary inline-flex min-h-[40px] items-center gap-1 rounded-xl px-2 font-mono text-[10.5px] font-bold tabular-nums text-amber-ink"
              >
                <Timer className="h-3 w-3 shrink-0" />
                <span>{pomodoroLabel}</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleGlobalRestPauseResume}
              aria-label={isRunning ? '暂停组间休息' : '开始组间休息'}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-xl px-2.5 text-xs font-bold ${
                isRunning ? 'btn-mint' : 'btn-primary'
              }`}
            >
              {isRunning ? (
                <>
                  <Pause className="h-3.5 w-3.5 fill-current" />
                  <span>暂停</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" />
                  <span>{isPaused ? '继续' : '开始'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={resetGlobalRestTimer}
              aria-label="重置组间休息倒计时"
              title="重置"
              className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-ink-2"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setMobileDialOpen(true)}
              aria-label="打开完整组间休息表盘"
              title="完整表盘与预设"
              className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-amber-ink"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setMinimized(true)}
              aria-label="折叠组间休息计时条"
              title="折叠为迷你胶囊"
              className="btn-tertiary flex min-h-[40px] min-w-[36px] items-center justify-center rounded-xl text-ink-muted"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {mobileDialOpen && (
        <ModalShell
          open={mobileDialOpen}
          onClose={() => setMobileDialOpen(false)}
          ariaLabel="组间休息完整表盘"
          panelClassName="surface-elevated w-full max-w-md overflow-hidden rounded-t-3xl sm:rounded-2xl"
        >
          <RestTimerCard
            inModal
            recommendedSeconds={restState.presetSeconds}
            recommendedExerciseName={restState.exerciseName}
            autoRestAfterLog={prefs.fitness_auto_rest}
            onToggleAutoRest={handleToggleAutoRest}
            onCloseModal={() => setMobileDialOpen(false)}
          />
        </ModalShell>
      )}
    </>
  );
});
