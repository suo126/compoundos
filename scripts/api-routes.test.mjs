import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const { NextRequest } = await import('next/server');
const { createSessionToken } = await import('../src/lib/auth.ts');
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
