import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  buildQuickAskPrompt,
  buildWeeklyPillarSeries,
  extractUrlHost,
  formatClockTime,
  getMilestoneBanner,
  pickBlindBoxCard,
  pickMinimalActionPillar,
  summarizeDayReplay,
} = await import('../src/lib/v2/v23.ts');

const read = (p) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');

function walkFiles(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, acc);
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

// ============================================================================
// 1. 纯函数单测
// ============================================================================

test('v2.3: buildWeeklyPillarSeries 归一化、totals 求和、maxTotal >= 1 与空数组安全', () => {
  const empty = buildWeeklyPillarSeries([]);
  assert.deepEqual(empty.days, []);
  assert.equal(empty.maxTotal, 1);
  assert.equal(empty.totals.english, 0);
  assert.equal(empty.totals.fitness, 0);

  const nullSafe = buildWeeklyPillarSeries(null);
  assert.equal(nullSafe.maxTotal, 1);
  assert.deepEqual(nullSafe.days, []);

  const series = buildWeeklyPillarSeries([
    { date: '2026-12-28', english: 30, coding: 45, reading: 20, thinking: 10, fitness: 0, total_minutes: 105 },
    { date: '2026-12-29', english: 0, coding: 60, reading: 30, thinking: 0, fitness: 40, total_minutes: 130 },
    { date: '2026-12-30', english: -5, coding: 0, reading: 0, thinking: 0, fitness: 0, total_minutes: 0 },
  ]);

  assert.equal(series.days.length, 3);
  assert.equal(series.days[0].weekday, '一');
  assert.equal(series.days[0].total, 95);
  assert.equal(series.days[1].weekday, '二');
  assert.equal(series.days[1].total, 130);
  assert.equal(series.days[2].english, 0);
  assert.equal(series.days[2].total, 0);
  assert.equal(series.maxTotal, 130);
  assert.equal(series.totals.english, 30);
  assert.equal(series.totals.coding, 105);
  assert.equal(series.totals.reading, 50);
  assert.equal(series.totals.fitness, 40);
  assert.equal(series.totals.thinking, 10);
});

test('v2.3: pickMinimalActionPillar 按顺序挑未动柱子，全动返回 null', () => {
  const mk = (pillar, focused, logs, completed) => ({
    pillar,
    focused_minutes: focused,
    target_minutes: 60,
    completion_percent: Math.min(100, Math.round((focused / 60) * 100)),
    completed,
    logs_count: logs,
  });

  // 英语已完成、编程进行中、阅读和健身未动 -> 返回阅读
  const pick1 = pickMinimalActionPillar({
    english: mk('english', 60, 1, true),
    coding: mk('coding', 15, 0, false),
    reading: mk('reading', 0, 0, false),
    fitness: mk('fitness', 0, 0, false),
  });
  assert.equal(pick1, 'reading');

  // 四栏都已动 -> 返回 null
  const pickNone = pickMinimalActionPillar({
    english: mk('english', 30, 1, true),
    coding: mk('coding', 20, 0, false),
    reading: mk('reading', 0, 1, true),
    fitness: mk('fitness', 10, 0, false),
  });
  assert.equal(pickNone, null);

  assert.equal(pickMinimalActionPillar(null), null);
});

test('v2.3: getMilestoneBanner 大满贯、升级、合并与稳定签名', () => {
  const baseDashboard = {
    ok: true,
    date: '2026-12-30',
    pillars: {
      english: { pillar: 'english', focused_minutes: 30, target_minutes: 60, completion_percent: 50, completed: false, logs_count: 0 },
      coding: { pillar: 'coding', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, logs_count: 0 },
      reading: { pillar: 'reading', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, logs_count: 0 },
      fitness: { pillar: 'fitness', focused_minutes: 0, target_minutes: 60, completion_percent: 0, completed: false, logs_count: 0 },
    },
    overall_progress_percent: 12,
    stats: {
      total_xp: 1200,
      level: 4,
      current_level_xp: 200,
      next_level_xp: 600,
      current_streak: 3,
      best_streak: 7,
      shield_remaining: 1,
      shield_active: true,
      last_perfect_date: '2026-12-28',
    },
    today_loot: [],
    heatmap_90d: [],
    weekly_pillar_distribution: [],
    weekly_pillar_totals: { english: 0, coding: 0, reading: 0, thinking: 0, fitness: 0 },
    english_site_url: 'https://cet4.suobai.dpdns.org',
    pending_vocab_count: 0,
  };

  // 无事件返回 null
  assert.equal(getMilestoneBanner(baseDashboard, 4), null);
  assert.equal(getMilestoneBanner(null, 1), null);

  // 仅通过 last_perfect_date === date 触发大满贯
  const gsByDate = getMilestoneBanner(
    { ...baseDashboard, stats: { ...baseDashboard.stats, last_perfect_date: '2026-12-30' } },
    4,
  );
  assert.ok(gsByDate);
  assert.equal(gsByDate.grandSlam, true);
  assert.equal(gsByDate.levelUp, false);
  assert.equal(gsByDate.items.length, 1);
  assert.match(gsByDate.items[0].title, /今日大满贯/);

  // 四柱全部 completed + 升级同时命中 -> 合并成 2 项且签名稳定
  const bothDash = {
    ...baseDashboard,
    pillars: {
      english: { ...baseDashboard.pillars.english, completed: true },
      coding: { ...baseDashboard.pillars.coding, completed: true },
      reading: { ...baseDashboard.pillars.reading, completed: true },
      fitness: { ...baseDashboard.pillars.fitness, completed: true },
    },
    stats: { ...baseDashboard.stats, level: 5 },
  };
  const bothA = getMilestoneBanner(bothDash, 4);
  const bothB = getMilestoneBanner(bothDash, 4);
  assert.ok(bothA && bothB);
  assert.equal(bothA.grandSlam, true);
  assert.equal(bothA.levelUp, true);
  assert.equal(bothA.items.length, 2);
  assert.match(bothA.items[1].title, /升级到 Lv\.5/);
  assert.equal(bothA.signature, bothB.signature);
});

test('v2.3: pickBlindBoxCard 排除已抽、全覆盖返回 null、空池返回 null、确定性种子', () => {
  const mkCard = (id) => ({
    id,
    date: '2026-12-29',
    created_at: '2026-12-29T10:00:00.000Z',
    title: `T-${id}`,
    core: 'core',
    original: 'orig',
    correction: '',
    review_question: `Q-${id}`,
    tags: [],
    source: 'other',
    ref: null,
    minutes: 0,
    minutes_from_timer: false,
    verdict: null,
    followup: null,
    ai_status: 'done',
    legacy: false,
    srs: { stage: 0, next_review_date: '2026-12-30', review_count: 0, is_due: true, enrolled: true },
  });

  const pool = [mkCard('a'), mkCard('b'), mkCard('c')];

  assert.equal(pickBlindBoxCard([], []), null);
  assert.equal(pickBlindBoxCard(pool, ['a', 'b', 'c']), null);

  const picked = pickBlindBoxCard(pool, ['a', 'c'], 0);
  assert.equal(picked?.id, 'b');

  const detA = pickBlindBoxCard(pool, [], 5);
  const detB = pickBlindBoxCard(pool, [], 5);
  assert.equal(detA?.id, detB?.id);
});

test('v2.3: summarizeDayReplay 汇总条数/专注分钟/XP/支柱与空安全', () => {
  const empty = summarizeDayReplay(null, undefined);
  assert.equal(empty.count, 0);
  assert.equal(empty.totalMinutes, 0);
  assert.equal(empty.totalXp, 0);
  assert.equal(empty.microCount, 0);

  const summary = summarizeDayReplay(
    [
      {
        id: '1',
        log_date: '2026-12-30',
        pillar: 'coding',
        title: 'A',
        loot_summary: 'S',
        xp_earned: 40,
        notion_url: null,
        doc_ref: null,
        created_at: '2026-12-30T09:00:00.000Z',
        takeaways: [],
        action_scenario: '',
        review_question: '',
        tags: [],
        full_notes: '',
        source_type: 'coding',
        source_name: null,
        chapter: null,
        srs: { stage: 0, next_review_date: '2026-12-31', last_reviewed_at: null, review_count: 0, is_due: false, eligible: true },
        is_micro_log: false,
        is_workout_linked: false,
      },
      {
        id: '2',
        log_date: '2026-12-30',
        pillar: 'fitness',
        title: '卧推',
        loot_summary: '1 组',
        xp_earned: 15,
        notion_url: null,
        doc_ref: null,
        created_at: '2026-12-30T11:00:00.000Z',
        takeaways: [],
        action_scenario: '',
        review_question: '',
        tags: [],
        full_notes: '',
        source_type: 'fitness',
        source_name: null,
        chapter: null,
        srs: { stage: 0, next_review_date: '2026-12-31', last_reviewed_at: null, review_count: 0, is_due: false, eligible: false },
        is_micro_log: true,
        is_workout_linked: true,
      },
    ],
    [
      { id: 's1', pillar: 'coding', duration_minutes: 45, xp_earned: 20, created_at: '2026-12-30T08:00:00.000Z' },
      { id: 's2', pillar: 'english', duration_minutes: 25, xp_earned: 15, created_at: '2026-12-30T09:30:00.000Z' },
    ],
  );

  assert.equal(summary.count, 2);
  assert.equal(summary.totalMinutes, 70);
  assert.equal(summary.totalXp, 55);
  assert.equal(summary.microCount, 1);
  assert.equal(summary.pillarCounts.coding, 1);
  assert.equal(summary.pillarCounts.fitness, 1);
});

test('v2.3: buildQuickAskPrompt 四种模式均包含上下文，formatClockTime 与 extractUrlHost 正常', () => {
  const quickPrompt = buildQuickAskPrompt('quick');
  assert.ok(quickPrompt.length > 10);

  const readingPrompt = buildQuickAskPrompt('reading', {
    bookTitle: '影响力',
    page: 86,
    totalPages: 320,
  });
  assert.match(readingPrompt, /影响力/);
  assert.match(readingPrompt, /86/);
  assert.match(readingPrompt, /320/);

  const codingPrompt = buildQuickAskPrompt('coding', {
    nodePhase: '第二阶段',
    nodeTitle: '自定义 Hook',
  });
  assert.match(codingPrompt, /第二阶段/);
  assert.match(codingPrompt, /自定义 Hook/);

  const englishPrompt = buildQuickAskPrompt('english', {
    words: [{ word: 'ubiquitous', meaning: '无处不在的' }],
    siteUrl: 'https://cet4.suobai.dpdns.org',
  });
  assert.match(englishPrompt, /ubiquitous/);
  assert.match(englishPrompt, /无处不在的/);

  assert.equal(formatClockTime('2026-12-30T08:05:00.000Z', 'UTC'), '08:05');
  assert.equal(formatClockTime('not-a-date'), '--:--');
  assert.equal(formatClockTime(null), '--:--');

  assert.equal(extractUrlHost('https://cet4.suobai.dpdns.org/lab'), 'cet4.suobai.dpdns.org');
  assert.equal(extractUrlHost('not a url'), null);
});

// ============================================================================
// 2. 源码守卫
// ============================================================================

test('v2.3 守卫: V2App / OutputView / 新组件 / 热力图 / 复盘 / 复习 / 英语 / 路由 / 样式守卫', () => {
  const v2App = read('src/components/v2/V2App.tsx');
  assert.match(v2App, /\bfetchDashboard\b/);
  assert.match(v2App, /\bdashboardLoading\b/);
  assert.match(v2App, /\brefreshDashboard\b/);
  assert.ok(v2App.includes('AI 助手'));
  assert.match(v2App, /\bAiQuickSheet\b/);

  const ctxSrc = read('src/components/v2/context.tsx');
  assert.match(ctxSrc, /\bdashboard:/);
  assert.match(ctxSrc, /\bdashboardLoading:/);
  assert.match(ctxSrc, /\brefreshDashboard:/);

  const outputView = read('src/components/v2/OutputView.tsx');
  assert.ok(outputView.includes('Lv.'));
  assert.match(outputView, /\bMotivationSheet\b/);
  assert.match(outputView, /\bMilestoneBanner\b/);
  assert.match(outputView, /\bDayReplaySheet\b/);
  for (const label of ['贴 JSON 结账', '多轮拷问', '让 AI 递一句', '直接存下来', '语音口述', '深度追问', '加入复习排程']) {
    assert.ok(outputView.includes(label), `OutputView 缺少关键文案: ${label}`);
  }
  // MilestoneBanner 位于主按钮「直接存下来」之后
  assert.ok(
    outputView.indexOf('<MilestoneBanner') > outputView.indexOf('直接存下来'),
    'MilestoneBanner 必须位于主按钮区下方',
  );

  const requiredFiles = {
    MotivationSheet: 'src/components/v2/MotivationSheet.tsx',
    MilestoneBanner: 'src/components/v2/MilestoneBanner.tsx',
    WeeklyPillarChart: 'src/components/v2/WeeklyPillarChart.tsx',
    MotivationPanel: 'src/components/v2/MotivationPanel.tsx',
    BlindBoxSheet: 'src/components/v2/BlindBoxSheet.tsx',
    DayReplaySheet: 'src/components/v2/DayReplaySheet.tsx',
    AiQuickSheet: 'src/components/v2/AiQuickSheet.tsx',
  };

  const sources = {};
  for (const [name, relPath] of Object.entries(requiredFiles)) {
    assert.ok(fs.existsSync(path.resolve(process.cwd(), relPath)), `缺少文件 ${relPath}`);
    sources[name] = read(relPath);
  }

  assert.ok(sources.MotivationSheet.includes('动力与复盘'));
  assert.ok(sources.MotivationPanel.includes('开始 2 分钟'));
  assert.ok(sources.BlindBoxSheet.includes('揭晓答案'));
  assert.ok(sources.DayReplaySheet.includes('回看'));
  assert.ok(sources.DayReplaySheet.includes('去知识库看'));
  assert.ok(sources.DayReplaySheet.includes('补记一条'));
  for (const label of ['AI 速问', '快问', '阅读伴读', '编程排错', '英语造句', '存为草稿']) {
    assert.ok(sources.AiQuickSheet.includes(label), `AiQuickSheet 缺少文案: ${label}`);
  }

  // 所有新 Sheet 必须复用 v2 Sheet 且不得使用 createPortal
  for (const key of ['MotivationSheet', 'BlindBoxSheet', 'DayReplaySheet', 'AiQuickSheet']) {
    assert.match(sources[key], /Sheet[\s\S]*from '\.\.?\/ui'/, `${key} 必须从 ui 引入 Sheet`);
    assert.doesNotMatch(sources[key], /createPortal/, `${key} 不得使用 createPortal`);
  }

  // Progress 热力图 gridcell + 键盘交互
  const progressSrc = read('src/components/v2/Progress.tsx');
  assert.match(progressSrc, /role="gridcell"/);
  assert.match(progressSrc, /tabIndex=\{0\}/);
  assert.match(progressSrc, /aria-label=/);
  assert.match(progressSrc, /\bonSelectDate\b/);

  // WeeklySection / ReviewView / EnglishSection / AiInterrogatorSheet
  const weeklySrc = read('src/components/v2/library/WeeklySection.tsx');
  assert.ok(weeklySrc.includes('本周承诺'));
  assert.ok(weeklySrc.includes('7 日与动力'));
  assert.match(weeklySrc, /\bMotivationPanel\b/);

  const reviewSrc = read('src/components/v2/ReviewView.tsx');
  assert.ok(reviewSrc.includes('抽一张盲盒'));
  assert.match(reviewSrc, /\bBlindBoxSheet\b/);

  const englishSrc = read('src/components/v2/library/EnglishSection.tsx');
  assert.ok(englishSrc.includes('CET-4 Lab 对接'));
  assert.ok(englishSrc.includes('去四级站刷题并回记'));
  assert.doesNotMatch(englishSrc, /@\/lib\/learning-loop-storage/);

  const interrogatorSheet = read('src/components/v2/AiInterrogatorSheet.tsx');
  assert.match(interrogatorSheet, /flex flex-wrap gap-2/);

  // R2 守卫：OutputView 工具行与来源行、AiQuickSheet 模式行不横滚不裁切
  assert.doesNotMatch(
    outputView,
    /v2-scroll-x flex flex-nowrap/,
    'OutputView 捕获区工具行不得使用 v2-scroll-x flex flex-nowrap 裁切入口',
  );
  assert.doesNotMatch(
    outputView,
    /aria-labelledby="v2-source-label"[\s\S]{0,120}min-w-0 flex-1/,
    'OutputView 来源 chips 行不得与 label 同行压缩宽度',
  );
  assert.match(
    outputView,
    /aria-labelledby="v2-source-label"[\s\S]{0,120}flex flex-wrap/,
    'OutputView 来源 chips 行应使用 flex-wrap 完整展示',
  );
  assert.match(
    sources.AiQuickSheet,
    /aria-label="AI 速问模式"[\s\S]{0,80}flex flex-wrap/,
    'AiQuickSheet 模式 chips 行应使用 flex-wrap 完整展示',
  );
  assert.doesNotMatch(
    sources.AiQuickSheet,
    /aria-label="AI 速问模式"[\s\S]{0,80}v2-scroll-x/,
    'AiQuickSheet 模式 chips 行不得使用 v2-scroll-x 裁切末项',
  );

  // interrogate route 支持可选 mode 且默认 reasoning
  const interrogateRoute = read('src/app/api/ai/interrogate/route.ts');
  assert.match(interrogateRoute, /mode:\s*z\.enum\(\['fast',\s*'reasoning'\]\)\.optional\(\)/);
  assert.match(interrogateRoute, /mode\s*\?\?\s*'reasoning'/);

  // package.json test 脚本包含 scripts/v2-3-features.test.mjs
  const pkg = JSON.parse(read('package.json'));
  assert.ok(
    pkg.scripts.test.includes('scripts/v2-3-features.test.mjs'),
    'package.json test 脚本必须包含 scripts/v2-3-features.test.mjs',
  );
});

test('v2.3 守卫: 全局色值、无 confetti / level_up、client 无 http(s)://、无静态 starter-vocab-packs、单文件 ≤1200 行', () => {
  const clientSrc = read('src/lib/v2/client.ts');
  assert.doesNotMatch(clientSrc, /https?:\/\//, 'client.ts 不得包含 http(s):// 字面量');
  assert.match(clientSrc, /export async function fetchDashboard\b/);
  assert.match(clientSrc, /export async function fetchVaultDay\b/);
  assert.match(clientSrc, /export async function aiAssist\b/);

  const v2ComponentFiles = walkFiles(path.resolve(process.cwd(), 'src/components/v2'));
  const v2LibFiles = walkFiles(path.resolve(process.cwd(), 'src/lib/v2'));

  for (const absPath of [...v2ComponentFiles, ...v2LibFiles]) {
    const rel = path.relative(process.cwd(), absPath);
    const src = fs.readFileSync(absPath, 'utf8');

    assert.doesNotMatch(
      src,
      /from\s+['"]@\/components\/english\/starter-vocab-packs['"]/,
      `${rel} 不得静态 import starter-vocab-packs`,
    );
    assert.doesNotMatch(src, /\bconfetti\b/i, `${rel} 不得含 confetti`);
    assert.doesNotMatch(src, /\blevel_up\b/, `${rel} 不得含 level_up 字面量`);

    if (rel.startsWith('src/components/v2/')) {
      const lines = src.split('\n').length;
      assert.ok(lines <= 1200, `${rel} 行数 ${lines} 超过 1200 行限制`);

      // v2.3 新增与改动文件不得含硬编码 hex/rgb 色值
      const checkColorTargets = [
        'src/components/v2/MotivationSheet.tsx',
        'src/components/v2/MilestoneBanner.tsx',
        'src/components/v2/WeeklyPillarChart.tsx',
        'src/components/v2/MotivationPanel.tsx',
        'src/components/v2/BlindBoxSheet.tsx',
        'src/components/v2/DayReplaySheet.tsx',
        'src/components/v2/AiQuickSheet.tsx',
        'src/components/v2/Progress.tsx',
        'src/components/v2/ReviewView.tsx',
        'src/components/v2/OutputView.tsx',
        'src/components/v2/library/WeeklySection.tsx',
        'src/components/v2/library/CardsSection.tsx',
        'src/components/v2/library/EnglishSection.tsx',
      ];
      if (checkColorTargets.includes(rel)) {
        assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${rel} 含硬编码 hex 色值`);
        assert.doesNotMatch(src, /\brgba?\(/, `${rel} 含硬编码 rgb/rgba 色值`);
      }
    }
  }
});
