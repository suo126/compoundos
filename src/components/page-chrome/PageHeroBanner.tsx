'use client';

import { memo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { V12HeroThemeSpec } from '@/lib/page-registry';

export interface PageHeroBannerProps {
  /** Primary editorial hero theme (artwork, base dark color, seamless scrim) */
  theme: V12HeroThemeSpec;
  /** Optional alternate theme for smooth crossfade transitions (e.g., Vault due/archive <-> weekly) */
  alternateTheme?: V12HeroThemeSpec;
  /** Switches active background/scrim/base color to alternateTheme when true */
  useAlternate?: boolean;
  /** Accessible landmark label */
  ariaLabel: string;
  /** Page headline (rendered as h1) */
  title: string;
  /** Single-line live telemetry summary (tabular numerals, high-contrast white/90) */
  summary: ReactNode;
  /** Primary semantic/amber goal badge rendered above or beside title */
  badge?: ReactNode;
  /** Optional additional status chips (e.g., "已达标", "满星", split switcher) */
  extraBadges?: ReactNode;
  /** Primary CTA, optional secondary CTA, and <MoreMenu variant="hero" /> */
  actions?: ReactNode;
  /** Optional sleek progress bar inside bottom of Hero (0–100) */
  progressPercent?: number | null;
  /** Optional right-side caption next to the Hero progress bar */
  progressLabel?: string;
  /** Optional compact warning capsule tucked subtly beneath Hero */
  warningText?: string | null;
  /** Compact height variant (keeps desktop height razor-tight on denser tabs like Fitness) */
  compact?: boolean;
  className?: string;
}

function HeroBackdropLayer({
  spec,
  active,
  roleTag,
}: {
  spec: V12HeroThemeSpec;
  active: boolean;
  roleTag: 'primary' | 'alternate';
}) {
  return (
    <div
      data-hero-layer={roleTag}
      data-hero-active={active ? 'true' : 'false'}
      aria-hidden="true"
      style={{ backgroundColor: spec.baseBgHex }}
      className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ease-out motion-reduce:transition-none ${
        active ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {/* Right-anchored 3D studio scene container so desktop 8:1 banners frame full 3D props cleanly without cropping */}
      <div className="absolute inset-y-0 right-0 w-full sm:w-[430px] md:w-[470px] lg:w-[510px]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={spec.bgSrc}
          alt=""
          width={1200}
          height={675}
          loading={active ? 'eager' : 'lazy'}
          fetchPriority={active ? 'high' : 'low'}
          decoding="async"
          className={`h-full w-full select-none object-cover ${spec.objectPositionClass}`}
        />
        {/* Seamless left-edge melt blending the right art panel into baseBgHex */}
        <div
          className="absolute inset-0 hidden sm:block"
          style={{
            background: `linear-gradient(90deg, ${spec.baseBgHex} 0%, ${spec.baseBgHex}E6 18%, ${spec.baseBgHex}66 44%, transparent 74%)`,
          }}
        />
      </div>
      {/* Mobile scrim (wider left coverage so foreground white copy stays >= 7:1 on 375px) */}
      <div
        className="absolute inset-0 sm:hidden"
        style={{ background: spec.mobileScrimCss }}
      />
      {/* Desktop subtle left legibility anchor */}
      <div
        className="absolute inset-0 hidden sm:block"
        style={{ background: spec.desktopScrimCss }}
      />
    </div>
  );
}

/**
 * CompoundOS V12 Editorial Page Hero Banner
 * Brings TodayHeroCard's dark-scrim + 3D studio illustration craftsmanship to all 5 inner pages.
 * Keeps background clipping isolated in an inner layer so MoreMenu dropdowns never clip.
 */
export const PageHeroBanner = memo(function PageHeroBanner({
  theme,
  alternateTheme,
  useAlternate = false,
  ariaLabel,
  title,
  summary,
  badge,
  extraBadges,
  actions,
  progressPercent = null,
  progressLabel,
  warningText,
  compact = false,
  className = '',
}: PageHeroBannerProps) {
  const activeTheme =
    alternateTheme && useAlternate ? alternateTheme : theme;
  const clampedProgress =
    typeof progressPercent === 'number' && Number.isFinite(progressPercent)
      ? Math.max(0, Math.min(100, Math.round(progressPercent)))
      : null;

  return (
    <div className={`${compact ? 'space-y-1' : 'space-y-1.5'} ${className}`}>
      <section
        aria-label={ariaLabel}
        data-hero-theme={activeTheme.id}
        data-dark-surface="true"
        style={{ backgroundColor: activeTheme.baseBgHex }}
        className="v12-hero-banner relative rounded-[22px] text-white transition-[background-color] duration-300 ease-out motion-reduce:transition-none"
      >
        {/* Clipped Artwork & Seamless Scrim Backdrop (keeps outer section overflow visible for menus) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-[22px]"
        >
          <HeroBackdropLayer
            spec={theme}
            active={!alternateTheme || !useAlternate}
            roleTag="primary"
          />
          {alternateTheme && (
            <HeroBackdropLayer
              spec={alternateTheme}
              active={useAlternate}
              roleTag="alternate"
            />
          )}
        </div>

        {/* Foreground Editorial Content (Constrained left measure so right 3D scene breathes) */}
        <div
          className={`relative z-10 flex flex-col justify-between px-4 sm:max-w-[66%] sm:px-5 lg:max-w-[60%] ${
            compact
              ? 'min-h-[106px] gap-1.5 py-2 sm:min-h-[92px] sm:gap-1 sm:py-1.5 wide:min-h-[114px] wide:gap-1.5 wide:py-2.5'
              : 'min-h-[120px] gap-2 py-2.5 sm:min-h-[112px] sm:gap-1.5 sm:py-2 wide:min-h-[130px] wide:gap-2 wide:py-3'
          }`}
        >
          {/* Row 1: Title + Goal & Status Badges */}
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <h1 className="text-[18.5px] font-extrabold leading-tight tracking-[-0.02em] text-white sm:text-[19.5px] wide:text-[21px]">
                {title}
              </h1>

              {badge && (
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-extrabold leading-tight tabular-nums transition-colors duration-300 motion-reduce:transition-none ${activeTheme.badgeClass}`}
                >
                  {badge}
                </span>
              )}

              {extraBadges}
            </div>

            {/* Live Real-Data Status Summary + Inline Sleek Progress Track */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium leading-snug tabular-nums text-white/90">
              {summary}
              {clampedProgress !== null && (
                <span className="hidden items-center gap-1.5 pl-1 lg:inline-flex">
                  <span
                    role="progressbar"
                    aria-label={`${title}今日进度`}
                    aria-valuenow={clampedProgress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="inline-block h-1.5 w-16 overflow-hidden rounded-full bg-white/18"
                  >
                    <span
                      className="block h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
                      style={{
                        width: `${clampedProgress}%`,
                        background: activeTheme.progressGradientCss,
                      }}
                    />
                  </span>
                  {progressLabel && (
                    <span className="font-mono text-[10.5px] font-bold tabular-nums text-white/90">
                      {progressLabel}
                    </span>
                  )}
                </span>
              )}
            </div>
          </div>

          {/* Row 2: Actions Bar */}
          {actions && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0 wide:pt-0.5">
              {actions}
            </div>
          )}
        </div>
      </section>

      {/* Compact Subtle Warning Pill Beneath Hero (never dominates hero visual) */}
      {warningText && (
        <div
          role="status"
          className={`inline-flex max-w-full items-center gap-1.5 rounded-full border border-amber-accent/32 bg-tint-amber font-semibold text-amber-ink dark:border-amber-accent/30 dark:bg-tint-amber/85 ${
            compact
              ? 'px-2.5 py-0.5 text-[10.5px] leading-tight'
              : 'px-3 py-0.5 text-[11px] leading-snug'
          }`}
        >
          <AlertTriangle
            aria-hidden="true"
            className="h-3 w-3 shrink-0 text-amber-ink"
          />
          <span className="truncate">{warningText}</span>
        </div>
      )}
    </div>
  );
});
