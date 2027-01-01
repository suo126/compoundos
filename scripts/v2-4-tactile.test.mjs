import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  V24_ALL_ASSET_PATHS,
  V24_ASSETS,
  formatPillClock,
  resolveDynamicPill,
} = await import('../src/lib/v2/v24.ts');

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
// 1. 纯函数与资产注册表单测
// ============================================================================

test('v2.4: V24_ASSETS 覆盖 public/images/v11|v12|v13 全部 26 张唯一 webp 资产', () => {
  const values = Object.values(V24_ASSETS);
  assert.equal(values.length, 26);
  assert.equal(V24_ALL_ASSET_PATHS.length, 26);
  assert.equal(new Set(values).size, 26, 'V24_ASSETS 不得存在重复路径');

  const publicDir = path.resolve(process.cwd(), 'public');
  for (const assetPath of values) {
    assert.match(assetPath, /^\/images\/v1[123]\/[a-z0-9-]+\.webp$/);
    const fsPath = path.join(publicDir, assetPath.replace(/^\/+/, ''));
    assert.equal(fs.existsSync(fsPath), true, `磁盘缺失资产: ${fsPath}`);
  }

  // 枚举磁盘上 public/images/v11|v12|v13 全部 .webp 集合应完全相等
  const diskAssets = [];
  for (const sub of ['v11', 'v12', 'v13']) {
    const dir = path.join(publicDir, 'images', sub);
    for (const name of fs.readdirSync(dir)) {
      if (name.endsWith('.webp')) {
        diskAssets.push(`/images/${sub}/${name}`);
      }
    }
  }
  assert.equal(diskAssets.length, 26);
  assert.deepEqual([...values].sort(), [...diskAssets].sort());
});

test('v2.4: resolveDynamicPill 优先级 ai > timer > rest(fitness) > sync 与边界安全', () => {
  // 空闲与空输入
  assert.equal(resolveDynamicPill(null), null);
  assert.equal(resolveDynamicPill(undefined), null);
  assert.equal(resolveDynamicPill({}), null);
  assert.equal(
    resolveDynamicPill({
      aiBusy: false,
      timerStatus: 'idle',
      restStatus: 'idle',
      syncing: false,
      tab: 'output',
    }),
    null,
  );

  // AI 最高优先级
  assert.equal(
    resolveDynamicPill({
      aiBusy: true,
      timerStatus: 'running',
      restStatus: 'running',
      syncing: true,
      tab: 'fitness',
    }),
    'ai',
  );

  // Timer (running / paused) 优先于 rest 与 sync；completed / idle 不触发
  assert.equal(
    resolveDynamicPill({
      aiBusy: false,
      timerStatus: 'running',
      restStatus: 'running',
      syncing: true,
      tab: 'fitness',
    }),
    'timer',
  );
  assert.equal(
    resolveDynamicPill({
      timerStatus: 'paused',
      restStatus: 'running',
      syncing: true,
      tab: 'fitness',
    }),
    'timer',
  );
  assert.equal(
    resolveDynamicPill({
      timerStatus: 'completed',
      restStatus: 'idle',
      syncing: false,
      tab: 'output',
    }),
    null,
  );

  // Rest 仅在 tab === 'fitness' 且 running|paused 时返回 'rest'
  assert.equal(
    resolveDynamicPill({
      timerStatus: 'idle',
      restStatus: 'running',
      syncing: true,
      tab: 'fitness',
    }),
    'rest',
  );
  assert.equal(
    resolveDynamicPill({
      timerStatus: 'idle',
      restStatus: 'paused',
      syncing: false,
      tab: 'fitness',
    }),
    'rest',
  );
  assert.equal(
    resolveDynamicPill({
      timerStatus: 'idle',
      restStatus: 'done',
      syncing: false,
      tab: 'fitness',
    }),
    null,
  );
  for (const otherTab of ['output', 'review', 'library', 'unknown', '']) {
    assert.equal(
      resolveDynamicPill({
        timerStatus: 'idle',
        restStatus: 'running',
        syncing: false,
        tab: otherTab,
      }),
      null,
    );
  }

  // Syncing 在无更高优先级时返回 'sync'
  assert.equal(
    resolveDynamicPill({
      aiBusy: false,
      timerStatus: 'idle',
      restStatus: 'running',
      syncing: true,
      tab: 'output',
    }),
    'sync',
  );
});

test('v2.4: formatPillClock 正确格式化毫秒为 mm:ss 且处理异常值', () => {
  assert.equal(formatPillClock(0), '00:00');
  assert.equal(formatPillClock(-5000), '00:00');
  assert.equal(formatPillClock(Number.NaN), '00:00');
  assert.equal(formatPillClock(1000), '00:01');
  assert.equal(formatPillClock(65_000), '01:05');
  assert.equal(formatPillClock(24 * 60_000 + 12_000), '24:12');
});

// ============================================================================
// 2. 源码守卫：零硬编码 /images/、槽位映射、SVG、触感、动效与红线
// ============================================================================

test('v2.4 守卫: src/components/v2 禁止手写 /images/ 字面量且所有槽位与定制 SVG 正确接线', () => {
  const v2ComponentFiles = walkFiles(path.resolve(process.cwd(), 'src/components/v2'));
  for (const absPath of v2ComponentFiles) {
    const rel = path.relative(process.cwd(), absPath);
    const src = fs.readFileSync(absPath, 'utf8');
    assert.doesNotMatch(
      src,
      /\/images\//,
      `${rel} 不得直接出现 /images/ 字面量，必须从 V24_ASSETS 引入`,
    );
  }

  const outputView = read('src/components/v2/OutputView.tsx');
  const motivationPill = read('src/components/v2/MotivationPill.tsx');
  const v2App = read('src/components/v2/V2App.tsx');
  const outputStrip = read('src/components/v2/OutputStrip.tsx');
  const motivationSheet = read('src/components/v2/MotivationSheet.tsx');
  const weeklyChart = read('src/components/v2/WeeklyPillarChart.tsx');
  const englishSection = read('src/components/v2/library/EnglishSection.tsx');
  const codingSection = read('src/components/v2/library/CodingSection.tsx');
  const booksSection = read('src/components/v2/library/BooksSection.tsx');
  const inboxSection = read('src/components/v2/library/ReadingInboxSection.tsx');
  const modelsSection = read('src/components/v2/library/MentalModelsSection.tsx');
  const reviewView = read('src/components/v2/ReviewView.tsx');
  const blindBoxSheet = read('src/components/v2/BlindBoxSheet.tsx');
  const cardsSection = read('src/components/v2/library/CardsSection.tsx');
  const weeklySection = read('src/components/v2/library/WeeklySection.tsx');
  const fitnessView = read('src/components/v2/FitnessView.tsx');
  const bodyPrSection = read('src/components/v2/fitness/BodyPrSection.tsx');

  // 槽位资产引用
  assert.match(outputView, /V24_ASSETS\.outputQuill/);
  assert.match(outputView, /V24_ASSETS\.outputVaultHero/);
  assert.match(reviewView, /V24_ASSETS\.reviewCards/);
  assert.match(reviewView, /V24_ASSETS\.reviewDice/);
  assert.match(blindBoxSheet, /V24_ASSETS\.reviewDice/);
  assert.match(cardsSection, /V24_ASSETS\.vaultSearch/);
  assert.match(cardsSection, /V24_ASSETS\.vaultBox/);
  assert.match(booksSection, /V24_ASSETS\.heroReading/);
  assert.match(booksSection, /V24_ASSETS\.readShelf/);
  assert.match(inboxSection, /V24_ASSETS\.readingSpark/);
  assert.match(modelsSection, /V24_ASSETS\.readPrism/);
  assert.match(codingSection, /V24_ASSETS\.heroCoding/);
  assert.match(codingSection, /V24_ASSETS\.codeArchive/);
  assert.match(codingSection, /V24_ASSETS\.codeBug/);
  assert.match(codingSection, /V24_ASSETS\.pitfallShield/);
  assert.match(englishSection, /V24_ASSETS\.heroEnglish/);
  assert.match(englishSection, /V24_ASSETS\.labFlask/);
  assert.match(weeklySection, /V24_ASSETS\.vaultChart/);
  assert.match(fitnessView, /V24_ASSETS\.heroFitness/);
  assert.match(bodyPrSection, /V24_ASSETS\.fitBottle/);
  assert.match(bodyPrSection, /V24_ASSETS\.trophyPr/);

  // 定制 SVG 徽章落点：桌面侧栏保留 1 处 CompoundBrandGlyph，手机顶栏使用 ClayIcon
  assert.equal(
    (v2App.match(/<CompoundBrandGlyph\b/g) ?? []).length,
    1,
    'V2App 桌面侧栏应出现 1 次 CompoundBrandGlyph（手机顶栏已切换为 ClayIcon）',
  );
  const mobileHeaderTag = '<header className="v2-pt-safe sticky top-0 z-20 bg-v2-bg lg:hidden">';
  const mobileHeaderStart = v2App.indexOf(mobileHeaderTag);
  assert.ok(mobileHeaderStart >= 0, 'V2App 缺少手机顶栏 <header>');
  const mobileHeaderEnd = v2App.indexOf('</header>', mobileHeaderStart);
  assert.ok(mobileHeaderEnd > mobileHeaderStart, 'V2App 缺少手机顶栏 </header>');
  const mobileHeaderSrc = v2App.slice(mobileHeaderStart, mobileHeaderEnd);
  assert.match(
    mobileHeaderSrc,
    /<ClayIcon\b/,
    'V2App 手机顶栏必须渲染 <ClayIcon',
  );
  assert.match(motivationPill, /\bFlameStreakSvg\b/);
  assert.match(outputView, /\bMotivationPill\b/);
  assert.doesNotMatch(motivationSheet, /\bFlameStreakSvg\b/, 'MotivationSheet 不得重复放置火焰');
  assert.match(outputStrip, /\bPillarEmblemSvg\b/);
  assert.match(motivationSheet, /\bPillarEmblemSvg\b/);
  assert.match(weeklyChart, /\bPillarEmblemSvg\b/);
  assert.match(englishSection, /\bVocabDeckEmblemSvg\b/);
  assert.match(codingSection, /\bPitfallBadgeSvg\b/);
});

test('v2.4 守卫: DynamicPill、粒子触发、触感按键、液态指示器、CSS reduced-motion 与上下文', () => {
  const pillPath = 'src/components/v2/DynamicPill.tsx';
  assert.ok(fs.existsSync(path.resolve(process.cwd(), pillPath)), '缺少 DynamicPill.tsx');
  const pillSrc = read(pillPath);
  assert.match(pillSrc, /\baria-expanded=/);
  assert.match(pillSrc, /role="status"/);
  assert.doesNotMatch(pillSrc, /\bfixed\b/, 'DynamicPill 不得使用 fixed 定位压盖正文');
  assert.match(pillSrc, /\bv2-pill-collapse\b/);
  assert.match(pillSrc, /Escape/);
  assert.match(pillSrc, /pointerdown|mousedown/);

  const v2App = read('src/components/v2/V2App.tsx');
  assert.match(v2App, /<DynamicPill\b/);
  assert.match(v2App, /<ParticleBurstLayer\b/);
  assert.match(v2App, /\bv2-spring-in\b/);
  assert.match(v2App, /\bv2-liquid-indicator\b/);
  assert.match(v2App, /\bresolveDynamicPill\b/);
  assert.match(v2App, /\bpillKind\b/);
  assert.ok(
    (v2App.match(/hideClock=\{pillKind === 'timer'\}/g) ?? []).length >= 2,
    'V2App 顶栏与侧栏 TimerPill 均需传 hideClock={pillKind === \'timer\'}',
  );

  const timerSheetSrc = read('src/components/v2/TimerSheet.tsx');
  assert.match(timerSheetSrc, /\bhideClock\b/);
  assert.match(timerSheetSrc, /aria-label="打开计时器"/);

  const ctxSrc = read('src/components/v2/context.tsx');
  assert.match(ctxSrc, /\baiBusy:/);
  assert.match(ctxSrc, /\bsetAiBusy:/);
  assert.match(ctxSrc, /\bsyncing:/);

  // 粒子触发至少覆盖 4 处（实际 5 处）
  const burstTargets = [
    'src/components/v2/OutputView.tsx',
    'src/components/v2/BlindBoxSheet.tsx',
    'src/components/v2/library/CodingSection.tsx',
    'src/components/v2/fitness/BodyPrSection.tsx',
    'src/components/v2/MilestoneBanner.tsx',
  ];
  let burstHits = 0;
  for (const rel of burstTargets) {
    if (/\btriggerParticleBurst\b/.test(read(rel))) burstHits += 1;
  }
  assert.ok(burstHits >= 4, `至少 4 处包含 triggerParticleBurst，当前 ${burstHits}`);

  // ui.tsx Button / Chip / IconButton 都带 v2-tactile-btn
  const uiSrc = read('src/components/v2/ui.tsx');
  const tactileMatches = uiSrc.match(/\bv2-tactile-btn\b/g) ?? [];
  assert.ok(tactileMatches.length >= 3, 'ui.tsx 的 Button / Chip / IconButton 均应使用 v2-tactile-btn');

  // v2.css token、类名与 prefers-reduced-motion 覆盖
  const css = read('src/app/v2.css');
  for (const marker of [
    '--v2-ease-spring',
    '.v2-tactile-btn',
    '.v2-liquid-indicator',
    '.v2-spring-in',
    '.v2-flip-spring',
    '.v2-bar-elastic',
    '.v2-hero-banner',
    '.v2-asset-icon',
    '@keyframes v2-pill-collapse-in',
    '.v2-pill-collapse',
  ]) {
    assert.ok(css.includes(marker), `v2.css 缺少 ${marker}`);
  }
  const reducedIdx = css.lastIndexOf('@media (prefers-reduced-motion: reduce)');
  assert.ok(reducedIdx > 0, 'v2.css 缺少 v2.4 prefers-reduced-motion 区块');
  const reducedBlock = css.slice(reducedIdx);
  for (const cls of [
    '.v2-tactile-btn',
    '.v2-liquid-indicator',
    '.v2-spring-in',
    '.v2-flip-spring',
    '.v2-pill-collapse',
  ]) {
    assert.ok(reducedBlock.includes(cls), `v2.css reduced-motion 区块缺少 ${cls}`);
  }
});

test('v2.4 守卫: 全局色值、无 confetti / level_up、单文件 ≤1200 行与红线配置', () => {
  const v2ComponentFiles = walkFiles(path.resolve(process.cwd(), 'src/components/v2'));
  const v2LibFiles = walkFiles(path.resolve(process.cwd(), 'src/lib/v2'));

  for (const absPath of [...v2ComponentFiles, ...v2LibFiles]) {
    const rel = path.relative(process.cwd(), absPath);
    const src = fs.readFileSync(absPath, 'utf8');
    assert.doesNotMatch(src, /\bconfetti\b/i, `${rel} 不得含 confetti`);
    assert.doesNotMatch(src, /\blevel_up\b/, `${rel} 不得含 level_up`);
    assert.doesNotMatch(src, /#[0-9a-fA-F]{3,8}\b/, `${rel} 不得含硬编码 hex 色值`);
    assert.doesNotMatch(src, /\brgba?\(/, `${rel} 不得含硬编码 rgb/rgba 色值`);

    if (rel.startsWith('src/components/v2/')) {
      const lines = src.split('\n').length;
      assert.ok(lines <= 1200, `${rel} 行数 ${lines} 超过 1200 行上限`);
    }
  }

  // 红线守卫：wrangler.jsonc / package.json 零新依赖 / API 路由完整
  const wrangler = read('wrangler.jsonc');
  assert.match(wrangler, /"compatibility_flags"/);
  assert.equal(wrangler.includes('NEXT_PUBLIC_COMPOUND_DEMO=1'), false);

  const pkg = JSON.parse(read('package.json'));
  assert.equal(Object.keys(pkg.dependencies).length, 8, '不得新增运行时依赖');
  assert.ok(
    pkg.scripts.test.trim().endsWith('scripts/v2-4-tactile.test.mjs'),
    'package.json test 脚本末尾必须包含 scripts/v2-4-tactile.test.mjs',
  );

  for (const apiRoute of [
    'src/app/api/output/analyze/route.ts',
    'src/app/api/output/cards/route.ts',
    'src/app/api/output/recall/route.ts',
    'src/app/api/dashboard/route.ts',
    'src/app/api/ai/interrogate/route.ts',
    'src/app/api/ai/assist/route.ts',
  ]) {
    assert.equal(fs.existsSync(path.resolve(process.cwd(), apiRoute)), true, `API 路由缺失: ${apiRoute}`);
  }
});
