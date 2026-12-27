import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  aggregateVaultTags,
  buildLocalReviewCard,
  computeUpdatedSrsPayload,
  extractVaultItem,
  filterAndSortDueVaultItems,
  formatVaultCardMarkdown,
  isMicroLogRecord,
  matchesVaultQuery,
  mergeAndDedupReviewCards,
} = await import('../src/lib/local-srs.ts');

const { computeDeltaPct, computeWeeklyInsights } = await import(
  '../src/lib/weekly-insights.ts'
);

const { buildWeeklyReviewPrompt, CHECKOUT_PROTOCOL_BLOCK } = await import(
  '../src/lib/prompts.ts'
);

const { isValidDateString } = await import('../src/lib/supabase.ts');

test('isValidDateString rejects calendar rollover dates like 2026-02-31 and non-leap Feb 29', () => {
  assert.equal(isValidDateString('2026-02-28'), true);
  assert.equal(isValidDateString('2024-02-29'), true);
  assert.equal(isValidDateString('2026-02-29'), false);
  assert.equal(isValidDateString('2026-02-31'), false);
  assert.equal(isValidDateString('2026-04-31'), false);
  assert.equal(isValidDateString('2026-13-01'), false);
});

test('isMicroLogRecord detects workout, book progress, vocab micro-logs vs real checkouts', () => {
  assert.equal(
    isMicroLogRecord({
      title: '胸日 · 平板卧推 80kg × 8',
      raw_payload: { source: 'v2_fitness_log', workout_log_id: 'abc-123' },
    }),
    true,
  );
  assert.equal(
    isMicroLogRecord({
      title: '推进《原则》至 40% (+20页)',
      raw_payload: { source: 'book_progress' },
    }),
    true,
  );
  assert.equal(
    isMicroLogRecord({
      title: '推进《原则》至 40% (+20页)',
      raw_payload: null,
    }),
    true,
  );
  assert.equal(
    isMicroLogRecord({
      title: '英语滑卡复习 5 词',
      raw_payload: { source: 'vocab_flashcard_session' },
    }),
    true,
  );
  assert.equal(
    isMicroLogRecord({
      title: '《原则》第3章：极度透明机制边界',
      raw_payload: {
        source_type: 'reading',
        takeaways: ['结论1', '结论2'],
        review_question: '什么时候极度透明会失效？',
      },
    }),
    false,
  );
  // Completed book milestones must stay visible (not hidden by legacy progress regex)
  assert.equal(
    isMicroLogRecord({
      title: '完读《原则》100% (+20页)',
      raw_payload: { source: 'book_finished' },
    }),
    false,
  );
});

test('mergeAndDedupReviewCards keeps identical titles across different pillars', () => {
  const merged = mergeAndDedupReviewCards(
    [
      {
        id: 'n-thinking',
        source: 'notion',
        title: '周复盘',
        pillar: 'thinking',
        review_question: 'Q',
        takeaways: ['T'],
        action_scenario: '',
        loot_summary: 'S',
        tags: [],
        review_stage: 0,
        next_review_date: '2026-12-25',
        last_reviewed_at: null,
        notion_url: null,
        created_at: '2026-12-24T00:00:00Z',
      },
    ],
    [
      buildLocalReviewCard(
        extractVaultItem(
          {
            id: 'l-coding',
            log_date: '2026-12-23',
            pillar: 'coding',
            title: '周复盘',
            loot_summary: 'coding weekly',
            xp_earned: 30,
            notion_url: null,
            doc_ref: null,
            raw_payload: null,
            created_at: '2026-12-23T00:00:00Z',
          },
          '2026-12-25',
        ),
      ),
    ],
    5,
  );
  assert.equal(merged.length, 2);
});

test('extractVaultItem computes default D+1 schedule, custom _srs, and force_enrolled override', () => {
  const row = {
    id: '00000000-0000-4000-8000-000000000001',
    log_date: '2026-12-20',
    pillar: 'coding',
    title: 'Promise.allSettled 写隔离',
    loot_summary: '主库先落盘，外部通道并发隔离',
    xp_earned: 30,
    notion_url: null,
    doc_ref: null,
    raw_payload: {
      takeaways: ['Supabase 优先落库', '外部失败不阻塞主响应'],
      tags: ['并发', 'Next.js', '并发'],
      action_scenario: '多系统双写接口',
      review_question: '为什么不能直接用 Promise.all？',
      full_notes: '## 笔记\n详细内容',
      source_type: 'coding',
    },
    created_at: '2026-12-20T10:00:00.000Z',
  };

  const item = extractVaultItem(row, '2026-12-25');
  assert.equal(item.srs.stage, 0);
  assert.equal(item.srs.next_review_date, '2026-12-21');
  assert.equal(item.srs.eligible, true);
  assert.equal(item.srs.is_due, true);
  assert.deepEqual(item.tags, ['并发', 'Next.js']);

  // Micro-log defaults to ineligible unless force_enrolled
  const microRow = {
    ...row,
    id: '00000000-0000-4000-8000-000000000002',
    title: '推进《深度工作》至 30% (+15页)',
    raw_payload: { source: 'book_progress' },
  };
  assert.equal(extractVaultItem(microRow, '2026-12-25').srs.eligible, false);

  const enrolledMicro = {
    ...microRow,
    raw_payload: {
      source: 'book_progress',
      _srs: { stage: 0, next_review_date: '2026-12-25', force_enrolled: true },
    },
  };
  const enrolledItem = extractVaultItem(enrolledMicro, '2026-12-25');
  assert.equal(enrolledItem.srs.eligible, true);
  assert.equal(enrolledItem.srs.is_due, true);
});

test('computeUpdatedSrsPayload advances intervals, resets on forgot, and enqueues without losing fields', () => {
  const existing = {
    takeaways: ['A', 'B'],
    tags: ['SRS'],
    custom_key: 'keep-me',
  };

  const s1 = computeUpdatedSrsPayload(existing, 'remembered', '2026-12-25');
  assert.equal(s1.newStage, 1);
  assert.equal(s1.nextReviewDate, '2026-12-28'); // +3d
  assert.equal(s1.nextRawPayload.custom_key, 'keep-me');
  assert.equal(s1.nextRawPayload._srs.review_count, 1);

  const s2 = computeUpdatedSrsPayload(s1.nextRawPayload, 'remembered', '2026-12-28');
  assert.equal(s2.newStage, 2);
  assert.equal(s2.nextReviewDate, '2027-01-04'); // +7d

  const s3 = computeUpdatedSrsPayload(s2.nextRawPayload, 'remembered', '2027-01-04');
  assert.equal(s3.newStage, 3);
  assert.equal(s3.nextReviewDate, '2027-01-18'); // +14d

  const s4 = computeUpdatedSrsPayload(s3.nextRawPayload, 'remembered', '2027-01-18');
  assert.equal(s4.newStage, 4);
  assert.equal(s4.nextReviewDate, '2027-02-17'); // +30d

  const enqueued = computeUpdatedSrsPayload(s4.nextRawPayload, 'enqueue_today', '2026-12-25');
  assert.equal(enqueued.newStage, 4);
  assert.equal(enqueued.nextReviewDate, '2026-12-25');
  assert.equal(enqueued.nextRawPayload._srs.force_enrolled, true);
  assert.equal(enqueued.nextRawPayload._srs.review_count, 4);
  assert.equal(enqueued.nextRawPayload.custom_key, 'keep-me');

  const forgot = computeUpdatedSrsPayload(enqueued.nextRawPayload, 'forgot', '2026-12-25');
  assert.equal(forgot.newStage, 0);
  assert.equal(forgot.nextReviewDate, '2026-12-26'); // +1d
  assert.equal(forgot.nextRawPayload._srs.review_count, 5);
});

test('mergeAndDedupReviewCards prefers Notion cards on duplicate URL/title and sorts overdue first', () => {
  const notionCards = [
    {
      id: 'n1',
      source: 'notion',
      title: 'React 渲染隔离',
      pillar: 'coding',
      review_question: 'Q1',
      takeaways: ['T1'],
      action_scenario: '',
      loot_summary: 'S1',
      tags: [],
      review_stage: 1,
      next_review_date: '2026-12-24',
      last_reviewed_at: null,
      notion_url: 'https://www.notion.so/abc123/',
      created_at: '2026-12-20T00:00:00Z',
    },
  ];
  const localCards = [
    buildLocalReviewCard(
      extractVaultItem(
        {
          id: 'l-dup-title',
          log_date: '2026-12-20',
          pillar: 'coding',
          title: '  react   渲染隔离 ',
          loot_summary: 'dup',
          xp_earned: 30,
          notion_url: null,
          doc_ref: null,
          raw_payload: { _srs: { next_review_date: '2026-12-20' } },
          created_at: '2026-12-20T01:00:00Z',
        },
        '2026-12-25',
      ),
    ),
    buildLocalReviewCard(
      extractVaultItem(
        {
          id: 'l-dup-url',
          log_date: '2026-12-19',
          pillar: 'coding',
          title: '不同标题但同 URL',
          loot_summary: 'dup',
          xp_earned: 30,
          notion_url: 'https://www.notion.so/abc123',
          doc_ref: null,
          raw_payload: { _srs: { next_review_date: '2026-12-19' } },
          created_at: '2026-12-19T01:00:00Z',
        },
        '2026-12-25',
      ),
    ),
    buildLocalReviewCard(
      extractVaultItem(
        {
          id: 'l-overdue',
          log_date: '2026-12-18',
          pillar: 'reading',
          title: '反脆弱杠铃策略',
          loot_summary: '两端配置',
          xp_earned: 30,
          notion_url: null,
          doc_ref: null,
          raw_payload: { _srs: { next_review_date: '2026-12-21' } },
          created_at: '2026-12-18T01:00:00Z',
        },
        '2026-12-25',
      ),
    ),
  ];

  const merged = mergeAndDedupReviewCards(notionCards, localCards, 5);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'l-overdue');
  assert.equal(merged[1].id, 'n1');
  assert.equal(merged[1].source, 'notion');
});

test('matchesVaultQuery handles multi-term search across fields', () => {
  const item = extractVaultItem(
    {
      id: 'q1',
      log_date: '2026-12-24',
      pillar: 'reading',
      title: '《影响力》社会认同',
      loot_summary: '不确定时人们倾向模仿多数人',
      xp_earned: 30,
      notion_url: null,
      doc_ref: null,
      raw_payload: {
        tags: ['心理学'],
        source_name: '影响力',
        chapter: '第4章',
        full_notes: '反例：独立判断与逆向投资',
      },
      created_at: '2026-12-24T08:00:00Z',
    },
    '2026-12-25',
  );
  assert.equal(matchesVaultQuery(item, '影响力 逆向投资'), true);
  assert.equal(matchesVaultQuery(item, '心理学 第4章'), true);
  assert.equal(matchesVaultQuery(item, '影响力 不存在词'), false);
});

test('computeWeeklyInsights calculates WoW deltas, weakest pillar, milestones, and Gemini prompt', () => {
  assert.equal(computeDeltaPct(0, 0), null);
  assert.equal(computeDeltaPct(40, 0), 100);
  assert.equal(computeDeltaPct(150, 100), 50);
  assert.equal(computeDeltaPct(75, 100), -25);

  const insights = computeWeeklyInsights({
    today: '2026-12-25',
    dailyTargets: { english: 60, coding: 60, reading: 60, fitness: 60 },
    userStats: {
      id: 1,
      total_xp: 520,
      current_streak: 3,
      best_streak: 5,
      shield_remaining: 1,
      last_perfect_date: '2026-12-25',
      updated_at: '2026-12-25T10:00:00Z',
    },
    focusSessions: [
      { pillar: 'coding', duration_minutes: 180, xp_earned: 45, created_at: '2026-12-24T04:00:00Z' },
      { pillar: 'english', duration_minutes: 60, xp_earned: 15, created_at: '2026-12-25T04:00:00Z' },
      { pillar: 'coding', duration_minutes: 120, xp_earned: 30, created_at: '2026-12-15T04:00:00Z' },
    ],
    dailyLogs: [
      {
        id: 'd1',
        log_date: '2026-12-24',
        pillar: 'coding',
        title: 'Zod 严格契约边界校验',
        loot_summary: '所有入口先校验后入库',
        xp_earned: 30,
        notion_url: null,
        doc_ref: null,
        raw_payload: { takeaways: ['防脏数据穿透'], tags: ['TypeScript', 'Zod'] },
        created_at: '2026-12-24T06:00:00Z',
      },
      {
        id: 'd2',
        log_date: '2026-12-25',
        pillar: 'english',
        title: '不背单词 40 词',
        loot_summary: '完成复习与造句',
        xp_earned: 30,
        notion_url: null,
        doc_ref: null,
        raw_payload: { takeaways: ['强化高频动词搭配'], tags: ['英语'] },
        created_at: '2026-12-25T05:00:00Z',
      },
      {
        id: 'd-prev',
        log_date: '2026-12-15',
        pillar: 'coding',
        title: '上周记录',
        loot_summary: '上周摘要',
        xp_earned: 30,
        notion_url: null,
        doc_ref: null,
        raw_payload: null,
        created_at: '2026-12-15T05:00:00Z',
      },
    ],
    workoutLogs: [
      { log_date: '2026-12-23', exercise_name: '平板卧推', weight_kg: 80, reps: 8, sets: 4, is_pr: true },
    ],
    fitnessDaily: [
      { log_date: '2026-12-20', bodyweight_kg: 72.5, protein_taken: true, creatine_taken: true },
      { log_date: '2026-12-25', bodyweight_kg: 72.0, protein_taken: true, creatine_taken: false },
    ],
    vocabCards: [
      { stage: 4, next_review_date: '2027-01-10' },
      { stage: 0, next_review_date: '2026-12-24' },
    ],
    codingMilestones: [{ status: 'done' }, { status: 'todo' }],
    books: [{ status: 'reading' }, { status: 'finished' }],
    inboxPendingCount: 3,
  });

  assert.equal(insights.summary.current_minutes, 240);
  assert.equal(insights.summary.prev_minutes, 120);
  assert.equal(insights.summary.minutes_delta_pct, 100);
  assert.equal(insights.summary.current_xp, 120); // 45 + 15 + 30 + 30
  assert.equal(insights.summary.active_days, 3); // Dec 23 workout + Dec 24 + Dec 25
  assert.equal(insights.diagnosis.strongest_pillar, 'coding');
  assert.equal(insights.diagnosis.weakest_pillar, 'reading');
  assert.equal(insights.milestones.fitness_sets_7d, 4);
  assert.equal(insights.milestones.fitness_prs_7d, 1);
  assert.equal(insights.milestones.bodyweight_delta_kg, -0.5);
  assert.equal(insights.milestones.vocab_mastered, 1);
  assert.equal(insights.milestones.vocab_due, 1);
  assert.equal(insights.milestones.coding_done, 1);
  assert.equal(insights.milestones.books_reading, 1);
  assert.equal(insights.milestones.inbox_pending, 3);
  assert.equal(insights.highlights.length, 2);

  const prompt = buildWeeklyReviewPrompt(insights);
  assert.ok(prompt.includes('240 分钟'));
  assert.ok(prompt.includes('平板卧推 80kg × 8'));
  assert.ok(prompt.includes('Zod 严格契约边界校验'));
  assert.ok(prompt.includes(CHECKOUT_PROTOCOL_BLOCK.slice(0, 40)));
});

test('filterAndSortDueVaultItems surfaces older due cards beyond 40-item page cap in overdue-first order', () => {
  const today = '2026-12-26';
  const rows = [];

  // 45 recent cards NOT due yet (next_review_date in future)
  for (let i = 0; i < 45; i += 1) {
    rows.push(
      extractVaultItem(
        {
          id: `00000000-0000-4000-8000-${String(100 + i).padStart(12, '0')}`,
          log_date: '2026-12-25',
          pillar: i % 2 === 0 ? 'coding' : 'reading',
          title: `近期新卡 #${i + 1}`,
          loot_summary: '尚未到期',
          xp_earned: 30,
          notion_url: null,
          doc_ref: null,
          raw_payload: {
            tags: ['近期'],
            _srs: { stage: 2, next_review_date: '2027-01-05' },
          },
          created_at: `2026-12-25T10:${String(i % 60).padStart(2, '0')}:00.000Z`,
        },
        today,
      ),
    );
  }

  // 5 older due cards (past index 40!) with different overdue dates + 1 ineligible micro-log
  const overdueSpecs = [
    { id: 'due-mid', date: '2026-12-24', next: '2026-12-25', title: '逾期1天卡' },
    { id: 'due-oldest', date: '2026-12-10', next: '2026-12-20', title: '最久逾期卡' },
    { id: 'due-today-early', date: '2026-12-22', next: '2026-12-26', title: '今日到期旧卡', createdAt: '2026-12-22T08:00:00.000Z' },
    { id: 'due-today-late', date: '2026-12-22', next: '2026-12-26', title: '今日到期新卡', createdAt: '2026-12-22T18:00:00.000Z' },
  ];
  for (const spec of overdueSpecs) {
    rows.push(
      extractVaultItem(
        {
          id: spec.id,
          log_date: spec.date,
          pillar: 'thinking',
          title: spec.title,
          loot_summary: `摘要：${spec.title}`,
          xp_earned: 30,
          notion_url: null,
          doc_ref: null,
          raw_payload: {
            tags: ['复利', 'SRS'],
            _srs: { stage: 1, next_review_date: spec.next },
          },
          created_at: spec.createdAt ?? `${spec.date}T12:00:00.000Z`,
        },
        today,
      ),
    );
  }
  rows.push(
    extractVaultItem(
      {
        id: 'micro-not-enrolled',
        log_date: '2026-12-10',
        pillar: 'fitness',
        title: '胸日 · 平板卧推 80kg × 8',
        loot_summary: '微打卡',
        xp_earned: 10,
        notion_url: null,
        doc_ref: null,
        raw_payload: { source: 'v2_fitness_log', workout_log_id: 'w1' },
        created_at: '2026-12-10T12:00:00.000Z',
      },
      today,
    ),
  );

  // Confirm first 40 newest items have 0 due cards (reproducing the R1 pagination gap)
  assert.equal(rows.slice(0, 40).filter((item) => item.srs.is_due).length, 0);

  // Server-side due_only helper finds all 4 due items sorted overdue-first, skipping micro-log
  const due = filterAndSortDueVaultItems(rows);
  assert.deepEqual(
    due.map((d) => d.id),
    ['due-oldest', 'due-mid', 'due-today-late', 'due-today-early'],
  );
});

test('Vault archive multi-filtering, tag aggregation, modal markdown export, and enqueue→review lifecycle', () => {
  const today = '2026-12-26';
  const baseRow = {
    id: '00000000-0000-4000-8000-000000000099',
    log_date: '2026-12-25',
    pillar: 'coding',
    title: 'React 状态隔离与不可变更新',
    loot_summary: '避免共享引用导致静默跳渲染',
    xp_earned: 30,
    notion_url: null,
    doc_ref: null,
    raw_payload: {
      tags: ['React', '架构'],
      takeaways: ['派生状态优先用 useMemo', '事件回写保持不可变'],
      action_scenario: '复杂筛选表格与弹窗同步',
      review_question: '为什么直接 mutate 数组会让 memo 子组件失效？',
      full_notes: '## 核心结论\n- `Object.is` 浅比较无法感知原地修改',
      _srs: { stage: 2, next_review_date: '2027-01-10', review_count: 2 },
    },
    created_at: '2026-12-25T10:00:00.000Z',
  };

  const initialItem = extractVaultItem(baseRow, today);
  assert.equal(initialItem.srs.is_due, false);
  assert.equal(matchesVaultQuery(initialItem, 'React Object.is'), true);
  assert.equal(matchesVaultQuery(initialItem, 'React 不存在'), false);

  const tags = aggregateVaultTags([initialItem], 10);
  assert.equal(tags.length, 2);
  assert.equal(tags[0].count, 1);

  const md = formatVaultCardMarkdown(initialItem);
  assert.ok(md.includes('# React 状态隔离与不可变更新'));
  assert.ok(md.includes('#React #架构'));
  assert.ok(md.includes('为什么直接 mutate 数组会让 memo 子组件失效？'));

  // Enqueue into today's blind box without losing edited fields
  const enqueued = computeUpdatedSrsPayload(baseRow.raw_payload, 'enqueue_today', today);
  const enqueuedItem = extractVaultItem(
    { ...baseRow, raw_payload: enqueued.nextRawPayload },
    today,
  );
  assert.equal(enqueuedItem.srs.is_due, true);
  assert.equal(enqueuedItem.srs.next_review_date, today);
  assert.deepEqual(enqueuedItem.takeaways, ['派生状态优先用 useMemo', '事件回写保持不可变']);

  // Mark remembered -> exits due queue and advances stage
  const reviewed = computeUpdatedSrsPayload(enqueued.nextRawPayload, 'remembered', today);
  const reviewedItem = extractVaultItem(
    { ...baseRow, raw_payload: reviewed.nextRawPayload },
    today,
  );
  assert.equal(reviewedItem.srs.is_due, false);
  assert.ok(reviewedItem.srs.stage > initialItem.srs.stage);
  assert.ok(reviewedItem.srs.next_review_date > today);
});
