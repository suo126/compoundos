'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  ReceiptText,
  RotateCcw,
  Sparkles,
  Timer,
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

      if (!snapshot.muted) {
        playGentleChime();
      }

      setState((prev) => ({
        ...prev,
        status: 'completed',
        endTimestamp: null,
        remainingMs: 0,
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
        syncClock();
      }
    };
    window.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', syncClock);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', syncClock);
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
      <div className="surface-elevated relative w-full max-w-md rounded-t-3xl border border-zinc-800/90 p-5 pb-safe sm:rounded-2xl sm:p-6">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/12 text-amber-400">
              <Timer className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                防漂移专注番茄钟
              </h2>
              <p className="text-[11px] text-zinc-500">
                时间戳持久化 · 锁屏/切 App 零漂移
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onToggleMute}
              title={state.muted ? '取消静音' : '静音提示音'}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 transition hover:text-zinc-200"
            >
              {state.muted ? (
                <VolumeX className="h-4 w-4 text-zinc-500" />
              ) : (
                <Volume2 className="h-4 w-4 text-amber-400" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="收起番茄钟"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 transition hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Pillar Selector */}
        <div className="mt-4">
          <p className="mb-1.5 text-[11px] font-medium text-zinc-400">
            绑定支柱
          </p>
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
                  className={`rounded-xl border px-1.5 py-2 text-xs font-medium transition disabled:opacity-60 ${
                    selected
                      ? `${pMeta.accentBorder} ${pMeta.accentBgSoft} ${pMeta.accentText}`
                      : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  {pMeta.shortLabel}
                </button>
              );
            })}
          </div>
        </div>

        {/* Circular Timer Face */}
        <div className="my-5 flex flex-col items-center justify-center">
          <div className="relative flex h-52 w-52 items-center justify-center">
            <svg
              className="h-full w-full -rotate-90"
              viewBox="0 0 200 200"
              aria-hidden="true"
            >
              <circle
                cx="100"
                cy="100"
                r={ringRadius}
                fill="none"
                stroke="rgba(39, 39, 42, 0.9)"
                strokeWidth="7"
              />
              <circle
                cx="100"
                cy="100"
                r={ringRadius}
                fill="none"
                stroke={
                  state.status === 'completed'
                    ? '#34d399'
                    : state.status === 'running'
                      ? '#f59e0b'
                      : '#71717a'
                }
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={strokeDashoffset}
                className="transition-[stroke-dashoffset] duration-300 ease-linear"
              />
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span
                className={`mb-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${meta.accentBorder} ${meta.accentBgSoft} ${meta.accentText}`}
              >
                {meta.label}
              </span>
              <span className="font-mono text-4xl font-bold tracking-tight tabular-nums text-zinc-50">
                {formatClockMs(state.remainingMs)}
              </span>
              <span className="mt-1 text-[11px] text-zinc-500">
                {state.status === 'running'
                  ? '深度专注中 · 可切屏运行'
                  : state.status === 'paused'
                    ? '已暂停'
                    : state.status === 'completed'
                      ? '本轮专注达成！'
                      : `目标 ${state.durationMinutes} 分钟`}
              </span>
            </div>
          </div>
        </div>

        {/* Duration Selector (when idle or completed) */}
        {!isLocked && (
          <div className="mb-5 flex items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/70 p-2">
            <div className="flex items-center gap-1.5">
              {PRESET_DURATIONS.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    setCustomMinutesDraft(null);
                    onChangeDuration(mins);
                  }}
                  className={`h-8 rounded-lg px-3 font-mono text-xs font-semibold transition ${
                    state.durationMinutes === mins
                      ? 'bg-amber-500/20 text-amber-300 ring-1 ring-inset ring-amber-400/40'
                      : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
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
                className="h-8 w-16 rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-center font-mono text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleApplyCustom}
                className="h-8 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 text-xs text-zinc-300 transition hover:bg-zinc-800"
              >
                设定
              </button>
            </div>
          </div>
        )}

        {/* Completion Settlement Banner */}
        {state.status === 'completed' && (
          <div className="mb-4 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {settling ? (
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                )}
                <span className="text-xs font-semibold text-emerald-200">
                  {settling
                    ? '正在结算专注时长与 XP…'
                    : `已完成 ${state.durationMinutes}m 专注并自动入库`}
                </span>
              </div>
              {lastSettled && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 font-mono text-xs font-semibold text-amber-300">
                  <Sparkles className="h-3 w-3" />+{lastSettled.xpEarned} XP
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onGoToCheckout(state.pillar);
              }}
              className="mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
            >
              <ReceiptText className="h-4 w-4" />
              <span>一键弹出「{meta.shortLabel}」结账框沉淀战利品</span>
            </button>
          </div>
        )}

        {/* Controls */}
        <div className="flex items-center gap-2">
          {state.status === 'running' ? (
            <button
              type="button"
              onClick={onPause}
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 text-sm font-semibold text-amber-200 transition hover:bg-amber-500/25 active:scale-[0.99]"
            >
              <Pause className="h-4 w-4" />
              <span>暂停计时</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onStart()}
              className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 text-sm font-semibold text-zinc-950 shadow-[0_8px_24px_-6px_rgba(245,158,11,0.45)] transition hover:brightness-105 active:scale-[0.99]"
            >
              <Play className="h-4 w-4 fill-zinc-950" />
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
            className="flex h-12 w-12 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
