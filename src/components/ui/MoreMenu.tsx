'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';
import {
  computeMoreMenuPosition,
  type MoreMenuPosition,
} from '@/lib/more-menu-position';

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

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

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
  const [position, setPosition] = useState<MoreMenuPosition | null>(null);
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

  const syncMenuPosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl || typeof window === 'undefined') return;
    const triggerRect = triggerEl.getBoundingClientRect();
    const menuEl = menuRef.current;
    const viewportWidth = Math.min(
      window.innerWidth,
      document.documentElement.clientWidth || window.innerWidth,
    );
    const menuWidth = menuEl?.offsetWidth || 216;
    const menuHeight = menuEl?.offsetHeight || Math.min(320, items.length * 42 + 12);
    const next = computeMoreMenuPosition({
      triggerRect,
      menuWidth,
      menuHeight,
      viewportWidth,
      viewportHeight: window.innerHeight,
      menuAlign,
    });
    setPosition((prev) =>
      prev &&
      prev.top === next.top &&
      prev.left === next.left &&
      prev.maxWidth === next.maxWidth &&
      prev.maxHeight === next.maxHeight &&
      prev.placement === next.placement
        ? prev
        : next,
    );
  }, [items.length, menuAlign]);

  useIsomorphicLayoutEffect(() => {
    if (!open) return;
    syncMenuPosition();
  }, [open, syncMenuPosition]);

  useEffect(() => {
    if (!open) return;

    const focusIntent = focusTargetOnOpenRef.current;
    focusTargetOnOpenRef.current = null;
    const rafId = window.requestAnimationFrame(() => {
      syncMenuPosition();
      const enabled = getEnabledMenuItems();
      if (enabled.length === 0) return;
      if (focusIntent === 'last') {
        enabled[enabled.length - 1]?.focus();
      } else if (focusIntent === 'first') {
        enabled[0]?.focus();
      }
    });

    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      const insideTrigger = Boolean(rootRef.current?.contains(target));
      const insideMenu = Boolean(menuRef.current?.contains(target));
      if (!insideTrigger && !insideMenu) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'Tab') {
        setOpen(false);
      }
    };
    const onViewportChange = () => {
      syncMenuPosition();
    };

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, syncMenuPosition]);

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

  const menuPanel = open ? (
    <div
      ref={menuRef}
      role="menu"
      aria-label={ariaLabel}
      data-v13-fold="open"
      data-menu-placement={position?.placement ?? 'bottom'}
      onKeyDown={handleMenuKeyDown}
      style={
        position
          ? {
              top: `${position.top}px`,
              left: `${position.left}px`,
              maxWidth: `${position.maxWidth}px`,
              maxHeight: `${position.maxHeight}px`,
            }
          : { top: '-9999px', left: '-9999px' }
      }
      className={`surface-elevated v13-spatial-fold overscroll-contain fixed z-[70] min-w-[216px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-2xl p-1.5 text-ink ${
        menuAlign === 'left'
          ? 'v13-spatial-fold-left'
          : 'v13-spatial-fold-right'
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
  ) : null;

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
            ? 'v13-jelly inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl bg-white/15 px-2.5 text-xs font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_4px_12px_-6px_rgba(0,0,0,0.35)] sm:h-9 sm:min-h-[36px] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/24'
            : 'v13-tonal-btn v13-jelly inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-xl px-2.5 text-xs font-semibold text-ink-2 hover:text-ink sm:h-9 sm:min-h-[36px]'
        }
      >
        <MoreHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">{label}</span>
        {triggerCount !== null && triggerCount > 0 && (
          <span
            className={
              variant === 'hero'
                ? 'rounded-full bg-black/25 px-1.5 py-0.5 font-mono text-[10px] font-extrabold leading-none tabular-nums text-white'
                : 'rounded-full bg-[var(--surface-tint-badge)] px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums text-ink-2'
            }
          >
            {triggerCount}
          </span>
        )}
      </button>

      {menuPanel && typeof document !== 'undefined'
        ? createPortal(menuPanel, document.body)
        : null}
    </div>
  );
}
