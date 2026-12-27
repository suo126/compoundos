'use client';

import { memo, type CSSProperties } from 'react';
import { Check } from 'lucide-react';
import {
  V12_PASTEL_TONES,
  type PastelBentoTone,
  type PillarRingMetricSpec,
} from '@/lib/v12-pages';

export interface PillarMetricRingItem extends PillarRingMetricSpec {
  /** Click action (e.g. switch sub-tab or launch quick action) */
  onClick?: () => void;
  /** Optional external/internal link target */
  href?: string;
  /** Highlights ring corresponding to the active sub-tab */
  active?: boolean;
  /** Optional micro badge pill beside label on wide desktop */
  badge?: string | null;
}

interface PillarMetricStripProps {
  ariaLabel: string;
  items: readonly PillarMetricRingItem[];
  /** Page semantic tone used for light-mode active ring soft tint & matching hairline ring */
  tone?: PastelBentoTone;
  compact?: boolean;
  className?: string;
}

const RING_SIZE = 44;
const RING_RADIUS = 17.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * CompoundOS V12 4-Ring Interactive Metric Rhythm Strip
 * Mirrors TodayRingsAndWeekStrip on all 5 inner pages:
 * - Always 4-across even at 375px (zero wrap, zero horizontal overflow)
 * - Every ring is a >=44px touch-target button/link with tabular numerals & AA contrast
 */
export const PillarMetricStrip = memo(function PillarMetricStrip({
  ariaLabel,
  items,
  tone = 'indigo',
  compact = false,
  className = '',
}: PillarMetricStripProps) {
  const activeRingClass = V12_PASTEL_TONES[tone].ringActiveClass;

  return (
    <section
      aria-label={ariaLabel}
      className={`tactile-card grid grid-cols-4 gap-1 rounded-[20px] px-1.5 sm:gap-2 sm:px-2.5 wide:px-3 ${
        compact ? 'py-1' : 'py-1 wide:py-1.5'
      } ${className}`}
    >
      {items.map((item) => {
        const clampedPct = Math.max(0, Math.min(100, Math.round(item.percent)));
        const dashOffset = RING_CIRCUMFERENCE * (1 - clampedPct / 100);
        const ringInner = (
          <>
            <span className="relative flex h-[40px] w-[40px] shrink-0 items-center justify-center sm:h-[38px] sm:w-[38px] wide:h-[42px] wide:w-[42px]">
              <svg
                viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
                className="h-full w-full -rotate-90"
                aria-hidden="true"
              >
                <circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_RADIUS}
                  fill="none"
                  className="stroke-[var(--ring-track-light)] dark:stroke-[var(--ring-track-dark)]"
                  style={
                    {
                      '--ring-track-light': item.trackLightHex,
                      '--ring-track-dark': item.trackDarkCss,
                    } as CSSProperties
                  }
                  strokeWidth="4.2"
                />
                {clampedPct > 0 && (
                  <circle
                    cx={RING_SIZE / 2}
                    cy={RING_SIZE / 2}
                    r={RING_RADIUS}
                    fill="none"
                    stroke={item.strokeHex}
                    strokeWidth="4.2"
                    strokeLinecap="round"
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={dashOffset}
                    className="transition-[stroke-dashoffset] duration-500 ease-out motion-reduce:transition-none"
                  />
                )}
              </svg>
              <span className="absolute flex items-center justify-center font-mono text-[10px] font-extrabold leading-none tabular-nums text-ink wide:text-[10.5px]">
                {item.completed && item.centerText === '✓' ? (
                  <Check
                    className="h-3.5 w-3.5 stroke-[3]"
                    style={{ color: item.strokeHex }}
                  />
                ) : (
                  item.centerText
                )}
              </span>
            </span>

            <span className="flex min-w-0 flex-col items-center text-center sm:items-start sm:text-left">
              <span className="flex max-w-full items-center gap-1">
                <span className="truncate text-[10.5px] font-bold leading-tight text-ink sm:hidden">
                  {item.shortLabel}
                </span>
                <span className="hidden truncate text-[11.5px] font-bold leading-tight text-ink sm:inline wide:text-[12px]">
                  {item.label}
                </span>
                {item.badge && (
                  <span className="hidden rounded-full bg-[var(--surface-tint-badge)] px-1.5 py-0.5 font-mono text-[9.5px] font-bold leading-none tabular-nums text-ink-2 xl:inline">
                    {item.badge}
                  </span>
                )}
              </span>
              <span className="hidden max-w-full truncate font-mono text-[10px] font-medium tabular-nums text-ink-muted sm:inline wide:text-[10.5px]">
                {item.subText}
              </span>
            </span>
          </>
        );

        const sharedClass = `group flex min-h-[48px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 transition-[background-color,transform,box-shadow] duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D3E42]/55 dark:focus-visible:ring-[#ffb627]/70 sm:min-h-[44px] sm:flex-row sm:justify-start sm:gap-2 sm:px-2 sm:py-0.5 wide:min-h-[46px] wide:gap-2.5 wide:px-2.5 wide:py-1 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[var(--surface-tint-hover)] ${
          item.active ? activeRingClass : ''
        }`;

        if (item.href) {
          return (
            <a
              key={item.id}
              href={item.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={item.ariaLabel}
              className={sharedClass}
            >
              {ringInner}
            </a>
          );
        }

        return (
          <button
            key={item.id}
            type="button"
            onClick={item.onClick}
            aria-label={item.ariaLabel}
            aria-current={item.active ? 'true' : undefined}
            className={sharedClass}
          >
            {ringInner}
          </button>
        );
      })}
    </section>
  );
});
