'use client';

import { memo, type CSSProperties } from 'react';
import { Check } from 'lucide-react';
import {
  V12_PASTEL_TONES,
  type PastelBentoTone,
  type PillarRingMetricSpec,
} from '@/lib/page-registry';
import { MetricIcon } from '@/components/motion/MetricIcons';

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

interface RingIconTone {
  lightFg: string;
  darkFg: string;
  lightBg: string;
  darkBg: string;
  lightRing: string;
  darkRing: string;
}

const RING_ICON_TONES: Record<string, RingIconTone> = {
  '#5E8BB5': {
    lightFg: '#234E78',
    darkFg: '#9BD0FF',
    lightBg: '#E3EEF8',
    darkBg: 'rgba(94, 139, 181, 0.24)',
    lightRing: 'rgba(40, 84, 125, 0.16)',
    darkRing: 'rgba(155, 208, 255, 0.22)',
  },
  '#4B8B73': {
    lightFg: '#1E5540',
    darkFg: '#7BF2D5',
    lightBg: '#E2F0EA',
    darkBg: 'rgba(75, 139, 115, 0.26)',
    lightRing: 'rgba(35, 90, 69, 0.16)',
    darkRing: 'rgba(123, 242, 213, 0.22)',
  },
  '#E6A94D': {
    lightFg: '#7D4D05',
    darkFg: '#FFD67A',
    lightBg: '#FAF0DC',
    darkBg: 'rgba(230, 169, 77, 0.22)',
    lightRing: 'rgba(125, 77, 5, 0.18)',
    darkRing: 'rgba(255, 214, 122, 0.24)',
  },
  '#E07A5F': {
    lightFg: '#96351C',
    darkFg: '#FFB09B',
    lightBg: '#FBEAE5',
    darkBg: 'rgba(224, 122, 95, 0.24)',
    lightRing: 'rgba(150, 53, 28, 0.16)',
    darkRing: 'rgba(255, 176, 155, 0.22)',
  },
};

function resolveRingIconTone(strokeHex: string): RingIconTone {
  return (
    RING_ICON_TONES[strokeHex.toUpperCase()] ?? {
      lightFg: strokeHex,
      darkFg: strokeHex,
      lightBg: `${strokeHex}22`,
      darkBg: `${strokeHex}2C`,
      lightRing: `${strokeHex}33`,
      darkRing: `${strokeHex}40`,
    }
  );
}

/**
 * CompoundOS V13 4-Ring Interactive Metric Rhythm Strip
 * - Compact numeric readout inside each ring + crisp 19–21px dedicated handcrafted SVG badge (AA >= 6:1)
 * - Always 4-across even at 375px (zero wrap, zero horizontal overflow)
 * - Sub-readout text hides cleanly at <=1280px (shown on wide >1360px & via tooltip/aria-label)
 * - Every ring is a >=44px touch-target button/link with elastic jelly spring & AA contrast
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
      className={`tactile-card grid grid-cols-4 gap-1 rounded-[20px] px-1.5 sm:gap-1.5 sm:px-2.5 wide:gap-2 wide:px-3 ${
        compact ? 'py-1' : 'py-1 wide:py-1.5'
      } ${className}`}
    >
      {items.map((item) => {
        const clampedPct = Math.max(0, Math.min(100, Math.round(item.percent)));
        const dashOffset = RING_CIRCUMFERENCE * (1 - clampedPct / 100);
        const iconTone = resolveRingIconTone(item.strokeHex);
        const iconPillStyle = {
          '--metric-icon-fg-light': iconTone.lightFg,
          '--metric-icon-fg-dark': iconTone.darkFg,
          '--metric-icon-bg-light': iconTone.lightBg,
          '--metric-icon-bg-dark': iconTone.darkBg,
          '--metric-icon-ring-light': iconTone.lightRing,
          '--metric-icon-ring-dark': iconTone.darkRing,
        } as CSSProperties;

        const ringInner = (
          <>
            <span className="relative flex h-[38px] w-[38px] shrink-0 items-center justify-center sm:h-[38px] sm:w-[38px] wide:h-[42px] wide:w-[42px]">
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

            {/* Dedicated Semantic SVG Icon + Minimal Label */}
            <span className="flex min-w-0 flex-col items-center text-center sm:items-start sm:text-left">
              <span className="flex max-w-full items-center gap-0.5 sm:gap-1.5">
                <span
                  aria-hidden="true"
                  data-v13-ring-icon={item.icon}
                  style={iconPillStyle}
                  className="inline-flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-[6px] bg-[var(--metric-icon-bg-light)] text-[var(--metric-icon-fg-light)] ring-1 ring-inset ring-[var(--metric-icon-ring-light)] dark:bg-[var(--metric-icon-bg-dark)] dark:text-[var(--metric-icon-fg-dark)] dark:ring-[var(--metric-icon-ring-dark)] sm:h-[21px] sm:w-[21px] sm:rounded-[7px]"
                >
                  <MetricIcon
                    name={item.icon}
                    className="h-[13.5px] w-[13.5px] sm:h-[15.5px] sm:w-[15.5px]"
                  />
                </span>
                <span className="truncate text-[10px] font-bold leading-tight text-ink sm:hidden">
                  {item.shortLabel}
                </span>
                <span className="hidden truncate text-[11.5px] font-bold leading-tight text-ink sm:inline wide:text-[12px]">
                  {item.label}
                </span>
                {item.badge && (
                  <span className="hidden rounded-full bg-[var(--surface-tint-badge)] px-1.5 py-0.5 font-mono text-[9.5px] font-bold leading-none tabular-nums text-ink-2 wide:inline">
                    {item.badge}
                  </span>
                )}
              </span>
              {/* Hidden at <=1280px for calm breathing room; visible on wide (>=1361px) & in title/aria-label */}
              <span className="hidden max-w-full truncate pl-0.5 font-mono text-[10px] font-medium tabular-nums text-ink-muted wide:inline wide:text-[10.5px]">
                {item.subText}
              </span>
            </span>
          </>
        );

        const sharedClass = `v13-jelly group flex min-h-[48px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-teal/55 dark:focus-visible:ring-amber-accent/70 sm:min-h-[44px] sm:flex-row sm:justify-start sm:gap-2 sm:px-2 sm:py-0.5 wide:min-h-[46px] wide:gap-2.5 wide:px-2.5 wide:py-1 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[var(--surface-tint-hover)] ${
          item.active ? activeRingClass : ''
        }`;

        const tooltip = `${item.label} · ${item.subText}`;

        if (item.href) {
          return (
            <a
              key={item.id}
              href={item.href}
              target="_blank"
              rel="noopener noreferrer"
              title={tooltip}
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
            title={tooltip}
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
