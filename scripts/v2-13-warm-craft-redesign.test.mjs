import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const { THEME_COLORS } = await import('../src/lib/theme-core.ts');
const {
  CLAY_ALL_ASSET_PATHS,
  CLAY_ASSETS,
  clayForPillar,
} = await import('../src/lib/v2/clay.ts');
const { MOOD_OPTIONS } = await import('../src/lib/v2/mood.ts');

const read = (p) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');

function walkFiles(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, acc);
    else if (/\.(ts|tsx)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

function parseCssVars(block) {
  const vars = {};
  const re = /(--v2-[a-z0-9-]+)\s*:\s*([^;]+);/g;
  let match;
  while ((match = re.exec(block)) !== null) {
    vars[match[1]] = match[2].trim();
  }
  return vars;
}

function relativeLuminance(hex) {
  const clean = hex.replace('#', '');
  assert.match(clean, /^[0-9a-fA-F]{6}$/, `非 6 位 hex 色值: ${hex}`);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const linearize = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

function contrastRatio(fgHex, bgHex) {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const EXPECTED_TAIL =
  'scripts/v2-10-a6-quick-jump.test.mjs scripts/v2-11-a7-ssr-xrobots.test.mjs scripts/v2-12-export-nightly-mood-free.test.mjs scripts/v2-13-warm-craft-redesign.test.mjs scripts/v2-4-tactile.test.mjs';

// ============================================================================
// 1. Tokens: v2.css 浅/深双主题精确色值与 WCAG AA (>= 4.5:1) 对比度
// ============================================================================

test('v2.13 Tokens: v2.css 浅/深双主题关键色值精确匹配且全核心色对满足 WCAG AA >= 4.5:1', () => {
  const css = read('src/app/v2.css');
  const lightMatch = css.match(/:root,\s*html\[data-theme='light'\]\s*\{([\s\S]*?)\}/);
  const darkMatch = css.match(/html\[data-theme='dark'\]\s*\{([\s\S]*?)\}/);
  assert.ok(lightMatch, 'v2.css 缺少 :root, html[data-theme=\'light\'] 区块');
  assert.ok(darkMatch, 'v2.css 缺少 html[data-theme=\'dark\'] 区块');

  const light = parseCssVars(lightMatch[1]);
  const dark = parseCssVars(darkMatch[1]);

  // Light exact key tokens
  assert.equal(light['--v2-bg'].toUpperCase(), '#FAF6EF');
  assert.equal(light['--v2-surface'].toUpperCase(), '#FFFDF9');
  assert.equal(light['--v2-ink'].toUpperCase(), '#1F1A17');
  assert.equal(light['--v2-accent'].toUpperCase(), '#1F1A17');
  assert.equal(light['--v2-terra'].toUpperCase(), '#D95D39');
  assert.equal(light['--v2-forest'].toUpperCase(), '#1F6F54');

  // Dark exact key tokens
  assert.equal(dark['--v2-bg'].toUpperCase(), '#171412');
  assert.equal(dark['--v2-surface'].toUpperCase(), '#211D1A');
  assert.equal(dark['--v2-ink'].toUpperCase(), '#F5EFE6');
  assert.equal(dark['--v2-accent'].toUpperCase(), '#E87855');
  assert.equal(dark['--v2-terra'].toUpperCase(), '#E87855');
  assert.equal(dark['--v2-forest'].toUpperCase(), '#4DA685');

  // WCAG AA >= 4.5:1 across light and dark themes
  for (const [themeName, tokens] of [
    ['light', light],
    ['dark', dark],
  ]) {
    for (const fgKey of ['--v2-ink', '--v2-ink-2', '--v2-ink-3']) {
      for (const bgKey of ['--v2-bg', '--v2-surface', '--v2-well']) {
        const ratio = contrastRatio(tokens[fgKey], tokens[bgKey]);
        assert.ok(
          ratio >= 4.5,
          `${themeName}: ${fgKey} (${tokens[fgKey]}) on ${bgKey} (${tokens[bgKey]}) contrast ${ratio.toFixed(2)} < 4.5`,
        );
      }
    }

    const semanticPairs = [
      ['--v2-on-accent', '--v2-accent'],
      ['--v2-accent-ink', '--v2-accent-soft'],
      ['--v2-on-forest', '--v2-forest'],
      ['--v2-warn', '--v2-warn-soft'],
      ['--v2-danger', '--v2-danger-soft'],
    ];
    for (const [fgKey, bgKey] of semanticPairs) {
      const ratio = contrastRatio(tokens[fgKey], tokens[bgKey]);
      assert.ok(
        ratio >= 4.5,
        `${themeName}: ${fgKey} (${tokens[fgKey]}) on ${bgKey} (${tokens[bgKey]}) contrast ${ratio.toFixed(2)} < 4.5`,
      );
    }
  }
});

// ============================================================================
// 2. Theme core & manifest
// ============================================================================

test('v2.13 Theme & Manifest: THEME_COLORS 与 manifest.json 同步为暖奶油 / 暖深炭', () => {
  assert.equal(THEME_COLORS.light, '#FAF6EF');
  assert.equal(THEME_COLORS.dark, '#171412');

  const manifest = JSON.parse(read('public/manifest.json'));
  assert.equal(manifest.background_color, '#FAF6EF');
  assert.equal(manifest.theme_color, '#FAF6EF');
});

// ============================================================================
// 3. Clay assets: 6 张黏土图标体积预算、导出契约与真实 UI 接线
// ============================================================================

test('v2.13 Clay Assets: 6 枚黏土 webp 资产完整、体积达标且全量接入真实 UI 组件', () => {
  const expectedKeys = ['sunPencil', 'book', 'laptop', 'headphones', 'dumbbell', 'stack'];
  assert.deepEqual(Object.keys(CLAY_ASSETS).sort(), [...expectedKeys].sort());
  assert.equal(CLAY_ALL_ASSET_PATHS.length, 6);
  assert.equal(new Set(CLAY_ALL_ASSET_PATHS).size, 6);

  assert.equal(clayForPillar('english'), 'headphones');
  assert.equal(clayForPillar('coding'), 'laptop');
  assert.equal(clayForPillar('reading'), 'book');
  assert.equal(clayForPillar('fitness'), 'dumbbell');

  const publicDir = path.resolve(process.cwd(), 'public');
  let totalBytes = 0;
  for (const [key, assetPath] of Object.entries(CLAY_ASSETS)) {
    assert.match(assetPath, /^\/icons\/clay\/clay-[a-z-]+\.webp$/, `异常路径 (${key}): ${assetPath}`);
    const abs = path.join(publicDir, assetPath.replace(/^\/+/, ''));
    assert.equal(fs.existsSync(abs), true, `缺失黏土图标文件: ${abs}`);
    const size = fs.statSync(abs).size;
    assert.ok(size > 0, `黏土图标文件为空: ${abs}`);
    assert.ok(size <= 12 * 1024, `黏土图标 ${assetPath} 体积 ${size}B 超过 12 KB 上限`);
    totalBytes += size;
  }
  assert.ok(totalBytes <= 60 * 1024, `黏土图标总体积 ${totalBytes}B 超过 60 KB 上限`);

  // ClayIcon.tsx 存在且被 V2App / OutputView / OutputStrip 引用
  const clayIconPath = path.resolve(process.cwd(), 'src/components/v2/ClayIcon.tsx');
  assert.equal(fs.existsSync(clayIconPath), true, '缺少 src/components/v2/ClayIcon.tsx');
  const clayIconSrc = fs.readFileSync(clayIconPath, 'utf8');
  assert.match(clayIconSrc, /export function ClayIcon\b/);
  assert.match(clayIconSrc, /\bCLAY_ASSETS\b/);

  for (const rel of [
    'src/components/v2/V2App.tsx',
    'src/components/v2/OutputView.tsx',
    'src/components/v2/OutputStrip.tsx',
  ]) {
    const src = read(rel);
    assert.match(src, /<ClayIcon\b/, `${rel} 必须渲染 <ClayIcon`);
  }

  // 全部 6 个 asset key 均被真实 UI 组件引用（非仅在定义文件里）
  const uiFiles = walkFiles(path.resolve(process.cwd(), 'src/components/v2')).filter(
    (abs) => !abs.endsWith(`${path.sep}ClayIcon.tsx`),
  );
  const combinedUi = uiFiles.map((abs) => fs.readFileSync(abs, 'utf8')).join('\n');

  for (const key of expectedKeys) {
    const directRef = new RegExp(`['"]${key}['"]`).test(combinedUi);
    const viaPillar =
      (key === 'headphones' && /clayForPillar\(['"]english['"]\)/.test(combinedUi)) ||
      (key === 'laptop' && /clayForPillar\(['"]coding['"]\)/.test(combinedUi)) ||
      (key === 'book' && /clayForPillar\(['"]reading['"]\)/.test(combinedUi)) ||
      (key === 'dumbbell' && /clayForPillar\(['"]fitness['"]\)/.test(combinedUi));
    assert.ok(
      directRef || viaPillar,
      `黏土图标 key "${key}" 未在任何 src/components/v2/** UI 组件中被真实引用`,
    );
  }
});

// ============================================================================
// 4. Guards: 色值/字体/行数/sw.js/wrangler/依赖红线
// ============================================================================

test('v2.13 Guards: 零硬编码色值、零 font-sans/font-mono、行数上限、sw v15、wrangler 与依赖红线', () => {
  const v2ComponentFiles = walkFiles(path.resolve(process.cwd(), 'src/components/v2'));
  const v2LibFiles = walkFiles(path.resolve(process.cwd(), 'src/lib/v2'));

  for (const absPath of [...v2ComponentFiles, ...v2LibFiles]) {
    const rel = path.relative(process.cwd(), absPath);
    const src = fs.readFileSync(absPath, 'utf8');
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${rel} 不得含硬编码 hex 色值`);
    assert.doesNotMatch(src, /\brgba?\(/, `${rel} 不得含硬编码 rgb/rgba 色值`);
  }

  for (const absPath of v2ComponentFiles) {
    const rel = path.relative(process.cwd(), absPath);
    const src = fs.readFileSync(absPath, 'utf8');
    assert.doesNotMatch(src, /\bfont-sans\b/, `${rel} 不得使用 font-sans`);
    assert.doesNotMatch(src, /\bfont-mono\b/, `${rel} 不得使用 font-mono`);
    const lines = src.split('\n').length;
    assert.ok(lines <= 1200, `${rel} 行数 ${lines} 超过 1200 行上限`);
  }

  const outputLines = read('src/components/v2/OutputView.tsx').split('\n').length;
  assert.ok(outputLines < 1200, `OutputView.tsx 行数 ${outputLines} 必须严格 < 1200`);

  const sw = read('public/sw.js');
  assert.ok(sw.includes('compoundos-static-v15'), 'public/sw.js 须保持 compoundos-static-v15');
  assert.ok(sw.includes('compoundos-shell-v15'), 'public/sw.js 须保持 compoundos-shell-v15');

  const wrangler = read('wrangler.jsonc');
  assert.match(wrangler, /"compatibility_flags"/);
  assert.equal(wrangler.includes('NEXT_PUBLIC_COMPOUND_DEMO=1'), false);

  const pkg = JSON.parse(read('package.json'));
  assert.equal(Object.keys(pkg.dependencies).length, 8, 'runtime dependencies 必须严格保持 8 个');
  assert.ok(
    pkg.scripts.test.trim().endsWith(EXPECTED_TAIL),
    `package.json scripts.test 须以 ${EXPECTED_TAIL} 结尾`,
  );
});

// ============================================================================
// 5. Redesign structure: 悬浮底栏、主输入卡结构、MoodDotStrip 单行、v2.12 完整保留
// ============================================================================

test('v2.13 Structure: 悬浮底栏、象牙白主输入卡、单行 MoodDotStrip、可折叠工具栏与 v2.12 完整保留', () => {
  const v2App = read('src/components/v2/V2App.tsx');
  assert.match(v2App, /bg-\[var\(--v2-dock-bg\)\]/, 'V2App 悬浮底栏须使用 --v2-dock-bg');
  assert.match(v2App, /rounded-\[28px\][\s\S]{0,160}--v2-dock-bg|bg-\[var\(--v2-dock-bg\)\][\s\S]{0,160}rounded-\[28px\]/);
  assert.match(v2App, /<ClayIcon\s+name=\{TAB_CLAY\[t\.id\]\}/, 'V2App 底栏每个 Tab 须渲染 ClayIcon');
  assert.match(v2App, /v2-liquid-indicator/);

  const outputView = read('src/components/v2/OutputView.tsx');
  assert.match(outputView, /rounded-\[28px\]\s+bg-v2-surface\s+p-4\s+shadow-\[var\(--v2-shadow-card\)\]/);

  // MoodDotStrip 位于 v2-output-text textarea 之后，且位于两个主操作按钮之前
  const textareaIdx = outputView.indexOf('id="v2-output-text"');
  const moodIdx = outputView.indexOf('<MoodDotStrip');
  const aiBtnIdx = outputView.indexOf('让 AI 递一句');
  const saveBtnIdx = outputView.indexOf('直接存下来');
  assert.ok(textareaIdx >= 0, 'OutputView 缺少 v2-output-text textarea');
  assert.ok(moodIdx > textareaIdx, 'MoodDotStrip 必须位于 v2-output-text textarea 之后');
  assert.ok(aiBtnIdx > moodIdx, '「让 AI 递一句」按钮必须位于 MoodDotStrip 之后');
  assert.ok(saveBtnIdx > moodIdx, '「直接存下来」按钮必须位于 MoodDotStrip 之后');

  // 折叠工具开关 + 双主/次药丸按钮
  assert.match(outputView, /aria-expanded=\{toolsOpen\}/, 'OutputView 须包含可折叠工具开关 aria-expanded');
  assert.ok(outputView.includes('bg-v2-accent'), '主按钮须使用高对比 bg-v2-accent');
  assert.ok(outputView.includes('aria-label="直接存下来"'), '次按钮须保留 aria-label="直接存下来"');
  assert.equal(outputView.includes('v2-scroll-x flex flex-nowrap'), false, 'OutputView 不得含横向滚动挤出');

  // MoodDotStrip 单行 4 列布局，4 个状态文案完好
  const moodStrip = read('src/components/v2/MoodDotStrip.tsx');
  assert.ok(
    moodStrip.includes('grid-cols-4') || moodStrip.includes('flex-nowrap'),
    'MoodDotStrip 必须使用单行布局（grid-cols-4 或 flex-nowrap）',
  );
  assert.deepEqual(
    MOOD_OPTIONS.map((o) => o.label),
    ['通透', '平稳', '累', '灵感'],
  );

  // OutputStrip 去框发丝线列表
  const outputStrip = read('src/components/v2/OutputStrip.tsx');
  assert.ok(outputStrip.includes('divide-y divide-v2-line'), 'OutputStrip 须采用去框发丝线 divide-y divide-v2-line 列表');

  // v2.12 核心组件完整保留
  for (const rel of [
    'src/components/v2/ExportMarkdownSheet.tsx',
    'src/components/v2/NightlySummaryCard.tsx',
    'src/components/v2/FreePracticeMode.tsx',
  ]) {
    assert.equal(fs.existsSync(path.resolve(process.cwd(), rel)), true, `v2.12 组件缺失: ${rel}`);
  }
  assert.ok(outputView.includes('<NightlySummaryCard'), 'OutputView 须保留 <NightlySummaryCard');
});

// ============================================================================
// 6. Ledger: docs/version-history.md v2.13 台账行
// ============================================================================

test('v2.13 Ledger: docs/version-history.md 包含完整的 v2.13 版本台账行', () => {
  const ledger = read('docs/version-history.md');
  const v213Row = ledger
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.startsWith('| v2.13 |'));

  assert.ok(v213Row, 'docs/version-history.md 缺少 | v2.13 | 台账行');
  for (const token of [
    '2027-01-01',
    'PR #26',
    '待合并',
    'feat/v2.13-warm-craft-redesign',
  ]) {
    assert.ok(v213Row.includes(token), `v2.13 台账行缺少 ${token}`);
  }
});
