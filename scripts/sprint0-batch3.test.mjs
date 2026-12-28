import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const { NextRequest } = await import('next/server');
const { createSessionToken } = await import('../src/lib/auth.ts');

// P0-08
const {
  classifySyncReplayResult,
  hasMatchingSheetsRow,
  isProcessingLockStale,
} = await import('../src/lib/sync-outbox-helpers.ts');
const syncOutboxRoute = await import('../src/app/api/sync-outbox/route.ts');

// P0-09 & P0-10
const {
  hasMeaningfulCheckoutDraft,
  isVaultEditDirty,
  mergeParsedPayloadPreservingDirtyFields,
  shouldSuppressAutoDuration,
} = await import('../src/lib/checkout-drafts.ts');
const checkoutRoute = await import('../src/app/api/checkout/route.ts');

// P0-12
const { computeUpdatedSrsPayload } = await import('../src/lib/local-srs.ts');
const {
  computeIsoWeekKey,
  filterCommitmentsByWeek,
  getCommitmentWeekContext,
} = await import('../src/lib/weekly-commitments.ts');
const reviewsRoute = await import('../src/app/api/reviews/route.ts');
const commitmentsRoute = await import('../src/app/api/commitments/route.ts');

// P0-20
const {
  buildDefaultRestState,
  isRestTriggerFresh,
  reconcileRestTimerClock,
  resolveMobileBottomActivitySlot,
} = await import('../src/lib/rest-timer-store.ts');

const ROOT = process.cwd();
const TEST_PIN = 'Batch3Pin#246810';
const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';
const MOCK_SUPABASE_URL = 'https://mock-batch3.supabase.co';
const MOCK_SERVICE_KEY = 'mock-service-role-key-batch3-0123456789';

function readSource(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function snapshotEnv(keys) {
  const saved = {};
  for (const k of keys) saved[k] = process.env[k];
  return saved;
}

function restoreEnv(saved) {
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

function makeAuthHeaders() {
  const { token } = createSessionToken(TEST_PIN);
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// ============================================================================
// P0-08: Sync Outbox Processing Lock, Skipped Preservation, Sheets Dedup & UI
// ============================================================================

test('P0-08: classifySyncReplayResult never penalizes skipped channels and hasMatchingSheetsRow detects duplicates', () => {
  assert.deepEqual(classifySyncReplayResult('ok', 1, 5), {
    outcome: 'resolved',
    nextStatus: 'resolved',
    nextAttempts: 2,
    clearError: true,
  });

  // Skipped (e.g. missing env var) MUST stay pending without incrementing attempts or abandoning
  assert.deepEqual(classifySyncReplayResult('skipped', 4, 5), {
    outcome: 'skipped',
    nextStatus: 'pending',
    nextAttempts: 4,
    clearError: false,
  });

  // Errors increment attempts and abandon at limit
  assert.deepEqual(classifySyncReplayResult('error', 3, 5), {
    outcome: 'failed',
    nextStatus: 'pending',
    nextAttempts: 4,
    clearError: false,
  });
  assert.deepEqual(classifySyncReplayResult('error', 4, 5), {
    outcome: 'abandoned',
    nextStatus: 'abandoned',
    nextAttempts: 5,
    clearError: false,
  });

  // Sheets dedup detects matching (date, createdAt, title) even with OWASP leading quote
  assert.equal(
    hasMatchingSheetsRow(
      [
        ['Date', 'Timestamp', 'Pillar', 'SourceType', 'Title'],
        ['2026-12-28', '2026-12-28T08:00:00Z', 'coding', 'coding', "'=Formula Title"],
      ],
      {
        logDate: '2026-12-28',
        createdAt: '2026-12-28T08:00:00Z',
        title: '=Formula Title',
      },
    ),
    true,
  );
  assert.equal(
    hasMatchingSheetsRow(
      [['2026-12-28', '2026-12-28T08:00:00Z', 'coding', 'coding', 'Other']],
      {
        logDate: '2026-12-28',
        createdAt: '2026-12-28T08:00:00Z',
        title: 'Different',
      },
    ),
    false,
  );

  // Stale processing lock detection (>2min)
  const now = Date.parse('2026-12-28T09:10:00Z');
  assert.equal(isProcessingLockStale('2026-12-28T09:09:30Z', now), false);
  assert.equal(isProcessingLockStale('2026-12-28T09:07:00Z', now), true);
});

test('P0-08: POST /api/sync-outbox enforces processing lock, keeps skipped pending, and deduplicates Sheets', async () => {
  const saved = snapshotEnv([
    'APP_ACCESS_PIN',
    'APP_SESSION_SECRET',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'NOTION_TOKEN',
    'NOTION_DATABASE_ID',
    'GOOGLE_CLIENT_EMAIL',
    'GOOGLE_PRIVATE_KEY',
    'GOOGLE_SHEET_ID',
  ]);
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  process.env.SUPABASE_URL = MOCK_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SERVICE_KEY;
  delete process.env.NOTION_TOKEN;
  delete process.env.NOTION_DATABASE_ID;
  delete process.env.GOOGLE_CLIENT_EMAIL;
  delete process.env.GOOGLE_PRIVATE_KEY;
  delete process.env.GOOGLE_SHEET_ID;

  const sampleCheckout = {
    pillar: 'coding',
    source_type: 'coding',
    title: 'Idempotent replay test',
    takeaways: ['A'],
    action_scenario: 'B',
    review_question: 'C',
    loot_summary: 'Summary',
    tags: ['coding'],
    full_notes: 'Notes',
  };

  const outboxRows = [
    {
      id: '11111111-1111-4111-8111-111111111111',
      channel: 'notion',
      daily_log_id: null,
      payload: { logDate: '2026-12-28', payload: sampleCheckout },
      last_error: 'old error',
      attempts: 4,
      status: 'pending',
      created_at: '2026-12-28T08:00:00Z',
      updated_at: '2026-12-28T08:00:00Z',
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      channel: 'sheets',
      daily_log_id: '33333333-3333-4333-8333-333333333333',
      payload: { logDate: '2026-12-28', createdAt: '2026-12-28T08:00:00Z', payload: sampleCheckout },
      last_error: 'timeout',
      attempts: 1,
      status: 'pending',
      created_at: '2026-12-28T08:01:00Z',
      updated_at: '2026-12-28T08:01:00Z',
    },
    {
      // Freshly locked by another concurrent worker -> must be skipped without executing
      id: '44444444-4444-4444-8444-444444444444',
      channel: 'docs',
      daily_log_id: null,
      payload: { logDate: '2026-12-28', payload: sampleCheckout },
      last_error: null,
      attempts: 1,
      status: 'processing',
      created_at: '2026-12-28T08:02:00Z',
      updated_at: new Date().toISOString(),
    },
  ];

  const updates = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();

    if (url.includes('/rest/v1/app_settings')) {
      return jsonRes([]);
    }
    if (url.includes('/rest/v1/daily_logs')) {
      // Sheets already marked synced -> dedup resolves immediately without double-appending
      return jsonRes({
        notion_url: null,
        doc_ref: null,
        raw_payload: { _sheets_synced: true },
      });
    }
    if (url.includes('/rest/v1/sync_outbox')) {
      if (method === 'GET') {
        return jsonRes(outboxRows);
      }
      if (method === 'PATCH') {
        const body = JSON.parse(String(init?.body ?? '{}'));
        const idMatch = url.match(/id=eq\.([^&]+)/);
        const rowId = idMatch ? decodeURIComponent(idMatch[1]) : '';
        updates.push({ id: rowId, body });
        return jsonRes([{ id: rowId }]);
      }
    }
    throw new Error(`Unexpected fetch URL: ${method} ${url}`);
  };

  try {
    const req = new NextRequest('https://app.example.com/api/sync-outbox', {
      method: 'POST',
      headers: makeAuthHeaders(),
      body: JSON.stringify({}),
    });
    const res = await syncOutboxRoute.POST(req);
    assert.equal(res.status, 200);
    const data = await res.json();

    assert.equal(data.processed, 2, 'only 2 unlocked rows should be claimed');
    assert.equal(data.locked_skipped, 1, 'fresh processing row must be skipped by lock');
    assert.equal(data.resolved, 1, 'already-synced sheets row resolves cleanly via dedup');
    assert.equal(data.skipped, 1, 'unconfigured notion counts as skipped, NOT failed');
    assert.equal(data.failed, 0);
    assert.equal(data.abandoned, 0);

    // Verify processing claim was attempted AND skipped row kept attempts=4 and status=pending
    assert.ok(
      updates.some((u) => u.id === outboxRows[0].id && u.body.status === 'processing'),
      'row must transition to processing lock before replay',
    );
    const finalNotionUpdate = updates.filter((u) => u.id === outboxRows[0].id).at(-1);
    assert.equal(finalNotionUpdate?.body.status, 'pending');
    assert.equal(finalNotionUpdate?.body.attempts, 4);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

test('P0-08: structural guards verify SyncOutboxManager UI, CheckoutModal offline outbox, and migration_v6 processing lock', () => {
  const integrations = readSource('src/components/settings/SettingsIntegrationsSection.tsx');
  const manager = readSource('src/components/settings/SyncOutboxManager.tsx');
  const checkoutModal = readSource('src/components/CheckoutModal.tsx');
  const appShell = readSource('src/components/AppShell.tsx');
  const migrationV6 = readSource('supabase/migration_v6_reliability_and_security.sql');

  assert.ok(integrations.includes('<SyncOutboxManager'), 'SettingsIntegrationsSection must mount SyncOutboxManager');
  assert.ok(
    manager.includes('/api/sync-outbox') &&
      manager.includes('retryQuarantinedOutboxItem') &&
      manager.includes('单通道补发'),
    'SyncOutboxManager must support server single-channel replay and local quarantine retry',
  );
  assert.ok(
    checkoutModal.includes('enqueueOfflineWrite(') &&
      checkoutModal.includes('onRetryChannel='),
    'CheckoutModal must enqueue to offline-outbox on network failure and support single-channel retry',
  );
  assert.ok(
    appShell.includes('同步与离线失败箱') && appShell.includes('subscribeOutboxQuarantine'),
    'AppShell must surface quarantine/offline dead-letter entry point',
  );
  assert.ok(
    migrationV6.includes("'processing'") && migrationV6.includes('sync_outbox_status_check'),
    'migration_v6 must extend sync_outbox status constraint to allow processing lock',
  );
});

// ============================================================================
// P0-09: Checkout & Vault Draft Persistence, Dirty Fields & Unsaved Close Guard
// ============================================================================

test('P0-09: mergeParsedPayloadPreservingDirtyFields keeps manual edits untouched when raw paste changes', () => {
  const previous = {
    pillar: 'coding',
    source_type: 'coding',
    title: 'My Custom Title',
    takeaways: ['Custom takeaway 1', 'Custom takeaway 2'],
    action_scenario: 'Old scenario',
    review_question: 'Old question',
    loot_summary: 'My Custom Summary',
    tags: ['custom-tag'],
    full_notes: 'Old notes',
  };

  const newlyParsed = {
    pillar: 'reading',
    source_type: 'reading',
    title: 'Auto Overwritten Title',
    takeaways: ['Auto takeaway'],
    action_scenario: 'Fresh scenario from paste',
    review_question: 'Fresh question from paste',
    loot_summary: 'Auto summary',
    tags: ['auto-tag'],
    full_notes: 'Fresh notes with trailing space ',
  };

  const dirty = new Set(['title', 'takeaways', 'loot_summary', 'tags']);
  const merged = mergeParsedPayloadPreservingDirtyFields(previous, newlyParsed, dirty);

  assert.equal(merged.title, 'My Custom Title');
  assert.deepEqual(merged.takeaways, ['Custom takeaway 1', 'Custom takeaway 2']);
  assert.equal(merged.loot_summary, 'My Custom Summary');
  assert.deepEqual(merged.tags, ['custom-tag']);
  // Non-dirty fields still refresh from the newly parsed paste
  assert.equal(merged.action_scenario, 'Fresh scenario from paste');
  assert.equal(merged.review_question, 'Fresh question from paste');
  assert.equal(merged.full_notes, 'Fresh notes with trailing space ');
});

test('P0-09: hasMeaningfulCheckoutDraft, isVaultEditDirty, and UI persistence/intercept guards work', () => {
  assert.equal(hasMeaningfulCheckoutDraft({}), false);
  assert.equal(hasMeaningfulCheckoutDraft({ quickSummary: '  ' }), false);
  assert.equal(hasMeaningfulCheckoutDraft({ quickSummary: 'Learned FSRS' }), true);
  assert.equal(hasMeaningfulCheckoutDraft({ rawInput: 'raw paste' }), true);

  const orig = {
    title: 'Title',
    pillar: 'reading',
    loot_summary: 'Summary',
    tags: ['a', 'b'],
    takeaways: ['t1', 't2'],
    action_scenario: 'act',
    review_question: 'q',
    full_notes: 'notes',
  };
  assert.equal(
    isVaultEditDirty(orig, {
      title: 'Title',
      pillar: 'reading',
      lootSummary: 'Summary',
      tagsText: 'a b',
      takeawaysText: 't1\nt2',
      actionScenario: 'act',
      reviewQuestion: 'q',
      fullNotes: 'notes',
    }),
    false,
  );
  assert.equal(
    isVaultEditDirty(orig, {
      title: 'Title Edited',
      pillar: 'reading',
      lootSummary: 'Summary',
      tagsText: 'a b',
      takeawaysText: 't1\nt2',
      actionScenario: 'act',
      reviewQuestion: 'q',
      fullNotes: 'notes',
    }),
    true,
  );

  const checkoutModal = readSource('src/components/CheckoutModal.tsx');
  const interrogator = readSource('src/components/InAppAiInterrogator.tsx');
  const vaultModal = readSource('src/components/vault/VaultCardModal.tsx');

  assert.ok(
    checkoutModal.includes('saveCheckoutDraft(') &&
      checkoutModal.includes('mergeParsedPayloadPreservingDirtyFields(') &&
      checkoutModal.includes('showCloseConfirm') &&
      checkoutModal.includes('onEscapeIntercept='),
    'CheckoutModal must persist drafts, preserve dirtyFields, and intercept dirty Esc/backdrop close',
  );
  assert.ok(
    interrogator.includes('loadByokChatState(') && interrogator.includes('saveByokChatState('),
    'InAppAiInterrogator must persist BYOK conversation history per pillar',
  );
  assert.ok(
    vaultModal.includes('isVaultEditDirty(') &&
      vaultModal.includes('discardPrompt') &&
      vaultModal.includes('requestCloseModal'),
    'VaultCardModal must confirm before discarding unsaved edits on Esc/backdrop close',
  );
});

// ============================================================================
// P0-10: Double-Timing Prevention (fromPomodoro & 20-Minute Pillar Dedup Window)
// ============================================================================

test('P0-10: shouldSuppressAutoDuration blocks double-timing for fromPomodoro and recent 20m same-pillar sessions', () => {
  const now = Date.parse('2026-12-28T09:00:00Z');

  // 1) Directly from Pomodoro
  assert.deepEqual(
    shouldSuppressAutoDuration({
      fromPomodoro: true,
      targetPillar: 'coding',
      nowMs: now,
    }),
    { suppress: true, reason: 'from_pomodoro', minutesAgo: 0 },
  );

  // 2) Same pillar settled 8 minutes ago -> suppress
  assert.deepEqual(
    shouldSuppressAutoDuration({
      fromPomodoro: false,
      targetPillar: 'coding',
      recentFocusByPillar: { coding: now - 8 * 60_000 },
      nowMs: now,
    }),
    { suppress: true, reason: 'recent_pillar_session', minutesAgo: 8 },
  );

  // 3) Same pillar settled 25 minutes ago -> allow
  assert.deepEqual(
    shouldSuppressAutoDuration({
      fromPomodoro: false,
      targetPillar: 'coding',
      recentFocusByPillar: { coding: now - 25 * 60_000 },
      nowMs: now,
    }),
    { suppress: false, reason: null, minutesAgo: null },
  );

  // 4) Different pillar settled 5 minutes ago -> allow
  assert.deepEqual(
    shouldSuppressAutoDuration({
      fromPomodoro: false,
      targetPillar: 'reading',
      recentFocusByPillar: { coding: now - 5 * 60_000 },
      nowMs: now,
    }),
    { suppress: false, reason: null, minutesAgo: null },
  );
});

test('P0-10: POST /api/checkout suppresses focus_sessions double-write on skip_focus_session or recent 20m focus_session', async () => {
  const saved = snapshotEnv([
    'APP_ACCESS_PIN',
    'APP_SESSION_SECRET',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'NOTION_TOKEN',
    'NOTION_DATABASE_ID',
    'GOOGLE_CLIENT_EMAIL',
    'GOOGLE_PRIVATE_KEY',
    'GOOGLE_SHEET_ID',
    'GOOGLE_DOCS_FOLDER_ID',
    'N8N_WEBHOOK_URL',
  ]);
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  process.env.SUPABASE_URL = MOCK_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SERVICE_KEY;
  delete process.env.NOTION_TOKEN;
  delete process.env.NOTION_DATABASE_ID;
  delete process.env.GOOGLE_CLIENT_EMAIL;
  delete process.env.GOOGLE_PRIVATE_KEY;
  delete process.env.GOOGLE_SHEET_ID;
  delete process.env.GOOGLE_DOCS_FOLDER_ID;
  delete process.env.N8N_WEBHOOK_URL;

  const observedRpcDurations = [];
  let recentSessionPresent = false;
  const origFetch = globalThis.fetch;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/rest/v1/app_settings')) return jsonRes([]);
    if (url.includes('/rest/v1/daily_logs')) return jsonRes([]);
    if (url.includes('/rest/v1/focus_sessions')) {
      return jsonRes(
        recentSessionPresent
          ? [
              {
                id: 'recent-session-1',
                pillar: 'coding',
                duration_minutes: 45,
                created_at: new Date().toISOString(),
              },
            ]
          : [],
      );
    }
    if (url.includes('/rest/v1/rpc/checkout_log_and_xp_atomic')) {
      const body = JSON.parse(String(init?.body ?? '{}'));
      observedRpcDurations.push(body.p_duration_minutes);
      return jsonRes([
        {
          is_duplicate: false,
          log_id: '55555555-5555-4555-8555-555555555555',
          log_date: body.p_log_date,
          pillar: body.p_pillar,
          title: body.p_title,
          loot_summary: body.p_loot_summary,
          xp_earned: 30,
          notion_url: null,
          doc_ref: null,
          raw_payload: body.p_raw_payload,
          created_at: body.p_created_at,
          total_xp: 130,
          current_streak: 1,
          best_streak: 1,
          shield_remaining: 1,
          last_perfect_date: null,
          stats_updated_at: body.p_created_at,
          grand_slam_triggered: false,
          total_xp_awarded: 30,
        },
      ]);
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const payloadWith45MinText = {
    pillar: 'coding',
    source_type: 'coding',
    title: '深度排查 45 分钟复盘',
    takeaways: ['排查 45 分钟定位问题'],
    action_scenario: '下次先查日志',
    review_question: '根因是什么',
    loot_summary: '专注了 45 分钟完成排雷',
    tags: ['coding'],
    full_notes: '本次专注 45 分钟完成了复杂并发修复',
  };

  try {
    // Case A: skip_focus_session=true (e.g. fromPomodoro) -> p_duration_minutes MUST be null
    const reqA = new NextRequest('https://app.example.com/api/checkout', {
      method: 'POST',
      headers: makeAuthHeaders(),
      body: JSON.stringify({
        mode: 'gemini_json',
        payload: payloadWith45MinText,
        duration_minutes: 45,
        skip_focus_session: true,
      }),
    });
    const resA = await checkoutRoute.POST(reqA);
    assert.equal(resA.status, 200);
    assert.equal(observedRpcDurations[0], null);

    // Case B: Recent focus_session exists within 20m -> server auto-extraction from text MUST be suppressed
    recentSessionPresent = true;
    const reqB = new NextRequest('https://app.example.com/api/checkout', {
      method: 'POST',
      headers: makeAuthHeaders(),
      body: JSON.stringify({
        mode: 'gemini_json',
        payload: payloadWith45MinText,
      }),
    });
    const resB = await checkoutRoute.POST(reqB);
    assert.equal(resB.status, 200);
    assert.equal(observedRpcDurations[1], null);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

// ============================================================================
// P0-12: Vault Inline FSRS Rating (记住/模糊/忘了) & Weekly Commitments Next-Week Support
// ============================================================================

test('P0-12: computeUpdatedSrsPayload & PATCH /api/reviews support FSRS hard (模糊) alongside remembered/forgot', async () => {
  const basePayload = {
    _srs: {
      stage: 2,
      next_review_date: '2026-12-28',
      review_count: 2,
      fsrs: {
        stability_days: 7,
        difficulty: 5,
        reps: 2,
        lapses: 0,
        last_reviewed_date: '2026-12-21',
      },
    },
  };

  const rem = computeUpdatedSrsPayload(basePayload, 'remembered', '2026-12-28');
  const hard = computeUpdatedSrsPayload(basePayload, 'hard', '2026-12-28');
  const forgot = computeUpdatedSrsPayload(basePayload, 'forgot', '2026-12-28');

  assert.ok(rem.nextReviewDate > hard.nextReviewDate, 'remembered interval should exceed hard interval');
  assert.equal(forgot.newStage, 0);
  assert.equal(forgot.nextReviewDate, '2026-12-29');

  // Verify PATCH /api/reviews accepts action='hard'
  const saved = snapshotEnv([
    'APP_ACCESS_PIN',
    'APP_SESSION_SECRET',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
  ]);
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  process.env.SUPABASE_URL = MOCK_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SERVICE_KEY;

  const cardUuid = '66666666-6666-4666-8666-666666666666';
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    if (url.includes('/rest/v1/app_settings')) return jsonRes([]);
    if (url.includes('/rest/v1/daily_logs')) {
      if (method === 'GET') {
        return jsonRes({ id: cardUuid, raw_payload: basePayload });
      }
      return jsonRes([{ id: cardUuid }]);
    }
    if (url.includes('/rest/v1/user_stats')) {
      return jsonRes({
        id: 1,
        total_xp: 200,
        current_streak: 3,
        best_streak: 5,
        shield_remaining: 1,
        last_perfect_date: null,
        updated_at: '2026-12-28T09:00:00Z',
      });
    }
    if (url.includes('/rest/v1/rpc/apply_xp_and_grand_slam_atomic')) {
      return jsonRes([
        {
          total_xp: 215,
          current_streak: 3,
          best_streak: 5,
          shield_remaining: 1,
          last_perfect_date: null,
          updated_at: '2026-12-28T09:00:00Z',
          grand_slam_triggered: false,
          total_xp_awarded: 15,
        },
      ]);
    }
    throw new Error(`Unexpected fetch URL: ${method} ${url}`);
  };

  try {
    const req = new NextRequest('https://app.example.com/api/reviews', {
      method: 'PATCH',
      headers: makeAuthHeaders(),
      body: JSON.stringify({
        card_id: cardUuid,
        action: 'hard',
        source: 'local',
      }),
    });
    const res = await reviewsRoute.PATCH(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.action, 'hard');
    assert.equal(data.xp_earned, 10);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

test('P0-12: weekly commitments default to next week on weekends and Monday loads them without resetting to zero', async () => {
  // Saturday 2026-12-26 & Sunday 2026-12-27 are in 2026-W52; next week is 2026-W53
  const satCtx = getCommitmentWeekContext('2026-12-26');
  assert.equal(satCtx.isWeekend, true);
  assert.equal(satCtx.currentWeekKey, '2026-W52');
  assert.equal(satCtx.nextWeekKey, '2026-W53');
  assert.equal(satCtx.recommendedTarget, 'next');
  assert.equal(satCtx.recommendedWeekKey, '2026-W53');

  const sunCtx = getCommitmentWeekContext('2026-12-27');
  assert.equal(sunCtx.isWeekend, true);
  assert.equal(sunCtx.recommendedTarget, 'next');
  assert.equal(sunCtx.recommendedWeekKey, '2026-W53');

  // Next morning Monday 2026-12-28 is 2026-W53 -> Sunday's next-week rule is NOW current week!
  const monCtx = getCommitmentWeekContext('2026-12-28');
  assert.equal(monCtx.isWeekend, false);
  assert.equal(monCtx.currentWeekKey, '2026-W53');
  assert.equal(monCtx.prevWeekKey, '2026-W52');
  assert.equal(monCtx.nextWeekKey, '2027-W01');
  assert.equal(monCtx.recommendedTarget, 'current');
  assert.equal(computeIsoWeekKey('2027-01-04'), '2027-W01');

  const items = [
    { id: '1', week_key: '2026-W52' },
    { id: '2', week_key: '2026-W53' },
  ];
  assert.equal(filterCommitmentsByWeek(items, monCtx.currentWeekKey).length, 1);
  assert.equal(filterCommitmentsByWeek(items, monCtx.currentWeekKey)[0].id, '2');

  // Verify GET /api/commitments?week=2026-W53 supports explicit week query
  const saved = snapshotEnv([
    'APP_ACCESS_PIN',
    'APP_SESSION_SECRET',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
  ]);
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  process.env.SUPABASE_URL = MOCK_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SERVICE_KEY;

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/rest/v1/app_settings')) return jsonRes([]);
    if (url.includes('/rest/v1/weekly_commitments')) {
      return jsonRes([
        {
          id: '77777777-7777-4777-8777-777777777777',
          week_key: '2026-W53',
          pillar: 'reading',
          trigger_if: '午饭后',
          action_then: '读 10 页书',
          completed: false,
          completed_at: null,
          created_at: '2026-12-27T12:00:00Z',
        },
      ]);
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  try {
    const req = new NextRequest('https://app.example.com/api/commitments?week=2026-W53', {
      headers: makeAuthHeaders(),
    });
    const res = await commitmentsRoute.GET(req);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.week_key, '2026-W53');
    assert.equal(data.commitments.length, 1);
    assert.ok(data.current_week_key && data.next_week_key);

    // Structural guards for Vault FSRS & WeeklyCommitmentsBar week switcher
    const vaultTab = readSource('src/components/tabs/VaultTab.tsx');
    const vaultModal = readSource('src/components/vault/VaultCardModal.tsx');
    const commitmentsBar = readSource('src/components/WeeklyCommitmentsBar.tsx');
    assert.ok(
      vaultTab.includes("handleRateDeckItem(topItem, 'hard')") &&
        vaultTab.includes("handleRateDeckItem(topItem, 'remembered')") &&
        vaultTab.includes("handleRateDeckItem(topItem, 'forgot')"),
      'VaultTab StackedCardDeck must embed inline 忘了/模糊/记住 FSRS controls',
    );
    assert.ok(
      vaultModal.includes("handleRateFsrs('hard')") &&
        vaultModal.includes("handleRateFsrs('remembered')") &&
        vaultModal.includes("handleRateFsrs('forgot')"),
      'VaultCardModal must embed inline FSRS rating bar',
    );
    assert.ok(
      commitmentsBar.includes('getCommitmentWeekContext(') &&
        commitmentsBar.includes('/api/commitments?week=') &&
        commitmentsBar.includes('延续到本周'),
      'WeeklyCommitmentsBar must support 本周/下周 switching and carryover',
    );
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

// ============================================================================
// P0-13: Preserve DynamicIsland & Consume --desktop-capsule-offset on lg+ main
// ============================================================================

test('P0-13: DynamicIsland is preserved and desktop lg+ main dynamically consumes --desktop-capsule-offset', () => {
  const appShell = readSource('src/components/AppShell.tsx');
  const globalsCss = readSource('src/app/globals.css');

  assert.ok(
    appShell.includes('<DynamicIsland'),
    'DynamicIsland must be preserved (minimal safe fix)',
  );
  assert.ok(
    appShell.includes("'--desktop-capsule-offset': showFloatingCapsule ? '88px' : '48px'"),
    'AppShell must reserve dynamic desktop capsule offset for both active and idle states',
  );
  assert.equal(
    /<main[\s\S]*?lg:pb-3/.test(appShell),
    false,
    'main must NOT override pb-mobile-shell with hardcoded lg:pb-3',
  );
  assert.ok(
    globalsCss.includes('padding-bottom: calc(1.25rem + var(--desktop-capsule-offset, 0px));'),
    'globals.css .pb-mobile-shell must consume --desktop-capsule-offset on desktop lg+',
  );
});

// ============================================================================
// P0-20: Global Rest Timer Store, >60s Stale Silence & Mobile Single-Slot Merge
// ============================================================================

test('P0-20: reconcileRestTimerClock alerts on fresh finish and silently resets >60s stale expiration without alarm', () => {
  const base = buildDefaultRestState(90);
  const endTs = 1_700_000_000_000;
  const running = {
    ...base,
    status: 'running',
    totalSeconds: 90,
    endTimestamp: endTs,
    remainingMs: 5000,
    notifiedEndTimestamp: null,
  };

  // Fresh expiration (5s overdue <= 60s) -> transitions to done and alerts ONCE
  const fresh = reconcileRestTimerClock(running, endTs + 5_000);
  assert.equal(fresh.next.status, 'done');
  assert.equal(fresh.shouldAlert, true);
  assert.equal(fresh.expiredSilently, false);

  // Stale expiration (2 hours overdue > 60s) -> silently resets to idle, ZERO alarm
  const stale = reconcileRestTimerClock(running, endTs + 2 * 60 * 60 * 1000);
  assert.equal(stale.next.status, 'idle');
  assert.equal(stale.next.remainingMs, 90_000);
  assert.equal(stale.shouldAlert, false);
  assert.equal(stale.expiredSilently, true);

  // Trigger freshness guard (>60s old trigger rejected)
  assert.equal(isRestTriggerFresh({ id: 1, createdAtMs: endTs - 10_000 }, endTs), true);
  assert.equal(isRestTriggerFresh({ id: 2, createdAtMs: endTs - 90_000 }, endTs), false);
});

test('P0-20: resolveMobileBottomActivitySlot enforces a single mobile timer slot and avoids 3-layer overlay stacking', () => {
  // Both Pomodoro & Rest active on Fitness tab -> Rest owns single slot (merges Pomodoro pill)
  assert.equal(
    resolveMobileBottomActivitySlot({
      activeTab: 'fitness',
      pomodoroActive: true,
      restStatus: 'running',
    }),
    'rest',
  );

  // Rest active while user switched to Today/Library -> Rest remains visible globally when Pomodoro is idle
  assert.equal(
    resolveMobileBottomActivitySlot({
      activeTab: 'today',
      pomodoroActive: false,
      restStatus: 'running',
    }),
    'rest',
  );

  // Non-fitness tab with idle Rest -> Pomodoro owns the slot
  assert.equal(
    resolveMobileBottomActivitySlot({
      activeTab: 'english',
      pomodoroActive: true,
      restStatus: 'idle',
    }),
    'pomodoro',
  );

  // Structural guards: global store in AppShell, zero local restTrigger in FitnessTab, no double offset in globals.css
  const appShell = readSource('src/components/AppShell.tsx');
  const fitnessTab = readSource('src/components/tabs/FitnessTab.tsx');
  const globalsCss = readSource('src/app/globals.css');

  assert.ok(
    appShell.includes('useGlobalRestTimer(') &&
      appShell.includes('<GlobalMobileRestBar') &&
      appShell.includes("hideOnMobile={mobileTimerSlot === 'rest'}"),
    'AppShell must mount global rest timer and merge mobile bottom timer slot',
  );
  assert.ok(
    fitnessTab.includes('startGlobalRestTimer(') && !fitnessTab.includes('setRestTrigger('),
    'FitnessTab must start global rest timer directly without stale restTrigger state',
  );
  const restBarCss = globalsCss.match(/\.mobile-rest-bar\s*\{[\s\S]*?\}/)?.[0] ?? '';
  assert.equal(
    restBarCss.includes('--floating-capsule-offset'),
    false,
    '.mobile-rest-bar must sit directly in the single slot without stacking on --floating-capsule-offset',
  );
});
