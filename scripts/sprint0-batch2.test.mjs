import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const { NextRequest } = await import('next/server');
const { createSessionToken } = await import('../src/lib/auth.ts');

// P0-11
const {
  canShowIcebreakerContinuation,
  resolveFocusStartAction,
} = await import('../src/lib/pomodoro-math.ts');

// P0-14 & P0-15
const {
  aggregateVocabDecksTelemetry,
  applyReviewedCardToDecksResponse,
  buildAnkiCsv,
  parseRfc4180Csv,
  parseVocabCardsRawText,
} = await import('../src/lib/vocab-utils.ts');
const { parseLabVocabJsonOrMarkdown } = await import('../src/lib/english-lab.ts');
const vocabDecksRoute = await import('../src/app/api/vocab/decks/route.ts');

// P0-17 & P0-18
const {
  BOOK_TOC_DRAFT_KEY,
  extractChapterNumberFromLabel,
  getBookIdStorageKey,
  matchChapterByProgress,
  parseBookTocInput,
  parseChineseNumeral,
  parseReadingProgressQuery,
} = await import('../src/lib/book-toc.ts');
const {
  migrateBookChapterOnRename,
  migrateBookTocOnRename,
  resolveBookChapterSnapshot,
  resolveBookTocChapters,
  suggestNextChapterLabel,
} = await import('../src/lib/reading-domain.ts');

// P0-19
const {
  aggregateMuscleLoadByDateWindow,
  validateWorkoutWeightInput,
} = await import('../src/lib/fitness-meta.ts');
const fitnessOverviewRoute = await import('../src/app/api/fitness/overview/route.ts');

const ROOT = process.cwd();
const TEST_PIN = 'Batch2Pin#987654';
const TEST_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef';
const MOCK_SUPABASE_URL = 'https://mock-batch2.supabase.co';
const MOCK_SERVICE_KEY = 'mock-service-role-key-batch2-0123456789';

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
// P0-11: Pomodoro Conflict Guard & Sync-Error PendingSettlement Protection
// ============================================================================

test('P0-11: resolveFocusStartAction detects running/paused pillar conflicts and blocks overwriting unsynced settlements', () => {
  const idleState = {
    status: 'idle',
    pillar: 'english',
    pendingSettlement: null,
    syncError: null,
  };
  assert.equal(resolveFocusStartAction(idleState, 'reading'), 'start_now');

  const runningEnglish = {
    status: 'running',
    pillar: 'english',
    pendingSettlement: null,
    syncError: null,
  };
  assert.equal(
    resolveFocusStartAction(runningEnglish, 'reading'),
    'conflict_active_pillar',
  );
  assert.equal(
    resolveFocusStartAction(runningEnglish, 'english'),
    'same_pillar_active',
  );

  const pausedCoding = {
    status: 'paused',
    pillar: 'coding',
    pendingSettlement: null,
    syncError: null,
  };
  assert.equal(
    resolveFocusStartAction(pausedCoding, 'fitness'),
    'conflict_active_pillar',
  );
  assert.equal(
    resolveFocusStartAction(pausedCoding, 'coding'),
    'same_pillar_active',
  );

  // Completed with unsynced pendingSettlement or syncError MUST block any start overwrite
  const failedCompleted = {
    status: 'completed',
    pillar: 'english',
    pendingSettlement: {
      pillar: 'english',
      durationMinutes: 2,
      startedAt: '2026-12-28T08:00:00.000Z',
      endedAt: '2026-12-28T08:02:00.000Z',
      idempotencyKey: 'pomodoro-test-1',
    },
    syncError: '服务器响应异常 (HTTP 500)',
  };
  assert.equal(
    resolveFocusStartAction(failedCompleted, 'english'),
    'blocked_unsynced_settlement',
  );
  assert.equal(
    resolveFocusStartAction(failedCompleted, 'reading'),
    'blocked_unsynced_settlement',
  );

  // Synced completed state allows starting a new session
  const syncedCompleted = {
    status: 'completed',
    pillar: 'english',
    pendingSettlement: null,
    syncError: null,
  };
  assert.equal(resolveFocusStartAction(syncedCompleted, 'english'), 'start_now');
});

test('P0-11: canShowIcebreakerContinuation hides continuation CTA whenever sync failed or settlement is pending', () => {
  const pendingSettlement = {
    pillar: 'english',
    durationMinutes: 2,
    startedAt: '2026-12-28T08:00:00.000Z',
    endedAt: '2026-12-28T08:02:00.000Z',
    idempotencyKey: 'pomodoro-test-2',
  };

  const baseState = {
    status: 'completed',
    pillar: 'english',
    durationMinutes: 2,
    remainingSeconds: 0,
    startedAtMs: null,
    endAtMs: null,
    pendingSettlement: null,
    syncError: null,
  };

  // Synced 2m icebreaker -> allow continuation
  assert.equal(
    canShowIcebreakerContinuation({
      state: baseState,
      settling: false,
      syncError: null,
      isSynced: true,
      settledMinutes: 2,
      pillarDefaultMinutes: 25,
    }),
    true,
  );

  // Sync error -> MUST hide continuation CTA so user only clicks retry sync
  assert.equal(
    canShowIcebreakerContinuation({
      state: {
        ...baseState,
        pendingSettlement,
        syncError: '网络异常，未能写入数据库',
      },
      settling: false,
      syncError: '网络异常，未能写入数据库',
      isSynced: false,
      settledMinutes: 2,
      pillarDefaultMinutes: 25,
    }),
    false,
  );

  // Pending settlement even without explicit syncError -> MUST hide continuation
  assert.equal(
    canShowIcebreakerContinuation({
      state: { ...baseState, pendingSettlement },
      settling: false,
      syncError: null,
      isSynced: true,
      settledMinutes: 2,
      pillarDefaultMinutes: 25,
    }),
    false,
  );

  // Still syncing -> hide continuation
  assert.equal(
    canShowIcebreakerContinuation({
      state: baseState,
      settling: true,
      syncError: null,
      isSynced: false,
      settledMinutes: 2,
      pillarDefaultMinutes: 25,
    }),
    false,
  );

  // Normal 25m session -> not an icebreaker
  assert.equal(
    canShowIcebreakerContinuation({
      state: { ...baseState, durationMinutes: 25 },
      settling: false,
      syncError: null,
      isSynced: true,
      settledMinutes: 25,
      pillarDefaultMinutes: 25,
    }),
    false,
  );
});

test('P0-11: structural guards enforce conflict resolution before tab switch and protect pendingSettlement', () => {
  const appShell = readSource('src/components/AppShell.tsx');
  const timerModal = readSource('src/components/PomodoroTimer.tsx');
  const store = readSource('src/lib/pomodoro-store.ts');

  const resolutionIdx = appShell.indexOf('resolveFocusStartAction(');
  const conflictIdx = appShell.indexOf("resolution === 'conflict_active_pillar'");
  assert.ok(resolutionIdx !== -1, 'AppShell must call resolveFocusStartAction');
  assert.ok(
    conflictIdx > resolutionIdx,
    'AppShell must branch on conflict_active_pillar after resolveFocusStartAction',
  );
  assert.ok(
    appShell.includes('pendingFocusSwitch') &&
      appShell.includes('onConfirmSwitchTarget={handleConfirmFocusSwitch}'),
    'AppShell must wire pendingFocusSwitch into PomodoroTimer',
  );

  assert.ok(
    timerModal.includes('暂停并切换'),
    'PomodoroTimer must offer explicit 暂停并切换 action on pillar conflict',
  );
  assert.ok(
    timerModal.includes('canShowIcebreakerContinuation('),
    'PomodoroTimer must gate 顺势续接 via canShowIcebreakerContinuation',
  );
  assert.ok(
    timerModal.includes('重试同步'),
    'PomodoroTimer must surface 重试同步 on sync error',
  );
  assert.ok(
    store.includes("current.status === 'completed'") &&
      store.includes('current.pendingSettlement'),
    'pomodoro-store start() must refuse to overwrite unsynced completed pendingSettlement',
  );
});

// ============================================================================
// P0-14: Vocab >1000 Truncation — Exact 5-Stage Telemetry & On-Demand Deck Queue
// ============================================================================

test('P0-14: aggregateVocabDecksTelemetry & applyReviewedCardToDecksResponse preserve exact 5-stage counts beyond 1000 cards', () => {
  const today = '2026-12-28';
  const cards = [];

  // 1000 due stage-0 CET-4 cards
  for (let i = 0; i < 1000; i += 1) {
    cards.push({
      id: `cet4-due-${i}`,
      deck: 'cet4',
      word: `word${i}`,
      phonetic: null,
      meaning: `释义${i}`,
      example: null,
      stage: 0,
      next_review_date: '2026-12-28',
      created_at: '2026-12-01T00:00:00Z',
    });
  }
  // 190 mastered stage-4+ CET-4 cards
  for (let i = 0; i < 190; i += 1) {
    cards.push({
      id: `cet4-mastered-${i}`,
      deck: 'cet4',
      word: `mastered${i}`,
      phonetic: null,
      meaning: `已掌握${i}`,
      example: null,
      stage: i % 2 === 0 ? 4 : 6,
      next_review_date: '2027-01-20',
      created_at: '2026-11-01T00:00:00Z',
    });
  }
  // 10 non-due stage-1 coding cards
  for (let i = 0; i < 10; i += 1) {
    cards.push({
      id: `coding-${i}`,
      deck: 'coding',
      word: `idempotent${i}`,
      phonetic: null,
      meaning: `幂等${i}`,
      example: null,
      stage: 1,
      next_review_date: '2027-01-05',
      created_at: '2026-12-20T00:00:00Z',
    });
  }

  const agg = aggregateVocabDecksTelemetry(cards, today);
  assert.equal(agg.total_count, 1200);
  assert.equal(agg.due_count, 1000);
  assert.equal(agg.mastered_count, 190);
  assert.deepEqual(agg.stage_counts, { 0: 1000, 1: 10, 2: 0, 3: 0, 4: 190 });
  assert.deepEqual(agg.stage_due_counts, { 0: 1000, 1: 0, 2: 0, 3: 0, 4: 0 });
  assert.equal(agg.deck_stats.coding.total, 10);
  assert.equal(agg.deck_stats.coding.due, 0);

  // Simulate a truncated client response (only 500 cards in payload) and review 1 card
  const truncatedResp = {
    ok: true,
    today,
    decks: agg.decks,
    deck_stats: agg.deck_stats,
    stage_counts: agg.stage_counts,
    stage_due_counts: agg.stage_due_counts,
    cards_truncated: true,
    cards: cards.slice(0, 500),
    due_count: agg.due_count,
    total_count: agg.total_count,
    mastered_count: agg.mastered_count,
    filtered_count: 1200,
  };

  const reviewedCard = {
    ...cards[0],
    stage: 1,
    next_review_date: '2026-12-29',
  };
  const updated = applyReviewedCardToDecksResponse(truncatedResp, reviewedCard);
  assert.equal(updated.total_count, 1200, 'total_count must NOT collapse to 500');
  assert.equal(updated.due_count, 999);
  assert.equal(updated.mastered_count, 190);
  assert.deepEqual(updated.stage_counts, { 0: 999, 1: 11, 2: 0, 3: 0, 4: 190 });
  assert.deepEqual(updated.stage_due_counts, { 0: 999, 1: 0, 2: 0, 3: 0, 4: 0 });
});

test('P0-14: GET /api/vocab/decks returns exact 5-stage counts for 1200 rows and serves ?deck=coding on demand', async () => {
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

  const allRows = [];
  for (let i = 0; i < 1000; i += 1) {
    allRows.push({
      id: `due-${i}`,
      deck: 'cet4',
      word: `dueword${i}`,
      phonetic: null,
      meaning: `待刷${i}`,
      example: null,
      stage: 0,
      next_review_date: '2020-01-01',
      created_at: '2026-12-01T00:00:00Z',
    });
  }
  for (let i = 0; i < 190; i += 1) {
    allRows.push({
      id: `s4-${i}`,
      deck: 'cet4',
      word: `s4word${i}`,
      phonetic: null,
      meaning: `已掌握${i}`,
      example: null,
      stage: 4,
      next_review_date: '2099-01-01',
      created_at: '2026-11-01T00:00:00Z',
    });
  }
  for (let i = 0; i < 10; i += 1) {
    allRows.push({
      id: `coding-${i}`,
      deck: 'coding',
      word: `closure${i}`,
      phonetic: null,
      meaning: `闭包${i}`,
      example: null,
      stage: 2,
      next_review_date: '2099-01-01',
      created_at: '2026-12-10T00:00:00Z',
    });
  }

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/rest/v1/app_settings')) {
      return jsonRes([]);
    }
    if (url.includes('/rest/v1/vocab_cards')) {
      const parsedUrl = new URL(url);
      const offsetParam = parsedUrl.searchParams.get('offset');
      const limitParam = parsedUrl.searchParams.get('limit');
      let from = 0;
      let to = allRows.length - 1;
      if (offsetParam !== null || limitParam !== null) {
        from = Number(offsetParam ?? 0);
        const lim = Number(limitParam ?? allRows.length);
        to = from + lim - 1;
      } else {
        const headers = new Headers(
          init?.headers ?? (input instanceof Request ? input.headers : undefined),
        );
        const rangeHeader = headers.get('range') || headers.get('Range');
        const match = rangeHeader?.match(/(\d+)-(\d+)/);
        if (match) {
          from = Number(match[1]);
          to = Number(match[2]);
        }
      }
      return jsonRes(allRows.slice(from, to + 1));
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  try {
    // 1) Default overview request: truncated cards slice (500), but EXACT 5-stage counts over all 1200 rows
    const reqAll = new NextRequest('https://app.example.com/api/vocab/decks', {
      headers: makeAuthHeaders(),
    });
    const resAll = await vocabDecksRoute.GET(reqAll);
    assert.equal(resAll.status, 200);
    const dataAll = await resAll.json();
    assert.equal(dataAll.total_count, 1200);
    assert.equal(dataAll.mastered_count, 190);
    assert.equal(dataAll.stage_counts[0], 1000);
    assert.equal(dataAll.stage_counts[2], 10);
    assert.equal(dataAll.stage_counts[4], 190);
    assert.equal(dataAll.cards_truncated, true);
    assert.equal(dataAll.cards.length, 500);

    // 2) On-demand ?deck=coding fetch returns all 10 non-due coding cards (never empty!)
    const reqCoding = new NextRequest(
      'https://app.example.com/api/vocab/decks?deck=coding&limit=500',
      { headers: makeAuthHeaders() },
    );
    const resCoding = await vocabDecksRoute.GET(reqCoding);
    assert.equal(resCoding.status, 200);
    const dataCoding = await resCoding.json();
    assert.equal(dataCoding.cards.length, 10);
    assert.equal(dataCoding.filtered_count, 10);
    assert.equal(dataCoding.cards_truncated, false);
    assert.ok(dataCoding.cards.every((c) => c.deck === 'coding'));

    // 3) Stage filter ?stage=4 returns all 190 S4+ mastered cards
    const reqS4 = new NextRequest(
      'https://app.example.com/api/vocab/decks?deck=all&stage=4&limit=500',
      { headers: makeAuthHeaders() },
    );
    const resS4 = await vocabDecksRoute.GET(reqS4);
    assert.equal(resS4.status, 200);
    const dataS4 = await resS4.json();
    assert.equal(dataS4.cards.length, 190);
    assert.equal(dataS4.filtered_count, 190);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

test('P0-14: client cache no longer hardcodes limit=1000 and EnglishTab fetches decks on demand', () => {
  const clientCache = readSource('src/lib/client-cache.ts');
  const englishTab = readSource('src/components/tabs/EnglishTab.tsx');

  assert.equal(
    clientCache.includes('limit=1000'),
    false,
    'API_CACHE_KEYS.vocabDecksAll must not hardcode limit=1000',
  );
  assert.ok(
    englishTab.includes('decksData?.stage_counts') &&
      englishTab.includes('decksData?.cards_truncated') &&
      englishTab.includes('applyReviewedCardToDecksResponse('),
    'EnglishTab must consume server stage_counts, cards_truncated, and delta-based review updates',
  );
  assert.ok(
    englishTab.includes('/api/vocab/decks?'),
    'EnglishTab must fetch ?deck=<key> queues on demand',
  );
});

// ============================================================================
// P0-15: RFC 4180 CSV State Machine, Lossless Anki Round-Trip & Multi-Format Parsing
// ============================================================================

test('P0-15: parseRfc4180Csv parses multi-line quoted fields and escaped quotes accurately', () => {
  const csv = [
    'Front,Back,Tags',
    '"mitigate\n/ˈmɪtɪɡeɪt/","v. 缓解, 减轻\n\n例句: We ""mitigate"" risk carefully.",compoundos::cet4',
    '"resilience","n. 韧性，恢复力",compoundos::daily',
  ].join('\r\n');

  const rows = parseRfc4180Csv(csv);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], ['Front', 'Back', 'Tags']);
  assert.equal(rows[1][0], 'mitigate\n/ˈmɪtɪɡeɪt/');
  assert.equal(
    rows[1][1],
    'v. 缓解, 减轻\n\n例句: We "mitigate" risk carefully.',
  );
  assert.equal(rows[1][2], 'compoundos::cet4');
});

test('P0-15: buildAnkiCsv -> parseVocabCardsRawText achieves lossless round-trip without shattering', () => {
  const sourceCards = [
    {
      id: '1',
      deck: 'cet4',
      word: 'mitigate',
      phonetic: '/ˈmɪtɪɡeɪt/',
      meaning: 'v. 缓解, 减轻；缓和',
      example: 'We should mitigate operational risks, step by step.',
      stage: 1,
      next_review_date: '2026-12-29',
      created_at: '2026-12-28T00:00:00Z',
    },
    {
      id: '2',
      deck: 'coding',
      word: 'idempotent',
      phonetic: '/ˌaɪdɛmˈpoʊtənt/',
      meaning: 'adj. 幂等的（重复执行结果不变）',
      example: 'PUT requests should be idempotent.',
      stage: 2,
      next_review_date: '2026-12-30',
      created_at: '2026-12-28T00:00:00Z',
    },
  ];

  const ankiCsv = buildAnkiCsv(sourceCards);
  const reparsed = parseVocabCardsRawText(ankiCsv, 'cet4');

  assert.equal(reparsed.length, 2, 'Anki round-trip must return exact 2 cards without shattering');
  assert.equal(reparsed[0].word, 'mitigate');
  assert.equal(reparsed[0].phonetic, '/ˈmɪtɪɡeɪt/');
  assert.equal(reparsed[0].meaning, 'v. 缓解, 减轻；缓和');
  assert.equal(
    reparsed[0].example,
    'We should mitigate operational risks, step by step.',
  );
  assert.equal(reparsed[1].word, 'idempotent');
  assert.equal(reparsed[1].phonetic, '/ˌaɪdɛmˈpoʊtənt/');
  assert.equal(reparsed[1].meaning, 'adj. 幂等的（重复执行结果不变）');
  assert.equal(reparsed[1].example, 'PUT requests should be idempotent.');
});

test('P0-15: parseVocabCardsRawText handles commas in meanings, Chinese commas, 3-part pipes, phrase lists, and single-object JSON', () => {
  // 1) Dash with comma inside meaning
  const dashComma = parseVocabCardsRawText('mitigate - v. 缓解, 减轻', 'cet4');
  assert.equal(dashComma.length, 1);
  assert.equal(dashComma[0].word, 'mitigate');
  assert.equal(dashComma[0].meaning, 'v. 缓解, 减轻');

  // 2) Numbered space + CJK with Chinese comma
  const numberedCjk = parseVocabCardsRawText('1. bolster 加强，支撑', 'cet4');
  assert.equal(numberedCjk.length, 1);
  assert.equal(numberedCjk[0].word, 'bolster');
  assert.equal(numberedCjk[0].meaning, '加强，支撑');

  // 3) Single pipe & double pipe 3 segments
  const pipe3 = parseVocabCardsRawText(
    [
      'resilience | 韧性 | She showed great resilience.',
      'leverage || 杠杆，撬动 || Compounding gives you leverage.',
    ].join('\n'),
    'daily',
  );
  assert.equal(pipe3.length, 2);
  assert.equal(pipe3[0].word, 'resilience');
  assert.equal(pipe3[0].meaning, '韧性');
  assert.equal(pipe3[0].example, 'She showed great resilience.');
  assert.equal(pipe3[1].word, 'leverage');
  assert.equal(pipe3[1].meaning, '杠杆，撬动');
  assert.equal(pipe3[1].example, 'Compounding gives you leverage.');

  // 4) Comma-separated bare English phrase list
  const phrases = parseVocabCardsRawText(
    'take for granted, play it by ear, break the ice',
    'tweet',
  );
  assert.equal(phrases.length, 3);
  assert.deepEqual(
    phrases.map((c) => c.word),
    ['take for granted', 'play it by ear', 'break the ice'],
  );
  assert.ok(phrases.every((c) => !c.meaning));

  // 5) Single-object JSON (both bulk importer and English Lab parser)
  const singleJson = JSON.stringify({
    word: 'ephemeral',
    phonetic: '/ɪˈfemərəl/',
    meaning: '短暂的，转瞬即逝的',
    example: 'Fame is ephemeral.',
  });
  const parsedSingle = parseVocabCardsRawText(singleJson, 'cet4');
  assert.equal(parsedSingle.length, 1);
  assert.equal(parsedSingle[0].word, 'ephemeral');
  assert.equal(parsedSingle[0].meaning, '短暂的，转瞬即逝的');

  const parsedLabSingle = parseLabVocabJsonOrMarkdown(singleJson, 'cet4');
  assert.ok(Array.isArray(parsedLabSingle));
  assert.equal(parsedLabSingle.length, 1);
  assert.equal(parsedLabSingle[0].word, 'ephemeral');
});

// ============================================================================
// P0-17: Book-ID Indexing, Rename Migration & Empty Bookshelf Draft Preservation
// ============================================================================

test('P0-17: renaming a book migrates TOC and chapter snapshot to book.id key without orphaning data', () => {
  const bookId = 'book-uuid-99';
  const oldBook = { id: bookId, title: '影响力' };
  const renamedBook = { id: bookId, title: '影响力（经典修订版）' };

  const chapters = parseBookTocInput(
    [
      '第一章 影响力的武器 p.1-30 | 固定行为模式',
      '第二章 互惠 p.31-65 | 互惠原理、拒绝-退让',
      '第三章 承诺和一致 p.66-110 | 登门槛效应',
    ].join('\n'),
  );
  assert.equal(chapters.length, 3);

  // Legacy title-indexed TOC + chapter snapshot
  const legacyTocMap = { 影响力: chapters };
  const legacyMetaMap = { 影响力: { updatedAt: '2026-12-20T00:00:00Z' } };
  const legacyChapterMap = {
    影响力: {
      book_title: '影响力',
      chapter: '第二章 互惠',
      summary: '互惠原理很强大',
      updated_at: '2026-12-25T10:00:00Z',
    },
  };

  // Before rename, fallback resolver reads legacy key
  assert.equal(resolveBookTocChapters(legacyTocMap, oldBook).length, 3);
  assert.equal(
    resolveBookChapterSnapshot(legacyChapterMap, oldBook)?.chapter,
    '第二章 互惠',
  );

  // Rename migration moves both TOC and chapter snapshot to id:<bookId> and retires old title key
  const migratedToc = migrateBookTocOnRename(legacyTocMap, legacyMetaMap, {
    bookId,
    oldTitle: oldBook.title,
    newTitle: renamedBook.title,
    nowIso: '2026-12-28T09:00:00Z',
  });
  assert.equal(migratedToc.migrated, true);
  assert.equal(migratedToc.toc[getBookIdStorageKey(bookId)].length, 3);
  assert.equal('影响力' in migratedToc.toc, false);
  assert.equal(migratedToc.meta['影响力']?.deleted, true);
  assert.equal(resolveBookTocChapters(migratedToc.toc, renamedBook).length, 3);

  const migratedChap = migrateBookChapterOnRename(legacyChapterMap, {
    bookId,
    oldTitle: oldBook.title,
    newTitle: renamedBook.title,
  });
  assert.equal(migratedChap.migrated, true);
  assert.equal('影响力' in migratedChap.chapters, false);
  const resolvedSnap = resolveBookChapterSnapshot(
    migratedChap.chapters,
    renamedBook,
  );
  assert.equal(resolvedSnap?.chapter, '第二章 互惠');
  assert.equal(resolvedSnap?.book_title, '影响力（经典修订版）');
});

test('P0-17: ReadingTab preserves __draft__ TOC text when bookshelf and book title are empty', () => {
  assert.equal(BOOK_TOC_DRAFT_KEY, '__draft__');
  const readingTab = readSource('src/components/tabs/ReadingTab.tsx');

  assert.ok(
    readingTab.includes('const tocDraftSlotKey = activeBookStorageKey || BOOK_TOC_DRAFT_KEY;'),
    'ReadingTab must fall back to BOOK_TOC_DRAFT_KEY (__draft__) when no book/title is set',
  );
  assert.equal(
    readingTab.includes("if (!activeBookKey) return '';"),
    false,
    'ReadingTab must NOT swallow inline TOC input by returning empty string when book title is empty',
  );
  assert.ok(
    readingTab.includes('migrateBookTocKey(') &&
      readingTab.includes('migrateBookChapterOnRename('),
    'ReadingTab must migrate TOC and chapter keys on book rename',
  );
});

// ============================================================================
// P0-18: Chinese Numeral Chapters, Last-Chapter Page Bounds, No-Fallback Miss & +1 Chapter
// ============================================================================

test('P0-18: parseChineseNumeral & extractChapterNumberFromLabel parse Chinese and Arabic chapters', () => {
  assert.equal(parseChineseNumeral('一'), 1);
  assert.equal(parseChineseNumeral('四'), 4);
  assert.equal(parseChineseNumeral('十'), 10);
  assert.equal(parseChineseNumeral('十二'), 12);
  assert.equal(parseChineseNumeral('二十三'), 23);
  assert.equal(parseChineseNumeral('一百零五'), 105);
  assert.equal(parseChineseNumeral('两百'), 200);
  assert.equal(parseChineseNumeral('18'), 18);
  assert.equal(parseChineseNumeral('零'), null);
  assert.equal(parseChineseNumeral('abc'), null);

  assert.equal(extractChapterNumberFromLabel('第一章 序幕'), 1);
  assert.equal(extractChapterNumberFromLabel('第四章'), 4);
  assert.equal(extractChapterNumberFromLabel('第十二章 复利'), 12);
  assert.equal(extractChapterNumberFromLabel('Ch 7'), 7);
});

test('P0-18: matchChapterByProgress matches Chinese chapters, last chapter without endPage, and returns [] on miss', () => {
  const toc = parseBookTocInput(
    [
      '第一章 复利的惊人力量 p.1-40 | 复利、潜能平台期',
      '第二章 习惯塑造身份 p.41-119 | 身份投票',
      '第三章 终局飞轮 p.120 | 飞轮效应',
    ].join('\n'),
  );
  assert.equal(toc.length, 3);
  assert.equal(toc[2].startPage, 120);
  assert.equal(toc[2].endPage, null);

  // Chinese numeral progress query matches Chinese chapter
  assert.equal(parseReadingProgressQuery('第一章').chapterNumber, 1);
  assert.equal(parseReadingProgressQuery('第二章').chapterNumber, 2);
  const hitCh2 = matchChapterByProgress(toc, '第二章');
  assert.equal(hitCh2.length, 1);
  assert.equal(hitCh2[0].title, '习惯塑造身份');

  // Cross-match Arabic query against Chinese TOC entry
  const hitArabic = matchChapterByProgress(toc, '第 2 章');
  assert.equal(hitArabic.length, 1);
  assert.equal(hitArabic[0].title, '习惯塑造身份');

  // Last chapter without endPage matches p.200 using totalPages or Infinity
  const hitLastDefault = matchChapterByProgress(toc, 'p.200');
  assert.equal(hitLastDefault.length, 1);
  assert.equal(hitLastDefault[0].title, '终局飞轮');

  const hitLastBounded = matchChapterByProgress(toc, 'p.200', { totalPages: 280 });
  assert.equal(hitLastBounded.length, 1);
  assert.equal(hitLastBounded[0].title, '终局飞轮');

  // Exceeding totalPages upper bound returns [] (no false match)
  const missBeyondBook = matchChapterByProgress(toc, 'p.320', { totalPages: 280 });
  assert.equal(missBeyondBook.length, 0);

  // Non-existent chapter returns []
  assert.equal(matchChapterByProgress(toc, '第九章').length, 0);
});

test('P0-18: suggestNextChapterLabel advances Chinese numerals instead of regressing to 第 1 章', () => {
  assert.equal(suggestNextChapterLabel('第四章'), '第 5 章');
  assert.equal(suggestNextChapterLabel('第十二章 复利效应'), '第 13 章');
  assert.equal(suggestNextChapterLabel('第二十三节'), '第 24 节');
  assert.equal(suggestNextChapterLabel('第 3 章 承诺与一致'), '第 4 章');
  assert.equal(suggestNextChapterLabel('Ch 2'), 'Ch 3');
  assert.equal(suggestNextChapterLabel(''), '第 1 章');
});

test('P0-18: ReadingTab never falls back to old chapter when explicit progressInput misses TOC', () => {
  const readingTab = readSource('src/components/tabs/ReadingTab.tsx');
  assert.ok(
    readingTab.includes('if (hasProgressInput)') &&
      readingTab.includes('return matchChapterByProgress(activeBookToc, parsedProgress, matchOptions);'),
    'ReadingTab must return matchChapterByProgress directly without falling back when progressInput is non-empty',
  );
  assert.ok(
    readingTab.includes('progressInputMissedToc') &&
      readingTab.includes('不会回退旧章节'),
    'ReadingTab must display explicit miss warning when progressInput misses TOC',
  );
});

// ============================================================================
// P0-19: Full-Log 7d/14d Muscle Load Aggregation & Empty Weight Guard
// ============================================================================

test('P0-19: aggregateMuscleLoadByDateWindow counts all 36 sets across 7 days without 30-row truncation', () => {
  const logs = [];
  // 30 newer logs (back/legs/shoulders) on 2026-12-25..28
  for (let i = 0; i < 30; i += 1) {
    logs.push({
      id: `recent-${i}`,
      log_date: i < 10 ? '2026-12-28' : i < 20 ? '2026-12-27' : '2026-12-25',
      split_type: i < 10 ? 'back' : i < 20 ? 'legs' : 'shoulders_arms',
      exercise_name: i < 10 ? '高位下拉' : i < 20 ? '杠铃深蹲' : '哑铃侧平举',
      weight_kg: 60,
      reps: 10,
      sets: 1,
      is_pr: false,
      notes: null,
      created_at: `2026-12-28T0${i % 10}:00:00Z`,
    });
  }
  // 6 older chest sets still within 7-day window (2026-12-23) that slice(0, 30) would drop
  for (let i = 0; i < 6; i += 1) {
    logs.push({
      id: `chest-${i}`,
      log_date: '2026-12-23',
      split_type: 'chest',
      exercise_name: '平板卧推',
      weight_kg: 80,
      reps: 8,
      sets: 1,
      is_pr: false,
      notes: null,
      created_at: `2026-12-23T0${i}:00:00Z`,
    });
  }
  // 4 sets from 10 days ago (outside 7d, inside 14d)
  for (let i = 0; i < 4; i += 1) {
    logs.push({
      id: `old14-${i}`,
      log_date: '2026-12-18',
      split_type: 'chest',
      exercise_name: '平板卧推',
      weight_kg: 77.5,
      reps: 8,
      sets: 1,
      is_pr: false,
      notes: null,
      created_at: `2026-12-18T0${i}:00:00Z`,
    });
  }

  const load7d = aggregateMuscleLoadByDateWindow(logs, '2026-12-22', '2026-12-28');
  assert.equal(load7d.total_sets, 36);
  assert.equal(load7d.sets_by_group.chest, 6);
  assert.equal(load7d.sets_by_group.back, 10);
  assert.equal(load7d.sets_by_group.legs, 10);
  assert.equal(load7d.sets_by_group.shoulders, 10);

  const load14d = aggregateMuscleLoadByDateWindow(logs, '2026-12-15', '2026-12-28');
  assert.equal(load14d.total_sets, 40);
  assert.equal(load14d.sets_by_group.chest, 10);
});

test('P0-19: GET /api/fitness/overview returns exact muscle_load_7d & muscle_load_14d even when >30 logs exist in 7 days', async () => {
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

  // Compute SGT dates relative to current clock so route's getTodayDateString matches cleanly
  const todaySgt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Singapore',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

  const shiftDays = (iso, delta) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
  };

  const day0 = todaySgt;
  const day2 = shiftDays(todaySgt, -2);
  const day5 = shiftDays(todaySgt, -5);
  const day10 = shiftDays(todaySgt, -10);

  const mockWorkoutRows = [];
  for (let i = 0; i < 30; i += 1) {
    mockWorkoutRows.push({
      id: `w-recent-${i}`,
      log_date: i < 15 ? day0 : day2,
      split_type: i < 15 ? 'back' : 'legs',
      exercise_name: i < 15 ? '高位下拉' : '杠铃深蹲',
      weight_kg: 70,
      reps: 8,
      sets: 1,
      is_pr: false,
      notes: null,
      created_at: `${i < 15 ? day0 : day2}T09:${String(i).padStart(2, '0')}:00Z`,
    });
  }
  // 6 chest sets 5 days ago (beyond index 30 in desc order!)
  for (let i = 0; i < 6; i += 1) {
    mockWorkoutRows.push({
      id: `w-chest-${i}`,
      log_date: day5,
      split_type: 'chest',
      exercise_name: '平板卧推',
      weight_kg: 80,
      reps: 6,
      sets: 1,
      is_pr: false,
      notes: null,
      created_at: `${day5}T08:0${i}:00Z`,
    });
  }
  // 5 arm sets 10 days ago (inside 14d, outside 7d)
  for (let i = 0; i < 5; i += 1) {
    mockWorkoutRows.push({
      id: `w-arms-${i}`,
      log_date: day10,
      split_type: 'shoulders_arms',
      exercise_name: '杠铃弯举',
      weight_kg: 30,
      reps: 12,
      sets: 1,
      is_pr: false,
      notes: null,
      created_at: `${day10}T08:0${i}:00Z`,
    });
  }

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/rest/v1/app_settings')) {
      return jsonRes([]);
    }
    if (url.includes('/rest/v1/fitness_daily')) {
      return jsonRes([]);
    }
    if (url.includes('/rest/v1/workout_logs')) {
      return jsonRes(mockWorkoutRows);
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  try {
    const req = new NextRequest('https://app.example.com/api/fitness/overview', {
      headers: makeAuthHeaders(),
    });
    const res = await fitnessOverviewRoute.GET(req);
    assert.equal(res.status, 200);
    const data = await res.json();

    assert.equal(data.recent_logs.length, 30, 'recent_logs remains capped at 30 rows');
    assert.equal(data.muscle_load_7d.total_sets, 36, 'muscle_load_7d must aggregate all 36 sets');
    assert.equal(data.muscle_load_7d.sets_by_group.chest, 6, 'oldest 6 chest sets must not be dropped');
    assert.equal(data.muscle_load_7d.sets_by_group.back, 15);
    assert.equal(data.muscle_load_7d.sets_by_group.legs, 15);
    assert.equal(data.muscle_load_14d.total_sets, 41);
    assert.equal(data.muscle_load_14d.sets_by_group.arms, 5);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

test('P0-19: validateWorkoutWeightInput blocks empty weight and requires explicit bodyweight switch for 0kg', () => {
  const emptyRes = validateWorkoutWeightInput('', false);
  assert.equal(emptyRes.ok, false);

  const spacesRes = validateWorkoutWeightInput('   ', false);
  assert.equal(spacesRes.ok, false);

  const zeroWithoutToggle = validateWorkoutWeightInput('0', false);
  assert.equal(zeroWithoutToggle.ok, false);

  const negativeRes = validateWorkoutWeightInput('-10', false);
  assert.equal(negativeRes.ok, false);

  const overMaxRes = validateWorkoutWeightInput('1200', false);
  assert.equal(overMaxRes.ok, false);

  // Explicit bodyweight toggle allows 0kg even if input text is empty or '0'
  assert.deepEqual(validateWorkoutWeightInput('', true), { ok: true, weightKg: 0 });
  assert.deepEqual(validateWorkoutWeightInput('0', true), { ok: true, weightKg: 0 });

  // Valid weighted lift
  assert.deepEqual(validateWorkoutWeightInput('82.5', false), {
    ok: true,
    weightKg: 82.5,
  });

  // Structural guards in FitnessTab and LiftPRLogger
  const fitnessTab = readSource('src/components/tabs/FitnessTab.tsx');
  const logger = readSource('src/components/fitness/LiftPRLogger.tsx');
  assert.ok(
    fitnessTab.includes('overview?.muscle_load_7d?.sets_by_group'),
    'FitnessTab must consume server muscle_load_7d',
  );
  assert.ok(
    logger.includes('validateWorkoutWeightInput(') &&
      logger.includes('role="switch"') &&
      logger.includes('handleToggleBodyweight'),
    'LiftPRLogger must validate empty weight via validateWorkoutWeightInput and render explicit bodyweight switch',
  );
});
