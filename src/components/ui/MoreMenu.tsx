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
  badge?: string | number | null;
  badgeTone?: 'default' | 'amber' | 'mint' | 'alert';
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
  /** Optional override for count pill shown on trigger; defaults to items.length */
  badgeCount?: number | null;
  /** Visual variant: 'default' for light/dark cards, 'hero' for dark editorial Hero banners */
  variant?: 'default' | 'hero';
  /** Dropdown horizontal anchor relative to trigger */
  menuAlign?: 'right' | 'left';
  className?: string;
}

const MENU_BADGE_CLASSES: Record<
  NonNullable<MoreMenuItem['badgeTone']>,
  string
> = {
  default: 'bg-[var(--surface-tint-badge)] text-ink-2',
  amber: 'bg-amber-accent/18 text-amber-ink',
  mint: 'bg-mint-accent/18 text-mint-ink',
  alert: 'bg-coral-accent/18 text-coral-ink',
};

export function MoreMenu({
  items,
  ariaLabel = '更多操作',
  label = '更多',
  badgeCount,
  variant = 'default',
  menuAlign = 'right',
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
  const triggerCount =
    badgeCount === undefined ? (items.length > 1 ? items.length : null) : badgeCount;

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
        className={
          variant === 'hero'
            ? 'inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-white/24 bg-white/14 px-2.5 text-xs font-bold text-white transition-[background-color,border-color,transform] duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 sm:h-9 sm:min-h-[36px] [@media(hover:hover)_and_(pointer:fine)]:hover:border-white/40 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/22'
            : 'btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs font-semibold text-ink-2 hover:text-ink sm:h-9 sm:min-h-[36px]'
        }
      >
        <MoreHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">{label}</span>
        {triggerCount !== null && triggerCount > 0 && (
          <span
            className={
              variant === 'hero'
                ? 'rounded-full bg-white/20 px-1.5 py-0.5 font-mono text-[10px] font-extrabold leading-none tabular-nums text-white'
                : 'rounded-full bg-[var(--surface-tint-badge)] px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums text-ink-2'
            }
          >
            {triggerCount}
          </span>
        )}
      </button>

      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={ariaLabel}
          onKeyDown={handleMenuKeyDown}
          className={`surface-elevated animate-toast-enter overscroll-contain absolute top-[calc(100%+6px)] z-50 min-w-[216px] rounded-2xl p-1.5 text-ink ${
            menuAlign === 'left'
              ? 'left-0 origin-top-left'
              : 'right-0 origin-top-right'
          }`}
        >
          {items.map((item) => {
            const toneClass =
              item.tone === 'amber'
                ? 'text-amber-ink hover:bg-amber-accent/14'
                : item.tone === 'danger'
                  ? 'text-coral-ink hover:bg-coral-accent/14'
                  : 'text-ink hover:bg-[var(--surface-tint-hover)]';
            const hasItemBadge =
              item.badge !== undefined &&
              item.badge !== null &&
              item.badge !== '';
            const itemBadgeClass =
              MENU_BADGE_CLASSES[item.badgeTone ?? 'default'];

            if (item.href) {
              return (
                <a
                  key={item.id}
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg px-2.5 text-xs font-semibold transition-colors ${toneClass}`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {item.icon && (
                      <span className="shrink-0" aria-hidden="true">
                        {item.icon}
                      </span>
                    )}
                    <span className="truncate">{item.label}</span>
                  </span>
                  {hasItemBadge && (
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${itemBadgeClass}`}
                    >
                      {item.badge}
                    </span>
                  )}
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
                className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg px-2.5 text-left text-xs font-semibold transition-colors disabled:opacity-45 ${toneClass}`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {item.icon && (
                    <span className="shrink-0" aria-hidden="true">
                      {item.icon}
                    </span>
                  )}
                  <span className="truncate">{item.label}</span>
                </span>
                {hasItemBadge && (
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${itemBadgeClass}`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
