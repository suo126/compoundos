'use client';

import { memo, type ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import type { V12HeroThemeSpec } from '@/lib/page-registry';
import {
  humanizeServiceWarning,
  type ServiceWarningScope,
} from '@/lib/humanize-ui-copy';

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
  /** Single protagonist hero readout (e.g. "35/60m", "8 组", "3 待复习") */
  heroMetric?: string;
  /** Quiet caption directly after heroMetric (e.g. "今日专注", "今日组数") */
  heroMetricLabel?: string;
  /** Quiet secondary context line (tabular numerals, low-noise white/80) */
  summary: ReactNode;
  /** Primary semantic/amber goal badge rendered beside title */
  badge?: ReactNode;
  /** Optional additional status chips (e.g., "已达标", "满星") */
  extraBadges?: ReactNode;
  /** Primary CTA, optional secondary CTA, and <MoreMenu variant="hero" /> */
  actions?: ReactNode;
  /** Optional sleek progress bar inside Hero (0–100) */
  progressPercent?: number | null;
  /** Optional right-side caption next to the Hero progress bar (omitted when heroMetric already displays it) */
  progressLabel?: string;
  /** Optional compact warning capsule tucked subtly beneath Hero (auto-humanized in UI) */
  warningText?: string | null;
  /** Optional domain scope for humanizing backend fallback warnings */
  warningScope?: ServiceWarningScope;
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
  heroMetric,
  heroMetricLabel,
  summary,
  badge,
  extraBadges,
  actions,
  progressPercent = null,
  progressLabel,
  warningText,
  warningScope,
  compact = false,
  className = '',
}: PageHeroBannerProps) {
  const activeTheme =
    alternateTheme && useAlternate ? alternateTheme : theme;
  const clampedProgress =
    typeof progressPercent === 'number' && Number.isFinite(progressPercent)
      ? Math.max(0, Math.min(100, Math.round(progressPercent)))
      : null;
  const resolvedScope: ServiceWarningScope =
    warningScope ??
    (activeTheme.id === 'vault-sage'
      ? 'vault'
      : activeTheme.id);
  const displayWarning = humanizeServiceWarning(warningText, resolvedScope);

  return (
    <div className={`${compact ? 'space-y-1.5' : 'space-y-2'} ${className}`}>
      <section
        aria-label={ariaLabel}
        data-hero-theme={activeTheme.id}
        data-dark-surface="true"
        style={{ backgroundColor: activeTheme.baseBgHex }}
        className="v12-hero-banner relative rounded-[24px] text-white transition-[background-color] duration-300 ease-out motion-reduce:transition-none"
      >
        {/* Clipped Artwork & Seamless Scrim Backdrop (keeps outer section overflow visible for menus) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden rounded-[24px]"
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
              ? 'min-h-[88px] gap-1.5 py-2 sm:min-h-[76px] sm:gap-1.5 sm:py-2 wide:min-h-[84px] wide:gap-1.5 wide:py-2'
              : 'min-h-[112px] gap-2 py-3 sm:min-h-[100px] sm:gap-2 sm:py-2.5 wide:min-h-[112px] wide:gap-2 wide:py-3'
          }`}
        >
          {/* Row 1: Title + Single Protagonist Metric + Quiet Status Capsule */}
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[18px] font-bold leading-tight tracking-[-0.02em] text-white sm:text-[20px]">
                {title}
              </h1>

              {badge && (
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold leading-tight tabular-nums transition-colors duration-300 motion-reduce:transition-none ${activeTheme.badgeClass}`}
                >
                  {badge}
                </span>
              )}

              {extraBadges}
            </div>

            {/* Single Protagonist Figure + Quiet Context + Micro Progress Track */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-normal leading-snug tabular-nums text-white/82">
              {heroMetric && (
                <span className="inline-flex items-baseline gap-1.5">
                  <strong className="font-mono text-[17px] font-bold leading-none tracking-[-0.02em] tabular-nums text-white sm:text-[18px]">
                    {heroMetric}
                  </strong>
                  {heroMetricLabel && (
                    <span className="text-[11px] font-medium text-white/70">
                      {heroMetricLabel}
                    </span>
                  )}
                </span>
              )}

              {heroMetric && summary && (
                <span
                  aria-hidden="true"
                  className="hidden h-3 w-px shrink-0 bg-white/24 sm:inline-block"
                />
              )}

              {summary && (
                <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-white/80">
                  {summary}
                </span>
              )}

              {clampedProgress !== null && (
                <span className="hidden items-center gap-2 lg:inline-flex">
                  <span
                    role="progressbar"
                    aria-label={`${title}今日进度`}
                    aria-valuenow={clampedProgress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="inline-block h-1.5 w-16 overflow-hidden rounded-full bg-white/16"
                  >
                    <span
                      className="block h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none"
                      style={{
                        width: `${clampedProgress}%`,
                        background: activeTheme.progressGradientCss,
                      }}
                    />
                  </span>
                  {progressLabel && !heroMetric && (
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-white/80">
                      {progressLabel}
                    </span>
                  )}
                </span>
              )}
            </div>
          </div>

          {/* Row 2: Actions Bar (Concentric 12px buttons inside 24px Hero with 12px pad) */}
          {actions && (
            <div className="flex flex-wrap items-center gap-2">
              {actions}
            </div>
          )}
        </div>
      </section>

      {/* Quiet Tonal Service Notice Pill Beneath Hero (Human-Readable, Zero Hard Border) */}
      {displayWarning && (
        <div
          role="status"
          className={`inline-flex max-w-full items-center gap-1.5 rounded-full bg-tint-amber/90 font-medium text-amber-ink dark:bg-amber-accent/14 ${
            compact
              ? 'px-3 py-0.5 text-[11px] leading-tight'
              : 'px-3 py-1 text-[11px] leading-snug'
          }`}
        >
          <AlertTriangle
            aria-hidden="true"
            className="h-3 w-3 shrink-0 text-amber-ink"
          />
          <span className="truncate">{displayWarning}</span>
        </div>
      )}
    </div>
  );
});
