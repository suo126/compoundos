import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  API_CACHE_KEYS,
  clearApiCache,
  fetchCachedJson,
  getCachedApiData,
  invalidateApiCache,
  isApiCacheFresh,
  setCachedApiData,
  subscribeUnauthorized,
} = await import('../src/lib/client-cache.ts');

const {
  ENGLISH_LAB_LOCAL_AUTH_KEY,
  clearEnglishLabLocalAuth,
} = await import('../src/lib/learning-loop-storage.ts');

const {
  LOCAL_CORE_SETTINGS_KEY,
  getLocalCoreSettingsOverride,
  sanitizeLocalCoreSettingsOverride,
  saveLocalCoreSettingsOverride,
} = await import('../src/lib/preferences.ts');

const {
  INITIAL_POMODORO_STATE,
  MAX_STOPWATCH_MS,
  formatElapsedClockMs,
  getElapsedWholeMinutes,
  getLiveElapsedMs,
  getLiveRemainingMs,
  hydratePomodoroState,
  parsePendingSettlement,
} = await import('../src/lib/pomodoro-math.ts');

function createMockStorage() {
  const store = new Map();
  return {
    get length() {
      return store.size;
    },
    key(idx) {
      return Array.from(store.keys())[idx] ?? null;
    },
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, val) {
      store.set(key, String(val));
    },
    removeItem(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    },
    size() {
      return store.size;
    },
  };
}

function withMockBrowserGlobals(fn) {
  const origWindow = globalThis.window;
  const localStorage = createMockStorage();
  const sessionStorage = createMockStorage();
  globalThis.window = {
    localStorage,
    sessionStorage,
    addEventListener() {},
    removeEventListener() {},
  };
  return Promise.resolve()
    .then(() => fn({ localStorage, sessionStorage }))
    .finally(() => {
      if (origWindow === undefined) {
        delete globalThis.window;
      } else {
        globalThis.window = origWindow;
      }
    });
}

// ============================================================================
// 1. client-cache.ts: SWR, In-Flight Dedupe, 401 Bus, Session Snapshot Guard, LRU
// ============================================================================

test('client-cache deduplicates concurrent in-flight fetches and serves fresh SWR cache hits', async () => {
  clearApiCache();
  const origFetch = globalThis.fetch;
  let fetchCount = 0;

  globalThis.fetch = async () => {
    fetchCount += 1;
    await new Promise((r) => setTimeout(r, 15));
    return new Response(JSON.stringify({ ok: true, count: fetchCount }), {
      status: 200,
    });
  };

  try {
    const [r1, r2] = await Promise.all([
      fetchCachedJson('/api/test-dedupe', { staleMs: 60_000 }),
      fetchCachedJson('/api/test-dedupe', { staleMs: 60_000 }),
    ]);
    assert.equal(fetchCount, 1, 'Concurrent identical calls should dedupe to 1 fetch');
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    assert.equal(r1.data.count, 1);

    // Immediate third call hits memory cache without triggering fetch
    const r3 = await fetchCachedJson('/api/test-dedupe', { staleMs: 60_000 });
    assert.equal(fetchCount, 1);
    assert.equal(r3.fromCache, true);
    assert.equal(isApiCacheFresh('/api/test-dedupe', 60_000), true);
  } finally {
    globalThis.fetch = origFetch;
    clearApiCache();
  }
});

test('client-cache emits unauthorized event on HTTP 401 and does not cache 401 payload', async () => {
  clearApiCache();
  const origFetch = globalThis.fetch;
  let unauthorizedCount = 0;
  const unsub = subscribeUnauthorized(() => {
    unauthorizedCount += 1;
  });

  globalThis.fetch = async () =>
    new Response(JSON.stringify({ ok: false, error: 'Unauthorized' }), {
      status: 401,
    });

  try {
    const res = await fetchCachedJson('/api/protected-check', { staleMs: 30_000 });
    assert.equal(res.status, 401);
    assert.equal(res.ok, false);
    assert.equal(unauthorizedCount, 1);
    assert.equal(getCachedApiData('/api/protected-check'), null);
  } finally {
    unsub();
    globalThis.fetch = origFetch;
    clearApiCache();
  }
});

test('client-cache persists core snapshot to sessionStorage and evicts stale snapshot when response exceeds 250KB', async () => {
  await withMockBrowserGlobals(({ sessionStorage }) => {
    clearApiCache();
    const key = API_CACHE_KEYS.dashboard;
    setCachedApiData(key, { ok: true, rev: 1 });
    assert.ok(
      sessionStorage.getItem(`compoundos_cache_v1:${key}`)?.includes('"rev":1'),
      'Core dashboard key should persist to sessionStorage',
    );

    // Oversized payload (> 250KB) must remove the stale snapshot instead of leaving rev:1 for 12h
    setCachedApiData(key, { ok: true, rev: 2, huge: 'x'.repeat(260_000) });
    assert.equal(
      sessionStorage.getItem(`compoundos_cache_v1:${key}`),
      null,
      'Oversized response must evict older sessionStorage snapshot',
    );
    clearApiCache();
  });
});

test('client-cache bounds memory map to 80 entries via LRU eviction', () => {
  clearApiCache();
  for (let i = 0; i < 95; i += 1) {
    setCachedApiData(`/api/lru/${i}`, { i });
  }
  assert.equal(getCachedApiData('/api/lru/0'), null, 'Oldest entry should be evicted');
  assert.deepEqual(getCachedApiData('/api/lru/94'), { i: 94 });
  clearApiCache();
});

test('invalidateApiCache with prefix clears matching keys without touching unrelated keys', () => {
  clearApiCache();
  setCachedApiData('/api/vault?limit=40', { a: 1 });
  setCachedApiData('/api/vault?pillar=coding', { a: 2 });
  setCachedApiData('/api/dashboard', { d: 1 });

  invalidateApiCache(['/api/vault']);
  assert.equal(getCachedApiData('/api/vault?limit=40'), null);
  assert.equal(getCachedApiData('/api/vault?pillar=coding'), null);
  assert.deepEqual(getCachedApiData('/api/dashboard'), { d: 1 });
  clearApiCache();
});

// ============================================================================
// 2. learning-loop-storage.ts: Lab local auth cleanup
// ============================================================================

test('clearEnglishLabLocalAuth wipes both sessionStorage and legacy localStorage copies', async () => {
  await withMockBrowserGlobals(({ localStorage, sessionStorage }) => {
    sessionStorage.setItem(ENGLISH_LAB_LOCAL_AUTH_KEY, 'secret-session-code');
    localStorage.setItem(ENGLISH_LAB_LOCAL_AUTH_KEY, 'legacy-local-code');

    clearEnglishLabLocalAuth();

    assert.equal(sessionStorage.getItem(ENGLISH_LAB_LOCAL_AUTH_KEY), null);
    assert.equal(localStorage.getItem(ENGLISH_LAB_LOCAL_AUTH_KEY), null);
  });
});

// ============================================================================
// 3. pomodoro-math.ts: Hydration, Recovery, Overnight Stopwatch Cap & Pending Validation
// ============================================================================

test('hydratePomodoroState clamps expired running countdown remainingMs to 0 and preserves completed pendingSettlement across reloads', () => {
  const startMs = 1_750_000_000_000;
  const endMs = startMs + 25 * 60 * 1000;
  const nowAfterEnd = endMs + 120_000;

  const rawRunning = JSON.stringify({
    status: 'running',
    mode: 'countdown',
    pillar: 'coding',
    durationMinutes: 25,
    startedAtIso: new Date(startMs).toISOString(),
    endTimestamp: endMs,
    remainingMs: 10 * 60 * 1000,
    elapsedMs: 0,
    resumedAtTimestamp: startMs,
    muted: false,
  });

  // Running countdown past endTimestamp stays 'running' with remainingMs=0 so the hook's completion effect settles + chimes
  const hydratedRunning = hydratePomodoroState(rawRunning, { now: nowAfterEnd });
  assert.equal(hydratedRunning.status, 'running');
  assert.equal(hydratedRunning.remainingMs, 0);
  assert.equal(hydratedRunning.pillar, 'coding');

  // Completed session with unsynced pendingSettlement retains pendingSettlement & syncError across page reload
  const rawCompleted = JSON.stringify({
    status: 'completed',
    mode: 'countdown',
    pillar: 'coding',
    durationMinutes: 25,
    startedAtIso: new Date(startMs).toISOString(),
    endTimestamp: null,
    remainingMs: 0,
    elapsedMs: 25 * 60 * 1000,
    resumedAtTimestamp: null,
    muted: false,
    syncError: '网络超时',
    pendingSettlement: {
      sessionId: 'sess-123',
      pillar: 'coding',
      durationMinutes: 25,
      startedAt: new Date(startMs).toISOString(),
      completedAt: new Date(endMs).toISOString(),
      isEarly: false,
    },
  });
  const hydratedCompleted = hydratePomodoroState(rawCompleted, { now: nowAfterEnd });
  assert.equal(hydratedCompleted.status, 'completed');
  assert.equal(hydratedCompleted.syncError, '网络超时');
  assert.equal(hydratedCompleted.pendingSettlement?.sessionId, 'sess-123');
  assert.equal(hydratedCompleted.pendingSettlement?.durationMinutes, 25);
});

test('hydratePomodoroState caps overnight running stopwatch at MAX_STOPWATCH_MS (240m) and pauses safely', () => {
  const startMs = 1_750_000_000_000;
  const tenHoursLater = startMs + 10 * 60 * 60 * 1000;

  const raw = JSON.stringify({
    status: 'running',
    mode: 'stopwatch',
    pillar: 'reading',
    durationMinutes: 25,
    startedAtIso: new Date(startMs).toISOString(),
    endTimestamp: null,
    remainingMs: 0,
    elapsedMs: 0,
    resumedAtTimestamp: startMs,
    muted: true,
  });

  const hydrated = hydratePomodoroState(raw, { now: tenHoursLater });
  assert.equal(hydrated.status, 'paused');
  assert.equal(hydrated.stopwatchCapped, true);
  assert.equal(hydrated.elapsedMs, MAX_STOPWATCH_MS);
  assert.equal(getElapsedWholeMinutes(hydrated.elapsedMs), 240);
  assert.equal(formatElapsedClockMs(hydrated.elapsedMs), '240:00');
});

test('hydratePomodoroState handles corrupt JSON, missing endTimestamp, and validates parsePendingSettlement', () => {
  assert.deepEqual(hydratePomodoroState('{broken-json'), INITIAL_POMODORO_STATE);

  // Corrupt running countdown without endTimestamp safely resets to idle
  const corruptRunning = hydratePomodoroState(
    JSON.stringify({ status: 'running', mode: 'countdown', pillar: 'english', durationMinutes: 30 }),
  );
  assert.equal(corruptRunning.status, 'idle');
  assert.equal(corruptRunning.remainingMs, 30 * 60 * 1000);

  // Live remaining/elapsed calculations stay drift-free
  const now = 1_750_000_100_000;
  const activeState = {
    ...INITIAL_POMODORO_STATE,
    status: 'running',
    mode: 'countdown',
    durationMinutes: 25,
    endTimestamp: now + 90_000,
    elapsedMs: 60_000,
    resumedAtTimestamp: now - 30_000,
  };
  assert.equal(getLiveRemainingMs(activeState, now), 90_000);
  assert.equal(getLiveElapsedMs(activeState, now), 90_000);

  // Pending settlement rejects bad pillars, out-of-range durations, and bad dates
  assert.equal(parsePendingSettlement(null), null);
  assert.equal(
    parsePendingSettlement({
      sessionId: 's1',
      pillar: 'invalid',
      durationMinutes: 25,
      startedAt: '2026-12-27T00:00:00Z',
      completedAt: '2026-12-27T00:25:00Z',
    }),
    null,
  );
  assert.equal(
    parsePendingSettlement({
      sessionId: 's1',
      pillar: 'english',
      durationMinutes: 999,
      startedAt: '2026-12-27T00:00:00Z',
      completedAt: '2026-12-27T00:25:00Z',
    }),
    null,
  );
  const validPending = parsePendingSettlement({
    sessionId: 's1',
    pillar: 'english',
    durationMinutes: 24.6,
    startedAt: '2026-12-27T00:00:00Z',
    completedAt: '2026-12-27T00:25:00Z',
    isEarly: false,
  });
  assert.equal(validPending?.durationMinutes, 25);
});

// ============================================================================
// 4. P1-36: Session Snapshot Purge on Lock & Local Core URL Protocol Guard
// ============================================================================

test('P1-36: clearApiCache purges both core and dynamic compoundos_cache_v1:* snapshots from sessionStorage', async () => {
  await withMockBrowserGlobals(({ sessionStorage }) => {
    clearApiCache();
    setCachedApiData(API_CACHE_KEYS.dashboard, { ok: true, privateNote: 'secret' });
    sessionStorage.setItem('compoundos_cache_v1:/api/custom-dynamic', '{"secret":1}');
    sessionStorage.setItem('unrelated_key', 'keep');

    clearApiCache();

    assert.equal(sessionStorage.getItem(`compoundos_cache_v1:${API_CACHE_KEYS.dashboard}`), null);
    assert.equal(sessionStorage.getItem('compoundos_cache_v1:/api/custom-dynamic'), null);
    assert.equal(sessionStorage.getItem('unrelated_key'), 'keep');
  });
});

test('P1-36 & P0-05: local core settings override blocks javascript:/data: URLs and cleans corrupted storage', async () => {
  assert.equal(
    sanitizeLocalCoreSettingsOverride({ english_site_url: 'javascript:alert(1)' }),
    null,
  );
  assert.equal(
    sanitizeLocalCoreSettingsOverride({ english_site_url: 'data:text/html,<script>alert(1)</script>' }),
    null,
  );
  assert.equal(
    sanitizeLocalCoreSettingsOverride({ english_site_url: 'https://www.economist.com' })?.english_site_url,
    'https://www.economist.com/',
  );

  await withMockBrowserGlobals(({ localStorage }) => {
    // Direct poisoned write into localStorage is rejected and purged on read
    localStorage.setItem(
      LOCAL_CORE_SETTINGS_KEY,
      JSON.stringify({ english_site_url: 'javascript:alert(document.cookie)' }),
    );
    assert.equal(getLocalCoreSettingsOverride(), null);
    assert.equal(localStorage.getItem(LOCAL_CORE_SETTINGS_KEY), null);

    // Malformed [null] in localStorage is also purged safely
    localStorage.setItem(LOCAL_CORE_SETTINGS_KEY, '[null]');
    assert.equal(getLocalCoreSettingsOverride(), null);

    // saveLocalCoreSettingsOverride drops javascript: URL while preserving valid daily_targets
    saveLocalCoreSettingsOverride({
      english_site_url: 'javascript:alert(1)',
      daily_targets: { english: 45, coding: 60, reading: 30, fitness: 40 },
    });
    const stored = getLocalCoreSettingsOverride();
    assert.equal(stored?.english_site_url, undefined);
    assert.equal(stored?.daily_targets?.english, 45);
  });
});
