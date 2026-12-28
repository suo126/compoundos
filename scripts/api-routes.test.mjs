import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const { NextRequest } = await import('next/server');
const { createSessionToken, resetPinRateLimitStoreForTests } = await import('../src/lib/auth.ts');
const { resetAiRateLimitStoreForTests } = await import('../src/lib/ai-safety.ts');

const checkoutRoute = await import('../src/app/api/checkout/route.ts');
const backupRoute = await import('../src/app/api/settings/backup/route.ts');
const syncOutboxRoute = await import('../src/app/api/sync-outbox/route.ts');
const interrogateRoute = await import('../src/app/api/ai/interrogate/route.ts');

const TEST_PIN = 'TestPin#998877';
const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';
const TEST_API_TOKEN = 'api_token_0123456789abcdef0123456789abcdef';
const MOCK_SUPABASE_URL = 'https://mock-project.supabase.co';
const MOCK_SERVICE_KEY = 'mock-service-role-key-0123456789abcdef';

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

function makeAuthHeaders(extra = {}) {
  const { token } = createSessionToken(TEST_PIN);
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

function jsonRes(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

// ============================================================================
// 1. POST /api/checkout — Auth, Validation, Idempotent Atomic RPC & No n8n Leak
// ============================================================================

test('POST /api/checkout rejects unauthenticated and raw-PIN header requests with 401', async () => {
  const saved = snapshotEnv([
    'APP_ACCESS_PIN',
    'APP_SESSION_SECRET',
    'APP_API_TOKEN',
  ]);
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  delete process.env.APP_API_TOKEN;

  try {
    // Missing auth
    const reqNoAuth = new NextRequest('https://app.example.com/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'quick_loot', pillar: 'coding', title: 't', loot_summary: 's' }),
    });
    const resNoAuth = await checkoutRoute.POST(reqNoAuth);
    assert.equal(resNoAuth.status, 401);

    // Raw PIN in Authorization header must be rejected (Phase 1 hardening)
    const reqRawPin = new NextRequest('https://app.example.com/api/checkout', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${TEST_PIN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mode: 'quick_loot', pillar: 'coding', title: 't', loot_summary: 's' }),
    });
    const resRawPin = await checkoutRoute.POST(reqRawPin);
    assert.equal(resRawPin.status, 401);
  } finally {
    restoreEnv(saved);
  }
});

test('POST /api/checkout validates payload, executes atomic RPC, suppresses N8N_WEBHOOK_URL leak, and deduplicates replay', async () => {
  const saved = snapshotEnv([
    'APP_ACCESS_PIN',
    'APP_SESSION_SECRET',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
    'N8N_WEBHOOK_URL',
    'NOTION_TOKEN',
    'NOTION_DATABASE_ID',
    'GOOGLE_CLIENT_EMAIL',
    'GOOGLE_PRIVATE_KEY',
    'GOOGLE_SHEET_ID',
    'GOOGLE_DOCS_FOLDER_ID',
  ]);
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  process.env.SUPABASE_URL = MOCK_SUPABASE_URL;
  process.env.SUPABASE_SERVICE_ROLE_KEY = MOCK_SERVICE_KEY;
  process.env.N8N_WEBHOOK_URL = 'https://hooks.n8n.example.com/webhook/top-secret-token-123';
  delete process.env.NOTION_TOKEN;
  delete process.env.NOTION_DATABASE_ID;
  delete process.env.GOOGLE_CLIENT_EMAIL;
  delete process.env.GOOGLE_PRIVATE_KEY;
  delete process.env.GOOGLE_SHEET_ID;
  delete process.env.GOOGLE_DOCS_FOLDER_ID;

  const origFetch = globalThis.fetch;
  let atomicRpcCalls = 0;
  let n8nDispatched = 0;
  const idempKey = `test-checkout-idemp-${Date.now()}`;

  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    if (url.startsWith('https://hooks.n8n.example.com/')) {
      n8nDispatched += 1;
      return jsonRes({ ok: true });
    }

    if (url.includes('/rest/v1/daily_logs')) {
      // Idempotency lookup returns empty (no existing row)
      return jsonRes([]);
    }
    if (url.includes('/rest/v1/app_settings')) {
      return jsonRes([]);
    }
    if (url.includes('/rest/v1/focus_sessions')) {
      return jsonRes([]);
    }
    if (url.includes('/rest/v1/rpc/checkout_log_and_xp_atomic')) {
      atomicRpcCalls += 1;
      return jsonRes([
        {
          deduplicated: false,
          log_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          log_created_at: '2026-12-27T10:00:00.000Z',
          xp_awarded: 30,
          grand_slam_triggered: false,
          total_xp: 130,
          current_streak: 3,
          best_streak: 5,
          shield_remaining: 1,
          last_perfect_date: null,
          stats_updated_at: '2026-12-27T10:00:00.000Z',
        },
      ]);
    }

    return jsonRes([]);
  };

  try {
    // 1. Validation failure -> 400
    const badReq = new NextRequest('https://app.example.com/api/checkout', {
      method: 'POST',
      headers: makeAuthHeaders(),
      body: JSON.stringify({ mode: 'quick_loot', pillar: 'coding', title: '', loot_summary: 'x' }),
    });
    const badRes = await checkoutRoute.POST(badReq);
    assert.equal(badRes.status, 400);

    // 2. First valid idempotent checkout -> 200 via atomic RPC
    const payload = {
      mode: 'quick_loot',
      pillar: 'coding',
      title: 'Atomic RPC Integration Test',
      loot_summary: 'Verified end-to-end checkout route handler',
      duration_minutes: 30,
      log_date: '2026-12-27',
    };
    const req1 = new NextRequest('https://app.example.com/api/checkout', {
      method: 'POST',
      headers: makeAuthHeaders({ 'Idempotency-Key': idempKey }),
      body: JSON.stringify(payload),
    });
    const res1 = await checkoutRoute.POST(req1);
    assert.equal(res1.status, 200);
    const body1 = await res1.json();
    assert.equal(body1.ok, true);
    assert.equal(body1.xp_earned, 30);
    assert.equal(body1.sync_status.n8n.status, 'ok');
    assert.equal(
      body1.sync_status.n8n.ref,
      null,
      'N8N_WEBHOOK_URL secret must NEVER be leaked in sync_status.n8n.ref',
    );
    assert.equal(atomicRpcCalls, 1);

    // 3. Replaying with same Idempotency-Key hits in-memory idempotency cache -> zero duplicate RPC calls
    const req2 = new NextRequest('https://app.example.com/api/checkout', {
      method: 'POST',
      headers: makeAuthHeaders({ 'Idempotency-Key': idempKey }),
      body: JSON.stringify(payload),
    });
    const res2 = await checkoutRoute.POST(req2);
    assert.equal(res2.status, 200);
    const body2 = await res2.json();
    assert.equal(body2.log.id, body1.log.id);
    assert.equal(atomicRpcCalls, 1, 'Idempotent replay must not invoke RPC a second time');
    assert.ok(n8nDispatched >= 1);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

// ============================================================================
// 2. GET / POST /api/settings/backup — No-Store, 413 Guard, Dry-Run, XSS Block & Dedup Restore
// ============================================================================

test('GET /api/settings/backup returns no-store snapshot when Supabase unconfigured and requires auth', async () => {
  const saved = snapshotEnv([
    'APP_ACCESS_PIN',
    'APP_SESSION_SECRET',
    'APP_API_TOKEN',
    'SUPABASE_URL',
    'SUPABASE_SERVICE_ROLE_KEY',
  ]);
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  process.env.APP_API_TOKEN = TEST_API_TOKEN;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    const unauth = await backupRoute.GET(
      new NextRequest('https://app.example.com/api/settings/backup'),
    );
    assert.equal(unauth.status, 401);

    // APP_API_TOKEN works for machine/script export
    const res = await backupRoute.GET(
      new NextRequest('https://app.example.com/api/settings/backup', {
        headers: { Authorization: `Bearer ${TEST_API_TOKEN}` },
      }),
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const json = await res.json();
    assert.equal(json.ok, true);
    assert.equal(json.configured, false);
  } finally {
    restoreEnv(saved);
  }
});

test('POST /api/settings/backup enforces 413 size limit, rejects XSS URLs, previews >200 app_settings, and remaps duplicate vocab words', async () => {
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
  const capturedUpserts = {};

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();

    if (method === 'GET' && url.includes('/rest/v1/vocab_queue')) {
      return jsonRes([{ id: '11111111-1111-4111-8111-111111111111', word: 'resilient' }]);
    }
    if (method === 'GET' && url.includes('/rest/v1/vocab_cards')) {
      return jsonRes([]);
    }
    if (method === 'POST' && url.includes('/rest/v1/')) {
      const table = url.split('/rest/v1/')[1].split('?')[0];
      capturedUpserts[table] = JSON.parse(String(init?.body ?? '[]'));
      return jsonRes([]);
    }
    return jsonRes([]);
  };

  try {
    // 1. Oversized Content-Length -> 413
    const hugeReq = new NextRequest('https://app.example.com/api/settings/backup', {
      method: 'POST',
      headers: makeAuthHeaders({ 'Content-Length': String(20 * 1024 * 1024) }),
      body: JSON.stringify({ dry_run: true, data: {} }),
    });
    const hugeRes = await backupRoute.POST(hugeReq);
    assert.equal(hugeRes.status, 413);

    // 2. XSS javascript: URL in daily_logs -> 400
    const xssReq = new NextRequest('https://app.example.com/api/settings/backup', {
      method: 'POST',
      headers: makeAuthHeaders(),
      body: JSON.stringify({
        dry_run: true,
        data: {
          daily_logs: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              log_date: '2026-12-27',
              pillar: 'coding',
              title: 'XSS',
              loot_summary: 'XSS',
              xp_earned: 10,
              notion_url: 'javascript:alert(1)',
            },
          ],
        },
      }),
    });
    const xssRes = await backupRoute.POST(xssReq);
    assert.equal(xssRes.status, 400);

    // 3. dry_run preview supports >200 app_settings (fixes 200-day self-destruct)
    const dryReq = new NextRequest('https://app.example.com/api/settings/backup', {
      method: 'POST',
      headers: makeAuthHeaders(),
      body: JSON.stringify({
        dry_run: true,
        data: {
          app_settings: Array.from({ length: 220 }, (_, i) => ({
            key: `k_${i}`,
            value: `v_${i}`,
            unknown_col: 'strip_me',
          })),
        },
      }),
    });
    const dryRes = await backupRoute.POST(dryReq);
    assert.equal(dryRes.status, 200);
    const dryBody = await dryRes.json();
    assert.equal(dryBody.ok, true);
    assert.equal(dryBody.dry_run, true);
    assert.equal(dryBody.counts.app_settings, 220);

    // 4. Actual restore remaps colliding vocab_queue word to existing DB UUID
    const restoreReq = new NextRequest('https://app.example.com/api/settings/backup', {
      method: 'POST',
      headers: makeAuthHeaders(),
      body: JSON.stringify({
        dry_run: false,
        data: {
          vocab_queue: [
            {
              id: '22222222-2222-4222-8222-222222222222',
              word: ' Resilient ',
              practiced: true,
              extra_injected_col: 'drop',
            },
          ],
        },
      }),
    });
    const restoreRes = await backupRoute.POST(restoreReq);
    assert.equal(restoreRes.status, 200);
    assert.equal(capturedUpserts.vocab_queue?.length, 1);
    assert.equal(
      capturedUpserts.vocab_queue[0].id,
      '11111111-1111-4111-8111-111111111111',
      'Colliding normalized word must remap to existing DB UUID to avoid 23505',
    );
    assert.equal('extra_injected_col' in capturedUpserts.vocab_queue[0], false);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

// ============================================================================
// 3. GET / POST /api/sync-outbox — Auth & Missing Table Graceful Degradation
// ============================================================================

test('GET /api/sync-outbox degrades gracefully when sync_outbox table migration is pending (42P01)', async () => {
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
  globalThis.fetch = async () =>
    jsonRes({ code: '42P01', message: 'relation "public.sync_outbox" does not exist' }, 404);

  try {
    const res = await syncOutboxRoute.GET(
      new NextRequest('https://app.example.com/api/sync-outbox', {
        headers: makeAuthHeaders(),
      }),
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.migration_pending, true);
    assert.equal(body.pending_count, 0);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

// ============================================================================
// 4. POST /api/ai/interrogate — SSRF Block, Body Cap & Allowlisted BYOK Fetch
// ============================================================================

test('POST /api/ai/interrogate blocks SSRF base URLs, rejects oversized requests, and uses redirect:error on allowlisted BYOK calls', async () => {
  resetAiRateLimitStoreForTests();
  const saved = snapshotEnv(['APP_ACCESS_PIN', 'APP_SESSION_SECRET', 'GEMINI_API_KEY']);
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  delete process.env.GEMINI_API_KEY;

  const origFetch = globalThis.fetch;
  let capturedRedirect = null;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    assert.ok(url.startsWith('https://api.openai.com/v1/chat/completions'));
    capturedRedirect = init?.redirect ?? null;
    return jsonRes({
      choices: [{ message: { content: '很好的思考，但请给出一个反例。' } }],
    });
  };

  try {
    // 1. SSRF URL -> 400 before fetch
    const ssrfReq = new NextRequest('https://app.example.com/api/ai/interrogate', {
      method: 'POST',
      headers: makeAuthHeaders({ 'x-ai-api-key': 'sk-test-123456' }),
      body: JSON.stringify({
        pillar: 'coding',
        action: 'chat',
        provider: 'openai_compat',
        base_url: 'https://100.64.0.1/v1',
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    });
    const ssrfRes = await interrogateRoute.POST(ssrfReq);
    assert.equal(ssrfRes.status, 400);
    const ssrfBody = await ssrfRes.json();
    assert.equal(ssrfBody.code, 'VALIDATION_ERROR');
    assert.match(ssrfBody.error, /HTTPS|白名单|Base URL/i);

    // 2. Oversized Content-Length -> 413
    const bigReq = new NextRequest('https://app.example.com/api/ai/interrogate', {
      method: 'POST',
      headers: makeAuthHeaders({ 'Content-Length': String(256 * 1024) }),
      body: JSON.stringify({
        pillar: 'coding',
        action: 'chat',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    });
    const bigRes = await interrogateRoute.POST(bigReq);
    assert.equal(bigRes.status, 413);

    // 3. Valid allowlisted OpenAI-compatible BYOK request -> 200 with redirect:'error'
    const okReq = new NextRequest('https://app.example.com/api/ai/interrogate', {
      method: 'POST',
      headers: makeAuthHeaders({ 'x-ai-api-key': 'sk-test-123456' }),
      body: JSON.stringify({
        pillar: 'coding',
        action: 'chat',
        provider: 'openai_compat',
        base_url: 'https://api.openai.com/v1',
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: '解释幂等性' }],
      }),
    });
    const okRes = await interrogateRoute.POST(okReq);
    assert.equal(okRes.status, 200);
    assert.equal(capturedRedirect, 'error', 'External AI fetch must enforce redirect: "error"');
    const okBody = await okRes.json();
    assert.equal(okBody.ok, true);
    assert.match(okBody.reply, /反例/);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

// ============================================================================
// 5. Sprint 0: P0-02, P0-03, P1-36 — Backup Round-Trip, Revocation & Auth Key Guard
// ============================================================================

test('P0-02 & P1-36: GET /api/settings/backup excludes auth_session_version & POST restores full 12-table snapshot with zero field loss', async () => {
  resetPinRateLimitStoreForTests();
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
  const capturedUpserts = {};
  const sampleRows = {
    app_settings: [
      { key: 'english_site_url', value: 'https://www.economist.com', updated_at: '2026-12-27T00:00:00Z' },
      { key: 'auth_session_version', value: '5', updated_at: '2026-12-27T00:00:00Z' },
      { key: 'auth_pin_rl:deadbeef', value: '[]', updated_at: '2026-12-27T00:00:00Z' },
    ],
    user_stats: [
      {
        id: 1,
        total_xp: 880,
        current_streak: 7,
        best_streak: 14,
        shield_remaining: 1,
        last_perfect_date: '2026-12-27',
        updated_at: '2026-12-27T10:00:00Z',
      },
    ],
    daily_logs: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        log_date: '2026-12-27',
        pillar: 'coding',
        title: 'Nullable Raw Payload',
        loot_summary: 'Summary',
        xp_earned: 30,
        notion_url: null,
        doc_ref: null,
        raw_payload: null,
        idempotency_key: null,
        created_at: '2026-12-27T10:00:00Z',
      },
    ],
    focus_sessions: [
      {
        id: '22222222-2222-4222-8222-222222222222',
        pillar: 'english',
        duration_minutes: 25,
        xp_earned: 15,
        idempotency_key: 'focus-1',
        created_at: '2026-12-27T09:00:00Z',
      },
    ],
    vocab_queue: [
      {
        id: '33333333-3333-4333-8333-333333333333',
        word: 'resilient',
        note: null,
        practiced: false,
        created_at: '2026-12-27T09:00:00Z',
      },
    ],
    vocab_cards: [
      {
        id: '44444444-4444-4444-8444-444444444444',
        deck: 'coding',
        word: 'idempotent',
        phonetic: null,
        meaning: null,
        example: null,
        stage: 2,
        next_review_date: '2026-12-30',
        created_at: '2026-12-27T09:00:00Z',
      },
    ],
    coding_milestones: [
      {
        id: '55555555-5555-4555-8555-555555555555',
        sort_order: 1,
        phase: 'Phase 1',
        title: 'Postgres Indexing',
        description: 'Covering indexes',
        status: 'done',
        completed_at: '2026-12-27T11:00:00Z',
        key_takeaway: 'Leftmost prefix rule + covering index eliminates heap fetches',
        notion_url: 'https://www.notion.so/milestone-1',
        source_url: 'https://www.postgresql.org/docs/current/indexes.html',
      },
    ],
    books: [
      {
        id: '66666666-6666-4666-8666-666666666666',
        title: 'DDIA',
        author: 'Martin Kleppmann',
        category: 'Engineering',
        total_pages: 616,
        current_page: 210,
        status: 'reading',
        toc_json: [{ index: 1, title: 'Reliable Systems', startPage: 3, endPage: 26 }],
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-27T11:00:00Z',
      },
    ],
    reading_inbox: [
      {
        id: '77777777-7777-4777-8777-777777777777',
        source_type: 'book',
        source_title: 'DDIA',
        content: 'Reliability means continuing to work correctly even when things go wrong.',
        processed: false,
        created_at: '2026-12-27T12:00:00Z',
      },
    ],
    workout_logs: [
      {
        id: '88888888-8888-4888-8888-888888888888',
        log_date: '2026-12-27',
        split_type: 'push',
        exercise_name: 'Bench Press',
        weight_kg: 80,
        reps: 0,
        sets: 1,
        is_pr: false,
        notes: 'Failed attempt recorded as 0 reps',
        created_at: '2026-12-27T13:00:00Z',
      },
    ],
    fitness_daily: [
      {
        log_date: '2026-12-27',
        bodyweight_kg: 72.5,
        protein_taken: true,
        creatine_taken: true,
        split_type: 'push',
        supplement_bonus_awarded: true,
        updated_at: '2026-12-27T13:30:00Z',
      },
    ],
    weekly_commitments: [
      {
        id: '99999999-9999-4999-8999-999999999999',
        week_key: '2026-W52',
        pillar: 'coding',
        trigger_if: 'After dinner',
        action_then: '25m focus session',
        completed: true,
        completed_at: '2026-12-27T14:00:00Z',
        created_at: '2026-12-22T00:00:00Z',
        updated_at: '2026-12-27T14:00:00Z',
      },
    ],
  };

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();

    if (method === 'GET' && url.includes('/rest/v1/app_settings') && url.includes('auth_session_version')) {
      return jsonRes({ value: '1' });
    }
    if (method === 'GET' && url.includes('/rest/v1/')) {
      const table = url.split('/rest/v1/')[1].split('?')[0];
      return jsonRes(sampleRows[table] ?? []);
    }
    if (method === 'POST' && url.includes('/rest/v1/')) {
      const table = url.split('/rest/v1/')[1].split('?')[0];
      capturedUpserts[table] = JSON.parse(String(init?.body ?? '[]'));
      return jsonRes([]);
    }
    return jsonRes([]);
  };

  try {
    // 1) Export excludes forbidden auth_session_version & auth_pin_rl:* keys
    const exportRes = await backupRoute.GET(
      new NextRequest('https://app.example.com/api/settings/backup', {
        headers: makeAuthHeaders(),
      }),
    );
    assert.equal(exportRes.status, 200);
    const exported = await exportRes.json();
    assert.equal(exported.ok, true);
    assert.deepEqual(
      exported.data.app_settings.map((r) => r.key),
      ['english_site_url'],
      'Export must strip auth_session_version and auth_pin_rl:*',
    );

    // 2) Full exported snapshot restores cleanly with ZERO field loss
    const restoreRes = await backupRoute.POST(
      new NextRequest('https://app.example.com/api/settings/backup', {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify({ dry_run: false, data: exported.data }),
      }),
    );
    assert.equal(restoreRes.status, 200);
    const restoreJson = await restoreRes.json();
    assert.equal(restoreJson.ok, true);

    assert.equal(
      capturedUpserts.coding_milestones?.[0]?.key_takeaway,
      sampleRows.coding_milestones[0].key_takeaway,
    );
    assert.equal(
      capturedUpserts.coding_milestones?.[0]?.notion_url,
      sampleRows.coding_milestones[0].notion_url,
    );
    assert.deepEqual(capturedUpserts.books?.[0]?.toc_json, sampleRows.books[0].toc_json);
    assert.equal(capturedUpserts.reading_inbox?.[0]?.content, sampleRows.reading_inbox[0].content);
    assert.equal(capturedUpserts.reading_inbox?.[0]?.processed, false);
    assert.equal(capturedUpserts.daily_logs?.[0]?.raw_payload, null);
    assert.equal(capturedUpserts.vocab_cards?.[0]?.meaning, null);
    assert.equal(capturedUpserts.workout_logs?.[0]?.reps, 0);

    // 3) Attempting to inject auth_session_version in POST restore is rejected with 400
    const maliciousRestore = await backupRoute.POST(
      new NextRequest('https://app.example.com/api/settings/backup', {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify({
          dry_run: false,
          data: {
            app_settings: [{ key: 'auth_session_version', value: '1' }],
          },
        }),
      }),
    );
    assert.equal(maliciousRestore.status, 400);
  } finally {
    globalThis.fetch = origFetch;
    resetPinRateLimitStoreForTests();
    restoreEnv(saved);
  }
});

test('P0-03: GET /api/settings/backup immediately rejects revoked token on another isolate bypassing TTL cache', async () => {
  resetPinRateLimitStoreForTests();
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
  let dbVersion = 1;

  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/rest/v1/app_settings') && url.includes('auth_session_version')) {
      return jsonRes({ value: String(dbVersion) });
    }
    return jsonRes([]);
  };

  try {
    const v1Token = createSessionToken(TEST_PIN, 1).token;
    const headers = { Authorization: `Bearer ${v1Token}` };

    const firstRes = await backupRoute.GET(
      new NextRequest('https://app.example.com/api/settings/backup', { headers }),
    );
    assert.equal(firstRes.status, 200);

    // Simulate "Sign out all devices" on another Workers isolate bumping DB version to 2
    dbVersion = 2;

    // Immediately calling backup export must force-sync and return 401
    const revokedRes = await backupRoute.GET(
      new NextRequest('https://app.example.com/api/settings/backup', { headers }),
    );
    assert.equal(revokedRes.status, 401);
  } finally {
    globalThis.fetch = origFetch;
    resetPinRateLimitStoreForTests();
    restoreEnv(saved);
  }
});
