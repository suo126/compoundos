// ============================================================================
// 复习快捷键与输出提交快捷键纯函数（Node-safe，无 React / DOM 依赖）
// ============================================================================

export type ReviewKeyAction = 'reveal' | 'reveal-skip' | 'forgot' | 'hard' | 'remembered' | null;

export interface ReviewKeyContext {
  key: string;
  revealed: boolean;
  hasAnswer: boolean;
  editable: boolean;
  onControl: boolean;
  dialogOpen: boolean;
  ctrlOrMeta: boolean;
  alt: boolean;
}

export function resolveReviewKey(ctx: ReviewKeyContext): ReviewKeyAction {
  if (ctx.dialogOpen || ctx.alt) return null;

  if (!ctx.revealed) {
    if (ctx.ctrlOrMeta) {
      if (ctx.key === 'Enter') {
        return ctx.hasAnswer ? 'reveal' : 'reveal-skip';
      }
      return null;
    }
    if (ctx.key === ' ' || ctx.key === 'Spacebar' || ctx.key === 'Enter') {
      if (ctx.editable || ctx.onControl) return null;
      return ctx.hasAnswer ? 'reveal' : 'reveal-skip';
    }
    return null;
  }

  if (ctx.ctrlOrMeta) return null;
  if (ctx.key === '1') return 'forgot';
  if (ctx.key === '2') return 'hard';
  if (ctx.key === '3') return 'remembered';
  return null;
}

export function resolveOutputSubmitKey(ctx: {
  key: string;
  ctrlOrMeta: boolean;
  isComposing?: boolean;
}): boolean {
  return ctx.key === 'Enter' && ctx.ctrlOrMeta && !ctx.isComposing;
}
