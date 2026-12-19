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
  ALL_PILLARS,
  type ApiErrorResponse,
  type Pillar,
  type PomodoroRequest,
  type PomodoroResponse,
} from '@/types/compound';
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
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_STATE;
    const parsed = JSON.parse(raw) as Partial<PomodoroState>;
    const durationMinutes =
      typeof parsed.durationMinutes === 'number' &&
      parsed.durationMinutes >= 1 &&
      parsed.durationMinutes <= 240
        ? Math.round(parsed.durationMinutes)
        : DEFAULT_DURATION_MIN;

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
        if (!snapshot.muted) {
          playGentleChime();
        }
        triggerTimerVibration();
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
      const dur = newDurationMinutes ?? prev.durationMinutes;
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
    setState((prev) => ({ ...prev, pillar }));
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
// PomodoroTimer Modal UI Component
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
  const [customMinutesDraft, setCustomMinutesDraft] = useState<string | null>(
    null,
  );
  const customMinutes = customMinutesDraft ?? String(state.durationMinutes);

  if (!open) return null;

  const totalMs = state.durationMinutes * 60 * 1000;
  const elapsedFraction =
    totalMs > 0 ? Math.max(0, Math.min(1, 1 - state.remainingMs / totalMs)) : 0;
  const ringRadius = 86;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const strokeDashoffset = ringCircumference * (1 - elapsedFraction);

  const meta = PILLAR_META[state.pillar];
  const isLocked = state.status === 'running' || state.status === 'paused';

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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="surface-elevated relative w-full max-w-md rounded-t-2xl p-5 pb-safe sm:rounded-2xl sm:p-6">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#f2f3f5]">专注番茄钟</h2>
            <p className="text-[11px] text-[#8e95a2]">
              时间戳持久化 · 切屏与锁屏零漂移
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => testTimerChime()}
              title="立即解锁音频并试听计时结束提示音"
              className="btn-secondary inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium text-[#d4d8e1] transition active:scale-95"
            >
              <BellRing className="h-3.5 w-3.5 text-[#e5b15c]" />
              <span>试听提示音</span>
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              title={state.muted ? '取消静音' : '静音提示音'}
              aria-label={state.muted ? '取消静音' : '静音提示音'}
              className="btn-secondary flex h-8 w-8 items-center justify-center rounded-lg text-[#9aa0ad] transition"
            >
              {state.muted ? (
                <VolumeX className="h-4 w-4 text-[#8e95a2]" />
              ) : (
                <Volume2 className="h-4 w-4 text-[#e6e8ec]" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              title="收起番茄钟"
              aria-label="收起番茄钟"
              className="btn-secondary flex h-8 w-8 items-center justify-center rounded-lg text-[#9aa0ad] transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Pillar Selector */}
        <div className="mt-4">
          <div className="grid grid-cols-5 gap-1.5">
            {ALL_PILLARS.map((p) => {
              const pMeta = PILLAR_META[p];
              const selected = state.pillar === p;
              return (
                <button
                  key={p}
                  type="button"
                  disabled={state.status === 'running'}
                  onClick={() => onChangePillar(p)}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition disabled:opacity-50 ${
                    selected
                      ? 'border-[#d99b43]/50 bg-[#d99b43]/16 font-semibold text-[#f2f3f5]'
                      : 'border-white/[0.08] bg-white/[0.03] text-[#9aa0ad] hover:bg-white/[0.06] hover:text-[#f2f3f5]'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${pMeta.dotColor}`} />
                  <span>{pMeta.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Circular Timer Dial */}
        <div className="my-5 flex flex-col items-center justify-center">
          <div className="relative flex h-52 w-52 items-center justify-center">
            <svg
              className="h-full w-full -rotate-90"
              viewBox="0 0 200 200"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="pomo-ring-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#c98a32" />
                  <stop offset="100%" stopColor="#e5b15c" />
                </linearGradient>
              </defs>
              <circle
                cx="100"
                cy="100"
                r={ringRadius}
                fill="none"
                stroke="rgba(255,255,255,0.07)"
                strokeWidth="6"
              />
              <circle
                cx="100"
                cy="100"
                r={ringRadius}
                fill="none"
                stroke={
                  state.status === 'completed' || state.status === 'running'
                    ? 'url(#pomo-ring-grad)'
                    : 'rgba(154,163,181,0.45)'
                }
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={strokeDashoffset}
                className="transition-[stroke-dashoffset] duration-300 ease-linear"
              />
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="mb-1 inline-flex items-center gap-1.5 text-[11px] font-medium text-[#9aa0ad]">
                <span className={`h-1.5 w-1.5 rounded-full ${meta.dotColor}`} />
                {meta.shortLabel}
              </span>
              <span className="text-[42px] font-semibold leading-none tracking-tight tabular-nums text-[#f2f3f5]">
                {formatClockMs(state.remainingMs)}
              </span>
              <span className="mt-1.5 text-[11px] text-[#8e95a2]">
                {state.status === 'running'
                  ? '专注进行中'
                  : state.status === 'paused'
                    ? '已暂停'
                    : state.status === 'completed'
                      ? '本轮专注完成'
                      : `目标 ${state.durationMinutes} 分钟`}
              </span>
            </div>
          </div>
        </div>

        {/* Duration Selector */}
        {!isLocked && (
          <div className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#080a0f]/80 p-1.5">
            <div className="flex items-center gap-1">
              {PRESET_DURATIONS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    setCustomMinutesDraft(null);
                    onChangeDuration(mins);
                  }}
                  className={`h-8 rounded-lg px-3 text-xs font-semibold tabular-nums transition ${
                    state.durationMinutes === mins
                      ? 'bg-white/[0.1] text-[#f7f8fb]'
                      : 'text-[#8e95a2] hover:text-[#f2f3f5]'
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
                className="input-obsidian h-8 w-14 rounded-lg px-2 text-center text-xs tabular-nums"
              />
              <button
                type="button"
                onClick={handleApplyCustom}
                className="btn-secondary h-8 rounded-lg px-2.5 text-xs transition"
              >
                设定
              </button>
            </div>
          </div>
        )}

        {/* Completion Settlement Banner */}
        {state.status === 'completed' && (
          <div className="mb-4 rounded-xl border border-[#d99b43]/30 bg-[#d99b43]/[0.08] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {settling ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#e5b15c]" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-[#34d399]" />
                )}
                <span className="text-xs font-medium text-[#f2f3f5]">
                  {settling
                    ? '正在结算专注时长…'
                    : `已完成 ${state.durationMinutes}m 专注并入库`}
                </span>
              </div>
              {lastSettled && (
                <span className="font-mono text-xs font-semibold tabular-nums text-[#e5b15c]">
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
              className="btn-primary mt-3 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition"
            >
              <ReceiptText className="h-3.5 w-3.5" />
              <span>打开「{meta.shortLabel}」结账框沉淀战利品</span>
            </button>
          </div>
        )}

        {/* Controls */}
        <div className="flex items-center gap-2">
          {state.status === 'running' ? (
            <button
              type="button"
              onClick={onPause}
              className="btn-secondary flex h-11 flex-1 items-center justify-center gap-2 rounded-xl text-[13px] font-medium text-[#f7f8fb] transition active:scale-[0.99]"
            >
              <Pause className="h-4 w-4" />
              <span>暂停计时</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onStart()}
              className="btn-primary flex h-11 flex-1 items-center justify-center gap-2 rounded-xl text-[13px] font-medium transition active:scale-[0.99]"
            >
              <Play className="h-4 w-4 fill-current" />
              <span>
                {state.status === 'paused'
                  ? '继续专注'
                  : state.status === 'completed'
                    ? '再来一轮'
                    : `开始 ${state.durationMinutes} 分钟专注`}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onReset}
            title="重置计时器"
            className="btn-secondary flex h-11 w-11 items-center justify-center rounded-xl text-[#9aa0ad] transition"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-3 text-center text-[11px] text-[#8e95a2]">
          iPhone 开启侧边静音拨片时网页音会被静音
        </p>
      </div>
    </div>
  );
}
