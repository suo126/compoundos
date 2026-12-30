'use client';

import { useEffect, useState } from 'react';
import { Dumbbell, Loader2, Pause, Play, Sparkles, Timer } from 'lucide-react';
import {
  formatElapsedClockMs,
  usePomodoroElapsedMs,
  usePomodoroRemainingMs,
} from '@/lib/pomodoro-store';
import { useGlobalRestTimer } from '@/lib/rest-timer-store';
import { timerLabelForPillar } from '@/lib/v2/output';
import { resolveDynamicPill, type DynamicPillKind } from '@/lib/v2/v24';
import { useV2 } from './context';
import { formatRest } from './RestMiniBar';

const ANNOUNCE_TEXT: Record<DynamicPillKind, string> = {
  ai: 'AI 正在琢磨',
  timer: '番茄计时进行中',
  rest: '组间休息进行中',
  sync: '数据同步中',
};

/**
 * 隐藏式动态胶囊：空闲时不渲染（零文档流高度），仅在 AI 思考 / 番茄计时 / 健身组间休息 / 同步时浮出。
 */
export function DynamicPill() {
  const { tab, pomodoro, openTimer, openAiQuick, navigate, aiBusy, syncing } = useV2();
  const rest = useGlobalRestTimer();
  const [syncVisible, setSyncVisible] = useState(false);
  const [expandedKind, setExpandedKind] = useState<DynamicPillKind | null>(null);

  // 同步中加 350ms 延迟，避免极快刷新闪烁
  useEffect(() => {
    if (!syncing) {
      const t = window.setTimeout(() => setSyncVisible(false), 0);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => setSyncVisible(true), 350);
    return () => window.clearTimeout(t);
  }, [syncing]);

  const kind = resolveDynamicPill({
    aiBusy,
    timerStatus: pomodoro.state.status,
    restStatus: rest.state.status,
    syncing: syncVisible,
    tab,
  });

  const timerActive = kind === 'timer';
  const remainingMs = usePomodoroRemainingMs(
    pomodoro.state,
    timerActive && pomodoro.state.mode === 'countdown',
  );
  const elapsedMs = usePomodoroElapsedMs(
    pomodoro.state,
    timerActive && pomodoro.state.mode === 'stopwatch',
  );

  if (!kind) return null;

  const expanded = expandedKind === kind;
  const toggleExpanded = () => setExpandedKind((prev) => (prev === kind ? null : kind));

  const timerClock = formatElapsedClockMs(
    pomodoro.state.mode === 'countdown' ? remainingMs + 999 : elapsedMs,
  );
  const timerLabel = timerLabelForPillar(pomodoro.state.pillar);
  const timerRunning = pomodoro.state.status === 'running';
  const restRunning = rest.state.status === 'running';

  return (
    <div className="v2-dynamic-pill-pos pointer-events-none fixed inset-x-0 z-[60] flex justify-center px-4">
      <div className="v2-pill-enter pointer-events-auto flex max-w-full items-center gap-1 rounded-full bg-[var(--v2-pill-bg)] p-1 text-[var(--v2-pill-ink)] shadow-[var(--v2-shadow-pop)]">
        <span role="status" aria-live="polite" className="sr-only">
          {ANNOUNCE_TEXT[kind]}
        </span>

        {kind === 'sync' ? (
          <div className="inline-flex h-11 items-center gap-2 rounded-full px-3.5 text-[13px] font-medium">
            <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
            <span>同步中…</span>
          </div>
        ) : (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={toggleExpanded}
            className="v2-tactile-btn inline-flex h-11 items-center gap-2 rounded-full px-3.5 text-[13px] font-medium"
          >
            {kind === 'ai' && (
              <>
                <Sparkles aria-hidden className="v2-spin-slow h-4 w-4 shrink-0" />
                <span>AI 正在琢磨…</span>
              </>
            )}
            {kind === 'timer' && (
              <>
                <Timer aria-hidden className="h-4 w-4 shrink-0" />
                <span>{timerLabel}</span>
                <span aria-hidden>·</span>
                <span className="v2-num font-semibold">{timerClock}</span>
              </>
            )}
            {kind === 'rest' && (
              <>
                <Dumbbell aria-hidden className="h-4 w-4 shrink-0" />
                <span>组间休息</span>
                <span aria-hidden>·</span>
                <span className="v2-num font-semibold">{formatRest(rest.state.remainingMs)}</span>
              </>
            )}
          </button>
        )}

        {expanded && kind === 'timer' && (
          <div className="flex items-center gap-1 pr-1">
            <button
              type="button"
              aria-label={timerRunning ? '暂停计时' : '继续计时'}
              onClick={() => (timerRunning ? pomodoro.pause() : pomodoro.start())}
              className="v2-tactile-btn inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--v2-pill-btn-bg)]"
            >
              {timerRunning ? <Pause aria-hidden className="h-4 w-4" /> : <Play aria-hidden className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setExpandedKind(null);
                openTimer();
              }}
              className="v2-tactile-btn inline-flex h-11 items-center rounded-full bg-[var(--v2-pill-btn-bg)] px-3 text-[13px] font-medium"
            >
              打开计时器
            </button>
          </div>
        )}

        {expanded && kind === 'rest' && (
          <div className="flex items-center gap-1 pr-1">
            <button
              type="button"
              aria-label={restRunning ? '暂停休息' : '继续休息'}
              onClick={rest.togglePauseResume}
              className="v2-tactile-btn inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--v2-pill-btn-bg)]"
            >
              {restRunning ? <Pause aria-hidden className="h-4 w-4" /> : <Play aria-hidden className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setExpandedKind(null);
                navigate('fitness');
              }}
              className="v2-tactile-btn inline-flex h-11 items-center rounded-full bg-[var(--v2-pill-btn-bg)] px-3 text-[13px] font-medium"
            >
              去健身
            </button>
          </div>
        )}

        {expanded && kind === 'ai' && (
          <div className="flex items-center gap-1 pr-1">
            <button
              type="button"
              onClick={() => {
                setExpandedKind(null);
                openAiQuick();
              }}
              className="v2-tactile-btn inline-flex h-11 items-center rounded-full bg-[var(--v2-pill-btn-bg)] px-3 text-[13px] font-medium"
            >
              打开 AI 助手
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
