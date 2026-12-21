'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  ReceiptText,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  getClientWorkbenchPreferences,
  useWorkbenchPreferences,
} from '@/lib/preferences';
import {
  ALL_PILLARS,
  type ApiErrorResponse,
  type Pillar,
  type PomodoroRequest,
  type PomodoroResponse,
} from '@/types/compound';
import { PillarEmblemSvg } from './TactileIcons';
import {
  PILLAR_META,
  formatClockMs,
  playGentleChime,
  primeAudioContext,
  resumeAudioContextIfNeeded,
  testTimerChime,
  triggerTimerVibration,
} from './ui-meta';

// ============================================================================
// Persistent Timestamp-Based Pomodoro Hook (Zero Drift Across Lock/Tab Switch)
// ============================================================================

const STORAGE_KEY = 'compoundos_pomodoro_v1';

export type PomodoroStatus = 'idle' | 'running' | 'paused' | 'completed';

export interface PomodoroState {
  status: PomodoroStatus;
  pillar: Pillar;
  durationMinutes: number;
  startedAtIso: string | null;
  endTimestamp: number | null;
  remainingMs: number;
  muted: boolean;
  notifiedEndTimestamp?: number | null;
}

const DEFAULT_DURATION_MIN = 25;

const INITIAL_STATE: PomodoroState = {
  status: 'idle',
  pillar: 'english',
  durationMinutes: DEFAULT_DURATION_MIN,
  startedAtIso: null,
  endTimestamp: null,
  remainingMs: DEFAULT_DURATION_MIN * 60 * 1000,
  muted: false,
  notifiedEndTimestamp: null,
};

function loadPersistedState(): PomodoroState {
  if (typeof window === 'undefined') return INITIAL_STATE;
  const prefs = getClientWorkbenchPreferences();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const defaultMinutes = prefs.focus_defaults[INITIAL_STATE.pillar];
      return {
        ...INITIAL_STATE,
        durationMinutes: defaultMinutes,
        remainingMs: defaultMinutes * 60 * 1000,
      };
    }
    const parsed = JSON.parse(raw) as Partial<PomodoroState>;
    const pillar: Pillar =
      typeof parsed.pillar === 'string' &&
      (ALL_PILLARS as readonly string[]).includes(parsed.pillar)
        ? (parsed.pillar as Pillar)
        : 'english';

    const status: PomodoroStatus =
      parsed.status === 'running' ||
      parsed.status === 'paused' ||
      parsed.status === 'completed'
        ? parsed.status
        : 'idle';

    const fallbackMinutes = prefs.focus_defaults[pillar] ?? DEFAULT_DURATION_MIN;
    const durationMinutes =
      typeof parsed.durationMinutes === 'number' &&
      parsed.durationMinutes >= 1 &&
      parsed.durationMinutes <= 240
        ? Math.round(parsed.durationMinutes)
        : fallbackMinutes;

    const muted = Boolean(parsed.muted);
    const startedAtIso =
      typeof parsed.startedAtIso === 'string' ? parsed.startedAtIso : null;
    const notifiedEndTimestamp =
      typeof parsed.notifiedEndTimestamp === 'number'
        ? parsed.notifiedEndTimestamp
        : null;

    if (status === 'running' && typeof parsed.endTimestamp === 'number') {
      const remaining = Math.max(0, parsed.endTimestamp - Date.now());
      return {
        status: 'running',
        pillar,
        durationMinutes,
        startedAtIso,
        endTimestamp: parsed.endTimestamp,
        remainingMs: remaining,
        muted,
        notifiedEndTimestamp,
      };
    }

    const remainingMs =
      typeof parsed.remainingMs === 'number' && parsed.remainingMs >= 0
        ? parsed.remainingMs
        : durationMinutes * 60 * 1000;

    return {
      status,
      pillar,
      durationMinutes,
      startedAtIso,
      endTimestamp: null,
      remainingMs,
      muted,
      notifiedEndTimestamp,
    };
  } catch {
    return INITIAL_STATE;
  }
}

export interface LastSettledSession {
  pillar: Pillar;
  durationMinutes: number;
  xpEarned: number;
  pillarTodayMinutes: number;
}

interface UsePomodoroOptions {
  onSettled: (result: LastSettledSession) => void;
  onUnauthorized: () => void;
  onNotify: (payload: {
    message: string;
    xp?: number;
    tone?: 'success' | 'info' | 'error';
  }) => void;
}

export function usePomodoroTimer({
  onSettled,
  onUnauthorized,
  onNotify,
}: UsePomodoroOptions) {
  const [state, setState] = useState<PomodoroState>(INITIAL_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [settling, setSettling] = useState(false);
  const [lastSettled, setLastSettled] = useState<LastSettledSession | null>(null);

  // Prevent duplicate POST /api/pomodoro settlement for the same session
  const settledSessionIdRef = useRef<string | null>(null);
  const stateRef = useRef<PomodoroState>(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const loaded = loadPersistedState();
      setState(loaded);
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!hydrated || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }, [state, hydrated]);

  const settleCompletedSession = useCallback(
    async (snapshot: PomodoroState) => {
      const sessionKey =
        snapshot.startedAtIso ?? `${snapshot.pillar}-${snapshot.endTimestamp ?? Date.now()}`;
      if (settledSessionIdRef.current === sessionKey) return;
      settledSessionIdRef.current = sessionKey;

      const endTs = snapshot.endTimestamp;
      const alreadyNotified =
        endTs !== null && snapshot.notifiedEndTimestamp === endTs;

      if (!alreadyNotified) {
        const prefs = getClientWorkbenchPreferences();
        if (!snapshot.muted && prefs.timer_sound_enabled) {
          playGentleChime();
        }
        if (prefs.timer_vibration_enabled) {
          triggerTimerVibration();
        }
      }

      setState((prev) => ({
        ...prev,
        status: 'completed',
        endTimestamp: null,
        remainingMs: 0,
        notifiedEndTimestamp: endTs ?? prev.notifiedEndTimestamp ?? null,
      }));

      setSettling(true);
      try {
        const completedAtIso = new Date().toISOString();
        const startedAtIso =
          snapshot.startedAtIso ??
          new Date(Date.now() - snapshot.durationMinutes * 60 * 1000).toISOString();

        const body: PomodoroRequest = {
          pillar: snapshot.pillar,
          duration_minutes: snapshot.durationMinutes,
          started_at: startedAtIso,
          completed_at: completedAtIso,
        };

        const res = await fetch('/api/pomodoro', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });

        if (res.status === 401) {
          onUnauthorized();
          return;
        }

        const data = (await res.json().catch(() => null)) as
          | PomodoroResponse
          | ApiErrorResponse
          | null;

        if (!res.ok || !data || !data.ok) {
          onNotify({
            message:
              data && !data.ok && data.error
                ? `番茄钟结算失败：${data.error}`
                : '番茄钟已完成，但时长同步失败，请稍后重试',
            tone: 'error',
          });
          return;
        }

        const settled: LastSettledSession = {
          pillar: snapshot.pillar,
          durationMinutes: snapshot.durationMinutes,
          xpEarned: data.xp_earned,
          pillarTodayMinutes: data.pillar_today_minutes,
        };
        setLastSettled(settled);
        onSettled(settled);
      } catch {
        onNotify({
          message: '番茄钟已完成，但网络异常导致同步失败',
          tone: 'error',
        });
      } finally {
        setSettling(false);
      }
    },
    [onNotify, onSettled, onUnauthorized],
  );

  // Accurate endTimestamp recalculation tick + visibilitychange / focus resync
  useEffect(() => {
    if (!hydrated || state.status !== 'running' || !state.endTimestamp) return;

    const syncClock = () => {
      const current = stateRef.current;
      if (current.status !== 'running' || !current.endTimestamp) return;
      const nextRemaining = Math.max(0, current.endTimestamp - Date.now());
      if (nextRemaining <= 0) {
        void settleCompletedSession(current);
      } else {
        setState((prev) =>
          prev.remainingMs === nextRemaining
            ? prev
            : { ...prev, remainingMs: nextRemaining },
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
  }, [hydrated, state.status, state.endTimestamp, settleCompletedSession]);

  const start = useCallback((overridePillar?: Pillar, overrideMinutes?: number) => {
    primeAudioContext();
    setLastSettled(null);
    settledSessionIdRef.current = null;

    setState((prev) => {
      const pillar = overridePillar ?? prev.pillar;
      const durationMinutes = overrideMinutes ?? prev.durationMinutes;
      const isResumingSame =
        prev.status === 'paused' &&
        !overridePillar &&
        !overrideMinutes &&
        prev.remainingMs > 0;
      const remainingMs = isResumingSame
        ? prev.remainingMs
        : durationMinutes * 60 * 1000;
      const endTimestamp = Date.now() + remainingMs;
      const startedAtIso = isResumingSame && prev.startedAtIso
        ? prev.startedAtIso
        : new Date().toISOString();

      return {
        ...prev,
        status: 'running',
        pillar,
        durationMinutes,
        startedAtIso,
        endTimestamp,
        remainingMs,
        notifiedEndTimestamp: null,
      };
    });
  }, []);

  const pause = useCallback(() => {
    setState((prev) => {
      if (prev.status !== 'running' || !prev.endTimestamp) return prev;
      const remainingMs = Math.max(0, prev.endTimestamp - Date.now());
      return {
        ...prev,
        status: 'paused',
        endTimestamp: null,
        remainingMs,
      };
    });
  }, []);

  const reset = useCallback((newDurationMinutes?: number) => {
    setLastSettled(null);
    settledSessionIdRef.current = null;
    setState((prev) => {
      const defaultMinutes =
        getClientWorkbenchPreferences().focus_defaults[prev.pillar];
      const dur = newDurationMinutes ?? defaultMinutes;
      return {
        ...prev,
        status: 'idle',
        durationMinutes: dur,
        startedAtIso: null,
        endTimestamp: null,
        remainingMs: dur * 60 * 1000,
      };
    });
  }, []);

  const setPillar = useCallback((pillar: Pillar) => {
    const defaultMinutes =
      getClientWorkbenchPreferences().focus_defaults[pillar];
    setState((prev) => {
      if (prev.status === 'idle') {
        return {
          ...prev,
          pillar,
          durationMinutes: defaultMinutes,
          startedAtIso: null,
          endTimestamp: null,
          remainingMs: defaultMinutes * 60 * 1000,
        };
      }
      return { ...prev, pillar };
    });
  }, []);

  const setDuration = useCallback((minutes: number) => {
    const safeMin = Math.max(1, Math.min(240, Math.round(minutes)));
    setLastSettled(null);
    settledSessionIdRef.current = null;
    setState((prev) => ({
      ...prev,
      status: 'idle',
      durationMinutes: safeMin,
      startedAtIso: null,
      endTimestamp: null,
      remainingMs: safeMin * 60 * 1000,
    }));
  }, []);

  const toggleMute = useCallback(() => {
    primeAudioContext();
    setState((prev) => ({ ...prev, muted: !prev.muted }));
  }, []);

  return {
    state,
    settling,
    lastSettled,
    start,
    pause,
    reset,
    setPillar,
    setDuration,
    toggleMute,
  };
}

// ============================================================================
// Reusable Tactile Floating Capsule (Mobile Safe-Area CSS Var Offset)
// ============================================================================

export interface PomodoroFloatingCapsuleProps {
  state: PomodoroState;
  onExpand: () => void;
  onStart: () => void;
  onPause: () => void;
}

export function PomodoroFloatingCapsule({
  state,
  onExpand,
  onStart,
  onPause,
}: PomodoroFloatingCapsuleProps) {
  const isRunning = state.status === 'running';
  const isCompleted = state.status === 'completed';
  const meta = PILLAR_META[state.pillar];

  return (
    <div className="mobile-floating-capsule pointer-events-none fixed inset-x-0 z-40 px-3 lg:hidden">
      <div className="pointer-events-auto mx-auto flex max-w-sm items-center justify-between gap-3 rounded-2xl border border-white/[0.12] border-b-[3px] border-b-black/55 bg-[#1d202e] px-3.5 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_18px_36px_-12px_rgba(4,6,14,0.85)]">
        <button
          type="button"
          onClick={onExpand}
          className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2.5 text-left"
        >
          <span
            className={`h-2.5 w-2.5 shrink-0 rounded-full ${
              isRunning
                ? 'live-pulse-dot bg-[#ffb627] text-[#ffb627]'
                : isCompleted
                  ? 'bg-[#2dd4a8]'
                  : 'bg-[#98a2be]'
            }`}
          />

          <div className="min-w-0">
            <p className="truncate text-xs font-bold text-[#f7f8fc]">
              {meta.shortLabel}
              {isCompleted
                ? ' · 专注完成'
                : state.status === 'paused'
                  ? ' · 已暂停'
                  : ' · 专注中'}
            </p>
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onExpand}
            title="展开番茄钟面板"
            className={`min-h-[40px] px-1 font-mono text-sm font-bold tabular-nums ${
              isCompleted ? 'text-[#2dd4a8]' : 'text-[#ffd275]'
            }`}
          >
            {isCompleted ? '完成' : formatClockMs(state.remainingMs)}
          </button>

          {!isCompleted && (
            <button
              type="button"
              onClick={() => (isRunning ? onPause() : onStart())}
              title={isRunning ? '暂停番茄钟' : '继续番茄钟'}
              aria-label={isRunning ? '暂停番茄钟' : '继续番茄钟'}
              className={`flex h-10 w-10 items-center justify-center rounded-xl ${
                isRunning ? 'btn-secondary' : 'btn-primary'
              }`}
            >
              {isRunning ? (
                <Pause className="h-4 w-4 text-[#ffb627]" />
              ) : (
                <Play className="h-4 w-4 fill-current" />
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PomodoroTimer Modal UI Component (Tactile Dopamine Studio)
// ============================================================================

interface PomodoroTimerProps {
  open: boolean;
  state: PomodoroState;
  settling: boolean;
  lastSettled: LastSettledSession | null;
  onClose: () => void;
  onStart: (pillar?: Pillar, minutes?: number) => void;
  onPause: () => void;
  onReset: () => void;
  onChangePillar: (pillar: Pillar) => void;
  onChangeDuration: (minutes: number) => void;
  onToggleMute: () => void;
  onGoToCheckout: (pillar: Pillar) => void;
}

const PRESET_DURATIONS = [25, 45] as const;
const DIAL_TICKS = Array.from({ length: 12 }, (_, idx) => idx);

export function PomodoroTimer({
  open,
  state,
  settling,
  lastSettled,
  onClose,
  onStart,
  onPause,
  onReset,
  onChangePillar,
  onChangeDuration,
  onToggleMute,
  onGoToCheckout,
}: PomodoroTimerProps) {
  const prefs = useWorkbenchPreferences();
  const [customMinutesDraft, setCustomMinutesDraft] = useState<string | null>(
    null,
  );
  const customMinutes = customMinutesDraft ?? String(state.durationMinutes);

  if (!open) return null;

  const pillarDefaultMinutes = prefs.focus_defaults[state.pillar];
  const presetDurations = Array.from(
    new Set([pillarDefaultMinutes, ...PRESET_DURATIONS]),
  ).sort((a, b) => a - b);

  const totalMs = state.durationMinutes * 60 * 1000;
  const elapsedFraction =
    totalMs > 0 ? Math.max(0, Math.min(1, 1 - state.remainingMs / totalMs)) : 0;
  const ringRadius = 84;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const strokeDashoffset = ringCircumference * (1 - elapsedFraction);

  const meta = PILLAR_META[state.pillar];
  const isLocked = state.status === 'running' || state.status === 'paused';
  const isRunning = state.status === 'running';
  const isCompleted = state.status === 'completed';

  function handleApplyCustom() {
    const parsed = Number(customMinutes);
    setCustomMinutesDraft(null);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 240) return;
    onChangeDuration(Math.round(parsed));
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="专注番茄钟"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#090b12]/80 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="surface-elevated relative w-full max-w-md rounded-t-3xl p-5 pb-safe sm:rounded-2xl sm:p-6">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <PillarEmblemSvg pillar={state.pillar} className="h-9 w-9" />
            <div>
              <h2 className="text-sm font-bold text-[#f7f8fc] sm:text-base">
                专注番茄钟
              </h2>
              <p className="text-[11px] text-[#98a2be]">
                时间戳持久化 · 切屏与锁屏零漂移
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => testTimerChime()}
              title="立即解锁音频并试听计时结束提示音"
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center gap-1.5 whitespace-nowrap px-2.5 text-xs text-[#f7f8fc] sm:min-h-0 sm:min-w-0 sm:h-8 sm:text-[11px]"
            >
              <BellRing className="h-3.5 w-3.5 text-[#ffb627]" />
              <span>试听提示音</span>
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              title={state.muted ? '取消静音' : '静音提示音'}
              aria-label={state.muted ? '取消静音' : '静音提示音'}
              className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#c4cbe0] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
            >
              {state.muted ? (
                <VolumeX className="h-4 w-4 text-[#ff8080]" />
              ) : (
                <Volume2 className="h-4 w-4 text-[#2dd4a8]" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              title="收起番茄钟"
              aria-label="收起番茄钟"
              className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#c4cbe0] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Colorful Pillar Chips */}
        <div className="mt-4">
          <div className="grid grid-cols-5 gap-1.5">
            {ALL_PILLARS.map((p) => {
              const pMeta = PILLAR_META[p];
              const selected = state.pillar === p;
              return (
                <button
                  key={p}
                  type="button"
                  disabled={isRunning}
                  onClick={() => onChangePillar(p)}
                  className={`flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 rounded-xl border px-1 text-xs font-semibold transition disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-9 ${
                    selected
                      ? `${pMeta.accentBorder} ${pMeta.accentBgSoft} text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`
                      : 'border-white/[0.08] bg-[#131621] text-[#98a2be] hover:border-white/[0.16] hover:text-[#f7f8fc]'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${pMeta.dotColor}`} />
                  <span className="truncate">{pMeta.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Sculpted Circular Progress Ring Dial */}
        <div className="my-5 flex flex-col items-center justify-center">
          <div className="tactile-well relative flex h-56 w-56 items-center justify-center rounded-full p-2">
            <svg
              className="h-full w-full -rotate-90"
              viewBox="0 0 200 200"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="pomo-ring-active" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#ffb627" />
                  <stop offset="100%" stopColor="#ff5c5c" />
                </linearGradient>
                <linearGradient id="pomo-ring-done" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#1eb88f" />
                  <stop offset="100%" stopColor="#3de0b6" />
                </linearGradient>
              </defs>

              {/* Subtle 12-hour studio dial ticks */}
              {DIAL_TICKS.map((idx) => (
                <line
                  key={idx}
                  x1="100"
                  y1="7"
                  x2="100"
                  y2={idx % 3 === 0 ? '13' : '10.5'}
                  stroke="rgba(255,255,255,0.16)"
                  strokeWidth={idx % 3 === 0 ? '1.8' : '1.2'}
                  strokeLinecap="round"
                  transform={`rotate(${idx * 30} 100 100)`}
                />
              ))}

              {/* Track ring */}
              <circle
                cx="100"
                cy="100"
                r={ringRadius}
                fill="none"
                stroke="rgba(255,255,255,0.08)"
                strokeWidth="8"
              />

              {/* Progress ring */}
              <circle
                cx="100"
                cy="100"
                r={ringRadius}
                fill="none"
                stroke={
                  isCompleted
                    ? 'url(#pomo-ring-done)'
                    : isRunning
                      ? 'url(#pomo-ring-active)'
                      : 'rgba(152,162,190,0.48)'
                }
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={strokeDashoffset}
                className="transition-[stroke-dashoffset] duration-300 ease-linear"
              />
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span
                className={`mb-1.5 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.accentBorder} ${meta.accentBgSoft} ${meta.accentText}`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isRunning
                      ? 'live-pulse-dot bg-[#ffb627] text-[#ffb627]'
                      : meta.dotColor
                  }`}
                />
                <span>{meta.shortLabel}</span>
              </span>

              <span className="font-mono text-[42px] font-bold leading-none tracking-tight tabular-nums text-[#f7f8fc]">
                {formatClockMs(state.remainingMs)}
              </span>

              <span className="mt-2 text-xs font-medium text-[#98a2be]">
                {isRunning
                  ? '专注进行中'
                  : state.status === 'paused'
                    ? '已暂停'
                    : isCompleted
                      ? '本轮专注完成'
                      : `目标 ${state.durationMinutes} 分钟`}
              </span>
            </div>
          </div>
        </div>

        {/* Duration Selector */}
        {!isLocked && (
          <div className="tactile-well mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl p-2">
            <div className="flex items-center gap-1.5">
              {presetDurations.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    setCustomMinutesDraft(null);
                    onChangeDuration(mins);
                  }}
                  title={
                    mins === pillarDefaultMinutes
                      ? `${meta.shortLabel}默认专注时长`
                      : `设定为 ${mins} 分钟`
                  }
                  className={`min-h-[40px] min-w-[40px] whitespace-nowrap rounded-xl px-3 text-xs font-bold tabular-nums transition sm:min-h-0 sm:min-w-0 sm:h-8 sm:px-3.5 ${
                    state.durationMinutes === mins
                      ? 'border border-[#ffb627]/45 bg-[#ffb627]/18 text-[#ffd275] shadow-[inset_0_1px_0_rgba(255,236,184,0.2)]'
                      : 'border border-transparent text-[#98a2be] hover:text-[#f7f8fc]'
                  }`}
                >
                  {mins}m
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                max={240}
                value={customMinutes}
                onChange={(e) => setCustomMinutesDraft(e.target.value)}
                onBlur={handleApplyCustom}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleApplyCustom();
                  }
                }}
                aria-label="自定义专注分钟数"
                className="input-obsidian h-10 w-16 rounded-xl px-2 text-center font-mono text-xs font-semibold tabular-nums sm:h-8"
              />
              <button
                type="button"
                onClick={handleApplyCustom}
                className="btn-secondary min-h-[40px] min-w-[40px] whitespace-nowrap px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-8"
              >
                设定
              </button>
            </div>
          </div>
        )}

        {/* Completion Settlement Banner */}
        {isCompleted && (
          <div className="tactile-card mb-4 rounded-2xl border-[#2dd4a8]/40 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {settling ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#ffb627]" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-[#2dd4a8]" />
                )}
                <span className="text-xs font-semibold text-[#f7f8fc]">
                  {settling
                    ? '正在结算专注时长…'
                    : `已完成 ${state.durationMinutes}m 专注并入库`}
                </span>
              </div>
              {lastSettled && (
                <span className="rounded-lg border border-[#ffb627]/35 bg-[#ffb627]/16 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-[#ffd275]">
                  +{lastSettled.xpEarned} XP
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onGoToCheckout(state.pillar);
              }}
              className="btn-mint mt-3 flex min-h-[42px] w-full items-center justify-center gap-1.5 text-xs sm:min-h-0 sm:h-9"
            >
              <ReceiptText className="h-3.5 w-3.5" />
              <span>打开「{meta.shortLabel}」结账框沉淀战利品</span>
            </button>
          </div>
        )}

        {/* Tactile 3D-Lip Controls */}
        <div className="flex items-center gap-2.5">
          {isRunning ? (
            <button
              type="button"
              onClick={onPause}
              className="btn-secondary flex h-11 flex-1 items-center justify-center gap-2 text-xs font-bold text-[#f7f8fc]"
            >
              <Pause className="h-4 w-4 text-[#ffb627]" />
              <span>暂停计时</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onStart()}
              className="btn-primary flex h-11 flex-1 items-center justify-center gap-2 text-xs font-bold"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>
                {state.status === 'paused'
                  ? '继续专注'
                  : isCompleted
                    ? '再来一轮'
                    : `开始 ${state.durationMinutes} 分钟专注`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onReset}
            title="重置计时器"
            aria-label="重置计时器"
            className="btn-secondary flex h-11 w-11 shrink-0 items-center justify-center text-[#c4cbe0]"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-center text-[11px] text-[#98a2be]">
          {!prefs.timer_sound_enabled && !prefs.timer_vibration_enabled
            ? '提示音与震动已在设置中关闭'
            : !prefs.timer_sound_enabled
              ? '提示音已在设置中关闭 · 震动提醒已开启'
              : 'iPhone 开启侧边静音拨片时网页音会被静音'}
        </p>
      </div>
    </div>
  );
}
