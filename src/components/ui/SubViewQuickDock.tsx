'use client';

import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import type { BadgeTone } from '@/lib/v10-discoverability';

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
  default: 'bg-white/[0.08] text-[#c4cbe0]',
  alert: 'bg-[#ff5c5c]/20 text-[#ff9999]',
  amber: 'bg-[#ffb627]/18 text-[#ffd275]',
  mint: 'bg-[#2dd4a8]/18 text-[#74edd0]',
  muted: 'bg-white/[0.05] text-[#98a2be]',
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
      className={`tactile-well flex flex-wrap items-center gap-1.5 rounded-2xl px-3 py-2 sm:gap-1.5 sm:px-3 sm:py-1.5 ${className}`}
    >
      <span className="mr-0.5 shrink-0 text-[11px] font-bold text-[#9fa9c6]">
        {prefixLabel}
      </span>

      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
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
              className="group inline-flex min-h-[40px] max-w-full items-center gap-1.5 rounded-xl border border-white/[0.09] border-b-2 border-b-black/45 bg-[#1d2131] px-2.5 text-xs font-semibold text-[#e4e8f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-[background-color,border-color,transform] duration-150 ease-out active:translate-y-[1px] sm:min-h-[28px] sm:rounded-lg sm:px-2 sm:text-[11.5px] [@media(hover:hover)_and_(pointer:fine)]:hover:border-white/[0.18] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[#24293d]"
            >
              {item.icon && (
                <span aria-hidden="true" className="shrink-0">
                  {item.icon}
                </span>
              )}
              <span className="truncate font-bold text-[#f7f8fc]">
                {item.label}
              </span>
              {item.detail && (
                <span className="hidden max-w-[160px] truncate text-[11px] font-medium text-[#9fa9c6] min-[1420px]:inline">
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
                className="h-3 w-3 shrink-0 text-[#98a2be] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#ffc44d]"
              />
            </button>
          );
        })}
      </div>
    </nav>
  );
}
