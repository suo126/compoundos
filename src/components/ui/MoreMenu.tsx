'use client';

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { MoreHorizontal } from 'lucide-react';

export interface MoreMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  tone?: 'default' | 'amber' | 'danger';
}

interface MoreMenuProps {
  items: readonly MoreMenuItem[];
  ariaLabel?: string;
  label?: string;
  className?: string;
}

export function MoreMenu({
  items,
  ariaLabel = '更多操作',
  label = '更多',
  className = '',
}: MoreMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const focusTargetOnOpenRef = useRef<'first' | 'last' | null>(null);

  const getEnabledMenuItems = (): HTMLElement[] => {
    if (!menuRef.current) return [];
    return Array.from(
      menuRef.current.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled])',
      ),
    );
  };

  useEffect(() => {
    if (!open) return;

    const focusIntent = focusTargetOnOpenRef.current;
    focusTargetOnOpenRef.current = null;
    const rafId = window.requestAnimationFrame(() => {
      const enabled = getEnabledMenuItems();
      if (enabled.length === 0) return;
      if (focusIntent === 'last') {
        enabled[enabled.length - 1]?.focus();
      } else if (focusIntent === 'first') {
        enabled[0]?.focus();
      }
    });

    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'Tab') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  function handleTriggerKeyDown(e: ReactKeyboardEvent<HTMLButtonElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusTargetOnOpenRef.current = 'first';
      setOpen(true);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusTargetOnOpenRef.current = 'last';
      setOpen(true);
    }
  }

  function handleMenuKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    const enabled = getEnabledMenuItems();
    if (enabled.length === 0) return;
    const currentIdx = enabled.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const next = currentIdx < 0 ? 0 : (currentIdx + 1) % enabled.length;
      enabled[next]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const next =
        currentIdx < 0
          ? enabled.length - 1
          : (currentIdx - 1 + enabled.length) % enabled.length;
      enabled[next]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      enabled[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      enabled[enabled.length - 1]?.focus();
    }
  }

  if (items.length === 0) return null;

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={ariaLabel}
        onClick={() => {
          focusTargetOnOpenRef.current = open ? null : 'first';
          setOpen((v) => !v);
        }}
        onKeyDown={handleTriggerKeyDown}
        className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs font-semibold text-[#c4cbe0] hover:text-[#f7f8fc] sm:h-9 sm:min-h-[36px]"
      >
        <MoreHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">{label}</span>
      </button>

      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={ariaLabel}
          onKeyDown={handleMenuKeyDown}
          className="surface-elevated origin-top-right animate-toast-enter absolute right-0 top-[calc(100%+6px)] z-50 min-w-[188px] rounded-xl p-1.5"
        >
          {items.map((item) => {
            const toneClass =
              item.tone === 'amber'
                ? 'text-[#ffd275] hover:bg-[#ffb627]/14'
                : item.tone === 'danger'
                  ? 'text-[#ff9494] hover:bg-[#ff5c5c]/14'
                  : 'text-[#e4e8f5] hover:bg-white/[0.07]';

            if (item.href) {
              return (
                <a
                  key={item.id}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className={`flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 text-xs font-semibold transition-colors ${toneClass}`}
                >
                  {item.icon && (
                    <span className="shrink-0" aria-hidden="true">
                      {item.icon}
                    </span>
                  )}
                  <span className="truncate">{item.label}</span>
                </a>
              );
            }

            return (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onClick?.();
                }}
                className={`flex min-h-[40px] w-full items-center gap-2 rounded-lg px-2.5 text-left text-xs font-semibold transition-colors disabled:opacity-45 ${toneClass}`}
              >
                {item.icon && (
                  <span className="shrink-0" aria-hidden="true">
                    {item.icon}
                  </span>
                )}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
