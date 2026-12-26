'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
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

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (items.length === 0) return null;

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={ariaLabel}
        onClick={() => setOpen((v) => !v)}
        className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs font-semibold text-[#c4cbe0] hover:text-[#f7f8fc] sm:h-9 sm:min-h-[36px]"
      >
        <MoreHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">{label}</span>
      </button>

      {open && (
        <div
          role="menu"
          aria-label={ariaLabel}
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
