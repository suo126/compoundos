import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  analyzeOutputSchema,
  analyzeRequestSchema,
  buildAnalyzePrompt,
  buildCardInsertRow,
  buildFallbackCard,
  buildRecallPrompt,
  computeOutputStats,
  createCardSchema,
  mergeCardUpdate,
  pillarForSource,
  rowToKnowledgeCard,
  startOfWeek,
  HEATMAP_WEEKS,
} = await import('../src/lib/v2/output.ts');
const { computeUpdatedSrsPayload, extractVaultItem } = await import('../src/lib/local-srs.ts');

const read = (p) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');

const baseInput = createCardSchema.parse({
  title: '自注意力机制',
  core: '每个词用 Q 与所有词的 K 打分，softmax 后对 V 加权求和。',
  original: '注意力就是让每个词去看其它词，算相关度再加权。',
  correction: '相关度来自 Q·K 点积。',
  review_question: 'Q、K、V 各起什么作用？',
  tags: ['AI', 'AI', 'Transformer'],
  source: 'gemini',
  minutes: 32,
  minutes_from_timer: true,
  verdict: { right: ['抓住了加权'], gaps: ['漏了位置编码'] },
  followup: { question: '怎么区分词序？', answer: '位置编码' },
  ai_status: 'done',
  enqueue_review: true,
  idempotency_key: 'abcdef123456',
});

function asRow(insert, id = '11111111-1111-4111-8111-111111111111') {
  return { id, notion_url: null, doc_ref: null, created_at: `${insert.log_date}T08:00:00.000Z`, ...insert };
}

test('v2: 来源映射到 daily_logs 允许的 5 个 pillar', () => {
  assert.equal(pillarForSource('book'), 'reading');
  assert.equal(pillarForSource('coding'), 'coding');
  assert.equal(pillarForSource('english'), 'english');
  assert.equal(pillarForSource('gemini'), 'thinking');
  assert.equal(pillarForSource('x'), 'thinking');
  assert.equal(pillarForSource('other'), 'thinking');
});

test('v2: 新卡片写入 daily_logs，兼容旧 vault 字段并从明天开始排程', () => {
  const insert = buildCardInsertRow(baseInput, '2026-12-29');
  assert.equal(insert.pillar, 'thinking');
  assert.equal(insert.title, '自注意力机制');
  assert.equal(insert.xp_earned, 0);
  assert.equal(insert.raw_payload.source, 'v2_output');
  assert.deepEqual(insert.raw_payload.tags, ['AI', 'Transformer']);
  assert.deepEqual(insert.raw_payload.takeaways, [baseInput.core]);
  assert.equal(insert.raw_payload._srs.next_review_date, '2026-12-30');
  assert.equal(insert.raw_payload._srs.stage, 0);

  // 旧复利库解析器也能读：可复习，不是微日志
  const item = extractVaultItem(asRow(insert), '2026-12-29');
  assert.equal(item.is_micro_log, false);
  assert.equal(item.srs.eligible, true);
  assert.equal(item.srs.is_due, false);
  assert.equal(item.review_question, baseInput.review_question);
  assert.equal(extractVaultItem(asRow(insert), '2026-12-30').srs.is_due, true);
});

test('v2: rowToKnowledgeCard 还原 v2 字段；旧卡片只读；健身微日志被排除', () => {
  const insert = buildCardInsertRow(baseInput, '2026-12-29');
  const card = rowToKnowledgeCard(asRow(insert), '2026-12-29');
  assert.ok(card);
  assert.equal(card.legacy, false);
  assert.equal(card.source, 'gemini');
  assert.equal(card.original, baseInput.original);
  assert.equal(card.correction, baseInput.correction);
  assert.equal(card.minutes, 32);
  assert.equal(card.minutes_from_timer, true);
  assert.deepEqual(card.verdict, { right: ['抓住了加权'], gaps: ['漏了位置编码'] });
  assert.equal(card.followup?.answer, '位置编码');
  assert.equal(card.ai_status, 'done');

  const legacy = rowToKnowledgeCard(
    {
      id: '22222222-2222-4222-8222-222222222222',
      log_date: '2026-11-01',
      pillar: 'reading',
      title: '能力圈',
      loot_summary: '只投看得懂的',
      xp_earned: 30,
      notion_url: null,
      doc_ref: null,
      raw_payload: { takeaways: ['边界比大小重要', '看不懂就放弃'], tags: ['投资'] },
      created_at: '2026-11-01T08:00:00.000Z',
    },
    '2026-12-29',
  );
  assert.ok(legacy);
  assert.equal(legacy.legacy, true);
  assert.equal(legacy.source, 'book');
  assert.equal(legacy.core, '边界比大小重要');

  const micro = rowToKnowledgeCard(
    {
      id: '33333333-3333-4333-8333-333333333333',
      log_date: '2026-12-29',
      pillar: 'fitness',
      title: '平板卧推 60kg×8',
      loot_summary: '记一组',
      xp_earned: 20,
      notion_url: null,
      doc_ref: null,
      raw_payload: { source: 'v2_fitness_log', workout_log_id: 'x' },
      created_at: '2026-12-29T08:00:00.000Z',
    },
    '2026-12-29',
  );
  assert.equal(micro, null);
});

test('v2: 补 AI 整理的合并更新保留 FSRS 排程，复习打分仍走 computeUpdatedSrsPayload', () => {
  const raw = buildCardInsertRow({ ...baseInput, ai_status: 'pending', correction: '' }, '2026-12-20');
  const reviewed = computeUpdatedSrsPayload(raw.raw_payload, 'remembered', '2026-12-21');
  assert.equal(reviewed.nextRawPayload._srs.algorithm, 'fsrs');
  assert.ok(reviewed.nextReviewDate > '2026-12-21');

  const merged = mergeCardUpdate(
    { title: raw.title, loot_summary: raw.loot_summary, raw_payload: reviewed.nextRawPayload },
    { id: '11111111-1111-4111-8111-111111111111', title: '新标题', core: '新核心', ai_status: 'done', correction: '纠正' },
  );
  assert.equal(merged.title, '新标题');
  assert.equal(merged.loot_summary, '新核心');
  assert.deepEqual(merged.raw_payload._srs, reviewed.nextRawPayload._srs);
  assert.equal(merged.raw_payload.v2.ai_status, 'done');
  assert.equal(merged.raw_payload.v2.correction, '纠正');
  assert.deepEqual(merged.raw_payload.takeaways, ['新核心']);
  assert.equal(merged.raw_payload.v2.original, baseInput.original);
});

test('v2: 进度统计——连续天数、本周输出、本周时长、热力图', () => {
  const today = '2026-12-31'; // 周四
  assert.equal(startOfWeek(today), '2026-12-28');
  const stats = computeOutputStats({
    today,
    outputDates: [
      { date: '2026-12-30', minutes: 20, minutes_from_timer: false },
      { date: '2026-12-29', minutes: 40, minutes_from_timer: true },
      { date: '2026-12-28' },
      { date: '2026-12-28' },
      { date: '2026-12-26' },
    ],
    focusSessions: [
      { date: '2026-12-29', minutes: 40 },
      { date: '2026-12-27', minutes: 99 }, // 上周，不计
    ],
    dueCount: 2,
  });
  // 今天还没输出：从昨天往回数 30、29、28 → 3 天（26 日断开）
  assert.equal(stats.streak_days, 3);
  assert.equal(stats.today_outputs, 0);
  assert.equal(stats.week_outputs, 4);
  // 计时 40 分钟（focus_sessions）+ 手填 20 分钟；计时卡片的时长不重复计
  assert.equal(stats.week_minutes, 60);
  assert.equal(stats.due_count, 2);
  assert.equal(stats.heatmap[0].date, '2026-07-20');
  assert.equal(stats.heatmap.at(-1).date, today);
  assert.equal(stats.heatmap.length, (HEATMAP_WEEKS - 1) * 7 + 4);
  assert.equal(stats.heatmap.find((c) => c.date === '2026-12-28').count, 2);

  const withToday = computeOutputStats({
    today,
    outputDates: [{ date: today }, { date: '2026-12-30' }],
    focusSessions: [],
    dueCount: 0,
  });
  assert.equal(withToday.streak_days, 2);
});

test('v2: AI 提示词与输出 schema', () => {
  const req = analyzeRequestSchema.parse({ text: '注意力机制就是加权', source: 'x', ref: 'https://x.com/a', minutes: 10 });
  const first = buildAnalyzePrompt(req);
  assert.match(first.system, /只输出严格合法的 JSON/);
  assert.match(first.user, /来源：X（https:\/\/x\.com\/a）/);
  assert.doesNotMatch(first.user, /补答/);
  const second = buildAnalyzePrompt({ ...req, followup: { question: '词序呢？', answer: '位置编码' } });
  assert.match(second.user, /用户的补答：位置编码/);

  assert.throws(() => analyzeRequestSchema.parse({ text: '短', source: 'x' }));

  const ok = analyzeOutputSchema.safeParse({
    verdict: { right: ['对'], gaps: [] },
    followup: null,
    card: { title: '标题', core: '核心', correction: '', review_question: '题？', tags: ['AI'] },
  });
  assert.equal(ok.success, true);
  const tooMany = analyzeOutputSchema.safeParse({
    verdict: { right: ['1', '2', '3', '4'], gaps: [] },
    card: { title: '标题', core: '核心', correction: '', review_question: '题？', tags: [] },
  });
  assert.equal(tooMany.success, false);

  assert.match(buildRecallPrompt({ question: 'Q?', core: 'C', answer: 'A' }).system, /remembered/);
});

test('v2: AI 不可用时的原话卡片', () => {
  const card = buildFallbackCard('复利的关键不是收益率而是时间。越早开始越好，中途不要打断。');
  assert.equal(card.title, '复利的关键不是收益率而是时间。');
  assert.ok(card.core.startsWith('复利的关键'));
  assert.ok(card.review_question.length > 0);
  assert.deepEqual(card.tags, []);
  const long = buildFallbackCard('一'.repeat(50));
  assert.ok(long.title.endsWith('…'));
});

test('v2: 新路由都要鉴权，AI 走服务端网关；首页挂 v2，旧工作台移到 /legacy；演示模式默认关闭', () => {
  for (const route of ['analyze', 'cards', 'recall']) {
    const src = read(`src/app/api/output/${route}/route.ts`);
    const handlers = src.match(/export async function (GET|POST|PATCH|DELETE)/g) ?? [];
    const guards = src.match(/await requireAuth\(request\)/g) ?? [];
    assert.ok(handlers.length > 0);
    assert.equal(guards.length, handlers.length, `${route} 每个处理函数都必须 requireAuth`);
  }
  assert.match(read('src/app/api/output/analyze/route.ts'), /callAiGatewayJson/);
  assert.match(read('src/app/api/output/recall/route.ts'), /callAiGatewayJson/);
  assert.match(read('src/app/page.tsx'), /<V2App \/>/);
  assert.match(read('src/app/legacy/page.tsx'), /<AppShell \/>/);
  assert.match(read('src/lib/v2/client.ts'), /process\.env\.NEXT_PUBLIC_COMPOUND_DEMO === '1'/);
  // 客户端绝不直连外部 AI
  const clientSrc = read('src/lib/v2/client.ts');
  assert.doesNotMatch(clientSrc, /https?:\/\//);
});
