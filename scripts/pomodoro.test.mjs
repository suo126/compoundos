import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  INITIAL_POMODORO_STATE,
  MAX_STOPWATCH_MINUTES,
  MAX_STOPWATCH_MS,
  formatElapsedClockMs,
  getElapsedWholeMinutes,
  getLiveElapsedMs,
  getLiveRemainingMs,
  hydratePomodoroState,
} = await import('../src/lib/pomodoro-math.ts');

test('countdown mode computes real elapsed ms and remaining ms across pause/resume segments', () => {
  const startMs = Date.UTC(2026, 3, 10, 8, 0, 0);
  const runningState = {
    ...INITIAL_POMODORO_STATE,
    status: 'running',
    mode: 'countdown',
    pillar: 'coding',
    durationMinutes: 25,
    startedAtIso: new Date(startMs).toISOString(),
    endTimestamp: startMs + 20 * 60_000, // 5m already elapsed before resume, 20m remaining
    remainingMs: 20 * 60_000,
    elapsedMs: 5 * 60_000,
    resumedAtTimestamp: startMs,
  };

  // 7m30s into the second running segment => 12m30s real elapsed, 12m30s remaining
  const probeNow = startMs + 7 * 60_000 + 30_000;
  assert.equal(getLiveElapsedMs(runningState, probeNow), 12 * 60_000 + 30_000);
  assert.equal(getLiveRemainingMs(runningState, probeNow), 12 * 60_000 + 30_000);
  assert.equal(getElapsedWholeMinutes(getLiveElapsedMs(runningState, probeNow)), 12);
  assert.equal(formatElapsedClockMs(12 * 60_000 + 30_000), '12:30');
});

test('early finish whole minutes floors sub-minute seconds accurately', () => {
  assert.equal(getElapsedWholeMinutes(0), 0);
  assert.equal(getElapsedWholeMinutes(59_999), 0);
  assert.equal(getElapsedWholeMinutes(60_000), 1);
  assert.equal(getElapsedWholeMinutes(14 * 60_000 + 59_000), 14);
});

test('stopwatch mode clamps live elapsed time at 4-hour safety cap (240m)', () => {
  const startMs = Date.UTC(2026, 3, 10, 0, 0, 0);
  const runningStopwatch = {
    ...INITIAL_POMODORO_STATE,
    status: 'running',
    mode: 'stopwatch',
    pillar: 'reading',
    startedAtIso: new Date(startMs).toISOString(),
    elapsedMs: 0,
    resumedAtTimestamp: startMs,
  };

  // Simulated 6 hours overnight
  const sixHoursLater = startMs + 6 * 60 * 60_000;
  assert.equal(MAX_STOPWATCH_MINUTES, 240);
  assert.equal(getLiveElapsedMs(runningStopwatch, sixHoursLater), MAX_STOPWATCH_MS);
  assert.equal(getLiveRemainingMs(runningStopwatch, sixHoursLater), 0);
  assert.equal(formatElapsedClockMs(MAX_STOPWATCH_MS), '240:00');
});

test('hydratePomodoroState auto-pauses overnight running stopwatch at 4-hour cap', () => {
  const startMs = Date.UTC(2026, 3, 10, 0, 0, 0);
  const raw = JSON.stringify({
    status: 'running',
    mode: 'stopwatch',
    pillar: 'english',
    durationMinutes: 25,
    startedAtIso: new Date(startMs).toISOString(),
    elapsedMs: 10 * 60_000,
    resumedAtTimestamp: startMs,
    muted: false,
  });

  const hydrated = hydratePomodoroState(raw, {
    now: startMs + 5 * 60 * 60_000,
  });
  assert.equal(hydrated.status, 'paused');
  assert.equal(hydrated.mode, 'stopwatch');
  assert.equal(hydrated.elapsedMs, MAX_STOPWATCH_MS);
  assert.equal(hydrated.stopwatchCapped, true);
  assert.equal(hydrated.resumedAtTimestamp, null);
});

test('hydratePomodoroState preserves unsynced completed session with pendingSettlement', () => {
  const startedAt = new Date(Date.UTC(2026, 3, 10, 9, 0, 0)).toISOString();
  const completedAt = new Date(Date.UTC(2026, 3, 10, 9, 25, 0)).toISOString();
  const raw = JSON.stringify({
    status: 'completed',
    mode: 'countdown',
    pillar: 'coding',
    durationMinutes: 25,
    startedAtIso: startedAt,
    pendingSettlement: {
      sessionId: 'sess-offline-1',
      pillar: 'coding',
      durationMinutes: 25,
      startedAt,
      completedAt,
      isEarly: false,
    },
    syncError: '网络离线，尚未同步',
  });

  const hydrated = hydratePomodoroState(raw);
  assert.equal(hydrated.status, 'completed');
  assert.equal(hydrated.pendingSettlement?.sessionId, 'sess-offline-1');
  assert.equal(hydrated.syncError, '网络离线，尚未同步');
});

test('hydratePomodoroState recovers already-synced completed record and corrupt JSON cleanly to idle', () => {
  const syncedCompleted = JSON.stringify({
    status: 'completed',
    mode: 'countdown',
    pillar: 'reading',
    durationMinutes: 30,
    pendingSettlement: null,
  });
  const recovered = hydratePomodoroState(syncedCompleted);
  assert.equal(recovered.status, 'idle');
  assert.equal(recovered.remainingMs, 30 * 60_000);

  const corrupt = hydratePomodoroState('{not valid json');
  assert.equal(corrupt.status, 'idle');
  assert.equal(corrupt.pillar, 'english');

  const missingEndTs = JSON.stringify({
    status: 'running',
    mode: 'countdown',
    pillar: 'fitness',
    durationMinutes: 45,
    endTimestamp: null,
  });
  const recoveredRunning = hydratePomodoroState(missingEndTs);
  assert.equal(recoveredRunning.status, 'idle');
  assert.equal(recoveredRunning.remainingMs, 45 * 60_000);
});
