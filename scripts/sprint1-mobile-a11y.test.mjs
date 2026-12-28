import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  DESKTOP_LAYOUT_BREAKPOINT_PX,
  MOBILE_DOCK_CONFIG,
  computeMobileDockLayout,
  computeToastVsIslandLayout,
} = await import('../src/lib/mobile-dock-geometry.ts');

const { computeMoreMenuPosition } = await import(
  '../src/lib/more-menu-position.ts'
);

const { V12_HERO_THEMES } = await import('../src/lib/page-registry.ts');

const ROOT = process.cwd();

function readSource(relPath) {
  return fs.readFileSync(path.resolve(ROOT, relPath), 'utf8');
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  assert.equal(clean.length, 6, `Expected 6-digit hex color, got ${hex}`);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function compositeRgbaOverRgb(fgRgb, alpha, bgRgb) {
  return fgRgb.map((channel, idx) =>
    Math.round(channel * alpha + bgRgb[idx] * (1 - alpha)),
  );
}

function relativeLuminance([r, g, b]) {
  const linearize = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

function contrastRatioRgb(rgbA, rgbB) {
  const l1 = relativeLuminance(rgbA);
  const l2 = relativeLuminance(rgbB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// ============================================================================
// 1. P1-32a: Mobile Floating Dock FAB vs Adjacent Buttons Geometry (375/390px)
// ============================================================================

test('P1-32a: computeMobileDockLayout reproduces historical ~122px² overlap on old 56px FAB and guarantees zero overlap on new layout', () => {
  // Reproduces historical bug (h-14 w-14 = 56px FAB inside equal 7-col grid at 375px)
  const legacy375 = computeMobileDockLayout({
    viewportWidth: 375,
    centerColumnMinWidth: 0,
    fabSize: 56,
  });
  assert.equal(legacy375.hasOverlap, true);
  assert.ok(
    legacy375.leftOverlapArea > 100 && legacy375.leftOverlapArea < 140,
    `Expected legacy 375px per-side overlap ~122px², got ${legacy375.leftOverlapArea.toFixed(2)}`,
  );

  // New layout must have ZERO overlap and >=44px touch targets at 360, 375, 390, and 768
  for (const viewportWidth of [360, 375, 390, 768]) {
    const layout = computeMobileDockLayout({ viewportWidth });
    assert.equal(layout.columns.length, 7);
    assert.equal(
      layout.hasOverlap,
      false,
      `Viewport ${viewportWidth}px must have zero FAB/neighbor overlap (area=${layout.totalOverlapArea})`,
    );
    assert.equal(layout.leftOverlapArea, 0);
    assert.equal(layout.rightOverlapArea, 0);
    assert.equal(layout.totalOverlapArea, 0);
    assert.ok(
      layout.leftGapPx >= 4,
      `Viewport ${viewportWidth}px left gap ${layout.leftGapPx}px should be >= 4px`,
    );
    assert.ok(
      layout.rightGapPx >= 4,
      `Viewport ${viewportWidth}px right gap ${layout.rightGapPx}px should be >= 4px`,
    );
    assert.equal(
      layout.allSideButtonsMeetMinTouch,
      true,
      `Viewport ${viewportWidth}px side button width ${layout.sideColumnWidth.toFixed(2)}px must be >= 44px`,
    );
    assert.equal(layout.fabMeetsMinTouch, true);

    // Adjacent Coding (col 2) & Reading (col 4) centers must stay strictly outside FAB rect
    const leftAdjCenter = layout.columns[2].centerX;
    const rightAdjCenter = layout.columns[4].centerX;
    assert.ok(
      leftAdjCenter < layout.fabRect.left,
      `Left adjacent center ${leftAdjCenter} must be strictly left of FAB ${layout.fabRect.left}`,
    );
    assert.ok(
      rightAdjCenter > layout.fabRect.right,
      `Right adjacent center ${rightAdjCenter} must be strictly right of FAB ${layout.fabRect.right}`,
    );
  }
});

test('P1-32a: MobileChrome wires MOBILE_DOCK_CONFIG geometry, preserves V13 markers, and keeps 7-col buttons accessible', () => {
  const mobileChrome = readSource('src/components/shell/MobileChrome.tsx');

  assert.match(
    mobileChrome,
    /import\s*\{\s*MOBILE_DOCK_CONFIG\s*\}\s*from\s*'@\/lib\/mobile-dock-geometry'/,
    'MobileChrome must consume MOBILE_DOCK_CONFIG single source of truth',
  );

  const navMatch = mobileChrome.match(
    /<nav[\s\S]*?aria-label="底部栏目导航"[\s\S]*?<\/nav>/,
  );
  assert.ok(navMatch, 'MobileFloatingDock <nav> must exist');
  const navBlock = navMatch[0];

  assert.match(navBlock, /\bgrid-cols-7\b/, 'Must keep grid-cols-7 class');
  assert.match(
    navBlock,
    /gridTemplateColumns:\s*MOBILE_DOCK_CONFIG\.gridTemplateColumns/,
    'MobileFloatingDock must apply MOBILE_DOCK_CONFIG.gridTemplateColumns',
  );
  assert.match(navBlock, /data-testid="mobile-dock-add-btn"/);
  assert.match(navBlock, /\bv13-dock-fab\b/);
  assert.match(navBlock, /-top-\[20px\]/);
  assert.match(
    navBlock,
    /\bh-12\s+w-12\b/,
    'Center FAB must use h-12 w-12 (48px) to guarantee >=44px touch target with zero neighbor overlap',
  );
  assert.equal(
    /\bh-14\s+w-14\b/.test(navBlock),
    false,
    'Center FAB must no longer use colliding h-14 w-14 sizing',
  );

  // Both leftItems & rightItems keep aria-label, title, active indicator dot, and z-[1]
  assert.equal(
    (navBlock.match(/aria-label=\{item\.title\}/g) ?? []).length,
    2,
  );
  assert.equal((navBlock.match(/title=\{item\.title\}/g) ?? []).length, 2);
  assert.equal(
    (navBlock.match(/MOBILE_DOCK_DOT_COLOR\[item\.id\]/g) ?? []).length,
    2,
  );
  assert.equal((navBlock.match(/(?:^|\s)z-\[1\](?=\s|$)/g) ?? []).length, 2);
  assert.equal(MOBILE_DOCK_CONFIG.fabSize, 48);
  assert.equal(MOBILE_DOCK_CONFIG.centerColumnMinWidth, 56);
});

// ============================================================================
// 2. P1-32b: iPad 768 ToastStack vs DynamicIsland Zero Collision (`lg:` switch)
// ============================================================================

test('P1-32b: ToastStack switches from sm: to lg: bottom alignment so <1024px stays top-centered', () => {
  const toastSrc = readSource('src/components/ToastStack.tsx');
  const rootMatch = toastSrc.match(/<div\s+aria-live="polite"[\s\S]*?>/);
  assert.ok(rootMatch, 'ToastStack must render aria-live="polite" root container');
  const rootTag = rootMatch[0];

  assert.equal(
    /\bsm:top-auto\b/.test(rootTag),
    false,
    'ToastStack must not use sm:top-auto (collides with DynamicIsland at 640-1023px)',
  );
  assert.equal(
    /\bsm:bottom-/.test(rootTag),
    false,
    'ToastStack must not use sm:bottom-* (collides with DynamicIsland on iPad 768px)',
  );
  assert.equal(
    /\bsm:items-end\b/.test(rootTag),
    false,
    'ToastStack must not switch to sm:items-end before lg:',
  );

  assert.match(rootTag, /top-\[calc\(env\(safe-area-inset-top\)\+1rem\)\]/);
  assert.match(rootTag, /\blg:top-auto\b/);
  assert.match(
    rootTag,
    /lg:bottom-\[calc\(1\.5rem\+var\(--desktop-capsule-offset,0px\)\)\]/,
  );
  assert.match(rootTag, /\blg:items-end\b/);
  assert.match(rootTag, /\blg:px-6\b/);
});

test('P1-32b: pure geometry confirms zero intersection between ToastStack and DynamicIsland at 375, 768, 1280, and 1440', () => {
  assert.equal(DESKTOP_LAYOUT_BREAKPOINT_PX, 1024);

  const states = ['idle', 'active', 'completed'];

  // Mobile & iPad (< 1024px): ToastStack anchored top-center, DynamicIsland anchored bottom
  for (const [viewportWidth, viewportHeight] of [
    [375, 812],
    [390, 844],
    [768, 1024],
    [1023, 768],
  ]) {
    for (const islandState of states) {
      const res = computeToastVsIslandLayout({
        viewportWidth,
        viewportHeight,
        islandState,
        toastHeight: 64,
      });
      assert.equal(res.isDesktopLayout, false);
      assert.equal(res.toastAnchor, 'top-center');
      assert.equal(
        res.hasOverlap,
        false,
        `Unexpected Toast/Island overlap at ${viewportWidth}x${viewportHeight} (${islandState})`,
      );
      assert.equal(res.overlapArea, 0);
      assert.equal(res.toastInsideViewport, true);
      assert.equal(res.islandInsideViewport, true);
      assert.ok(
        res.toastRect.bottom < res.islandRect.top,
        `Expected top toast (${res.toastRect.bottom}) strictly above bottom island (${res.islandRect.top})`,
      );
    }
  }

  // Desktop (>= 1024px): ToastStack stays bottom-right and clears bottom DynamicIsland
  for (const [viewportWidth, viewportHeight] of [
    [1280, 800],
    [1440, 900],
  ]) {
    for (const islandState of states) {
      for (const sidebarWidth of [64, 244]) {
        const res = computeToastVsIslandLayout({
          viewportWidth,
          viewportHeight,
          islandState,
          sidebarWidth,
          toastHeight: 64,
        });
        assert.equal(res.isDesktopLayout, true);
        assert.equal(res.toastAnchor, 'bottom-right');
        assert.equal(res.hasOverlap, false);
        assert.equal(res.overlapArea, 0);
        assert.equal(res.toastInsideViewport, true);
        assert.equal(res.islandInsideViewport, true);
        assert.ok(
          res.toastRect.bottom <= res.islandRect.top,
          `Desktop toast bottom (${res.toastRect.bottom}) should clear island top (${res.islandRect.top})`,
        );
      }
    }
  }
});

// ============================================================================
// 3. P1-32c: 375px English MoreMenu Left/Right Clamping & Portal Guard
// ============================================================================

test('P1-32c: computeMoreMenuPosition prevents horizontal overflow on 375px viewport across all trigger alignments and widths', () => {
  const viewportWidth = 375;
  const viewportHeight = 812;
  const edgePadding = 8;

  const scenarios = [
    // Far-left trigger (e.g. wrapped onto row 2 on 375px English Hero)
    {
      name: 'trigger at x=0 right-aligned 216px',
      triggerRect: { top: 140, bottom: 180, left: 0, right: 44, width: 44, height: 40 },
      menuWidth: 216,
      menuAlign: 'right',
    },
    {
      name: 'trigger at x=0 left-aligned 216px',
      triggerRect: { top: 140, bottom: 180, left: 0, right: 44, width: 44, height: 40 },
      menuWidth: 216,
      menuAlign: 'left',
    },
    // Historical -8px regression case (trigger.right = 208, menuWidth = 216)
    {
      name: 'historical left=-8px trigger.right=208 right-aligned',
      triggerRect: { top: 120, bottom: 160, left: 160, right: 208, width: 48, height: 40 },
      menuWidth: 216,
      menuAlign: 'right',
    },
    // Near-left English Hero button row (x=30..86)
    {
      name: 'wrapped English MoreMenu trigger left=30 right=86',
      triggerRect: { top: 168, bottom: 208, left: 30, right: 86, width: 56, height: 40 },
      menuWidth: 216,
      menuAlign: 'right',
    },
    // Near-right trigger (trigger.right = 365..375)
    {
      name: 'far-right trigger right=375 left-aligned',
      triggerRect: { top: 120, bottom: 160, left: 325, right: 375, width: 50, height: 40 },
      menuWidth: 216,
      menuAlign: 'left',
    },
    {
      name: 'far-right trigger right=375 right-aligned',
      triggerRect: { top: 120, bottom: 160, left: 325, right: 375, width: 50, height: 40 },
      menuWidth: 216,
      menuAlign: 'right',
    },
    // Fractional width near right edge
    {
      name: 'fractional width 216.6 near right edge',
      triggerRect: { top: 120, bottom: 160, left: 320, right: 375, width: 55, height: 40 },
      menuWidth: 216.6,
      menuAlign: 'right',
    },
    // Wider label (e.g. English site host) up to 280px and oversized 420px
    {
      name: 'wide 280px menu near left',
      triggerRect: { top: 120, bottom: 160, left: 20, right: 76, width: 56, height: 40 },
      menuWidth: 280,
      menuAlign: 'right',
    },
    {
      name: 'oversized 420px menu clamped to viewport maxWidth',
      triggerRect: { top: 120, bottom: 160, left: 100, right: 156, width: 56, height: 40 },
      menuWidth: 420,
      menuAlign: 'right',
    },
  ];

  for (const s of scenarios) {
    const pos = computeMoreMenuPosition({
      triggerRect: s.triggerRect,
      menuWidth: s.menuWidth,
      menuHeight: 220,
      viewportWidth,
      viewportHeight,
      menuAlign: s.menuAlign,
      edgePadding,
    });
    const renderedWidth = Math.min(Math.max(160, s.menuWidth), pos.maxWidth);
    assert.ok(
      pos.left >= edgePadding,
      `[${s.name}] left (${pos.left}) must be >= ${edgePadding}`,
    );
    assert.ok(
      pos.left + renderedWidth <= viewportWidth - edgePadding,
      `[${s.name}] right (${pos.left + renderedWidth}) must be <= ${viewportWidth - edgePadding}`,
    );
    assert.equal(pos.maxWidth, viewportWidth - edgePadding * 2);
  }

  // Structural guard: Portal preserved and DOM panel enforces max-width viewport clamping
  const moreMenuSrc = readSource('src/components/ui/MoreMenu.tsx');
  assert.match(moreMenuSrc, /createPortal\(menuPanel,\s*document\.body\)/);
  assert.match(moreMenuSrc, /max-w-\[calc\(100vw-16px\)\]/);
  assert.match(moreMenuSrc, /maxWidth:\s*`\$\{position\.maxWidth\}px`/);
});

// ============================================================================
// 4. P1-35: Dark-Surface Focus Ring Accessibility (WCAG >= 3:1 in Light Mode)
// ============================================================================

test('P1-35: globals.css dark-surface focus ring (#F8D48B) achieves >= 3:1 WCAG contrast on all dark surfaces and preserves dark theme', () => {
  const globalsCss = readSource('src/app/globals.css');

  // Verify [data-dark-surface="true"] :focus-visible rule exists and extracts exact outline hex
  const darkSurfaceRuleMatch = globalsCss.match(
    /\[data-dark-surface="true"\]\s*:focus-visible\s*\{([^}]*)\}/,
  );
  assert.ok(
    darkSurfaceRuleMatch,
    'globals.css must define [data-dark-surface="true"] :focus-visible rule',
  );
  const outlineHexMatch = darkSurfaceRuleMatch[1].match(
    /outline:\s*2px\s+solid\s+(#[0-9A-Fa-f]{6})/,
  );
  assert.ok(
    outlineHexMatch,
    'dark-surface focus rule must specify 2px solid hex outline color',
  );
  const focusHex = outlineHexMatch[1].toUpperCase();
  assert.equal(focusHex, '#F8D48B');

  // Confirm dark theme global focus rule remains intact
  assert.match(
    globalsCss,
    /html\.dark\s*:focus-visible,\s*html\[data-theme="dark"\]\s*:focus-visible\s*\{[^}]*outline-color:\s*var\(--mango\)/,
    'html.dark :focus-visible rule must remain intact',
  );

  const focusRgb = hexToRgb(focusHex);
  const canvasLightRgb = hexToRgb('#F6F7F4');
  const whiteRgb = [255, 255, 255];

  const surfaceChecks = [
    ['TodayHeroCard light (#1D3E42)', hexToRgb('#1D3E42')],
    ['TodayHeroCard dark (#1A363A)', hexToRgb('#1A363A')],
    ['TodayHeroCard scrim (#192F34)', hexToRgb('#192F34')],
    ['MobileFloatingDock base (#1C2A2B)', hexToRgb('#1C2A2B')],
    ['MobileFloatingDock dark (#141826)', hexToRgb('#141826')],
    [
      'MobileFloatingDock rgba(28,42,43,0.95) over canvas #F6F7F4',
      compositeRgbaOverRgb([28, 42, 43], 0.95, canvasLightRgb),
    ],
    [
      'MobileFloatingDock rgba(28,42,43,0.95) over white #FFFFFF',
      compositeRgbaOverRgb([28, 42, 43], 0.95, whiteRgb),
    ],
    [
      'DynamicIsland idle rgba(24,38,40,0.92) over canvas #F6F7F4',
      compositeRgbaOverRgb([24, 38, 40], 0.92, canvasLightRgb),
    ],
    ['DynamicIsland completed (#19382F)', hexToRgb('#19382F')],
    ['DynamicIsland sync error (#3B1E1B)', hexToRgb('#3B1E1B')],
    ...Object.values(V12_HERO_THEMES).map((theme) => [
      `V12 PageHeroBanner ${theme.id} (${theme.baseBgHex})`,
      hexToRgb(theme.baseBgHex),
    ]),
  ];

  for (const [label, bgRgb] of surfaceChecks) {
    const ratio = contrastRatioRgb(focusRgb, bgRgb);
    assert.ok(
      ratio >= 3.0,
      `Focus ring ${focusHex} on ${label} contrast ${ratio.toFixed(2)}:1 < 3.0:1`,
    );
  }
});

test('P1-35: PageHeroBanner, TodayHeroCard, MobileFloatingDock, and DynamicIsland mount data-dark-surface="true" with zero descendant outline suppression', () => {
  const pageHeroSrc = readSource('src/components/page-chrome/PageHeroBanner.tsx');
  const todayVisualsSrc = readSource('src/components/TodayVisuals.tsx');
  const mobileChromeSrc = readSource('src/components/shell/MobileChrome.tsx');
  const dynamicIslandSrc = readSource('src/components/motion/DynamicIsland.tsx');
  const moreMenuSrc = readSource('src/components/ui/MoreMenu.tsx');

  // 1) PageHeroBanner <section>
  const heroBannerSection = pageHeroSrc.match(/<section[\s\S]*?>/);
  assert.ok(heroBannerSection, 'PageHeroBanner must render <section>');
  assert.match(heroBannerSection[0], /data-dark-surface="true"/);

  // 2) TodayHeroCard <section>
  const todayHeroSection = todayVisualsSrc.match(
    /<section\s+aria-label="今日复利焦点总览"[\s\S]*?>/,
  );
  assert.ok(todayHeroSection, 'TodayHeroCard must render <section aria-label="今日复利焦点总览">');
  assert.match(todayHeroSection[0], /data-dark-surface="true"/);

  // 3) MobileFloatingDock <nav>
  const dockNavTag = mobileChromeSrc.match(
    /<nav\s+aria-label="底部栏目导航"[\s\S]*?>/,
  );
  assert.ok(dockNavTag, 'MobileFloatingDock must render <nav aria-label="底部栏目导航">');
  assert.match(dockNavTag[0], /data-dark-surface="true"/);

  // 4) DynamicIsland container
  const islandDivTag = dynamicIslandSrc.match(
    /<div[\s\S]*?data-testid="v13-dynamic-island"[\s\S]*?>/,
  );
  assert.ok(islandDivTag, 'DynamicIsland must render v13-dynamic-island container');
  assert.match(islandDivTag[0], /data-dark-surface="true"/);

  // 5) Lightweight descendant guard: dark-surface components must NOT suppress focus outline
  const heroCardBlock = todayVisualsSrc.match(
    /export const TodayHeroCard[\s\S]*?^}\);/m,
  );
  assert.ok(heroCardBlock, 'TodayHeroCard block must exist');
  const dockBlock = mobileChromeSrc.match(
    /export function MobileFloatingDock[\s\S]*$/,
  );
  assert.ok(dockBlock, 'MobileFloatingDock block must exist');

  for (const [name, snippet] of [
    ['PageHeroBanner.tsx', pageHeroSrc],
    ['TodayHeroCard', heroCardBlock[0]],
    ['MobileFloatingDock', dockBlock[0]],
    ['DynamicIsland.tsx', dynamicIslandSrc],
    ['MoreMenu.tsx', moreMenuSrc],
  ]) {
    assert.equal(
      /\b(?:focus:|focus-visible:)?outline-none\b/.test(snippet),
      false,
      `${name} must not suppress focus outline with outline-none`,
    );
  }
});
