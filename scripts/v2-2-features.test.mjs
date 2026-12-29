import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  applyLocalCommitmentMutation,
  buildInterrogatorDraft,
  chunkImportItems,
  filterMentalModels,
  getTopModelTags,
  mapInboxSourceToOutputSource,
  mapOutputSourceToInterrogationPillar,
  parseCheckoutPreview,
  sanitizeLocalCommitmentsList,
  selectMultiDeckWords,
  serializeBookTocChapters,
  shiftIsoWeekKey,
  summarizeCheckoutPayload,
  trimInterrogatorMessages,
} = await import('../src/lib/v2/v22.ts');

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

test('v2.2: mapInboxSourceToOutputSource 正确映射三种来源', () => {
  assert.equal(mapInboxSourceToOutputSource('book'), 'book');
  assert.equal(mapInboxSourceToOutputSource('tweet'), 'x');
  assert.equal(mapInboxSourceToOutputSource('idea'), 'other');
});

test('v2.2: filterMentalModels 与 getTopModelTags 搜索/支柱/标签筛选', () => {
  const models = [
    {
      id: 'm1',
      log_date: '2026-12-20',
      pillar: 'reading',
      title: '承诺与一致效应',
      essence: '公开写下的小承诺会驱动后续自洽行动',
      takeaways: ['登门槛效应'],
      action_scenario: '周复盘写 If-Then 规则',
      counterexample: '沉没成本谬误',
      review_question: '何时变成陷阱？',
      tags: ['心理学', '决策'],
      source_type: 'reading',
      full_notes: '',
      xp_earned: 0,
      notion_url: null,
      doc_ref: null,
      created_at: '2026-12-20T00:00:00Z',
    },
    {
      id: 'm2',
      log_date: '2026-12-22',
      pillar: 'thinking',
      title: '逆向思考排雷',
      essence: '先列出确定失败的做法再避开',
      takeaways: ['反过来想'],
      action_scenario: '上线前检查清单',
      counterexample: null,
      review_question: '举个反例',
      tags: ['芒格', '决策'],
      source_type: 'tweet',
      full_notes: '',
      xp_earned: 0,
      notion_url: null,
      doc_ref: null,
      created_at: '2026-12-22T00:00:00Z',
    },
  ];

  // 支柱筛选
  assert.deepEqual(
    filterMentalModels(models, { pillar: 'reading' }).map((m) => m.id),
    ['m1'],
  );
  assert.deepEqual(
    filterMentalModels(models, { pillar: 'thinking' }).map((m) => m.id),
    ['m2'],
  );

  // 标签筛选
  assert.deepEqual(
    filterMentalModels(models, { tag: '芒格' }).map((m) => m.id),
    ['m2'],
  );

  // 关键词命中 title / essence / tags / counterexample
  assert.deepEqual(
    filterMentalModels(models, { query: '沉没成本' }).map((m) => m.id),
    ['m1'],
  );
  assert.deepEqual(
    filterMentalModels(models, { query: '逆向 芒格' }).map((m) => m.id),
    ['m2'],
  );
  assert.deepEqual(filterMentalModels(models, { query: '完全不存在的词' }), []);

  // 高频标签
  const top = getTopModelTags(models, 8);
  assert.equal(top[0].tag, '决策');
  assert.equal(top[0].count, 2);
});

test('v2.2: selectMultiDeckWords 词库/到期/数量上限/确定性种子/空词库', () => {
  const today = '2026-12-29';
  const mk = (id, deck, word, due, stage = 1) => ({
    id,
    deck,
    word,
    phonetic: null,
    meaning: 'm',
    example: null,
    stage,
    next_review_date: due ? '2026-12-28' : '2027-01-10',
    created_at: '2026-12-20T00:00:00Z',
  });

  const pool = [
    mk('1', 'cet4', 'ubiquitous', true),
    mk('2', 'cet4', 'inevitable', false, 2),
    mk('3', 'coding', 'idempotent', true),
    mk('4', 'coding', 'bottleneck', false, 1),
    mk('5', 'tweet', 'ship fast', true),
    mk('6', 'daily', 'resilient', false, 0),
  ];

  // 空词库返回空
  assert.deepEqual(
    selectMultiDeckWords(pool, { decks: [], count: 6, dueOnly: false, today, seed: 1 }),
    [],
  );

  // 仅选 cet4 + coding，且 dueOnly=true
  const dueRes = selectMultiDeckWords(pool, {
    decks: ['cet4', 'coding'],
    count: 6,
    dueOnly: true,
    today,
    seed: 2,
  });
  assert.equal(dueRes.length, 2);
  assert.ok(dueRes.every((c) => c.deck === 'cet4' || c.deck === 'coding'));

  // 确定性种子：相同种子结果一致
  const runA = selectMultiDeckWords(pool, {
    decks: ['cet4', 'coding', 'tweet', 'daily'],
    count: 4,
    dueOnly: false,
    today,
    seed: 42,
  });
  const runB = selectMultiDeckWords(pool, {
    decks: ['cet4', 'coding', 'tweet', 'daily'],
    count: 4,
    dueOnly: false,
    today,
    seed: 42,
  });
  assert.deepEqual(
    runA.map((c) => c.id),
    runB.map((c) => c.id),
  );
  assert.equal(runA.length, 4);

  // 不足数量时返回实际数量
  const shortRes = selectMultiDeckWords(pool, {
    decks: ['daily'],
    count: 8,
    dueOnly: false,
    today,
    seed: 1,
  });
  assert.equal(shortRes.length, 1);
});

test('v2.2: chunkImportItems 分块（≤10/批、空数组）', () => {
  assert.deepEqual(chunkImportItems([]), []);
  const items = Array.from({ length: 23 }, (_, i) => i + 1);
  const chunks = chunkImportItems(items, 10);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 10);
  assert.equal(chunks[1].length, 10);
  assert.equal(chunks[2].length, 3);
});

test('v2.2: summarizeCheckoutPayload 与 parseCheckoutPreview（纯 JSON / 围栏 / 乱文本）', () => {
  const sample = {
    pillar: 'coding',
    title: 'Workers 子请求超时治理',
    loot_summary: '所有外部请求必须设置 AbortSignal.timeout 并做好降级。',
    takeaways: ['显式设置超时上限', '区分超时与网络错误'],
    action_scenario: '下次写边缘 API 路由时默认补上超时控制',
    review_question: '边缘函数里不设上游超时会导致什么问题？',
    tags: ['Cloudflare', 'Workers', '可靠性'],
    source_type: 'coding',
    duration_minutes: 35,
    source_name: '项目复盘',
    chapter: '第 2 节',
    full_notes: '详细笔记内容',
  };

  // 纯 JSON
  const plainRes = parseCheckoutPreview(JSON.stringify(sample));
  assert.equal(plainRes.ok, true);
  assert.equal(plainRes.summary.pillarLabel, '编程');
  assert.equal(plainRes.summary.title, 'Workers 子请求超时治理');
  assert.equal(plainRes.summary.durationMinutes, 35);
  assert.equal(plainRes.summary.sourceName, '项目复盘');
  assert.equal(plainRes.summary.chapter, '第 2 节');

  // 带寒暄 + ```json 围栏
  const fencedRes = parseCheckoutPreview(`好的，下面是结账卡片：\n\`\`\`json\n${JSON.stringify(sample)}\n\`\`\`\n希望有帮助！`);
  assert.equal(fencedRes.ok, true);
  assert.equal(fencedRes.summary.title, sample.title);

  // summarizeCheckoutPayload 标签上限 6
  const manyTagsSummary = summarizeCheckoutPayload({
    ...sample,
    tags: ['1', '2', '3', '4', '5', '6', '7', '8'],
  });
  assert.equal(manyTagsSummary.tags.length, 6);

  // 乱文本返回 ok:false 且带可读错误
  const badRes = parseCheckoutPreview('这不是 JSON，只是随手打的一段话');
  assert.equal(badRes.ok, false);
  assert.ok(badRes.error.length > 0);
});

test('v2.2: buildInterrogatorDraft 与 trimInterrogatorMessages（多轮与空对话安全）', () => {
  // 空对话安全
  const empty = buildInterrogatorDraft([]);
  assert.equal(empty.original, '');
  assert.equal(empty.core, '');
  assert.equal(empty.text, '');

  // 多轮对话生成 original / core / ref / source
  const msgs = [
    { role: 'user', content: '我觉得护城河就是产品比别人好用。' },
    { role: 'assistant', content: '产品好用很容易被抄，真正抄不走的结构优势是什么？' },
    { role: 'user', content: '是网络效应、转换成本和规模成本优势。' },
    { role: 'assistant', content: '这就抓到本质了：结构性壁垒才能维持长期高资本回报率。' },
  ];
  const draft = buildInterrogatorDraft(msgs, { pillar: 'reading', ref: '穷查理宝典' });
  assert.match(draft.original, /护城河就是产品/);
  assert.match(draft.original, /转换成本/);
  assert.match(draft.core, /结构性壁垒/);
  assert.equal(draft.ref, '穷查理宝典');
  assert.equal(draft.source, 'book');
  assert.match(draft.text, /AI 追问要点/);

  // 裁剪超过 24 条时保留最近 ≤24 条且首条为 user
  const longMsgs = Array.from({ length: 30 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `msg-${i}`,
  }));
  const trimmed = trimInterrogatorMessages(longMsgs, 24);
  assert.ok(trimmed.length <= 24);
  assert.equal(trimmed[0].role, 'user');
  assert.equal(trimmed.at(-1).content, 'msg-29');

  // 来源映射
  assert.equal(mapOutputSourceToInterrogationPillar('book'), 'reading');
  assert.equal(mapOutputSourceToInterrogationPillar('coding'), 'coding');
  assert.equal(mapOutputSourceToInterrogationPillar('english'), 'english');
  assert.equal(mapOutputSourceToInterrogationPillar('x'), 'thinking');
});

test('v2.2: 本地承诺 reducer / 周切换键 / 目录序列化', () => {
  assert.equal(shiftIsoWeekKey('2026-W52', 1), '2026-W53');
  assert.equal(shiftIsoWeekKey('2026-W52', -1), '2026-W51');

  const cleaned = sanitizeLocalCommitmentsList([
    {
      id: 'local-1',
      week_key: '2026-W52',
      pillar: 'coding',
      trigger_if: '早上打开电脑',
      action_then: '先写测试',
      completed: false,
      completed_at: null,
      created_at: '2026-12-28T00:00:00Z',
    },
    { id: '', week_key: 'bad', trigger_if: '', action_then: '' },
  ]);
  assert.equal(cleaned.length, 1);

  const toggled = applyLocalCommitmentMutation(cleaned, {
    type: 'update',
    id: 'local-1',
    patch: { completed: true },
    nowIso: '2026-12-29T10:00:00Z',
  });
  assert.equal(toggled[0].completed, true);
  assert.equal(toggled[0].completed_at, '2026-12-29T10:00:00Z');

  const afterDel = applyLocalCommitmentMutation(toggled, { type: 'delete', id: 'local-1' });
  assert.equal(afterDel.length, 0);

  const tocText = serializeBookTocChapters([
    { chapter: '第1章', title: '互惠原理', startPage: 1, endPage: 24, keywords: ['互惠', '让步'] },
  ]);
  assert.equal(tocText, '第1章 互惠原理 p.1-24 | 互惠、让步');
});

// ============================================================================
// 2. 源码守卫
// ============================================================================

test('v2.2 守卫: starter-vocab-packs 仅允许动态 import，禁止静态 import；禁止引入 CheckoutModal；单文件 ≤1200 行', () => {
  const v2Files = [
    ...walkFiles(path.resolve(process.cwd(), 'src/components/v2')),
    ...walkFiles(path.resolve(process.cwd(), 'src/lib/v2')),
  ];

  let dynamicImportCount = 0;
  for (const absPath of v2Files) {
    const rel = path.relative(process.cwd(), absPath);
    const src = fs.readFileSync(absPath, 'utf8');

    // 禁止静态 import starter-vocab-packs
    assert.doesNotMatch(
      src,
      /from\s+['"]@\/components\/english\/starter-vocab-packs['"]/,
      `${rel} 不得静态 import starter-vocab-packs`,
    );
    if (/await\s+import\s*\(\s*['"]@\/components\/english\/starter-vocab-packs['"]\s*\)/.test(src)) {
      dynamicImportCount += 1;
    }

    // 禁止引入 CheckoutModal
    assert.doesNotMatch(src, /components\/CheckoutModal/, `${rel} 不得引入 CheckoutModal`);

    // src/components/v2 下单文件不超过 1200 行
    if (rel.startsWith('src/components/v2/')) {
      const lines = src.split('\n').length;
      assert.ok(lines <= 1200, `${rel} 行数 ${lines} 超过 1200 行限制`);
    }
  }

  assert.ok(dynamicImportCount >= 1, 'v2 源码至少应有一处动态 await import starter-vocab-packs');
});

test('v2.2 守卫: 新增与改动组件包含关键文案、复用 Sheet（无 createPortal）、无硬编码色值、无 XP/confetti 弹窗', () => {
  const files = {
    BooksSection: 'src/components/v2/library/BooksSection.tsx',
    BookTocSheet: 'src/components/v2/library/BookTocSheet.tsx',
    ReadingInboxSection: 'src/components/v2/library/ReadingInboxSection.tsx',
    MentalModelsSection: 'src/components/v2/library/MentalModelsSection.tsx',
    EnglishSection: 'src/components/v2/library/EnglishSection.tsx',
    StarterVocabPacksBlock: 'src/components/v2/library/StarterVocabPacksBlock.tsx',
    MultiDeckBuilderSheet: 'src/components/v2/library/MultiDeckBuilderSheet.tsx',
    EnglishWarmupSection: 'src/components/v2/library/EnglishWarmupSection.tsx',
    EnglishMiningSection: 'src/components/v2/library/EnglishMiningSection.tsx',
    HistoryImportSheet: 'src/components/v2/library/HistoryImportSheet.tsx',
    CodingSection: 'src/components/v2/library/CodingSection.tsx',
    WeeklySection: 'src/components/v2/library/WeeklySection.tsx',
    WeeklyCommitmentsSection: 'src/components/v2/library/WeeklyCommitmentsSection.tsx',
    WeeklyCommitmentsStrip: 'src/components/v2/WeeklyCommitmentsStrip.tsx',
    PasteJsonCheckoutSheet: 'src/components/v2/PasteJsonCheckoutSheet.tsx',
    AiInterrogatorSheet: 'src/components/v2/AiInterrogatorSheet.tsx',
    OutputView: 'src/components/v2/OutputView.tsx',
    CardsSection: 'src/components/v2/library/CardsSection.tsx',
  };

  const src = Object.fromEntries(
    Object.entries(files).map(([k, p]) => [k, read(p)]),
  );

  // 关键文案检查
  for (const label of ['书单', '灵感箱', '模型墙', '目录']) {
    assert.ok(src.BooksSection.includes(label), `BooksSection 缺少文案: ${label}`);
  }
  for (const label of ['复制提示词', '带去输出', '保存目录']) {
    assert.ok(src.BookTocSheet.includes(label), `BookTocSheet 缺少文案: ${label}`);
  }
  for (const label of ['转去输出', '标记已整理', '复制整理提示词']) {
    assert.ok(src.ReadingInboxSection.includes(label), `ReadingInboxSection 缺少文案: ${label}`);
  }
  assert.ok(src.MentalModelsSection.includes('搜索思维模型'));

  for (const label of ['词库', '热身', '采矿', '联合练习']) {
    assert.ok(src.EnglishSection.includes(label), `EnglishSection 缺少文案: ${label}`);
  }
  assert.ok(src.EnglishWarmupSection.includes('这轮热身完了'));
  assert.ok(src.EnglishMiningSection.includes('只看到期'));
  assert.ok(src.MultiDeckBuilderSheet.includes('多词库联合造句'));

  assert.ok(src.CodingSection.includes('导入历史'));
  assert.ok(src.HistoryImportSheet.includes('导入历史编程记录'));

  assert.ok(src.WeeklySection.includes('本周承诺'));
  assert.ok(src.WeeklyCommitmentsStrip.includes('本周承诺'));
  assert.match(src.WeeklyCommitmentsStrip, /aria-expanded/);
  assert.match(src.WeeklyCommitmentsStrip, /useState\(false\)/);

  assert.ok(src.PasteJsonCheckoutSheet.includes('贴 JSON 结账'));
  assert.ok(src.AiInterrogatorSheet.includes('多轮拷问'));
  assert.ok(src.AiInterrogatorSheet.includes('落为知识卡草稿'));

  for (const label of ['贴 JSON 结账', '多轮拷问', '本周承诺']) {
    assert.ok(src.OutputView.includes(label), `OutputView 缺少文案: ${label}`);
  }
  assert.ok(src.CardsSection.includes('多轮拷问'));

  // 全部新 Sheet 从 ./ui 或 ../ui 引入，且不出现 createPortal
  const sheetFiles = [
    'BookTocSheet',
    'MultiDeckBuilderSheet',
    'HistoryImportSheet',
    'PasteJsonCheckoutSheet',
    'AiInterrogatorSheet',
  ];
  for (const key of sheetFiles) {
    assert.match(src[key], /Sheet[\s\S]*from '\.\.?\/ui'/, `${key} 必须复用 v2 Sheet`);
    assert.doesNotMatch(src[key], /createPortal/, `${key} 不得使用 createPortal 自造弹层`);
  }

  // 新写与改动的 v2.2 文件不含硬编码色值、不含 level_up 弹窗与 confetti
  const newAndEditedFiles = Object.entries(files).filter(([k]) => k !== 'OutputView');
  for (const [key, relPath] of newAndEditedFiles) {
    const content = src[key];
    assert.doesNotMatch(content, /#[0-9a-fA-F]{3,8}\b/, `${relPath} 含硬编码 hex 色值`);
    assert.doesNotMatch(content, /\brgba?\(/, `${relPath} 含硬编码 rgb/rgba 色值`);
    assert.doesNotMatch(content, /\blevel_up\b/, `${relPath} 不得含 level_up`);
    assert.doesNotMatch(content, /\bconfetti\b/i, `${relPath} 不得含 confetti`);
  }

  // package.json test 脚本包含 scripts/v2-2-features.test.mjs
  const pkg = JSON.parse(read('package.json'));
  assert.ok(
    pkg.scripts.test.includes('scripts/v2-2-features.test.mjs'),
    'package.json test 脚本必须包含 scripts/v2-2-features.test.mjs',
  );
});

test('v2.2 R2 守卫: BookToc 走演示安全本地 hook、client 含 patchLearningLoop、采矿子页无重复联合练习', () => {
  const booksSrc = read('src/components/v2/library/BooksSection.tsx');
  assert.doesNotMatch(
    booksSrc,
    /@\/lib\/learning-loop-storage/,
    'BooksSection 不得再 import @/lib/learning-loop-storage',
  );
  assert.doesNotMatch(
    booksSrc,
    /\buseBookTocStore\b/,
    'BooksSection 不得直接引用 v1 useBookTocStore',
  );
  assert.match(booksSrc, /\buseV2BookTocStore\b/, 'BooksSection 应使用 useV2BookTocStore');

  const hookPath = 'src/components/v2/library/useV2BookTocStore.ts';
  assert.ok(fs.existsSync(path.resolve(process.cwd(), hookPath)), '缺少 useV2BookTocStore.ts');
  const hookSrc = read(hookPath);
  assert.match(hookSrc, /\bDEMO_MODE\b/, 'useV2BookTocStore 必须判断 DEMO_MODE');
  assert.ok(
    hookSrc.includes('compoundos_v8_book_toc_v1'),
    'useV2BookTocStore 必须复用键名 compoundos_v8_book_toc_v1',
  );
  assert.doesNotMatch(hookSrc, /\bfetch\s*\(/, 'useV2BookTocStore 不得直接调用 fetch');

  const clientSrc = read('src/lib/v2/client.ts');
  assert.match(clientSrc, /export async function patchLearningLoop\b/, 'client.ts 必须导出 patchLearningLoop');
  assert.match(
    clientSrc,
    /\/api\/learning-loop[\s\S]{0,120}method:\s*['"]PATCH['"]/,
    'client.ts patchLearningLoop 必须使用 PATCH /api/learning-loop',
  );

  const miningSrc = read('src/components/v2/library/EnglishMiningSection.tsx');
  assert.equal(
    miningSrc.includes('联合练习'),
    false,
    'EnglishMiningSection 不得重复包含「联合练习」文案',
  );
});
