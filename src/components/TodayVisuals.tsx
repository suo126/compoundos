'use client';

import { memo } from 'react';
import { BarChart3, Check, Shield } from 'lucide-react';
import type {
  DailyCorePillar,
  DashboardData,
  NavTab,
} from '@/types/compound';
import {
  V11_HERO_IMAGE,
  V11_PILLAR_ASSETS,
  computeCurrentWeekDots,
  computePillarRingPercent,
} from '@/lib/today-visuals';
import {
  CORE_PILLAR_ORDER,
  PILLAR_META,
  type PillarMetricDisplay,
  type TodayXpSummary,
} from '@/lib/ui-meta';
import { FlameStreakSvg } from './TactileIcons';
import { MetricIcon } from './motion/MetricIcons';
import type { MetricIconKey } from '@/lib/craft-assets';

const TODAY_RING_ICONS: Record<DailyCorePillar, MetricIconKey> = {
  english: 'book',
  coding: 'code',
  reading: 'spark',
  fitness: 'dumbbell',
};

const TODAY_RING_ICON_CLASS: Record<DailyCorePillar, string> = {
  english:
    'bg-[#E3EEF8] text-[#234E78] ring-[#28547D]/15 dark:bg-[#5E8BB5]/24 dark:text-[#9BD0FF] dark:ring-[#9BD0FF]/22',
  coding:
    'bg-[#E2F0EA] text-[#1E5540] ring-[#235A45]/15 dark:bg-[#4B8B73]/26 dark:text-[#7BF2D5] dark:ring-[#7BF2D5]/22',
  reading:
    'bg-[#FAF0DC] text-[#7D4D05] ring-[#7D4D05]/18 dark:bg-[#E6A94D]/22 dark:text-[#FFD67A] dark:ring-[#FFD67A]/24',
  fitness:
    'bg-[#FBEAE5] text-[#96351C] ring-[#96351C]/16 dark:bg-[#E07A5F]/24 dark:text-[#FFB09B] dark:ring-[#FFB09B]/22',
};

// ============================================================================
// Seamless 3D Clay Pillar Illustration Badge (Cards & Column Headers)
// ============================================================================

interface PillarIllustrationBadgeProps {
  pillar: DailyCorePillar;
  /** Size preset: 'sm' (32px mobile header), 'md' (44px column header), 'lg' (64px-72px pillar card) */
  size?: 'sm' | 'md' | 'lg';
  /** When inside a matching pastel pillar card, removes light-mode inner ring for zero-seam blending */
  seamless?: boolean;
  className?: string;
}

const BADGE_SIZE_MAP = {
  sm: { box: 'h-8 w-8 rounded-[10px]', px: 32 },
  md: { box: 'h-11 w-11 rounded-[14px]', px: 44 },
  lg: { box: 'h-14 w-14 sm:h-15 sm:w-15 rounded-[14px]', px: 60 },
} as const;

export const PillarIllustrationBadge = memo(function PillarIllustrationBadge({
  pillar,
  size = 'md',
  seamless = false,
  className = '',
}: PillarIllustrationBadgeProps) {
  const spec = V11_PILLAR_ASSETS[pillar];
  const dim = BADGE_SIZE_MAP[size];

  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex shrink-0 overflow-hidden ${
        seamless
          ? 'ring-0 dark:ring-1 dark:ring-inset dark:ring-white/[0.12]'
          : 'ring-1 ring-inset ring-[#1D3E42]/[0.08] dark:ring-white/[0.12]'
      } ${spec.artContainerClass} ${dim.box} ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={spec.imageSrc}
        alt=""
        width={dim.px}
        height={dim.px}
        loading="eager"
        decoding="async"
        className="h-full w-full scale-[1.08] object-cover select-none"
      />
    </span>
  );
});

// ============================================================================
// V11 Signature Deep Pine Teal Hero Focus Card (hero-study.webp)
// ============================================================================

interface TodayHeroCardProps {
  dashboard: DashboardData;
  completedPillarsCount: number;
  totalFocusedMinutes: number;
  totalTargetMinutes: number;
  xpPercent: number;
  todayXp: TodayXpSummary;
  isPerfect: boolean;
  onOpenWeeklyReview: () => void;
}

export const TodayHeroCard = memo(function TodayHeroCard({
  dashboard,
  completedPillarsCount,
  totalFocusedMinutes,
  totalTargetMinutes,
  xpPercent,
  todayXp,
  isPerfect,
  onOpenWeeklyReview,
}: TodayHeroCardProps) {
  const level = dashboard.stats.level;
  const shieldRemaining = dashboard.stats.shield_remaining ?? 0;
  const shieldActive = Boolean(
    dashboard.stats.shield_active || shieldRemaining > 0,
  );
  const levelBarWidth =
    xpPercent > 0 ? xpPercent : dashboard.stats.current_level_xp > 0 ? 4 : 0;

  return (
    <section
      aria-label="今日复利焦点总览"
      data-dark-surface="true"
      className="v11-hero-card relative overflow-hidden rounded-[22px] text-white"
    >
      {/* Custom 3D Study Illustration — Right-aligned, left negative space */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={V11_HERO_IMAGE}
        alt=""
        width={1200}
        height={675}
        fetchPriority="high"
        decoding="async"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-right sm:object-[right_70%] select-none"
      />

      {/* Directional deep-teal legibility scrim (stronger on narrow mobile so text never clashes with right books/tea) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,#192F34_0%,rgba(25,47,52,0.95)_48%,rgba(29,62,66,0.72)_72%,rgba(29,62,66,0.12)_100%)] sm:bg-[linear-gradient(90deg,#192F34_0%,rgba(29,62,66,0.92)_46%,rgba(29,62,66,0.45)_68%,rgba(29,62,66,0.04)_100%)]"
      />

      {/* Foreground Content (Constrained left-side measure so right 3D composition breathes) */}
      <div className="relative z-10 flex min-h-[154px] flex-col justify-between gap-2 px-4 py-3 sm:min-h-[122px] sm:max-w-[72%] sm:px-5 sm:py-3 lg:max-w-[66%]">
        {/* Top Badges Row: Level + Streak + Shield + Weekly Review */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            title={`当前等级进度 ${xpPercent}% · 累计 ${dashboard.stats.total_xp.toLocaleString()} XP`}
            className="inline-flex items-center rounded-full border border-[#E6A94D]/45 bg-[#E6A94D]/20 px-2.5 py-0.5 font-mono text-[11px] font-extrabold tabular-nums text-[#F8D48B]"
          >
            Lv.{level}
          </span>

          <span
            title={`连胜 ${dashboard.stats.current_streak} 天 · 最佳 ${dashboard.stats.best_streak} 天`}
            className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-white"
          >
            <FlameStreakSvg className="h-3 w-3 shrink-0" />
            <span>{dashboard.stats.current_streak} 天</span>
          </span>

          <span
            title={
              shieldActive
                ? `持有 ${shieldRemaining} 枚连胜护盾`
                : '当前暂无可用护盾'
            }
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
              shieldActive
                ? 'border-[#74D8B3]/35 bg-[#4B8B73]/30 text-[#CFF4E5]'
                : 'border-white/14 bg-white/[0.08] text-white/80'
            }`}
          >
            <Shield className="h-3 w-3 shrink-0" />
            <span>护盾 {shieldRemaining}</span>
          </span>

          <button
            type="button"
            onClick={onOpenWeeklyReview}
            title="打开 14 天环比周复盘透视"
            className="inline-flex min-h-[32px] items-center gap-1 rounded-full border border-white/20 bg-white/12 px-2.5 py-0.5 text-[11px] font-bold text-white transition hover:border-[#E6A94D]/60 hover:bg-white/20 active:scale-[0.97] sm:min-h-[26px]"
          >
            <BarChart3 className="h-3 w-3 shrink-0 text-[var(--brand-amber)]" />
            <span>周复盘</span>
          </button>
        </div>

        {/* Center Headline & Pillar Dots Summary */}
        <div className="space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h2 className="text-[19px] font-extrabold leading-tight tracking-[-0.02em] text-white sm:text-[21px]">
              {isPerfect
                ? '今日四柱全满贯'
                : completedPillarsCount > 0
                  ? `今日已完成 ${completedPillarsCount}/4 支柱`
                  : '从最小一步开启复利'}
            </h2>
            <span className="font-mono text-xs font-semibold tabular-nums text-[var(--brand-amber)]">
              +{todayXp.totalTodayXp} XP
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/85">
            <span className="font-mono tabular-nums">
              专注 <strong className="font-bold text-white">{totalFocusedMinutes}</strong>/{totalTargetMinutes}m
            </span>

            {/* 4-Color Pillar Completion Dots */}
            <span
              className="inline-flex items-center gap-1.5"
              aria-label={`四支柱完成状态：${completedPillarsCount}/4`}
            >
              {CORE_PILLAR_ORDER.map((pKey) => {
                const pProg = dashboard.pillars[pKey];
                const done = Boolean(pProg?.completed);
                const timeGoalDone =
                  pProg?.time_goal_completed ??
                  (pProg?.focused_minutes ?? 0) >=
                    Math.max(1, pProg?.target_minutes ?? 60);
                const spec = V11_PILLAR_ASSETS[pKey];
                return (
                  <span
                    key={pKey}
                    title={`${PILLAR_META[pKey].shortLabel}：${
                      timeGoalDone ? '已达标' : done ? '已破冰' : '进行中'
                    }`}
                    className={`inline-flex h-2.5 w-2.5 rounded-full transition-transform ${
                      done
                        ? 'ring-2 ring-white/75'
                        : 'opacity-45 ring-1 ring-white/30'
                    }`}
                    style={{ backgroundColor: spec.ringStrokeHex }}
                  />
                );
              })}
            </span>
          </div>
        </div>

        {/* Bottom Sleek XP Progress Bar */}
        <div className="flex items-center gap-2.5">
          <div
            role="progressbar"
            aria-label={`Lv.${level} 升级进度`}
            aria-valuenow={xpPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2 flex-1 max-w-[260px] overflow-hidden rounded-full bg-white/16"
          >
            <div
              className="h-full rounded-full bg-[linear-gradient(90deg,#E6A94D_0%,#F6D08A_100%)] transition-[width] duration-500 ease-out motion-reduce:transition-none"
              style={{ width: `${levelBarWidth}%` }}
            />
          </div>
          <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-white/85">
            {dashboard.stats.current_level_xp}/{dashboard.stats.next_level_xp} XP
          </span>
        </div>
      </div>
    </section>
  );
});

// ============================================================================
// V11 Four-Color SVG Progress Rings + Compact 7-Day Check-In Dots Strip
// ============================================================================

interface PillarMetricEntry {
  pillarKey: DailyCorePillar;
  metric: PillarMetricDisplay;
}

interface TodayRingsAndWeekStripProps {
  dashboard: DashboardData;
  pillarMetrics: readonly PillarMetricEntry[];
  todayXpTotal: number;
  onSelectTab: (tab: NavTab) => void;
  onPrefetchTab?: (tab: NavTab) => void;
}

const RING_SIZE = 44;
const RING_RADIUS = 17.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export const TodayRingsAndWeekStrip = memo(function TodayRingsAndWeekStrip({
  dashboard,
  pillarMetrics,
  todayXpTotal,
  onSelectTab,
  onPrefetchTab,
}: TodayRingsAndWeekStripProps) {
  const weekDots = computeCurrentWeekDots(
    dashboard.heatmap_90d,
    dashboard.date,
    todayXpTotal,
  );
  const activeWeekCount = weekDots.filter(
    (d) => d.status === 'done' || d.status === 'partial',
  ).length;

  return (
    <section
      aria-label="四支柱进度圆环与本周打卡节律"
      className="grid grid-cols-1 gap-2.5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-stretch"
    >
      {/* Left: 4-Color SVG Progress Rings (Always 4-across even at 375px) */}
      <div className="tactile-card grid grid-cols-4 gap-1 rounded-[20px] px-2 py-1.5 sm:gap-2 sm:px-3">
        {pillarMetrics.map(({ pillarKey, metric }) => {
          const spec = V11_PILLAR_ASSETS[pillarKey];
          const meta = PILLAR_META[pillarKey];
          const prog = dashboard.pillars[pillarKey];
          const pct = computePillarRingPercent(prog);
          const dashOffset = RING_CIRCUMFERENCE * (1 - pct / 100);
          const isTimeGoalCompleted = metric.timeGoalCompleted;
          const isIcebreakerOnly =
            !isTimeGoalCompleted &&
            (metric.icebreakerCompleted || Boolean(prog?.completed));
          const centerText =
            pillarKey === 'fitness' &&
            metric.primaryUnit.includes('组') &&
            Number(metric.primaryValue) > 0
              ? `${metric.primaryValue}组`
              : `${prog?.focused_minutes ?? 0}m`;
          const statusTitleSuffix = isTimeGoalCompleted
            ? ' · 已达标'
            : isIcebreakerOnly
              ? ' · 已破冰'
              : '';
          const ariaStatusPrefix = isTimeGoalCompleted
            ? '已达标，'
            : isIcebreakerOnly
              ? '已破冰，'
              : '';

          return (
            <button
              key={pillarKey}
              type="button"
              onMouseEnter={() => onPrefetchTab?.(pillarKey)}
              onTouchStart={() => onPrefetchTab?.(pillarKey)}
              onClick={() => onSelectTab(pillarKey)}
              data-pillar-status={
                isTimeGoalCompleted
                  ? 'goal'
                  : isIcebreakerOnly
                    ? 'icebreaker'
                    : 'idle'
              }
              title={`${meta.label} · ${pct}%${statusTitleSuffix}`}
              aria-label={`${meta.label}：${ariaStatusPrefix}${pct}%（${metric.primaryValue}${metric.primaryUnit}），点击进入专栏`}
              className="v13-jelly group flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-1 hover:bg-[var(--surface-tint-hover)] sm:flex-row sm:gap-2 sm:px-2"
            >
              <span className="relative flex h-[40px] w-[40px] shrink-0 items-center justify-center sm:h-[42px] sm:w-[42px]">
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
                        '--ring-track-light': spec.ringTrackLightHex,
                        '--ring-track-dark': spec.ringTrackDarkCss,
                      } as React.CSSProperties
                    }
                    strokeWidth="4.2"
                  />
                  {pct > 0 && (
                    <circle
                      cx={RING_SIZE / 2}
                      cy={RING_SIZE / 2}
                      r={RING_RADIUS}
                      fill="none"
                      stroke={spec.ringStrokeHex}
                      strokeWidth="4.2"
                      strokeLinecap="round"
                      strokeDasharray={RING_CIRCUMFERENCE}
                      strokeDashoffset={dashOffset}
                      className="transition-[stroke-dashoffset] duration-500 ease-out motion-reduce:transition-none"
                    />
                  )}
                </svg>
                <span className="absolute flex items-center justify-center font-mono text-[10.5px] font-extrabold leading-none tabular-nums text-ink">
                  {isTimeGoalCompleted ? (
                    <Check
                      className="h-3.5 w-3.5 stroke-[3]"
                      style={{ color: spec.accentHex }}
                    />
                  ) : (
                    centerText
                  )}
                </span>
              </span>

              <span className="flex min-w-0 flex-col items-center text-center sm:items-start sm:text-left">
                <span className="flex items-center gap-0.5 sm:gap-1.5">
                  <span
                    aria-hidden="true"
                    data-v13-ring-icon={TODAY_RING_ICONS[pillarKey]}
                    className={`inline-flex h-[19px] w-[19px] shrink-0 items-center justify-center rounded-[6px] ring-1 ring-inset sm:h-[21px] sm:w-[21px] sm:rounded-[7px] ${TODAY_RING_ICON_CLASS[pillarKey]}`}
                  >
                    <MetricIcon
                      name={TODAY_RING_ICONS[pillarKey]}
                      className="h-[13.5px] w-[13.5px] sm:h-[15.5px] sm:w-[15.5px]"
                    />
                  </span>
                  <span className="truncate text-[10.5px] font-bold leading-tight text-ink sm:text-[11.5px]">
                    {meta.shortLabel}
                  </span>
                </span>
                <span className="hidden truncate pl-0.5 font-mono text-[10px] font-medium tabular-nums text-ink-muted wide:inline">
                  {isTimeGoalCompleted
                    ? '已达标'
                    : isIcebreakerOnly
                      ? `已破冰 · ${pct}%`
                      : `${pct}%`}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* Right: Compact 7-Day Check-In Dots Card (Mon–Sun) */}
      <div
        aria-label={`本周打卡节律：已活跃 ${activeWeekCount}/7 天`}
        className="tactile-card flex items-center justify-between gap-3 rounded-[20px] px-3.5 py-1.5 lg:min-w-[264px] lg:flex-col lg:justify-center lg:gap-1"
      >
        <div className="flex shrink-0 items-center gap-1.5 lg:w-full lg:justify-between">
          <span className="text-[11.5px] font-bold text-ink">本周打卡</span>
          <span className="font-mono text-[11px] font-bold tabular-nums text-amber-ink">
            {activeWeekCount}/7 天
          </span>
        </div>

        <div className="grid flex-1 grid-cols-7 gap-1.5 lg:w-full">
          {weekDots.map((dot) => {
            const dotColorClass =
              dot.status === 'done'
                ? 'bg-[#E6A94D] dark:bg-[#ffb627]'
                : dot.status === 'partial'
                  ? 'bg-[#4B8B73] dark:bg-[#2dd4a8]'
                  : dot.status === 'future'
                    ? 'bg-brand-teal/[0.07] dark:bg-white/[0.06]'
                    : 'bg-brand-teal/[0.14] dark:bg-white/[0.14]';

            return (
              <div
                key={dot.date}
                title={`${dot.date}（周${dot.weekdayLabel}）${
                  dot.xpEarned > 0 ? ` · +${dot.xpEarned} XP` : dot.status === 'future' ? ' · 未到' : ' · 暂无打卡'
                }`}
                className="flex flex-col items-center gap-1"
              >
                <span
                  aria-hidden="true"
                  className={`h-3.5 w-3.5 rounded-full transition-colors ${dotColorClass} ${
                    dot.isToday
                      ? 'ring-2 ring-[#1D3E42] ring-offset-2 ring-offset-[var(--bg-surface)] dark:ring-[#ffb627]'
                      : ''
                  }`}
                />
                <span
                  className={`text-[10px] leading-none tabular-nums ${
                    dot.isToday
                      ? 'font-extrabold text-ink'
                      : 'font-medium text-ink-muted'
                  }`}
                >
                  {dot.weekdayLabel}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
});
