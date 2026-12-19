'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BellRing,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { playGentleChime, primeAudioContext } from '@/components/ui-meta';
import { formatRestClockMs } from './fitness-meta';

const REST_STORAGE_KEY = 'compoundos_fitness_rest_timer_v1';
const REST_PRESETS_SECONDS = [60, 90, 120, 180] as const;

type RestStatus = 'idle' | 'running' | 'paused' | 'done';

interface PersistedRestState {
  status: RestStatus;
  presetSeconds: number;
  totalSeconds: number;
  endTimestamp: number | null;
  remainingMs: number;
  muted: boolean;
  notifiedEndTimestamp: number | null;
}

const DEFAULT_REST_STATE: PersistedRestState = {
  status: 'idle',
  presetSeconds: 90,
  totalSeconds: 90,
  endTimestamp: null,
  remainingMs: 90 * 1000,
  muted: false,
  notifiedEndTimestamp: null,
};

function savePersistedRest(state: PersistedRestState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REST_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function loadPersistedRest(): PersistedRestState {
  if (typeof window === 'undefined') return DEFAULT_REST_STATE;
  try {
    const raw = window.localStorage.getItem(REST_STORAGE_KEY);
    if (!raw) return DEFAULT_REST_STATE;
    const parsed = JSON.parse(raw) as Partial<PersistedRestState>;

    const presetSeconds =
      typeof parsed.presetSeconds === 'number' &&
      parsed.presetSeconds >= 15 &&
      parsed.presetSeconds <= 600
        ? Math.round(parsed.presetSeconds)
        : 90;

    const totalSeconds =
      typeof parsed.totalSeconds === 'number' &&
      parsed.totalSeconds >= 5 &&
      parsed.totalSeconds <= 900
        ? Math.round(parsed.totalSeconds)
        : presetSeconds;

    const muted = Boolean(parsed.muted);
    const notifiedEndTimestamp =
      typeof parsed.notifiedEndTimestamp === 'number'
        ? parsed.notifiedEndTimestamp
        : null;

    const status: RestStatus =
      parsed.status === 'running' ||
      parsed.status === 'paused' ||
      parsed.status === 'done'
        ? parsed.status
        : 'idle';

    if (status === 'running' && typeof parsed.endTimestamp === 'number') {
      const remaining = Math.max(0, parsed.endTimestamp - Date.now());
      return {
        status: 'running',
        presetSeconds,
        totalSeconds,
        endTimestamp: parsed.endTimestamp,
        remainingMs: remaining,
        muted,
        notifiedEndTimestamp,
      };
    }

    const remainingMs =
      typeof parsed.remainingMs === 'number' && parsed.remainingMs >= 0
        ? parsed.remainingMs
        : presetSeconds * 1000;

    return {
      status,
      presetSeconds,
      totalSeconds,
      endTimestamp: null,
      remainingMs,
      muted,
      notifiedEndTimestamp,
    };
  } catch {
    return DEFAULT_REST_STATE;
  }
}

function triggerRestCompleteAlert(muted: boolean): void {
  if (!muted) {
    playGentleChime();
  }
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([200, 100, 200]);
    }
  } catch {
    // Ignore vibration unsupported / blocked errors
  }
}

export interface RestTimerTrigger {
  id: number;
  seconds?: number;
}

interface RestTimerCardProps {
  externalTrigger?: RestTimerTrigger | null;
  autoRestAfterLog: boolean;
  onToggleAutoRest: () => void;
  onRestFinished?: () => void;
}

export function RestTimerCard({
  externalTrigger,
  autoRestAfterLog,
  onToggleAutoRest,
  onRestFinished,
}: RestTimerCardProps) {
  const [state, setState] = useState<PersistedRestState>(DEFAULT_REST_STATE);
  const [hydrated, setHydrated] = useState(false);

  const stateRef = useRef<PersistedRestState>(state);
  const lastExternalTriggerIdRef = useRef<number | null>(null);
  const onRestFinishedRef = useRef(onRestFinished);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    onRestFinishedRef.current = onRestFinished;
  }, [onRestFinished]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      const loaded = loadPersistedRest();
      setState(loaded);
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    savePersistedRest(state);
  }, [state, hydrated]);

  const startCountdown = useCallback((seconds: number, keepAsPreset = true) => {
    primeAudioContext();
    const safeSec = Math.max(5, Math.min(900, Math.round(seconds)));
    const remainingMs = safeSec * 1000;
    const endTimestamp = Date.now() + remainingMs;

    setState((prev) => {
      const next: PersistedRestState = {
        ...prev,
        status: 'running',
        presetSeconds: keepAsPreset ? safeSec : prev.presetSeconds,
        totalSeconds: safeSec,
        endTimestamp,
        remainingMs,
        notifiedEndTimestamp: null,
      };
      savePersistedRest(next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!hydrated || !externalTrigger) return;
    if (lastExternalTriggerIdRef.current === externalTrigger.id) return;
    lastExternalTriggerIdRef.current = externalTrigger.id;
    const targetSec = externalTrigger.seconds ?? stateRef.current.presetSeconds;
    const id = window.setTimeout(() => {
      startCountdown(targetSec, false);
    }, 0);
    return () => window.clearTimeout(id);
  }, [hydrated, externalTrigger, startCountdown]);

  useEffect(() => {
    if (!hydrated || state.status !== 'running' || !state.endTimestamp) return;

    const syncClock = () => {
      const current = stateRef.current;
      if (current.status !== 'running' || !current.endTimestamp) return;

      const remaining = Math.max(0, current.endTimestamp - Date.now());
      if (remaining <= 0) {
        const endTs = current.endTimestamp;
        const alreadyNotified = current.notifiedEndTimestamp === endTs;
        const next: PersistedRestState = {
          ...current,
          status: 'done',
          endTimestamp: null,
          remainingMs: 0,
          notifiedEndTimestamp: endTs,
        };
        stateRef.current = next;
        savePersistedRest(next);
        setState(next);

        if (!alreadyNotified) {
          triggerRestCompleteAlert(current.muted);
          onRestFinishedRef.current?.();
        }
      } else {
        setState((prev) =>
          Math.abs(prev.remainingMs - remaining) < 80
            ? prev
            : { ...prev, remainingMs: remaining },
        );
      }
    };

    syncClock();
    const intervalId = window.setInterval(syncClock, 200);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncClock();
      }
    };
    window.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', syncClock);
    window.addEventListener('pageshow', syncClock);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', syncClock);
      window.removeEventListener('pageshow', syncClock);
    };
  }, [hydrated, state.status, state.endTimestamp]);

  const handleAdjustSeconds = useCallback((deltaSeconds: number) => {
    primeAudioContext();
    setState((prev) => {
      const deltaMs = deltaSeconds * 1000;

      if (prev.status === 'running' && prev.endTimestamp) {
        const currentRemaining = Math.max(0, prev.endTimestamp - Date.now());
        const nextRemaining = Math.max(5000, Math.min(900_000, currentRemaining + deltaMs));
        const nextEnd = Date.now() + nextRemaining;
        const nextTotal = Math.max(
          prev.totalSeconds,
          Math.ceil(nextRemaining / 1000),
        );
        const next: PersistedRestState = {
          ...prev,
          totalSeconds: nextTotal,
          endTimestamp: nextEnd,
          remainingMs: nextRemaining,
          notifiedEndTimestamp: null,
        };
        savePersistedRest(next);
        return next;
      }

      if (prev.status === 'paused') {
        const nextRemaining = Math.max(5000, Math.min(900_000, prev.remainingMs + deltaMs));
        const nextTotal = Math.max(
          prev.totalSeconds,
          Math.ceil(nextRemaining / 1000),
        );
        const next: PersistedRestState = {
          ...prev,
          totalSeconds: nextTotal,
          remainingMs: nextRemaining,
        };
        savePersistedRest(next);
        return next;
      }

      if (deltaSeconds > 0) {
        const startMs = deltaSeconds * 1000;
        const next: PersistedRestState = {
          ...prev,
          status: 'running',
          totalSeconds: deltaSeconds,
          endTimestamp: Date.now() + startMs,
          remainingMs: startMs,
          notifiedEndTimestamp: null,
        };
        savePersistedRest(next);
        return next;
      }

      return prev;
    });
  }, []);

  const handlePauseOrResume = useCallback(() => {
    primeAudioContext();
    setState((prev) => {
      if (prev.status === 'running' && prev.endTimestamp) {
        const remainingMs = Math.max(0, prev.endTimestamp - Date.now());
        const next: PersistedRestState = {
          ...prev,
          status: 'paused',
          endTimestamp: null,
          remainingMs,
        };
        savePersistedRest(next);
        return next;
      }

      if (prev.status === 'paused' && prev.remainingMs > 0) {
        const next: PersistedRestState = {
          ...prev,
          status: 'running',
          endTimestamp: Date.now() + prev.remainingMs,
          notifiedEndTimestamp: null,
        };
        savePersistedRest(next);
        return next;
      }

      const startMs = prev.presetSeconds * 1000;
      const next: PersistedRestState = {
        ...prev,
        status: 'running',
        totalSeconds: prev.presetSeconds,
        endTimestamp: Date.now() + startMs,
        remainingMs: startMs,
        notifiedEndTimestamp: null,
      };
      savePersistedRest(next);
      return next;
    });
  }, []);

  const handleReset = useCallback(() => {
    setState((prev) => {
      const next: PersistedRestState = {
        ...prev,
        status: 'idle',
        totalSeconds: prev.presetSeconds,
        endTimestamp: null,
        remainingMs: prev.presetSeconds * 1000,
        notifiedEndTimestamp: null,
      };
      savePersistedRest(next);
      return next;
    });
  }, []);

  const handleToggleMute = useCallback(() => {
    primeAudioContext();
    setState((prev) => {
      const next = { ...prev, muted: !prev.muted };
      savePersistedRest(next);
      return next;
    });
  }, []);

  const totalMs = Math.max(1000, state.totalSeconds * 1000);
  const progressPercent =
    state.status === 'done'
      ? 100
      : state.status === 'idle'
        ? 0
        : Math.max(0, Math.min(100, ((totalMs - state.remainingMs) / totalMs) * 100));

  const isRunning = state.status === 'running';
  const isDone = state.status === 'done';
  const isFinalTenSeconds = isRunning && state.remainingMs <= 10_000;

  return (
    <section
      aria-label="组间休息倒计时"
      className={`surface-glass relative rounded-2xl p-5 transition ${
        isDone || isFinalTenSeconds ? 'ring-1 ring-[#6e85ff]/55' : ''
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-[#f7f8fb]">
            组间休息
          </h2>
          {isRunning && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8ba0ff]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#8ba0ff] shadow-[0_0_8px_rgba(139,160,255,0.8)]" />
              计时中
            </span>
          )}
          {isDone && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#7dd3fc]">
              <BellRing className="h-3 w-3" />
              开下一组
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleAutoRest}
            aria-pressed={autoRestAfterLog}
            title="记完一组后自动启动组间倒计时"
            className={`inline-flex h-10 items-center gap-1 rounded-lg px-3 text-xs font-medium transition active:scale-95 sm:h-8 sm:px-2.5 sm:text-[11px] ${
              autoRestAfterLog
                ? 'border border-[#6e85ff]/35 bg-[#5e72eb]/16 text-[#c7d2fe]'
                : 'btn-secondary text-[#8e97aa]'
            }`}
          >
            <Zap className="h-3 w-3" />
            <span>记完自启</span>
          </button>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={state.muted ? '开启提示音' : '静音提示音'}
            title={state.muted ? '提示音已静音（点击开启）' : '提示音已开启（点击静音）'}
            className="btn-secondary flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition active:scale-95 sm:h-8 sm:w-8"
          >
            {state.muted ? (
              <VolumeX className="h-3.5 w-3.5 text-[#525b6e]" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 text-[#dce1ec]" />
            )}
          </button>
        </div>
      </div>

      {/* Precision Clock Display */}
      <div
        className="mt-4 rounded-xl border border-white/[0.06] bg-[#080a0f]/80 px-4 py-4"
        style={
          isRunning
            ? {
                backgroundImage:
                  'radial-gradient(ellipse 80% 70% at 50% 0%, rgba(94, 114, 235, 0.14), transparent 72%)',
              }
            : undefined
        }
      >
        <div className="flex items-baseline justify-between gap-2">
          <span
            className={`text-5xl font-semibold tracking-[-0.04em] tabular-nums sm:text-[54px] sm:leading-none ${
              isDone || isFinalTenSeconds
                ? 'text-[#7dd3fc]'
                : 'text-[#f7f8fb]'
            }`}
          >
            {formatRestClockMs(state.remainingMs)}
          </span>

          <div className="text-right">
            <p className="font-mono text-xs font-medium tabular-nums text-[#9aa3b5]">
              目标 {state.totalSeconds}s
            </p>
            <p className="mt-0.5 text-[11px] text-[#646e82]">
              {isDone
                ? '组休结束'
                : isFinalTenSeconds
                  ? '最后 10 秒'
                  : isRunning
                    ? '锁屏零丢秒'
                    : state.status === 'paused'
                      ? '已暂停'
                      : '点秒数开表'}
            </p>
          </div>
        </div>

        {/* Slim Indigo-Sky Progress Bar */}
        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
          <div
            className="progress-fill h-full rounded-full transition-[width] duration-200 ease-linear"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* 4 Preset Seconds */}
      <div className="mt-3 grid grid-cols-4 gap-1.5">
        {REST_PRESETS_SECONDS.map((sec) => {
          const isSelectedPreset =
            state.presetSeconds === sec && (isRunning || state.status === 'paused');
          return (
            <button
              key={sec}
              type="button"
              onClick={() => startCountdown(sec, true)}
              className={`flex h-10 items-center justify-center rounded-lg font-mono text-xs font-medium tabular-nums transition active:scale-95 sm:h-9 ${
                isSelectedPreset
                  ? 'border border-[#6e85ff]/45 bg-[#5e72eb]/16 text-[#f7f8fb]'
                  : 'btn-secondary'
              }`}
            >
              {sec}s
            </button>
          );
        })}
      </div>

      {/* Fine-Tune & Playback Controls */}
      <div className="mt-2 grid grid-cols-4 gap-1.5">
        <button
          type="button"
          onClick={() => handleAdjustSeconds(-15)}
          disabled={state.status === 'idle' || state.status === 'done'}
          aria-label="减少 15 秒"
          className="btn-secondary inline-flex h-10 items-center justify-center gap-0.5 rounded-lg font-mono text-xs font-medium tabular-nums transition active:scale-95 disabled:opacity-35 sm:h-9"
        >
          <Minus className="h-3 w-3" />
          <span>15s</span>
        </button>

        <button
          type="button"
          onClick={() => handleAdjustSeconds(15)}
          aria-label="增加 15 秒"
          className="btn-secondary inline-flex h-10 items-center justify-center gap-0.5 rounded-lg font-mono text-xs font-medium tabular-nums transition active:scale-95 sm:h-9"
        >
          <Plus className="h-3 w-3" />
          <span>15s</span>
        </button>

        <button
          type="button"
          onClick={handlePauseOrResume}
          className={`inline-flex h-10 items-center justify-center gap-1 rounded-lg text-xs font-semibold transition active:scale-95 sm:h-9 ${
            isRunning
              ? 'border border-[#6e85ff]/40 bg-[#5e72eb]/18 text-[#c7d2fe] hover:bg-[#5e72eb]/26'
              : 'btn-secondary text-[#f7f8fb]'
          }`}
        >
          {isRunning ? (
            <>
              <Pause className="h-3.5 w-3.5" />
              <span>暂停</span>
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5 fill-[#8ba0ff] text-[#8ba0ff]" />
              <span>{state.status === 'paused' ? '继续' : '开始'}</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleReset}
          aria-label="重置倒计时"
          className="inline-flex h-10 items-center justify-center gap-1 rounded-lg border border-white/[0.06] bg-white/[0.025] text-xs font-medium text-[#8e97aa] transition hover:bg-white/[0.06] hover:text-[#f7f8fb] active:scale-95 sm:h-9"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>归零</span>
        </button>
      </div>
    </section>
  );
}
