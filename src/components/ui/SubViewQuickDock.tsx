'use client';

import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import type { BadgeTone } from '@/lib/pillar-badges';

export interface QuickDockChip {
  id: string;
  label: string;
  detail?: string;
  badge?: string | number | null;
  badgeTone?: BadgeTone;
  icon?: ReactNode;
  onClick: () => void;
}

interface SubViewQuickDockProps {
  /** Short leading prefix, e.g. "本栏还有" */
  prefixLabel?: string;
  items: readonly QuickDockChip[];
  ariaLabel: string;
  className?: string;
}

const CHIP_BADGE_CLASSES: Record<BadgeTone, string> = {
  default: 'bg-[var(--surface-tint-badge)] text-ink-2',
  alert: 'bg-coral-accent/18 text-coral-ink',
  amber: 'bg-amber-accent/18 text-amber-ink',
  mint: 'bg-mint-accent/18 text-mint-ink',
  muted: 'bg-[var(--surface-tint-soft)] text-ink-muted',
};

/**
 * Compact 1-glance discovery strip ("本栏还有：…(n)") placed on default sub-views.
 * Keeps primary focus clean (<= 1 screen desktop) while making sibling sub-tabs &
 * hidden counts 1-click reachable without scrolling back up.
 */
export function SubViewQuickDock({
  prefixLabel = '本栏还有',
  items,
  ariaLabel,
  className = '',
}: SubViewQuickDockProps) {
  if (items.length === 0) return null;

  return (
    <nav
      aria-label={ariaLabel}
      className={`tactile-well flex flex-wrap items-center gap-2 rounded-2xl p-1.5 sm:px-3 sm:py-1.5 wide:py-2 ${className}`}
    >
      <span className="shrink-0 text-[11px] font-semibold text-ink-muted">
        {prefixLabel}
      </span>

      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {items.map((item) => {
          const hasBadge =
            item.badge !== undefined &&
            item.badge !== null &&
            item.badge !== '';
          const badgeClass =
            CHIP_BADGE_CLASSES[item.badgeTone ?? 'default'];

          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              title={item.detail ? `${item.label} · ${item.detail}` : item.label}
              className="group inline-flex min-h-[40px] max-w-full items-center gap-1.5 rounded-lg bg-surface px-3 text-xs font-semibold text-ink shadow-[0_1px_2px_rgba(29,62,66,0.06)] transition-[background-color,box-shadow,transform] duration-150 ease-out active:scale-[0.98] dark:bg-surface/90 dark:text-ink dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] sm:min-h-[28px] sm:px-2.5 sm:text-[11.5px] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-surface-hover [@media(hover:hover)_and_(pointer:fine)]:hover:shadow-[0_2px_6px_rgba(29,62,66,0.1)]"
            >
              {item.icon && (
                <span aria-hidden="true" className="shrink-0">
                  {item.icon}
                </span>
              )}
              <span className="truncate font-bold text-ink">
                {item.label}
              </span>
              {item.detail && (
                <span className="hidden max-w-[160px] truncate text-[11px] font-medium text-ink-muted min-[1420px]:inline">
                  {item.detail}
                </span>
              )}
              {hasBadge && (
                <span
                  className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-extrabold leading-none tabular-nums ${badgeClass}`}
                >
                  {item.badge}
                </span>
              )}
              <ArrowRight
                aria-hidden="true"
                className="h-3 w-3 shrink-0 text-ink-muted transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-amber-ink"
              />
            </button>
          );
        })}
      </div>
    </nav>
  );
}
