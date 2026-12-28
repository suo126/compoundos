// ============================================================================
// Pure Mobile Floating Dock & Viewport Overlay Geometry Helpers
// Zero React/DOM imports so layout invariants can be unit-tested in Node
// and shared as a single source of truth with MobileChrome.
// ============================================================================

export interface Rect2D {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export const MOBILE_DOCK_CONFIG = {
  /** inset-x-3 = 12px on left & right */
  dockInsetX: 12,
  /** px-1.5 = 6px padding on left & right */
  dockPaddingX: 6,
  /** 1px border on each edge (box-sizing: border-box) */
  dockBorderWidth: 1,
  /** max-w-md = 448px */
  dockMaxWidth: 448,
  /** h-[60px] */
  dockHeight: 60,
  /** .mobile-floating-dock-offset bottom offset (12px, 4/8px rhythm) */
  dockBottomOffset: 12,
  /**
   * Center track minimum width (56px) gives the 48px FAB 4px horizontal clearance
   * on each side at 375px/390px while keeping all 6 side buttons >= 44px wide.
   * Above ~430px viewports, 1fr exceeds 56px and all 7 columns equalize automatically.
   */
  centerColumnMinWidth: 56,
  /** h-12 w-12 = 48px (>= 44px WCAG / HIG touch target) */
  fabSize: 48,
  /** -top-[20px] V13 levitation above dock content top */
  fabTopOffset: -20,
  /** min-h-[48px] for each of the 6 side navigation buttons */
  sideButtonMinHeight: 48,
  /** WCAG 2.5.5 / Apple HIG minimum touch target dimension */
  minTouchTarget: 44,
  /** CSS Grid track template shared by MobileFloatingDock and geometry tests */
  gridTemplateColumns:
    'repeat(3, minmax(0, 1fr)) minmax(56px, 1fr) repeat(3, minmax(0, 1fr))',
} as const;

export interface MobileDockLayoutInput {
  viewportWidth: number;
  viewportHeight?: number;
  safeAreaBottom?: number;
  dockInsetX?: number;
  dockPaddingX?: number;
  dockBorderWidth?: number;
  dockMaxWidth?: number;
  dockHeight?: number;
  dockBottomOffset?: number;
  centerColumnMinWidth?: number;
  fabSize?: number;
  fabTopOffset?: number;
  sideButtonMinHeight?: number;
  minTouchTarget?: number;
}

export interface DockColumnLayout {
  index: number;
  role: 'left' | 'fab' | 'right';
  centerX: number;
  width: number;
  rect: Rect2D;
  /** Interactive button bounding rect (side nav button or central FAB) */
  buttonRect: Rect2D;
}

export interface MobileDockLayoutResult {
  viewportWidth: number;
  viewportHeight: number;
  dockRect: Rect2D;
  contentWidth: number;
  sideColumnWidth: number;
  centerColumnWidth: number;
  columns: readonly DockColumnLayout[];
  fabRect: Rect2D;
  leftAdjacentRect: Rect2D;
  rightAdjacentRect: Rect2D;
  /** Horizontal gap between left adjacent button right edge and FAB left edge (negative means overlap) */
  leftGapPx: number;
  /** Horizontal gap between FAB right edge and right adjacent button left edge (negative means overlap) */
  rightGapPx: number;
  leftOverlapArea: number;
  rightOverlapArea: number;
  totalOverlapArea: number;
  hasOverlap: boolean;
  allSideButtonsMeetMinTouch: boolean;
  fabMeetsMinTouch: boolean;
}

export function computeRectOverlapArea(a: Rect2D, b: Rect2D): number {
  const overlapX = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const overlapY = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return overlapX * overlapY;
}

export function computeMobileDockLayout(
  input: MobileDockLayoutInput,
): MobileDockLayoutResult {
  const viewportWidth = input.viewportWidth;
  const viewportHeight = input.viewportHeight ?? 812;
  const safeAreaBottom = input.safeAreaBottom ?? 0;
  const dockInsetX = input.dockInsetX ?? MOBILE_DOCK_CONFIG.dockInsetX;
  const dockPaddingX = input.dockPaddingX ?? MOBILE_DOCK_CONFIG.dockPaddingX;
  const dockBorderWidth =
    input.dockBorderWidth ?? MOBILE_DOCK_CONFIG.dockBorderWidth;
  const dockMaxWidth = input.dockMaxWidth ?? MOBILE_DOCK_CONFIG.dockMaxWidth;
  const dockHeight = input.dockHeight ?? MOBILE_DOCK_CONFIG.dockHeight;
  const dockBottomOffset =
    input.dockBottomOffset ?? MOBILE_DOCK_CONFIG.dockBottomOffset;
  const centerColumnMinWidth =
    input.centerColumnMinWidth ?? MOBILE_DOCK_CONFIG.centerColumnMinWidth;
  const fabSize = input.fabSize ?? MOBILE_DOCK_CONFIG.fabSize;
  const fabTopOffset = input.fabTopOffset ?? MOBILE_DOCK_CONFIG.fabTopOffset;
  const sideButtonMinHeight =
    input.sideButtonMinHeight ?? MOBILE_DOCK_CONFIG.sideButtonMinHeight;
  const minTouchTarget =
    input.minTouchTarget ?? MOBILE_DOCK_CONFIG.minTouchTarget;

  const dockWidth = Math.max(
    0,
    Math.min(viewportWidth - dockInsetX * 2, dockMaxWidth),
  );
  const dockLeft = (viewportWidth - dockWidth) / 2;
  const dockBottom = viewportHeight - safeAreaBottom - dockBottomOffset;
  const dockTop = dockBottom - dockHeight;

  const dockRect: Rect2D = {
    left: dockLeft,
    top: dockTop,
    right: dockLeft + dockWidth,
    bottom: dockBottom,
    width: dockWidth,
    height: dockHeight,
  };

  const contentLeft = dockLeft + dockBorderWidth + dockPaddingX;
  const contentTop = dockTop + dockBorderWidth;
  const contentWidth = Math.max(
    0,
    dockWidth - dockBorderWidth * 2 - dockPaddingX * 2,
  );
  const contentHeight = Math.max(0, dockHeight - dockBorderWidth * 2);

  // Matches CSS Grid `repeat(3, minmax(0, 1fr)) minmax(centerColumnMinWidth, 1fr) repeat(3, minmax(0, 1fr))`
  const equalTrackWidth = contentWidth / 7;
  const centerColumnWidth =
    centerColumnMinWidth > 0 && equalTrackWidth < centerColumnMinWidth
      ? Math.min(centerColumnMinWidth, contentWidth)
      : equalTrackWidth;
  const sideColumnWidth = Math.max(0, (contentWidth - centerColumnWidth) / 6);

  const sideBtnHeight = Math.min(contentHeight, sideButtonMinHeight);
  const sideBtnTop = contentTop + (contentHeight - sideBtnHeight) / 2;

  const columns: DockColumnLayout[] = [];
  let cursorX = contentLeft;

  for (let i = 0; i < 7; i += 1) {
    const role: 'left' | 'fab' | 'right' =
      i < 3 ? 'left' : i === 3 ? 'fab' : 'right';
    const colWidth = role === 'fab' ? centerColumnWidth : sideColumnWidth;
    const left = cursorX;
    const right = left + colWidth;
    const centerX = left + colWidth / 2;

    const colRect: Rect2D = {
      left,
      top: contentTop,
      right,
      bottom: contentTop + contentHeight,
      width: colWidth,
      height: contentHeight,
    };

    const buttonRect: Rect2D =
      role === 'fab'
        ? {
            left: centerX - fabSize / 2,
            top: contentTop + fabTopOffset,
            right: centerX + fabSize / 2,
            bottom: contentTop + fabTopOffset + fabSize,
            width: fabSize,
            height: fabSize,
          }
        : {
            left,
            top: sideBtnTop,
            right,
            bottom: sideBtnTop + sideBtnHeight,
            width: colWidth,
            height: sideBtnHeight,
          };

    columns.push({
      index: i,
      role,
      centerX,
      width: colWidth,
      rect: colRect,
      buttonRect,
    });

    cursorX = right;
  }

  const fabRect = columns[3].buttonRect;
  const leftAdjacentRect = columns[2].buttonRect;
  const rightAdjacentRect = columns[4].buttonRect;

  const leftGapPx = fabRect.left - leftAdjacentRect.right;
  const rightGapPx = rightAdjacentRect.left - fabRect.right;

  const leftOverlapArea = computeRectOverlapArea(fabRect, leftAdjacentRect);
  const rightOverlapArea = computeRectOverlapArea(fabRect, rightAdjacentRect);
  const totalOverlapArea = leftOverlapArea + rightOverlapArea;

  return {
    viewportWidth,
    viewportHeight,
    dockRect,
    contentWidth,
    sideColumnWidth,
    centerColumnWidth,
    columns,
    fabRect,
    leftAdjacentRect,
    rightAdjacentRect,
    leftGapPx,
    rightGapPx,
    leftOverlapArea,
    rightOverlapArea,
    totalOverlapArea,
    hasOverlap: totalOverlapArea > 0,
    allSideButtonsMeetMinTouch:
      sideColumnWidth >= minTouchTarget && sideBtnHeight >= minTouchTarget,
    fabMeetsMinTouch: fabSize >= minTouchTarget,
  };
}

// ============================================================================
// Pure ToastStack vs DynamicIsland Viewport Clearance Geometry (P1-32b)
// ============================================================================

export const DESKTOP_LAYOUT_BREAKPOINT_PX = 1024; // Tailwind `lg:`

export interface ToastVsIslandLayoutInput {
  viewportWidth: number;
  viewportHeight: number;
  islandState?: 'idle' | 'active' | 'completed';
  toastHeight?: number;
  toastWidth?: number;
  safeAreaTop?: number;
  safeAreaBottom?: number;
  sidebarWidth?: number;
}

export interface ToastVsIslandLayoutResult {
  isDesktopLayout: boolean;
  toastAnchor: 'top-center' | 'bottom-right';
  toastRect: Rect2D;
  islandRect: Rect2D;
  overlapArea: number;
  hasOverlap: boolean;
  toastInsideViewport: boolean;
  islandInsideViewport: boolean;
}

export function computeToastVsIslandLayout(
  input: ToastVsIslandLayoutInput,
): ToastVsIslandLayoutResult {
  const { viewportWidth, viewportHeight } = input;
  const islandState = input.islandState ?? 'active';
  const safeAreaTop = input.safeAreaTop ?? 0;
  const safeAreaBottom = input.safeAreaBottom ?? 0;
  const isDesktopLayout = viewportWidth >= DESKTOP_LAYOUT_BREAKPOINT_PX;

  const islandWidth =
    islandState === 'idle'
      ? isDesktopLayout
        ? 128
        : 76
      : islandState === 'completed'
        ? viewportWidth >= 640
          ? 356
          : 332
        : viewportWidth >= 640
          ? 344
          : 312;
  const islandHeight =
    islandState === 'idle'
      ? isDesktopLayout
        ? 28
        : 20
      : islandState === 'completed'
        ? 60
        : 56;

  const isExpanded = islandState !== 'idle';

  // Matches globals.css `.mobile-floating-capsule` + DynamicIsland.tsx
  const sidebarOffset = isDesktopLayout ? (input.sidebarWidth ?? 240) : 0;
  const islandPaneWidth = Math.max(0, viewportWidth - sidebarOffset);
  const mobileDockWidth = Math.min(
    viewportWidth - MOBILE_DOCK_CONFIG.dockInsetX * 2,
    MOBILE_DOCK_CONFIG.dockMaxWidth,
  );
  const mobileDockRight = (viewportWidth + mobileDockWidth) / 2;
  const islandLeft =
    !isDesktopLayout && !isExpanded
      ? mobileDockRight - 28 - islandWidth
      : sidebarOffset + (islandPaneWidth - islandWidth) / 2;
  const islandBottomOffset = isDesktopLayout
    ? isExpanded
      ? 16
      : 8
    : isExpanded
      ? 104 + safeAreaBottom + 8 // --mobile-tabbar-height (104px) + safe-area + 8px
      : safeAreaBottom + 70; // Docked flush onto mobile dock upper-right shoulder (top y=722px, strictly below FAB crown y=721px)
  const islandBottom = viewportHeight - islandBottomOffset;
  const islandRect: Rect2D = {
    left: islandLeft,
    top: islandBottom - islandHeight,
    right: islandLeft + islandWidth,
    bottom: islandBottom,
    width: islandWidth,
    height: islandHeight,
  };

  // Matches ToastStack.tsx (`lg:` desktop bottom-right, `< lg` top-center)
  const toastWidth = Math.min(
    input.toastWidth ?? 360,
    viewportWidth - (isDesktopLayout ? 48 : 32),
  );
  const toastHeight = input.toastHeight ?? 56;

  let toastRect: Rect2D;
  if (isDesktopLayout) {
    // AppShell.tsx: `--desktop-capsule-offset: showFloatingCapsule ? '88px' : '48px'`
    const desktopCapsuleOffset = isExpanded ? 88 : 48;
    const toastBottom = viewportHeight - (24 + desktopCapsuleOffset);
    const toastRight = viewportWidth - 24;
    toastRect = {
      left: toastRight - toastWidth,
      top: toastBottom - toastHeight,
      right: toastRight,
      bottom: toastBottom,
      width: toastWidth,
      height: toastHeight,
    };
  } else {
    const toastTop = safeAreaTop + 16;
    const toastLeft = (viewportWidth - toastWidth) / 2;
    toastRect = {
      left: toastLeft,
      top: toastTop,
      right: toastLeft + toastWidth,
      bottom: toastTop + toastHeight,
      width: toastWidth,
      height: toastHeight,
    };
  }

  const overlapArea = computeRectOverlapArea(toastRect, islandRect);
  const inside = (r: Rect2D) =>
    r.left >= 0 && r.top >= 0 && r.right <= viewportWidth && r.bottom <= viewportHeight;

  return {
    isDesktopLayout,
    toastAnchor: isDesktopLayout ? 'bottom-right' : 'top-center',
    toastRect,
    islandRect,
    overlapArea,
    hasOverlap: overlapArea > 0,
    toastInsideViewport: inside(toastRect),
    islandInsideViewport: inside(islandRect),
  };
}
