import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const { buildRouteUrl, parseRouteParams } = await import('../src/lib/app-routing.ts');

const {
  checkAiRateLimit,
  resetAiRateLimitStoreForTests,
  resolveAllowedServerGeminiModel,
  validateSafeHttpsBaseUrl,
} = await import('../src/lib/ai-safety.ts');

const {
  deduplicateVocabCardsForRestore,
  deduplicateVocabQueueForRestore,
  restoreRequestSchema,
} = await import('../src/lib/backup-schema.ts');

const {
  mergeCodingCompanionState,
  sanitizeLearningLoopHttpUrl,
} = await import('../src/lib/learning-loop-sync.ts');

const {
  fetchCachedJson,
  invalidateApiCache,
  clearApiCache,
} = await import('../src/lib/client-cache.ts');

const { replayOutboxItems } = await import('../src/lib/offline-outbox.ts');
const { isAllowedPushEndpoint } = await import('../src/lib/push-server.ts');

// ============================================================================
// 1. AI SSRF Allowlist, Model Guard & Rate Limit
// ============================================================================

test('validateSafeHttpsBaseUrl blocks SSRF bypasses and only permits allowlisted HTTPS hosts', () => {
  // Valid mainstream providers
  assert.equal(
    validateSafeHttpsBaseUrl('https://api.openai.com/v1/'),
    'https://api.openai.com/v1',
  );
  assert.equal(
    validateSafeHttpsBaseUrl('https://api.deepseek.com/v1'),
    'https://api.deepseek.com/v1',
  );

  // SSRF bypass vectors previously missed by regex blocklist
  assert.equal(validateSafeHttpsBaseUrl('https://0.0.0.0/v1'), null);
  assert.equal(validateSafeHttpsBaseUrl('https://[::ffff:127.0.0.1]/v1'), null);
  assert.equal(validateSafeHttpsBaseUrl('https://100.64.0.1/v1'), null);
  assert.equal(validateSafeHttpsBaseUrl('https://[fe80::1]/v1'), null);
  assert.equal(validateSafeHttpsBaseUrl('https://evil-dns-rebind.example.com/v1'), null);
  assert.equal(validateSafeHttpsBaseUrl('https://api.openai.com:8443/v1'), null);
  assert.equal(validateSafeHttpsBaseUrl('https://user:pass@api.openai.com/v1'), null);
  assert.equal(validateSafeHttpsBaseUrl('http://api.openai.com/v1'), null);

  // Explicit operator allowlist extension via AI_ALLOWED_HOSTS
  assert.equal(
    validateSafeHttpsBaseUrl('https://llm.my-proxy.example/v1', 'llm.my-proxy.example'),
    'https://llm.my-proxy.example/v1',
  );
});

test('resolveAllowedServerGeminiModel pins unknown/expensive models back to configured default', () => {
  assert.equal(resolveAllowedServerGeminiModel('gemini-2.5-flash', 'gemini-2.5-flash'), 'gemini-2.5-flash');
  assert.equal(resolveAllowedServerGeminiModel('gemini-2.5-pro-exp-999', 'gemini-2.5-flash'), 'gemini-2.5-flash');
  assert.equal(resolveAllowedServerGeminiModel('gemini-2.0-flash-lite', 'gemini-2.5-flash'), 'gemini-2.0-flash-lite');
});

test('checkAiRateLimit enforces sliding window cap', () => {
  resetAiRateLimitStoreForTests();
  const now = 1_750_000_000_000;
  for (let i = 0; i < 30; i += 1) {
    assert.equal(checkAiRateLimit('ip-1', now + i * 1000).allowed, true);
  }
  const blocked = checkAiRateLimit('ip-1', now + 31_000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);
});

// ============================================================================
// 2. Backup Schema Allowlist, >200 app_settings Fix & Normalized Dedup
// ============================================================================

test('restoreRequestSchema supports >200 app_settings, strips unknown columns, and rejects dangerous URLs', () => {
  const manySettings = Array.from({ length: 260 }, (_, idx) => ({
    key: `fitness_dual_supp_bonus:2026-01-${String((idx % 28) + 1).padStart(2, '0')}-${idx}`,
    value: '2026-01-01T00:00:00Z',
    injected_unknown_column: 'drop-me',
  }));

  const okParsed = restoreRequestSchema.safeParse({
    dry_run: true,
    data: {
      app_settings: manySettings,
      daily_logs: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          log_date: '2026-12-27',
          pillar: 'coding',
          title: 'Test log',
          loot_summary: 'Summary',
          xp_earned: 30,
          notion_url: 'https://www.notion.so/abc123',
          extra_col: 'should_be_stripped',
        },
      ],
    },
  });
  assert.equal(okParsed.success, true);
  assert.equal(okParsed.data.data.app_settings?.length, 260);
  assert.equal('injected_unknown_column' in (okParsed.data.data.app_settings?.[0] ?? {}), false);
  assert.equal('extra_col' in (okParsed.data.data.daily_logs?.[0] ?? {}), false);

  // Reject javascript: URL in notion_url
  const xssBackup = restoreRequestSchema.safeParse({
    dry_run: false,
    data: {
      daily_logs: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          log_date: '2026-12-27',
          pillar: 'coding',
          title: 'Evil',
          loot_summary: 'Evil',
          xp_earned: 30,
          notion_url: 'javascript:alert(1)',
        },
      ],
    },
  });
  assert.equal(xssBackup.success, false);
});

test('deduplicateVocabQueueForRestore & deduplicateVocabCardsForRestore remap colliding words to existing UUIDs', () => {
  const dedupQueue = deduplicateVocabQueueForRestore(
    [
      { id: '22222222-2222-4222-8222-222222222222', word: '  Resilient ', practiced: true },
      { id: '33333333-3333-4333-8333-333333333333', word: 'compound', practiced: false },
    ],
    [{ id: '11111111-1111-4111-8111-111111111111', word: 'resilient' }],
  );
  assert.equal(dedupQueue.length, 2);
  const resilient = dedupQueue.find((r) => r.word.toLowerCase() === 'resilient');
  assert.equal(resilient?.id, '11111111-1111-4111-8111-111111111111');

  const dedupCards = deduplicateVocabCardsForRestore(
    [
      { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', deck: 'coding', word: 'Idempotent', meaning: '幂等' },
    ],
    [{ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', deck: 'coding', word: 'idempotent' }],
  );
  assert.equal(dedupCards[0]?.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
});

// ============================================================================
// 3. Learning Loop Per-URL Tombstone & URL Sanitization
// ============================================================================

test('mergeCodingCompanionState does NOT resurrect deleted milestone URL when unrelated activeTopic is edited', () => {
  const deviceA = {
    activeMode: 'project',
    activeTopic: 'Updated topic at T3',
    activeSourceUrl: 'https://docs.example.com/guide',
    notes: [],
    milestoneSourceUrls: { m1: 'https://old.example.com/m1' },
    milestoneSourceUrlUpdatedAt: { m1: '2026-12-27T08:00:00.000Z' }, // T1
    updatedAt: '2026-12-27T10:00:00.000Z', // T3 (later unrelated edit)
  };
  const deviceB = {
    activeMode: 'project',
    activeTopic: 'Older topic',
    activeSourceUrl: '',
    notes: [],
    milestoneSourceUrls: {},
    deletedMilestoneUrls: { m1: '2026-12-27T09:00:00.000Z' }, // T2 > T1
    updatedAt: '2026-12-27T09:00:00.000Z',
  };

  const merged = mergeCodingCompanionState(deviceA, deviceB);
  assert.equal(merged.state.activeTopic, 'Updated topic at T3');
  assert.equal('m1' in merged.state.milestoneSourceUrls, false);

  assert.equal(sanitizeLearningLoopHttpUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeLearningLoopHttpUrl('ht'), '');
  assert.equal(sanitizeLearningLoopHttpUrl('https://nextjs.org/docs'), 'https://nextjs.org/docs');
});

// ============================================================================
// 4. client-cache inFlightMap invalidation race fix
// ============================================================================

test('invalidateApiCache clears in-flight promises so subsequent fetch gets fresh post-mutation data', async () => {
  clearApiCache();
  const originalFetch = globalThis.fetch;
  let resolveFirstFetch;
  let callCount = 0;

  globalThis.fetch = async () => {
    callCount += 1;
    if (callCount === 1) {
      return await new Promise((resolve) => {
        resolveFirstFetch = () =>
          resolve(new Response(JSON.stringify({ ok: true, rev: 1 }), { status: 200 }));
      });
    }
    return new Response(JSON.stringify({ ok: true, rev: 2 }), { status: 200 });
  };

  try {
    const firstPromise = fetchCachedJson('/api/dashboard', { staleMs: 30_000 });
    // Mutation happens while first fetch is still in flight -> invalidateApiCache runs
    invalidateApiCache(['/api/dashboard']);

    const secondPromise = fetchCachedJson('/api/dashboard', { staleMs: 30_000 });
    const secondRes = await secondPromise;
    assert.equal(secondRes.ok, true);
    assert.equal(secondRes.data.rev, 2);

    resolveFirstFetch();
    await firstPromise;
    assert.equal(callCount, 2);
  } finally {
    globalThis.fetch = originalFetch;
    clearApiCache();
  }
});

// ============================================================================
// 5. Outbox 4xx Quarantine Reporting & Push Endpoint Allowlist
// ============================================================================

test('replayOutboxItems reports quarantined count & error message on permanent 4xx', async () => {
  const quarantined = [];
  const summary = await replayOutboxItems(
    [
      {
        id: 'q1',
        idempotencyKey: 'k1',
        url: '/api/checkout',
        method: 'POST',
        body: { bad: true },
        label: 'Bad item',
        createdAt: 1000,
        attempts: 0,
      },
    ],
    async () => new Response(JSON.stringify({ error: '日期非法' }), { status: 400 }),
    {
      onSuccess: async () => {},
      onDropPermanent: async (item, msg) => {
        quarantined.push({ id: item.id, msg });
      },
      onRetryLater: async () => {},
    },
  );
  assert.equal(summary.quarantined, 1);
  assert.equal(quarantined.length, 1);
  assert.match(quarantined[0].msg, /HTTP 400.*日期非法/);
});

test('isAllowedPushEndpoint blocks SSRF endpoints in main app /api/push/subscribe', () => {
  assert.equal(isAllowedPushEndpoint('https://web.push.apple.com/Q123'), true);
  assert.equal(isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/abc'), true);
  assert.equal(isAllowedPushEndpoint('https://evil.example.com/push'), false);
  assert.equal(isAllowedPushEndpoint('https://127.0.0.1/push'), false);
  assert.equal(isAllowedPushEndpoint('https://fcm.googleapis.com:8443/fcm/send/abc'), false);
});

// ============================================================================
// 6. Architectural Boundaries & Pure App Routing Guards
// ============================================================================

function walkTsFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTsFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

test('Architecture guard: zero files in src/app/api/** or src/lib/** import from @/components/', () => {
  const offenders = [];
  for (const sub of ['src/app/api', 'src/lib']) {
    for (const file of walkTsFiles(path.resolve(process.cwd(), sub))) {
      const content = fs.readFileSync(file, 'utf8');
      if (/from\s+['"]@\/components\//.test(content)) {
        offenders.push(path.relative(process.cwd(), file));
      }
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `Backend/lib layers must not depend on UI components: ${offenders.join(', ')}`,
  );
});

test('Accessibility guard: every dialog in src/components/** renders through ModalShell (zero hand-rolled role="dialog")', () => {
  const offenders = [];
  for (const file of walkTsFiles(path.resolve(process.cwd(), 'src/components'))) {
    if (file.endsWith('ModalShell.tsx')) continue;
    const content = fs.readFileSync(file, 'utf8');
    // Match JSX attribute role="dialog" or aria-modal= (excluding CSS selector strings like '[role="dialog"]')
    if (/(?:^|\s)role="dialog"/.test(content) || /(?:^|\s)aria-modal=/.test(content)) {
      offenders.push(path.relative(process.cwd(), file));
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `All dialogs must use ModalShell for focus trap, scroll lock, and IME-safe Escape: ${offenders.join(', ')}`,
  );
});

test('app-routing parseRouteParams & buildRouteUrl handle tabs, sub-views, vault date links, reviews focus & share target', () => {
  const defaultRoute = parseRouteParams('', '');
  assert.equal(defaultRoute.tab, 'today');
  assert.equal(defaultRoute.focusReviews, false);
  assert.equal(defaultRoute.sharePreset, null);

  const dateLink = parseRouteParams('?date=2026-12-27&view=archive', '');
  assert.equal(dateLink.tab, 'vault');
  assert.equal(dateLink.vaultView, 'archive');
  assert.equal(dateLink.date, '2026-12-27');

  const invalidDate = parseRouteParams('?date=not-a-date', '');
  assert.equal(invalidDate.tab, 'today');
  assert.equal(invalidDate.date, null);

  const shared = parseRouteParams(
    '?share_title=Article&share_text=Key+insight&share_url=https%3A%2F%2Fexample.com',
    '#review-blind-box',
  );
  assert.equal(shared.focusReviews, true);
  assert.equal(shared.sharePreset, 'Article\nKey insight\nhttps://example.com');

  assert.equal(buildRouteUrl('/', 'today', { view: 'action' }), '/');
  assert.equal(buildRouteUrl('/', 'today', { view: 'stats' }), '/?view=stats');
  assert.equal(buildRouteUrl('/', 'vault', { view: 'due' }), '/?tab=vault');
  assert.equal(
    buildRouteUrl('/', 'vault', { view: 'archive', date: '2026-12-27' }),
    '/?tab=vault&view=archive&date=2026-12-27',
  );
});
