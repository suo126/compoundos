import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { getClientWorkbenchPreferences } from '@/lib/preferences';
import {
  playGentleChime,
  primeAudioContext,
  resumeAudioContextIfNeeded,
  triggerTimerVibration,
} from '@/lib/ui-meta';
import {
  PUSH_TAG_FITNESS_REST,
  buildRestPushNotification,
  cancelTimerPush,
  scheduleTimerPush,
} from '@/lib/push-client';

// ============================================================================
// CompoundOS P0-20 — Global Persistent Fitness Rest Timer Store
// Features:
//  - Top-level singleton store (survives subtab & main-tab switches)
//  - Stale-expiration suppression (>60s overdue silently resets without replaying old alarms)
//  - Stale restTrigger rejection (>60s old ignored) & consume-and-clear semantics
//  - Single-slot mobile bottom activity arbiter preventing 3-layer overlay stacking
// ============================================================================

export const REST_STORAGE_KEY = 'compoundos_fitness_rest_timer_v1';
export const STALE_REST_EXPIRED_MS = 60_000;
export const STALE_REST_TRIGGER_MS = 60_000;

export type RestStatus = 'idle' | 'running' | 'paused' | 'done';

export interface PersistedRestState {
  status: RestStatus;
  presetSeconds: number;
  totalSeconds: number;
  endTimestamp: number | null;
  remainingMs: number;
  muted: boolean;
  notifiedEndTimestamp: number | null;
  exerciseName?: string | null;
}

export interface RestTimerTrigger {
  id: number;
  createdAtMs?: number;
  seconds?: number;
  exerciseName?: string | null;
}

export type MobileBottomActivitySlot = 'pomodoro' | 'rest';

export function buildDefaultRestState(defaultSeconds = 90): PersistedRestState {
  const safeSec = Math.max(15, Math.min(600, Math.round(defaultSeconds)));
  return {
    status: 'idle',
    presetSeconds: safeSec,
    totalSeconds: safeSec,
    endTimestamp: null,
    remainingMs: safeSec * 1000,
    muted: false,
    notifiedEndTimestamp: null,
    exerciseName: null,
  };
}

/**
 * 纯函数校验与推进组间休息时钟：
 * - 超时 <= 60s：进入 done 态，并仅在未播报过该 endTimestamp 时触发一次提醒
 * - 超时 > 60s（如切回 2 小时前陈年计时）：静默归位为 idle，绝不补播过期闹钟！
 */
export function reconcileRestTimerClock(
  state: PersistedRestState,
  nowMs = Date.now(),
  staleExpiredMs = STALE_REST_EXPIRED_MS,
): {
  next: PersistedRestState;
  shouldAlert: boolean;
  expiredSilently: boolean;
} {
  if (state.status !== 'running' || !state.endTimestamp) {
    return { next: state, shouldAlert: false, expiredSilently: false };
  }

  const remaining = state.endTimestamp - nowMs;
  if (remaining > 0) {
    if (Math.ceil(state.remainingMs / 1000) === Math.ceil(remaining / 1000)) {
      return { next: state, shouldAlert: false, expiredSilently: false };
    }
    return {
      next: { ...state, remainingMs: remaining },
      shouldAlert: false,
      expiredSilently: false,
    };
  }

  const overdueMs = -remaining;
  const endTs = state.endTimestamp;

  // Stale (>60s overdue): silently return to idle without blasting a belated alarm
  if (overdueMs > staleExpiredMs) {
    return {
      next: {
        ...state,
        status: 'idle',
        totalSeconds: state.presetSeconds,
        endTimestamp: null,
        remainingMs: state.presetSeconds * 1000,
        notifiedEndTimestamp: endTs,
      },
      shouldAlert: false,
      expiredSilently: true,
    };
  }

  const alreadyNotified = state.notifiedEndTimestamp === endTs;
  return {
    next: {
      ...state,
      status: 'done',
      endTimestamp: null,
      remainingMs: 0,
      notifiedEndTimestamp: endTs,
    },
    shouldAlert: !alreadyNotified,
    expiredSilently: false,
  };
}

/**
 * 校验外部 restTrigger 是否在 60 秒有效期内（过期 >60s 的陈旧触发直接丢弃不重放）。
 */
export function isRestTriggerFresh(
  trigger: RestTimerTrigger | null | undefined,
  nowMs = Date.now(),
  maxAgeMs = STALE_REST_TRIGGER_MS,
): boolean {
  if (!trigger) return false;
  const createdAt =
    typeof trigger.createdAtMs === 'number' && Number.isFinite(trigger.createdAtMs)
      ? trigger.createdAtMs
      : trigger.id;
  if (!Number.isFinite(createdAt) || createdAt <= 0) return false;
  const age = nowMs - createdAt;
  return age >= -5_000 && age <= maxAgeMs;
}

/**
 * 移动端 (< lg) 底部单一计时活动位仲裁器：
 * 确保同一时间只显示 1 个浮层（绝不把 DynamicIsland + RestTimerBar 垂直双层叠压在底栏之上）。
 */
export function resolveMobileBottomActivitySlot(params: {
  activeTab: string;
  pomodoroActive: boolean;
  restStatus: RestStatus;
}): MobileBottomActivitySlot {
  const restActive =
    params.restStatus === 'running' ||
    params.restStatus === 'paused' ||
    params.restStatus === 'done';

  // Active rest timer owns the single slot on Fitness tab (or anywhere when Pomodoro is idle)
  if (restActive && (params.activeTab === 'fitness' || !params.pomodoroActive)) {
    return 'rest';
  }
  // Idle fitness tab gives the single slot to the compact Rest bar (matching DynamicIsland suppressIdle)
  if (params.activeTab === 'fitness' && !params.pomodoroActive) {
    return 'rest';
  }
  return 'pomodoro';
}

// ============================================================================
// Persistence Helpers
// ============================================================================

const DEFAULT_SERVER_SNAPSHOT: PersistedRestState = buildDefaultRestState(90);

function savePersistedRest(state: PersistedRestState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(REST_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadPersistedRestState(
  fallbackPresetSeconds = 90,
  nowMs = Date.now(),
): { state: PersistedRestState; expiredSilently: boolean } {
  const fallbackState = buildDefaultRestState(fallbackPresetSeconds);
  if (typeof window === 'undefined') {
    return { state: fallbackState, expiredSilently: false };
  }
  try {
    const raw = window.localStorage.getItem(REST_STORAGE_KEY);
    if (!raw) return { state: fallbackState, expiredSilently: false };
    const rawParsed = JSON.parse(raw) as unknown;
    if (!rawParsed || typeof rawParsed !== 'object' || Array.isArray(rawParsed)) {
      return { state: fallbackState, expiredSilently: false };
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
    const exerciseName =
      typeof parsed.exerciseName === 'string' && parsed.exerciseName.trim()
        ? parsed.exerciseName.trim()
        : null;

    const status: RestStatus =
      parsed.status === 'running' ||
      parsed.status === 'paused' ||
      parsed.status === 'done'
        ? parsed.status
        : 'idle';

    if (status === 'running' && typeof parsed.endTimestamp === 'number') {
      const candidate: PersistedRestState = {
        status: 'running',
        presetSeconds,
        totalSeconds,
        endTimestamp: parsed.endTimestamp,
        remainingMs: Math.max(0, parsed.endTimestamp - nowMs),
        muted,
        notifiedEndTimestamp,
        exerciseName,
      };
      const reconciled = reconcileRestTimerClock(candidate, nowMs);
      if (reconciled.expiredSilently) {
        savePersistedRest(reconciled.next);
      }
      return {
        state: reconciled.next,
        expiredSilently: reconciled.expiredSilently,
      };
    }

    const remainingMs =
      typeof parsed.remainingMs === 'number' && parsed.remainingMs >= 0
        ? parsed.remainingMs
        : presetSeconds * 1000;

    return {
      state: {
        status: status === 'running' ? 'idle' : status,
        presetSeconds,
        totalSeconds,
        endTimestamp: null,
        remainingMs,
        muted,
        notifiedEndTimestamp,
        exerciseName,
      },
      expiredSilently: false,
    };
  } catch {
    return { state: fallbackState, expiredSilently: false };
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

// ============================================================================
// Global Singleton Store Engine (Top-Level Clock Never Dies Across Tabs)
// ============================================================================

let currentState: PersistedRestState = DEFAULT_SERVER_SNAPSHOT;
let storeHydrated = false;
let clockIntervalId: ReturnType<typeof setInterval> | null = null;
let globalListenersBound = false;
let hasScheduledPush = false;
let lastConsumedTriggerId: number | null = null;

const stateListeners = new Set<() => void>();
const finishListeners = new Set<() => void>();

function notifyStateListeners(): void {
  for (const fn of stateListeners) {
    try {
      fn();
    } catch {
      // isolate subscriber errors
    }
  }
}

function notifyFinishListeners(): void {
  for (const fn of finishListeners) {
    try {
      fn();
    } catch {
      // isolate subscriber errors
    }
  }
}

function syncPushSchedule(state: PersistedRestState): void {
  if (typeof window === 'undefined' || !storeHydrated) return;
  if (
    state.status === 'running' &&
    state.endTimestamp &&
    state.endTimestamp > Date.now() + 500
  ) {
    hasScheduledPush = true;
    void scheduleTimerPush({
      ...buildRestPushNotification(state.totalSeconds, state.exerciseName),
      endAt: state.endTimestamp,
    });
    return;
  }

  if (hasScheduledPush) {
    hasScheduledPush = false;
    void cancelTimerPush(PUSH_TAG_FITNESS_REST);
  }
}

function stopClockLoop(): void {
  if (clockIntervalId !== null) {
    clearInterval(clockIntervalId);
    clockIntervalId = null;
  }
}

function tickGlobalClock(): void {
  if (currentState.status !== 'running' || !currentState.endTimestamp) {
    stopClockLoop();
    return;
  }
  const { next, shouldAlert, expiredSilently } = reconcileRestTimerClock(
    currentState,
    Date.now(),
  );
  if (next === currentState) return;

  currentState = next;
  if (next.status !== 'running') {
    savePersistedRest(next);
    stopClockLoop();
    syncPushSchedule(next);
  }
  notifyStateListeners();

  if (shouldAlert && !expiredSilently) {
    triggerRestCompleteAlert(next.muted);
    notifyFinishListeners();
  }
}

function ensureClockLoop(): void {
  if (typeof window === 'undefined') return;
  if (currentState.status !== 'running' || !currentState.endTimestamp) {
    stopClockLoop();
    return;
  }
  if (clockIntervalId === null) {
    clockIntervalId = setInterval(tickGlobalClock, 500);
  }
}

function setGlobalState(
  updater: (prev: PersistedRestState) => PersistedRestState,
  options?: { persist?: boolean; syncPush?: boolean },
): void {
  const next = updater(currentState);
  if (next === currentState) return;
  currentState = next;
  if (options?.persist !== false) {
    savePersistedRest(next);
  }
  ensureClockLoop();
  if (options?.syncPush !== false) {
    syncPushSchedule(next);
  }
  notifyStateListeners();
}

function bindGlobalLifecycleListeners(): void {
  if (globalListenersBound || typeof window === 'undefined') return;
  globalListenersBound = true;

  const onWake = () => {
    if (document.visibilityState === 'visible') {
      resumeAudioContextIfNeeded();
      tickGlobalClock();
    }
  };
  const onFocusOrShow = () => {
    resumeAudioContextIfNeeded();
    tickGlobalClock();
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key !== REST_STORAGE_KEY && e.key !== null) return;
    const defaultSec = Math.max(
      15,
      Math.min(600, Math.round(getClientWorkbenchPreferences().fitness_default_rest_seconds || 90)),
    );
    const { state } = loadPersistedRestState(defaultSec);
    currentState = state;
    ensureClockLoop();
    notifyStateListeners();
  };
  const onResetTimers = () => {
    const defaultSec = Math.max(
      15,
      Math.min(600, Math.round(getClientWorkbenchPreferences().fitness_default_rest_seconds || 90)),
    );
    currentState = buildDefaultRestState(defaultSec);
    stopClockLoop();
    hasScheduledPush = false;
    void cancelTimerPush(PUSH_TAG_FITNESS_REST);
    notifyStateListeners();
  };

  window.addEventListener('visibilitychange', onWake);
  window.addEventListener('focus', onFocusOrShow);
  window.addEventListener('pageshow', onFocusOrShow);
  window.addEventListener('storage', onStorage);
  window.addEventListener('compoundos:reset-timers', onResetTimers);
}

export function hydrateGlobalRestTimer(): void {
  if (typeof window === 'undefined' || storeHydrated) return;
  bindGlobalLifecycleListeners();
  const defaultSec = Math.max(
    15,
    Math.min(600, Math.round(getClientWorkbenchPreferences().fitness_default_rest_seconds || 90)),
  );
  const { state } = loadPersistedRestState(defaultSec, Date.now());
  storeHydrated = true;
  currentState = state;
  ensureClockLoop();
  notifyStateListeners();
}

export function startGlobalRestTimer(
  seconds?: number,
  options?: { keepAsPreset?: boolean; exerciseName?: string | null },
): void {
  hydrateGlobalRestTimer();
  primeAudioContext();
  const baseSec = seconds ?? currentState.presetSeconds;
  const safeSec = Math.max(5, Math.min(900, Math.round(baseSec)));
  const remainingMs = safeSec * 1000;
  const endTimestamp = Date.now() + remainingMs;

  setGlobalState((prev) => ({
    ...prev,
    status: 'running',
    presetSeconds: options?.keepAsPreset ? safeSec : prev.presetSeconds,
    totalSeconds: safeSec,
    endTimestamp,
    remainingMs,
    notifiedEndTimestamp: null,
    exerciseName:
      options?.exerciseName !== undefined
        ? options.exerciseName
        : prev.exerciseName,
  }));
}

/**
 * 消费一次外部触发事件（>60s 过期即丢弃不重放，同 id 只消费一次）。
 */
export function consumeGlobalRestTrigger(
  trigger: RestTimerTrigger | null | undefined,
): boolean {
  if (!trigger) return false;
  if (lastConsumedTriggerId === trigger.id) return false;
  lastConsumedTriggerId = trigger.id;
  if (!isRestTriggerFresh(trigger, Date.now())) {
    return false;
  }
  startGlobalRestTimer(trigger.seconds, {
    keepAsPreset: false,
    exerciseName: trigger.exerciseName,
  });
  return true;
}

export function toggleGlobalRestPauseResume(): void {
  hydrateGlobalRestTimer();
  primeAudioContext();
  setGlobalState((prev) => {
    if (prev.status === 'running' && prev.endTimestamp) {
      const remainingMs = Math.max(0, prev.endTimestamp - Date.now());
      return {
        ...prev,
        status: 'paused',
        endTimestamp: null,
        remainingMs,
      };
    }

    if (prev.status === 'paused' && prev.remainingMs > 0) {
      return {
        ...prev,
        status: 'running',
        endTimestamp: Date.now() + prev.remainingMs,
        notifiedEndTimestamp: null,
      };
    }

    const startMs = prev.presetSeconds * 1000;
    return {
      ...prev,
      status: 'running',
      totalSeconds: prev.presetSeconds,
      endTimestamp: Date.now() + startMs,
      remainingMs: startMs,
      notifiedEndTimestamp: null,
    };
  });
}

export function resetGlobalRestTimer(): void {
  hydrateGlobalRestTimer();
  setGlobalState((prev) => ({
    ...prev,
    status: 'idle',
    totalSeconds: prev.presetSeconds,
    endTimestamp: null,
    remainingMs: prev.presetSeconds * 1000,
    notifiedEndTimestamp: null,
  }));
}

export function adjustGlobalRestSeconds(deltaSeconds: number): void {
  hydrateGlobalRestTimer();
  primeAudioContext();
  setGlobalState((prev) => {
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
      return {
        ...prev,
        totalSeconds: nextTotal,
        endTimestamp: nextEnd,
        remainingMs: nextRemaining,
        notifiedEndTimestamp: null,
      };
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
      return {
        ...prev,
        totalSeconds: nextTotal,
        remainingMs: nextRemaining,
      };
    }

    if (deltaSeconds > 0) {
      const startMs = deltaSeconds * 1000;
      return {
        ...prev,
        status: 'running',
        totalSeconds: deltaSeconds,
        endTimestamp: Date.now() + startMs,
        remainingMs: startMs,
        notifiedEndTimestamp: null,
      };
    }

    return prev;
  });
}

export function selectGlobalRestPreset(seconds: number): void {
  hydrateGlobalRestTimer();
  primeAudioContext();
  const safeSec = Math.max(5, Math.min(900, Math.round(seconds)));
  const ms = safeSec * 1000;

  setGlobalState((prev) => {
    if (prev.status === 'running') {
      return {
        ...prev,
        presetSeconds: safeSec,
        totalSeconds: safeSec,
        endTimestamp: Date.now() + ms,
        remainingMs: ms,
        notifiedEndTimestamp: null,
      };
    }
    return {
      ...prev,
      status: 'idle',
      presetSeconds: safeSec,
      totalSeconds: safeSec,
      endTimestamp: null,
      remainingMs: ms,
      notifiedEndTimestamp: null,
    };
  });
}

export function toggleGlobalRestMute(): void {
  hydrateGlobalRestTimer();
  primeAudioContext();
  setGlobalState(
    (prev) => ({ ...prev, muted: !prev.muted }),
    { syncPush: false },
  );
}

export function syncGlobalRestRecommendedSeconds(
  recommendedSeconds: number | null,
  exerciseName: string | null,
  defaultRestSeconds: number,
): void {
  hydrateGlobalRestTimer();
  if (recommendedSeconds) {
    const safeSec = Math.max(15, Math.min(600, Math.round(recommendedSeconds)));
    setGlobalState(
      (prev) => {
        if (prev.status === 'running' || prev.status === 'paused') {
          if (prev.presetSeconds === safeSec && prev.exerciseName === exerciseName) {
            return prev;
          }
          return {
            ...prev,
            presetSeconds: safeSec,
            exerciseName,
          };
        }
        if (
          prev.presetSeconds === safeSec &&
          prev.totalSeconds === safeSec &&
          prev.remainingMs === safeSec * 1000 &&
          prev.status === 'idle' &&
          prev.exerciseName === exerciseName
        ) {
          return prev;
        }
        return {
          ...prev,
          status: 'idle',
          presetSeconds: safeSec,
          totalSeconds: safeSec,
          endTimestamp: null,
          remainingMs: safeSec * 1000,
          notifiedEndTimestamp: null,
          exerciseName,
        };
      },
      { syncPush: false },
    );
    return;
  }

  const safeDef = Math.max(15, Math.min(600, Math.round(defaultRestSeconds || 90)));
  setGlobalState(
    (prev) => {
      if (prev.status !== 'idle') return prev;
      if (
        prev.presetSeconds === safeDef &&
        prev.totalSeconds === safeDef &&
        prev.remainingMs === safeDef * 1000
      ) {
        return prev;
      }
      return {
        ...prev,
        status: 'idle',
        presetSeconds: safeDef,
        totalSeconds: safeDef,
        endTimestamp: null,
        remainingMs: safeDef * 1000,
        notifiedEndTimestamp: null,
      };
    },
    { syncPush: false },
  );
}

export function subscribeGlobalRestFinish(cb: () => void): () => void {
  finishListeners.add(cb);
  return () => {
    finishListeners.delete(cb);
  };
}

function subscribeGlobalRestStore(cb: () => void): () => void {
  stateListeners.add(cb);
  return () => {
    stateListeners.delete(cb);
  };
}

function getGlobalRestSnapshot(): PersistedRestState {
  return currentState;
}

function getServerRestSnapshot(): PersistedRestState {
  return DEFAULT_SERVER_SNAPSHOT;
}

export function useGlobalRestTimer(options?: { onFinished?: () => void }) {
  const state = useSyncExternalStore(
    subscribeGlobalRestStore,
    getGlobalRestSnapshot,
    getServerRestSnapshot,
  );

  useEffect(() => {
    hydrateGlobalRestTimer();
  }, []);

  const onFinished = options?.onFinished;
  useEffect(() => {
    if (!onFinished) return;
    return subscribeGlobalRestFinish(onFinished);
  }, [onFinished]);

  const start = useCallback(
    (seconds?: number, keepAsPreset = true) => {
      startGlobalRestTimer(seconds, { keepAsPreset });
    },
    [],
  );

  return {
    state,
    start,
    togglePauseResume: toggleGlobalRestPauseResume,
    reset: resetGlobalRestTimer,
    adjustSeconds: adjustGlobalRestSeconds,
    selectPreset: selectGlobalRestPreset,
    toggleMute: toggleGlobalRestMute,
  };
}
