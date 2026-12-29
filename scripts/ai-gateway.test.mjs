import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';
import { z } from 'zod';

register(new URL('./ts-loader.mjs', import.meta.url));

const { NextRequest } = await import('next/server');
const { createSessionToken } = await import('../src/lib/auth.ts');
const {
  resetAiRateLimitStoreForTests,
  validateSafeHttpsBaseUrl,
} = await import('../src/lib/ai-safety.ts');
const {
  callAiGateway,
  callAiGatewayJson,
  clearAiGatewayCacheForTests,
  getAiGatewayConfig,
  getAiUsageDiagnostics,
  getAiUsageSummary,
  sanitizeMessagesForModel,
  sanitizeReasoningEffortForModel,
  USAGE_TIMEOUT_MS,
} = await import('../src/lib/ai-gateway.ts');
const { buildAssistPrompt } = await import('../src/lib/ai-assist.ts');

const statusRoute = await import('../src/app/api/ai/status/route.ts');
const assistRoute = await import('../src/app/api/ai/assist/route.ts');
const interrogateRoute = await import('../src/app/api/ai/interrogate/route.ts');

const TEST_PIN = 'TestPin#554433';
const TEST_SECRET = 'fedcba9876543210fedcba9876543210fedcba9876543210';

const AI_ENV_KEYS = [
  'APP_ACCESS_PIN',
  'APP_SESSION_SECRET',
  'APP_API_TOKEN',
  'AI_API_BASE_URL',
  'AI_API_KEY',
  'AMD_RADEON_API_KEY',
  'GEMINI_API_KEY',
  'AI_MODEL_FAST',
  'AI_MODEL_REASONING',
  'AI_MODEL_LONG',
  'AI_MODEL_FALLBACKS',
  'AI_UPSTREAM_TIMEOUT_MS',
];

function snapshotEnv(keys = AI_ENV_KEYS) {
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

function clearAiEnv() {
  for (const k of [
    'AI_API_BASE_URL',
    'AI_API_KEY',
    'AMD_RADEON_API_KEY',
    'GEMINI_API_KEY',
    'AI_MODEL_FAST',
    'AI_MODEL_REASONING',
    'AI_MODEL_LONG',
    'AI_MODEL_FALLBACKS',
    'AI_UPSTREAM_TIMEOUT_MS',
  ]) {
    delete process.env[k];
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

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// ============================================================================
// a) Config parsing & key priority
// ============================================================================

test('a) getAiGatewayConfig resolves defaults, key priority, and unconfigured state', () => {
  const saved = snapshotEnv();
  clearAiEnv();
  try {
    const emptyCfg = getAiGatewayConfig();
    assert.equal(emptyCfg.configured, false);
    assert.equal(emptyCfg.baseUrl, 'https://developer.amd.com.cn/radeon/api/v1');
    assert.equal(emptyCfg.modelFast, 'DeepSeek-V4.1-Flash');
    assert.equal(emptyCfg.modelReasoning, 'DeepSeek-V4.1-Flash');
    assert.equal(emptyCfg.modelLong, 'DeepSeek-V4.1-Flash');
    assert.deepEqual(emptyCfg.fallbackModels, ['GLM-5.3-Flash', 'DeepSeek-V4-Flash']);
    assert.equal(emptyCfg.timeoutMs, 14000);
    assert.equal(emptyCfg.providerLabel, 'AMD Radeon Token Factory');

    // Fallback to GEMINI_API_KEY
    process.env.GEMINI_API_KEY = 'gem-key-fallback';
    assert.equal(getAiGatewayConfig().apiKey, 'gem-key-fallback');
    assert.equal(getAiGatewayConfig().configured, true);

    // AMD_RADEON_API_KEY overrides GEMINI_API_KEY
    process.env.AMD_RADEON_API_KEY = 'amd-key-mid';
    assert.equal(getAiGatewayConfig().apiKey, 'amd-key-mid');

    // AI_API_KEY has top priority
    process.env.AI_API_KEY = 'ai-key-primary';
    assert.equal(getAiGatewayConfig().apiKey, 'ai-key-primary');

    // Custom baseUrl & clamped timeout
    process.env.AI_API_BASE_URL = 'https://api.deepseek.com/v1/';
    process.env.AI_UPSTREAM_TIMEOUT_MS = '999999';
    const customCfg = getAiGatewayConfig();
    assert.equal(customCfg.baseUrl, 'https://api.deepseek.com/v1');
    assert.equal(customCfg.providerLabel, 'api.deepseek.com');
    assert.equal(customCfg.timeoutMs, 30000);
  } finally {
    restoreEnv(saved);
  }
});

// ============================================================================
// b) ai-safety allowlist includes developer.amd.com.cn
// ============================================================================

test('b) validateSafeHttpsBaseUrl allows developer.amd.com.cn', () => {
  const validated = validateSafeHttpsBaseUrl('https://developer.amd.com.cn/radeon/api/v1');
  assert.equal(validated, 'https://developer.amd.com.cn/radeon/api/v1');
});

// ============================================================================
// c) Fallback chain: 429 on primary -> GLM-5.3-Flash succeeds
// ============================================================================

test('c) callAiGateway falls back from primary 429 to GLM-5.3-Flash and records attempts', async () => {
  const saved = snapshotEnv();
  clearAiEnv();
  process.env.AI_API_KEY = 'test-secret-key-c';

  const seenBodies = [];
  const seenRedirects = [];

  try {
    const res = await callAiGateway({
      messages: [{ role: 'user', content: '你好' }],
      mode: 'reasoning',
      fetchImpl: async (_url, init) => {
        seenRedirects.push(init?.redirect);
        const body = JSON.parse(String(init?.body ?? '{}'));
        seenBodies.push(body);
        if (seenBodies.length === 1) {
          return jsonRes({ error: { message: 'rate limited' } }, 429);
        }
        return jsonRes({
          choices: [{ message: { content: '这是 GLM 回退回答' } }],
        });
      },
    });

    assert.equal(res.ok, true);
    assert.equal(seenBodies.length, 2);
    assert.equal(seenBodies[0].model, 'DeepSeek-V4.1-Flash');
    assert.equal(seenBodies[1].model, 'GLM-5.3-Flash');
    assert.deepEqual(seenRedirects, ['error', 'error']);
    assert.equal(res.model_used, 'GLM-5.3-Flash');
    assert.equal(res.fallback_from, 'DeepSeek-V4.1-Flash');
    assert.equal(res.text, '这是 GLM 回退回答');
    assert.equal(res.attempts.length, 2);
    assert.equal(res.attempts[0].status, 'rate_limited');
    assert.equal(res.attempts[1].status, 'ok');
  } finally {
    restoreEnv(saved);
  }
});

// ============================================================================
// d) 3-hop fallback: 429 -> TimeoutError -> DeepSeek-V4-Flash succeeds
// ============================================================================

test('d) callAiGateway executes 3-step fallback: 429 -> timeout -> DeepSeek-V4-Flash', async () => {
  const saved = snapshotEnv();
  clearAiEnv();
  process.env.AI_API_KEY = 'test-secret-key-d';

  const seenModels = [];

  try {
    const res = await callAiGateway({
      messages: [{ role: 'user', content: '三跳测试' }],
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? '{}'));
        seenModels.push(body.model);
        if (seenModels.length === 1) {
          return jsonRes({ error: 'busy' }, 429);
        }
        if (seenModels.length === 2) {
          const timeoutErr = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
          throw timeoutErr;
        }
        return jsonRes({
          choices: [{ message: { content: [{ type: 'text', text: '第三顺位成功' }] } }],
        });
      },
    });

    assert.equal(res.ok, true);
    assert.deepEqual(seenModels, [
      'DeepSeek-V4.1-Flash',
      'GLM-5.3-Flash',
      'DeepSeek-V4-Flash',
    ]);
    assert.equal(res.model_used, 'DeepSeek-V4-Flash');
    assert.equal(res.fallback_from, 'DeepSeek-V4.1-Flash');
    assert.equal(res.text, '第三顺位成功');
    assert.deepEqual(
      res.attempts.map((a) => a.status),
      ['rate_limited', 'timeout', 'ok'],
    );
  } finally {
    restoreEnv(saved);
  }
});

// ============================================================================
// e) 5xx triggers fallback; 400 / 401 / 422 do NOT fallback
// ============================================================================

test('e) callAiGateway retries on 5xx but fails immediately on 400/401/422', async () => {
  const saved = snapshotEnv();
  clearAiEnv();
  process.env.AI_API_KEY = 'test-secret-key-e';

  try {
    // 503 triggers fallback
    let calls503 = 0;
    const res503 = await callAiGateway({
      messages: [{ role: 'user', content: '503 test' }],
      fetchImpl: async () => {
        calls503 += 1;
        if (calls503 === 1) return jsonRes({ error: 'upstream 503' }, 503);
        return jsonRes({ choices: [{ message: { content: 'ok after 503' } }] });
      },
    });
    assert.equal(res503.ok, true);
    assert.equal(calls503, 2);
    assert.equal(res503.attempts[0].status, 'server_error');

    // 400, 401, 422 must NOT retry
    for (const statusCode of [400, 401, 422]) {
      let calls = 0;
      const res4xx = await callAiGateway({
        messages: [{ role: 'user', content: `status ${statusCode}` }],
        fetchImpl: async () => {
          calls += 1;
          return jsonRes({ error: `client ${statusCode}` }, statusCode);
        },
      });
      assert.equal(res4xx.ok, false);
      assert.equal(calls, 1, `HTTP ${statusCode} must not trigger fallback retry`);
      assert.equal(res4xx.code, 'AI_UPSTREAM_ERROR');
      assert.equal(res4xx.attempts.length, 1);
      assert.equal(res4xx.attempts[0].status, 'client_error');
    }
  } finally {
    restoreEnv(saved);
  }
});

// ============================================================================
// f) Full chain failure (all 429) -> AI_RATE_LIMITED with Chinese error
// ============================================================================

test('f) callAiGateway returns AI_RATE_LIMITED with readable Chinese error when entire chain returns 429', async () => {
  const saved = snapshotEnv();
  clearAiEnv();
  process.env.AI_API_KEY = 'test-secret-key-f';

  try {
    const res = await callAiGateway({
      messages: [{ role: 'user', content: 'all 429' }],
      fetchImpl: async () => jsonRes({ error: 'too many requests' }, 429),
    });

    assert.equal(res.ok, false);
    assert.equal(res.code, 'AI_RATE_LIMITED');
    assert.match(res.error, /[\u4e00-\u9fa5]/);
    assert.equal(res.attempts.length, 3);
    assert.ok(res.attempts.every((a) => a.status === 'rate_limited'));
  } finally {
    restoreEnv(saved);
  }
});

// ============================================================================
// g) GLM capability guards & universal xhigh/max clamp
// ============================================================================

test('g) model guards rewrite developer->system for GLM-* and never output xhigh/max for any model', async () => {
  const saved = snapshotEnv();
  clearAiEnv();
  process.env.AI_API_KEY = 'test-secret-key-g';

  const inputMessages = [
    { role: 'developer', content: 'dev prompt' },
    { role: 'user', content: 'hello' },
  ];

  const glmMsgs = sanitizeMessagesForModel('GLM-5.3-Flash', inputMessages);
  assert.equal(glmMsgs.some((m) => m.role === 'developer'), false);
  assert.equal(glmMsgs[0].role, 'system');

  const dsMsgs = sanitizeMessagesForModel('DeepSeek-V4.1-Flash', inputMessages);
  assert.equal(dsMsgs[0].role, 'developer');

  // Reasoning effort guard assertions
  assert.equal(sanitizeReasoningEffortForModel('GLM-5.3-Flash', 'xhigh'), 'high');
  assert.equal(sanitizeReasoningEffortForModel('GLM-5.3-Flash', 'max'), 'high');
  assert.equal(sanitizeReasoningEffortForModel('GLM-5.3-Flash', 'none'), 'low');
  assert.equal(sanitizeReasoningEffortForModel('GLM-5.3-Flash', 'minimal'), 'low');
  assert.equal(sanitizeReasoningEffortForModel('GLM-5.3-Flash', 'medium'), 'medium');
  assert.equal(sanitizeReasoningEffortForModel('DeepSeek-V4.1-Flash', 'xhigh'), 'high');
  assert.equal(sanitizeReasoningEffortForModel('DeepSeek-V4.1-Flash', 'max'), 'high');
  assert.equal(sanitizeReasoningEffortForModel('DeepSeek-V4.1-Flash', 'high'), 'high');

  // End-to-end body check across fallback to GLM-5.3-Flash
  const capturedBodies = [];
  try {
    const res = await callAiGateway({
      messages: inputMessages,
      mode: 'reasoning',
      reasoningEffort: 'xhigh',
      fetchImpl: async (_url, init) => {
        const parsed = JSON.parse(String(init?.body ?? '{}'));
        capturedBodies.push(parsed);
        if (capturedBodies.length === 1) return jsonRes({}, 429);
        return jsonRes({ choices: [{ message: { content: 'ok' } }] });
      },
    });
    assert.equal(res.ok, true);
    assert.equal(capturedBodies.length, 2);

    for (const body of capturedBodies) {
      assert.notEqual(body.reasoning_effort, 'xhigh');
      assert.notEqual(body.reasoning_effort, 'max');
    }

    const glmBody = capturedBodies[1];
    assert.equal(glmBody.model, 'GLM-5.3-Flash');
    assert.equal(glmBody.messages.some((m) => m.role === 'developer'), false);
    assert.ok(['low', 'medium', 'high'].includes(glmBody.reasoning_effort));
  } finally {
    restoreEnv(saved);
  }
});

// ============================================================================
// h) fast mode omits reasoning_effort
// ============================================================================

test('h) fast mode omits reasoning_effort from request body', async () => {
  const saved = snapshotEnv();
  clearAiEnv();
  process.env.AI_API_KEY = 'test-secret-key-h';

  let capturedBody = null;
  try {
    const res = await callAiGateway({
      messages: [{ role: 'user', content: '润色一句话' }],
      mode: 'fast',
      fetchImpl: async (_url, init) => {
        capturedBody = JSON.parse(String(init?.body ?? '{}'));
        return jsonRes({ choices: [{ message: { content: '润色结果' } }] });
      },
    });
    assert.equal(res.ok, true);
    assert.equal('reasoning_effort' in capturedBody, false);
  } finally {
    restoreEnv(saved);
  }
});

// ============================================================================
// i) callAiGatewayJson strict extraction + Zod validation
// ============================================================================

test('i) callAiGatewayJson extracts JSON from fenced markdown with prose and rejects bad JSON with AI_INVALID_JSON', async () => {
  const saved = snapshotEnv();
  clearAiEnv();
  process.env.AI_API_KEY = 'test-secret-key-i';

  const schema = z.object({
    title: z.string().min(1),
    count: z.number().int(),
  });

  try {
    const okRes = await callAiGatewayJson(
      {
        messages: [{ role: 'user', content: 'give json' }],
        mode: 'fast',
        fetchImpl: async () =>
          jsonRes({
            choices: [
              {
                message: {
                  content:
                    '好的，以下是严格整理后的结果：\n```json\n{"title": "复利原则", "count": 3,}\n```\n希望对你有帮助！',
                },
              },
            ],
          }),
      },
      schema,
    );
    assert.equal(okRes.ok, true);
    assert.deepEqual(okRes.data, { title: '复利原则', count: 3 });

    const badRes = await callAiGatewayJson(
      {
        messages: [{ role: 'user', content: 'give bad json' }],
        mode: 'fast',
        fetchImpl: async () =>
          jsonRes({
            choices: [{ message: { content: '抱歉，我无法输出 JSON 格式。' } }],
          }),
      },
      schema,
    );
    assert.equal(badRes.ok, false);
    assert.equal(badRes.code, 'AI_INVALID_JSON');
    assert.match(badRes.error, /格式异常/);
    assert.ok(typeof badRes.raw === 'string');
  } finally {
    restoreEnv(saved);
  }
});

// ============================================================================
// j) getAiUsageSummary mapping, error fallback & TTL cache
// ============================================================================

test('j) getAiUsageSummary normalizes real usage fields, returns null on failure, and caches hits until cleared', async () => {
  const saved = snapshotEnv();
  clearAiEnv();
  clearAiGatewayCacheForTests();
  process.env.AI_API_KEY = 'test-secret-key-j';

  let fetchCount = 0;

  try {
    const mockFetch = async () => {
      fetchCount += 1;
      return jsonRes({
        rpm_limit: 30,
        daily_cost_limit_usd: 100,
        daily_cost_used_usd: 12.5,
        daily_cost_remaining_usd: 87.5,
        daily_reset_timezone: 'Asia/Shanghai',
        daily_reset_at: '2026-12-30T00:00:00+08:00',
        today: {
          requests: 18,
          errors: 0,
          total_tokens: 45210,
        },
      });
    };

    const now = new Date('2026-12-29T10:00:00+08:00');
    const first = await getAiUsageSummary({ fetchImpl: mockFetch, now });
    assert.equal(fetchCount, 1);
    assert.deepEqual(first, {
      remaining: 87.5,
      daily_limit: 100,
      used: 12.5,
      rpm_limit: 30,
      reset_at: '2026-12-30T00:00:00+08:00',
      today_requests: 18,
      today_tokens: 45210,
    });

    // Cached within 5 min same Beijing day -> no extra fetch
    const second = await getAiUsageSummary({
      fetchImpl: mockFetch,
      now: new Date('2026-12-29T10:02:00+08:00'),
    });
    assert.equal(fetchCount, 1);
    assert.deepEqual(second, first);

    // Clear cache -> fetches again
    clearAiGatewayCacheForTests();
    await getAiUsageSummary({ fetchImpl: mockFetch, now });
    assert.equal(fetchCount, 2);

    // Non-200 and network failure -> null
    clearAiGatewayCacheForTests();
    const errHttp = await getAiUsageSummary({
      fetchImpl: async () => jsonRes({ error: 'fail' }, 500),
      now,
    });
    assert.equal(errHttp, null);

    const errNet = await getAiUsageSummary({
      fetchImpl: async () => {
        throw new Error('network down');
      },
      now,
    });
    assert.equal(errNet, null);
  } finally {
    clearAiGatewayCacheForTests();
    restoreEnv(saved);
  }
});

// ============================================================================
// k) GET /api/ai/status auth, schema, zero key leakage & usage graceful null
// ============================================================================

test('k) GET /api/ai/status requires auth, never leaks API key, and handles usage failure gracefully', async () => {
  const saved = snapshotEnv();
  clearAiEnv();
  clearAiGatewayCacheForTests();
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  const secretKey = 'sk-super-secret-do-not-leak-999';
  process.env.AI_API_KEY = secretKey;

  const origFetch = globalThis.fetch;
  try {
    // Unauthenticated -> 401
    const unauthRes = await statusRoute.GET(
      new NextRequest('https://app.example.com/api/ai/status'),
    );
    assert.equal(unauthRes.status, 401);

    // Authenticated with working usage
    globalThis.fetch = async () =>
      jsonRes({
        rpm_limit: 20,
        daily_cost_limit_usd: 50,
        daily_cost_used_usd: 5,
        daily_cost_remaining_usd: 45,
        daily_reset_at: '2026-12-30T00:00:00+08:00',
        today: { requests: 4, total_tokens: 1200 },
      });

    const okRes = await statusRoute.GET(
      new NextRequest('https://app.example.com/api/ai/status', {
        headers: makeAuthHeaders(),
      }),
    );
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('cache-control'), 'no-store');
    const rawText = await okRes.text();
    assert.equal(rawText.includes(secretKey), false, 'Response must never leak apiKey value');
    assert.equal(rawText.includes('apiKey'), false, 'Response must not expose apiKey property');

    const body = JSON.parse(rawText);
    assert.equal(body.ok, true);
    assert.equal(body.configured, true);
    assert.equal(body.provider_label, 'AMD Radeon Token Factory');
    assert.equal(body.model_fast, 'DeepSeek-V4.1-Flash');
    assert.equal(body.model_reasoning, 'DeepSeek-V4.1-Flash');
    assert.deepEqual(body.fallback_models, ['GLM-5.3-Flash', 'DeepSeek-V4-Flash']);
    assert.equal(body.usage.remaining, 45);

    // Usage upstream failure -> still 200 with usage: null and usage_error: 'http_5xx'
    clearAiGatewayCacheForTests();
    globalThis.fetch = async () => jsonRes({ error: 'down' }, 502);
    const degradedRes = await statusRoute.GET(
      new NextRequest('https://app.example.com/api/ai/status', {
        headers: makeAuthHeaders(),
      }),
    );
    assert.equal(degradedRes.status, 200);
    const degradedBody = await degradedRes.json();
    assert.equal(degradedBody.ok, true);
    assert.equal(degradedBody.usage, null);
    assert.equal(degradedBody.usage_error, 'http_5xx');
  } finally {
    globalThis.fetch = origFetch;
    clearAiGatewayCacheForTests();
    restoreEnv(saved);
  }
});

// ============================================================================
// j2) getAiUsageDiagnostics headers, 8000ms timeout, 8 error codes & status route leakage guard
// ============================================================================

test('j2) getAiUsageDiagnostics sends Accept/User-Agent with 8000ms timeout and classifies all error codes without leaking secrets', async () => {
  const saved = snapshotEnv();
  clearAiEnv();
  clearAiGatewayCacheForTests();
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  const secretKey = 'sk-usage-diag-secret-777';
  process.env.AI_API_KEY = secretKey;

  const origFetch = globalThis.fetch;
  const origTimeout = AbortSignal.timeout;

  try {
    assert.equal(USAGE_TIMEOUT_MS, 8000);

    // 1. Verify Accept, User-Agent, redirect: 'error', and 8000ms AbortSignal.timeout
    let capturedHeaders = null;
    let capturedRedirect = null;
    let capturedSignal = null;
    const timeoutArgs = [];
    AbortSignal.timeout = (ms) => {
      timeoutArgs.push(ms);
      return origTimeout.call(AbortSignal, ms);
    };

    const okDiag = await getAiUsageDiagnostics({
      now: new Date('2026-12-29T10:00:00+08:00'),
      fetchImpl: async (_url, init) => {
        capturedHeaders = init?.headers ?? null;
        capturedRedirect = init?.redirect ?? null;
        capturedSignal = init?.signal ?? null;
        return jsonRes({
          rpm_limit: 60,
          daily_cost_limit_usd: 5,
          daily_cost_used_usd: 0.01,
          daily_cost_remaining_usd: 4.99,
          daily_reset_at: '2026-12-30T00:00:00+08:00',
          today: { requests: 1, total_tokens: 120 },
        });
      },
    });
    AbortSignal.timeout = origTimeout;

    assert.equal(okDiag.usage_error, null);
    assert.equal(okDiag.usage?.remaining, 4.99);
    assert.equal(capturedRedirect, 'error');
    assert.equal(capturedHeaders?.Accept, 'application/json');
    assert.equal(capturedHeaders?.['User-Agent'], 'CompoundOS/1.0');
    assert.equal(capturedHeaders?.Authorization, `Bearer ${secretKey}`);
    assert.ok(capturedSignal instanceof AbortSignal);
    assert.deepEqual(timeoutArgs, [8000]);

    // Cache hit preserves usage_error: null without refetching
    let hitFetchCalls = 0;
    const cachedDiag = await getAiUsageDiagnostics({
      now: new Date('2026-12-29T10:01:00+08:00'),
      fetchImpl: async () => {
        hitFetchCalls += 1;
        return jsonRes({});
      },
    });
    assert.equal(hitFetchCalls, 0);
    assert.equal(cachedDiag.usage_error, null);
    assert.equal(cachedDiag.usage?.remaining, 4.99);

    // 2. TimeoutError & AbortError -> 'timeout'
    clearAiGatewayCacheForTests();
    const timeoutDiag = await getAiUsageDiagnostics({
      fetchImpl: async () => {
        throw new DOMException('Request timed out', 'TimeoutError');
      },
    });
    assert.deepEqual(timeoutDiag, { usage: null, usage_error: 'timeout' });

    const abortDiag = await getAiUsageDiagnostics({
      fetchImpl: async () => {
        throw new DOMException('The operation was aborted', 'AbortError');
      },
    });
    assert.deepEqual(abortDiag, { usage: null, usage_error: 'timeout' });

    // 3. HTTP 401 / 403 / 404 / 429 / 502 -> exact error codes
    const statusExpectations = [
      [401, 'http_401'],
      [403, 'http_403'],
      [404, 'http_404'],
      [429, 'http_429'],
      [502, 'http_5xx'],
    ];
    for (const [status, expectedCode] of statusExpectations) {
      clearAiGatewayCacheForTests();
      const diag = await getAiUsageDiagnostics({
        fetchImpl: async () =>
          new Response(`UPSTREAM_BODY_MARKER_${status}`, { status }),
      });
      assert.deepEqual(
        diag,
        { usage: null, usage_error: expectedCode },
        `HTTP ${status} should map to ${expectedCode}`,
      );
    }

    // 4. Non-JSON text & JSON array -> 'bad_json'
    clearAiGatewayCacheForTests();
    const textDiag = await getAiUsageDiagnostics({
      fetchImpl: async () => new Response('<html>Forbidden</html>', { status: 200 }),
    });
    assert.deepEqual(textDiag, { usage: null, usage_error: 'bad_json' });

    const arrayDiag = await getAiUsageDiagnostics({
      fetchImpl: async () => jsonRes([1, 2, 3], 200),
    });
    assert.deepEqual(arrayDiag, { usage: null, usage_error: 'bad_json' });

    // 5. TypeError('fetch failed') -> 'network_error'
    clearAiGatewayCacheForTests();
    const netDiag = await getAiUsageDiagnostics({
      fetchImpl: async () => {
        throw new TypeError('fetch failed');
      },
    });
    assert.deepEqual(netDiag, { usage: null, usage_error: 'network_error' });

    // 6. GET /api/ai/status on 403 -> 200, usage=null, usage_error='http_403', zero secret/URL/body leakage
    clearAiGatewayCacheForTests();
    const upstreamLeakMarker = 'UPSTREAM_RAW_SECRET_BODY_XYZ';
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({ detail: upstreamLeakMarker, host: 'developer.amd.com.cn' }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      );
    const status403Res = await statusRoute.GET(
      new NextRequest('https://app.example.com/api/ai/status', {
        headers: makeAuthHeaders(),
      }),
    );
    assert.equal(status403Res.status, 200);
    assert.equal(status403Res.headers.get('cache-control'), 'no-store');
    const raw403Text = await status403Res.text();
    assert.equal(raw403Text.includes(secretKey), false, 'Must never leak apiKey');
    assert.equal(raw403Text.includes('developer.amd.com.cn'), false, 'Must never leak upstream host');
    assert.equal(raw403Text.includes(upstreamLeakMarker), false, 'Must never leak upstream body');
    const parsed403 = JSON.parse(raw403Text);
    assert.equal(parsed403.ok, true);
    assert.equal(parsed403.usage, null);
    assert.equal(parsed403.usage_error, 'http_403');

    // 7. GET /api/ai/status on success -> usage_error=null
    clearAiGatewayCacheForTests();
    globalThis.fetch = async () =>
      jsonRes({
        rpm_limit: 60,
        daily_cost_limit_usd: 5,
        daily_cost_used_usd: 0.01,
        daily_cost_remaining_usd: 4.99,
        daily_reset_at: '2026-12-30T00:00:00+08:00',
        today: { requests: 1, total_tokens: 80 },
      });
    const statusOkRes = await statusRoute.GET(
      new NextRequest('https://app.example.com/api/ai/status', {
        headers: makeAuthHeaders(),
      }),
    );
    assert.equal(statusOkRes.status, 200);
    const rawOkText = await statusOkRes.text();
    assert.equal(rawOkText.includes(secretKey), false);
    assert.equal(rawOkText.includes('developer.amd.com.cn'), false);
    const parsedOk = JSON.parse(rawOkText);
    assert.equal(parsedOk.usage_error, null);
    assert.equal(parsedOk.usage.remaining, 4.99);

    // 8. Unconfigured -> usage=null, usage_error=null
    clearAiEnv();
    clearAiGatewayCacheForTests();
    const uncfgRes = await statusRoute.GET(
      new NextRequest('https://app.example.com/api/ai/status', {
        headers: makeAuthHeaders(),
      }),
    );
    assert.equal(uncfgRes.status, 200);
    const parsedUncfg = await uncfgRes.json();
    assert.equal(parsedUncfg.configured, false);
    assert.equal(parsedUncfg.usage, null);
    assert.equal(parsedUncfg.usage_error, null);
  } finally {
    AbortSignal.timeout = origTimeout;
    globalThis.fetch = origFetch;
    clearAiGatewayCacheForTests();
    restoreEnv(saved);
  }
});

// ============================================================================
// l) POST /api/ai/assist auth, 4-task validation & 413 body limit
// ============================================================================

test('l) POST /api/ai/assist enforces auth, validates all 4 tasks, and rejects oversized body with 413', async () => {
  resetAiRateLimitStoreForTests();
  const saved = snapshotEnv();
  clearAiEnv();
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  process.env.AI_API_KEY = 'test-secret-key-l';

  try {
    // 1. Unauthenticated -> 401
    const unauthRes = await assistRoute.POST(
      new NextRequest('https://app.example.com/api/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: 'coding_breakdown', goal: 'hi' }),
      }),
    );
    assert.equal(unauthRes.status, 401);

    // 2. Invalid payloads for all 4 tasks -> 400 VALIDATION_ERROR
    const invalidPayloads = [
      { task: 'reading_prompts', book_title: '', progress: { mode: 'page', from_page: 0 } },
      { task: 'vault_polish', pillar: 'invalid_pillar', raw_text: '' },
      { task: 'coding_breakdown', goal: '   ' },
      { task: 'coding_debug', error_log: '' },
    ];
    for (const payload of invalidPayloads) {
      const res = await assistRoute.POST(
        new NextRequest('https://app.example.com/api/ai/assist', {
          method: 'POST',
          headers: makeAuthHeaders(),
          body: JSON.stringify(payload),
        }),
      );
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.code, 'VALIDATION_ERROR');
      assert.ok(body.details);
    }

    // 3. Oversized payload -> 413 PAYLOAD_TOO_LARGE
    const bigRes = await assistRoute.POST(
      new NextRequest('https://app.example.com/api/ai/assist', {
        method: 'POST',
        headers: makeAuthHeaders({ 'Content-Length': String(200 * 1024) }),
        body: JSON.stringify({ task: 'coding_breakdown', goal: 'x' }),
      }),
    );
    assert.equal(bigRes.status, 413);
    const bigBody = await bigRes.json();
    assert.equal(bigBody.code, 'PAYLOAD_TOO_LARGE');
  } finally {
    resetAiRateLimitStoreForTests();
    restoreEnv(saved);
  }
});

// ============================================================================
// m) POST /api/ai/assist happy path for all 4 tasks + fallback propagation
// ============================================================================

test('m) POST /api/ai/assist succeeds for all 4 tasks and propagates model_used / fallback_from', async () => {
  resetAiRateLimitStoreForTests();
  const saved = snapshotEnv();
  clearAiEnv();
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  process.env.AI_API_KEY = 'test-secret-key-m';

  const origFetch = globalThis.fetch;

  try {
    // 1. reading_prompts (simulate primary 429 -> GLM fallback)
    let readingCalls = 0;
    globalThis.fetch = async () => {
      readingCalls += 1;
      if (readingCalls === 1) return jsonRes({}, 429);
      return jsonRes({
        choices: [
          {
            message: {
              content: JSON.stringify({
                prompts: [
                  { question: '用你自己的话复述第 40–65 页的核心论点。' },
                  { question: '举一个日常反例验证这一机制何时失效。' },
                  { question: '它与你过去读过的哪本书形成了对照？' },
                ],
              }),
            },
          },
        ],
      });
    };
    const rRes = await assistRoute.POST(
      new NextRequest('https://app.example.com/api/ai/assist', {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify({
          task: 'reading_prompts',
          book_title: '掌控习惯',
          progress: { mode: 'page', from_page: 40, to_page: 65 },
          note: '身份投票很有意思',
        }),
      }),
    );
    assert.equal(rRes.status, 200);
    const rBody = await rRes.json();
    assert.equal(rBody.ok, true);
    assert.equal(rBody.task, 'reading_prompts');
    assert.equal(rBody.result.prompts.length, 3);
    assert.equal(rBody.model_used, 'GLM-5.3-Flash');
    assert.equal(rBody.fallback_from, 'DeepSeek-V4.1-Flash');

    // 2. vault_polish (fast mode -> no reasoning_effort)
    let vaultBodySent = null;
    globalThis.fetch = async (_url, init) => {
      vaultBodySent = JSON.parse(String(init?.body ?? '{}'));
      return jsonRes({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: '覆盖索引避免回表查询',
                takeaways: ['索引包含查询所需全部列时无需回表', '注意联合索引最左前缀顺序'],
                action_scenario: '排查慢查询 EXPLAIN 看到回表开销高时优先检查覆盖索引。',
                review_question: '什么条件下 B+ 树二级索引可以彻底避免回表？',
              }),
            },
          },
        ],
      });
    };
    const vRes = await assistRoute.POST(
      new NextRequest('https://app.example.com/api/ai/assist', {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify({
          task: 'vault_polish',
          pillar: 'coding',
          raw_text: '今天看索引发现把 select 列都放进联合索引可以不回表',
        }),
      }),
    );
    assert.equal(vRes.status, 200);
    const vBody = await vRes.json();
    assert.equal(vBody.ok, true);
    assert.equal('reasoning_effort' in vaultBodySent, false);
    assert.ok(vBody.result.title);
    assert.ok(vBody.result.takeaways.length >= 1);
    assert.ok(vBody.result.action_scenario);
    assert.ok(vBody.result.review_question);
    assert.equal(vBody.fallback_from, null);

    // 3. coding_breakdown
    globalThis.fetch = async () =>
      jsonRes({
        choices: [
          {
            message: {
              content: JSON.stringify({
                steps: [
                  { title: '定义缓存键与失效策略', verify: '单测覆盖命中与失效分支' },
                  { title: '接入列表请求层', verify: 'Network 面板重复切换不发请求' },
                  { title: '补充手动刷新入口', verify: '点击刷新强制拉取最新数据' },
                ],
              }),
            },
          },
        ],
      });
    const bRes = await assistRoute.POST(
      new NextRequest('https://app.example.com/api/ai/assist', {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify({
          task: 'coding_breakdown',
          goal: '给列表页增加前端缓存',
          context: 'Next.js App Router',
        }),
      }),
    );
    assert.equal(bRes.status, 200);
    const bBody = await bRes.json();
    assert.equal(bBody.ok, true);
    assert.equal(bBody.result.steps.length, 3);

    // 4. coding_debug
    globalThis.fetch = async () =>
      jsonRes({
        choices: [
          {
            message: {
              content: JSON.stringify({
                root_cause: '服务端与客户端渲染日期时区不一致导致 React Hydration Mismatch。',
                checks: [
                  '核对组件内是否直接调用 new Date().toLocaleString()',
                  '将动态时间渲染延迟到 useEffect 或统一传显式 timeZone',
                ],
              }),
            },
          },
        ],
      });
    const dRes = await assistRoute.POST(
      new NextRequest('https://app.example.com/api/ai/assist', {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify({
          task: 'coding_debug',
          error_log: 'Error: Hydration failed because the server rendered HTML did not match the client.',
        }),
      }),
    );
    assert.equal(dRes.status, 200);
    const dBody = await dRes.json();
    assert.equal(dBody.ok, true);
    assert.ok(dBody.result.root_cause.length > 0);
    assert.ok(dBody.result.checks.length >= 2 && dBody.result.checks.length <= 3);
  } finally {
    globalThis.fetch = origFetch;
    resetAiRateLimitStoreForTests();
    restoreEnv(saved);
  }
});

// ============================================================================
// n) Reading page-mode prompt anti-chapter-hallucination guard
// ============================================================================

test('n) buildAssistPrompt enforces page range without chapter hallucination in page mode, and includes chapter label in chapter mode', () => {
  const pagePrompt = buildAssistPrompt('reading_prompts', {
    book_title: '深度工作',
    progress: { mode: 'page', from_page: 40, to_page: 65 },
    note: '为什么浅层工作更容易带来虚假忙碌感？',
  });

  const combinedPageText = `${pagePrompt.system}\n${pagePrompt.user}`;
  assert.ok(combinedPageText.includes('第 40–65 页'), 'Must include exact page range');
  assert.ok(combinedPageText.includes('严禁'), 'Must contain strict anti-hallucination rule');
  assert.equal(
    combinedPageText.includes('第 261 章'),
    false,
    'Must never contain fabricated chapter example template',
  );
  assert.equal(pagePrompt.mode, 'reasoning');

  const chapterPrompt = buildAssistPrompt('reading_prompts', {
    book_title: '深度工作',
    progress: { mode: 'chapter', chapter_label: '第 2 章 深度工作是稀缺的' },
  });
  assert.ok(chapterPrompt.user.includes('第 2 章 深度工作是稀缺的'));
});

// ============================================================================
// o) POST & GET /api/ai/interrogate server gateway integration + BYOK intact
// ============================================================================

test('o) /api/ai/interrogate uses server AI gateway when AI_API_KEY is configured and x-ai-api-key is omitted', async () => {
  resetAiRateLimitStoreForTests();
  const saved = snapshotEnv();
  clearAiEnv();
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  process.env.AI_API_KEY = 'test-gateway-key-o';

  const origFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedAuth = '';
  let calls = 0;

  globalThis.fetch = async (input, init) => {
    calls += 1;
    capturedUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    capturedAuth = init?.headers?.Authorization ?? '';
    if (calls === 1) {
      return jsonRes({ error: 'busy' }, 429);
    }
    return jsonRes({
      choices: [{ message: { content: '请举一个边界条件反例说明为什么它不会死锁。' } }],
    });
  };

  try {
    // GET reports server_gemini_configured=true & ai_gateway_configured=true without leaking keys
    const getRes = await interrogateRoute.GET(
      new NextRequest('https://app.example.com/api/ai/interrogate', {
        headers: makeAuthHeaders(),
      }),
    );
    assert.equal(getRes.status, 200);
    const getText = await getRes.text();
    assert.equal(getText.includes('test-gateway-key-o'), false);
    const getBody = JSON.parse(getText);
    assert.equal(getBody.ok, true);
    assert.equal(getBody.server_gemini_configured, true);
    assert.equal(getBody.ai_gateway_configured, true);
    assert.equal(getBody.model_fast, 'DeepSeek-V4.1-Flash');
    assert.equal(getBody.model_reasoning, 'DeepSeek-V4.1-Flash');

    // POST without x-ai-api-key routes through AI gateway with fallback chain
    const postRes = await interrogateRoute.POST(
      new NextRequest('https://app.example.com/api/ai/interrogate', {
        method: 'POST',
        headers: makeAuthHeaders(),
        body: JSON.stringify({
          pillar: 'coding',
          action: 'chat',
          messages: [{ role: 'user', content: '我学会了用乐观锁防并发冲突' }],
        }),
      }),
    );
    assert.equal(postRes.status, 200);
    const postBody = await postRes.json();
    assert.equal(postBody.ok, true);
    assert.ok(capturedUrl.startsWith('https://developer.amd.com.cn/radeon/api/v1/chat/completions'));
    assert.equal(capturedAuth, 'Bearer test-gateway-key-o');
    assert.equal(postBody.model_used, 'GLM-5.3-Flash');
    assert.equal(postBody.fallback_from, 'DeepSeek-V4.1-Flash');
    assert.match(postBody.reply, /反例/);
  } finally {
    globalThis.fetch = origFetch;
    resetAiRateLimitStoreForTests();
    restoreEnv(saved);
  }
});
