'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { enqueueOfflineWrite } from '@/lib/offline-outbox';
import { getClientWorkbenchPreferences } from '@/lib/preferences';
import {
  type ApiErrorResponse,
  type MilestoneFeedbackPayload,
  type Pillar,
  type PomodoroRequest,
  type PomodoroResponse,
  type ToastTone,
} from '@/types/compound';
import {
  DEFAULT_POMODORO_DURATION_MIN,
  INITIAL_POMODORO_STATE,
  MAX_STOPWATCH_MINUTES,
  MAX_STOPWATCH_MS,
  canShowIcebreakerContinuation,
  formatElapsedClockMs,
  getElapsedWholeMinutes,
  getLiveElapsedMs,
  getLiveRemainingMs,
  hydratePomodoroState,
  parsePendingSettlement,
  resolveFocusStartAction,
  type FocusStartResolution,
  type PendingFocusSwitchTarget,
  type PendingPomodoroSettlement,
  type PomodoroMode,
  type PomodoroState,
  type PomodoroStatus,
} from '@/lib/pomodoro-math';
import {
  playGentleChime,
  primeAudioContext,
  resumeAudioContextIfNeeded,
  triggerTimerVibration,
} from '@/lib/ui-meta';
import {
  PUSH_TAG_POMODORO,
  buildPomodoroPushNotification,
  cancelTimerPush,
  scheduleTimerPush,
} from '@/lib/push-client';
import { recordRecentPillarFocus } from '@/lib/checkout-drafts';

// ============================================================================
// Persistent Timestamp-Based Pomodoro Store (Countdown + Stopwatch)
// Zero-drift across lock/tab-switch + ZERO root re-renders & ZERO disk writes while ticking
// ============================================================================

const STORAGE_KEY = 'compoundos_pomodoro_v1';

export {
  MAX_STOPWATCH_MINUTES,
  MAX_STOPWATCH_MS,
  canShowIcebreakerContinuation,
  formatElapsedClockMs,
  getElapsedWholeMinutes,
  getLiveElapsedMs,
  getLiveRemainingMs,
  resolveFocusStartAction,
  type FocusStartResolution,
  type PendingFocusSwitchTarget,
  type PendingPomodoroSettlement,
  type PomodoroMode,
  type PomodoroState,
  type PomodoroStatus,
};

const DEFAULT_DURATION_MIN = DEFAULT_POMODORO_DURATION_MIN;
const INITIAL_STATE = INITIAL_POMODORO_STATE;

function savePersistedState(state: PomodoroState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

function readRawPersistedRecord(): Partial<PomodoroState> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object'
      ? (parsed as Partial<PomodoroState>)
      : null;
  } catch {
    return null;
  }
}

function loadPersistedState(options?: {
  fromStorageSync?: boolean;
}): PomodoroState {
  if (typeof window === 'undefined') return INITIAL_STATE;
  const prefs = getClientWorkbenchPreferences();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return hydratePomodoroState(raw, {
      fromStorageSync: options?.fromStorageSync,
      focusDefaults: prefs.focus_defaults,
    });
  } catch {
    return INITIAL_STATE;
  }
}

// Keep parsePendingSettlement referenced for storage conflict diagnostics if needed
void parsePendingSettlement;
void DEFAULT_DURATION_MIN;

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
    const maxMs =
      mode === 'countdown' ? durationMinutes * 60 * 1000 : MAX_STOPWATCH_MS;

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

export interface LastSettledSession extends MilestoneFeedbackPayload {
  pillar: Pillar;
  durationMinutes: number;
  xpEarned: number;
  pillarTodayMinutes: number;
  /** 本地演示模式（Supabase 未配置）下仅本地完成，未写入云端数据库 */
  localOnly?: boolean;
}

interface UsePomodoroOptions {
  onSettled: (result: LastSettledSession) => void;
  /** 倒计时自然走完 00:00 时立即回调（不依赖后端同步成功，确保 2m 破冰能立刻弹出续接提示） */
  onCompleted?: (pillar: Pillar, durationMinutes: number) => void;
  onUnauthorized: () => void;
  onNotify: (payload: {
    message: string;
    xp?: number;
    tone?: ToastTone;
  }) => void;
}

export function usePomodoroTimer({
  onSettled,
  onCompleted,
  onUnauthorized,
  onNotify,
}: UsePomodoroOptions) {
  const [state, setState] = useState<PomodoroState>(INITIAL_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [settling, setSettling] = useState(false);
  const [lastSettled, setLastSettled] = useState<LastSettledSession | null>(null);

  const settledSessionIdRef = useRef<string | null>(null);
  const inFlightSettlementRef = useRef(false);
  const stateRef = useRef<PomodoroState>(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Hydrate persisted state once on client mount
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const disk = readRawPersistedRecord();
      const loaded = loadPersistedState();
      if (
        disk &&
        ((disk.status === 'completed' && loaded.status === 'idle') ||
          (disk.status === 'running' && loaded.stopwatchCapped))
      ) {
        savePersistedState(loaded);
      }
      stateRef.current = loaded;
      setState(loaded);
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const executeSettlementPost = useCallback(
    async (pending: PendingPomodoroSettlement) => {
      if (inFlightSettlementRef.current) return;
      inFlightSettlementRef.current = true;
      setSettling(true);

      if (
        stateRef.current.status === 'completed' &&
        stateRef.current.pendingSettlement?.sessionId === pending.sessionId &&
        stateRef.current.syncError !== null
      ) {
        const clearingState: PomodoroState = {
          ...stateRef.current,
          syncError: null,
        };
        stateRef.current = clearingState;
        savePersistedState(clearingState);
        setState(clearingState);
      }

      const recordSyncFailure = (errorMessage: string) => {
        settledSessionIdRef.current = null;
        const current = stateRef.current;
        if (
          current.status === 'completed' &&
          current.pendingSettlement?.sessionId === pending.sessionId
        ) {
          const failedState: PomodoroState = {
            ...current,
            status: 'completed',
            pendingSettlement: pending,
            syncError: errorMessage,
          };
          stateRef.current = failedState;
          savePersistedState(failedState);
          setState(failedState);
        }
        onNotify({
          message: errorMessage,
          tone: 'error',
        });
      };

      try {
        const body: PomodoroRequest = {
          pillar: pending.pillar,
          duration_minutes: pending.durationMinutes,
          started_at: pending.startedAt,
          completed_at: pending.completedAt,
        };

        const res = await fetch('/api/pomodoro', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': `pomo-${pending.sessionId}`,
          },
          body: JSON.stringify(body),
        });

        if (res.status === 401) {
          recordSyncFailure('登录已失效，解锁后可重试同步');
          onUnauthorized();
          return;
        }

        const data = (await res.json().catch(() => null)) as
          | PomodoroResponse
          | ApiErrorResponse
          | null;

        if (
          res.status === 503 &&
          data &&
          !data.ok &&
          data.code === 'SUPABASE_NOT_CONFIGURED'
        ) {
          settledSessionIdRef.current = pending.sessionId;
          const localResult: LastSettledSession = {
            pillar: pending.pillar,
            durationMinutes: pending.durationMinutes,
            xpEarned: 0,
            pillarTodayMinutes: pending.durationMinutes,
            localOnly: true,
          };
          const current = stateRef.current;
          if (
            current.status === 'completed' &&
            current.pendingSettlement?.sessionId === pending.sessionId
          ) {
            const localDoneState: PomodoroState = {
              ...current,
              pendingSettlement: null,
              syncError: null,
            };
            stateRef.current = localDoneState;
            savePersistedState(localDoneState);
            setState(localDoneState);
            setLastSettled(localResult);
            onSettled(localResult);
          }
          return;
        }

        if (!res.ok || !data || !data.ok) {
          const errMsg =
            data && !data.ok && data.error
              ? `番茄钟结算失败：${data.error}`
              : '番茄钟已完成，但时长同步失败，请点击重试同步';
          recordSyncFailure(errMsg);
          return;
        }

        settledSessionIdRef.current = pending.sessionId;
        const settled: LastSettledSession = {
          pillar: pending.pillar,
          durationMinutes: pending.durationMinutes,
          xpEarned: data.xp_earned,
          pillarTodayMinutes: data.pillar_today_minutes,
          level: data.level,
          grand_slam_triggered: data.grand_slam_triggered,
          shield_consumed: data.shield_consumed,
          shield_remaining: data.shield_remaining,
          level_up: data.level_up,
          previous_level: data.previous_level,
        };

        // Only update completion UI & invoke onSettled if still showing this completed session
        const current = stateRef.current;
        if (
          current.status === 'completed' &&
          current.pendingSettlement?.sessionId === pending.sessionId
        ) {
          const syncedState: PomodoroState = {
            ...current,
            pendingSettlement: null,
            syncError: null,
          };
          stateRef.current = syncedState;
          savePersistedState(syncedState);
          recordRecentPillarFocus(pending.pillar);
          setState(syncedState);
          setLastSettled(settled);
          onSettled(settled);
        }
      } catch {
        recordSyncFailure('网络异常导致同步失败，联网后可自动或手动重试');
      } finally {
        inFlightSettlementRef.current = false;
        setSettling(false);
      }
    },
    [onNotify, onSettled, onUnauthorized],
  );

  const retrySettlement = useCallback(async () => {
    const pending = stateRef.current.pendingSettlement;
    if (!pending || inFlightSettlementRef.current) return;
    await executeSettlementPost(pending);
  }, [executeSettlementPost]);

  const settleCompletedSession = useCallback(
    async (
      snapshot: PomodoroState,
      options?: { early?: boolean; actualElapsedMs?: number },
    ) => {
      const isEarly = Boolean(options?.early);

      // Cross-tab race guard: re-read localStorage right before claiming settlement
      const disk = readRawPersistedRecord();
      if (disk) {
        if (disk.status === 'completed' || disk.status === 'idle') {
          const synced = loadPersistedState({ fromStorageSync: true });
          stateRef.current = synced;
          setState(synced);
          return;
        }
        if (
          !isEarly &&
          snapshot.endTimestamp &&
          disk.endTimestamp !== snapshot.endTimestamp
        ) {
          const synced = loadPersistedState({ fromStorageSync: true });
          stateRef.current = synced;
          setState(synced);
          return;
        }
      }

      const now = Date.now();
      const completedMs =
        !isEarly && snapshot.mode === 'countdown' && snapshot.endTimestamp
          ? Math.min(now, snapshot.endTimestamp)
          : now;
      const sessionId =
        snapshot.startedAtIso ??
        `${snapshot.pillar}-${snapshot.endTimestamp ?? snapshot.resumedAtTimestamp ?? completedMs}`;

      if (settledSessionIdRef.current === sessionId || inFlightSettlementRef.current) {
        return;
      }
      settledSessionIdRef.current = sessionId;

      const rawElapsedMs =
        typeof options?.actualElapsedMs === 'number'
          ? Math.max(0, options.actualElapsedMs)
          : snapshot.mode === 'countdown' && !isEarly
            ? snapshot.durationMinutes * 60 * 1000
            : getLiveElapsedMs(snapshot, now);
      const clampedElapsedMs =
        snapshot.mode === 'stopwatch'
          ? Math.min(MAX_STOPWATCH_MS, rawElapsedMs)
          : Math.min(snapshot.durationMinutes * 60 * 1000, rawElapsedMs);

      const settledMinutes =
        !isEarly && snapshot.mode === 'countdown'
          ? snapshot.durationMinutes
          : snapshot.mode === 'stopwatch'
            ? Math.max(
                1,
                Math.min(
                  MAX_STOPWATCH_MINUTES,
                  getElapsedWholeMinutes(clampedElapsedMs),
                ),
              )
            : Math.max(
                1,
                Math.min(
                  snapshot.durationMinutes,
                  getElapsedWholeMinutes(clampedElapsedMs),
                ),
              );

      const settledElapsedMs = settledMinutes * 60 * 1000;
      const completedAtIso = new Date(completedMs).toISOString();
      const startedAtIso =
        snapshot.startedAtIso ??
        new Date(completedMs - settledElapsedMs).toISOString();

      const pending: PendingPomodoroSettlement = {
        sessionId,
        pillar: snapshot.pillar,
        durationMinutes: settledMinutes,
        startedAt: startedAtIso,
        completedAt: completedAtIso,
        isEarly,
      };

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
        startedAtIso,
        endTimestamp: null,
        remainingMs: 0,
        elapsedMs: settledElapsedMs,
        resumedAtTimestamp: null,
        notifiedEndTimestamp: endTs ?? snapshot.notifiedEndTimestamp ?? null,
        pendingSettlement: pending,
        syncError: null,
        stopwatchCapped: false,
      };
      stateRef.current = completedState;
      savePersistedState(completedState);
      recordRecentPillarFocus(snapshot.pillar);
      setLastSettled(null);
      setState(completedState);

      if (!isEarly) {
        onCompleted?.(snapshot.pillar, settledMinutes);
      }

      await executeSettlementPost(pending);
    },
    [executeSettlementPost, onCompleted],
  );

  // Cross-tab synchronization: reload state cleanly whenever another tab updates STORAGE_KEY
  useEffect(() => {
    if (!hydrated) return;

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      const synced = loadPersistedState({ fromStorageSync: true });
      stateRef.current = synced;
      setState(synced);

      if (synced.status !== 'completed') {
        setLastSettled(null);
      }
      if (synced.status === 'idle') {
        settledSessionIdRef.current = null;
      } else if (synced.status === 'completed' && synced.pendingSettlement) {
        settledSessionIdRef.current = synced.pendingSettlement.sessionId;
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [hydrated]);

  // Auto-retry unsynced session on mount (if online) and when network connectivity returns
  useEffect(() => {
    if (!hydrated) return;

    const tryFlushPending = () => {
      const pending = stateRef.current.pendingSettlement;
      if (
        pending &&
        !inFlightSettlementRef.current &&
        (typeof navigator === 'undefined' || navigator.onLine !== false)
      ) {
        void executeSettlementPost(pending);
      }
    };

    tryFlushPending();
    window.addEventListener('online', tryFlushPending);
    return () => window.removeEventListener('online', tryFlushPending);
  }, [hydrated, executeSettlementPost]);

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
        // Re-read localStorage before firing POST to prevent multi-tab double settlement
        const disk = readRawPersistedRecord();
        if (
          !disk ||
          disk.status !== 'running' ||
          disk.mode === 'stopwatch' ||
          disk.endTimestamp !== current.endTimestamp
        ) {
          const synced = loadPersistedState({ fromStorageSync: true });
          stateRef.current = synced;
          setState(synced);
          return;
        }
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

  // Stopwatch 4-hour overnight safety guard: auto-pause at MAX_STOPWATCH_MS (zero per-second renders)
  useEffect(() => {
    if (
      !hydrated ||
      state.status !== 'running' ||
      state.mode !== 'stopwatch' ||
      state.resumedAtTimestamp === null
    ) {
      return;
    }

    let capTimer: number | null = null;

    const checkStopwatchCap = () => {
      const current = stateRef.current;
      if (
        current.status !== 'running' ||
        current.mode !== 'stopwatch' ||
        current.resumedAtTimestamp === null
      ) {
        return;
      }
      const liveElapsed = getLiveElapsedMs(current, Date.now());
      const remainingUntilCap = MAX_STOPWATCH_MS - liveElapsed;
      if (remainingUntilCap <= 0) {
        const cappedState: PomodoroState = {
          ...current,
          status: 'paused',
          endTimestamp: null,
          remainingMs: 0,
          elapsedMs: MAX_STOPWATCH_MS,
          resumedAtTimestamp: null,
          stopwatchCapped: true,
        };
        stateRef.current = cappedState;
        savePersistedState(cappedState);
        setState(cappedState);
        onNotify({
          message: '正计时已达 4 小时上限并自动暂停，请确认结算或重置丢弃',
          tone: 'info',
        });
      } else {
        if (capTimer !== null) window.clearTimeout(capTimer);
        capTimer = window.setTimeout(
          checkStopwatchCap,
          Math.min(remainingUntilCap + 40, 60_000),
        );
      }
    };

    checkStopwatchCap();

    const onWake = () => {
      if (document.visibilityState !== 'hidden') {
        checkStopwatchCap();
      }
    };
    window.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);
    window.addEventListener('pageshow', onWake);

    return () => {
      if (capTimer !== null) window.clearTimeout(capTimer);
      window.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
      window.removeEventListener('pageshow', onWake);
    };
  }, [
    hydrated,
    state.status,
    state.mode,
    state.elapsedMs,
    state.resumedAtTimestamp,
    onNotify,
  ]);

  // Background Web Push sync: schedule on countdown run/resume, cancel ONLY when previously scheduled.
  const hasScheduledPushRef = useRef(false);
  useEffect(() => {
    if (!hydrated) return;

    if (
      state.status === 'running' &&
      state.mode === 'countdown' &&
      state.endTimestamp &&
      state.endTimestamp > Date.now() + 500
    ) {
      hasScheduledPushRef.current = true;
      void scheduleTimerPush({
        ...buildPomodoroPushNotification(state.pillar, state.durationMinutes),
        endAt: state.endTimestamp,
      });
      return;
    }

    if (hasScheduledPushRef.current) {
      hasScheduledPushRef.current = false;
      void cancelTimerPush(PUSH_TAG_POMODORO);
    }
  }, [
    hydrated,
    state.status,
    state.mode,
    state.endTimestamp,
    state.pillar,
    state.durationMinutes,
  ]);

  const start = useCallback(
    (overridePillar?: Pillar, overrideMinutes?: number) => {
      const current = stateRef.current;
      if (
        !overridePillar &&
        overrideMinutes === undefined &&
        current.status === 'paused' &&
        current.mode === 'stopwatch' &&
        (current.stopwatchCapped || current.elapsedMs >= MAX_STOPWATCH_MS)
      ) {
        onNotify({
          message: '正计时已达 4 小时上限并自动暂停，请确认结算或重置丢弃',
          tone: 'info',
        });
        return;
      }

      // P0-11 防护：未同步入库的 pendingSettlement 绝不能被 start()/顺势续接静默覆盖
      if (
        current.status === 'completed' &&
        (Boolean(current.pendingSettlement) || Boolean(current.syncError))
      ) {
        onNotify({
          message: '上一轮专注尚未同步入库，请先点击「重试同步」确认入库后再开启新一轮',
          tone: 'error',
        });
        return;
      }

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
          if (
            isResumingSame &&
            (prev.stopwatchCapped || prev.elapsedMs >= MAX_STOPWATCH_MS)
          ) {
            return prev;
          }
          const elapsedMs = isResumingSame
            ? Math.min(MAX_STOPWATCH_MS, prev.elapsedMs)
            : 0;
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
            pendingSettlement: null,
            syncError: null,
            stopwatchCapped: false,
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
          pendingSettlement: null,
          syncError: null,
          stopwatchCapped: false,
        };
        savePersistedState(next);
        return next;
      });
    },
    [onNotify],
  );

  const pause = useCallback(() => {
    setState((prev) => {
      if (prev.status !== 'running') return prev;
      const now = Date.now();
      const elapsedMs = getLiveElapsedMs(prev, now);
      const totalMs = prev.durationMinutes * 60 * 1000;
      const remainingMs =
        prev.mode === 'stopwatch' ? 0 : Math.max(0, totalMs - elapsedMs);
      const stopwatchCapped =
        prev.mode === 'stopwatch' && elapsedMs >= MAX_STOPWATCH_MS;
      const next: PomodoroState = {
        ...prev,
        status: 'paused',
        endTimestamp: null,
        remainingMs,
        elapsedMs,
        resumedAtTimestamp: null,
        stopwatchCapped,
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
    const isTwoMinuteIcebreaker =
      current.mode === 'countdown' && current.durationMinutes <= 2;

    if (liveElapsedMs < 60_000 && !isTwoMinuteIcebreaker) {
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
        pendingSettlement: null,
        syncError: null,
        stopwatchCapped: false,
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
      actualElapsedMs: isTwoMinuteIcebreaker
        ? Math.max(60_000, liveElapsedMs)
        : liveElapsedMs,
    });
  }, [onNotify, settleCompletedSession]);

  const preserveUnsyncedPending = useCallback((pending: PendingPomodoroSettlement | null | undefined) => {
    if (!pending) return;
    void enqueueOfflineWrite({
      url: '/api/pomodoro',
      method: 'POST',
      idempotencyKey: `pomo-${pending.sessionId}`,
      label: `未同步专注结算 (${pending.durationMinutes}m)`,
      body: {
        pillar: pending.pillar,
        duration_minutes: pending.durationMinutes,
        started_at: pending.startedAt,
        completed_at: pending.completedAt,
      },
    });
  }, []);

  const dismissCompleted = useCallback(() => {
    preserveUnsyncedPending(stateRef.current.pendingSettlement);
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
        pendingSettlement: null,
        syncError: null,
        stopwatchCapped: false,
      };
      stateRef.current = next;
      savePersistedState(next);
      return next;
    });
  }, [preserveUnsyncedPending]);

  const setMode = useCallback((mode: PomodoroMode) => {
    if (
      stateRef.current.status === 'running' ||
      stateRef.current.status === 'paused' ||
      stateRef.current.status === 'completed'
    ) {
      return;
    }
    setLastSettled(null);
    settledSessionIdRef.current = null;
    setState((prev) => {
      if (
        prev.status === 'running' ||
        prev.status === 'paused' ||
        prev.status === 'completed'
      ) {
        return prev;
      }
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
        pendingSettlement: null,
        syncError: null,
        stopwatchCapped: false,
      };
      savePersistedState(next);
      return next;
    });
  }, []);

  const reset = useCallback((newDurationMinutes?: number) => {
    preserveUnsyncedPending(stateRef.current.pendingSettlement);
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
        pendingSettlement: null,
        syncError: null,
        stopwatchCapped: false,
      };
      stateRef.current = next;
      savePersistedState(next);
      return next;
    });
  }, [preserveUnsyncedPending]);

  const setPillar = useCallback((pillar: Pillar) => {
    const defaultMinutes =
      getClientWorkbenchPreferences().focus_defaults[pillar];
    setState((prev) => {
      if (prev.status === 'running' || prev.status === 'completed') return prev;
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
              pendingSettlement: null,
              syncError: null,
              stopwatchCapped: false,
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
        pendingSettlement: null,
        syncError: null,
        stopwatchCapped: false,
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

  const getState = useCallback(() => stateRef.current, []);

  const syncError = state.syncError ?? null;

  return useMemo(
    () => ({
      state,
      getState,
      settling,
      lastSettled,
      syncError,
      retrySettlement,
      start,
      pause,
      reset,
      finishEarly,
      dismissCompleted,
      setMode,
      setPillar,
      setDuration,
      toggleMute,
    }),
    [
      state,
      getState,
      settling,
      lastSettled,
      syncError,
      retrySettlement,
      start,
      pause,
      reset,
      finishEarly,
      dismissCompleted,
      setMode,
      setPillar,
      setDuration,
      toggleMute,
    ],
  );
}
