import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  buildCardLinkDegrees,
  cardLinkDegreeFor,
  countLinkedCards,
  filterCardsByLinked,
} = await import('../src/lib/v2/card-linked.ts');

const {
  OUTPUT_TEXT_MAX,
  PRESERVED_DRAFT_MARKER,
  buildWordSentencePreset,
  mergePresetWithDraft,
} = await import('../src/lib/v2/preset.ts');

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
// 1. card-linked.ts 纯函数单测
// ============================================================================

test('v2.8: buildCardLinkDegrees / cardLinkDegreeFor 统计双向度数并跳过自环与空白 ID', () => {
  assert.deepEqual(buildCardLinkDegrees([]), {});

  const links = [
    { a: 'card-1', b: 'card-2', createdAt: '2026-12-20T10:00:00.000Z' },
    { a: ' card-1 ', b: 'card-3', createdAt: '2026-12-21T10:00:00.000Z' },
    // 反向重复边不重复计数
    { a: 'card-2', b: 'card-1', createdAt: '2026-12-22T10:00:00.000Z' },
    // 自环与空白应跳过
    { a: 'card-1', b: ' card-1 ', createdAt: '2026-12-23T10:00:00.000Z' },
    { a: '   ', b: 'card-4', createdAt: '2026-12-24T10:00:00.000Z' },
    { a: 'card-4', b: '', createdAt: '2026-12-24T10:00:00.000Z' },
    // 指向已删除卡片的残边
    { a: 'card-2', b: 'deleted-99', createdAt: '2026-12-25T10:00:00.000Z' },
  ];

  const degrees = buildCardLinkDegrees(links);
  assert.equal(degrees['card-1'], 2);
  assert.equal(degrees['card-2'], 2);
  assert.equal(degrees['card-3'], 1);
  assert.equal(degrees['deleted-99'], 1);
  assert.equal(degrees['card-4'], undefined);

  // cardLinkDegreeFor 自动 trim 且对未知/空白 ID 返回 0
  assert.equal(cardLinkDegreeFor(' card-1 ', degrees), 2);
  assert.equal(cardLinkDegreeFor('card-3', degrees), 1);
  assert.equal(cardLinkDegreeFor('unknown', degrees), 0);
  assert.equal(cardLinkDegreeFor('   ', degrees), 0);
  assert.equal(cardLinkDegreeFor('neg', { neg: -3 }), 0);
});

test('v2.8: countLinkedCards 与 filterCardsByLinked 只计当前知识库内的已连卡片且每卡只计一次', () => {
  const degrees = buildCardLinkDegrees([
    { a: 'c1', b: 'c2', createdAt: '2026-12-20T10:00:00.000Z' },
    { a: 'c1', b: 'deleted-card', createdAt: '2026-12-21T10:00:00.000Z' },
  ]);

  const cards = [
    { id: 'c1', title: '一' },
    { id: 'c2', title: '二' },
    { id: 'c3', title: '三' },
  ];

  // deleted-card 不在当前库内，不计入；c1 有 2 条边也只计 1 张卡片
  assert.equal(countLinkedCards(cards, degrees), 2);
  // 防御重复 id 不重复计
  assert.equal(countLinkedCards([...cards, { id: 'c1', title: 'dup' }], degrees), 2);
  assert.equal(countLinkedCards(cards, {}), 0);

  // filterCardsByLinked: true 仅保留已连；false 保留全部
  assert.deepEqual(
    filterCardsByLinked(cards, degrees, true).map((c) => c.id),
    ['c1', 'c2'],
  );
  assert.deepEqual(
    filterCardsByLinked(cards, degrees, false).map((c) => c.id),
    ['c1', 'c2', 'c3'],
  );
  assert.deepEqual(filterCardsByLinked(cards, {}, true), []);
});

// ============================================================================
// 2. preset.ts 纯函数单测
// ============================================================================

test('v2.8: mergePresetWithDraft 在空草稿/重复预填/已有草稿/超长输入/空预填下均表现正确', () => {
  assert.equal(PRESERVED_DRAFT_MARKER, '— 原草稿 —');
  assert.equal(OUTPUT_TEXT_MAX, 4000);

  // 空草稿 -> 直接带入，不标记 preserved
  assert.deepEqual(mergePresetWithDraft('用「resilient」造一个句子：', ''), {
    text: '用「resilient」造一个句子：',
    preserved: false,
  });
  assert.deepEqual(mergePresetWithDraft('新预填', '   \n\t  '), {
    text: '新预填',
    preserved: false,
  });

  // 相同内容 -> 不重复拼接
  assert.deepEqual(mergePresetWithDraft('新预填', '  新预填  '), {
    text: '新预填',
    preserved: false,
  });

  // 已有内容已以本次预填开头（重复点击同一预填，或已在预填后写了句子）-> 保持现有文本原样，不重复也不丢字
  assert.deepEqual(
    mergePresetWithDraft('用「resilient」造一个句子：', '用「resilient」造一个句子：The team stayed resilient.'),
    {
      text: '用「resilient」造一个句子：The team stayed resilient.',
      preserved: false,
    },
  );

  // 非空且不同草稿 -> 保留原草稿在下方
  const merged = mergePresetWithDraft('用「resilient」造一个句子：', '刚才写了一半的读书笔记');
  assert.equal(merged.preserved, true);
  assert.ok(merged.text.startsWith('用「resilient」造一个句子：'));
  const markerIdx = merged.text.indexOf(PRESERVED_DRAFT_MARKER);
  const oldIdx = merged.text.indexOf('刚才写了一半的读书笔记');
  assert.ok(markerIdx > 0, '应包含原草稿分隔标记');
  assert.ok(oldIdx > markerIdx, '原草稿应接在分隔标记之后');

  // 超长输入 -> 截断至 OUTPUT_TEXT_MAX 以内
  const longMerged = mergePresetWithDraft('A'.repeat(2500), 'B'.repeat(2500));
  assert.equal(longMerged.preserved, true);
  assert.equal(longMerged.text.length, OUTPUT_TEXT_MAX);

  // 空预填 -> 绝不清空已有草稿
  assert.deepEqual(mergePresetWithDraft('   ', '我已写好的草稿'), {
    text: '我已写好的草稿',
    preserved: false,
  });
});

test('v2.8: buildWordSentencePreset 正确格式化词条、截断超长释义并设置 english 来源与 ref', () => {
  const withMeaning = buildWordSentencePreset('  resilient  ', '  有韧性的；能迅速恢复的  ');
  assert.deepEqual(withMeaning, {
    text: '用「resilient」（有韧性的；能迅速恢复的）造一个句子：',
    source: 'english',
    ref: 'resilient',
  });

  const withoutMeaning = buildWordSentencePreset('  compound ', null);
  assert.deepEqual(withoutMeaning, {
    text: '用「compound」造一个句子：',
    source: 'english',
    ref: 'compound',
  });

  const blankMeaning = buildWordSentencePreset('hedge', '   ');
  assert.deepEqual(blankMeaning, {
    text: '用「hedge」造一个句子：',
    source: 'english',
    ref: 'hedge',
  });

  const longMeaning = '测'.repeat(90);
  const truncated = buildWordSentencePreset('nuance', longMeaning);
  assert.equal(truncated.source, 'english');
  assert.equal(truncated.ref, 'nuance');
  assert.equal(truncated.text, `用「nuance」（${'测'.repeat(60)}）造一个句子：`);
});

// ============================================================================
// 3. 源码与红线守卫
// ============================================================================

test('v2.8 守卫: 已连入口、无 footer 安全区、跨页预填防覆盖、单词造句桥、无 font-sans 与红线', () => {
  // 1) CardsSection.tsx: 接入 useCardLinks + card-linked，含「已连」与 v2-num，不含「关联回声」，且防并发变更
  const cardsSrc = read('src/components/v2/library/CardsSection.tsx');
  assert.match(cardsSrc, /import\s*\{[^}]*useCardLinks[^}]*\}\s*from\s*'\.\.\/useCardLinks'/);
  assert.match(cardsSrc, /\bbuildCardLinkDegrees\b/);
  assert.match(cardsSrc, /\bcountLinkedCards\b/);
  assert.match(cardsSrc, /\bcardLinkDegreeFor\b/);
  assert.match(cardsSrc, /\bfilterCardsByLinked\b/);
  assert.ok(cardsSrc.includes('已连'));
  assert.match(cardsSrc, /\bv2-num\b/);
  assert.equal(cardsSrc.includes('关联回声'), false, 'CardsSection 不得包含「关联回声」字样');
  assert.match(cardsSrc, /disabled=\{busy !== null\}/);
  assert.match(cardsSrc, /if \(!card \|\| busy\) return;/);

  // 2) ui.tsx: Sheet 无 footer 时内容区带 env(safe-area-inset-bottom)
  const uiSrc = read('src/components/v2/ui.tsx');
  assert.ok(
    uiSrc.includes('pb-[max(20px,env(safe-area-inset-bottom))]'),
    'Sheet 无 footer 时内容区必须保留 safe-area 底部安全间距',
  );

  // 3) OutputView.tsx: 引入 mergePresetWithDraft 且不再直接 setText(outputPreset.text)
  const outputSrc = read('src/components/v2/OutputView.tsx');
  assert.match(outputSrc, /\bmergePresetWithDraft\b/);
  assert.equal(
    outputSrc.includes('setText(outputPreset.text)'),
    false,
    'OutputView 不得再直接 setText(outputPreset.text) 覆盖原草稿',
  );
  const outputLineCount = outputSrc.split('\n').length;
  assert.ok(outputLineCount < 1200, `OutputView.tsx 行数 ${outputLineCount} 必须 < 1200`);

  // 4) EnglishMiningSection.tsx: 含「造句」与 buildWordSentencePreset，不含「联合练习」
  const miningSrc = read('src/components/v2/library/EnglishMiningSection.tsx');
  assert.ok(miningSrc.includes('造句'));
  assert.match(miningSrc, /\bbuildWordSentencePreset\b/);
  assert.equal(
    miningSrc.includes('联合练习'),
    false,
    'EnglishMiningSection 不得包含「联合练习」',
  );

  // 5) 全站 src/components/v2/** 及 src/app/v2.css 不得出现 font-sans
  const v2Files = walkFiles(path.resolve(process.cwd(), 'src/components/v2'));
  for (const absPath of v2Files) {
    const rel = path.relative(process.cwd(), absPath);
    const src = fs.readFileSync(absPath, 'utf8');
    assert.doesNotMatch(src, /\bfont-sans\b/, `${rel} 不得使用 font-sans`);
  }
  assert.doesNotMatch(read('src/app/v2.css'), /\bfont-sans\b/, 'src/app/v2.css 不得使用 font-sans');

  // 6) package.json 红线：8 个运行时依赖；测试脚本顺序 v2-7 -> v2-8 -> v2-4 结尾
  const pkg = JSON.parse(read('package.json'));
  assert.equal(Object.keys(pkg.dependencies).length, 8);
  const testCmd = pkg.scripts.test.trim();
  assert.ok(
    testCmd.endsWith(
      'scripts/v2-7-visual-calm.test.mjs scripts/v2-8-a4-sheets-linked.test.mjs scripts/v2-9-a5-workflow-polish.test.mjs scripts/v2-10-a6-quick-jump.test.mjs scripts/v2-11-a7-ssr-xrobots.test.mjs scripts/v2-12-export-nightly-mood-free.test.mjs scripts/v2-13-warm-craft-redesign.test.mjs scripts/v2-4-tactile.test.mjs',
    ),
    'package.json scripts.test 须按 v2-7 -> v2-8 -> v2-4 顺序结尾',
  );

  // 7) 新增与修改文件零硬编码 hex/rgb 且无 confetti / level_up
  for (const rel of [
    'src/lib/v2/card-linked.ts',
    'src/lib/v2/preset.ts',
    'src/components/v2/library/CardsSection.tsx',
    'src/components/v2/library/EnglishMiningSection.tsx',
    'src/components/v2/OutputView.tsx',
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${rel} 不得含硬编码 hex 色值`);
    assert.doesNotMatch(src, /\brgba?\(/, `${rel} 不得含硬编码 rgb/rgba 色值`);
    assert.doesNotMatch(src, /\bconfetti\b/i, `${rel} 不得含 confetti`);
    assert.doesNotMatch(src, /\blevel_up\b/, `${rel} 不得含 level_up`);
  }
});
