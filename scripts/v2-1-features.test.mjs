import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  analyzeRequestSchema,
  buildCardInsertRow,
  clampBookPage,
  createCardSchema,
  findRelatedCards,
  mergeCardUpdate,
  rowToKnowledgeCard,
  updateCardSchema,
} = await import('../src/lib/v2/output.ts');
const { buildWeeklyMarkdown, formatAiUsageError } = await import('../src/lib/v2/extended.ts');

const read = (p) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');

function asRow(insert, id = '11111111-1111-4111-8111-111111111111') {
  return {
    id,
    notion_url: null,
    doc_ref: null,
    created_at: `${insert.log_date}T08:00:00.000Z`,
    ...insert,
  };
}

const sampleCardInput = createCardSchema.parse({
  title: '护城河的本质',
  core: '结构性竞争优势才能阻止复制。',
  original: '产品好不算护城河，网络效应和转换成本才算。',
  correction: '',
  review_question: '为什么产品好不算护城河？',
  tags: ['投资', '芒格'],
  source: 'book',
  ai_status: 'done',
});

// 1. analyze route 默认 fast + 6s 超时 + mode schema
test('v2.1: analyze 路由默认 fast + 6s 超时 + followup 走 reasoning；schema 校验 mode', () => {
  const src = read('src/app/api/output/analyze/route.ts');
  assert.match(src, /'fast'/);
  assert.match(src, /timeoutMs:\s*6000/);
  assert.match(src, /body\.data\.followup\s*\?\s*'reasoning'/);
  assert.match(src, /mode:\s*effectiveMode/);

  assert.equal(analyzeRequestSchema.safeParse({ text: '测试输出内容', source: 'x' }).success, true);
  assert.equal(
    analyzeRequestSchema.safeParse({ text: '测试输出内容', source: 'x', mode: 'fast' }).success,
    true,
  );
  assert.equal(
    analyzeRequestSchema.safeParse({ text: '测试输出内容', source: 'x', mode: 'reasoning' }).success,
    true,
  );
  assert.equal(
    analyzeRequestSchema.safeParse({ text: '测试输出内容', source: 'x', mode: 'turbo' }).success,
    false,
  );
});

// 2. FSRS opt-in: buildCardInsertRow / rowToKnowledgeCard / mergeCardUpdate / schemas
test('v2.1: FSRS opt-in 默认不写入 _srs，仅 enqueue_review=true 入队', () => {
  assert.equal(createCardSchema.safeParse({ ...sampleCardInput, enqueue_review: true }).success, true);
  assert.equal(createCardSchema.safeParse({ ...sampleCardInput, enqueue_review: false }).success, true);
  assert.equal(
    updateCardSchema.safeParse({
      id: '11111111-1111-4111-8111-111111111111',
      enqueue_review: true,
    }).success,
    true,
  );

  // 未传 enqueue_review -> 不含 _srs
  const archived = buildCardInsertRow(sampleCardInput, '2026-12-29');
  assert.equal('_srs' in archived.raw_payload, false);

  // 即使时间已过 log_date+1，未入队 v2 卡 enrolled=false 且 is_due=false
  const archivedCardLater = rowToKnowledgeCard(asRow(archived), '2027-01-10');
  assert.ok(archivedCardLater);
  assert.equal(archivedCardLater.srs.enrolled, false);
  assert.equal(archivedCardLater.srs.is_due, false);

  // enqueue_review=true -> 写入 _srs，隔天 is_due=true
  const enrolledInsert = buildCardInsertRow(
    { ...sampleCardInput, enqueue_review: true },
    '2026-12-29',
  );
  assert.equal(enrolledInsert.raw_payload._srs.stage, 0);
  assert.equal(enrolledInsert.raw_payload._srs.next_review_date, '2026-12-30');
  const todayCard = rowToKnowledgeCard(asRow(enrolledInsert), '2026-12-29');
  assert.ok(todayCard);
  assert.equal(todayCard.srs.enrolled, true);
  assert.equal(todayCard.srs.is_due, false);
  const tomorrowCard = rowToKnowledgeCard(asRow(enrolledInsert), '2026-12-30');
  assert.ok(tomorrowCard);
  assert.equal(tomorrowCard.srs.enrolled, true);
  assert.equal(tomorrowCard.srs.is_due, true);

  // legacy 卡片行为不变（enrolled === eligible，隔天到期）
  const legacyCard = rowToKnowledgeCard(
    {
      id: '22222222-2222-4222-8222-222222222222',
      log_date: '2026-12-20',
      pillar: 'reading',
      title: '旧版卡片',
      loot_summary: '摘要',
      xp_earned: 20,
      notion_url: null,
      doc_ref: null,
      raw_payload: { takeaways: ['要点'] },
      created_at: '2026-12-20T08:00:00.000Z',
    },
    '2026-12-29',
  );
  assert.ok(legacyCard);
  assert.equal(legacyCard.legacy, true);
  assert.equal(legacyCard.srs.enrolled, true);
  assert.equal(legacyCard.srs.is_due, true);
});

test('v2.1: mergeCardUpdate 正确处理 enqueue_review（true / false / undefined）', () => {
  const archived = buildCardInsertRow(sampleCardInput, '2026-12-29');

  // 1) 从无 _srs 入队 -> 补出 _srs
  const enqueued = mergeCardUpdate(
    { title: archived.title, loot_summary: archived.loot_summary, raw_payload: archived.raw_payload },
    { id: '11111111-1111-4111-8111-111111111111', enqueue_review: true },
    '2026-12-29',
  );
  assert.equal(enqueued.raw_payload._srs.stage, 0);
  assert.equal(enqueued.raw_payload._srs.next_review_date, '2026-12-30');
  assert.equal('suspended' in enqueued.raw_payload._srs, false);

  // 2) 已有进阶 _srs 移出队列 -> 保留字段并置 suspended=true
  const progressedPayload = {
    ...enqueued.raw_payload,
    _srs: {
      stage: 3,
      next_review_date: '2027-01-12',
      review_count: 4,
      last_reviewed_at: '2026-12-29T10:00:00.000Z',
    },
  };
  const suspended = mergeCardUpdate(
    { title: archived.title, loot_summary: archived.loot_summary, raw_payload: progressedPayload },
    { id: '11111111-1111-4111-8111-111111111111', enqueue_review: false },
    '2026-12-29',
  );
  assert.equal(suspended.raw_payload._srs.stage, 3);
  assert.equal(suspended.raw_payload._srs.review_count, 4);
  assert.equal(suspended.raw_payload._srs.suspended, true);

  const suspendedCard = rowToKnowledgeCard(
    asRow({ ...archived, raw_payload: suspended.raw_payload }),
    '2027-02-01',
  );
  assert.ok(suspendedCard);
  assert.equal(suspendedCard.srs.enrolled, false);
  assert.equal(suspendedCard.srs.is_due, false);

  // 3) 再次入队 -> 清除 suspended 并保留 stage/review_count
  const resumed = mergeCardUpdate(
    { title: archived.title, loot_summary: archived.loot_summary, raw_payload: suspended.raw_payload },
    { id: '11111111-1111-4111-8111-111111111111', enqueue_review: true },
    '2026-12-29',
  );
  assert.equal(resumed.raw_payload._srs.stage, 3);
  assert.equal(resumed.raw_payload._srs.review_count, 4);
  assert.equal('suspended' in resumed.raw_payload._srs, false);

  // 4) enqueue_review=undefined -> 原样保留 _srs
  const untouched = mergeCardUpdate(
    { title: archived.title, loot_summary: archived.loot_summary, raw_payload: suspended.raw_payload },
    { id: '11111111-1111-4111-8111-111111111111', title: '改标题' },
    '2026-12-29',
  );
  assert.deepEqual(untouched.raw_payload._srs, suspended.raw_payload._srs);
});

// 3. findRelatedCards
test('v2.1: findRelatedCards 标签/CJK 2-gram 命中、排除自身、limit 与空输入', () => {
  const mkCard = (overrides) => ({
    id: overrides.id,
    date: '2026-12-20',
    created_at: overrides.created_at ?? '2026-12-20T10:00:00.000Z',
    title: overrides.title,
    core: overrides.core,
    original: overrides.original ?? overrides.core,
    correction: '',
    review_question: 'Q?',
    tags: overrides.tags ?? [],
    source: overrides.source ?? 'other',
    ref: null,
    minutes: 0,
    minutes_from_timer: false,
    verdict: null,
    followup: null,
    ai_status: 'done',
    legacy: false,
    srs: { stage: 0, next_review_date: '2026-12-21', review_count: 0, is_due: false, enrolled: false },
  });

  const pool = [
    mkCard({
      id: 'c1',
      title: '护城河与资本回报',
      core: '护城河是长期竞争优势',
      tags: ['投资', '芒格'],
      source: 'book',
      created_at: '2026-12-25T10:00:00.000Z',
    }),
    mkCard({
      id: 'c2',
      title: '逆向思考模型',
      core: '查理芒格常说先想怎样失败再反过来避开',
      tags: ['芒格'],
      source: 'x',
      created_at: '2026-12-24T10:00:00.000Z',
    }),
    mkCard({
      id: 'c3',
      title: '自注意力机制原理',
      core: 'Transformer 利用注意力机制并行融合上下文信息',
      tags: ['AI'],
      source: 'gemini',
      created_at: '2026-12-26T10:00:00.000Z',
    }),
    mkCard({
      id: 'c4',
      title: '无关健身记录',
      core: '今天练了胸背',
      tags: ['运动'],
      source: 'book',
      created_at: '2026-12-27T10:00:00.000Z',
    }),
  ];

  // 空输入安全返回 []
  assert.deepEqual(findRelatedCards({}, pool), []);
  assert.deepEqual(findRelatedCards({ text: '投资' }, []), []);

  // 同来源但无标签无关键词重叠不能单独触发（c4 不应出现）
  assert.deepEqual(findRelatedCards({ text: 'xyz', source: 'book' }, pool), []);

  // 共享标签命中，排除自身，limit=2
  const byTag = findRelatedCards({ id: 'c1', tags: ['芒格', '投资'], source: 'book' }, pool, 2);
  assert.deepEqual(byTag.map((c) => c.id), ['c2']);

  // CJK 2-gram + ASCII 关键词命中（无需标签）
  const byCjk = findRelatedCards(
    { text: 'Transformer 的注意力机制如何并行融合上下文' },
    pool,
    2,
  );
  assert.equal(byCjk[0]?.id, 'c3');
});

// 4. buildWeeklyMarkdown & clampBookPage & formatAiUsageError
test('v2.1: buildWeeklyMarkdown、clampBookPage 与 formatAiUsageError', () => {
  const md = buildWeeklyMarkdown({
    ok: true,
    generated_date: '2026-12-29',
    window: {
      current_start: '2026-12-23',
      current_end: '2026-12-29',
      prev_start: '2026-12-16',
      prev_end: '2026-12-22',
    },
    summary: {
      current_minutes: 300,
      prev_minutes: 240,
      minutes_delta_pct: 25,
      current_xp: 400,
      prev_xp: 300,
      xp_delta_pct: 33,
      current_logs: 8,
      prev_logs: 6,
      active_days: 6,
      perfect_days: 2,
      current_streak: 5,
      best_streak: 10,
      shield_remaining: 1,
      level: 5,
      total_xp: 1800,
    },
    pillars: [
      {
        pillar: 'coding',
        current_minutes: 120,
        prev_minutes: 90,
        delta_minutes: 30,
        delta_pct: 33,
        current_logs: 3,
        prev_logs: 2,
        weekly_target_minutes: 420,
        target_completion_pct: 29,
      },
    ],
    diagnosis: {
      strongest_pillar: 'coding',
      weakest_pillar: 'english',
      headline: '本周节奏稳定',
      suggestion: '下周补足英语词卡',
    },
    milestones: {
      fitness_sets_7d: 20,
      fitness_prs_7d: 1,
      fitness_top_pr: '卧推 62.5kg×6',
      protein_days_7d: 5,
      creatine_days_7d: 4,
      latest_bodyweight_kg: 62.5,
      bodyweight_delta_kg: 0.5,
      vocab_total: 18,
      vocab_due: 5,
      vocab_mastered: 6,
      coding_done: 2,
      coding_total: 5,
      books_reading: 2,
      books_finished: 1,
      inbox_pending: 0,
    },
    top_tags: [{ tag: 'AI', count: 3 }],
    highlights: [
      {
        id: 'h1',
        log_date: '2026-12-28',
        pillar: 'coding',
        title: 'React 状态收敛',
        loot_summary: '减少无意义的 effect',
        takeaways: ['减少 effect'],
        tags: ['React'],
      },
    ],
    weekly_review_prompt: '哪条输出最有用？',
  });

  assert.match(md, /2026-12-23 至 2026-12-29/);
  assert.match(md, /本周节奏稳定/);
  assert.match(md, /下周补足英语词卡/);
  assert.match(md, /四支柱对比/);
  assert.match(md, /里程碑/);
  assert.match(md, /哪条输出最有用？/);

  // 缺字段/空输入不抛错
  assert.match(buildWeeklyMarkdown(null), /暂无周复盘数据/);
  assert.doesNotThrow(() => buildWeeklyMarkdown({}));

  // clampBookPage 边界
  assert.equal(clampBookPage(-5, 300), 0);
  assert.equal(clampBookPage(450, 300), 300);
  assert.equal(clampBookPage(86.4, 320), 86);
  assert.equal(clampBookPage(Number.NaN, 100), 0);
  assert.equal(clampBookPage(10, 0), 1);

  // formatAiUsageError 映射
  assert.equal(formatAiUsageError('timeout'), '查用量超时');
  assert.equal(formatAiUsageError('http_403'), '上游暂拒（403）');
  assert.equal(formatAiUsageError(null), '暂无用量数据');
});

// 5. 组件与样式源码守卫
test('v2.1: 组件文案、子分区、样式与 MuscleAnatomySvg v2 palette 守卫', () => {
  const outputView = read('src/components/v2/OutputView.tsx');
  const outputStrip = read('src/components/v2/OutputStrip.tsx');
  assert.match(outputStrip, /接着上次/);
  assert.match(outputView, /语音口述/);
  assert.match(outputView, /让 AI 递一句/);
  assert.match(outputView, /直接存下来/);
  assert.match(outputView, /深度追问/);
  assert.match(outputView, /加入复习排程/);

  const libraryView = read('src/components/v2/LibraryView.tsx');
  for (const label of ['卡片', '书架', '编程', '英语', '复盘']) {
    assert.ok(libraryView.includes(label), `LibraryView 应包含子分区 ${label}`);
  }

  const fitnessView = read('src/components/v2/FitnessView.tsx');
  const bodyPr = read('src/components/v2/fitness/BodyPrSection.tsx');
  assert.match(fitnessView, /身体与PR/);
  assert.match(bodyPr, /MuscleAnatomySvg/);
  assert.match(bodyPr, /palette="v2"/);

  const settings = read('src/components/v2/SettingsSheet.tsx');
  for (const label of ['AI 网关', '后台推送', '同步队列', '导出 JSON 备份']) {
    assert.ok(settings.includes(label), `SettingsSheet 应包含 ${label}`);
  }

  const v2Css = read('src/app/v2.css');
  assert.match(v2Css, /--v2-font-serif/);
  assert.match(v2Css, /\.v2-serif/);
  assert.match(v2Css, /\.v2-serif-title/);

  // MuscleAnatomySvg 默认 palette legacy，v2 分支使用 var(--v2-*)
  const anatomy = read('src/components/fitness/MuscleAnatomySvg.tsx');
  assert.match(anatomy, /palette\s*=\s*'legacy'/);
  assert.match(anatomy, /const isV2 = palette === 'v2'/);
  assert.match(anatomy, /var\(--v2-accent\)/);
  assert.match(anatomy, /var\(--v2-heat-2\)/);
  assert.match(anatomy, /var\(--v2-well\)/);
  assert.match(anatomy, /var\(--v2-line-strong\)/);
});
