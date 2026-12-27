'use client';

import { memo, type CSSProperties, type ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { BadgeTone } from '@/lib/v10-discoverability';
import { V12_PASTEL_TONES, type PastelBentoTone } from '@/lib/v12-pages';

// ============================================================================
// Seamless 3D WebP Icon Thumbnail (Zero-Border Pastel Blend in Light, Studio Tile in Dark)
// ============================================================================

interface V12IconThumbProps {
  src: string;
  tone: PastelBentoTone;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const THUMB_SIZE_MAP = {
  sm: { box: 'h-11 w-11 sm:h-12 sm:w-12 rounded-[12px]', px: 48 },
  md: { box: 'h-11 w-11 sm:h-[58px] sm:w-[58px] rounded-[13px]', px: 58 },
  lg: { box: 'h-16 w-16 sm:h-[70px] sm:w-[70px] rounded-[16px]', px: 70 },
} as const;

export const V12IconThumb = memo(function V12IconThumb({
  src,
  tone,
  size = 'md',
  className = '',
}: V12IconThumbProps) {
  const toneSpec = V12_PASTEL_TONES[tone];
  const dim = THUMB_SIZE_MAP[size];

  return (
    <span
      aria-hidden="true"
      style={
        {
          '--bento-feather': toneSpec.iconWellLightBgHex,
        } as CSSProperties
      }
      className={`relative inline-flex shrink-0 overflow-hidden ring-0 dark:ring-1 dark:ring-inset dark:ring-white/[0.14] dark:shadow-[0_4px_12px_rgba(0,0,0,0.42)] ${toneSpec.iconWellClass} ${dim.box} ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        width={dim.px}
        height={dim.px}
        loading="eager"
        decoding="async"
        className="h-full w-full scale-[1.06] select-none object-cover dark:brightness-[0.86] dark:contrast-[1.05] dark:saturate-[1.08]"
      />
      {/* Light-mode zero-seam edge melt into matching pastel card surface; soft studio vignette in dark mode */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_10px_5px_var(--bento-feather)] dark:shadow-[inset_0_0_10px_3px_rgba(16,22,34,0.34)]"
      />
    </span>
  );
});

// ============================================================================
// Pastel 3D Illustration Bento Card
// ============================================================================

export interface BentoCardProps {
  id: string;
  title: string;
  subtitle: string;
  badge?: string | number | null;
  badgeTone?: BadgeTone;
  tone: PastelBentoTone;
  iconSrc: string;
  actionLabel?: string;
  onClick?: () => void;
  href?: string;
  compact?: boolean;
  ariaLabel?: string;
  className?: string;
}

const BENTO_BADGE_CLASSES: Record<BadgeTone, string> = {
  default:
    'border-[#1D3E42]/14 bg-white/85 text-[#2C3E40] dark:border-white/[0.12] dark:bg-white/[0.09] dark:text-[#dce3f5]',
  amber:
    'border-[#C98E2E]/35 bg-white/88 text-[#734B0B] dark:border-[#ffb627]/32 dark:bg-[#ffb627]/16 dark:text-[#ffd57e]',
  mint: 'border-[#4B8B73]/35 bg-white/88 text-[#235A45] dark:border-[#2dd4a8]/32 dark:bg-[#2dd4a8]/16 dark:text-[#7bf2d5]',
  alert:
    'border-[#C96045]/35 bg-white/88 text-[#983921] dark:border-[#E07A5F]/36 dark:bg-[#E07A5F]/18 dark:text-[#ffb5a0]',
  muted:
    'border-[#1D3E42]/12 bg-white/80 text-[#475859] dark:border-white/[0.10] dark:bg-white/[0.07] dark:text-[#b8c2dc]',
};

export const BentoCard = memo(function BentoCard({
  title,
  subtitle,
  badge,
  badgeTone = 'default',
  tone,
  iconSrc,
  actionLabel = '进入',
  onClick,
  href,
  compact = false,
  ariaLabel,
  className = '',
}: BentoCardProps) {
  const toneSpec = V12_PASTEL_TONES[tone];
  const hasBadge =
    badge !== undefined && badge !== null && badge !== '';
  const badgeClass = BENTO_BADGE_CLASSES[badgeTone];

  const cardInner = (
    <div className="flex h-full w-full items-center justify-between gap-2 sm:gap-2.5">
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-1 self-stretch sm:gap-1.5">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5">
            <h3 className="min-w-0 truncate text-[12.5px] font-extrabold leading-snug tracking-[-0.01em] text-ink sm:text-[13.5px]">
              {title}
            </h3>
          </div>
          <p className="line-clamp-1 text-[10.5px] font-medium leading-snug text-ink-2 sm:text-[11px]">
            {subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {hasBadge && (
            <span
              className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 font-mono text-[9.5px] font-extrabold leading-none tabular-nums sm:px-2 sm:text-[10px] ${badgeClass}`}
            >
              {badge}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-0.5 text-[10.5px] font-bold leading-none sm:text-[11px] ${toneSpec.accentTextClass}`}
          >
            <span>{actionLabel}</span>
            <ArrowUpRight
              aria-hidden="true"
              className="h-3 w-3 shrink-0 transition-transform duration-150 ease-out motion-reduce:transition-none sm:h-3.5 sm:w-3.5 [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5 [@media(hover:hover)_and_(pointer:fine)]:group-hover:-translate-y-0.5"
            />
          </span>
        </div>
      </div>

      <V12IconThumb
        src={iconSrc}
        tone={tone}
        size={compact ? 'sm' : 'md'}
      />
    </div>
  );

  const sharedClass = `v12-bento-card group flex w-full min-w-0 cursor-pointer touch-manipulation select-none rounded-[18px] border text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D3E42]/55 dark:focus-visible:ring-[#ffb627]/70 sm:rounded-[20px] ${
    compact
      ? 'min-h-[70px] px-2.5 py-2 sm:min-h-[72px] sm:px-3 sm:py-2'
      : 'min-h-[82px] px-2.5 py-2 sm:min-h-[90px] sm:px-3.5 sm:py-2.5'
  } ${toneSpec.cardClass} ${className}`;

  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={ariaLabel ?? `${title}，${subtitle}`}
        className={sharedClass}
      >
        {cardInner}
      </a>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel ?? `${title}，${subtitle}`}
      className={sharedClass}
    >
      {cardInner}
    </button>
  );
});

// ============================================================================
// Pastel Bento Matrix (Upgrades flat SubViewQuickDock bar into rich 3D cards)
// ============================================================================

interface PastelBentoGridProps {
  ariaLabel: string;
  sectionLabel?: string | null;
  items: readonly BentoCardProps[];
  columns?: 3 | 4;
  compact?: boolean;
  className?: string;
}

export const PastelBentoGrid = memo(function PastelBentoGrid({
  ariaLabel,
  sectionLabel = '本栏还有',
  items,
  columns,
  compact = false,
  className = '',
}: PastelBentoGridProps) {
  if (items.length === 0) return null;
  const resolvedCols = columns ?? (items.length >= 4 ? 4 : 3);
  const gridClass =
    resolvedCols === 4
      ? 'grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-2.5'
      : 'grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2.5';

  return (
    <nav aria-label={ariaLabel} className={`${compact ? 'space-y-1' : 'space-y-1.5'} ${className}`}>
      {sectionLabel && (
        <div className="flex items-center justify-between px-0.5">
          <span className="text-[11px] font-bold text-ink-muted">
            {sectionLabel}
          </span>
        </div>
      )}
      <div className={`grid ${gridClass}`}>
        {items.map((item, idx) => (
          <BentoCard
            key={item.id}
            {...item}
            compact={compact}
            className={
              resolvedCols === 3 && items.length === 3 && idx === 2
                ? 'col-span-2 sm:col-span-1'
                : ''
            }
          />
        ))}
      </div>
    </nav>
  );
});

// ============================================================================
// Pastel 3D Illustrated Empty-State Card (Replaces bare icon-in-box placeholders)
// ============================================================================

interface V12EmptyStateCardProps {
  iconSrc: string;
  tone: PastelBentoTone;
  title: string;
  description: string;
  actions?: ReactNode;
  compact?: boolean;
  className?: string;
}

export const V12EmptyStateCard = memo(function V12EmptyStateCard({
  iconSrc,
  tone,
  title,
  description,
  actions,
  compact = false,
  className = '',
}: V12EmptyStateCardProps) {
  const toneSpec = V12_PASTEL_TONES[tone];

  return (
    <div
      className={`flex flex-col items-center justify-between gap-3 rounded-[20px] border text-center sm:flex-row sm:text-left ${
        compact ? 'px-4 py-4' : 'px-5 py-5'
      } ${toneSpec.cardClass} ${className}`}
    >
      <div className="flex min-w-0 flex-col items-center gap-3 sm:flex-row sm:items-center">
        <V12IconThumb src={iconSrc} tone={tone} size={compact ? 'md' : 'lg'} />
        <div className="min-w-0 space-y-1">
          <h2 className="text-sm font-extrabold tracking-[-0.01em] text-ink">
            {title}
          </h2>
          <p className="max-w-lg text-xs leading-relaxed text-ink-2">
            {description}
          </p>
        </div>
      </div>

      {actions && (
        <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 sm:justify-end">
          {actions}
        </div>
      )}
    </div>
  );
});
