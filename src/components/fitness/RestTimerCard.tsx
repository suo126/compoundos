'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BellRing,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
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
  /** Remember which endTimestamp already fired sound+vibrate to prevent duplicate alerts */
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

  // Hydrate persisted endTimestamp on client mount (zero SSR hydration mismatch)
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

  // Support optional external trigger (e.g. auto-start rest right after logging a set)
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

  // Drift-proof endTimestamp sync + screen-lock / app-switch recovery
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

      // Idle or Done: tapping +15s immediately starts a 15s extension countdown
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
      className={`surface-card relative overflow-hidden rounded-2xl border p-4 transition-colors sm:p-5 ${
        isDone
          ? 'border-emerald-400/70 bg-emerald-500/[0.08] shadow-[0_0_28px_-8px_rgba(16,185,129,0.45)]'
          : isFinalTenSeconds
            ? 'border-amber-400/70 bg-amber-500/[0.06] shadow-[0_0_24px_-8px_rgba(245,158,11,0.4)]'
            : isRunning
              ? 'border-emerald-500/45'
              : 'border-zinc-800/90'
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
              isDone
                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                : isRunning
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-400'
            }`}
          >
            {isDone ? (
              <BellRing className="h-4 w-4 animate-bounce" />
            ) : (
              <Timer className="h-4 w-4" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-zinc-100">
                组间休息倒计时
              </h2>
              {isRunning && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  计时中
                </span>
              )}
              {isDone && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400 px-2 py-0.5 text-[10px] font-bold text-zinc-950">
                  开下一组！
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400">
              锁屏/切微信零丢秒 · 归零响铃+震动提醒
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleAutoRest}
            aria-pressed={autoRestAfterLog}
            title="记完一组后自动启动组间倒计时"
            className={`inline-flex min-h-[44px] items-center gap-1 rounded-xl border px-2.5 text-xs font-medium transition active:scale-95 ${
              autoRestAfterLog
                ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                : 'border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            <span>记完自启</span>
          </button>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={state.muted ? '开启提示音' : '静音提示音'}
            title={state.muted ? '提示音已静音（点击开启）' : '提示音已开启（点击静音）'}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100 active:scale-95"
          >
            {state.muted ? (
              <VolumeX className="h-4 w-4 text-zinc-500" />
            ) : (
              <Volume2 className="h-4 w-4 text-emerald-400" />
            )}
          </button>
        </div>
      </div>

      {/* High-Contrast Clock Display */}
      <div className="mt-4 rounded-2xl border border-zinc-800/85 bg-zinc-950/80 px-4 py-4">
        <div className="flex items-baseline justify-between gap-2">
          <span
            className={`font-mono text-5xl font-bold tracking-tight tabular-nums sm:text-6xl ${
              isDone
                ? 'text-emerald-300'
                : isFinalTenSeconds
                  ? 'text-amber-300'
                  : isRunning
                    ? 'text-zinc-50'
                    : 'text-zinc-200'
            }`}
          >
            {formatRestClockMs(state.remainingMs)}
          </span>

          <div className="text-right">
            <p className="font-mono text-xs font-semibold tabular-nums text-zinc-400">
              目标 {state.totalSeconds}s
            </p>
            <p className="mt-0.5 text-xs font-medium text-zinc-500">
              {isDone
                ? '组休结束 · 准备上重量'
                : isFinalTenSeconds
                  ? '最后 10 秒 · 握杠就位'
                  : isRunning
                    ? '可锁屏或切屏'
                    : state.status === 'paused'
                      ? '已暂停'
                      : '点下方秒数一键开表'}
            </p>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="mt-3.5 h-2.5 w-full overflow-hidden rounded-full bg-zinc-900">
          <div
            className={`h-full rounded-full transition-[width] duration-200 ease-linear ${
              isDone
                ? 'bg-emerald-400'
                : isFinalTenSeconds
                  ? 'bg-gradient-to-r from-amber-500 to-amber-300'
                  : 'bg-gradient-to-r from-emerald-500 to-teal-300'
            }`}
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* 4 Big One-Thumb Preset Buttons: 60s / 90s / 120s / 180s */}
      <div className="mt-3 grid grid-cols-4 gap-2">
        {REST_PRESETS_SECONDS.map((sec) => {
          const isSelectedPreset =
            state.presetSeconds === sec && (isRunning || state.status === 'paused');
          return (
            <button
              key={sec}
              type="button"
              onClick={() => startCountdown(sec, true)}
              className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border font-mono text-sm font-bold tabular-nums transition active:scale-95 ${
                isSelectedPreset
                  ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200 shadow-[0_0_16px_-4px_rgba(16,185,129,0.45)]'
                  : 'border-zinc-700/80 bg-zinc-900/90 text-zinc-100 hover:border-emerald-500/50 hover:bg-emerald-500/10 hover:text-emerald-200'
              }`}
            >
              <span>{sec}s</span>
            </button>
          );
        })}
      </div>

      {/* Fine-Tune (+15s / -15s) & Playback Controls (All >= 44px touch targets) */}
      <div className="mt-2.5 grid grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => handleAdjustSeconds(-15)}
          disabled={state.status === 'idle' || state.status === 'done'}
          aria-label="减少 15 秒"
          className="inline-flex min-h-[46px] items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/80 font-mono text-xs font-bold text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100 active:scale-95 disabled:opacity-40"
        >
          <Minus className="h-3.5 w-3.5" />
          <span>15s</span>
        </button>

        <button
          type="button"
          onClick={() => handleAdjustSeconds(15)}
          aria-label="增加 15 秒"
          className="inline-flex min-h-[46px] items-center justify-center gap-1 rounded-xl border border-amber-500/40 bg-amber-500/12 font-mono text-xs font-bold text-amber-200 transition hover:bg-amber-500/20 active:scale-95"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>15s</span>
        </button>

        <button
          type="button"
          onClick={handlePauseOrResume}
          className={`inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition active:scale-95 ${
            isRunning
              ? 'border border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
              : 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
          }`}
        >
          {isRunning ? (
            <>
              <Pause className="h-4 w-4" />
              <span>暂停</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4 fill-current" />
              <span>{state.status === 'paused' ? '继续' : '开始'}</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleReset}
          aria-label="重置倒计时"
          className="inline-flex min-h-[46px] items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950/90 text-xs font-medium text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100 active:scale-95"
        >
          <RotateCcw className="h-4 w-4" />
          <span>归零</span>
        </button>
      </div>
    </section>
  );
}
