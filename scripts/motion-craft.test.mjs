import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  V12_ALL_ASSET_PATHS,
  V12_ASSETS,
  V12_PAGE_BENTO_BLUEPRINTS,
  V13_ALL_ASSET_PATHS,
  V13_ASSETS,
  computeCodingRings,
  computeEnglishRings,
  computeFitnessRings,
  computeReadingRings,
  computeVaultRings,
  validateBentoBlueprints,
} = await import('../src/lib/page-registry.ts');

const {
  MAX_PARTICLES,
  MOTION_DURATIONS,
  computeDeckLayerStyle,
  computeRevealRadius,
  getParticleBurst,
  resolveDynamicIslandState,
  shouldReduceMotion,
} = await import('../src/lib/motion.ts');

function collectSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

test('V13 Bento blueprints have ZERO duplicate iconSrc on every inner page and distinct Vault empty icon', () => {
  const pages = ['english', 'coding', 'reading', 'fitness', 'vault'];
  for (const page of pages) {
    const items = V12_PAGE_BENTO_BLUEPRINTS[page];
    const iconSet = new Set(items.map((item) => item.iconSrc));
    assert.equal(
      iconSet.size,
      items.length,
      `Duplicate Bento iconSrc found on ${page}: ${items.map((i) => i.iconSrc).join(', ')}`,
    );
  }

  // Vault empty-state illustration must also be distinct from all 3 Vault Bento cards
  const vaultIcons = V12_PAGE_BENTO_BLUEPRINTS.vault.map((i) => i.iconSrc);
  assert.equal(
    vaultIcons.includes(V12_ASSETS.iconVaultBox),
    false,
    'Vault Bento cards should not repeat iconVaultBox used by empty state',
  );

  // Preserve V12 11-asset registry intact
  assert.equal(V12_ALL_ASSET_PATHS.length, 11);
});

test('All 10 /images/v13/*.webp assets exist on disk (size > 0), live in V13 registry, and are mounted in src/', () => {
  assert.equal(V13_ALL_ASSET_PATHS.length, 10);
  assert.equal(new Set(V13_ALL_ASSET_PATHS).size, 10);

  const publicDir = path.resolve(process.cwd(), 'public');
  const v12PagesSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/lib/page-registry.ts'),
    'utf8',
  );
  const allBlueprintIcons = new Set(
    Object.values(V12_PAGE_BENTO_BLUEPRINTS)
      .flat()
      .map((item) => item.iconSrc),
  );

  for (const [key, assetPath] of Object.entries(V13_ASSETS)) {
    assert.match(assetPath, /^\/images\/v13\/[a-z0-9-]+\.webp$/);
    assert.ok(
      V13_ALL_ASSET_PATHS.includes(assetPath),
      `${assetPath} missing from V13_ALL_ASSET_PATHS`,
    );
    const fsPath = path.join(publicDir, assetPath.replace(/^\/+/, ''));
    assert.equal(fs.existsSync(fsPath), true, `Missing v13 asset on disk: ${fsPath}`);
    assert.ok(fs.statSync(fsPath).size > 0, `Empty v13 asset: ${fsPath}`);
    assert.ok(
      v12PagesSrc.includes(`V13_ASSETS.${key}`),
      `V13_ASSETS.${key} not wired in src/lib/page-registry.ts`,
    );
    assert.ok(
      allBlueprintIcons.has(assetPath),
      `V13 asset ${assetPath} is not mounted in V12_PAGE_BENTO_BLUEPRINTS`,
    );
  }
});

test('validateBentoBlueprints passes on live blueprints and rejects duplicate iconSrc within a page', () => {
  const realResult = validateBentoBlueprints();
  assert.equal(
    realResult.valid,
    true,
    `Expected valid blueprints, got: ${realResult.errors.join('; ')}`,
  );

  const mutated = {
    ...V12_PAGE_BENTO_BLUEPRINTS,
    english: [
      V12_PAGE_BENTO_BLUEPRINTS.english[0],
      {
        ...V12_PAGE_BENTO_BLUEPRINTS.english[1],
        iconSrc: V12_PAGE_BENTO_BLUEPRINTS.english[0].iconSrc,
      },
      V12_PAGE_BENTO_BLUEPRINTS.english[2],
      V12_PAGE_BENTO_BLUEPRINTS.english[3],
    ],
  };

  const dupResult = validateBentoBlueprints(mutated);
  assert.equal(dupResult.valid, false);
  assert.ok(
    dupResult.errors.some((err) => /duplicate bento iconSrc/i.test(err)),
    `Expected duplicate iconSrc error, got: ${dupResult.errors.join('; ')}`,
  );
});

test('All 20 inner-page metric rings expose semantic icon keys rendered by MetricIcons SVG registry', () => {
  const allRings = [
    ...computeEnglishRings({
      focusedMinutes: 20,
      targetMinutes: 60,
      focusCompleted: false,
      dueCount: 5,
      totalVocabCount: 30,
      masteredCount: 10,
      hasLabUrl: true,
      hasLocalAuth: false,
    }),
    ...computeCodingRings({
      focusedMinutes: 30,
      targetMinutes: 60,
      focusCompleted: false,
      microNotesCount: 2,
      roadmapDone: 3,
      roadmapTotal: 8,
      pitfallCardsCount: 4,
    }),
    ...computeReadingRings({
      focusedMinutes: 25,
      targetMinutes: 60,
      focusCompleted: false,
      activeBookPercent: 45,
      readingBooksCount: 1,
      inboxCount: 3,
      modelsCount: 5,
    }),
    ...computeFitnessRings({
      todaySets: 6,
      targetSets: 12,
      exerciseLibraryCount: 50,
      prCount: 3,
      supplementsTaken: 1,
    }),
    ...computeVaultRings({
      dueCount: 2,
      archiveTotal: 15,
      weeklyAddedCount: 3,
      weeklyFocusMinutes: 180,
    }),
  ];

  assert.equal(allRings.length, 20);
  const iconKeys = allRings.map((r) => r.icon);
  assert.equal(
    new Set(iconKeys).size,
    20,
    `Expected 20 distinct metric ring icons, got ${new Set(iconKeys).size}`,
  );

  const metricIconsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/motion/MetricIcons.tsx'),
    'utf8',
  );
  for (const key of iconKeys) {
    assert.ok(
      metricIconsSrc.includes(`case '${key}':`),
      `MetricIcons.tsx missing handcrafted SVG case for '${key}'`,
    );
  }
});

test('motion.ts helpers respect reduced-motion, compute exact reveal radius, clamp particles, and handle deck depth', () => {
  assert.equal(shouldReduceMotion(true), true);
  assert.equal(shouldReduceMotion(false), false);
  assert.equal(
    shouldReduceMotion((q) => ({ matches: q.includes('reduce') })),
    true,
  );
  assert.equal(
    shouldReduceMotion(() => ({ matches: false })),
    false,
  );

  // Corner click at (0, 0) on 1440x900 requires hypot(1440, 900) = ceil(1698.116...) = 1699
  assert.equal(computeRevealRadius(0, 0, 1440, 900), Math.ceil(Math.hypot(1440, 900)));
  // Center click at (720, 450) requires half diagonal
  assert.equal(computeRevealRadius(720, 450, 1440, 900), Math.ceil(Math.hypot(720, 450)));

  // Reduced motion returns empty particle array (zero DOM nodes)
  assert.deepEqual(getParticleBurst(16, true), []);
  assert.deepEqual(getParticleBurst(0, false), []);

  // Oversized count is clamped to MAX_PARTICLES (<= 18) and durations stay 700-880ms
  const particles = getParticleBurst(40, false, 'celebration');
  assert.equal(particles.length, MAX_PARTICLES);
  assert.ok(MAX_PARTICLES <= 18);
  for (const p of particles) {
    assert.ok(
      p.durationMs >= MOTION_DURATIONS.particleMinMs &&
        p.durationMs <= MOTION_DURATIONS.particleMaxMs,
      `Particle duration ${p.durationMs}ms outside [${MOTION_DURATIONS.particleMinMs}, ${MOTION_DURATIONS.particleMaxMs}]`,
    );
  }

  // Dynamic Island 3-state mapping
  assert.equal(resolveDynamicIslandState('idle'), 'idle');
  assert.equal(resolveDynamicIslandState('running'), 'active');
  assert.equal(resolveDynamicIslandState('paused'), 'active');
  assert.equal(resolveDynamicIslandState('completed'), 'completed');

  // Stacked Card Deck graceful degradation for 0/1 and 2-3 layers for >=2
  assert.equal(computeDeckLayerStyle(0, 0).visible, false);
  assert.equal(computeDeckLayerStyle(0, 1).scale, 1);
  assert.equal(computeDeckLayerStyle(1, 1).visible, false);
  assert.equal(computeDeckLayerStyle(1, 3).visible, true);
  assert.ok(computeDeckLayerStyle(1, 3).translateY < 0);
  assert.equal(computeDeckLayerStyle(2, 3).visible, true);
  assert.equal(computeDeckLayerStyle(3, 4).visible, false);
});

test('All 8 V13 motion primitives & prefers-reduced-motion fallbacks are wired in src/', () => {
  const srcFiles = collectSourceFiles(path.resolve(process.cwd(), 'src'));
  const combinedSrc = srcFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const globalsCss = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/globals.css'),
    'utf8',
  );

  const requiredMarkers = [
    'feGaussianBlur',
    'feColorMatrix',
    'data-v13-motion="liquid"',
    'v13-shimmer-border',
    '@property --v13-angle',
    'v13-jelly',
    'v13-spatial-fold',
    'data-v13-fold',
    'data-v13-morph-state',
    'data-v13-deck',
    'data-v13-deck-index',
    'startViewTransition',
    'triggerParticleBurst',
    'v13-particle-host',
    'data-v13-particle',
  ];

  for (const marker of requiredMarkers) {
    assert.ok(
      combinedSrc.includes(marker),
      `Expected V13 motion marker "${marker}" to be wired in src/`,
    );
  }

  // Verify prefers-reduced-motion disables V13 animations in globals.css
  const reducedIdx = globalsCss.lastIndexOf('@media (prefers-reduced-motion: reduce)');
  assert.ok(reducedIdx > 0, 'globals.css missing prefers-reduced-motion media block');
  const reducedBlock = globalsCss.slice(reducedIdx);
  for (const cls of [
    '.v13-gooey-layer',
    '.v13-dynamic-island',
    '.v13-shimmer-border::before',
    '.v13-jelly',
    '::view-transition-new(root)',
  ]) {
    assert.ok(
      reducedBlock.includes(cls),
      `prefers-reduced-motion block missing fallback for ${cls}`,
    );
  }
});

test('AppShell mobile floating capsule dock is symmetric 7-column with all 6 nav tabs and levitating + button', () => {
  const appShellSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AppShell.tsx'),
    'utf8',
  );
  const mobileChromeSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/shell/MobileChrome.tsx'),
    'utf8',
  );

  const navMatch = mobileChromeSrc.match(
    /<nav[\s\S]*?aria-label="底部栏目导航"[\s\S]*?<\/nav>/,
  );
  assert.ok(navMatch, 'Missing mobile bottom dock <nav aria-label="底部栏目导航">');
  const navBlock = navMatch[0];

  assert.match(navBlock, /\bgrid-cols-7\b/, 'Mobile dock must be 7-column symmetric');
  assert.match(
    navBlock,
    /leftItems\.map/,
    'Mobile dock must render 3 left nav items',
  );
  assert.match(
    navBlock,
    /rightItems\.map/,
    'Mobile dock must render 3 right nav items',
  );
  assert.match(
    appShellSrc,
    /MOBILE_DOCK_LEFT_ITEMS[\s\S]{0,120}DESKTOP_NAV_ITEMS\.slice\(0,\s*3\)/,
    'Left dock group must contain first 3 tabs (today, english, coding)',
  );
  assert.match(
    appShellSrc,
    /MOBILE_DOCK_RIGHT_ITEMS[\s\S]{0,120}DESKTOP_NAV_ITEMS\.slice\(3,\s*6\)/,
    'Right dock group must contain last 3 tabs (reading, fitness, vault)',
  );
  assert.match(
    appShellSrc,
    /<MobileFloatingDock[\s\S]*?leftItems=\{MOBILE_DOCK_LEFT_ITEMS\}[\s\S]*?rightItems=\{MOBILE_DOCK_RIGHT_ITEMS\}/,
    'AppShell must mount MobileFloatingDock with both 3-item halves',
  );
  assert.match(
    navBlock,
    /data-testid="mobile-dock-add-btn"/,
    'Missing mobile-dock-add-btn testid',
  );
  assert.match(
    navBlock,
    /-top-\[20px\]/,
    'Center + button must levitate above dock top edge (-top-[20px])',
  );
  assert.match(
    navBlock,
    /\bv13-dock-fab\b/,
    'Center + button must apply v13-dock-fab halo styling',
  );
});

test('V13 Tonal AI brand chips meet WCAG AA (>= 4.5:1) contrast in Light & Dark themes', () => {
  const relLum = (hex) => {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const contrastRatio = (fgHex, bgHex) => {
    const l1 = relLum(fgHex);
    const l2 = relLum(bgHex);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  const lightPairs = [
    ['gemini', '#1B4670', '#E3EFF9'],
    ['chatgpt', '#1A4D3B', '#E2F1EA'],
    ['claude', '#7D2D18', '#F7E8DF'],
    ['deepseek', '#263A66', '#E7ECF8'],
    ['copy', '#213233', '#EFF2F2'],
    ['launched', '#184937', '#D7EFE4'],
  ];

  for (const [name, fg, bg] of lightPairs) {
    const ratio = contrastRatio(fg, bg);
    assert.ok(
      ratio >= 4.5,
      `Light AI chip ${name} (${fg} on ${bg}) contrast ${ratio.toFixed(2)} < 4.5`,
    );
  }

  // Dark composited chips over #1D202E card surface
  const darkPairs = [
    ['gemini', '#A9D6FF', '#27374F'],
    ['chatgpt', '#7EF5D5', '#1F3B3F'],
    ['claude', '#FFC5B0', '#3F3238'],
    ['deepseek', '#CBD7FF', '#2F3650'],
    ['copy', '#E7ECF8', '#2F3240'],
  ];

  for (const [name, fg, bg] of darkPairs) {
    const ratio = contrastRatio(fg, bg);
    assert.ok(
      ratio >= 4.5,
      `Dark AI chip ${name} (${fg} on ${bg}) contrast ${ratio.toFixed(2)} < 4.5`,
    );
  }
});

test('V13 R2: StackedCardDeck guarantees opaque front card surface and height-capped non-text back depth layers', () => {
  const deckSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/motion/StackedCardDeck.tsx'),
    'utf8',
  );
  const globalsCss = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/globals.css'),
    'utf8',
  );
  const blindBoxSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/ReviewBlindBox.tsx'),
    'utf8',
  );
  const vaultSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/tabs/VaultTab.tsx'),
    'utf8',
  );

  // Back layers must be height-capped + overflow-hidden so nothing peeks below the front card
  assert.match(deckSrc, /max-h-11\s+overflow-hidden/);
  // Front card container must carry solid opaque backing surface
  assert.match(deckSrc, /bg-\[var\(--bg-surface-solid\)\]/);
  assert.match(
    globalsCss,
    /\.v13-deck-front\s*\{[\s\S]*?background-color:\s*var\(--bg-surface-solid\)/,
  );
  // Neither ReviewBlindBox nor VaultTab should render overlapping raw title text inside renderBackPreview
  const blindPreview = blindBoxSrc.match(/renderBackPreview=\{[\s\S]*?\}\s*renderFront=/);
  assert.ok(blindPreview, 'Expected renderBackPreview in ReviewBlindBox.tsx');
  assert.equal(
    /\.title\b/.test(blindPreview[0]),
    false,
    'ReviewBlindBox renderBackPreview must not render raw text titles that could bleed through',
  );

  const vaultPreview = vaultSrc.match(/renderBackPreview=\{[\s\S]*?\}\s*renderFront=/);
  assert.ok(vaultPreview, 'Expected renderBackPreview in VaultTab.tsx');
  assert.equal(
    /\.title\b/.test(vaultPreview[0]),
    false,
    'VaultTab renderBackPreview must not render raw text titles that could bleed through',
  );
});

test('V13 R2: DynamicIsland idle mini-capsule is visible by default and suppresses only mobile idle on Fitness tab', () => {
  const islandSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/motion/DynamicIsland.tsx'),
    'utf8',
  );
  const appShellSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/AppShell.tsx'),
    'utf8',
  );

  assert.match(islandSrc, /suppressIdle\?: boolean/);
  // Idle must NOT be permanently hidden on desktop (lg:opacity-0 must be gone)
  assert.equal(
    islandSrc.includes('lg:opacity-0'),
    false,
    'DynamicIsland idle capsule must remain visible on desktop (no lg:opacity-0)',
  );
  assert.match(islandSrc, /lg:opacity-100 lg:pointer-events-auto/);
  assert.match(islandSrc, /aria-label="打开专注番茄钟"/);
  assert.match(
    appShellSrc,
    /<DynamicIsland[\s\S]*?suppressIdle=\{activeTab === 'fitness'\}/,
    'AppShell must pass suppressIdle={activeTab === "fitness"} to DynamicIsland',
  );
  const globalsCss = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/globals.css'),
    'utf8',
  );
  assert.match(
    globalsCss,
    /@media \(min-width:\s*1024px\)\s*\{\s*\.mobile-floating-capsule\s*\{/,
    'globals.css must override .mobile-floating-capsule bottom offset at >=1024px so desktop island anchors at bottom safe zone',
  );
});

test('V13 R2: Metric ring SVG badges are enlarged (19-21px, stroke 2.05) with WCAG AA (>= 4.5:1) semantic tones', () => {
  const iconsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/motion/MetricIcons.tsx'),
    'utf8',
  );
  const stripSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/page-chrome/PillarMetricStrip.tsx'),
    'utf8',
  );

  const strokeMatch = iconsSrc.match(/strokeWidth:\s*([0-9.]+)/);
  assert.ok(strokeMatch, 'MetricIcons.tsx must specify numeric strokeWidth');
  const strokeVal = Number(strokeMatch[1]);
  assert.ok(
    strokeVal >= 1.9 && strokeVal <= 2.15,
    `MetricIcons strokeWidth ${strokeVal} should be within [1.9, 2.15]`,
  );

  assert.match(stripSrc, /h-\[19px\] w-\[19px\][\s\S]*?sm:h-\[21px\] sm:w-\[21px\]/);
  assert.match(stripSrc, /data-v13-ring-icon=\{item\.icon\}/);

  const relLum = (hex) => {
    const clean = hex.replace('#', '');
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    const f = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const contrastRatio = (fgHex, bgHex) => {
    const l1 = relLum(fgHex);
    const l2 = relLum(bgHex);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  // All 4 semantic ring icon badge pairs (Light & Dark composited over #1d202e)
  const pairs = [
    ['light-sky', '#234E78', '#E3EEF8'],
    ['light-sage', '#1E5540', '#E2F0EA'],
    ['light-amber', '#7D4D05', '#FAF0DC'],
    ['light-coral', '#96351C', '#FBEAE5'],
    ['dark-sky', '#9BD0FF', '#2C3B50'],
    ['dark-sage', '#7BF2D5', '#293D40'],
    ['dark-amber', '#FFD67A', '#493F35'],
    ['dark-coral', '#FFB09B', '#4B353A'],
  ];

  for (const [label, fg, bg] of pairs) {
    const ratio = contrastRatio(fg, bg);
    assert.ok(
      ratio >= 4.5,
      `Metric ring icon badge ${label} (${fg} on ${bg}) contrast ${ratio.toFixed(2)} < 4.5`,
    );
  }
});

test('V13 R2: Closing completed Pomodoro modal preserves completed Dynamic Island for auto-return while keeping explicit dismiss paths', () => {
  const pomoSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/PomodoroTimer.tsx'),
    'utf8',
  );
  const islandSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/motion/DynamicIsland.tsx'),
    'utf8',
  );

  // ModalShell close (Esc/backdrop) must use handleCloseModal without dismissing completed state
  const closeFn = pomoSrc.match(/const handleCloseModal = useCallback\([\s\S]*?\}, \[onClose\]\);/);
  assert.ok(closeFn, 'PomodoroTimer must define handleCloseModal');
  assert.equal(
    /onDismissCompleted|onReset/.test(closeFn[0]),
    false,
    'handleCloseModal must NOT dismiss completed state so DynamicIsland stays visible after modal close',
  );
  assert.match(pomoSrc, /<ModalShell[\s\S]*?onClose=\{handleCloseModal\}/);
  // Top-right X button & claim-and-close button must both close via handleCloseModal
  assert.match(pomoSrc, /onClick=\{handleCloseModal\}[\s\S]{0,220}收起完成弹窗/);
  assert.match(pomoSrc, /onClick=\{handleCloseModal\}[\s\S]{0,600}收下并关闭/);
  // Explicit quick-loot save, full checkout, and ignore-sync must still dismiss completed state
  assert.match(pomoSrc, /onLootSaved\?\.\(\);\s*handleDismissCompletedAndClose\(\);/);
  assert.match(pomoSrc, /handleOpenFullCheckout[\s\S]{0,120}handleDismissCompletedAndClose\(\);/);
  assert.match(pomoSrc, /onClick=\{handleDismissCompletedAndClose\}[\s\S]{0,280}忽略本次同步并关闭/);
  // DynamicIsland pauses auto-return while modalOpen is true and auto-returns after modal closes
  assert.match(islandSrc, /!isCompleted \|\|\s*modalOpen \|\|/);
  assert.match(islandSrc, /isMobileViewport \? 8_000 : 5_500/);
});
