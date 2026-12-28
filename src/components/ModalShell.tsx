'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { globalModalStack } from '@/lib/modal-stack';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  closeDisabled?: boolean;
  /** 可选 Esc 拦截器（返回 true 时阻止关闭整个弹窗，例如先关闭内层删除确认框） */
  onEscapeIntercept?: () => boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  backdropClassName?: string;
  panelClassName?: string;
  children: ReactNode;
}

/**
 * 统一无障碍弹窗壳：
 * - 模块级 modalStack + 引用计数滚动锁：支持多弹窗叠放，绝不因乱序/并发关闭永久锁死滚动
 * - 仅栈顶弹窗响应 Esc 与 Tab Focus Trap，按 1 次 Esc 只关闭最顶层弹窗（忽略 IME isComposing）
 * - 关闭后自动还原焦点到触发元素
 */
export function ModalShell({
  open,
  onClose,
  closeDisabled = false,
  onEscapeIntercept,
  ariaLabel,
  ariaLabelledBy,
  backdropClassName = 'fixed inset-0 z-50 flex items-end justify-center bg-[var(--modal-backdrop)] backdrop-blur-[2px] p-0 sm:items-center sm:p-4',
  panelClassName = 'surface-elevated flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-[22px]',
  children,
}: ModalShellProps) {
  const modalId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const closeDisabledRef = useRef(closeDisabled);
  const onEscapeInterceptRef = useRef(onEscapeIntercept);

  useEffect(() => {
    onCloseRef.current = onClose;
    closeDisabledRef.current = closeDisabled;
    onEscapeInterceptRef.current = onEscapeIntercept;
  }, [onClose, closeDisabled, onEscapeIntercept]);

  useEffect(() => {
    if (!open) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    globalModalStack.push(modalId, document);

    const rafId = window.requestAnimationFrame(() => {
      if (!globalModalStack.isTop(modalId)) return;
      const panel = panelRef.current;
      if (!panel) return;
      if (panel.contains(document.activeElement)) return;
      const focusables = panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      const first = focusables[0];
      if (first) {
        first.focus({ preventScroll: true });
      } else {
        panel.focus({ preventScroll: true });
      }
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      // 仅栈顶弹窗处理键盘事件，防止按 1 次 Esc 连杀底层表单弹窗
      if (!globalModalStack.isTop(modalId)) return;

      // 忽略中文/日文输入法组字期间的按键（防止按 Esc 取消拼音候选直接关闭整个弹窗）
      if (e.isComposing || e.keyCode === 229) return;

      if (e.key === 'Escape') {
        if (closeDisabledRef.current) return;
        e.preventDefault();
        e.stopPropagation();
        if (onEscapeInterceptRef.current?.()) {
          return;
        }
        onCloseRef.current();
        return;
      }

      if (e.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = Array.from(
        panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);

      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }

      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!active || active === first || !panel.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !panel.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', handleKeyDown);
      globalModalStack.remove(modalId, document);
      const prev = previousFocusRef.current;
      if (prev && prev.isConnected) {
        prev.focus({ preventScroll: true });
      }
    };
  }, [open, modalId]);

  if (!open) return null;

  return (
    <div
      className={`${backdropClassName} overscroll-contain`}
      onClick={(e) => {
        if (
          e.target === e.currentTarget &&
          !closeDisabled &&
          globalModalStack.isTop(modalId)
        ) {
          onClose();
        }
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        data-v13-fold="open"
        tabIndex={-1}
        className={`v13-spatial-fold v13-spatial-fold-modal ${panelClassName}`}
      >
        {children}
      </div>
    </div>
  );
}
