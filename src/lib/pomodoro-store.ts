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
// Persistent Timestamp-Based Pomodoro Store
// Zero-drift across lock/tab-switch + ZERO root re-renders & ZERO disk writes while ticking
// ============================================================================

const STORAGE_KEY = 'compoundos_pomodoro_v1';

export type PomodoroStatus = 'idle' | 'running' | 'paused' | 'completed';

export interface PomodoroState {
  status: PomodoroStatus;
  pillar: Pillar;
  durationMinutes: number;
  startedAtIso: string | null;
  endTimestamp: number | null;
  /** Snapshot remainingMs when idle/paused/started; live countdown is derived from endTimestamp */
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

export function getLiveRemainingMs(state: PomodoroState, now = Date.now()): number {
  if (state.status === 'completed') return 0;
  if (state.status === 'idle') return state.durationMinutes * 60 * 1000;
  if (state.status === 'running' && state.endTimestamp) {
    return Math.max(0, state.endTimestamp - now);
  }
  return Math.max(0, state.remainingMs);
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

  useEffect(() => {
    if (!active || state.status !== 'running' || !state.endTimestamp) {
      return;
    }

    let timeoutId: number | null = null;
    const endTs = state.endTimestamp;

    const scheduleNext = () => {
      const rem = endTs - Date.now();
      if (rem <= 0) {
        setTick((n) => n + 1);
        return;
      }
      // Align wakeup right after the next displayed second flips (formatClockMs uses Math.ceil)
      const msUntilNextSecond = (rem % 1000) || 1000;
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
  }, [active, state.status, state.endTimestamp]);

  return getLiveRemainingMs(state);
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

      setState((prev) => {
        const next: PomodoroState = {
          ...prev,
          status: 'completed',
          endTimestamp: null,
          remainingMs: 0,
          notifiedEndTimestamp: endTs ?? prev.notifiedEndTimestamp ?? null,
        };
        savePersistedState(next);
        return next;
      });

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

  // Single completion alarm + visibilitychange/focus/pageshow recovery (ZERO 500ms tick re-renders!)
  useEffect(() => {
    if (!hydrated || state.status !== 'running' || !state.endTimestamp) return;

    let completionTimer: number | null = null;

    const checkCompletion = () => {
      const current = stateRef.current;
      if (current.status !== 'running' || !current.endTimestamp) return;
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
  }, [hydrated, state.status, state.endTimestamp, settleCompletedSession]);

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
      const startedAtIso =
        isResumingSame && prev.startedAtIso
          ? prev.startedAtIso
          : new Date().toISOString();

      const next: PomodoroState = {
        ...prev,
        status: 'running',
        pillar,
        durationMinutes,
        startedAtIso,
        endTimestamp,
        remainingMs,
        notifiedEndTimestamp: null,
      };
      savePersistedState(next);
      return next;
    });
  }, []);

  const pause = useCallback(() => {
    setState((prev) => {
      if (prev.status !== 'running' || !prev.endTimestamp) return prev;
      const remainingMs = Math.max(0, prev.endTimestamp - Date.now());
      const next: PomodoroState = {
        ...prev,
        status: 'paused',
        endTimestamp: null,
        remainingMs,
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
        remainingMs: dur * 60 * 1000,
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
              remainingMs: defaultMinutes * 60 * 1000,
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
        durationMinutes: safeMin,
        startedAtIso: null,
        endTimestamp: null,
        remainingMs: safeMin * 60 * 1000,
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
    setPillar,
    setDuration,
    toggleMute,
  };
}
