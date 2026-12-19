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
import {
  playGentleChime,
  primeAudioContext,
  resumeAudioContextIfNeeded,
  testTimerChime,
  triggerTimerVibration,
} from '@/components/ui-meta';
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
  triggerTimerVibration();
}

export interface RestTimerTrigger {
  id: number;
  seconds?: number;
}

interface RestTimerCardProps {
  externalTrigger?: RestTimerTrigger | null;
  recommendedSeconds?: number | null;
  recommendedExerciseName?: string | null;
  autoRestAfterLog: boolean;
  onToggleAutoRest: () => void;
  onRestFinished?: () => void;
}

export function RestTimerCard({
  externalTrigger,
  recommendedSeconds = null,
  recommendedExerciseName = null,
  autoRestAfterLog,
  onToggleAutoRest,
  onRestFinished,
}: RestTimerCardProps) {
  const [state, setState] = useState<PersistedRestState>(DEFAULT_REST_STATE);
  const [hydrated, setHydrated] = useState(false);

  const stateRef = useRef<PersistedRestState>(state);
  const lastExternalTriggerIdRef = useRef<number | null>(null);
  const lastSyncedRecRef = useRef<string | null>(null);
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

  // 切换动作时，若计时器处于空闲/已完成态，自动将预设同步为该动作推荐休息秒数；
  // 若正在计时或已暂停，绝不强行中断，仅更新下次启动预设。
  useEffect(() => {
    if (!hydrated || !recommendedSeconds) return;
    const syncKey = `${recommendedExerciseName ?? ''}::${recommendedSeconds}`;
    if (lastSyncedRecRef.current === syncKey) return;
    lastSyncedRecRef.current = syncKey;

    const safeSec = Math.max(15, Math.min(600, Math.round(recommendedSeconds)));
    const id = window.setTimeout(() => {
      setState((prev) => {
        if (prev.status === 'running' || prev.status === 'paused') {
          if (prev.presetSeconds === safeSec) return prev;
          const next: PersistedRestState = {
            ...prev,
            presetSeconds: safeSec,
          };
          savePersistedRest(next);
          return next;
        }

        if (
          prev.presetSeconds === safeSec &&
          prev.totalSeconds === safeSec &&
          prev.remainingMs === safeSec * 1000 &&
          prev.status === 'idle'
        ) {
          return prev;
        }

        const next: PersistedRestState = {
          ...prev,
          status: 'idle',
          presetSeconds: safeSec,
          totalSeconds: safeSec,
          endTimestamp: null,
          remainingMs: safeSec * 1000,
          notifiedEndTimestamp: null,
        };
        savePersistedRest(next);
        return next;
      });
    }, 0);

    return () => window.clearTimeout(id);
  }, [hydrated, recommendedSeconds, recommendedExerciseName]);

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
        resumeAudioContextIfNeeded();
        syncClock();
      }
    };
    const onFocusOrShow = () => {
      resumeAudioContextIfNeeded();
      syncClock();
    };
    window.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocusOrShow);
    window.addEventListener('pageshow', onFocusOrShow);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocusOrShow);
      window.removeEventListener('pageshow', onFocusOrShow);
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

  const handleSelectPreset = useCallback((seconds: number) => {
    primeAudioContext();
    const safeSec = Math.max(5, Math.min(900, Math.round(seconds)));
    const ms = safeSec * 1000;

    setState((prev) => {
      if (prev.status === 'running') {
        const next: PersistedRestState = {
          ...prev,
          presetSeconds: safeSec,
          totalSeconds: safeSec,
          endTimestamp: Date.now() + ms,
          remainingMs: ms,
          notifiedEndTimestamp: null,
        };
        savePersistedRest(next);
        return next;
      }

      const next: PersistedRestState = {
        ...prev,
        status: 'idle',
        presetSeconds: safeSec,
        totalSeconds: safeSec,
        endTimestamp: null,
        remainingMs: ms,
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
        isDone || isFinalTenSeconds ? 'ring-1 ring-[#d99b43]/55' : ''
      }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5]">
            组间休息
          </h2>
          {isRunning && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#e5b15c]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#e5b15c]" />
              计时中
            </span>
          )}
          {isDone && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#34d399]">
              <BellRing className="h-3 w-3" />
              开下一组
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => testTimerChime()}
            title="立即解锁音频并试听休息结束提示音"
            className="btn-secondary inline-flex h-10 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#d4d8e1] transition active:scale-95 sm:h-8 sm:px-2 sm:text-[11px]"
          >
            <BellRing className="h-3 w-3 text-[#e5b15c]" />
            <span>试听</span>
          </button>

          <button
            type="button"
            onClick={onToggleAutoRest}
            aria-pressed={autoRestAfterLog}
            title="记完一组后自动启动组间倒计时"
            className={`inline-flex h-10 items-center gap-1 rounded-lg px-3 text-xs font-medium transition active:scale-95 sm:h-8 sm:px-2.5 sm:text-[11px] ${
              autoRestAfterLog
                ? 'border border-[#d99b43]/40 bg-[#d99b43]/16 text-[#f7dca8]'
                : 'btn-secondary text-[#9aa0ad]'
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
            className="btn-secondary inline-flex h-10 items-center justify-center gap-1 rounded-lg px-2.5 text-[11px] font-medium transition active:scale-95 sm:h-8 sm:px-2"
          >
            {state.muted ? (
              <>
                <VolumeX className="h-3.5 w-3.5 text-[#8e95a2]" />
                <span className="text-[#8e95a2]">静音</span>
              </>
            ) : (
              <>
                <Volume2 className="h-3.5 w-3.5 text-[#d4d8e1]" />
                <span className="text-[#d4d8e1]">铃声</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Precision Clock Display */}
      <div
        className="mt-4 rounded-xl border border-white/[0.07] bg-[#0b0c0e]/85 px-4 py-4"
        style={
          isRunning
            ? {
                backgroundImage:
                  'radial-gradient(ellipse 80% 70% at 50% 0%, rgba(217, 155, 67, 0.14), transparent 72%)',
              }
            : undefined
        }
      >
        <div className="flex items-baseline justify-between gap-2">
          <span
            className={`text-5xl font-semibold tracking-[-0.04em] tabular-nums sm:text-[54px] sm:leading-none ${
              isDone
                ? 'text-[#34d399]'
                : isFinalTenSeconds
                  ? 'text-[#e5b15c]'
                  : 'text-[#f2f3f5]'
            }`}
          >
            {formatRestClockMs(state.remainingMs)}
          </span>

          <div className="text-right">
            <p className="font-mono text-xs font-medium tabular-nums text-[#bcc2ce]">
              目标 {state.totalSeconds}s
              {recommendedSeconds ? (
                <span className="ml-1.5 text-[11px] text-[#e5b15c]">
                  · 推荐 {recommendedSeconds}s
                </span>
              ) : null}
            </p>
            <p className="mt-0.5 text-[11px] text-[#8e95a2]">
              {isDone
                ? '组休结束'
                : isFinalTenSeconds
                  ? '最后 10 秒'
                  : isRunning
                    ? '锁屏零丢秒'
                    : state.status === 'paused'
                      ? '已暂停'
                      : recommendedExerciseName
                        ? `${recommendedExerciseName} · 点击开始`
                        : '选好时长 · 点击开始'}
            </p>
          </div>
        </div>

        {/* Slim Amber Progress Bar */}
        <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
          <div
            className="progress-fill h-full rounded-full transition-[width] duration-200 ease-linear"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* Duration Preset Selector (Selects preset cleanly; single unified Start button below) */}
      <div className="mt-3 grid grid-cols-4 gap-1.5">
        {REST_PRESETS_SECONDS.map((sec) => {
          const isSelectedPreset = state.presetSeconds === sec;
          return (
            <button
              key={sec}
              type="button"
              onClick={() => handleSelectPreset(sec)}
              aria-pressed={isSelectedPreset}
              title={`设定组间休息为 ${sec} 秒`}
              className={`flex h-10 items-center justify-center rounded-lg font-mono text-xs font-medium tabular-nums transition active:scale-95 sm:h-9 ${
                isSelectedPreset
                  ? 'border border-[#d99b43]/50 bg-[#d99b43]/16 font-semibold text-[#f2f3f5]'
                  : 'btn-secondary text-[#9aa0ad]'
              }`}
            >
              {sec}s
            </button>
          );
        })}
      </div>

      {/* Unified Primary Playback Trigger + Fine-Tune Controls */}
      <div className="mt-2.5 flex items-center gap-1.5">
        <button
          type="button"
          onClick={handlePauseOrResume}
          className={`inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition active:scale-[0.98] sm:h-9 ${
            isRunning
              ? 'border border-[#d99b43]/45 bg-[#d99b43]/18 text-[#f7dca8] hover:bg-[#d99b43]/26'
              : 'border border-white/[0.16] bg-white/[0.1] text-[#f2f3f5] hover:bg-white/[0.15]'
          }`}
        >
          {isRunning ? (
            <>
              <Pause className="h-3.5 w-3.5" />
              <span>暂停</span>
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5 fill-[#e5b15c] text-[#e5b15c]" />
              <span>
                {state.status === 'paused'
                  ? '继续计时'
                  : `开始 ${state.presetSeconds}s`}
              </span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleAdjustSeconds(-15)}
          disabled={state.status === 'idle' || state.status === 'done'}
          aria-label="减少 15 秒"
          title="减少 15 秒"
          className="btn-secondary inline-flex h-10 shrink-0 items-center justify-center gap-0.5 rounded-lg px-2.5 font-mono text-xs font-medium tabular-nums transition active:scale-95 disabled:opacity-35 sm:h-9"
        >
          <Minus className="h-3 w-3" />
          <span>15s</span>
        </button>

        <button
          type="button"
          onClick={() => handleAdjustSeconds(15)}
          aria-label="增加 15 秒"
          title="增加 15 秒"
          className="btn-secondary inline-flex h-10 shrink-0 items-center justify-center gap-0.5 rounded-lg px-2.5 font-mono text-xs font-medium tabular-nums transition active:scale-95 sm:h-9"
        >
          <Plus className="h-3 w-3" />
          <span>15s</span>
        </button>

        <button
          type="button"
          onClick={handleReset}
          aria-label="重置倒计时"
          title="重置归零"
          className="btn-tertiary inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-lg px-2.5 text-xs font-medium transition active:scale-95 sm:h-9"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>归零</span>
        </button>
      </div>

      <p className="mt-2.5 text-[11px] text-[#8e95a2]">
        iPhone 开启侧边静音拨片时网页音会被静音
      </p>
    </section>
  );
}
