import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const { resolveNavigationFocusCardId } = await import('../src/lib/v2/card-nav.ts');
const { mergePresetWithDraft, PRESERVED_DRAFT_MARKER } = await import('../src/lib/v2/preset.ts');
const { default: nextConfig } = await import('../next.config.ts');

const read = (p) => fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');

const EXPECTED_TAIL =
  'scripts/v2-10-a6-quick-jump.test.mjs scripts/v2-11-a7-ssr-xrobots.test.mjs scripts/v2-12-export-nightly-mood-free.test.mjs scripts/v2-13-warm-craft-redesign.test.mjs scripts/v2-4-tactile.test.mjs';

// ============================================================================
// 1. MUST-DO 1: next.config.ts 真实配置加载与 SSR X-Robots-Tag 守卫
// ============================================================================

test('v2.11: next.config.ts headers() 真实返回 X-Robots-Tag 与 6 项既有安全头且 CSP 红线完好', async () => {
  assert.equal(typeof nextConfig.headers, 'function', 'nextConfig.headers 必须为函数');
  const rules = await nextConfig.headers();
  assert.ok(Array.isArray(rules) && rules.length >= 1, 'headers() 必须返回非空规则数组');

  const catchAll = rules.find((r) => r.source === '/(.*)');
  assert.ok(catchAll, "headers() 缺少 source: '/(.*)' 规则");
  assert.ok(Array.isArray(catchAll.headers), 'catch-all 规则缺少 headers 数组');

  const findHeader = (name) =>
    catchAll.headers.find((h) => h.key.toLowerCase() === name.toLowerCase());

  // 新增 SSR X-Robots-Tag
  const xRobots = findHeader('X-Robots-Tag');
  assert.ok(xRobots, 'securityHeaders 缺少 X-Robots-Tag');
  assert.equal(xRobots.value, 'noindex, nofollow');

  // 全部 6 项既有安全头完好无缺
  const expectedHeaders = [
    'Content-Security-Policy',
    'X-Content-Type-Options',
    'X-Frame-Options',
    'Referrer-Policy',
    'Permissions-Policy',
    'Strict-Transport-Security',
  ];
  for (const name of expectedHeaders) {
    assert.ok(findHeader(name), `securityHeaders 缺少既有头 ${name}`);
  }
  assert.equal(findHeader('X-Content-Type-Options').value, 'nosniff');
  assert.equal(findHeader('X-Frame-Options').value, 'DENY');
  assert.equal(findHeader('Referrer-Policy').value, 'strict-origin-when-cross-origin');
  assert.equal(findHeader('Permissions-Policy').value, 'camera=(), microphone=(), geolocation=()');
  assert.equal(
    findHeader('Strict-Transport-Security').value,
    'max-age=31536000; includeSubDomains',
  );

  // CSP 红线与禁 Cache-Control 覆盖
  const csp = findHeader('Content-Security-Policy').value;
  assert.ok(csp.includes("default-src 'self'"));
  assert.ok(csp.includes('https://static.cloudflareinsights.com'));
  assert.ok(csp.includes('https://o4512682745069568.ingest.us.sentry.io'));
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.equal(csp.includes('challenges.cloudflare.com'), false);
  assert.equal(findHeader('Cache-Control'), undefined, 'next.config.ts 不得覆盖 Cache-Control');

  // public/_headers 静态资源层兜底仍完好
  const staticHeaders = read('public/_headers');
  assert.ok(
    staticHeaders.includes('X-Robots-Tag: noindex, nofollow'),
    'public/_headers 须保留 X-Robots-Tag: noindex, nofollow',
  );
});

// ============================================================================
// 2. MUST-DO 2 & package.json 守卫: 版本台账与依赖/测试顺序红线
// ============================================================================

test('v2.11: docs/version-history.md 已回填 v2.10 SHA 并追加 v2.11 行，package.json 守卫完好', () => {
  const ledger = read('docs/version-history.md');
  const rows = ledger
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|'));

  const v210Row = rows.find((line) => line.startsWith('| v2.10 |'));
  assert.ok(v210Row, 'docs/version-history.md 缺少 v2.10 行');
  const v210Cells = v210Row.split('|').map((c) => c.trim());
  // | 版本(1) | 日期(2) | PR(3) | 合并 SHA(4) | 分支(5) | 规模(6) | 主要变化(7) |
  assert.equal(v210Cells[4], '`3312042b`', 'v2.10 合并 SHA 单元格必须已回填为 `3312042b`');
  assert.equal(v210Cells[4].includes('待合并'), false, 'v2.10 合并 SHA 不得残留待合并');

  const v211Row = rows.find((line) => line.startsWith('| v2.11 |'));
  assert.ok(v211Row, 'docs/version-history.md 缺少 v2.11 行');
  const v211Cells = v211Row.split('|').map((c) => c.trim());
  assert.equal(v211Cells[2], '2027-01-01');
  assert.equal(v211Cells[5], '`feat/v2.11-ssr-xrobots-and-polish`');

  const pkg = JSON.parse(read('package.json'));
  assert.equal(Object.keys(pkg.dependencies).length, 8);
  assert.ok(
    pkg.scripts.test.trim().endsWith(EXPECTED_TAIL),
    `package.json scripts.test 须以 ${EXPECTED_TAIL} 结尾`,
  );
});

// ============================================================================
// 3. MUST-DO 3 纯函数单测: focusCardId 导航解析 & mergePresetWithDraft 去重
// ============================================================================

test('v2.11: resolveNavigationFocusCardId 清理空值并保留去空白后的 cardId', () => {
  assert.equal(resolveNavigationFocusCardId(), null);
  assert.equal(resolveNavigationFocusCardId(undefined), null);
  assert.equal(resolveNavigationFocusCardId(null), null);
  assert.equal(resolveNavigationFocusCardId({}), null);
  assert.equal(resolveNavigationFocusCardId({ cardId: '' }), null);
  assert.equal(resolveNavigationFocusCardId({ cardId: '   \t\n ' }), null);
  assert.equal(resolveNavigationFocusCardId({ cardId: 'card-42' }), 'card-42');
  assert.equal(resolveNavigationFocusCardId({ cardId: '  card-99  ' }), 'card-99');
});

test('v2.11: mergePresetWithDraft 对包含原草稿开头的拷问落稿不重复拼接且保留无关草稿', () => {
  const seed = '注意力机制让每个词看所有词';
  const interrogatorDraft = `${seed}\n\n【AI 追问要点】\n需要区分 Self-Attention 与 Cross-Attention`;
  const deduped = mergePresetWithDraft(interrogatorDraft, seed);
  assert.deepEqual(deduped, { text: interrogatorDraft, preserved: false });

  // 前后空白差异也应去重
  const dedupedPadded = mergePresetWithDraft(`  ${interrogatorDraft}  `, ` ${seed} `);
  assert.deepEqual(dedupedPadded, { text: `  ${interrogatorDraft}  `, preserved: false });

  // 无关草稿仍完整保留并标记 preserved: true
  const unrelated = mergePresetWithDraft('新预填内容\n第二行', '另一段未提交的草稿');
  assert.equal(unrelated.preserved, true);
  assert.ok(unrelated.text.includes(PRESERVED_DRAFT_MARKER));
  assert.ok(unrelated.text.includes('另一段未提交的草稿'));
  assert.ok(unrelated.text.includes('新预填内容'));

  // 同前缀但未换行（如普通词汇前缀巧合）不误判为同一草稿开头
  const partialPrefix = mergePresetWithDraft('复利效应不止于投资', '复利');
  assert.equal(partialPrefix.preserved, true);
  assert.ok(partialPrefix.text.includes(PRESERVED_DRAFT_MARKER));
});

// ============================================================================
// 4. MUST-DO 3 源码守卫: 导航清理 / ⌘K 回焦 / AI 中止安全 / IME / 触控目标
// ============================================================================

test('v2.11 守卫: V2App / QuickJumpSheet / OutputView / AiInterrogatorSheet / DynamicPill / 触控目标', () => {
  // 4.1 V2App: 非卡片导航与 popstate 清理 focusCardId
  const appSrc = read('src/components/v2/V2App.tsx');
  assert.match(
    appSrc,
    /import\s*\{[^}]*\bresolveNavigationFocusCardId\b[^}]*\}\s*from\s*'@\/lib\/v2\/card-nav'/,
  );
  assert.match(
    appSrc,
    /const\s+nextCardId\s*=\s*resolveNavigationFocusCardId\(opts\);\s*\n\s*setFocusCardId\(nextCardId\);/,
  );
  assert.match(
    appSrc,
    /else if\s*\(next === 'library' && nextCardId\)\s*setTargetSection\('cards'\);/,
  );
  assert.match(
    appSrc,
    /const onPop = \(\) => \{[\s\S]*?setFocusCardId\(null\);[\s\S]*?\};/,
  );

  // 4.2 QuickJumpSheet: 移除 input autoFocus，交由 ModalShell 记录原焦点再 rAF 聚焦
  const quickJumpSrc = read('src/components/v2/QuickJumpSheet.tsx');
  assert.equal(
    /\bautoFocus\b/.test(quickJumpSrc),
    false,
    'QuickJumpSheet.tsx 不得使用 autoFocus（会抢先于 ModalShell 记录触发元素）',
  );

  // 4.3 OutputView: originalWithFollow 上限裁切 + Cmd/Ctrl+Enter keyCode 229 + < 1200 行
  const outputSrc = read('src/components/v2/OutputView.tsx');
  assert.match(
    outputSrc,
    /const originalWithFollow =[\s\S]*?\.slice\(0,\s*OUTPUT_TEXT_MAX\);/,
  );
  assert.match(
    outputSrc,
    /isComposing:\s*e\.nativeEvent\.isComposing\s*\|\|\s*e\.keyCode\s*===\s*229/,
  );
  const outputLines = outputSrc.split('\n').length;
  assert.ok(outputLines < 1200, `OutputView.tsx 行数 ${outputLines} 必须 < 1200`);

  // 4.4 AiInterrogatorSheet: dispatchMessages 在更新状态前守卫过期的 abort controller
  const interrogatorSrc = read('src/components/v2/AiInterrogatorSheet.tsx');
  const guardMatches = interrogatorSrc.match(/if\s*\(abortRef\.current\s*!==\s*controller\)\s*return;/g);
  assert.ok(
    guardMatches && guardMatches.length >= 2,
    'AiInterrogatorSheet.tsx dispatchMessages 的 try/catch 均须守卫 abortRef.current !== controller',
  );

  // 4.5 DynamicPill: Escape 监听增加 IME 组字与模态框打开守卫
  const pillSrc = read('src/components/v2/DynamicPill.tsx');
  assert.match(
    pillSrc,
    /const onKeyDown = \(e: KeyboardEvent\) => \{[\s\S]*?if\s*\(e\.isComposing\s*\|\|\s*e\.keyCode\s*===\s*229\)\s*return;[\s\S]*?if\s*\(document\.querySelector\('\[role="dialog"\]\[aria-modal="true"\]'\)\s*!==\s*null\)\s*return;/,
  );

  // 4.6 Mobile >= 44px 触控目标修复
  const fitnessSrc = read('src/components/v2/FitnessView.tsx');
  assert.match(
    fitnessSrc,
    /aria-label=\{`删除 \$\{name\} 第 \$\{i \+ 1\} 组`\}[\s\S]*?flex h-11 w-11 items-center justify-center/,
  );
  const uiSrc = read('src/components/v2/ui.tsx');
  assert.match(uiSrc, /compact \? 'min-w-11 px-2\.5/);

  // 4.7 红线: 所有本次修改的 v2 文件无硬编码 hex/rgb、无 font-sans/font-mono
  for (const rel of [
    'src/lib/v2/card-nav.ts',
    'src/lib/v2/preset.ts',
    'src/components/v2/V2App.tsx',
    'src/components/v2/QuickJumpSheet.tsx',
    'src/components/v2/OutputView.tsx',
    'src/components/v2/AiInterrogatorSheet.tsx',
    'src/components/v2/DynamicPill.tsx',
    'src/components/v2/FitnessView.tsx',
    'src/components/v2/ui.tsx',
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${rel} 不得含硬编码 hex 色值`);
    assert.doesNotMatch(src, /\brgba?\(/, `${rel} 不得含硬编码 rgb/rgba 色值`);
    assert.doesNotMatch(src, /\bfont-sans\b/, `${rel} 不得含 font-sans`);
    assert.doesNotMatch(src, /\bfont-mono\b/, `${rel} 不得含 font-mono`);
  }
});
