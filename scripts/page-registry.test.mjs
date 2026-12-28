import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  V12_ALL_ASSET_PATHS,
  V12_ASSETS,
  V12_HERO_THEMES,
  V12_PAGE_BENTO_BLUEPRINTS,
  V12_PASTEL_TONES,
  clampRingPercent,
  computeCodingRings,
  computeEnglishRings,
  computeFitnessRings,
  computeRatioRingPercent,
  computeReadingRings,
  computeVaultRings,
  validateBentoBlueprints,
  vaultHeroAsset,
  vaultHeroTheme,
} = await import('../src/lib/page-registry.ts');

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

test('V12 asset registry lists all 11 webp files, each exists on disk (size > 0) and is referenced in src/', () => {
  assert.equal(V12_ALL_ASSET_PATHS.length, 11);
  assert.equal(new Set(V12_ALL_ASSET_PATHS).size, 11);

  const publicDir = path.resolve(process.cwd(), 'public');
  const srcFiles = collectSourceFiles(path.resolve(process.cwd(), 'src'));
  const nonRegistrySource = srcFiles
    .filter((f) => !f.endsWith('page-registry.ts'))
    .map((f) => fs.readFileSync(f, 'utf8'))
    .join('\n');
  const registrySource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/lib/page-registry.ts'),
    'utf8',
  );

  for (const assetPath of V12_ALL_ASSET_PATHS) {
    assert.match(assetPath, /^\/images\/v12\/[a-z0-9-]+\.webp$/);
    const fsPath = path.join(publicDir, assetPath.replace(/^\/+/, ''));
    assert.equal(fs.existsSync(fsPath), true, `Missing v12 asset: ${fsPath}`);
    const stat = fs.statSync(fsPath);
    assert.ok(stat.size > 0, `Empty v12 asset: ${fsPath}`);
    assert.ok(
      registrySource.includes(assetPath),
      `Asset ${assetPath} missing from src/lib/page-registry.ts`,
    );
  }

  // Verify every tab/component actually wires up V12 hero themes & all 5 icons
  const expectedHeroThemeRefs = [
    'V12_HERO_THEMES.english',
    'V12_HERO_THEMES.coding',
    'V12_HERO_THEMES.reading',
    'V12_HERO_THEMES.fitness',
    'V12_HERO_THEMES.vault',
    "V12_HERO_THEMES['vault-sage']",
  ];
  for (const ref of expectedHeroThemeRefs) {
    assert.ok(
      nonRegistrySource.includes(ref),
      `Expected UI source to mount ${ref}`,
    );
  }

  const expectedIconRefs = [
    'V12_ASSETS.iconLabFlask',
    'V12_ASSETS.iconPitfallShield',
    'V12_ASSETS.iconReadingSpark',
    'V12_ASSETS.iconTrophyPr',
    'V12_ASSETS.iconVaultBox',
  ];
  for (const ref of expectedIconRefs) {
    assert.ok(
      nonRegistrySource.includes(ref),
      `Expected UI source to mount ${ref}`,
    );
  }
});

test('vaultHeroAsset and vaultHeroTheme switch cleanly between Indigo Slate (due/archive) and Sage Olive (weekly)', () => {
  assert.equal(vaultHeroAsset('due'), '/images/v12/hero-vault.webp');
  assert.equal(vaultHeroAsset('archive'), '/images/v12/hero-vault.webp');
  assert.equal(vaultHeroAsset('weekly'), '/images/v12/alt-hero-vault-sage.webp');

  const dueTheme = vaultHeroTheme('due');
  const archiveTheme = vaultHeroTheme('archive');
  const weeklyTheme = vaultHeroTheme('weekly');

  assert.equal(dueTheme.baseBgHex, '#232C3D');
  assert.equal(archiveTheme.baseBgHex, '#232C3D');
  assert.equal(weeklyTheme.baseBgHex, '#243832');
  assert.equal(dueTheme.bgSrc, V12_ASSETS.heroVault);
  assert.equal(weeklyTheme.bgSrc, V12_ASSETS.heroVaultSage);
  assert.notEqual(dueTheme.desktopScrimCss, weeklyTheme.desktopScrimCss);
});

test('V12 ring calculators clamp 0/over-100/NaN edge cases and produce 4 valid rings for every inner page', () => {
  assert.equal(clampRingPercent(-10), 0);
  assert.equal(clampRingPercent(0), 0);
  assert.equal(clampRingPercent(49.6), 50);
  assert.equal(clampRingPercent(165), 100);
  assert.equal(clampRingPercent(Number.NaN), 0);

  assert.equal(computeRatioRingPercent(0, 60, false), 0);
  assert.equal(computeRatioRingPercent(90, 60, false), 100);
  assert.equal(computeRatioRingPercent(10, 60, true), 17);
  assert.equal(computeRatioRingPercent(0, 60, true), 0);
  assert.equal(computeRatioRingPercent(15, 0, false), 100);

  const engZero = computeEnglishRings({
    focusedMinutes: 0,
    targetMinutes: 60,
    focusCompleted: false,
    dueCount: 0,
    totalVocabCount: 0,
    masteredCount: 0,
    hasLabUrl: false,
    hasLocalAuth: false,
  });
  assert.equal(engZero.length, 4);
  assert.equal(engZero[0].percent, 0);
  assert.equal(engZero[0].centerText, '0m');
  assert.equal(engZero[0].targetSubTab, 'warmup');
  assert.equal(engZero[1].targetSubTab, undefined);
  assert.equal(engZero[2].targetSubTab, 'mining');
  assert.equal(engZero[3].targetSubTab, 'lab');
  assert.equal(engZero[3].centerText, '待配');

  const engFull = computeEnglishRings({
    focusedMinutes: 95,
    targetMinutes: 60,
    focusCompleted: true,
    dueCount: 0,
    totalVocabCount: 40,
    masteredCount: 30,
    hasLabUrl: true,
    hasLocalAuth: true,
  });
  assert.equal(engFull[0].percent, 100);
  assert.equal(engFull[1].percent, 100);
  assert.equal(engFull[3].percent, 100);
  assert.equal(engFull[3].centerText, '就绪');

  const codingRings = computeCodingRings({
    focusedMinutes: 45,
    targetMinutes: 60,
    focusCompleted: false,
    microNotesCount: 3,
    roadmapDone: 6,
    roadmapTotal: 10,
    pitfallCardsCount: 8,
  });
  assert.equal(codingRings.length, 4);
  assert.equal(codingRings[0].percent, 75);
  assert.equal(codingRings[2].centerText, '6/10');
  assert.equal(codingRings[2].percent, 60);
  assert.equal(codingRings[3].targetSubTab, 'museum');

  const readingRings = computeReadingRings({
    focusedMinutes: 30,
    targetMinutes: 60,
    focusCompleted: false,
    activeBookPercent: 120,
    readingBooksCount: 2,
    inboxCount: 4,
    modelsCount: 6,
  });
  assert.equal(readingRings.length, 4);
  assert.equal(readingRings[0].percent, 50);
  assert.equal(readingRings[1].percent, 100);
  assert.equal(readingRings[1].centerText, '100%');

  const fitnessRings = computeFitnessRings({
    todaySets: 18,
    targetSets: 12,
    exerciseLibraryCount: 50,
    prCount: 4,
    supplementsTaken: 2,
  });
  assert.equal(fitnessRings.length, 4);
  assert.equal(fitnessRings[0].percent, 100);
  assert.equal(fitnessRings[1].centerText, '50');
  assert.equal(fitnessRings[2].targetSubTab, 'report');
  assert.equal(fitnessRings[3].centerText, '2/2');
  assert.equal(fitnessRings[3].percent, 100);

  const vaultRings = computeVaultRings({
    dueCount: 5,
    archiveTotal: 32,
    weeklyAddedCount: 4,
    weeklyFocusMinutes: 150,
  });
  assert.equal(vaultRings.length, 4);
  assert.equal(vaultRings[0].targetSubTab, 'due');
  assert.equal(vaultRings[1].targetSubTab, 'archive');
  assert.equal(vaultRings[3].targetSubTab, 'weekly');
  assert.equal(vaultRings[3].centerText, '2.5h');
});

test('V12 Bento blueprints cover all 5 inner pages with >= 3 unique valid sub-tab cards each', () => {
  const result = validateBentoBlueprints();
  assert.equal(
    result.valid,
    true,
    `Bento blueprint validation failed: ${result.errors.join('; ')}`,
  );

  assert.ok(V12_PAGE_BENTO_BLUEPRINTS.english.length >= 4);
  assert.ok(V12_PAGE_BENTO_BLUEPRINTS.coding.length >= 4);
  assert.ok(V12_PAGE_BENTO_BLUEPRINTS.reading.length >= 4);
  assert.ok(V12_PAGE_BENTO_BLUEPRINTS.fitness.length >= 3);
  assert.ok(V12_PAGE_BENTO_BLUEPRINTS.vault.length >= 3);
});

test('V12 hero base colors & pastel Bento light/dark tokens meet WCAG AA contrast floors', () => {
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

  // White text on every V12 Hero base dark color must be >= 8:1
  for (const theme of Object.values(V12_HERO_THEMES)) {
    const ratio = contrastRatio('#FFFFFF', theme.baseBgHex);
    assert.ok(
      ratio >= 8.0,
      `Hero ${theme.id} (${theme.baseBgHex}) white text contrast ${ratio.toFixed(2)} < 8.0`,
    );
  }

  // Ink secondary & muted text on every Light & Dark Pastel Bento card must be >= 4.5:1
  for (const tone of Object.values(V12_PASTEL_TONES)) {
    const lightMuted = contrastRatio('#475859', tone.lightBgHex);
    const lightBody = contrastRatio('#374748', tone.lightBgHex);
    const darkMuted = contrastRatio('#9FA9C6', tone.darkBgHex);
    const darkBody = contrastRatio('#CAD1E6', tone.darkBgHex);
    assert.ok(
      lightMuted >= 4.5 && lightBody >= 7.0,
      `Light Bento ${tone.id} (${tone.lightBgHex}) failed AA: muted=${lightMuted.toFixed(2)}, body=${lightBody.toFixed(2)}`,
    );
    assert.ok(
      darkMuted >= 4.5 && darkBody >= 7.0,
      `Dark Bento ${tone.id} (${tone.darkBgHex}) failed AA: muted=${darkMuted.toFixed(2)}, body=${darkBody.toFixed(2)}`,
    );
    assert.ok(
      tone.ringActiveClass.includes(tone.lightBgHex) &&
        tone.ringActiveClass.includes('dark:bg-white/[0.06]'),
      `Tone ${tone.id} ringActiveClass must use semantic light pastel ${tone.lightBgHex} and preserve dark highlight`,
    );
  }

  // Verify EnglishTab warmup active highlight is locked to ring 1 (index 0) and never falls back to ring 2
  const englishTabSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/tabs/EnglishTab.tsx'),
    'utf8',
  );
  assert.ok(
    englishTabSrc.includes("active: subView === 'warmup'") &&
      !englishTabSrc.includes("active: subView === 'warmup' && !focusCompleted"),
    'EnglishTab warmup active highlight must always map to Ring 1 (今日专注)',
  );

  // Verify globals.css defines all 6 v12 hero background CSS custom properties
  const globalsCss = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/globals.css'),
    'utf8',
  );
  for (const theme of Object.values(V12_HERO_THEMES)) {
    assert.ok(
      globalsCss.includes(theme.cssVarName),
      `globals.css missing token ${theme.cssVarName}`,
    );
  }
});
