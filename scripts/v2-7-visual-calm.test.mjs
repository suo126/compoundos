import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const { NextRequest } = await import('next/server');
const { createSessionToken } = await import('../src/lib/auth.ts');

const {
  MAX_CARD_ID_LENGTH,
  MAX_CREATED_AT_LENGTH,
  addCardLink,
  findCardEcho,
  getLinkedIds,
  hasSelfLoopLinkItems,
  isCardLinked,
  isSelfLoopLink,
  isValidCardLinkCreatedAt,
  makeCardLink,
  normalizeCardLinks,
  removeCardLink,
  toggleCardLink,
} = await import('../src/lib/v2/card-echo.ts');

const {
  CALM_REVIEW_ROUND_SIZE,
  calmRoundHeadline,
  pickCalmRoundIds,
  summarizeRound,
} = await import('../src/lib/v2/calm-review.ts');

const linksRoute = await import('../src/app/api/output/links/route.ts');

const TEST_PIN = 'TestPin#A3Visual';
const TEST_SECRET = 'a30123456789abcdef0123456789abcdef0123456789abcdef';
const MOCK_SUPABASE_URL = 'https://mock-a3-project.supabase.co';
const MOCK_SERVICE_KEY = 'mock-service-role-key-a3-0123456789abcdef';

const read = (p) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');

function walkFiles(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, acc);
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(full);
  }
  return acc;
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

function mkCard(overrides) {
  return {
    id: overrides.id,
    date: overrides.date ?? '2026-12-20',
    created_at: overrides.created_at ?? '2026-12-20T10:00:00.000Z',
    title: overrides.title ?? '标题',
    core: overrides.core ?? '核心结论',
    original: overrides.original ?? overrides.core ?? '原话',
    correction: overrides.correction ?? '',
    review_question: overrides.review_question ?? '复习题？',
    tags: overrides.tags ?? [],
    source: overrides.source ?? 'other',
    ref: overrides.ref ?? null,
    minutes: 0,
    minutes_from_timer: false,
    verdict: null,
    followup: null,
    ai_status: 'done',
    legacy: overrides.legacy ?? false,
    srs: {
      stage: 0,
      next_review_date: '2026-12-21',
      review_count: 0,
      is_due: false,
      enrolled: false,
    },
  };
}

// ============================================================================
// 1. card-echo 边界加固单测（自环 / 空白 / 超长 / 非法时间 / 幂等 / 残边容错）
// ============================================================================

test('v2.7: card-echo 严格拒绝自环（含空白包裹）、空白/超长 ID、非法时间，且保持幂等与 a < b', () => {
  assert.equal(MAX_CARD_ID_LENGTH, 120);
  assert.equal(MAX_CREATED_AT_LENGTH, 60);

  // 自环判断（含 trim 后相等）
  assert.equal(isSelfLoopLink('id-1', 'id-1'), true);
  assert.equal(isSelfLoopLink(' id-1 ', 'id-1'), true);
  assert.equal(isSelfLoopLink('id-1', '  id-1\t'), true);
  assert.equal(isSelfLoopLink('id-1', 'id-2'), false);
  assert.equal(isSelfLoopLink('   ', '   '), false);

  assert.equal(
    hasSelfLoopLinkItems([
      { a: 'card-a', b: 'card-b' },
      { a: ' card-c ', b: 'card-c' },
    ]),
    true,
  );
  assert.equal(
    hasSelfLoopLinkItems([{ a: 'card-a', b: 'card-b' }]),
    false,
  );

  // createdAt 校验
  assert.equal(isValidCardLinkCreatedAt('2026-12-20T10:00:00.000Z'), true);
  assert.equal(isValidCardLinkCreatedAt(''), false);
  assert.equal(isValidCardLinkCreatedAt('   '), false);
  assert.equal(isValidCardLinkCreatedAt('not-a-date'), false);
  assert.equal(isValidCardLinkCreatedAt('2026-12-20T10:00:00.000Z'.padEnd(61, '0')), false);

  // makeCardLink / addCardLink / removeCardLink / toggleCardLink / isCardLinked / getLinkedIds 全面防自环
  assert.equal(makeCardLink(' id-1 ', 'id-1'), null);
  assert.equal(makeCardLink('   ', 'id-2'), null);
  assert.equal(makeCardLink('x'.repeat(121), 'id-2'), null);
  assert.equal(makeCardLink('id-1', 'id-2', 'bad-date'), null);
  assert.equal(makeCardLink('id-1', 'id-2', '2026-12-20T00:00:00.000Z'.padEnd(61, '0')), null);

  const seed = addCardLink([], 'card-b', 'card-a', '2026-12-20T10:00:00.000Z');
  assert.deepEqual(addCardLink(seed, ' card-a ', 'card-a'), seed);
  assert.deepEqual(removeCardLink(seed, ' card-a ', 'card-a'), seed);
  assert.deepEqual(toggleCardLink(seed, ' card-a ', 'card-a'), { links: seed, linked: false });
  assert.equal(isCardLinked(seed, ' card-a ', 'card-a'), false);
  assert.equal(getLinkedIds(seed, ' card-a ').has('card-a'), false);
  assert.equal(getLinkedIds(seed, 'x'.repeat(121)).size, 0);

  // normalizeCardLinks：自环、空白、超长、非法 createdAt 全部过滤；重复保留最早时间；幂等
  const raw = [
    { a: ' id-1 ', b: 'id-1', createdAt: '2026-12-20T10:00:00.000Z' },
    { a: '   ', b: 'id-2', createdAt: '2026-12-20T10:00:00.000Z' },
    { a: 'x'.repeat(121), b: 'id-2', createdAt: '2026-12-20T10:00:00.000Z' },
    { a: 'id-1', b: 'id-2', createdAt: 'not-a-date' },
    { a: 'id-1', b: 'id-2', createdAt: '2026-12-20T10:00:00.000Z'.padEnd(65, '0') },
    { a: ' id-b ', b: ' id-a ', createdAt: '2026-12-25T10:00:00.000Z' },
    { a: 'id-a', b: 'id-b', createdAt: '2026-12-19T08:00:00.000Z' },
  ];
  const once = normalizeCardLinks(raw);
  assert.deepEqual(once, [
    { a: 'id-a', b: 'id-b', createdAt: '2026-12-19T08:00:00.000Z' },
  ]);
  assert.ok(once[0].a < once[0].b);
  assert.deepEqual(normalizeCardLinks(once), once);

  // findCardEcho 遇到残边（指向已删卡）、超长 ID、脏对象与无 target.id 均不抛错
  const cards = [
    mkCard({ id: 'card-1', title: '护城河本质', core: '结构性竞争优势', tags: ['芒格'] }),
    mkCard({ id: 'card-2', title: '复利效应', core: '长期积累与时间杠杆', tags: ['芒格'] }),
  ];
  const dirtyLinks = [
    { a: 'card-1', b: 'deleted-card-999', createdAt: '2026-12-20T00:00:00.000Z' },
    { a: 'card-1', b: 'card-1', createdAt: '2026-12-20T00:00:00.000Z' },
    { a: 'x'.repeat(200), b: 'card-1', createdAt: '2026-12-20T00:00:00.000Z' },
    null,
    { bad: true },
  ];
  assert.doesNotThrow(() => {
    const resWithId = findCardEcho({ id: 'card-1', tags: ['芒格'] }, cards, dirtyLinks);
    assert.deepEqual(resWithId.map((x) => x.card.id), ['card-2']);
    assert.equal(resWithId[0].linked, false);

    // 无 target.id（compose/feedback 阶段）同样不抛错且正常返回回声
    const resNoId = findCardEcho({ tags: ['芒格'] }, cards, dirtyLinks);
    assert.equal(resNoId.length, 2);
    assert.equal(resNoId.every((x) => x.linked === false), true);
  });
});

// ============================================================================
// 2. calm-review 纯函数单测
// ============================================================================

test('v2.7: calm-review 常量、温和提示、分轮抽取与状态转换准确', () => {
  assert.equal(CALM_REVIEW_ROUND_SIZE, 8);

  // calmRoundHeadline: <= 8 为 null，> 8 返回温和提示
  assert.equal(calmRoundHeadline(0), null);
  assert.equal(calmRoundHeadline(3), null);
  assert.equal(calmRoundHeadline(8), null);
  assert.equal(calmRoundHeadline(Number.NaN), null);
  assert.equal(calmRoundHeadline(9), '今日先看前 8 张（共 9 张到期）');
  assert.equal(calmRoundHeadline(23), '今日先看前 8 张（共 23 张到期）');

  // pickCalmRoundIds: 上限 8、跳过已完成、保持顺序、支持 Set 与数组、可无缝抽下一轮
  const allDue = Array.from({ length: 12 }, (_, i) => `c-${i + 1}`);
  const round1 = pickCalmRoundIds(allDue, new Set());
  assert.deepEqual(round1, ['c-1', 'c-2', 'c-3', 'c-4', 'c-5', 'c-6', 'c-7', 'c-8']);

  const round2 = pickCalmRoundIds(allDue, round1);
  assert.deepEqual(round2, ['c-9', 'c-10', 'c-11', 'c-12']);

  const round3 = pickCalmRoundIds(allDue, new Set([...round1, ...round2]));
  assert.deepEqual(round3, []);

  // 去重并跳过已完成
  assert.deepEqual(pickCalmRoundIds(['a', 'b', 'a', 'c'], ['b'], 2), ['a', 'c']);
  assert.deepEqual(pickCalmRoundIds([], [], 8), []);

  // summarizeRound 状态机
  assert.equal(summarizeRound(8, 0, 12), 'in-progress');
  assert.equal(summarizeRound(8, 7, 5), 'in-progress');
  assert.equal(summarizeRound(8, 8, 4), 'calm-round-done');
  assert.equal(summarizeRound(8, 8, 0), 'all-done');
  assert.equal(summarizeRound(3, 3, 0), 'all-done');
  assert.equal(summarizeRound(0, 0, 0), 'all-done');
});

// ============================================================================
// 3. /api/output/links 路由行为测试（鉴权 / 400 校验 / 残边清理 / 幂等 / 脏数据容错）
// ============================================================================

test('v2.7: GET/PUT /api/output/links 未鉴权返回 401', async () => {
  const saved = snapshotEnv(['APP_ACCESS_PIN', 'APP_SESSION_SECRET', 'APP_API_TOKEN']);
  process.env.APP_ACCESS_PIN = TEST_PIN;
  process.env.APP_SESSION_SECRET = TEST_SECRET;
  delete process.env.APP_API_TOKEN;

  try {
    const getReq = new NextRequest('https://app.example.com/api/output/links', { method: 'GET' });
    const getRes = await linksRoute.GET(getReq);
    assert.equal(getRes.status, 401);

    const putReq = new NextRequest('https://app.example.com/api/output/links', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ links: [] }),
    });
    const putRes = await linksRoute.PUT(putReq);
    assert.equal(putRes.status, 401);
  } finally {
    restoreEnv(saved);
  }
});

test('v2.7: PUT /api/output/links 严格以 400 VALIDATION_ERROR 拒绝自环、空白/超长 ID 与非法时间', async () => {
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

  const badPayloads = [
    // 自环
    { links: [{ a: 'card-1', b: 'card-1', createdAt: '2026-12-20T00:00:00.000Z' }] },
    // 带空白的自环
    { links: [{ a: ' card-1 ', b: 'card-1', createdAt: '2026-12-20T00:00:00.000Z' }] },
    // 空白 ID
    { links: [{ a: '   ', b: 'card-2', createdAt: '2026-12-20T00:00:00.000Z' }] },
    // 空字符串 ID
    { links: [{ a: '', b: 'card-2', createdAt: '2026-12-20T00:00:00.000Z' }] },
    // 超长 ID（>120）
    { links: [{ a: 'a'.repeat(121), b: 'card-2', createdAt: '2026-12-20T00:00:00.000Z' }] },
    // 非法 createdAt
    { links: [{ a: 'card-1', b: 'card-2', createdAt: 'not-a-valid-date' }] },
    // 超长 createdAt（>60）
    {
      links: [
        {
          a: 'card-1',
          b: 'card-2',
          createdAt: '2026-12-20T00:00:00.000Z'.padEnd(65, '0'),
        },
      ],
    },
  ];

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => jsonRes([]);

  try {
    for (const payload of badPayloads) {
      const req = new NextRequest('https://app.example.com/api/output/links', {
        method: 'PUT',
        headers: makeAuthHeaders(),
        body: JSON.stringify(payload),
      });
      const res = await linksRoute.PUT(req);
      assert.equal(res.status, 400, `非法 payload 应返回 400: ${JSON.stringify(payload)}`);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.equal(body.code, 'VALIDATION_ERROR');
    }
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

test('v2.7: PUT /api/output/links 自动过滤已删卡残边、重复提交幂等并携带 Cache-Control: no-store', async () => {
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
  let storedValue = null;

  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/rest/v1/daily_logs')) {
      // 模拟只有 card-a 与 card-b 存在，card-deleted 已被删除
      return jsonRes([{ id: 'card-a' }, { id: 'card-b' }]);
    }
    if (url.includes('/rest/v1/app_settings') && init?.method === 'POST') {
      const parsedBody = JSON.parse(String(init.body));
      const row = Array.isArray(parsedBody) ? parsedBody[0] : parsedBody;
      storedValue = row.value;
      return jsonRes([row], 201);
    }
    return jsonRes([]);
  };

  try {
    const payload = {
      links: [
        // 同边重复，保留更早 createdAt 并归一为 a < b
        { a: 'card-b', b: 'card-a', createdAt: '2026-12-22T10:00:00.000Z' },
        { a: 'card-a', b: 'card-b', createdAt: '2026-12-19T10:00:00.000Z' },
        // 指向已删卡片的残边，应被过滤
        { a: 'card-a', b: 'card-deleted', createdAt: '2026-12-21T10:00:00.000Z' },
      ],
    };

    const req1 = new NextRequest('https://app.example.com/api/output/links', {
      method: 'PUT',
      headers: makeAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const res1 = await linksRoute.PUT(req1);
    assert.equal(res1.status, 200);
    assert.equal(res1.headers.get('cache-control'), 'no-store');
    const body1 = await res1.json();
    assert.equal(body1.ok, true);
    assert.deepEqual(body1.links, [
      { a: 'card-a', b: 'card-b', createdAt: '2026-12-19T10:00:00.000Z' },
    ]);

    // 幂等重放：相同 PUT 第二次返回完全一致结果
    const req2 = new NextRequest('https://app.example.com/api/output/links', {
      method: 'PUT',
      headers: makeAuthHeaders(),
      body: JSON.stringify(payload),
    });
    const res2 = await linksRoute.PUT(req2);
    assert.equal(res2.status, 200);
    assert.equal(res2.headers.get('cache-control'), 'no-store');
    const body2 = await res2.json();
    assert.deepEqual(body2, body1);
    assert.deepEqual(JSON.parse(storedValue), body1.links);
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

test('v2.7: GET /api/output/links 对损坏 JSON、脏数据条目与缺失行均安全降级且带 Cache-Control: no-store', async () => {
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
  let mockSettingRow = null;

  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/rest/v1/app_settings')) {
      return jsonRes(mockSettingRow);
    }
    return jsonRes([]);
  };

  try {
    // 1) 缺失 app_settings 行 -> links: []
    mockSettingRow = null;
    const resMissing = await linksRoute.GET(
      new NextRequest('https://app.example.com/api/output/links', {
        method: 'GET',
        headers: makeAuthHeaders(),
      }),
    );
    assert.equal(resMissing.status, 200);
    assert.equal(resMissing.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await resMissing.json(), { ok: true, links: [], configured: true });

    // 2) 损坏 JSON -> links: []
    mockSettingRow = { key: 'card_links_v1', value: '{broken-json' };
    const resBroken = await linksRoute.GET(
      new NextRequest('https://app.example.com/api/output/links', {
        method: 'GET',
        headers: makeAuthHeaders(),
      }),
    );
    assert.equal(resBroken.status, 200);
    assert.equal(resBroken.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await resBroken.json(), { ok: true, links: [], configured: true });

    // 3) 混有自环/空白/超长/有效边的脏 JSON -> 仅返回归一化后的有效边
    mockSettingRow = {
      key: 'card_links_v1',
      value: JSON.stringify([
        { a: 'self', b: ' self ', createdAt: '2026-12-20T00:00:00.000Z' },
        { a: '', b: 'c2', createdAt: '2026-12-20T00:00:00.000Z' },
        { a: 'x'.repeat(130), b: 'c2', createdAt: '2026-12-20T00:00:00.000Z' },
        { a: 'c2', b: 'c1', createdAt: '2026-12-20T00:00:00.000Z' },
      ]),
    };
    const resDirty = await linksRoute.GET(
      new NextRequest('https://app.example.com/api/output/links', {
        method: 'GET',
        headers: makeAuthHeaders(),
      }),
    );
    assert.equal(resDirty.status, 200);
    assert.equal(resDirty.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await resDirty.json(), {
      ok: true,
      links: [{ a: 'c1', b: 'c2', createdAt: '2026-12-20T00:00:00.000Z' }],
      configured: true,
    });
  } finally {
    globalThis.fetch = origFetch;
    restoreEnv(saved);
  }
});

// ============================================================================
// 4. 源码与红线守卫
// ============================================================================

test('v2.7 守卫: 视觉修复、温和 8 张复习轮次、无硬编码色值、行数上限与 package.json 红线', () => {
  // 1) ReviewView.tsx 守卫
  const reviewSrc = read('src/components/v2/ReviewView.tsx');
  assert.match(reviewSrc, /from '@\/lib\/v2\/calm-review'/);
  assert.ok(reviewSrc.includes('今日先看前 8 张'));
  assert.ok(reviewSrc.includes('这一小轮清完了'));
  assert.ok(reviewSrc.includes('再来一组'));

  // 2) CardEchoSection.tsx 日期不再使用 font-sans，改用 v2-ui + whitespace-nowrap
  const echoSrc = read('src/components/v2/CardEchoSection.tsx');
  assert.doesNotMatch(echoSrc, /\bfont-sans\b/, 'CardEchoSection 日期不得继续使用 font-sans');
  assert.match(echoSrc, /\bv2-ui\b/);
  assert.match(echoSrc, /\bwhitespace-nowrap\b/);

  const cssSrc = read('src/app/v2.css');
  assert.match(cssSrc, /\.v2-ui\s*\{/);

  // 3) ui.tsx relativeDay 紧凑「天前 / 天后」（无空格）
  const uiSrc = read('src/components/v2/ui.tsx');
  assert.match(uiSrc, /\$\{diff\}天前/);
  assert.match(uiSrc, /\$\{-diff\}天后/);
  assert.doesNotMatch(uiSrc, /\$\{diff\} 天前/);
  assert.doesNotMatch(uiSrc, /\$\{-diff\} 天后/);

  // 4) CardsSection.tsx 按钮文案精简为「移出复习」/「加入复习」，且排程按钮无 ml-auto 孤行
  const cardsSrc = read('src/components/v2/library/CardsSection.tsx');
  assert.ok(cardsSrc.includes("'移出复习'"));
  assert.ok(cardsSrc.includes("'加入复习'"));
  assert.ok(cardsSrc.includes('已加入复习排程'));
  assert.ok(cardsSrc.includes('已移出复习排程'));
  assert.doesNotMatch(
    cardsSrc,
    /toggleEnrollment[\s\S]{0,160}ml-auto/,
    '排程切换按钮本身不得带 ml-auto 导致手机端孤行',
  );

  // 5) DraftRestoreChip.tsx 保持 ≥44px 触控区（min-h-11 + min-w-11）
  const chipSrc = read('src/components/v2/DraftRestoreChip.tsx');
  assert.match(chipSrc, /\bmin-h-11\b/);
  assert.match(chipSrc, /\bmin-w-11\b/);

  // 6) OutputView.tsx < 1200 行且全站 src/components/v2/** ≤ 1200 行
  const outputLines = read('src/components/v2/OutputView.tsx').split('\n').length;
  assert.ok(outputLines < 1200, `OutputView.tsx 行数 ${outputLines} 必须 < 1200`);
  for (const absPath of walkFiles(path.resolve(process.cwd(), 'src/components/v2'))) {
    const rel = path.relative(process.cwd(), absPath);
    const lines = fs.readFileSync(absPath, 'utf8').split('\n').length;
    assert.ok(lines <= 1200, `${rel} 行数 ${lines} 超过 1200 行上限`);
  }

  // 7) 新增文件无硬编码 hex/rgb 且无 confetti / level_up
  for (const rel of [
    'src/lib/v2/calm-review.ts',
    'src/lib/v2/card-echo.ts',
    'src/components/v2/ReviewView.tsx',
    'src/components/v2/CardEchoSection.tsx',
    'src/components/v2/DraftRestoreChip.tsx',
    'src/components/v2/library/CardsSection.tsx',
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${rel} 不得含硬编码 hex 色值`);
    assert.doesNotMatch(src, /\brgba?\(/, `${rel} 不得含硬编码 rgb/rgba 色值`);
    assert.doesNotMatch(src, /\bconfetti\b/i, `${rel} 不得含 confetti`);
    assert.doesNotMatch(src, /\blevel_up\b/, `${rel} 不得含 level_up`);
  }

  // 8) package.json 红线：8 个运行时依赖；v2-7 / v2-8 紧挨在 v2-4-tactile.test.mjs 之前，v2-4 保持末位
  const pkg = JSON.parse(read('package.json'));
  assert.equal(Object.keys(pkg.dependencies).length, 8);
  const testCmd = pkg.scripts.test.trim();
  assert.ok(
    testCmd.endsWith(
      'scripts/v2-7-visual-calm.test.mjs scripts/v2-8-a4-sheets-linked.test.mjs scripts/v2-9-a5-workflow-polish.test.mjs scripts/v2-10-a6-quick-jump.test.mjs scripts/v2-11-a7-ssr-xrobots.test.mjs scripts/v2-12-export-nightly-mood-free.test.mjs scripts/v2-13-warm-craft-redesign.test.mjs scripts/v2-4-tactile.test.mjs',
    ),
  );
});
