'use client';

import { memo, type CSSProperties, type ReactNode } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { BadgeTone } from '@/lib/pillar-badges';
import { V12_PASTEL_TONES, type PastelBentoTone } from '@/lib/page-registry';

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
  sm: {
    box: 'h-10 w-10 sm:h-10 sm:w-10 wide:h-[48px] wide:w-[48px] rounded-lg',
    px: 48,
  },
  md: {
    box: 'h-12 w-12 sm:h-[52px] sm:w-[52px] wide:h-[56px] wide:w-[56px] rounded-lg',
    px: 56,
  },
  lg: {
    box: 'h-16 w-16 sm:h-[68px] sm:w-[68px] wide:h-[72px] wide:w-[72px] rounded-lg',
    px: 72,
  },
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
        loading="lazy"
        decoding="async"
        className="v12-icon-img h-full w-full scale-[1.06] select-none object-cover"
      />
      {/* Light-mode delicate perimeter melt (radial mask handles outer feather without bleaching subject); dark-mode studio vignette */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_4px_1px_var(--bento-feather)] dark:shadow-[inset_0_0_10px_3px_rgba(16,22,34,0.34)]"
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
  iconSize?: 'sm' | 'md' | 'lg';
  actionLabel?: string;
  onClick?: () => void;
  href?: string;
  compact?: boolean;
  spacious?: boolean;
  ariaLabel?: string;
  className?: string;
}

const BENTO_BADGE_CLASSES: Record<BadgeTone, string> = {
  default:
    'bg-white/75 text-ink dark:bg-white/[0.09] dark:text-ink',
  amber:
    'bg-white/82 text-amber-ink dark:bg-amber-accent/16',
  mint: 'bg-white/82 text-mint-ink dark:bg-mint-accent/16',
  alert:
    'bg-white/82 text-coral-ink dark:bg-coral-accent/18',
  muted:
    'bg-white/70 text-ink-muted dark:bg-white/[0.07] dark:text-ink-2',
};

export const BentoCard = memo(function BentoCard({
  title,
  subtitle,
  badge,
  badgeTone = 'default',
  tone,
  iconSrc,
  iconSize,
  actionLabel = '进入',
  onClick,
  href,
  compact = false,
  spacious = false,
  ariaLabel,
  className = '',
}: BentoCardProps) {
  const toneSpec = V12_PASTEL_TONES[tone];
  const hasBadge =
    badge !== undefined && badge !== null && badge !== '';
  const badgeClass = BENTO_BADGE_CLASSES[badgeTone];
  const resolvedIconSize = iconSize ?? (spacious ? 'lg' : compact ? 'sm' : 'md');

  const cardInner = (
    <div className="flex h-full w-full items-center justify-between gap-2 sm:gap-3">
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-1.5 self-stretch">
        <div className="min-w-0 space-y-0.5">
          <div className="flex items-center gap-1.5">
            <h3 className="min-w-0 line-clamp-2 text-balance text-[12px] font-bold leading-[1.28] tracking-[-0.01em] text-ink sm:line-clamp-1 sm:truncate sm:text-wrap sm:text-[13.5px] sm:leading-snug wide:text-[14px]">
              {title}
            </h3>
          </div>
          <p
            className={`text-[11px] font-normal leading-snug text-ink-2 ${
              spacious ? 'line-clamp-1 wide:line-clamp-2 wide:text-[11.5px]' : 'line-clamp-1'
            }`}
          >
            {subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-0.5">
          {hasBadge && (
            <span
              className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums ${badgeClass}`}
            >
              {badge}
            </span>
          )}
          <span
            className={`inline-flex items-center gap-0.5 text-[11px] font-semibold leading-none ${toneSpec.accentTextClass}`}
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
        size={resolvedIconSize}
      />
    </div>
  );

  const sharedClass = `v12-bento-card group flex w-full min-w-0 cursor-pointer touch-manipulation select-none rounded-[20px] border text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-teal/55 dark:focus-visible:ring-amber-accent/70 ${
    spacious
      ? 'min-h-[84px] p-3 sm:min-h-[96px] sm:p-3.5 wide:min-h-[112px] wide:px-4 wide:py-3.5'
      : compact
        ? 'min-h-[54px] px-3 py-1.5 sm:min-h-[48px] sm:px-3 sm:py-1 wide:min-h-[56px] wide:px-3.5 wide:py-1.5'
        : 'min-h-[76px] p-3 sm:min-h-[72px] sm:px-3 sm:py-2 wide:min-h-[84px] wide:px-3.5 wide:py-2.5'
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
  columns?: 3 | 4 | '2x2';
  compact?: boolean;
  spacious?: boolean;
  className?: string;
}

export const PastelBentoGrid = memo(function PastelBentoGrid({
  ariaLabel,
  sectionLabel = '本栏还有',
  items,
  columns,
  compact = false,
  spacious = false,
  className = '',
}: PastelBentoGridProps) {
  if (items.length === 0) return null;
  const resolvedCols = columns ?? (items.length >= 4 ? 4 : 3);
  const gridClass =
    resolvedCols === '2x2'
      ? 'grid-cols-2 gap-2 sm:gap-3'
      : resolvedCols === 4
        ? 'grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-3'
        : 'grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3';

  return (
    <nav aria-label={ariaLabel} className={`${compact ? 'space-y-1.5' : 'space-y-2'} ${className}`}>
      {sectionLabel && (
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold leading-none text-ink-muted">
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
            spacious={spacious}
            className={
              resolvedCols === '2x2' && items.length === 3 && idx === 2
                ? 'col-span-2'
                : resolvedCols === 3 && items.length === 3 && idx === 2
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
  footer?: ReactNode;
  compact?: boolean;
  spacious?: boolean;
  className?: string;
}

export const V12EmptyStateCard = memo(function V12EmptyStateCard({
  iconSrc,
  tone,
  title,
  description,
  actions,
  footer,
  compact = false,
  spacious = false,
  className = '',
}: V12EmptyStateCardProps) {
  const toneSpec = V12_PASTEL_TONES[tone];

  return (
    <div
      className={`flex flex-col justify-center gap-2.5 rounded-[20px] border sm:gap-3 ${
        spacious
          ? 'p-3.5 sm:px-6 sm:py-5 lg:min-h-[144px] wide:min-h-[184px] wide:px-6 wide:py-6'
          : compact
            ? 'p-3.5'
            : 'p-4 sm:p-5'
      } ${toneSpec.cardClass} ${className}`}
    >
      <div className="flex flex-col items-center justify-between gap-3 text-center sm:flex-row sm:text-left">
        <div className="flex min-w-0 flex-col items-center gap-3 sm:flex-row sm:items-center wide:gap-4">
          <V12IconThumb src={iconSrc} tone={tone} size={compact ? 'md' : 'lg'} />
          <div className="min-w-0 space-y-1 wide:space-y-1.5">
            <h2
              className={`font-extrabold tracking-[-0.01em] text-ink ${
                spacious ? 'text-sm wide:text-[15.5px]' : 'text-sm'
              }`}
            >
              {title}
            </h2>
            <p className="max-w-lg text-xs leading-relaxed text-ink-2 wide:text-[12.5px]">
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

      {footer && (
        <div className="border-t border-hairline pt-2.5 wide:pt-3">
          {footer}
        </div>
      )}
    </div>
  );
});
