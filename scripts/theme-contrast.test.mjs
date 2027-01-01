import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  THEME_COLORS,
  THEME_INIT_INLINE_SCRIPT,
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  normalizeTheme,
  readStoredTheme,
  setThemePreference,
  toggleThemePreference,
} = await import('../src/lib/theme-core.ts');

const {
  V11_HERO_IMAGE,
  V11_PILLAR_ASSETS,
  computeCurrentWeekDots,
  computePillarRingPercent,
} = await import('../src/lib/today-visuals.ts');

function createMockStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
  };
}

function createMockDoc(withInitialMeta = true) {
  const classes = new Set();
  const dataset = {};
  const metas = withInitialMeta
    ? [{ attrs: { name: 'theme-color', content: '#FAF6EF' } }]
    : [];

  const wrapMeta = (entry) => ({
    setAttribute: (k, v) => {
      entry.attrs[k] = v;
    },
  });

  return {
    classes,
    dataset,
    metas,
    documentElement: {
      classList: {
        toggle: (token, force) => {
          const next = force === undefined ? !classes.has(token) : Boolean(force);
          if (next) classes.add(token);
          else classes.delete(token);
          return next;
        },
      },
      dataset,
    },
    querySelectorAll: (selector) => {
      if (selector === 'meta[name="theme-color"]') {
        return metas.map(wrapMeta);
      }
      return [];
    },
    createElement: () => {
      const entry = { attrs: {} };
      return {
        _entry: entry,
        setAttribute: (k, v) => {
          entry.attrs[k] = v;
        },
      };
    },
    head: {
      appendChild: (node) => {
        if (node && node._entry) {
          metas.push(node._entry);
        }
        return node;
      },
    },
  };
}

test('theme-core defaults to light Sage Warm and toggles/persists cleanly in localStorage & DOM', () => {
  const storage = createMockStorage();
  const doc = createMockDoc(true);

  assert.equal(normalizeTheme(null), 'light');
  assert.equal(normalizeTheme(''), 'light');
  assert.equal(normalizeTheme('unknown'), 'light');
  assert.equal(normalizeTheme('dark'), 'dark');
  assert.equal(normalizeTheme(' DARK '), 'dark');

  assert.equal(readStoredTheme(storage), 'light');
  assert.equal(THEME_COLORS.light, '#FAF6EF');
  assert.equal(THEME_COLORS.dark, '#171412');

  // Toggle light -> dark
  const afterDark = toggleThemePreference('light', storage, doc);
  assert.equal(afterDark, 'dark');
  assert.equal(storage.getItem(THEME_STORAGE_KEY), 'dark');
  assert.equal(doc.classes.has('dark'), true);
  assert.equal(doc.dataset.theme, 'dark');
  assert.equal(doc.metas[0].attrs.content, '#171412');

  // Toggle dark -> light
  const afterLight = toggleThemePreference('dark', storage, doc);
  assert.equal(afterLight, 'light');
  assert.equal(storage.getItem(THEME_STORAGE_KEY), 'light');
  assert.equal(doc.classes.has('dark'), false);
  assert.equal(doc.dataset.theme, 'light');
  assert.equal(doc.metas[0].attrs.content, '#FAF6EF');

  // Creates meta tag if absent
  const emptyDoc = createMockDoc(false);
  setThemePreference('dark', storage, emptyDoc);
  assert.equal(emptyDoc.metas.length, 1);
  assert.equal(emptyDoc.metas[0].attrs.name, 'theme-color');
  assert.equal(emptyDoc.metas[0].attrs.content, '#171412');

  // Direct applyThemeToDocument handles invalid inputs safely
  applyThemeToDocument('light', emptyDoc);
  assert.equal(emptyDoc.dataset.theme, 'light');
  assert.equal(emptyDoc.metas[0].attrs.content, '#FAF6EF');

  // Anti-flicker inline script references exact storage key & colors
  assert.match(THEME_INIT_INLINE_SCRIPT, /compoundos-theme/);
  assert.match(THEME_INIT_INLINE_SCRIPT, /#FAF6EF/);
  assert.match(THEME_INIT_INLINE_SCRIPT, /#171412/);
});

test('V11 3D illustration asset registry matches all 5 committed webp files in public/images/v11', () => {
  const publicDir = path.resolve(process.cwd(), 'public');
  const heroFsPath = path.join(publicDir, V11_HERO_IMAGE.replace(/^\/+/, ''));
  assert.equal(fs.existsSync(heroFsPath), true, `Missing hero asset: ${heroFsPath}`);
  assert.equal(V11_HERO_IMAGE, '/images/v11/hero-study.webp');

  const expectedPillars = ['english', 'coding', 'reading', 'fitness'];
  for (const pillar of expectedPillars) {
    const spec = V11_PILLAR_ASSETS[pillar];
    assert.ok(spec, `Missing asset spec for ${pillar}`);
    assert.equal(spec.imageSrc, `/images/v11/pillar-${pillar}.webp`);
    const filePath = path.join(publicDir, spec.imageSrc.replace(/^\/+/, ''));
    assert.equal(fs.existsSync(filePath), true, `Missing pillar asset: ${filePath}`);
    assert.match(spec.cardBgHex, /^#[0-9A-F]{6}$/);
    assert.match(spec.ringStrokeHex, /^#[0-9A-F]{6}$/);
  }
});

test('computeCurrentWeekDots returns Mon–Sun 7-day dots aligned to todayIso without TZ drift', () => {
  // 2026-12-27 is a Sunday -> week is Mon 2026-12-21 .. Sun 2026-12-27
  const heatmap = [
    { date: '2026-12-21', xp_earned: 120, level: 4 },
    { date: '2026-12-22', xp_earned: 40, level: 1 },
    { date: '2026-12-23', xp_earned: 0, level: 0 },
    { date: '2026-12-24', xp_earned: 95, level: 3 },
    { date: '2026-12-25', xp_earned: 0, level: 0 },
    { date: '2026-12-26', xp_earned: 60, level: 2 },
    { date: '2026-12-27', xp_earned: 30, level: 1 },
  ];

  const sundayDots = computeCurrentWeekDots(heatmap, '2026-12-27', 90);
  assert.equal(sundayDots.length, 7);
  assert.deepEqual(
    sundayDots.map((d) => d.weekdayLabel),
    ['一', '二', '三', '四', '五', '六', '日'],
  );
  assert.equal(sundayDots[0].date, '2026-12-21');
  assert.equal(sundayDots[0].status, 'done');
  assert.equal(sundayDots[1].status, 'partial');
  assert.equal(sundayDots[2].status, 'empty');
  assert.equal(sundayDots[3].status, 'done');
  assert.equal(sundayDots[6].date, '2026-12-27');
  assert.equal(sundayDots[6].isToday, true);
  // Today override XP=90 upgrades status to 'done'
  assert.equal(sundayDots[6].status, 'done');
  assert.equal(sundayDots[6].xpEarned, 90);

  // Mid-week Wednesday (2026-12-23) marks Thu–Sun as 'future'
  const wedDots = computeCurrentWeekDots(heatmap, '2026-12-23');
  assert.equal(wedDots[2].isToday, true);
  assert.equal(wedDots[3].status, 'future');
  assert.equal(wedDots[4].status, 'future');
  assert.equal(wedDots[5].status, 'future');
  assert.equal(wedDots[6].status, 'future');
});

test('computePillarRingPercent uses real completion_percent without inflating 0m icebreaker to 100', () => {
  assert.equal(computePillarRingPercent(undefined), 0);
  assert.equal(
    computePillarRingPercent({
      pillar: 'fitness',
      focused_minutes: 0,
      target_minutes: 60,
      completion_percent: 0,
      completed: true,
      icebreaker_completed: true,
      time_goal_completed: false,
      logs_count: 1,
    }),
    0,
  );
  assert.equal(
    computePillarRingPercent({
      pillar: 'reading',
      focused_minutes: 60,
      target_minutes: 60,
      completion_percent: 100,
      completed: true,
      icebreaker_completed: false,
      time_goal_completed: true,
      logs_count: 0,
    }),
    100,
  );
  assert.equal(
    computePillarRingPercent({
      pillar: 'english',
      focused_minutes: 35,
      target_minutes: 60,
      completion_percent: 58.4,
      completed: false,
      logs_count: 1,
    }),
    58,
  );
  assert.equal(
    computePillarRingPercent({
      pillar: 'coding',
      focused_minutes: 90,
      target_minutes: 60,
      completion_percent: 150,
      completed: false,
      logs_count: 2,
    }),
    100,
  );
});

test('V11 Round 2 contrast & dual-theme tokens meet WCAG AA on pastel cards and subtle chips', () => {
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

  const globalsCss = fs.readFileSync(
    path.resolve(process.cwd(), 'src/app/globals.css'),
    'utf8',
  );
  const extractLightToken = (name) => {
    const lightBlock = globalsCss.split('html.dark')[0];
    const match = lightBlock.match(new RegExp(`${name}:\\s*(#[0-9A-Fa-f]{6})`));
    assert.ok(match, `Missing light CSS token ${name}`);
    return match[1];
  };

  const inkMuted = extractLightToken('--ink-muted');
  const amberText = extractLightToken('--tone-amber-text');

  // Worst-case light pastel coding card (#DCE4DE) and subtle chip (#E6EAE5)
  assert.ok(
    contrastRatio(inkMuted, '#DCE4DE') >= 4.5,
    `Expected --ink-muted (${inkMuted}) on #DCE4DE >= 4.5`,
  );
  assert.ok(
    contrastRatio(inkMuted, '#E6EAE5') >= 4.5,
    `Expected --ink-muted (${inkMuted}) on #E6EAE5 >= 4.5`,
  );
  assert.ok(
    contrastRatio(amberText, '#DCE4DE') >= 4.5,
    `Expected --tone-amber-text (${amberText}) on #DCE4DE >= 4.5`,
  );

  // Dark primary CTA uses V11 warm terracotta instead of V10 neon red (#ff5c5c)
  const darkBlock = globalsCss.split('html.dark')[1] ?? '';
  assert.match(darkBlock, /--coral:\s*#E07A5F/i);
  assert.doesNotMatch(darkBlock, /#ff5c5c/i);

  // Mobile floating dock places opaque charcoal background directly on <nav>
  const mobileChromeSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/shell/MobileChrome.tsx'),
    'utf8',
  );
  assert.match(
    mobileChromeSrc,
    /aria-label="底部栏目导航"[\s\S]{0,400}bg-\[rgba\(28,42,43,0\.95\)\]/,
  );
});
