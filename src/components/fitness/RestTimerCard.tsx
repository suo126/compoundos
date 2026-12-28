'use client';

import { memo, useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  BellRing,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { ModalShell } from '@/components/ModalShell';
import {
  getClientWorkbenchPreferences,
  useWorkbenchPreferences,
} from '@/lib/preferences';
import {
  playGentleChime,
  primeAudioContext,
  resumeAudioContextIfNeeded,
  testTimerChime,
  triggerTimerVibration,
} from '@/lib/ui-meta';
import {
  PUSH_TAG_FITNESS_REST,
  buildRestPushNotification,
  cancelTimerPush,
  scheduleTimerPush,
} from '@/lib/push-client';
import { formatRestClockMs } from '@/lib/fitness-meta';

const REST_STORAGE_KEY = 'compoundos_fitness_rest_timer_v1';
const REST_PRESETS_SECONDS = [60, 90, 120, 180] as const;

const DIAL_CENTER = 100;
const DIAL_ARC_RADIUS = 71;
const DIAL_ARC_CIRCUMFERENCE = 2 * Math.PI * DIAL_ARC_RADIUS;

interface DialTick {
  index: number;
  isMajor: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const CHRONOGRAPH_TICKS: readonly DialTick[] = Array.from({ length: 60 }, (_, index) => {
  const isMajor = index % 5 === 0;
  const angleRad = ((index * 6 - 90) * Math.PI) / 180;
  const rInner = isMajor ? 81.5 : 85.5;
  const rOuter = 91;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return {
    index,
    isMajor,
    x1: Math.round((DIAL_CENTER + cos * rInner) * 100) / 100,
    y1: Math.round((DIAL_CENTER + sin * rInner) * 100) / 100,
    x2: Math.round((DIAL_CENTER + cos * rOuter) * 100) / 100,
    y2: Math.round((DIAL_CENTER + sin * rOuter) * 100) / 100,
  };
});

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

function buildDefaultRestState(defaultSeconds = 90): PersistedRestState {
  const safeSec = Math.max(15, Math.min(600, Math.round(defaultSeconds)));
  return {
    status: 'idle',
    presetSeconds: safeSec,
    totalSeconds: safeSec,
    endTimestamp: null,
    remainingMs: safeSec * 1000,
    muted: false,
    notifiedEndTimestamp: null,
  };
}

const DEFAULT_REST_STATE: PersistedRestState = buildDefaultRestState(90);

function savePersistedRest(state: PersistedRestState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REST_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function loadPersistedRest(fallbackPresetSeconds = 90): PersistedRestState {
  const fallbackState = buildDefaultRestState(fallbackPresetSeconds);
  if (typeof window === 'undefined') return fallbackState;
  try {
    const raw = window.localStorage.getItem(REST_STORAGE_KEY);
    if (!raw) return fallbackState;
    const rawParsed = JSON.parse(raw) as unknown;
    if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
      return fallbackState;
    }
    const parsed = rawParsed as Partial<PersistedRestState>;

    const presetSeconds =
      typeof parsed.presetSeconds === 'number' &&
      parsed.presetSeconds >= 15 &&
      parsed.presetSeconds <= 600
        ? Math.round(parsed.presetSeconds)
        : fallbackState.presetSeconds;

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
      status: status === 'running' ? 'idle' : status,
      presetSeconds,
      totalSeconds,
      endTimestamp: null,
      remainingMs,
      muted,
      notifiedEndTimestamp,
    };
  } catch {
    return fallbackState;
  }
}

function triggerRestCompleteAlert(muted: boolean): void {
  const prefs = getClientWorkbenchPreferences();
  if (!muted && prefs.timer_sound_enabled) {
    playGentleChime();
  }
  if (prefs.timer_vibration_enabled) {
    triggerTimerVibration();
  }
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
  compact?: boolean;
  /** 手机端 (< lg) 呈现吸底紧凑计时条，点开弹出完整 60 刻度表盘；桌面端保持完整卡片 */
  mobileStickyBar?: boolean;
  onToggleAutoRest: () => void;
  onRestFinished?: () => void;
}

export const RestTimerCard = memo(function RestTimerCard({
  externalTrigger,
  recommendedSeconds = null,
  recommendedExerciseName = null,
  autoRestAfterLog,
  compact = false,
  mobileStickyBar = false,
  onToggleAutoRest,
  onRestFinished,
}: RestTimerCardProps) {
  const prefs = useWorkbenchPreferences();
  const defaultRestSeconds = Math.max(
    15,
    Math.min(600, Math.round(prefs.fitness_default_rest_seconds || 90)),
  );

  const uid = useId().replace(/:/g, '');
  const coralGradId = `chrono-coral-${uid}`;
  const mintGradId = `chrono-mint-${uid}`;
  const mangoGradId = `chrono-mango-${uid}`;

  const [state, setState] = useState<PersistedRestState>(DEFAULT_REST_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [mobileDialOpen, setMobileDialOpen] = useState(false);
  const [mobileBarMinimized, setMobileBarMinimized] = useState(false);

  const stateRef = useRef<PersistedRestState>(state);
  const defaultRestSecondsRef = useRef<number>(defaultRestSeconds);
  const lastExternalTriggerIdRef = useRef<number | null>(null);
  const lastSyncedRecRef = useRef<string | null>(null);
  const onRestFinishedRef = useRef(onRestFinished);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    defaultRestSecondsRef.current = defaultRestSeconds;
  }, [defaultRestSeconds]);

  useEffect(() => {
    onRestFinishedRef.current = onRestFinished;
  }, [onRestFinished]);

  useEffect(() => {
    const id = window.setTimeout(() => {
      const loaded = loadPersistedRest(defaultRestSecondsRef.current);
      setState(loaded);
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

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
  // 当 recommendedSeconds 为 null 且计时器处于 idle 态时，使用全局偏好 prefs.fitness_default_rest_seconds。
  useEffect(() => {
    if (!hydrated) return;

    if (recommendedSeconds) {
      const syncKey = `rec::${recommendedExerciseName ?? ''}::${recommendedSeconds}`;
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
    }

    const defaultSyncKey = `default::${defaultRestSeconds}`;
    if (lastSyncedRecRef.current === defaultSyncKey) return;
    lastSyncedRecRef.current = defaultSyncKey;

    const id = window.setTimeout(() => {
      setState((prev) => {
        if (prev.status !== 'idle') return prev;
        if (
          prev.presetSeconds === defaultRestSeconds &&
          prev.totalSeconds === defaultRestSeconds &&
          prev.remainingMs === defaultRestSeconds * 1000
        ) {
          return prev;
        }
        const next: PersistedRestState = {
          ...prev,
          status: 'idle',
          presetSeconds: defaultRestSeconds,
          totalSeconds: defaultRestSeconds,
          endTimestamp: null,
          remainingMs: defaultRestSeconds * 1000,
          notifiedEndTimestamp: null,
        };
        savePersistedRest(next);
        return next;
      });
    }, 0);

    return () => window.clearTimeout(id);
  }, [
    hydrated,
    recommendedSeconds,
    recommendedExerciseName,
    defaultRestSeconds,
  ]);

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
          Math.ceil(prev.remainingMs / 1000) === Math.ceil(remaining / 1000)
            ? prev
            : { ...prev, remainingMs: remaining },
        );
      }
    };

    syncClock();
    const intervalId = window.setInterval(syncClock, 500);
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

  // Background Web Push sync: schedule on run/resume/adjust, cancel ONLY when previously scheduled.
  const hasScheduledPushRef = useRef(false);
  useEffect(() => {
    if (!hydrated) return;

    if (
      state.status === 'running' &&
      state.endTimestamp &&
      state.endTimestamp > Date.now() + 500
    ) {
      hasScheduledPushRef.current = true;
      void scheduleTimerPush({
        ...buildRestPushNotification(state.totalSeconds, recommendedExerciseName),
        endAt: state.endTimestamp,
      });
      return;
    }

    if (hasScheduledPushRef.current) {
      hasScheduledPushRef.current = false;
      void cancelTimerPush(PUSH_TAG_FITNESS_REST);
    }
  }, [
    hydrated,
    state.status,
    state.endTimestamp,
    state.totalSeconds,
    recommendedExerciseName,
  ]);

  // Listen for Settings "重置计时缓存" event to immediately reset mounted card & cancel pending rest push.
  useEffect(() => {
    const handleResetTimersEvent = () => {
      lastSyncedRecRef.current = null;
      const fresh = buildDefaultRestState(defaultRestSecondsRef.current);
      stateRef.current = fresh;
      setState(fresh);
      hasScheduledPushRef.current = false;
      void cancelTimerPush(PUSH_TAG_FITNESS_REST);
    };

    window.addEventListener('compoundos:reset-timers', handleResetTimersEvent);
    return () => {
      window.removeEventListener(
        'compoundos:reset-timers',
        handleResetTimersEvent,
      );
    };
  }, []);

  const handleAdjustSeconds = useCallback((deltaSeconds: number) => {
    primeAudioContext();
    setState((prev) => {
      const deltaMs = deltaSeconds * 1000;

      if (prev.status === 'running' && prev.endTimestamp) {
        const currentRemaining = Math.max(0, prev.endTimestamp - Date.now());
        const nextRemaining = Math.max(
          5000,
          Math.min(900_000, currentRemaining + deltaMs),
        );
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
        const nextRemaining = Math.max(
          5000,
          Math.min(900_000, prev.remainingMs + deltaMs),
        );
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
  const isRunning = state.status === 'running';
  const isPaused = state.status === 'paused';
  const isDone = state.status === 'done';
  const isFinalTenSeconds = isRunning && state.remainingMs <= 10_000;

  // Remaining-time sweep: full Coral arc when ready, sweeps smoothly down while running,
  // locks to full celebratory Mint arc when completed.
  const dialFraction = isDone
    ? 1
    : state.status === 'idle'
      ? 1
      : Math.max(0.015, Math.min(1, state.remainingMs / totalMs));

  const dashOffset =
    Math.round(DIAL_ARC_CIRCUMFERENCE * (1 - dialFraction) * 100) / 100;

  const activeStrokeUrl = isDone
    ? `url(#${mintGradId})`
    : isFinalTenSeconds
      ? `url(#${mangoGradId})`
      : `url(#${coralGradId})`;

  const litTickCount = Math.round(dialFraction * 60);

  const renderFullCard = (inModal = false) => (
    <section
      aria-label="组间休息倒计时"
      className={`${inModal ? '' : 'tactile-card rounded-2xl'} relative transition ${
        inModal
          ? 'p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]'
          : compact
            ? 'p-2.5 lg:p-2 wide:p-3'
            : 'p-4 sm:p-5'
      } ${
        !inModal && isDone
          ? 'ring-1 ring-mint-accent/60'
          : !inModal && isFinalTenSeconds
            ? 'ring-1 ring-amber-accent/60'
            : ''
      }`}
    >
      {/* Compact Tactile Top Bar (Always 1 line in compact mode) */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <h2 className="shrink-0 text-sm font-bold tracking-tight text-ink">
            组间休息
          </h2>

          {isRunning ? (
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10.5px] font-semibold ${
                isFinalTenSeconds
                  ? 'border-amber-accent/40 bg-amber-accent/14 text-amber-ink'
                  : 'border-coral-accent/40 bg-coral-accent/14 text-coral-ink'
              }`}
            >
              <span
                className={`live-pulse-dot h-1.5 w-1.5 rounded-full ${
                  isFinalTenSeconds
                    ? 'bg-amber-accent text-amber-ink'
                    : 'bg-coral-accent text-coral-ink'
                }`}
              />
              {isFinalTenSeconds ? '10s' : '计时'}
            </span>
          ) : isDone ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-mint-accent/45 bg-mint-accent/16 px-1.5 py-0.5 text-[10.5px] font-bold text-mint-ink">
              开下一组
            </span>
          ) : isPaused ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-accent/35 bg-amber-accent/12 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-ink">
              暂停
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-ink-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-mint-accent/75" />
              待命
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => testTimerChime()}
            aria-label="试听提示音"
            title="试听提示音（同步解锁 iOS 音频）"
            className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 whitespace-nowrap px-2 text-[11px] font-semibold text-ink sm:h-8 sm:min-h-0 sm:min-w-0"
          >
            <BellRing className="h-3.5 w-3.5 text-amber-ink" />
            <span className="hidden sm:inline">试听</span>
          </button>

          <button
            type="button"
            onClick={onToggleAutoRest}
            aria-pressed={autoRestAfterLog}
            title="记完一组后自动启动组间倒计时"
            className={`inline-flex min-h-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-[10px] px-2 text-[11px] font-bold transition active:translate-y-[1px] sm:h-8 sm:min-h-0 ${
              autoRestAfterLog
                ? 'border border-amber-accent/55 border-b-[2.5px] dark:border-b-[#8c5a06] bg-amber-accent/16 text-amber-ink'
                : 'btn-secondary text-ink-2'
            }`}
          >
            <Zap className="h-3 w-3" />
            <span>自启</span>
          </button>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={state.muted ? '开启提示音' : '静音提示音'}
            title={
              state.muted
                ? '提示音已静音（点击开启）· iPhone 侧边静音拨片会静音网页提示音'
                : '提示音已开启（点击静音）· 锁屏零丢秒'
            }
            className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 whitespace-nowrap px-2 text-[11px] font-semibold sm:h-8 sm:min-h-0 sm:min-w-0"
          >
            {state.muted ? (
              <VolumeX className="h-3.5 w-3.5 text-ink-muted" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 text-mint-ink" />
            )}
            <span className="hidden sm:inline">
              {state.muted ? '静音' : '铃声'}
            </span>
          </button>

          {inModal && (
            <button
              type="button"
              onClick={() => setMobileDialOpen(false)}
              aria-label="关闭组间休息表盘"
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-[10px] text-ink-2 hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Bespoke 60-Tick Circular Chronograph Dial (Click dial to Start / Pause) */}
      <div className={compact && !inModal ? 'mt-1.5 flex justify-center' : 'mt-3 flex justify-center'}>
        <button
          type="button"
          onClick={handlePauseOrResume}
          aria-label={
            isRunning
              ? '暂停组间休息倒计时'
              : isPaused
                ? '继续组间休息倒计时'
                : `开始 ${state.presetSeconds} 秒组间休息倒计时`
          }
          title={isRunning ? '点击表盘暂停' : '点击表盘开始计时'}
          className={`group relative flex cursor-pointer items-center justify-center rounded-full bg-well p-1 shadow-[inset_0_2px_6px_rgba(29,62,66,0.08)] ring-1 ring-hairline transition hover:ring-hairline-strong active:scale-[0.985] dark:shadow-[inset_0_3px_10px_rgba(0,0,0,0.58),0_1px_0_rgba(255,255,255,0.08)] dark:ring-white/[0.08] ${
            compact && !inModal
              ? 'h-[90px] w-[90px] wide:h-[98px] wide:w-[98px]'
              : inModal
                ? 'h-[172px] w-[172px]'
                : 'h-[196px] w-[196px]'
          }`}
        >
          <svg
            viewBox="0 0 200 200"
            className={`select-none ${
              compact && !inModal
                ? 'h-[82px] w-[82px] wide:h-[90px] wide:w-[90px]'
                : inModal
                  ? 'h-[164px] w-[164px]'
                  : 'h-[188px] w-[188px]'
            }`}
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={coralGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#E07A5F" />
                <stop offset="100%" stopColor="#C96045" />
              </linearGradient>
              <linearGradient id={mintGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#4B8B73" />
                <stop offset="100%" stopColor="#3E7F68" />
              </linearGradient>
              <linearGradient id={mangoGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#F0BC68" />
                <stop offset="100%" stopColor="#E6A94D" />
              </linearGradient>
            </defs>

            {/* Recessed Dial Well Background */}
            <circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={96}
              fill="var(--bg-well)"
              stroke="var(--border-subtle)"
              strokeWidth="1"
            />

            {/* Subtle Ambient Core Sheen */}
            <circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={62}
              fill={
                isDone
                  ? 'rgba(75, 139, 115, 0.1)'
                  : isRunning
                    ? isFinalTenSeconds
                      ? 'rgba(230, 169, 77, 0.12)'
                      : 'rgba(224, 122, 95, 0.1)'
                    : 'rgba(29, 62, 66, 0.03)'
              }
            />

            {/* 60 Radial Chronograph Tick Marks (Major ticks every 5) */}
            <g>
              {CHRONOGRAPH_TICKS.map((tick) => {
                const isLit = isDone || tick.index < litTickCount;
                const strokeColor = isDone
                  ? tick.isMajor
                    ? 'var(--tone-mint)'
                    : 'rgba(75, 139, 115, 0.45)'
                  : isLit
                    ? isFinalTenSeconds
                      ? tick.isMajor
                        ? 'var(--tone-amber)'
                        : 'rgba(230, 169, 77, 0.48)'
                      : tick.isMajor
                        ? 'var(--tone-coral)'
                        : 'rgba(130, 148, 152, 0.42)'
                    : tick.isMajor
                      ? 'rgba(120, 138, 144, 0.36)'
                      : 'rgba(120, 138, 144, 0.16)';

                return (
                  <line
                    key={tick.index}
                    x1={tick.x1}
                    y1={tick.y1}
                    x2={tick.x2}
                    y2={tick.y2}
                    stroke={strokeColor}
                    strokeWidth={tick.isMajor ? 2 : 1.15}
                    strokeLinecap="round"
                  />
                );
              })}
            </g>

            {/* Recessed Progress Track */}
            <circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={DIAL_ARC_RADIUS}
              fill="none"
              stroke="var(--border-subtle)"
              strokeWidth="7.5"
            />

            {/* Sweeping Rounded-Cap Chronograph Arc */}
            <circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={DIAL_ARC_RADIUS}
              fill="none"
              stroke={activeStrokeUrl}
              strokeWidth="7.5"
              strokeLinecap="round"
              strokeDasharray={DIAL_ARC_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              transform={`rotate(-90 ${DIAL_CENTER} ${DIAL_CENTER})`}
              className="transition-[stroke-dashoffset] duration-200 ease-linear"
            />
          </svg>

          {/* Centered Countdown Readout & Exercise Telemetry */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
            <span
              className={`font-mono font-bold leading-none tracking-[-0.04em] tabular-nums transition-colors ${
                compact ? 'text-[26px]' : 'text-[33px]'
              } ${
                isDone
                  ? 'text-mint-ink'
                  : isFinalTenSeconds
                    ? 'text-amber-ink'
                    : 'text-ink'
              }`}
            >
              {formatRestClockMs(state.remainingMs)}
            </span>

            <span className="mt-1 max-w-[92px] truncate font-mono text-[9.5px] font-semibold tracking-tight tabular-nums text-ink-2">
              {compact ? (
                recommendedSeconds ? (
                  <span className="text-amber-ink">推 {recommendedSeconds}s</span>
                ) : (
                  <span>目标 {state.totalSeconds}s</span>
                )
              ) : (
                <>
                  目标 {state.totalSeconds}s
                  {recommendedSeconds ? (
                    <span className="text-amber-ink"> · 推 {recommendedSeconds}s</span>
                  ) : (
                    <span className="text-ink-muted"> · 默 {defaultRestSeconds}s</span>
                  )}
                </>
              )}
            </span>

            {!compact && (
              <span className="mt-0.5 max-w-[114px] truncate text-[9.5px] font-medium text-ink-muted">
                {isDone
                  ? '组休完成 · 点击重开'
                  : isRunning
                    ? '点击表盘暂停'
                    : isPaused
                      ? '已暂停 · 点击继续'
                      : recommendedExerciseName
                        ? `${recommendedExerciseName} · 点击开始`
                        : '点击表盘开始'}
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Tactile 4-Preset Row */}
      <div className={compact ? 'mt-1.5 grid grid-cols-4 gap-1.5 wide:mt-2' : 'mt-3.5 grid grid-cols-4 gap-2'}>
        {REST_PRESETS_SECONDS.map((sec) => {
          const isSelectedPreset = state.presetSeconds === sec;
          const isRecommended = recommendedSeconds === sec;
          return (
            <button
              key={sec}
              type="button"
              onClick={() => handleSelectPreset(sec)}
              aria-pressed={isSelectedPreset}
              title={
                isRecommended
                  ? `当前动作推荐组休 ${sec} 秒`
                  : `设定组间休息为 ${sec} 秒`
              }
              className={`relative flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-[11px] font-mono text-xs font-bold tabular-nums transition active:translate-y-[1px] sm:min-h-0 sm:min-w-0 sm:h-9 ${
                isSelectedPreset
                  ? 'border border-amber-accent/60 dark:border-b-[3px] dark:border-b-[#8c5a06] bg-amber-accent/16 text-amber-ink dark:shadow-[inset_0_1px_0_rgba(255,235,180,0.22)]'
                  : 'btn-secondary text-ink-2'
              }`}
            >
              <span>{sec}s</span>
              {isRecommended && (
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-coral-accent"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* 3D-Lip Playback & Fine-Tune Keycaps (-15s / Start-Pause / +15s / Reset) */}
      <div className={compact ? 'mt-1.5 flex items-center gap-1.5 wide:mt-2' : 'mt-2.5 flex items-center gap-1.5'}>
        <button
          type="button"
          onClick={() => handleAdjustSeconds(-15)}
          disabled={state.status === 'idle' || state.status === 'done'}
          aria-label="减少 15 秒"
          title="减少 15 秒"
          className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-0.5 whitespace-nowrap px-2.5 font-mono text-xs font-bold tabular-nums sm:min-h-0 sm:min-w-0 sm:h-10"
        >
          <Minus className="h-3 w-3" />
          <span>15s</span>
        </button>

        <button
          type="button"
          onClick={handlePauseOrResume}
          className={`inline-flex min-h-[40px] min-w-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs font-bold sm:min-h-0 sm:min-w-0 sm:h-10 ${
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
          onClick={() => handleAdjustSeconds(15)}
          aria-label="增加 15 秒"
          title="增加 15 秒"
          className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-0.5 whitespace-nowrap px-2.5 font-mono text-xs font-bold tabular-nums sm:min-h-0 sm:min-w-0 sm:h-10"
        >
          <Plus className="h-3 w-3" />
          <span>15s</span>
        </button>

        <button
          type="button"
          onClick={handleReset}
          aria-label="重置倒计时"
          title="重置归零"
          className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs font-semibold text-ink-2 sm:min-h-0 sm:min-w-0 sm:h-10"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>归零</span>
        </button>
      </div>

      {(!compact || inModal) && (
        <p className="mt-3 text-center text-[11px] leading-relaxed text-ink-muted">
          {!prefs.timer_sound_enabled && !prefs.timer_vibration_enabled
            ? '提示音与震动已在设置中关闭 · 锁屏零丢秒'
            : !prefs.timer_sound_enabled
              ? '提示音已在设置中关闭 · 震动提醒已开启 · 锁屏零丢秒'
              : 'iPhone 开启侧边静音拨片时网页音会被静音 · 锁屏零丢秒'}
        </p>
      )}
    </section>
  );

  if (!mobileStickyBar) {
    return renderFullCard(false);
  }

  return (
    <>
      {/* Desktop (>= lg): Full Chronograph Card */}
      <div className="hidden lg:block">{renderFullCard(false)}</div>

      {/* Mobile (< lg): Sticky-Bottom Compact Rest Bar (Above Tab Bar & Safe Area) */}
      {mobileBarMinimized ? (
        <div
          role="region"
          aria-label="组间休息快捷计时条"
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
            onClick={handlePauseOrResume}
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
              {formatRestClockMs(state.remainingMs)}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMobileBarMinimized(false)}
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
              {formatRestClockMs(state.remainingMs)}
            </span>
            <span className="truncate text-[11px] font-semibold text-ink-muted">
              {isDone
                ? '开下一组'
                : isRunning
                  ? '休息中'
                  : isPaused
                    ? '已暂停'
                    : recommendedSeconds
                      ? `推${recommendedSeconds}s`
                      : '组间休息'}
            </span>
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={handlePauseOrResume}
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
              onClick={handleReset}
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
              onClick={() => setMobileBarMinimized(true)}
              aria-label="折叠组间休息计时条"
              title="折叠为迷你胶囊"
              className="btn-tertiary flex min-h-[40px] min-w-[36px] items-center justify-center rounded-xl text-ink-muted"
            >
              <ChevronDown className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Full Chronograph Sheet */}
      {mobileDialOpen && (
        <ModalShell
          open={mobileDialOpen}
          onClose={() => setMobileDialOpen(false)}
          ariaLabel="组间休息完整表盘"
          panelClassName="surface-elevated w-full max-w-md overflow-hidden rounded-t-3xl sm:rounded-2xl"
        >
          {renderFullCard(true)}
        </ModalShell>
      )}
    </>
  );
});
