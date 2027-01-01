import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  buildMarkdownPackageFiles,
  buildMarkdownZip,
  buildSingleMarkdown,
  crc32,
} = await import('../src/lib/v2/export-markdown.ts');

const {
  MAX_NIGHTLY_LINES,
  NIGHTLY_EMPTY_LINE,
  buildNightlySummary,
  formatNightlyFilename,
  pickCurrentReadingBook,
  readMoodLabelForDate,
} = await import('../src/lib/v2/nightly-summary.ts');

const {
  MOOD_STORAGE_KEY,
  clearMood,
  getMood,
  pruneMoodMap,
  setMood,
  toggleMood,
} = await import('../src/lib/v2/mood.ts');

const {
  REVIEWS_DONE_STORAGE_KEY,
  getReviewsDoneCount,
  incrementReviewsDone,
  pruneReviewsDoneMap,
} = await import('../src/lib/v2/review-log.ts');

const {
  advanceFreePractice,
  createFreePracticeSession,
  getCurrentFreePracticeCard,
  pickFreePracticeCards,
  resolveFreePracticeKey,
} = await import('../src/lib/v2/free-practice.ts');

const read = (p) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');

const EXPECTED_TAIL =
  'scripts/v2-10-a6-quick-jump.test.mjs scripts/v2-11-a7-ssr-xrobots.test.mjs scripts/v2-12-export-nightly-mood-free.test.mjs scripts/v2-13-warm-craft-redesign.test.mjs scripts/v2-4-tactile.test.mjs';

function makeFakeStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null;
    },
    setItem(key, value) {
      store.set(key, String(value));
    },
    dump() {
      return Object.fromEntries(store.entries());
    },
  };
}

function makeCard(overrides = {}) {
  const id = overrides.id ?? 'card-1';
  return {
    id,
    date: '2027-01-01',
    created_at: '2027-01-01T08:00:00Z',
    source: 'book',
    ref: '《原则》',
    title: '第一性原理',
    core: '回到基本事实再推导结论',
    original: '不要只靠类比，要拆分到最底层的事实。',
    correction: '补充了类比推理与第一性原理的适用边界',
    review_question: '什么时候该切换到第一性原理？',
    tags: ['思维模型', '决策'],
    minutes: 0,
    minutes_from_timer: false,
    verdict: null,
    followup: null,
    ai_status: 'done',
    srs: {
      enrolled: true,
      stage: 2,
      review_count: 3,
      next_review_date: '2027-01-07',
      is_due: false,
    },
    legacy: false,
    ...overrides,
  };
}

function parseStoreZip(bytes) {
  assert.ok(bytes instanceof Uint8Array, 'ZIP 输出必须为 Uint8Array');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8');

  // Locate EOCD
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  assert.ok(eocdOffset >= 0, 'ZIP 必须包含 EOCD 头 (0x06054b50)');

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  assert.equal(cdOffset + cdSize, eocdOffset, 'Central Directory 偏移与大小须严格对齐 EOCD');

  const entries = [];
  let offset = 0;
  while (offset < cdOffset) {
    const sig = view.getUint32(offset, true);
    assert.equal(sig, 0x04034b50, `offset ${offset} 必须为 Local File Header (0x04034b50)`);
    const flags = view.getUint16(offset + 6, true);
    const method = view.getUint16(offset + 8, true);
    const headerCrc = view.getUint32(offset + 14, true);
    const compSize = view.getUint32(offset + 18, true);
    const uncompSize = view.getUint32(offset + 22, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);

    assert.equal((flags & 0x0800) !== 0, true, '必须设置 UTF-8 标志位 bit 11 (0x0800)');
    assert.equal(method, 0, '必须为无压缩 Store-Only (Method 0)');
    assert.equal(compSize, uncompSize, 'Store-Only 压缩与未压缩字节数须一致');

    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const dataEnd = dataStart + compSize;

    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    const payload = bytes.subarray(dataStart, dataEnd);
    assert.equal(crc32(payload), headerCrc, `ZIP 条目 ${name} CRC32 必须匹配`);

    entries.push({
      name,
      flags,
      method,
      crc: headerCrc,
      text: decoder.decode(payload),
    });
    offset = dataEnd;
  }

  assert.equal(offset, cdOffset, 'Local 文件区末尾须严格衔接 Central Directory');
  assert.equal(entries.length, totalEntries, 'Local 条目数须与 EOCD 条目数一致');

  // Verify Central Directory headers match local entries
  let cdPos = cdOffset;
  for (const entry of entries) {
    assert.equal(view.getUint32(cdPos, true), 0x02014b50, 'Central Directory 头签名须为 0x02014b50');
    const cdFlags = view.getUint16(cdPos + 8, true);
    const cdCrc = view.getUint32(cdPos + 16, true);
    const nameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const cdName = decoder.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
    assert.equal(cdName, entry.name);
    assert.equal(cdFlags, entry.flags);
    assert.equal(cdCrc, entry.crc);
    cdPos += 46 + nameLen + extraLen + commentLen;
  }
  assert.equal(cdPos, eocdOffset);

  return entries;
}

// ============================================================================
// 1. Markdown 导出 & Store-Only ZIP 打包单测
// ============================================================================

test('v2.12: buildSingleMarkdown 确定性输出含标题/标签/来源/复习态/双向链接与书单学习记录', () => {
  const cardA = makeCard({
    id: 'card-a',
    title: '第一性原理',
    tags: ['思维模型', '决策'],
    source: 'book',
  });
  const cardB = makeCard({
    id: 'card-b',
    date: '2026-12-30',
    created_at: '2026-12-30T09:00:00Z',
    source: 'coding',
    title: '状态机隔离',
    core: '本地演练与正式写入彻底分离',
    tags: ['架构'],
    srs: {
      enrolled: true,
      stage: 1,
      review_count: 1,
      next_review_date: '2027-01-01',
      is_due: true,
    },
  });

  const input = {
    exportedDate: '2027-01-01',
    cards: [cardB, cardA],
    links: [{ a: 'card-a', b: 'card-b' }],
    books: [
      {
        id: 'book-1',
        title: '深入理解计算机系统',
        author: 'Randal E. Bryant',
        status: 'reading',
        current_page: 120,
        total_pages: 730,
        takeaway: '抽象背后是字节与时钟周期',
        created_at: '2026-12-20T00:00:00Z',
        updated_at: '2027-01-01T07:00:00Z',
      },
    ],
    codingMilestones: [
      {
        id: 'ms-1',
        title: '完成无依赖 ZIP 打包',
        status: 'done',
        phase: 'v2.12',
        notes: 'Method 0 + CRC32',
        created_at: '2027-01-01T00:00:00Z',
        updated_at: '2027-01-01T00:00:00Z',
      },
    ],
    readingOverview: {
      inbox: [
        {
          id: 'in-1',
          source_type: 'book',
          source_title: '原则',
          content: '痛苦加反思等于进步',
          processed: false,
          created_at: '2027-01-01T06:00:00Z',
        },
      ],
    },
    nightlyMarkdown: '## 2027-01-01 夜结\n- 状态：通透\n- 输出：1 条 — 《第一性原理》',
  };

  const md1 = buildSingleMarkdown(input);
  const md2 = buildSingleMarkdown(input);
  assert.equal(md1, md2, '相同输入必须生成完全一致的 Markdown');

  assert.match(md1, /第一性原理/);
  assert.match(md1, /思维模型/);
  assert.match(md1, /来源：书/);
  assert.match(md1, /来源：编程/);
  assert.match(md1, /阶段 2 · 已复习 3 次/);
  assert.doesNotMatch(md1, /undefined/);
  assert.match(md1, /\[\[状态机隔离\]\]/);
  assert.match(md1, /\[\[第一性原理\]\]/);
  assert.match(md1, /深入理解计算机系统/);
  assert.match(md1, /完成无依赖 ZIP 打包/);
  assert.match(md1, /近期输出/);

  const files = buildMarkdownPackageFiles(input);
  assert.ok(files['LOG.md'].includes('## 今日晚间总结'));
  assert.ok(files['LOG.md'].includes('## 2027-01-01 夜结'));

  const zip1 = buildMarkdownZip(input);
  const zip2 = buildMarkdownZip(input);
  assert.deepEqual(zip1, zip2, '相同输入必须生成逐字节一致的 .zip');

  const entries = parseStoreZip(zip1);
  const byName = new Map(entries.map((e) => [e.name, e.text]));

  assert.ok(byName.has('README.md'), 'ZIP 必须包含 README.md');
  assert.ok(byName.has('inbox.md'), 'ZIP 必须包含 inbox.md');
  assert.ok(byName.has('books.md'), 'ZIP 必须包含 books.md');
  assert.ok(byName.has('LOG.md'), 'ZIP 必须包含 LOG.md');

  const cardEntries = entries.filter((e) => e.name.startsWith('cards/') && e.name.endsWith('.md'));
  assert.equal(cardEntries.length, 2, 'ZIP cards/ 目录必须包含 2 张卡片文件');
  assert.ok(
    cardEntries.some((e) => e.text.includes('[[状态机隔离]]')),
    '卡片 .md 文件应含 Obsidian [[wikilink]]',
  );
  assert.ok(byName.get('README.md').includes('[[第一性原理]]'));
  assert.ok(byName.get('books.md').includes('深入理解计算机系统'));
  assert.ok(byName.get('inbox.md').includes('痛苦加反思等于进步'));
  assert.ok(byName.get('LOG.md').includes('## 2027-01-01 夜结'));
});

// ============================================================================
// 2. 今日 8 行夜结单测
// ============================================================================

test('v2.12: buildNightlySummary 8 行硬上限、空日提示、仅选状态不污染输出与标题截断', () => {
  assert.equal(formatNightlyFilename('2027-01-01'), '夜结-2027-01-01.md');

  // 空日：无任何活动也无状态
  const empty = buildNightlySummary({
    today: '2027-01-01',
    cards: [],
    reviewedCount: 0,
    dueCount: 3,
  });
  assert.equal(empty.isEmpty, true);
  assert.equal(empty.markdown, NIGHTLY_EMPTY_LINE);
  assert.equal(empty.markdown, '今天还没动笔，点上方说一句就行');
  assert.equal(empty.lines.length, 1);

  // 仅选状态：不为空，显示状态行，绝不污染真实输出数
  const moodOnly = buildNightlySummary({
    today: '2027-01-01',
    cards: [],
    reviewedCount: 0,
    dueCount: 2,
    moodLabel: '通透',
  });
  assert.equal(moodOnly.isEmpty, false);
  assert.equal(moodOnly.stats.outputCount, 0);
  assert.equal(moodOnly.stats.hasMood, true);
  assert.ok(moodOnly.lines.includes('- 状态：通透'));
  assert.equal(
    moodOnly.lines.some((line) => line.startsWith('- 输出：')),
    false,
    '仅选状态时不得虚构输出行',
  );

  // 丰富输入 + 超过 3 条超长标题卡片：严格 <= 8 非空行且标题优雅截断
  const richCards = [
    makeCard({
      id: 'c1',
      title: '这是一个非常非常非常非常长的知识卡片标题用于测试优雅截断逻辑',
      created_at: '2027-01-01T10:00:00Z',
    }),
    makeCard({ id: 'c2', title: '系统思考', created_at: '2027-01-01T09:00:00Z' }),
    makeCard({ id: 'c3', title: '复利曲线', created_at: '2027-01-01T08:00:00Z' }),
    makeCard({ id: 'c4', title: '第四张卡片应被折叠', created_at: '2027-01-01T07:00:00Z' }),
    // 昨天卡片不应计入今天
    makeCard({ id: 'c-old', date: '2026-12-31', title: '昨日卡片' }),
  ];

  const rich = buildNightlySummary({
    today: '2027-01-01',
    cards: richCards,
    reviewedCount: 5,
    dueCount: 2,
    dashboard: {
      pillars: {
        reading: { focused_minutes: 35, completed: true, sessions: 1 },
        coding: { focused_minutes: 50, completed: true, sessions: 2 },
        english: { focused_minutes: 0, completed: false, sessions: 0 },
        fitness: { focused_minutes: 25, completed: true, sessions: 1 },
      },
    },
    fitnessLogs: [
      { log_date: '2027-01-01', exercise_name: '卧推', sets: 4 },
      { log_date: '2027-01-01', exercise_name: '引体向上', sets: 3 },
      { log_date: '2026-12-31', exercise_name: '深蹲', sets: 5 },
    ],
    moodLabel: '灵感',
    readingBook: pickCurrentReadingBook([
      {
        id: 'b1',
        title: '纳瓦尔宝典',
        author: 'Eric Jorgenson',
        status: 'reading',
        current_page: 88,
        total_pages: 240,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2027-01-01T09:00:00Z',
      },
    ]),
  });

  const nonEmptyLines = rich.markdown.split('\n').filter((l) => l.trim().length > 0);
  assert.equal(rich.isEmpty, false);
  assert.ok(nonEmptyLines.length <= MAX_NIGHTLY_LINES, `非空行须 <= 8，实际 ${nonEmptyLines.length}`);
  assert.equal(rich.stats.outputCount, 4);
  const outputLine = rich.lines.find((l) => l.startsWith('- 输出：'));
  assert.ok(outputLine, '丰富输入应包含输出行');
  assert.ok(outputLine.includes('4 条'), '输出行应统计今日 4 条真实卡片');
  assert.ok(outputLine.includes('…'), '超长标题与超过 3 条标题列表应优雅截断');
  assert.equal(outputLine.includes('第四张卡片应被折叠'), false);
  assert.equal(rich.markdown.includes('深蹲'), false, '非今日健身记录不应混入今日夜结');
});

// ============================================================================
// 3. 状态色块存储 & 正式复习计数存储单测
// ============================================================================

test('v2.12: mood 与 review-log localStorage 读写、toggle 取消、非法值忽略与 60 天清理', () => {
  // 损坏 JSON 与非法值容错
  const corruptStorage = makeFakeStorage({
    [MOOD_STORAGE_KEY]: '{not-valid-json',
    [REVIEWS_DONE_STORAGE_KEY]: '["invalid"]',
  });
  assert.equal(getMood('2027-01-01', corruptStorage), null);
  assert.equal(getReviewsDoneCount('2027-01-01', corruptStorage), 0);

  // mood 正常读写 + toggle 取消 + 忽略非法值 + 60 天清理
  const storage = makeFakeStorage({
    [MOOD_STORAGE_KEY]: JSON.stringify({
      '2026-10-01': 'tired', // > 60 天前，应被清理
      '2026-11-15': 'steady', // 47 天前，应保留
      '2027-01-01': 'invalid-mood', // 非法枚举，应忽略
      'not-a-date': 'clear', // 非法日期，应忽略
    }),
  });
  assert.equal(getMood('2027-01-01', storage), null);
  assert.equal(getMood('2026-11-15', storage), 'steady');

  setMood('2027-01-01', 'clear', storage);
  assert.equal(getMood('2027-01-01', storage), 'clear');
  assert.equal(readMoodLabelForDate('2027-01-01', storage), '通透');
  assert.equal(getMood('2026-10-01', storage), null, '超过 60 天的旧状态应在写入时清理');
  assert.equal(getMood('2026-11-15', storage), 'steady', '60 天内的状态应保留');

  // toggle 同值取消
  assert.equal(toggleMood('2027-01-01', 'clear', storage), null);
  assert.equal(getMood('2027-01-01', storage), null);

  // toggle 选中新值后 clearMood 清除
  assert.equal(toggleMood('2027-01-01', 'spark', storage), 'spark');
  assert.equal(getMood('2027-01-01', storage), 'spark');
  clearMood('2027-01-01', storage);
  assert.equal(getMood('2027-01-01', storage), null);

  // pruneMoodMap 边界（60 天保留，61 天清理）
  const prunedMood = pruneMoodMap(
    {
      '2026-11-01': 'tired', // 61 天前
      '2026-11-02': 'steady', // 60 天前
      '2027-01-01': 'clear',
    },
    '2027-01-01',
    60,
  );
  assert.deepEqual(prunedMood, {
    '2026-11-02': 'steady',
    '2027-01-01': 'clear',
  });

  // review-log 正常累加 + 60 天清理 + 非法值忽略
  const reviewStorage = makeFakeStorage({
    [REVIEWS_DONE_STORAGE_KEY]: JSON.stringify({
      '2026-10-15': 7, // > 60 天前
      '2026-12-20': 3, // 60 天内
      '2027-01-01': -5, // 非法负数，忽略
    }),
  });
  assert.equal(getReviewsDoneCount('2027-01-01', reviewStorage), 0);
  assert.equal(incrementReviewsDone('2027-01-01', reviewStorage), 1);
  assert.equal(incrementReviewsDone('2027-01-01', reviewStorage), 2);
  assert.equal(getReviewsDoneCount('2027-01-01', reviewStorage), 2);
  assert.equal(getReviewsDoneCount('2026-12-20', reviewStorage), 3);
  assert.equal(getReviewsDoneCount('2026-10-15', reviewStorage), 0, '超过 60 天的复习记录应清理');

  const prunedReviews = pruneReviewsDoneMap(
    {
      '2026-11-01': 4, // 61 天前
      '2026-11-02': 2, // 60 天前
      '2027-01-01': 1,
    },
    '2027-01-01',
    60,
  );
  assert.deepEqual(prunedReviews, {
    '2026-11-02': 2,
    '2027-01-01': 1,
  });
});

// ============================================================================
// 4. 自由抽练纯逻辑与零 FSRS 副作用源码守卫
// ============================================================================

test('v2.12: free-practice 抽卡去重、固定 RNG 确定性、again 放回队尾与零 FSRS 副作用守卫', () => {
  const pool = [
    makeCard({ id: 'a', title: 'A' }),
    makeCard({ id: 'b', title: 'B' }),
    makeCard({ id: 'c', title: 'C' }),
    makeCard({ id: 'd', title: 'D' }),
    makeCard({ id: 'e', title: 'E' }),
    makeCard({ id: 'a', title: 'A-dup' }), // 重复 id 应自动去重
  ];

  const makeRng = () => {
    let seed = 42;
    return () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
  };

  const pick1 = pickFreePracticeCards(pool, 3, makeRng());
  const pick2 = pickFreePracticeCards(pool, 3, makeRng());
  assert.equal(pick1.length, 3);
  assert.equal(new Set(pick1.map((c) => c.id)).size, 3, '抽卡结果不得含重复 id');
  assert.deepEqual(
    pick1.map((c) => c.id),
    pick2.map((c) => c.id),
    '固定 RNG 抽卡顺序必须完全确定',
  );

  // 状态机流转：again 放回队尾，remembered 移出队列并完成
  let session = createFreePracticeSession(pool.slice(0, 3), 2, makeRng());
  assert.equal(session.total, 2);
  assert.equal(session.finished, false);
  const first = getCurrentFreePracticeCard(session);
  const second = session.queue[1];
  assert.ok(first && second);

  session = advanceFreePractice(session, 'again');
  assert.equal(session.completed, 0);
  assert.equal(session.requeuedCount, 1);
  assert.equal(session.finished, false);
  assert.equal(getCurrentFreePracticeCard(session)?.id, second.id);
  assert.equal(session.queue[session.queue.length - 1]?.id, first.id);

  session = advanceFreePractice(session, 'remembered');
  assert.equal(session.completed, 1);
  assert.equal(session.finished, false);
  assert.equal(getCurrentFreePracticeCard(session)?.id, first.id);

  session = advanceFreePractice(session, 'remembered');
  assert.equal(session.completed, 2);
  assert.equal(session.finished, true);
  assert.equal(getCurrentFreePracticeCard(session), null);

  // 键盘快捷键纯函数验证
  assert.equal(
    resolveFreePracticeKey({
      key: ' ',
      revealed: false,
      editable: false,
      onControl: false,
      dialogOpen: false,
      ctrlOrMeta: false,
      alt: false,
    }),
    'reveal',
  );
  assert.equal(
    resolveFreePracticeKey({
      key: '1',
      revealed: true,
      editable: false,
      onControl: false,
      dialogOpen: false,
      ctrlOrMeta: false,
      alt: false,
    }),
    'again',
  );
  assert.equal(
    resolveFreePracticeKey({
      key: '2',
      revealed: true,
      editable: false,
      onControl: false,
      dialogOpen: false,
      ctrlOrMeta: false,
      alt: false,
    }),
    'remembered',
  );

  // 源码红线：FreePracticeMode.tsx 绝不触碰 FSRS / 复习写入 / AI 接口 / 正式计数
  const freeSrc = read('src/components/v2/FreePracticeMode.tsx');
  for (const forbidden of [
    'rateCard',
    'recallFeedback',
    '/api/reviews',
    '/api/ai/',
    'incrementReviewsDone',
  ]) {
    assert.equal(
      freeSrc.includes(forbidden),
      false,
      `FreePracticeMode.tsx 不得引用 ${forbidden}`,
    );
  }

  // ReviewView.tsx 仅在正式路径调用一次 rateCard 并记录 incrementReviewsDone，且保持单次 rateLock.tryLock()
  const reviewSrc = read('src/components/v2/ReviewView.tsx');
  const rateCalls = reviewSrc.match(/\brateCard\s*\(/g) ?? [];
  assert.equal(rateCalls.length, 1, 'ReviewView.tsx 仅允许在正式复习路径调用 1 次 rateCard(');
  const lockCalls = reviewSrc.match(/rateLock\.tryLock\(\)/g) ?? [];
  assert.equal(lockCalls.length, 1, 'ReviewView.tsx 须保持单次 rateLock.tryLock()');
  assert.ok(
    reviewSrc.includes('if (data?.today) incrementReviewsDone(data.today);'),
    'ReviewView.tsx 正式评分成功后须调用 incrementReviewsDone(data.today)',
  );
});

// ============================================================================
// 5. 跨功能接线、台账与仓库级红线守卫
// ============================================================================

test('v2.12: 跨功能接线、版本台账、依赖红线、字数行数、色值与 sw.js 守卫', () => {
  // 1) OutputView.tsx < 1200 行且挂载 MoodDotStrip 与 NightlySummaryCard
  const outputSrc = read('src/components/v2/OutputView.tsx');
  const outputLines = outputSrc.split('\n').length;
  assert.ok(outputLines < 1200, `OutputView.tsx 必须 < 1200 行，当前 ${outputLines} 行`);
  assert.ok(outputSrc.includes('<MoodDotStrip'), 'OutputView.tsx 须挂载 MoodDotStrip');
  assert.ok(outputSrc.includes('<NightlySummaryCard'), 'OutputView.tsx 须挂载 NightlySummaryCard');

  // 2) ExportMarkdownSheet.tsx 接线今日 8 行夜结与 fitness 补全
  const exportSheetSrc = read('src/components/v2/ExportMarkdownSheet.tsx');
  for (const token of [
    'buildNightlySummary',
    'getReviewsDoneCount',
    'readMoodLabelForDate',
    'pickCurrentReadingBook',
    'fetchFitnessOverview',
  ]) {
    assert.ok(exportSheetSrc.includes(token), `ExportMarkdownSheet.tsx 须接线 ${token}`);
  }

  // 3) 版本台账：v2.11 含 f6ea5c69 且存在 v2.12 行
  const ledger = read('docs/version-history.md');
  const v211Line = ledger.split('\n').find((line) => line.startsWith('| v2.11 |'));
  assert.ok(v211Line, 'docs/version-history.md 缺少 v2.11 行');
  assert.ok(v211Line.includes('`f6ea5c69`'), 'v2.11 合并 SHA 必须已回填为 `f6ea5c69`');
  const v212Line = ledger.split('\n').find((line) => line.startsWith('| v2.12 |'));
  assert.ok(v212Line, 'docs/version-history.md 缺少 v2.12 行');
  assert.ok(v212Line.includes('`feat/v2.12-markdown-export-nightly-mood-freepractice`'));

  // 4) package.json：8 个运行时依赖 & test 尾部顺序
  const pkg = JSON.parse(read('package.json'));
  assert.equal(Object.keys(pkg.dependencies).length, 8, 'runtime dependencies 必须严格保持 8 个');
  assert.ok(
    pkg.scripts.test.trim().endsWith(EXPECTED_TAIL),
    'package.json scripts.test 须按 v2-10 -> v2-11 -> v2-12 -> v2-4 结尾',
  );

  // 5) 新增 v2 组件无硬编码 hex/rgb、无 font-sans/font-mono
  for (const rel of [
    'src/components/v2/ExportMarkdownSheet.tsx',
    'src/components/v2/FreePracticeMode.tsx',
    'src/components/v2/MoodDotStrip.tsx',
    'src/components/v2/NightlySummaryCard.tsx',
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${rel} 不得含硬编码 hex 色值`);
    assert.doesNotMatch(src, /\brgba?\(/, `${rel} 不得含硬编码 rgb/rgba 色值`);
    assert.doesNotMatch(src, /\bfont-sans\b/, `${rel} 不得使用 font-sans`);
    assert.doesNotMatch(src, /\bfont-mono\b/, `${rel} 不得使用 font-mono`);
  }

  // 6) public/sw.js 保持 v15 未修改
  const sw = read('public/sw.js');
  assert.ok(sw.includes('compoundos-static-v15'), 'public/sw.js 须保持 static v15');
  assert.ok(sw.includes('compoundos-shell-v15'), 'public/sw.js 须保持 shell v15');
});
