import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  buildBookTocWarmupPrompt,
  buildChapterSocraticPrompt,
  matchChapterByProgress,
  parseBookTocInput,
  parseReadingProgressQuery,
} = await import('../src/lib/book-toc.ts');

const {
  buildCodingCompanionStartPrompt,
  buildCodingDebriefPrompt,
} = await import('../src/lib/coding-companion.ts');

const {
  computeProgressiveOverloadTarget,
  computeWorkoutSessionSummary,
  findSameMuscleAlternatives,
} = await import('../src/lib/fitness-overload.ts');

const {
  buildSentenceMiningWarmupPrompt,
  parseLabVocabJsonOrMarkdown,
  resolveEnglishLabUrl,
} = await import('../src/lib/english-lab.ts');

const {
  computeIdentityVotes,
  computeKnowledgeLoopStats,
  computeNeverMissTwiceStatus,
  computeWeeklyLogsCountFromHeatmap,
  formatNeverMissTwiceBanner,
} = await import('../src/lib/atomic-habits.ts');

const { computeWeeklyInsights } = await import('../src/lib/weekly-insights.ts');
const { DEFAULT_ENGLISH_SITE_URL } = await import('../src/lib/supabase.ts');

const { resolveOrderedAiProviders } = await import('../src/lib/ai-launch.ts');
const { CHECKOUT_PROTOCOL_BLOCK } = await import('../src/lib/prompts.ts');

// ============================================================================
// 1. Reading Book TOC Parser, Matcher & Socratic Builder
// ============================================================================

test('parseBookTocInput parses JSON with fences/trailing commas and Markdown text lines', () => {
  const jsonText = `\`\`\`json
[
  { "chapter": "第 1 章", "startPage": 1, "endPage": 34, "title": "复利的惊人力量", "keywords": ["1% 改进", "势能平台期"] },
  { "chapter": "第 2 章", "startPage": 35, "endPage": 62, "title": "习惯塑造身份", "keywords": ["身份投票", "习惯回路"], }
]
\`\`\``;
  const fromJson = parseBookTocInput(jsonText);
  assert.equal(fromJson.length, 2);
  assert.equal(fromJson[0].chapter, '第 1 章');
  assert.equal(fromJson[0].startPage, 1);
  assert.equal(fromJson[0].endPage, 34);
  assert.deepEqual(fromJson[1].keywords, ['身份投票', '习惯回路']);

  const textToc = [
    '- 第 1 章 复利的惊人力量 1-34页 | 复利、临界点',
    '- 第 2 章 习惯塑造身份 p.35 | 身份投票、三层模型',
    '- 第 3 章 四步建立习惯 p.63-92 | 提示、渴求、反应、奖赏',
  ].join('\n');
  const fromText = parseBookTocInput(textToc);
  assert.equal(fromText.length, 3);
  // Auto-inferred endPage for chapter 2 from chapter 3 startPage - 1
  assert.equal(fromText[1].startPage, 35);
  assert.equal(fromText[1].endPage, 62);
  assert.deepEqual(fromText[2].keywords, ['提示', '渴求', '反应', '奖赏']);
});

test('parseReadingProgressQuery & matchChapterByProgress match page ranges and chapter labels', () => {
  const toc = parseBookTocInput(
    [
      '第 1 章 复利起点 p.1-40 | 复利',
      '第 2 章 身份投票 p.41-85 | 身份、习惯',
      '第 3 章 四定律框架 p.86-130 | 显而易见、简便易行',
    ].join('\n'),
  );

  const qRange = parseReadingProgressQuery('80 到 120 页');
  assert.equal(qRange.startPage, 80);
  assert.equal(qRange.endPage, 120);

  const matchedRange = matchChapterByProgress(toc, '80 到 120 页');
  assert.equal(matchedRange.length, 2);
  assert.equal(matchedRange[0].chapter, '第 2 章');
  assert.equal(matchedRange[1].chapter, '第 3 章');

  const matchedChapter = matchChapterByProgress(toc, '第 2 章');
  assert.equal(matchedChapter.length, 1);
  assert.equal(matchedChapter[0].title, '身份投票');
});

test('buildBookTocWarmupPrompt & buildChapterSocraticPrompt include chapter context and checkout protocol', () => {
  const warmup = buildBookTocWarmupPrompt('原子习惯', '詹姆斯·克利尔');
  assert.match(warmup, /原子习惯/);
  assert.match(warmup, /"startPage"/);

  const socratic = buildChapterSocraticPrompt({
    bookTitle: '原子习惯',
    chapterLabel: '第 2 章 习惯塑造身份',
    pageRangeLabel: 'p.35-62',
    keywords: ['身份投票', '行为改变三层模型'],
    rawThoughts: '每次行动都是在为想成为的人投票',
    confusion: '为什么单纯设定目标经常坚持不下去',
  });
  assert.match(socratic, /《原子习惯》/);
  assert.match(socratic, /身份投票/);
  assert.match(socratic, /p\.35-62/);
  assert.match(socratic, /为什么单纯设定目标经常坚持不下去/);
  assert.ok(socratic.includes(CHECKOUT_PROTOCOL_BLOCK));
});

// ============================================================================
// 2. Coding Companion Prompt Builders
// ============================================================================

test('buildCodingCompanionStartPrompt enforces no-full-code and L1-L3 hints across all 4 modes', () => {
  for (const mode of ['book', 'video', 'project', 'debug']) {
    const prompt = buildCodingCompanionStartPrompt({
      mode,
      topic: 'IndexedDB 离线写队列幂等键设计',
      sourceUrl: 'https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API',
      milestonePhase: 'Phase 3 · 并发与可靠性',
    });
    assert.match(prompt, /严禁直接喂完整可运行代码/);
    assert.match(prompt, /L1 → L3/);
    assert.match(prompt, /IndexedDB 离线写队列幂等键设计/);
    assert.ok(prompt.includes(CHECKOUT_PROTOCOL_BLOCK));
  }
});

test('buildCodingDebriefPrompt bundles micro-notes by tag and focus duration', () => {
  const debrief = buildCodingDebriefPrompt({
    mode: 'debug',
    topic: 'Next.js Hydration Mismatch 排查',
    focusMinutes: 40,
    notes: [
      {
        id: 'n1',
        tag: 'error',
        content: '服务端渲染日期与客户端时区不一致导致 text mismatch',
        topic: 'Next.js Hydration Mismatch 排查',
        mode: 'debug',
        createdAt: '2026-12-26T10:00:00.000Z',
      },
      {
        id: 'n2',
        tag: 'insight',
        content: '首屏依赖浏览器 localStorage 的值需通过 useSyncExternalStore 提供稳定 server snapshot',
        topic: 'Next.js Hydration Mismatch 排查',
        mode: 'debug',
        createdAt: '2026-12-26T10:12:00.000Z',
      },
    ],
  });
  assert.match(debrief, /40 分钟/);
  assert.match(debrief, /### 报错（1 条）/);
  assert.match(debrief, /### 关键领悟（1 条）/);
  assert.match(debrief, /useSyncExternalStore/);
  assert.ok(debrief.includes(CHECKOUT_PROTOCOL_BLOCK));
});

// ============================================================================
// 3. Fitness Progressive Overload, Same-Muscle Swap & Workout Summary
// ============================================================================

test('computeProgressiveOverloadTarget calculates +2.5kg and +1 rep targets for barbell & bodyweight', () => {
  const barbell = computeProgressiveOverloadTarget({
    exercise_name: '平板卧推',
    normalized_key: '平板卧推',
    last: {
      log_id: '1',
      log_date: '2026-12-26',
      weight_kg: 80,
      reps: 8,
      sets: 3,
      estimated_1rm: 101.3,
      created_at: '2026-12-26T09:00:00Z',
    },
    previous_session: {
      log_id: '0',
      log_date: '2026-12-22',
      weight_kg: 77.5,
      reps: 8,
      sets: 3,
      estimated_1rm: 98.2,
      created_at: '2026-12-22T09:00:00Z',
    },
    best_pr: {
      log_id: '1',
      log_date: '2026-12-26',
      weight_kg: 80,
      reps: 8,
      sets: 3,
      estimated_1rm: 101.3,
      created_at: '2026-12-26T09:00:00Z',
    },
    max_weight: {
      log_id: '1',
      log_date: '2026-12-26',
      weight_kg: 80,
      reps: 8,
      sets: 3,
      estimated_1rm: 101.3,
      created_at: '2026-12-26T09:00:00Z',
    },
    total_entries: 2,
  });

  assert.ok(barbell);
  assert.equal(barbell.referenceLabel, '上次训练');
  assert.equal(barbell.lastWeightKg, 77.5);
  assert.equal(barbell.targetWeightKg, 80);
  assert.equal(barbell.targetReps, 9);
  assert.equal(barbell.isBodyweight, false);

  const bodyweight = computeProgressiveOverloadTarget({
    exercise_name: '引体向上',
    normalized_key: '引体向上',
    last: {
      log_id: '2',
      log_date: '2026-12-25',
      weight_kg: 0,
      reps: 10,
      sets: 4,
      estimated_1rm: 0,
      created_at: '2026-12-25T09:00:00Z',
    },
    previous_session: null,
    best_pr: {
      log_id: '2',
      log_date: '2026-12-25',
      weight_kg: 0,
      reps: 10,
      sets: 4,
      estimated_1rm: 0,
      created_at: '2026-12-25T09:00:00Z',
    },
    max_weight: {
      log_id: '2',
      log_date: '2026-12-25',
      weight_kg: 0,
      reps: 10,
      sets: 4,
      estimated_1rm: 0,
      created_at: '2026-12-25T09:00:00Z',
    },
    total_entries: 1,
  });

  assert.ok(bodyweight);
  assert.equal(bodyweight.isBodyweight, true);
  assert.equal(bodyweight.targetReps, 11);
});

test('findSameMuscleAlternatives returns 2-3 distinct same-muscle substitutes', () => {
  const alts = findSameMuscleAlternatives('平板卧推', 3);
  assert.equal(alts.length, 3);
  assert.ok(alts.every((a) => a.muscleGroup === 'chest' && a.name !== '平板卧推'));
});

test('computeWorkoutSessionSummary computes total volume kg, sets, PR count and markdown report', () => {
  const summary = computeWorkoutSessionSummary(
    [
      {
        id: 'w1',
        log_date: '2026-12-26',
        split_type: 'chest',
        exercise_name: '平板卧推',
        weight_kg: 80,
        reps: 8,
        sets: 3,
        is_pr: true,
        notes: null,
        created_at: '2026-12-26T10:00:00Z',
      },
      {
        id: 'w2',
        log_date: '2026-12-26',
        split_type: 'chest',
        exercise_name: '上斜哑铃卧推',
        weight_kg: 30,
        reps: 10,
        sets: 4,
        is_pr: false,
        notes: null,
        created_at: '2026-12-26T10:20:00Z',
      },
    ],
    '胸',
    '2026-12-26',
  );

  // 80*8*3 = 1920, 30*10*4 = 1200 -> 3120
  assert.equal(summary.totalVolumeKg, 3120);
  assert.equal(summary.totalSets, 7);
  assert.equal(summary.prCount, 1);
  assert.deepEqual(summary.muscleGroups, ['胸']);
  assert.match(summary.markdown, /3,120 kg/);
  assert.ok(summary.aiReviewPrompt.includes(CHECKOUT_PROTOCOL_BLOCK));
});

// ============================================================================
// 4. English CET-4 Lab URL, JSON/Markdown Parser & Sentence Mining
// ============================================================================

test('resolveEnglishLabUrl derives /lab safely and rejects non-http protocols and embedded credentials', () => {
  assert.equal(
    resolveEnglishLabUrl('https://cet4.example.com/', ''),
    'https://cet4.example.com/lab',
  );
  assert.equal(
    resolveEnglishLabUrl('https://cet4.example.com/lab', ''),
    'https://cet4.example.com/lab',
  );
  assert.equal(
    resolveEnglishLabUrl('https://cet4.example.com', 'https://lab.example.org/practice'),
    'https://lab.example.org/practice',
  );
  assert.equal(resolveEnglishLabUrl('javascript:alert(1)', ''), '');
  assert.equal(resolveEnglishLabUrl('javascript://alert(1)', ''), '');
  assert.equal(resolveEnglishLabUrl('file:///etc/passwd', ''), '');
  assert.equal(resolveEnglishLabUrl('data:text/html,<script>alert(1)</script>', ''), '');
  assert.equal(resolveEnglishLabUrl('https://user:secret@example.com/lab', ''), '');
});

test('parseLabVocabJsonOrMarkdown parses JSON cards and Markdown tables preserving example sentences', () => {
  const fromJson = parseLabVocabJsonOrMarkdown(`\`\`\`json
[
  {
    "word": "ubiquitous",
    "phonetic": "/juːˈbɪk.wɪ.təs/",
    "meaning": "无处不在的",
    "example": "AI tools are becoming ubiquitous in software workflows."
  }
]
\`\`\``);
  assert.ok(fromJson);
  assert.equal(fromJson.length, 1);
  assert.equal(fromJson[0].word, 'ubiquitous');
  assert.match(fromJson[0].example ?? '', /software workflows/);

  const fromMd = parseLabVocabJsonOrMarkdown([
    '| word | meaning | example |',
    '| --- | --- | --- |',
    '| **resilient** | 有韧性的 | Systems must stay resilient under load. |',
  ].join('\n'));
  assert.ok(fromMd);
  assert.equal(fromMd.length, 1);
  assert.equal(fromMd[0].word, 'resilient');
  assert.equal(fromMd[0].example, 'Systems must stay resilient under load.');

  const warmup = buildSentenceMiningWarmupPrompt([
    {
      word: 'resilient',
      meaning: '有韧性的',
      example: 'Systems must stay resilient under load.',
      deck: 'cet4',
    },
  ]);
  assert.match(warmup, /Sentence Mining/);
  assert.match(warmup, /Systems must stay resilient under load/);
  assert.ok(warmup.includes(CHECKOUT_PROTOCOL_BLOCK));
});

// ============================================================================
// 5. Global Atomic Habits Four Laws & Multi-AI Ordering
// ============================================================================

test('computeNeverMissTwiceStatus gently flags pillars idle yesterday and today without shaming active ones', () => {
  const weekly = [
    {
      date: '2026-12-25',
      english: 0,
      coding: 45,
      reading: 0,
      thinking: 0,
      fitness: 0,
      total_minutes: 45,
    },
    {
      date: '2026-12-26',
      english: 0,
      coding: 0,
      reading: 15,
      thinking: 0,
      fitness: 0,
      total_minutes: 15,
    },
  ];

  const pillars = {
    english: { pillar: 'english', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, logs_count: 0 },
    coding: { pillar: 'coding', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, logs_count: 0 },
    reading: { pillar: 'reading', focused_minutes: 15, target_minutes: 60, completion_percent: 25, completed: false, logs_count: 1 },
    fitness: { pillar: 'fitness', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: true, logs_count: 1 },
  };

  const result = computeNeverMissTwiceStatus(weekly, '2026-12-26', pillars);
  const byPillar = Object.fromEntries(result.map((r) => [r.pillar, r]));

  assert.equal(byPillar.english.state, 'at_risk');
  assert.match(byPillar.english.message, /昨天歇了一天/);
  assert.equal(byPillar.coding.state, 'steady');
  assert.equal(byPillar.reading.state, 'saved');
  assert.equal(byPillar.fitness.state, 'saved');
});

test('computeIdentityVotes, computeKnowledgeLoopStats & resolveOrderedAiProviders work cleanly', () => {
  const votes = computeIdentityVotes({
    weekly_pillar_totals: { english: 50, coding: 120, reading: 30, fitness: 60, thinking: 0 },
    weekly_pillar_distribution: [
      { date: '2026-12-25', english: 25, coding: 60, reading: 30, thinking: 0, fitness: 60, total_minutes: 175 },
      { date: '2026-12-26', english: 25, coding: 60, reading: 0, thinking: 0, fitness: 0, total_minutes: 85 },
    ],
    pillars: {
      english: { pillar: 'english', focused_minutes: 25, target_minutes: 60, completion_percent: 42, completed: false, logs_count: 1 },
      coding: { pillar: 'coding', focused_minutes: 60, target_minutes: 60, completion_percent: 100, completed: true, logs_count: 2 },
      reading: { pillar: 'reading', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, logs_count: 0 },
      fitness: { pillar: 'fitness', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, logs_count: 0 },
    },
    today_loot: [],
  });
  assert.equal(votes.length, 4);
  assert.equal(votes.find((v) => v.pillar === 'coding')?.identity, '动手工程师');
  assert.ok((votes.find((v) => v.pillar === 'coding')?.todayVotes ?? 0) >= 2);

  const loop = computeKnowledgeLoopStats({
    pendingInboxCount: 3,
    codingMicroNotesCount: 2,
    weeklyLogsCount: 9,
    dueReviewsCount: 4,
  });
  assert.deepEqual(loop, {
    pendingDraftsCount: 5,
    weeklyCardsCount: 9,
    dueReviewsCount: 4,
  });

  const ordered = resolveOrderedAiProviders({
    ai_providers_order: ['claude', 'deepseek', 'gemini', 'chatgpt'],
    ai_providers_enabled: ['deepseek', 'claude'],
  });
  assert.deepEqual(
    ordered.map((p) => p.id),
    ['claude', 'deepseek'],
  );
});

test('DEFAULT_ENGLISH_SITE_URL points to cet4.suobai.dpdns.org and derives /lab', () => {
  assert.equal(DEFAULT_ENGLISH_SITE_URL, 'https://cet4.suobai.dpdns.org');
  assert.equal(
    resolveEnglishLabUrl(DEFAULT_ENGLISH_SITE_URL, ''),
    'https://cet4.suobai.dpdns.org/lab',
  );
});

test('formatNeverMissTwiceBanner adapts naturally between 1 pillar and multiple pillars', () => {
  const single = formatNeverMissTwiceBanner([
    { pillar: 'coding', state: 'at_risk', message: '' },
    { pillar: 'reading', state: 'steady', message: '' },
  ]);
  assert.equal(single, '编程昨天歇了一天，今天花 2 分钟续上就不算断！');

  const multi = formatNeverMissTwiceBanner([
    { pillar: 'english', state: 'at_risk', message: '' },
    { pillar: 'coding', state: 'at_risk', message: '' },
    { pillar: 'reading', state: 'at_risk', message: '' },
    { pillar: 'fitness', state: 'at_risk', message: '' },
  ]);
  assert.equal(
    multi,
    '昨天歇了一天：英语、编程、阅读、健身。今天花 2 分钟续上，就不算断！',
  );
  assert.equal(formatNeverMissTwiceBanner([]), '');
});

test('Influence book TOC matches "80 到 120 页" to Chapter 2 and generates full Socratic prompt', () => {
  const toc = parseBookTocInput([
    '第 1 章 影响力的武器 p.1-79 | 固定行为模式、触发特征、对比原理',
    '第 2 章 互惠原理 p.80-124 | 互惠规则、负债感、拒绝-退让策略',
    '第 3 章 承诺与一致 p.125-178 | 公开承诺、低球策略',
  ].join('\n'));

  const matched = matchChapterByProgress(toc, '80 到 120 页');
  assert.equal(matched.length, 1);
  assert.equal(matched[0].chapter, '第 2 章');
  assert.equal(matched[0].title, '互惠原理');

  const prompt = buildChapterSocraticPrompt({
    bookTitle: '影响力',
    matchedChapters: matched,
    pageRangeLabel: 'p.80–120',
    rawThoughts: '免费试吃之所以有效，是因为先触发了微小的负债感。',
    confusion: '为什么对方先提无理大要求再退让反而更容易成交？',
  });
  assert.match(prompt, /《影响力》/);
  assert.match(prompt, /第 2 章《互惠原理》/);
  assert.match(prompt, /p\.80–120/);
  assert.match(prompt, /互惠规则、负债感、拒绝-退让策略/);
  assert.match(prompt, /脱稿机制复述/);
  assert.match(prompt, /反例与失效边界/);
  assert.match(prompt, /7 天真实迁移/);
  assert.ok(prompt.includes(CHECKOUT_PROTOCOL_BLOCK));
});

test('Identity votes, Knowledge Loop capsule, and WeeklyInsights stay consistent and update monotonically', () => {
  const today = '2026-12-26';
  const baseLogs = [
    {
      id: 'log-1',
      log_date: '2026-12-25',
      pillar: 'reading',
      title: '《影响力》第 1 章',
      loot_summary: '触发特征与固定行为模式',
      xp_earned: 30,
      tags: ['reading'],
      raw_payload: {},
      created_at: '2026-12-25T10:00:00+08:00',
    },
  ];
  const baseSessions = [
    { pillar: 'reading', duration_minutes: 30, xp_earned: 15, created_at: '2026-12-25T09:00:00+08:00' },
  ];
  const weeklyBefore = computeWeeklyInsights({
    today,
    dailyTargets: { english: 60, coding: 60, reading: 60, fitness: 60 },
    userStats: null,
    focusSessions: baseSessions,
    dailyLogs: baseLogs,
    workoutLogs: [],
    fitnessDaily: [],
    vocabCards: [],
    codingMilestones: [],
    books: [],
    inboxPendingCount: 2,
  });
  const heatmapBefore = [
    { logs_count: 1 }, // 12-25
    { logs_count: 0 }, // 12-26
  ];
  const loopBefore = computeKnowledgeLoopStats({
    pendingInboxCount: 2,
    codingMicroNotesCount: 1,
    weeklyLogsCount: computeWeeklyLogsCountFromHeatmap(heatmapBefore),
    dueReviewsCount: 1,
  });
  assert.equal(loopBefore.weeklyCardsCount, weeklyBefore.summary.current_logs);

  const votesBefore = computeIdentityVotes({
    weekly_pillar_totals: { english: 0, coding: 0, reading: 30, fitness: 0, thinking: 0 },
    weekly_pillar_distribution: [
      { date: '2026-12-25', english: 0, coding: 0, reading: 30, thinking: 0, fitness: 0, total_minutes: 30 },
      { date: '2026-12-26', english: 0, coding: 0, reading: 0, thinking: 0, fitness: 0, total_minutes: 0 },
    ],
    pillars: {
      english: { pillar: 'english', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, logs_count: 0 },
      coding: { pillar: 'coding', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, logs_count: 0 },
      reading: { pillar: 'reading', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, logs_count: 0 },
      fitness: { pillar: 'fitness', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, logs_count: 0 },
    },
    today_loot: [],
  });

  // Add a new reading checkout & 25m focus today
  const afterLogs = [
    ...baseLogs,
    {
      id: 'log-2',
      log_date: today,
      pillar: 'reading',
      title: '《影响力》第 2 章 互惠原理',
      loot_summary: '拒绝-退让策略机制',
      xp_earned: 30,
      tags: ['reading'],
      raw_payload: {},
      created_at: '2026-12-26T15:00:00+08:00',
    },
  ];
  const afterSessions = [
    ...baseSessions,
    { pillar: 'reading', duration_minutes: 25, xp_earned: 15, created_at: '2026-12-26T14:30:00+08:00' },
  ];
  const weeklyAfter = computeWeeklyInsights({
    today,
    dailyTargets: { english: 60, coding: 60, reading: 60, fitness: 60 },
    userStats: null,
    focusSessions: afterSessions,
    dailyLogs: afterLogs,
    workoutLogs: [],
    fitnessDaily: [],
    vocabCards: [],
    codingMilestones: [],
    books: [],
    inboxPendingCount: 2,
  });
  const heatmapAfter = [
    { logs_count: 1 }, // 12-25
    { logs_count: 1 }, // 12-26
  ];
  const loopAfter = computeKnowledgeLoopStats({
    pendingInboxCount: 2,
    codingMicroNotesCount: 1,
    weeklyLogsCount: computeWeeklyLogsCountFromHeatmap(heatmapAfter),
    dueReviewsCount: 1,
  });
  assert.equal(loopAfter.weeklyCardsCount, weeklyAfter.summary.current_logs);
  assert.equal(loopAfter.weeklyCardsCount, loopBefore.weeklyCardsCount + 1);

  const votesAfter = computeIdentityVotes({
    weekly_pillar_totals: { english: 0, coding: 0, reading: 55, fitness: 0, thinking: 0 },
    weekly_pillar_distribution: [
      { date: '2026-12-25', english: 0, coding: 0, reading: 30, thinking: 0, fitness: 0, total_minutes: 30 },
      { date: '2026-12-26', english: 0, coding: 0, reading: 25, thinking: 0, fitness: 0, total_minutes: 25 },
    ],
    pillars: {
      english: { pillar: 'english', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, logs_count: 0 },
      coding: { pillar: 'coding', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, logs_count: 0 },
      reading: { pillar: 'reading', focused_minutes: 25, target_minutes: 60, completion_percent: 42, completed: false, logs_count: 1 },
      fitness: { pillar: 'fitness', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, logs_count: 0 },
    },
    today_loot: [
      { id: 'log-2', log_date: today, pillar: 'reading', title: '《影响力》第 2 章', loot_summary: '互惠原理', xp_earned: 30, notion_url: null, doc_ref: null, created_at: '2026-12-26T15:00:00+08:00' },
    ],
  });

  const rBefore = votesBefore.find((v) => v.pillar === 'reading');
  const rAfter = votesAfter.find((v) => v.pillar === 'reading');
  assert.ok(rBefore && rAfter);
  assert.ok(rAfter.todayVotes > rBefore.todayVotes);
  assert.ok(rAfter.totalVotes > rBefore.totalVotes);
  assert.ok(rAfter.totalVotes >= rAfter.todayVotes);
});
