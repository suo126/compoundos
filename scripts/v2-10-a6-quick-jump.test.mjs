import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  buildQuickJumpCardItem,
  filterQuickJumpItems,
  isQuickJumpShortcut,
  normalizeQuickJumpQuery,
  recentQuickJumpCards,
  scoreQuickJumpItem,
  stepQuickJumpIndex,
} = await import('../src/lib/v2/quick-jump.ts');

const read = (p) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');

function walkFiles(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, acc);
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

const EXPECTED_TAIL =
  'scripts/v2-7-visual-calm.test.mjs scripts/v2-8-a4-sheets-linked.test.mjs scripts/v2-9-a5-workflow-polish.test.mjs scripts/v2-10-a6-quick-jump.test.mjs scripts/v2-11-a7-ssr-xrobots.test.mjs scripts/v2-12-export-nightly-mood-free.test.mjs scripts/v2-13-warm-craft-redesign.test.mjs scripts/v2-4-tactile.test.mjs';

// ============================================================================
// 1. quick-jump.ts 纯函数单测
// ============================================================================

test('v2.10: normalizeQuickJumpQuery 与 scoreQuickJumpItem 档位、大小写无关及多词匹配准确', () => {
  assert.equal(normalizeQuickJumpQuery('  Hello   WORLD \t\n 护城河  '), 'hello world 护城河');
  assert.equal(normalizeQuickJumpQuery('   '), '');

  const prefixItem = {
    id: 'c1',
    kind: 'card',
    title: '护城河理论',
    subtitle: '竞争优势',
    tags: ['投资'],
    keywords: 'moat',
  };
  const containsTitleItem = {
    id: 'c2',
    kind: 'card',
    title: '商业护城河模型',
    subtitle: '竞争优势',
    tags: ['投资'],
    keywords: 'moat',
  };
  const exactTagItem = {
    id: 'c3',
    kind: 'card',
    title: '长期复利',
    subtitle: '复利效应',
    tags: ['护城河', '芒格'],
  };
  const partialTagItem = {
    id: 'c4',
    kind: 'card',
    title: '长期复利',
    subtitle: '复利效应',
    tags: ['企业护城河分析'],
  };
  const subtitleItem = {
    id: 'c5',
    kind: 'card',
    title: '结构优势',
    subtitle: '构成护城河的关键因素',
    tags: ['商业'],
  };
  const keywordsItem = {
    id: 'nav:test',
    kind: 'nav',
    title: '其他页面',
    subtitle: '简介',
    keywords: 'moat 护城河 入口',
  };

  // 空查询返回 0
  assert.equal(scoreQuickJumpItem('', prefixItem), 0);
  assert.equal(scoreQuickJumpItem('   ', prefixItem), 0);

  // 精确档位与严格排序
  assert.equal(scoreQuickJumpItem('护城河', prefixItem), 100);
  assert.equal(scoreQuickJumpItem('护城河', containsTitleItem), 80);
  assert.equal(scoreQuickJumpItem('护城河', exactTagItem), 65);
  assert.equal(scoreQuickJumpItem('护城河', partialTagItem), 55);
  assert.equal(scoreQuickJumpItem('护城河', subtitleItem), 35);
  assert.equal(scoreQuickJumpItem('护城河', keywordsItem), 30);
  assert.equal(scoreQuickJumpItem('不存在', prefixItem), 0);

  // 多个标签中既有包含又有精确匹配，应返回最高档 65
  assert.equal(
    scoreQuickJumpItem('tag', {
      id: 'c-tag',
      kind: 'card',
      title: '无匹配',
      tags: ['my-tag', 'TAG'],
    }),
    65,
  );

  // 大小写无关（覆盖 title / tags / subtitle / keywords）
  assert.equal(
    scoreQuickJumpItem('REACT', { id: 'en1', kind: 'card', title: 'React Hooks' }),
    100,
  );
  assert.equal(
    scoreQuickJumpItem('HOOKS', { id: 'en2', kind: 'card', title: 'React Hooks' }),
    80,
  );
  assert.equal(
    scoreQuickJumpItem('FSRS', { id: 'en3', kind: 'card', title: '复习', tags: ['fsrs'] }),
    65,
  );
  assert.equal(
    scoreQuickJumpItem('MEMORY', { id: 'en4', kind: 'card', title: '复习', subtitle: 'Memory decay' }),
    35,
  );
  assert.equal(
    scoreQuickJumpItem('SPARKLES', { id: 'act', kind: 'action', title: 'AI', keywords: 'sparkles ai' }),
    30,
  );

  // 多词查询：所有词都必须命中，取各词最低命中档位
  const multiCard = {
    id: 'm1',
    kind: 'card',
    title: '护城河与复利',
    subtitle: '长期本质规律',
    tags: ['芒格'],
    keywords: 'buffett',
  };
  assert.equal(scoreQuickJumpItem('护城河 复利', multiCard), 80); // min(100, 80)
  assert.equal(scoreQuickJumpItem('护城河 芒格', multiCard), 65); // min(100, 65)
  assert.equal(scoreQuickJumpItem('护城河 本质', multiCard), 35); // min(100, 35)
  assert.equal(scoreQuickJumpItem('护城河 buffett', multiCard), 30); // min(100, 30)
  assert.equal(scoreQuickJumpItem('护城河 不存在', multiCard), 0);
});

test('v2.10: filterQuickJumpItems 保持稳定排序、支持空查询与截断且不修改入参', () => {
  const items = [
    { id: '1', kind: 'nav', title: '其他', keywords: 'alpha' }, // score 30
    { id: '2', kind: 'card', title: 'beta alpha', subtitle: 's' }, // score 80
    { id: '3', kind: 'card', title: 'alpha one', subtitle: 's' }, // score 100
    { id: '4', kind: 'card', title: 'alpha two', subtitle: 's' }, // score 100 (tie-break after 3)
    { id: '5', kind: 'card', title: 'gamma', tags: ['alpha'] }, // score 65
  ];
  const snapshot = JSON.stringify(items);

  // 空白查询按原序截断
  assert.deepEqual(
    filterQuickJumpItems(items, '   ', 3).map((x) => x.id),
    ['1', '2', '3'],
  );

  // 非空查询按分数降序，同分保持原序
  assert.deepEqual(
    filterQuickJumpItems(items, 'alpha').map((x) => x.id),
    ['3', '4', '2', '5', '1'],
  );

  // limit 截断
  assert.deepEqual(
    filterQuickJumpItems(items, 'alpha', 2).map((x) => x.id),
    ['3', '4'],
  );

  // 无命中返回空数组
  assert.deepEqual(filterQuickJumpItems(items, 'zzz-no-match'), []);

  // 入参未被修改
  assert.equal(JSON.stringify(items), snapshot);
});

test('v2.10: recentQuickJumpCards 按 created_at 降序、非法时间排最后、过滤空 ID 且不修改入参', () => {
  const cards = [
    { id: 'old', created_at: '2026-12-01T08:00:00.000Z' },
    { id: '', created_at: '2026-12-31T08:00:00.000Z' },
    { id: '   ', created_at: '2026-12-31T09:00:00.000Z' },
    { id: 'bad-1', created_at: 'not-a-date' },
    { id: 'newest', created_at: '2026-12-30T10:00:00.000Z' },
    { id: 'mid-a', created_at: '2026-12-15T10:00:00.000Z' },
    { id: 'mid-b', created_at: '2026-12-15T10:00:00.000Z' },
    { id: 'bad-2', created_at: '' },
  ];
  const snapshot = JSON.stringify(cards);

  assert.deepEqual(
    recentQuickJumpCards(cards, 10).map((c) => c.id),
    ['newest', 'mid-a', 'mid-b', 'old', 'bad-1', 'bad-2'],
  );
  assert.deepEqual(
    recentQuickJumpCards(cards, 2).map((c) => c.id),
    ['newest', 'mid-a'],
  );
  assert.equal(JSON.stringify(cards), snapshot);
});

test('v2.10: stepQuickJumpIndex / isQuickJumpShortcut / buildQuickJumpCardItem 行为准确', () => {
  // stepQuickJumpIndex
  assert.equal(stepQuickJumpIndex(0, 1, 0), -1);
  assert.equal(stepQuickJumpIndex(0, -1, -2), -1);
  assert.equal(stepQuickJumpIndex(0, -1, 5), 4);
  assert.equal(stepQuickJumpIndex(4, 1, 5), 0);
  assert.equal(stepQuickJumpIndex(-1, 1, 5), 0);
  assert.equal(stepQuickJumpIndex(1, 1, 5), 2);

  // isQuickJumpShortcut
  assert.equal(isQuickJumpShortcut({ key: 'k', ctrlOrMeta: true }), true);
  assert.equal(isQuickJumpShortcut({ key: 'K', ctrlOrMeta: true }), true);
  assert.equal(isQuickJumpShortcut({ key: 'Process', code: 'KeyK', ctrlOrMeta: true }), true);
  assert.equal(isQuickJumpShortcut({ key: 'k', ctrlOrMeta: false }), false);
  assert.equal(isQuickJumpShortcut({ key: 'k', ctrlOrMeta: true, alt: true }), false);
  assert.equal(isQuickJumpShortcut({ key: 'k', ctrlOrMeta: true, shift: true }), false);
  assert.equal(isQuickJumpShortcut({ key: 'k', ctrlOrMeta: true, isComposing: true }), false);
  assert.equal(isQuickJumpShortcut({ key: 'j', code: 'KeyJ', ctrlOrMeta: true }), false);

  // buildQuickJumpCardItem
  assert.deepEqual(
    buildQuickJumpCardItem({
      id: 'card-42',
      title: '护城河',
      core: '结构性竞争优势',
      tags: ['投资', '芒格'],
    }),
    {
      id: 'card:card-42',
      kind: 'card',
      title: '护城河',
      subtitle: '结构性竞争优势',
      tags: ['投资', '芒格'],
      cardId: 'card-42',
    },
  );
});

// ============================================================================
// 2. QuickJumpSheet / V2App / quick-jump 源码守卫
// ============================================================================

test('v2.10 守卫: QuickJumpSheet、V2App 侧栏入口与手机顶栏零新增', () => {
  const libSrc = read('src/lib/v2/quick-jump.ts');
  assert.equal(libSrc.includes('fetch('), false, 'quick-jump.ts 不得调用 fetch');
  assert.doesNotMatch(libSrc, /from\s+['"]react['"]/, 'quick-jump.ts 不得依赖 React');

  const sheetSrc = read('src/components/v2/QuickJumpSheet.tsx');
  assert.match(sheetSrc, /from\s+['"]@\/components\/ModalShell['"]/);
  assert.doesNotMatch(sheetSrc, /\bSheet\b/, 'QuickJumpSheet 应复用 ModalShell 而非 Sheet');
  assert.ok(sheetSrc.includes('role="listbox"'));
  assert.ok(sheetSrc.includes('role="option"'));
  assert.ok(sheetSrc.includes('role="combobox"'));
  assert.equal(sheetSrc.includes('fetch('), false, 'QuickJumpSheet 不得调用 fetch');
  assert.doesNotMatch(sheetSrc, /\bfont-sans\b/);
  assert.ok(sheetSrc.includes('没有找到'));
  assert.ok(sheetSrc.includes('↑↓'));
  assert.ok(sheetSrc.includes('Enter'));
  assert.ok(sheetSrc.includes('Esc'));

  for (const label of [
    '输出',
    '复习',
    '知识库',
    '健身',
    '知识库 · 卡片',
    '知识库 · 书架',
    '知识库 · 编程',
    '知识库 · 英语',
    '知识库 · 复盘',
    'AI 助手',
    '计时',
    '盲盒',
    '设置',
  ]) {
    assert.ok(sheetSrc.includes(`'${label}'`), `QuickJumpSheet 静态入口缺少「${label}」`);
  }

  const appSrc = read('src/components/v2/V2App.tsx');
  assert.match(appSrc, /\bisQuickJumpShortcut\b/);
  const sidebarBtnMatch = appSrc.match(
    /<button[\s\S]*?setQuickJumpOpen\(true\)[\s\S]*?<\/button>/,
  );
  assert.ok(sidebarBtnMatch, 'V2App 桌面侧栏缺少打开快寻的按钮');
  assert.match(sidebarBtnMatch[0], /\bh-11\b/);
  assert.ok(sidebarBtnMatch[0].includes('快寻'));
  assert.ok(sidebarBtnMatch[0].includes('⌘K'));
  assert.ok(appSrc.includes('<QuickJumpSheet'));
  assert.ok(appSrc.includes('<BlindBoxSheet'));

  // 手机顶栏保持零新增
  const mobileHeaderTag = '<header className="v2-pt-safe sticky top-0 z-20 bg-v2-bg lg:hidden">';
  const headerStart = appSrc.indexOf(mobileHeaderTag);
  assert.ok(headerStart >= 0, 'V2App 手机顶栏 <header> 签名不得变更');
  const headerEnd = appSrc.indexOf('</header>', headerStart);
  assert.ok(headerEnd > headerStart);
  const mobileHeaderBlock = appSrc.slice(headerStart, headerEnd);
  assert.equal(mobileHeaderBlock.includes('Search'), false, '手机顶栏不得新增 Search 图标');
  assert.equal(mobileHeaderBlock.includes('快寻'), false, '手机顶栏不得新增快寻');
  assert.equal(mobileHeaderBlock.includes('⌘K'), false, '手机顶栏不得新增 ⌘K');
});

// ============================================================================
// 3. PWA / robots 审计守卫
// ============================================================================

test('v2.10 守卫: layout.tsx / _headers noindex、manifest 图标与 share_target 完整性', () => {
  const layoutSrc = read('src/app/layout.tsx');
  assert.match(layoutSrc, /robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
  assert.match(layoutSrc, /appleWebApp:\s*\{[\s\S]*title:\s*'CompoundOS'/);
  assert.ok(layoutSrc.includes('/icons/apple-touch-icon.png'));
  assert.ok(layoutSrc.includes('THEME_COLORS.light'));
  assert.ok(layoutSrc.includes('THEME_COLORS.dark'));

  const headersSrc = read('public/_headers');
  const rootBlockMatch = headersSrc.match(/^\/\*[\s\S]*?(?=\n\/|$)/);
  assert.ok(rootBlockMatch, 'public/_headers 缺少 /* 区块');
  assert.ok(
    rootBlockMatch[0].includes('X-Robots-Tag: noindex, nofollow'),
    'public/_headers 的 /* 区块须包含 X-Robots-Tag: noindex, nofollow',
  );

  // manifest.json 图标文件全存在且非空
  const manifest = JSON.parse(read('public/manifest.json'));
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length > 0);
  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith('/icons/'), `manifest icon 路径异常: ${icon.src}`);
    const full = path.resolve(process.cwd(), 'public', icon.src.replace(/^\/+/, ''));
    assert.equal(fs.existsSync(full), true, `缺失图标文件: ${full}`);
    assert.ok(fs.statSync(full).size > 0, `图标文件为空: ${full}`);
  }
  const appleIcon = path.resolve(process.cwd(), 'public/icons/apple-touch-icon.png');
  assert.equal(fs.existsSync(appleIcon), true);
  assert.ok(fs.statSync(appleIcon).size > 0);

  // share_target 匹配 captureShareIntent
  assert.equal(manifest.share_target.action, '/');
  assert.equal(manifest.share_target.method, 'GET');
  assert.deepEqual(manifest.share_target.params, {
    title: 'share_title',
    text: 'share_text',
    url: 'share_url',
  });

  // 未创建 robots.ts / robots.txt，sw.js 仍保持 v15
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'src/app/robots.ts')), false);
  assert.equal(fs.existsSync(path.resolve(process.cwd(), 'public/robots.txt')), false);
  assert.ok(read('public/sw.js').includes('-v15'));
});

// ============================================================================
// 4. OutputView 超长文本非静默截断、版本台账与全局红线守卫
// ============================================================================

test('v2.10 守卫: OutputView 非静默截断、版本台账与红线', () => {
  const outputSrc = read('src/components/v2/OutputView.tsx');
  const idIdx = outputSrc.indexOf('id="v2-output-text"');
  assert.ok(idIdx >= 0);
  const rowsIdx = outputSrc.indexOf('rows={3}', idIdx);
  assert.ok(rowsIdx > idIdx);
  const textareaBlock = outputSrc.slice(idIdx, rowsIdx + 30);
  assert.equal(
    textareaBlock.includes('maxLength={4000}'),
    false,
    '主输出框不得再使用 maxLength={4000} 静默截断',
  );
  assert.match(outputSrc, /import\s*\{[^}]*\bOUTPUT_TEXT_MAX\b[^}]*\}\s*from\s*'@\/lib\/v2\/preset'/);
  assert.ok(outputSrc.includes('内容原样保留在框里'));
  assert.ok(outputSrc.includes('上限'));
  assert.match(outputSrc, /canSubmit\s*=\s*[^\n]*overLimit/);

  const outputLines = outputSrc.split('\n').length;
  assert.ok(outputLines < 1200, `OutputView.tsx 行数 ${outputLines} 必须 < 1200`);

  // 全站 src/components/v2/** 无 font-sans 且每文件 ≤ 1200 行
  for (const absPath of walkFiles(path.resolve(process.cwd(), 'src/components/v2'))) {
    const rel = path.relative(process.cwd(), absPath);
    const src = fs.readFileSync(absPath, 'utf8');
    assert.doesNotMatch(src, /\bfont-sans\b/, `${rel} 不得使用 font-sans`);
    const lines = src.split('\n').length;
    assert.ok(lines <= 1200, `${rel} 行数 ${lines} 超过 1200 行上限`);
  }

  // 新增与修改文件无硬编码 hex/rgb 且无 confetti / level_up
  for (const rel of [
    'src/lib/v2/quick-jump.ts',
    'src/components/v2/QuickJumpSheet.tsx',
    'src/components/v2/V2App.tsx',
    'src/components/v2/OutputView.tsx',
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${rel} 不得含硬编码 hex 色值`);
    assert.doesNotMatch(src, /\brgba?\(/, `${rel} 不得含硬编码 rgb/rgba 色值`);
    assert.doesNotMatch(src, /\bconfetti\b/i, `${rel} 不得含 confetti`);
    assert.doesNotMatch(src, /\blevel_up\b/, `${rel} 不得含 level_up`);
  }

  // 版本台账 docs/version-history.md
  const ledgerPath = path.resolve(process.cwd(), 'docs/version-history.md');
  assert.equal(fs.existsSync(ledgerPath), true, '缺少 docs/version-history.md');
  const ledger = fs.readFileSync(ledgerPath, 'utf8');
  for (const token of [
    'v2.5',
    'v2.6',
    'v2.7',
    'v2.8',
    'v2.9',
    'v2.10',
    '#18',
    '#19',
    '#20',
    '#21',
    '#22',
    '7ec13251',
    '569307eb',
    '2a0f18b5',
    '195a6a83',
    '61e07e75',
    'feat/a6-quick-jump-and-pwa-audit',
  ]) {
    assert.ok(ledger.includes(token), `docs/version-history.md 缺少 ${token}`);
  }

  // package.json 红线
  const pkg = JSON.parse(read('package.json'));
  assert.equal(Object.keys(pkg.dependencies).length, 8);
  assert.ok(
    pkg.scripts.test.trim().endsWith(EXPECTED_TAIL),
    `package.json scripts.test 须以 ${EXPECTED_TAIL} 结尾`,
  );
});
