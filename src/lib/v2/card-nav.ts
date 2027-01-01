// ============================================================================
// CardDetailSheet 关联跳转返回栈纯函数（Node-safe，无 React / DOM 依赖）
// ============================================================================

export const CARD_VISIT_MAX = 20;

export function pushCardVisit(
  stack: readonly string[],
  fromId: string | null | undefined,
  toId: string | null | undefined,
): string[] {
  const from = typeof fromId === 'string' ? fromId.trim() : '';
  const to = typeof toId === 'string' ? toId.trim() : '';
  if (!from || !to || from === to) {
    return [...stack];
  }
  if (stack.length > 0 && stack[stack.length - 1] === from) {
    return stack.length > CARD_VISIT_MAX ? stack.slice(stack.length - CARD_VISIT_MAX) : [...stack];
  }
  const next = [...stack, from];
  return next.length > CARD_VISIT_MAX ? next.slice(next.length - CARD_VISIT_MAX) : next;
}

export function popCardVisit(stack: readonly string[]): { id: string | null; stack: string[] } {
  if (stack.length === 0) {
    return { id: null, stack: [] };
  }
  return {
    id: stack[stack.length - 1] ?? null,
    stack: stack.slice(0, -1),
  };
}

export function backLinkLabel(title: string | null | undefined): string {
  const trimmed = typeof title === 'string' ? title.trim() : '';
  return trimmed ? `← 返回《${trimmed}》` : '← 返回上一张';
}

export function resolveNavigationFocusCardId(
  opts?: { cardId?: string } | null,
): string | null {
  const trimmed = typeof opts?.cardId === 'string' ? opts.cardId.trim() : '';
  return trimmed || null;
}
