'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getClientWorkbenchPreferences } from '@/lib/preferences';
import {
  ALL_PILLARS,
  type ApiErrorResponse,
  type Pillar,
  type PomodoroRequest,
  type PomodoroResponse,
} from '@/types/compound';
import {
  playGentleChime,
  primeAudioContext,
  resumeAudioContextIfNeeded,
  triggerTimerVibration,
} from '@/components/ui-meta';
import {
  PUSH_TAG_POMODORO,
  buildPomodoroPushNotification,
  cancelTimerPush,
  scheduleTimerPush,
} from '@/lib/push-client';

// ============================================================================
// Persistent Timestamp-Based Pomodoro Store (Countdown + Stopwatch)
// Zero-drift across lock/tab-switch + ZERO root re-renders & ZERO disk writes while ticking
// ============================================================================

const STORAGE_KEY = 'compoundos_pomodoro_v1';

export type PomodoroStatus = 'idle' | 'running' | 'paused' | 'completed';
export type PomodoroMode = 'countdown' | 'stopwatch';

export interface PomodoroState {
  status: PomodoroStatus;
  mode: PomodoroMode;
  pillar: Pillar;
  durationMinutes: number;
  startedAtIso: string | null;
  endTimestamp: number | null;
  /** Snapshot remainingMs when idle/paused/started; live countdown is derived from endTimestamp */
  remainingMs: number;
  /** Persisted elapsed focus time in ms before the active running segment (or final elapsed when completed) */
  elapsedMs: number;
  /** Epoch ms timestamp when the current running segment started/resumed; null when not running */
  resumedAtTimestamp: number | null;
  muted: boolean;
  notifiedEndTimestamp?: number | null;
}

const DEFAULT_DURATION_MIN = 25;

const INITIAL_STATE: PomodoroState = {
  status: 'idle',
  mode: 'countdown',
  pillar: 'english',
  durationMinutes: DEFAULT_DURATION_MIN,
  startedAtIso: null,
  endTimestamp: null,
  remainingMs: DEFAULT_DURATION_MIN * 60 * 1000,
  elapsedMs: 0,
  resumedAtTimestamp: null,
  muted: false,
  notifiedEndTimestamp: null,
};

function savePersistedState(state: PomodoroState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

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

    const mode: PomodoroMode =
      parsed.mode === 'stopwatch' ? 'stopwatch' : 'countdown';

    const status: PomodoroStatus =
      parsed.status === 'running' ||
      parsed.status === 'paused' ||
      parsed.status === 'completed'
        ? parsed.status
        : 'idle';

    const fallbackMinutes = prefs.focus_defaults[pillar] ?? DEFAULT_DURATION_MIN;
    const durationMinutes =
      typeof parsed.durationMinutes === 'number' &&
      Number.isFinite(parsed.durationMinutes) &&
      parsed.durationMinutes >= 1 &&
      parsed.durationMinutes <= 240
        ? Math.round(parsed.durationMinutes)
        : fallbackMinutes;

    const totalMs = durationMinutes * 60 * 1000;
    const muted = Boolean(parsed.muted);
    const startedAtIso =
      typeof parsed.startedAtIso === 'string' ? parsed.startedAtIso : null;
    const notifiedEndTimestamp =
      typeof parsed.notifiedEndTimestamp === 'number' &&
      Number.isFinite(parsed.notifiedEndTimestamp)
        ? parsed.notifiedEndTimestamp
        : null;

    const hasValidElapsed =
      typeof parsed.elapsedMs === 'number' &&
      Number.isFinite(parsed.elapsedMs) &&
      parsed.elapsedMs >= 0;
    const hasValidResumedAt =
      typeof parsed.resumedAtTimestamp === 'number' &&
      Number.isFinite(parsed.resumedAtTimestamp) &&
      parsed.resumedAtTimestamp > 0;

    if (status === 'idle') {
      return {
        status: 'idle',
        mode,
        pillar,
        durationMinutes,
        startedAtIso: null,
        endTimestamp: null,
        remainingMs: mode === 'stopwatch' ? 0 : totalMs,
        elapsedMs: 0,
        resumedAtTimestamp: null,
        muted,
        notifiedEndTimestamp: null,
      };
    }

    if (status === 'completed') {
      return {
        status: 'completed',
        mode,
        pillar,
        durationMinutes,
        startedAtIso,
        endTimestamp: null,
        remainingMs: 0,
        elapsedMs: hasValidElapsed ? parsed.elapsedMs! : totalMs,
        resumedAtTimestamp: null,
        muted,
        notifiedEndTimestamp,
      };
    }

    if (status === 'running') {
      const now = Date.now();
      if (mode === 'stopwatch') {
        const parsedStartedMs = startedAtIso ? Date.parse(startedAtIso) : Number.NaN;
        const resumedAtTimestamp = hasValidResumedAt
          ? parsed.resumedAtTimestamp!
          : Number.isFinite(parsedStartedMs)
            ? parsedStartedMs
            : now;
        return {
          status: 'running',
          mode: 'stopwatch',
          pillar,
          durationMinutes,
          startedAtIso,
          endTimestamp: null,
          remainingMs: 0,
          elapsedMs: hasValidElapsed ? parsed.elapsedMs! : 0,
          resumedAtTimestamp,
          muted,
          notifiedEndTimestamp: null,
        };
      }

      if (
        typeof parsed.endTimestamp === 'number' &&
        Number.isFinite(parsed.endTimestamp)
      ) {
        const remaining = Math.max(0, parsed.endTimestamp - now);
        // Backward compatibility: synthesize elapsedMs + resumedAtTimestamp for V1 persisted records
        const elapsedMs =
          hasValidElapsed && hasValidResumedAt
            ? parsed.elapsedMs!
            : Math.max(0, Math.min(totalMs, totalMs - remaining));
        const resumedAtTimestamp =
          hasValidElapsed && hasValidResumedAt
            ? parsed.resumedAtTimestamp!
            : now;

        return {
          status: 'running',
          mode: 'countdown',
          pillar,
          durationMinutes,
          startedAtIso,
          endTimestamp: parsed.endTimestamp,
          remainingMs: remaining,
          elapsedMs,
          resumedAtTimestamp,
          muted,
          notifiedEndTimestamp,
        };
      }

      // Corrupt running countdown record without endTimestamp -> safely recover to idle
      return {
        status: 'idle',
        mode: 'countdown',
        pillar,
        durationMinutes,
        startedAtIso: null,
        endTimestamp: null,
        remainingMs: totalMs,
        elapsedMs: 0,
        resumedAtTimestamp: null,
        muted,
        notifiedEndTimestamp: null,
      };
    }

    // status === 'paused'
    const remainingMs =
      mode === 'stopwatch'
        ? 0
        : typeof parsed.remainingMs === 'number' &&
            Number.isFinite(parsed.remainingMs) &&
            parsed.remainingMs >= 0
          ? Math.min(totalMs, parsed.remainingMs)
          : totalMs;

    const elapsedMs = hasValidElapsed
      ? mode === 'countdown'
        ? Math.min(totalMs, parsed.elapsedMs!)
        : parsed.elapsedMs!
      : mode === 'countdown'
        ? Math.max(0, totalMs - remainingMs)
        : 0;

    return {
      status: 'paused',
      mode,
      pillar,
      durationMinutes,
      startedAtIso,
      endTimestamp: null,
      remainingMs,
      elapsedMs,
      resumedAtTimestamp: null,
      muted,
      notifiedEndTimestamp,
    };
  } catch {
    return INITIAL_STATE;
  }
}

export function getLiveRemainingMs(state: PomodoroState, now = Date.now()): number {
  if (state.mode === 'stopwatch') return 0;
  if (state.status === 'completed') return 0;
  if (state.status === 'idle') return state.durationMinutes * 60 * 1000;
  if (state.status === 'running' && state.endTimestamp) {
    return Math.max(0, state.endTimestamp - now);
  }
  return Math.max(0, state.remainingMs);
}

export function getLiveElapsedMs(state: PomodoroState, now = Date.now()): number {
  if (state.status === 'idle') return 0;
  const baseElapsed = Math.max(0, state.elapsedMs);
  if (state.status === 'completed' || state.status === 'paused') {
    return baseElapsed;
  }
  const activeDelta =
    state.resumedAtTimestamp !== null
      ? Math.max(0, now - state.resumedAtTimestamp)
      : 0;
  const live = baseElapsed + activeDelta;
  if (state.mode === 'countdown') {
    return Math.min(state.durationMinutes * 60 * 1000, live);
  }
  return live;
}

export function getElapsedWholeMinutes(elapsedMs: number): number {
  return Math.max(0, Math.floor(Math.max(0, elapsedMs) / 60_000));
}

export function formatElapsedClockMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Isolated leaf countdown hook: ONLY subscribe in tiny UI components that render MM:SS.
 * Keeps AppShell, Sidebar, MotivationPanel, and all Tabs at ZERO re-renders while running.
 */
export function usePomodoroRemainingMs(
  state: PomodoroState,
  active = true,
): number {
  const [, setTick] = useState(0);
  const { status, mode, endTimestamp } = state;

  useEffect(() => {
    if (
      !active ||
      status !== 'running' ||
      mode === 'stopwatch' ||
      !endTimestamp
    ) {
      return;
    }

    let timeoutId: number | null = null;
    const endTs = endTimestamp;

    const scheduleNext = () => {
      const rem = endTs - Date.now();
      if (rem <= 0) {
        setTick((n) => n + 1);
        return;
      }
      // Align wakeup right after the next displayed second flips (formatClockMs uses Math.ceil)
      const msUntilNextSecond = rem % 1000 || 1000;
      const delay = Math.min(1000, Math.max(120, msUntilNextSecond + 16));
      timeoutId = window.setTimeout(() => {
        setTick((n) => n + 1);
        scheduleNext();
      }, delay);
    };

    scheduleNext();

    const forceResync = () => {
      if (document.visibilityState !== 'hidden') {
        if (timeoutId !== null) window.clearTimeout(timeoutId);
        setTick((n) => n + 1);
        scheduleNext();
      }
    };

    window.addEventListener('visibilitychange', forceResync);
    window.addEventListener('focus', forceResync);
    window.addEventListener('pageshow', forceResync);

    return () => {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      window.removeEventListener('visibilitychange', forceResync);
      window.removeEventListener('focus', forceResync);
      window.removeEventListener('pageshow', forceResync);
    };
  }, [active, status, mode, endTimestamp]);

  return getLiveRemainingMs(state);
}

/**
 * Isolated leaf elapsed-time hook (supports BOTH countdown and stopwatch modes).
 * Ticks at 1Hz aligned to second boundaries; wakes cleanly on tab switch / focus.
 */
export function usePomodoroElapsedMs(
  state: PomodoroState,
  active = true,
): number {
  const [, setTick] = useState(0);
  const { status, mode, durationMinutes, elapsedMs, resumedAtTimestamp } = state;

  useEffect(() => {
    if (!active || status !== 'running' || resumedAtTimestamp === null) {
      return;
    }

    let timeoutId: number | null = null;
    const maxMs = mode === 'countdown' ? durationMinutes * 60 * 1000 : Infinity;

    const scheduleNext = () => {
      const live =
        Math.max(0, elapsedMs) + Math.max(0, Date.now() - resumedAtTimestamp);
      if (live >= maxMs) {
        setTick((n) => n + 1);
        return;
      }
      const msUntilNextSecond = 1000 - (live % 1000);
      const delay = Math.min(1000, Math.max(120, msUntilNextSecond + 16));
      timeoutId = window.setTimeout(() => {
        setTick((n) => n + 1);
        scheduleNext();
      }, delay);
    };

    scheduleNext();

    const forceResync = () => {
      if (document.visibilityState !== 'hidden') {
        if (timeoutId !== null) window.clearTimeout(timeoutId);
        setTick((n) => n + 1);
        scheduleNext();
      }
    };

    window.addEventListener('visibilitychange', forceResync);
    window.addEventListener('focus', forceResync);
    window.addEventListener('pageshow', forceResync);

    return () => {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      window.removeEventListener('visibilitychange', forceResync);
      window.removeEventListener('focus', forceResync);
      window.removeEventListener('pageshow', forceResync);
    };
  }, [active, status, mode, durationMinutes, elapsedMs, resumedAtTimestamp]);

  return getLiveElapsedMs(state);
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

  const settledSessionIdRef = useRef<string | null>(null);
  const stateRef = useRef<PomodoroState>(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Hydrate persisted state once on client mount
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const loaded = loadPersistedState();
      stateRef.current = loaded;
      setState(loaded);
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const settleCompletedSession = useCallback(
    async (
      snapshot: PomodoroState,
      options?: { early?: boolean; actualElapsedMs?: number },
    ) => {
      const isEarly = Boolean(options?.early);
      const sessionKey =
        snapshot.startedAtIso ??
        `${snapshot.pillar}-${snapshot.endTimestamp ?? snapshot.resumedAtTimestamp ?? Date.now()}`;
      if (settledSessionIdRef.current === sessionKey) return;
      settledSessionIdRef.current = sessionKey;

      const finalElapsedMs =
        typeof options?.actualElapsedMs === 'number'
          ? Math.max(0, options.actualElapsedMs)
          : snapshot.mode === 'countdown' && !isEarly
            ? snapshot.durationMinutes * 60 * 1000
            : getLiveElapsedMs(snapshot);

      const settledMinutes =
        !isEarly && snapshot.mode === 'countdown'
          ? snapshot.durationMinutes
          : Math.max(1, Math.min(600, getElapsedWholeMinutes(finalElapsedMs)));

      const endTs = snapshot.endTimestamp;
      const alreadyNotified =
        !isEarly && endTs !== null && snapshot.notifiedEndTimestamp === endTs;

      if (!alreadyNotified) {
        const prefs = getClientWorkbenchPreferences();
        if (!snapshot.muted && prefs.timer_sound_enabled) {
          playGentleChime();
        }
        if (prefs.timer_vibration_enabled) {
          triggerTimerVibration();
        }
      }

      const completedState: PomodoroState = {
        ...snapshot,
        status: 'completed',
        endTimestamp: null,
        remainingMs: 0,
        elapsedMs: finalElapsedMs,
        resumedAtTimestamp: null,
        notifiedEndTimestamp: endTs ?? snapshot.notifiedEndTimestamp ?? null,
      };
      stateRef.current = completedState;
      savePersistedState(completedState);
      setState(completedState);

      setSettling(true);
      try {
        const completedAtIso = new Date().toISOString();
        const startedAtIso =
          snapshot.startedAtIso ??
          new Date(Date.now() - settledMinutes * 60 * 1000).toISOString();

        const body: PomodoroRequest = {
          pillar: snapshot.pillar,
          duration_minutes: settledMinutes,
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
          durationMinutes: settledMinutes,
          xpEarned: data.xp_earned,
          pillarTodayMinutes: data.pillar_today_minutes,
        };
        if (stateRef.current.status === 'completed') {
          setLastSettled(settled);
        }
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

  // Single completion alarm + visibilitychange/focus/pageshow recovery (countdown mode only)
  useEffect(() => {
    if (
      !hydrated ||
      state.status !== 'running' ||
      state.mode !== 'countdown' ||
      !state.endTimestamp
    ) {
      return;
    }

    let completionTimer: number | null = null;

    const checkCompletion = () => {
      const current = stateRef.current;
      if (
        current.status !== 'running' ||
        current.mode !== 'countdown' ||
        !current.endTimestamp
      ) {
        return;
      }
      const remaining = current.endTimestamp - Date.now();
      if (remaining <= 0) {
        void settleCompletedSession(current);
      } else {
        if (completionTimer !== null) window.clearTimeout(completionTimer);
        // Cap setTimeout at 60s chunks to survive browser timer throttling smoothly
        completionTimer = window.setTimeout(
          checkCompletion,
          Math.min(remaining + 40, 60_000),
        );
      }
    };

    checkCompletion();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        resumeAudioContextIfNeeded();
        checkCompletion();
      }
    };
    const onFocusOrShow = () => {
      resumeAudioContextIfNeeded();
      checkCompletion();
    };
    window.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocusOrShow);
    window.addEventListener('pageshow', onFocusOrShow);

    return () => {
      if (completionTimer !== null) window.clearTimeout(completionTimer);
      window.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocusOrShow);
      window.removeEventListener('pageshow', onFocusOrShow);
    };
  }, [hydrated, state.status, state.mode, state.endTimestamp, settleCompletedSession]);

  // Background Web Push sync: schedule on run/resume, cancel on pause/reset/finish.
  const prevPushStatusRef = useRef<PomodoroStatus>('idle');
  useEffect(() => {
    if (!hydrated) return;
    const prevStatus = prevPushStatusRef.current;
    prevPushStatusRef.current = state.status;

    if (state.status === 'running' && state.endTimestamp) {
      void scheduleTimerPush({
        ...buildPomodoroPushNotification(state.pillar, state.durationMinutes),
        endAt: state.endTimestamp,
      });
      return;
    }

    if (prevStatus === 'running' || state.status === 'paused') {
      void cancelTimerPush(PUSH_TAG_POMODORO);
    }
  }, [
    hydrated,
    state.status,
    state.endTimestamp,
    state.pillar,
    state.durationMinutes,
  ]);

  const start = useCallback((overridePillar?: Pillar, overrideMinutes?: number) => {
    primeAudioContext();
    setLastSettled(null);
    settledSessionIdRef.current = null;

    setState((prev) => {
      if (
        prev.status === 'running' &&
        !overridePillar &&
        overrideMinutes === undefined
      ) {
        return prev;
      }

      const now = Date.now();
      const pillar = overridePillar ?? prev.pillar;
      const mode: PomodoroMode =
        overrideMinutes !== undefined ? 'countdown' : prev.mode;
      const durationMinutes = overrideMinutes ?? prev.durationMinutes;

      const isResumingSame =
        prev.status === 'paused' &&
        !overridePillar &&
        overrideMinutes === undefined &&
        (prev.mode === 'stopwatch' || prev.remainingMs > 0);

      if (mode === 'stopwatch') {
        const elapsedMs = isResumingSame ? prev.elapsedMs : 0;
        const startedAtIso =
          isResumingSame && prev.startedAtIso
            ? prev.startedAtIso
            : new Date(now).toISOString();
        const next: PomodoroState = {
          ...prev,
          status: 'running',
          mode: 'stopwatch',
          pillar,
          durationMinutes,
          startedAtIso,
          endTimestamp: null,
          remainingMs: 0,
          elapsedMs,
          resumedAtTimestamp: now,
          notifiedEndTimestamp: null,
        };
        savePersistedState(next);
        return next;
      }

      const totalMs = durationMinutes * 60 * 1000;
      const remainingMs = isResumingSame ? prev.remainingMs : totalMs;
      const elapsedMs = isResumingSame
        ? Math.min(totalMs, prev.elapsedMs)
        : 0;
      const endTimestamp = now + remainingMs;
      const startedAtIso =
        isResumingSame && prev.startedAtIso
          ? prev.startedAtIso
          : new Date(now).toISOString();

      const next: PomodoroState = {
        ...prev,
        status: 'running',
        mode: 'countdown',
        pillar,
        durationMinutes,
        startedAtIso,
        endTimestamp,
        remainingMs,
        elapsedMs,
        resumedAtTimestamp: now,
        notifiedEndTimestamp: null,
      };
      savePersistedState(next);
      return next;
    });
  }, []);

  const pause = useCallback(() => {
    setState((prev) => {
      if (prev.status !== 'running') return prev;
      const now = Date.now();
      const elapsedMs = getLiveElapsedMs(prev, now);
      const totalMs = prev.durationMinutes * 60 * 1000;
      const remainingMs =
        prev.mode === 'stopwatch' ? 0 : Math.max(0, totalMs - elapsedMs);
      const next: PomodoroState = {
        ...prev,
        status: 'paused',
        endTimestamp: null,
        remainingMs,
        elapsedMs,
        resumedAtTimestamp: null,
      };
      savePersistedState(next);
      return next;
    });
  }, []);

  const finishEarly = useCallback(() => {
    const current = stateRef.current;
    if (current.status !== 'running' && current.status !== 'paused') {
      return;
    }

    const now = Date.now();
    const liveElapsedMs = getLiveElapsedMs(current, now);
    if (liveElapsedMs < 60_000) {
      setLastSettled(null);
      settledSessionIdRef.current = null;
      const resetState: PomodoroState = {
        ...current,
        status: 'idle',
        startedAtIso: null,
        endTimestamp: null,
        remainingMs:
          current.mode === 'stopwatch' ? 0 : current.durationMinutes * 60 * 1000,
        elapsedMs: 0,
        resumedAtTimestamp: null,
        notifiedEndTimestamp: null,
      };
      stateRef.current = resetState;
      savePersistedState(resetState);
      setState(resetState);
      onNotify({
        message: '专注不足 1 分钟，已取消本次计时',
        tone: 'info',
      });
      return;
    }

    void settleCompletedSession(current, {
      early: true,
      actualElapsedMs: liveElapsedMs,
    });
  }, [onNotify, settleCompletedSession]);

  const dismissCompleted = useCallback(() => {
    setLastSettled(null);
    settledSessionIdRef.current = null;
    setState((prev) => {
      if (prev.status !== 'completed') return prev;
      const next: PomodoroState = {
        ...prev,
        status: 'idle',
        startedAtIso: null,
        endTimestamp: null,
        remainingMs:
          prev.mode === 'stopwatch' ? 0 : prev.durationMinutes * 60 * 1000,
        elapsedMs: 0,
        resumedAtTimestamp: null,
        notifiedEndTimestamp: null,
      };
      stateRef.current = next;
      savePersistedState(next);
      return next;
    });
  }, []);

  const setMode = useCallback((mode: PomodoroMode) => {
    if (
      stateRef.current.status === 'running' ||
      stateRef.current.status === 'paused'
    ) {
      return;
    }
    setLastSettled(null);
    settledSessionIdRef.current = null;
    setState((prev) => {
      if (prev.status === 'running' || prev.status === 'paused') return prev;
      const next: PomodoroState = {
        ...prev,
        status: 'idle',
        mode,
        startedAtIso: null,
        endTimestamp: null,
        remainingMs:
          mode === 'stopwatch' ? 0 : prev.durationMinutes * 60 * 1000,
        elapsedMs: 0,
        resumedAtTimestamp: null,
        notifiedEndTimestamp: null,
      };
      savePersistedState(next);
      return next;
    });
  }, []);

  const reset = useCallback((newDurationMinutes?: number) => {
    setLastSettled(null);
    settledSessionIdRef.current = null;
    setState((prev) => {
      const defaultMinutes =
        getClientWorkbenchPreferences().focus_defaults[prev.pillar];
      const dur = newDurationMinutes ?? defaultMinutes;
      const next: PomodoroState = {
        ...prev,
        status: 'idle',
        durationMinutes: dur,
        startedAtIso: null,
        endTimestamp: null,
        remainingMs: prev.mode === 'stopwatch' ? 0 : dur * 60 * 1000,
        elapsedMs: 0,
        resumedAtTimestamp: null,
        notifiedEndTimestamp: null,
      };
      savePersistedState(next);
      return next;
    });
  }, []);

  const setPillar = useCallback((pillar: Pillar) => {
    const defaultMinutes =
      getClientWorkbenchPreferences().focus_defaults[pillar];
    setState((prev) => {
      const next: PomodoroState =
        prev.status === 'idle'
          ? {
              ...prev,
              pillar,
              durationMinutes: defaultMinutes,
              startedAtIso: null,
              endTimestamp: null,
              remainingMs:
                prev.mode === 'stopwatch' ? 0 : defaultMinutes * 60 * 1000,
              elapsedMs: 0,
              resumedAtTimestamp: null,
            }
          : { ...prev, pillar };
      savePersistedState(next);
      return next;
    });
  }, []);

  const setDuration = useCallback((minutes: number) => {
    const safeMin = Math.max(1, Math.min(240, Math.round(minutes)));
    setLastSettled(null);
    settledSessionIdRef.current = null;
    setState((prev) => {
      const next: PomodoroState = {
        ...prev,
        status: 'idle',
        mode: 'countdown',
        durationMinutes: safeMin,
        startedAtIso: null,
        endTimestamp: null,
        remainingMs: safeMin * 60 * 1000,
        elapsedMs: 0,
        resumedAtTimestamp: null,
        notifiedEndTimestamp: null,
      };
      savePersistedState(next);
      return next;
    });
  }, []);

  const toggleMute = useCallback(() => {
    primeAudioContext();
    setState((prev) => {
      const next: PomodoroState = { ...prev, muted: !prev.muted };
      savePersistedState(next);
      return next;
    });
  }, []);

  return {
    state,
    settling,
    lastSettled,
    start,
    pause,
    reset,
    finishEarly,
    dismissCompleted,
    setMode,
    setPillar,
    setDuration,
    toggleMute,
  };
}
