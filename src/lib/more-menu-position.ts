// ============================================================================
// Pure Viewport-Clamped Positioning Helper for Portal-Mounted MoreMenu
// Zero React/DOM imports so it can be unit-tested directly in Node.
// ============================================================================

export interface TriggerRectLike {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

export interface MoreMenuPosition {
  top: number;
  left: number;
  maxWidth: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

export function computeMoreMenuPosition(params: {
  triggerRect: TriggerRectLike;
  menuWidth: number;
  menuHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  menuAlign: 'left' | 'right';
  gap?: number;
  edgePadding?: number;
}): MoreMenuPosition {
  const gap = params.gap ?? 6;
  const edgePadding = params.edgePadding ?? 8;
  const availableWidth = Math.max(1, params.viewportWidth - edgePadding * 2);
  const maxWidth = Math.floor(availableWidth);
  const safeMenuWidth = Math.min(Math.max(160, params.menuWidth), availableWidth);
  const safeMenuHeight = Math.max(48, params.menuHeight);

  const desiredLeft =
    params.menuAlign === 'left'
      ? params.triggerRect.left
      : params.triggerRect.right - safeMenuWidth;

  const maxLeft = Math.max(
    edgePadding,
    Math.floor(params.viewportWidth - safeMenuWidth - edgePadding),
  );
  const left = Math.max(edgePadding, Math.min(Math.round(desiredLeft), maxLeft));

  const spaceBelow = params.viewportHeight - params.triggerRect.bottom - gap - edgePadding;
  const spaceAbove = params.triggerRect.top - gap - edgePadding;

  if (safeMenuHeight <= spaceBelow || spaceBelow >= spaceAbove) {
    const maxHeight = Math.max(120, Math.floor(spaceBelow));
    const top = Math.round(
      Math.max(edgePadding, Math.min(params.triggerRect.bottom + gap, params.viewportHeight - edgePadding - 48)),
    );
    return { top, left, maxWidth, maxHeight, placement: 'bottom' };
  }

  const maxHeight = Math.max(120, Math.floor(spaceAbove));
  const renderedHeight = Math.min(safeMenuHeight, maxHeight);
  const top = Math.round(Math.max(edgePadding, params.triggerRect.top - gap - renderedHeight));
  return { top, left, maxWidth, maxHeight, placement: 'top' };
}
