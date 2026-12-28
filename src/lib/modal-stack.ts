// ============================================================================
// Module-Level Modal Stack & Reference-Counted Scroll Lock Manager (P1-02)
// Pure TypeScript module (zero React/DOM global assumptions) for Node testing.
// ============================================================================

export interface DocumentOverflowLike {
  body: { style: { overflow: string } };
  documentElement: { style: { overflow: string } };
}

export interface ModalStackController {
  push: (id: string, doc?: DocumentOverflowLike | null) => number;
  remove: (id: string, doc?: DocumentOverflowLike | null) => number;
  isTop: (id: string) => boolean;
  size: () => number;
  topId: () => string | null;
  reset: () => void;
}

export function createModalStackController(): ModalStackController {
  const stack: string[] = [];
  let savedOverflow: { body: string; html: string } | null = null;

  return {
    push(id: string, doc?: DocumentOverflowLike | null): number {
      const existingIdx = stack.indexOf(id);
      if (existingIdx !== -1) {
        stack.splice(existingIdx, 1);
      } else if (stack.length === 0 && doc) {
        savedOverflow = {
          body: doc.body.style.overflow,
          html: doc.documentElement.style.overflow,
        };
        doc.body.style.overflow = 'hidden';
        doc.documentElement.style.overflow = 'hidden';
      }
      stack.push(id);
      return stack.length;
    },

    remove(id: string, doc?: DocumentOverflowLike | null): number {
      const idx = stack.indexOf(id);
      if (idx === -1) {
        return stack.length;
      }
      stack.splice(idx, 1);
      if (stack.length === 0 && savedOverflow !== null) {
        if (doc) {
          doc.body.style.overflow = savedOverflow.body;
          doc.documentElement.style.overflow = savedOverflow.html;
        }
        savedOverflow = null;
      }
      return stack.length;
    },

    isTop(id: string): boolean {
      return stack.length > 0 && stack[stack.length - 1] === id;
    },

    size(): number {
      return stack.length;
    },

    topId(): string | null {
      return stack.length > 0 ? stack[stack.length - 1]! : null;
    },

    reset(): void {
      stack.length = 0;
      savedOverflow = null;
    },
  };
}

export const globalModalStack = createModalStackController();
