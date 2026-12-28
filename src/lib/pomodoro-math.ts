import {
  ALL_PILLARS,
  DEFAULT_WORKBENCH_PREFERENCES,
  type Pillar,
} from '@/types/compound';

// ============================================================================
// Pure Pomodoro Math & Persistence Hydration Helpers
// Zero React / DOM imports so Node unit tests verify production logic directly.
// ============================================================================

export type PomodoroStatus = 'idle' | 'running' | 'paused' | 'completed';
export type PomodoroMode = 'countdown' | 'stopwatch';

export const MAX_STOPWATCH_MINUTES = 240;
export const MAX_STOPWATCH_MS = MAX_STOPWATCH_MINUTES * 60 * 1000;
export const DEFAULT_POMODORO_DURATION_MIN = 25;

export interface PendingPomodoroSettlement {
  sessionId: string;
  pillar: Pillar;
  durationMinutes: number;
  startedAt: string;
  completedAt: string;
  isEarly: boolean;
}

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
  /** Persisted unsynced session awaiting POST /api/pomodoro confirmation */
  pendingSettlement?: PendingPomodoroSettlement | null;
  /** Persisted settlement error message when POST /api/pomodoro fails */
  syncError?: string | null;
  /** True when stopwatch hit the 4-hour overnight cap and auto-paused */
  stopwatchCapped?: boolean;
}

export const INITIAL_POMODORO_STATE: PomodoroState = {
  status: 'idle',
  mode: 'countdown',
  pillar: 'english',
  durationMinutes: DEFAULT_POMODORO_DURATION_MIN,
  startedAtIso: null,
  endTimestamp: null,
  remainingMs: DEFAULT_POMODORO_DURATION_MIN * 60 * 1000,
  elapsedMs: 0,
  resumedAtTimestamp: null,
  muted: false,
  notifiedEndTimestamp: null,
  pendingSettlement: null,
  syncError: null,
  stopwatchCapped: false,
};

export function parsePendingSettlement(
  raw: unknown,
): PendingPomodoroSettlement | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<PendingPomodoroSettlement>;
  if (
    typeof obj.sessionId !== 'string' ||
    !obj.sessionId.trim() ||
    typeof obj.pillar !== 'string' ||
    !(ALL_PILLARS as readonly string[]).includes(obj.pillar) ||
    typeof obj.durationMinutes !== 'number' ||
    !Number.isFinite(obj.durationMinutes) ||
    obj.durationMinutes < 1 ||
    obj.durationMinutes > 600 ||
    typeof obj.startedAt !== 'string' ||
    Number.isNaN(Date.parse(obj.startedAt)) ||
    typeof obj.completedAt !== 'string' ||
    Number.isNaN(Date.parse(obj.completedAt))
  ) {
    return null;
  }
  return {
    sessionId: obj.sessionId,
    pillar: obj.pillar as Pillar,
    durationMinutes: Math.round(obj.durationMinutes),
    startedAt: obj.startedAt,
    completedAt: obj.completedAt,
    isEarly: Boolean(obj.isEarly),
  };
}

export function hydratePomodoroState(
  raw: string | null,
  options?: {
    fromStorageSync?: boolean;
    now?: number;
    focusDefaults?: Record<Pillar, number>;
  },
): PomodoroState {
  const focusDefaults =
    options?.focusDefaults ?? DEFAULT_WORKBENCH_PREFERENCES.focus_defaults;
  const now = options?.now ?? Date.now();

  try {
    if (!raw) {
      const defaultMinutes =
        focusDefaults[INITIAL_POMODORO_STATE.pillar] ??
        DEFAULT_POMODORO_DURATION_MIN;
      return {
        ...INITIAL_POMODORO_STATE,
        durationMinutes: defaultMinutes,
        remainingMs: defaultMinutes * 60 * 1000,
      };
    }

    const parsed = JSON.parse(raw) as Partial<PomodoroState>;
    if (!parsed || typeof parsed !== 'object') {
      return INITIAL_POMODORO_STATE;
    }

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

    const fallbackMinutes =
      focusDefaults[pillar] ?? DEFAULT_POMODORO_DURATION_MIN;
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
    const pendingSettlement = parsePendingSettlement(parsed.pendingSettlement);
    const persistedSyncError =
      typeof parsed.syncError === 'string' && parsed.syncError.trim()
        ? parsed.syncError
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
        pendingSettlement: null,
        syncError: null,
        stopwatchCapped: false,
      };
    }

    if (status === 'completed') {
      // Recover cleanly to idle if already synced (no pendingSettlement) so stale completed banners never resurrect on reload
      if (!pendingSettlement) {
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
          pendingSettlement: null,
          syncError: null,
          stopwatchCapped: false,
        };
      }

      return {
        status: 'completed',
        mode,
        pillar: pendingSettlement.pillar,
        durationMinutes,
        startedAtIso: pendingSettlement.startedAt,
        endTimestamp: null,
        remainingMs: 0,
        elapsedMs: pendingSettlement.durationMinutes * 60 * 1000,
        resumedAtTimestamp: null,
        muted,
        notifiedEndTimestamp,
        pendingSettlement,
        syncError:
          persistedSyncError ??
          (options?.fromStorageSync
            ? null
            : '上次专注记录尚未确认入库，请点击重试同步'),
        stopwatchCapped: false,
      };
    }

    if (status === 'running') {
      if (mode === 'stopwatch') {
        const parsedStartedMs = startedAtIso ? Date.parse(startedAtIso) : Number.NaN;
        const resumedAtTimestamp = hasValidResumedAt
          ? parsed.resumedAtTimestamp!
          : Number.isFinite(parsedStartedMs)
            ? parsedStartedMs
            : now;
        const baseElapsed = hasValidElapsed
          ? Math.min(MAX_STOPWATCH_MS, parsed.elapsedMs!)
          : 0;
        const liveElapsed = baseElapsed + Math.max(0, now - resumedAtTimestamp);
        if (liveElapsed >= MAX_STOPWATCH_MS) {
          // Overnight safety guard: auto-pause stopwatch at 4-hour cap
          return {
            status: 'paused',
            mode: 'stopwatch',
            pillar,
            durationMinutes,
            startedAtIso,
            endTimestamp: null,
            remainingMs: 0,
            elapsedMs: MAX_STOPWATCH_MS,
            resumedAtTimestamp: null,
            muted,
            notifiedEndTimestamp: null,
            pendingSettlement: null,
            syncError: null,
            stopwatchCapped: true,
          };
        }
        return {
          status: 'running',
          mode: 'stopwatch',
          pillar,
          durationMinutes,
          startedAtIso,
          endTimestamp: null,
          remainingMs: 0,
          elapsedMs: baseElapsed,
          resumedAtTimestamp,
          muted,
          notifiedEndTimestamp: null,
          pendingSettlement: null,
          syncError: null,
          stopwatchCapped: false,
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
          pendingSettlement: null,
          syncError: null,
          stopwatchCapped: false,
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
        pendingSettlement: null,
        syncError: null,
        stopwatchCapped: false,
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
        : Math.min(MAX_STOPWATCH_MS, parsed.elapsedMs!)
      : mode === 'countdown'
        ? Math.max(0, totalMs - remainingMs)
        : 0;
    const stopwatchCapped =
      mode === 'stopwatch' &&
      (Boolean(parsed.stopwatchCapped) || elapsedMs >= MAX_STOPWATCH_MS);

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
      pendingSettlement: null,
      syncError: null,
      stopwatchCapped,
    };
  } catch {
    return INITIAL_POMODORO_STATE;
  }
}

export function getLiveRemainingMs(
  state: PomodoroState,
  now = Date.now(),
): number {
  if (state.mode === 'stopwatch') return 0;
  if (state.status === 'completed') return 0;
  if (state.status === 'idle') return state.durationMinutes * 60 * 1000;
  if (state.status === 'running' && state.endTimestamp) {
    return Math.max(0, state.endTimestamp - now);
  }
  return Math.max(0, state.remainingMs);
}

export function getLiveElapsedMs(
  state: PomodoroState,
  now = Date.now(),
): number {
  if (state.status === 'idle') return 0;
  const baseElapsed = Math.max(0, state.elapsedMs);
  if (state.status === 'completed' || state.status === 'paused') {
    return state.mode === 'stopwatch'
      ? Math.min(MAX_STOPWATCH_MS, baseElapsed)
      : baseElapsed;
  }
  const activeDelta =
    state.resumedAtTimestamp !== null
      ? Math.max(0, now - state.resumedAtTimestamp)
      : 0;
  const live = baseElapsed + activeDelta;
  if (state.mode === 'countdown') {
    return Math.min(state.durationMinutes * 60 * 1000, live);
  }
  return Math.min(MAX_STOPWATCH_MS, live);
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

export interface PendingFocusSwitchTarget {
  pillar: Pillar;
  minutes: number;
  navigateToTab?: boolean;
}

export type FocusStartResolution =
  | 'start_now'
  | 'conflict_active_pillar'
  | 'same_pillar_active'
  | 'blocked_unsynced_settlement';

/**
 * 判定点击某个支柱启动/2m破冰时的状态机动作（先判冲突再决定是否切 Tab，避免强切 Tab 或覆盖未同步结算）。
 */
export function resolveFocusStartAction(
  state: PomodoroState,
  targetPillar: Pillar,
): FocusStartResolution {
  if (
    state.status === 'completed' &&
    (Boolean(state.pendingSettlement) || Boolean(state.syncError))
  ) {
    return 'blocked_unsynced_settlement';
  }
  if (state.status === 'idle' || state.status === 'completed') {
    return 'start_now';
  }
  if (state.pillar !== targetPillar) {
    return 'conflict_active_pillar';
  }
  return 'same_pillar_active';
}

/**
 * 2 分钟破冰完成后的「顺势续接」按钮仅在已成功同步入库（无 syncError / pendingSettlement / settling）时可见，
 * 杜绝同步失败态点击续接覆盖 pendingSettlement 吞掉未入库记录。
 */
export function canShowIcebreakerContinuation(params: {
  state: PomodoroState;
  settling: boolean;
  syncError: string | null;
  isSynced: boolean;
  settledMinutes: number;
  pillarDefaultMinutes: number;
}): boolean {
  if (params.state.status !== 'completed') return false;
  if (params.settling) return false;
  if (!params.isSynced) return false;
  if (params.syncError || params.state.syncError) return false;
  if (params.state.pendingSettlement) return false;
  return (
    (params.state.durationMinutes <= 2 || params.settledMinutes <= 2) &&
    params.pillarDefaultMinutes > 2
  );
}
