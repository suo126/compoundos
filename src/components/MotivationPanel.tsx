'use client';

import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Library,
  Plus,
} from 'lucide-react';
import {
  ALL_PILLARS,
  type DashboardResponse,
  type HeatmapDay,
  type Pillar,
  type WeeklyPillarDay,
} from '@/types/compound';
import {
  CORE_PILLAR_ORDER,
  PILLAR_META,
  formatShortWeekday,
  formatTimeHHMM,
  getTodayXpSummary,
  groupTodayLoot,
  isValidHttpUrl,
  parseFitnessLootItem,
} from './ui-meta';

interface MotivationPanelProps {
  dashboard: DashboardResponse;
  onOpenQuickLoot: () => void;
  onOpenVault?: () => void;
  onInspectDate?: (date: string) => void;
  /** 手机端默认折叠 90 天热力图与 7 日分布，避免首屏过长；桌面端始终展开 */
  collapsibleAnalyticsOnMobile?: boolean;
  /** 可按需独立渲染不同区块（all | loot | weekly | heatmap_studio | analytics） */
  sections?: 'all' | 'loot' | 'weekly' | 'heatmap_studio' | 'analytics';
}

// 5-step Mango -> Coral compounding density ramp on Midnight Slate
const HEATMAP_LEVEL_CLASSES: Record<HeatmapDay['level'], string> = {
  0: 'bg-[#252a3d]',
  1: 'bg-[#ffb627]/28',
  2: 'bg-[#ffb627]/55',
  3: 'bg-[#ff7c4d]',
  4: 'bg-[#ff5c5c]',
};

const PILLAR_STACK_ORDER: readonly Pillar[] = [
  'english',
  'coding',
  'reading',
  'fitness',
  'thinking',
];

const PILLAR_BAR_COLORS: Record<Pillar, string> = {
  english: 'bg-[#4da6ff]',
  coding: 'bg-[#a78bfa]',
  reading: 'bg-[#ffb627]',
  fitness: 'bg-[#2dd4a8]',
  thinking: 'bg-[#ff5c5c]',
};

interface ChartPoint {
  x: number;
  y: number;
}

/**
 * Fritsch-Carlson monotone cubic Bezier curve builder.
 * Guarantees smooth Fey/Gentler-style curves that never dip below baseline.
 */
function buildMonotoneCurvePaths(
  points: readonly ChartPoint[],
  baselineY: number,
): { linePath: string; areaPath: string } {
  const n = points.length;
  if (n === 0) return { linePath: '', areaPath: '' };
  if (n === 1) {
    const p = points[0];
    return {
      linePath: `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`,
      areaPath: '',
    };
  }

  const secants: number[] = [];
  for (let i = 0; i < n - 1; i += 1) {
    const dx = Math.max(1e-6, points[i + 1].x - points[i].x);
    secants.push((points[i + 1].y - points[i].y) / dx);
  }

  const tangents = new Array<number>(n).fill(0);
  tangents[0] = secants[0];
  tangents[n - 1] = secants[n - 2];
  for (let i = 1; i < n - 1; i += 1) {
    if (secants[i - 1] * secants[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (secants[i - 1] + secants[i]) / 2;
    }
  }

  for (let i = 0; i < n - 1; i += 1) {
    const m = secants[i];
    if (Math.abs(m) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m;
      const b = tangents[i + 1] / m;
      const h = Math.hypot(a, b);
      if (h > 3) {
        tangents[i] = ((3 * a) / h) * m;
        tangents[i + 1] = ((3 * b) / h) * m;
      }
    }
  }

  let linePath = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const dx = (p1.x - p0.x) / 3;
    const cp1x = p0.x + dx;
    const cp1y = Math.min(baselineY, p0.y + tangents[i] * dx);
    const cp2x = p1.x - dx;
    const cp2y = Math.min(baselineY, p1.y - tangents[i + 1] * dx);
    linePath += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }

  const first = points[0];
  const last = points[n - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${baselineY.toFixed(1)} L ${first.x.toFixed(1)} ${baselineY.toFixed(1)} Z`;

  return { linePath, areaPath };
}

export const MotivationPanel = memo(function MotivationPanel({
  dashboard,
  onOpenQuickLoot,
  onOpenVault,
  onInspectDate,
  collapsibleAnalyticsOnMobile = false,
  sections = 'all',
}: MotivationPanelProps) {
  const chartUid = useId().replace(/:/g, '');
  const heatmapScrollRef = useRef<HTMLDivElement | null>(null);
  const [mobileAnalyticsOpen, setMobileAnalyticsOpen] = useState(false);

  useEffect(() => {
    if (!mobileAnalyticsOpen) return;
    const rafId = window.requestAnimationFrame(() => {
      const el = heatmapScrollRef.current;
      if (el && el.scrollWidth > el.clientWidth) {
        el.scrollLeft = el.scrollWidth;
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [mobileAnalyticsOpen]);
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<Set<string>>(
    () => new Set(),
  );

  const {
    today_loot,
    overall_progress_percent,
    heatmap_90d,
    weekly_pillar_distribution,
    weekly_pillar_totals,
  } = dashboard;

  const includeLoot = sections === 'all' || sections === 'loot';
  const includeWeekly =
    sections === 'all' ||
    sections === 'weekly' ||
    sections === 'heatmap_studio' ||
    sections === 'analytics';
  const includeHeatmap =
    sections === 'all' ||
    sections === 'heatmap_studio' ||
    sections === 'analytics';

  const isGrandSlam = Math.round(overall_progress_percent) >= 100;

  const groupedLoot = useMemo(
    () => (includeLoot ? groupTodayLoot(today_loot) : []),
    [includeLoot, today_loot],
  );

  const todayXp = useMemo(
    () =>
      includeLoot || includeWeekly
        ? getTodayXpSummary(dashboard)
        : { lootXp: 0, focusXp: 0, totalTodayXp: 0 },
    [dashboard, includeLoot, includeWeekly],
  );

  const todayFocusedMinutes = useMemo(
    () =>
      includeLoot
        ? CORE_PILLAR_ORDER.reduce(
            (sum, p) => sum + (dashboard.pillars[p]?.focused_minutes ?? 0),
            0,
          )
        : 0,
    [dashboard.pillars, includeLoot],
  );

  const heatmapByDate = useMemo(() => {
    const map = new Map<string, HeatmapDay>();
    if (!includeWeekly) return map;
    for (const day of heatmap_90d) {
      map.set(day.date, day);
    }
    return map;
  }, [heatmap_90d, includeWeekly]);

  function toggleExpandGroup(key: string) {
    setExpandedGroupKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  // Organize 90 days into columns of 7 rows (aligned to weekday, compact proportion)
  const heatmapColumns = useMemo(() => {
    if (!includeHeatmap) return [] as Array<Array<HeatmapDay | null>>;
    const days = heatmap_90d.slice(-90);
    if (days.length === 0) return [] as Array<Array<HeatmapDay | null>>;

    const firstDateParts = days[0].date.split('-').map(Number);
    const firstDayOfWeek =
      firstDateParts.length === 3 && !firstDateParts.some(Number.isNaN)
        ? new Date(
            Date.UTC(firstDateParts[0], firstDateParts[1] - 1, firstDateParts[2]),
          ).getUTCDay()
        : 0;

    const padded: Array<HeatmapDay | null> = [
      ...Array.from({ length: firstDayOfWeek }, () => null),
      ...days,
    ];

    const cols: Array<Array<HeatmapDay | null>> = [];
    for (let i = 0; i < padded.length; i += 7) {
      const col = padded.slice(i, i + 7);
      while (col.length < 7) col.push(null);
      cols.push(col);
    }
    return cols;
  }, [heatmap_90d, includeHeatmap]);

  const perfectDays90 = useMemo(
    () => (includeHeatmap ? heatmap_90d.filter((d) => d.level === 4).length : 0),
    [heatmap_90d, includeHeatmap],
  );
  const activeDays90 = useMemo(
    () => (includeHeatmap ? heatmap_90d.filter((d) => d.level > 0).length : 0),
    [heatmap_90d, includeHeatmap],
  );

  const defaultSelectedHeatmapDay = useMemo(() => {
    if (!includeHeatmap || heatmap_90d.length === 0) return null;
    return (
      heatmap_90d.find((d) => d.date === dashboard.date) ??
      heatmap_90d[heatmap_90d.length - 1]
    );
  }, [dashboard.date, heatmap_90d, includeHeatmap]);

  const [inspectedDay, setInspectedDay] = useState<HeatmapDay | null>(null);
  const activeHeatmapDay = includeHeatmap
    ? (inspectedDay ?? defaultSelectedHeatmapDay)
    : null;

  const [selectedWeekDay, setSelectedWeekDay] =
    useState<WeeklyPillarDay | null>(null);

  const total7dMinutes = useMemo(
    () =>
      includeWeekly || includeHeatmap
        ? ALL_PILLARS.reduce((acc, p) => acc + (weekly_pillar_totals[p] ?? 0), 0)
        : 0,
    [includeHeatmap, includeWeekly, weekly_pillar_totals],
  );

  const sortedWeeklyTotals = useMemo(() => {
    if (!includeHeatmap) return [];
    return PILLAR_STACK_ORDER.map((pillar) => ({
      pillar,
      minutes: weekly_pillar_totals[pillar] ?? 0,
      percent:
        total7dMinutes > 0
          ? Math.round(((weekly_pillar_totals[pillar] ?? 0) / total7dMinutes) * 100)
          : 0,
    }))
      .filter((entry) => entry.minutes > 0)
      .sort((a, b) => b.minutes - a.minutes);
  }, [includeHeatmap, weekly_pillar_totals, total7dMinutes]);

  const activeWeekDay = includeWeekly
    ? (selectedWeekDay ??
      (weekly_pillar_distribution.length > 0
        ? weekly_pillar_distribution[weekly_pillar_distribution.length - 1]
        : null))
    : null;

  // Build SVG Area Curve Geometry for Near 7-Day Trend
  const weeklyChartGeometry = useMemo(() => {
    if (!includeWeekly) return null;
    const days = weekly_pillar_distribution;
    const width = 360;
    const height = 148;
    const padL = 32;
    const padR = 16;
    const padT = 18;
    const padB = 18;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const baselineY = padT + plotH;

    const rawMax = Math.max(0, ...days.map((d) => d.total_minutes || 0));
    const singlePillarTarget = dashboard.pillars.english?.target_minutes ?? 60;
    const dailyTotalTarget = CORE_PILLAR_ORDER.reduce(
      (sum, p) => sum + (dashboard.pillars[p]?.target_minutes ?? 60),
      0,
    );

    const targetRefMinutes =
      rawMax >= dailyTotalTarget * 0.55 ? dailyTotalTarget : singlePillarTarget;
    const chartMax =
      rawMax === 0
        ? Math.max(120, singlePillarTarget * 2)
        : Math.max(
            targetRefMinutes,
            Math.ceil((rawMax * 1.18) / 30) * 30,
          );

    const targetY =
      baselineY - Math.min(1, targetRefMinutes / chartMax) * plotH;

    const nodes = days.map((day, index) => {
      const ratioX = days.length > 1 ? index / (days.length - 1) : 0.5;
      const x = padL + ratioX * plotW;
      const mins = Math.max(0, day.total_minutes || 0);
      const y = baselineY - Math.min(1, mins / chartMax) * plotH;
      const heat = heatmapByDate.get(day.date);
      const xp =
        day.date === dashboard.date
          ? todayXp.totalTodayXp
          : (heat?.xp_earned ?? 0);
      return {
        day,
        index,
        x,
        y,
        mins,
        xp,
        isToday: day.date === dashboard.date,
      };
    });

    const { linePath, areaPath } = buildMonotoneCurvePaths(nodes, baselineY);

    return {
      width,
      height,
      padL,
      padR,
      padT,
      baselineY,
      plotW,
      plotH,
      rawMax,
      chartMax,
      targetRefMinutes,
      targetY,
      nodes,
      linePath,
      areaPath,
    };
  }, [
    dashboard.date,
    dashboard.pillars,
    heatmapByDate,
    includeWeekly,
    todayXp.totalTodayXp,
    weekly_pillar_distribution,
  ]);

  const activeWeekNode = useMemo(() => {
    if (!includeWeekly || !activeWeekDay || !weeklyChartGeometry) return null;
    return (
      weeklyChartGeometry.nodes.find((n) => n.day.date === activeWeekDay.date) ??
      weeklyChartGeometry.nodes[weeklyChartGeometry.nodes.length - 1] ??
      null
    );
  }, [activeWeekDay, includeWeekly, weeklyChartGeometry]);

  const activeWeekXp = activeWeekNode?.xp ?? 0;

  // ==========================================================================
  // 1. Tactile Today Loot Ledger
  // ==========================================================================
  const lootSection = includeLoot ? (
    <section aria-label="今日战利品" className="tactile-card min-w-0 rounded-2xl p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2 pb-3.5">
        <div className="flex items-center gap-2.5">
          <h2 className="text-sm font-bold tracking-tight text-[#f7f8fc]">
            今日战利品
          </h2>
          <span className="rounded-lg border border-white/[0.08] bg-[#131621] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#c4cbe0]">
            {today_loot.length} 条
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {onOpenVault && (
            <button
              type="button"
              onClick={onOpenVault}
              title="前往复利资产库检索全部历史"
              className="btn-tertiary inline-flex min-h-[40px] h-10 items-center gap-1 rounded-[10px] px-2.5 text-xs font-semibold sm:min-h-0 sm:h-8 sm:px-2"
            >
              <Library className="h-3.5 w-3.5 text-[#98a2be]" />
              <span>全部档案</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenQuickLoot}
            title="10 秒极速记录一条复利战果"
            className="btn-secondary inline-flex min-h-[40px] h-10 items-center gap-1.5 rounded-[10px] px-3 text-xs font-semibold sm:min-h-0 sm:h-8 sm:px-2.5"
          >
            <Plus className="h-3.5 w-3.5 stroke-[2.4] text-[#ffb627]" />
            <span>快记</span>
          </button>
        </div>
      </div>

      {groupedLoot.length === 0 ? (
        <div className="tactile-well flex items-center justify-between gap-3 rounded-xl px-4 py-4">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#c4cbe0]">今日暂无战果记录</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#98a2be]">
              完成番茄专注或点击「快记」沉淀第一条复利战果
            </p>
          </div>
        </div>
      ) : (
        <ul className="max-h-[380px] divide-y divide-white/[0.07] overflow-y-auto border-y border-white/[0.08]">
          {groupedLoot.map((row) => {
            const meta = PILLAR_META[row.pillar] ?? PILLAR_META.thinking;
            const canExpand = row.items.length > 1;
            const isExpanded = expandedGroupKeys.has(row.key);

            return (
              <li
                key={row.key}
                className="py-3 transition-colors hover:bg-white/[0.025]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className={`h-2.5 w-2.5 shrink-0 rounded-[3px] ${meta.dotColor}`}
                      />
                      {canExpand ? (
                        <button
                          type="button"
                          onClick={() => toggleExpandGroup(row.key)}
                          className="flex min-h-[40px] min-w-0 items-center gap-2 text-left sm:min-h-0"
                        >
                          <span className="truncate text-[13.5px] font-semibold text-[#f7f8fc] hover:text-white">
                            {row.title}
                          </span>
                          {row.countLabel && (
                            <span className="shrink-0 rounded-md border border-white/[0.09] bg-[#131621] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[#c4cbe0]">
                              {row.countLabel}
                            </span>
                          )}
                          {row.isPr && (
                            <span className="shrink-0 rounded-md border border-[#ffb627]/35 bg-[#ffb627]/16 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#ffc44d]">
                              PR
                            </span>
                          )}
                          <ChevronRight
                            className={`h-3.5 w-3.5 shrink-0 text-[#98a2be] transition-transform ${
                              isExpanded ? 'rotate-90 text-[#ffb627]' : ''
                            }`}
                          />
                        </button>
                      ) : (
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-[13.5px] font-semibold text-[#f7f8fc]">
                            {row.title}
                          </span>
                          {row.countLabel && (
                            <span className="shrink-0 rounded-md border border-white/[0.09] bg-[#131621] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[#c4cbe0]">
                              {row.countLabel}
                            </span>
                          )}
                          {row.isPr && (
                            <span className="shrink-0 rounded-md border border-[#ffb627]/35 bg-[#ffb627]/16 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#ffc44d]">
                              PR
                            </span>
                          )}
                          {row.notionUrl && isValidHttpUrl(row.notionUrl) && (
                            <a
                              href={row.notionUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="在 Notion 中查看"
                              aria-label={`在 Notion 中查看 ${row.title}`}
                              className="-my-2.5 inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-[#98a2be] transition hover:text-[#62b3ff] sm:my-0 sm:min-h-0 sm:min-w-0"
                            >
                              <ExternalLink className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>

                    {row.subtitle && (
                      <p className="mt-0.5 truncate pl-5 text-xs text-[#98a2be]">
                        {row.subtitle}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-baseline gap-2.5 pt-0.5 font-mono tabular-nums">
                    <span className="text-[11px] text-[#98a2be]">
                      {row.latestTime}
                    </span>
                    <span className="min-w-[44px] text-right text-xs font-bold text-[#ffc44d]">
                      +{row.totalXp}
                    </span>
                  </div>
                </div>

                {/* Expanded individual entries for folded items */}
                {canExpand && isExpanded && (
                  <ul className="tactile-well mt-2.5 space-y-1.5 rounded-xl px-3 py-2.5">
                    {row.items.map((sub) => {
                      const fitnessInfo =
                        sub.pillar === 'fitness'
                          ? parseFitnessLootItem(sub)
                          : null;
                      const detail =
                        fitnessInfo?.isWorkoutLog && fitnessInfo.liftDisplay
                          ? `${fitnessInfo.liftDisplay}${
                              fitnessInfo.setsCount > 1
                                ? ` × ${fitnessInfo.setsCount}组`
                                : ''
                            }${fitnessInfo.isPr ? ' · PR' : ''}`
                          : sub.loot_summary || sub.title;

                      return (
                        <li
                          key={sub.id}
                          className="flex items-center justify-between gap-2 text-xs text-[#c4cbe0]"
                        >
                          <span className="truncate">{detail}</span>
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#98a2be]">
                            {formatTimeHHMM(sub.created_at)} ·{' '}
                            <span className="font-semibold text-[#ffc44d]">
                              +{sub.xp_earned}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* Ledger Summary Footer (Unified Today Total XP) */}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 tabular-nums text-[#c4cbe0]">
          <span>专注 {todayFocusedMinutes}m</span>
          {todayXp.focusXp > 0 && (
            <span className="font-mono text-[11px] text-[#98a2be]">
              战果 +{todayXp.lootXp} / 专注 +{todayXp.focusXp}
            </span>
          )}
          {isGrandSlam && (
            <span className="rounded-md border border-[#2dd4a8]/30 bg-[#2dd4a8]/12 px-1.5 py-0.5 text-[11px] font-semibold text-[#3de0b6]">
              今日全满贯
            </span>
          )}
        </div>
        <span
          title="今日总 XP（战果流水 + 番茄专注）"
          className="font-mono font-bold tabular-nums text-[#ffb627]"
        >
          今日总 +{todayXp.totalTodayXp} XP
        </span>
      </div>
    </section>
  ) : null;

  // ==========================================================================
  // 2. Smooth Fey/Gentler-Style 7-Day SVG Area Curve + Interactive Nodes
  // ==========================================================================
  const areaGradId = `weeklyAreaGrad-${chartUid}`;
  const strokeGradId = `weeklyStrokeGrad-${chartUid}`;

  const weeklySection =
    includeWeekly && weeklyChartGeometry ? (
    <section aria-label="近 7 日投入" className="tactile-card min-w-0 rounded-2xl p-4 sm:p-5">
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold tracking-tight text-[#f7f8fc]">
          近 7 日投入趋势
        </h2>
        <span className="rounded-lg border border-white/[0.08] bg-[#131621] px-2.5 py-1 font-mono text-xs tabular-nums text-[#c4cbe0]">
          合计{' '}
          <strong className="font-bold text-[#ffb627]">{total7dMinutes}</strong>
          m
        </span>
      </div>

      {/* Smooth SVG Area Curve Canvas */}
      <div className="tactile-well rounded-xl px-1 pb-2 pt-2.5 sm:px-2.5">
        <svg
          viewBox={`0 0 ${weeklyChartGeometry.width} ${weeklyChartGeometry.height}`}
          className="h-[148px] w-full overflow-visible"
          role="img"
          aria-label={`近 7 日投入趋势曲线，合计 ${total7dMinutes} 分钟`}
        >
          <defs>
            <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffb627" stopOpacity="0.34" />
              <stop offset="58%" stopColor="#ff5c5c" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#ff5c5c" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id={strokeGradId} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#ffb627" />
              <stop offset="55%" stopColor="#ff7c4d" />
              <stop offset="100%" stopColor="#ff5c5c" />
            </linearGradient>
          </defs>

          {/* Subtle Horizontal Gridlines (0%, 50%, 100%) */}
          {[0, 0.5, 1].map((fraction) => {
            const gy =
              weeklyChartGeometry.baselineY -
              fraction * weeklyChartGeometry.plotH;
            const val = Math.round(fraction * weeklyChartGeometry.chartMax);
            return (
              <g key={fraction}>
                <line
                  x1={weeklyChartGeometry.padL}
                  x2={weeklyChartGeometry.width - weeklyChartGeometry.padR}
                  y1={gy}
                  y2={gy}
                  stroke={
                    fraction === 0
                      ? 'rgba(255,255,255,0.12)'
                      : 'rgba(255,255,255,0.06)'
                  }
                  strokeWidth="1"
                  strokeDasharray={fraction === 0 ? undefined : '3 4'}
                />
                <text
                  x={weeklyChartGeometry.padL - 7}
                  y={gy + 3}
                  textAnchor="end"
                  fill="#98a2be"
                  fontSize="9.5"
                  className="font-mono tabular-nums"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* Dashed Target Rhythm Line */}
          <line
            x1={weeklyChartGeometry.padL}
            x2={weeklyChartGeometry.width - weeklyChartGeometry.padR}
            y1={weeklyChartGeometry.targetY}
            y2={weeklyChartGeometry.targetY}
            stroke="rgba(255,182,39,0.34)"
            strokeWidth="1.2"
            strokeDasharray="4 4"
          />
          <text
            x={weeklyChartGeometry.width - weeklyChartGeometry.padR}
            y={weeklyChartGeometry.targetY - 5}
            textAnchor="end"
            fill="#ffc44d"
            fillOpacity="0.82"
            fontSize="9.5"
            className="font-mono tabular-nums"
          >
            基准 {weeklyChartGeometry.targetRefMinutes}m
          </text>

          {/* Selected Day Vertical Cursor Line */}
          {activeWeekNode && (
            <line
              x1={activeWeekNode.x}
              x2={activeWeekNode.x}
              y1={weeklyChartGeometry.padT}
              y2={weeklyChartGeometry.baselineY}
              stroke="rgba(255,182,39,0.32)"
              strokeWidth="1.2"
              strokeDasharray="2 3"
            />
          )}

          {/* Area Gradient Fill */}
          {weeklyChartGeometry.rawMax > 0 && weeklyChartGeometry.areaPath && (
            <path d={weeklyChartGeometry.areaPath} fill={`url(#${areaGradId})`} />
          )}

          {/* Smooth Curve Line (or Crisp Flat Baseline when 0m) */}
          {weeklyChartGeometry.linePath && (
            <path
              d={weeklyChartGeometry.linePath}
              fill="none"
              stroke={
                weeklyChartGeometry.rawMax > 0
                  ? `url(#${strokeGradId})`
                  : 'rgba(255,182,39,0.48)'
              }
              strokeWidth={weeklyChartGeometry.rawMax > 0 ? '2.6' : '2'}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Interactive Circular Nodes + Hover Hit Columns */}
          {weeklyChartGeometry.nodes.map((node) => {
            const isSelected = activeWeekNode?.day.date === node.day.date;
            const colWidth =
              weeklyChartGeometry.nodes.length > 1
                ? weeklyChartGeometry.plotW /
                  (weeklyChartGeometry.nodes.length - 1)
                : weeklyChartGeometry.plotW;

            return (
              <g
                key={node.day.date}
                className="cursor-pointer"
                onMouseEnter={() => setSelectedWeekDay(node.day)}
                onClick={() => setSelectedWeekDay(node.day)}
              >
                <rect
                  x={node.x - colWidth / 2}
                  y={weeklyChartGeometry.padT - 8}
                  width={colWidth}
                  height={weeklyChartGeometry.plotH + 22}
                  fill="transparent"
                />
                {isSelected && (
                  <circle
                    cx={node.x}
                    cy={node.y}
                    r="10"
                    fill="#ffb627"
                    fillOpacity="0.2"
                  />
                )}
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={isSelected ? '5' : '3.8'}
                  fill={
                    isSelected
                      ? '#ffb627'
                      : node.mins > 0
                        ? '#ff7c4d'
                        : '#1d202e'
                  }
                  stroke={
                    isSelected
                      ? '#f7f8fc'
                      : node.mins > 0
                        ? '#ffb627'
                        : '#98a2be'
                  }
                  strokeWidth={isSelected ? '2.2' : '1.8'}
                />
              </g>
            );
          })}
        </svg>

        {/* Accessible 7-Day Interactive Selector Strip (>= 44px mobile touch targets) */}
        <div className="mt-1 grid grid-cols-7 gap-0.5 sm:gap-1">
          {weeklyChartGeometry.nodes.map((node) => {
            const isSelected = activeWeekNode?.day.date === node.day.date;
            return (
              <button
                key={node.day.date}
                type="button"
                onMouseEnter={() => setSelectedWeekDay(node.day)}
                onFocus={() => setSelectedWeekDay(node.day)}
                onClick={() => setSelectedWeekDay(node.day)}
                aria-label={`${node.day.date}：专注 ${node.mins} 分钟，获得 ${node.xp} XP`}
                className={`flex min-h-[44px] min-w-[40px] flex-col items-center justify-center gap-0.5 rounded-lg border px-0.5 py-1 transition sm:min-h-[38px] sm:min-w-0 ${
                  isSelected
                    ? 'border-[#ffb627]/40 bg-[#ffb627]/14 text-[#ffc44d]'
                    : 'border-transparent bg-transparent text-[#98a2be] hover:bg-white/[0.04] hover:text-[#f7f8fc]'
                }`}
              >
                <span className="text-[11px] font-semibold leading-none">
                  {formatShortWeekday(node.day.date)}
                </span>
                <span
                  className={`font-mono text-[10px] leading-none tabular-nums ${
                    isSelected
                      ? 'font-bold text-[#f7f8fc]'
                      : node.mins > 0
                        ? 'text-[#c4cbe0]'
                        : 'text-[#98a2be]'
                  }`}
                >
                  {node.mins > 0 ? `${node.mins}m` : '0m'}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Day Interactive Readout (Minutes + XP + Pillar Breakdown) */}
      {activeWeekDay && (
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
            <span className="font-semibold text-[#f7f8fc]">
              {activeWeekDay.date.slice(5)}
            </span>
            <span className="text-[#c4cbe0]">
              {activeWeekDay.total_minutes}m
            </span>
            <span className="rounded-md border border-[#ffb627]/28 bg-[#ffb627]/14 px-1.5 py-0.5 text-[11px] font-bold text-[#ffc44d]">
              +{activeWeekXp} XP
            </span>
          </div>

          {total7dMinutes === 0 ? (
            <span className="text-[11px] text-[#98a2be]">
              开启任意支柱专注，点亮本周复利曲线
            </span>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums text-[#c4cbe0]">
              {PILLAR_STACK_ORDER.map((p) => {
                const mins = activeWeekDay[p] ?? 0;
                if (mins === 0 && (weekly_pillar_totals[p] ?? 0) === 0) return null;
                return (
                  <span key={p} className="inline-flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 rounded-[3px] ${PILLAR_BAR_COLORS[p]}`}
                    />
                    <span>{PILLAR_META[p].shortLabel}</span>
                    <strong className="font-mono font-semibold text-[#f7f8fc]">
                      {mins}m
                    </strong>
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  ) : null;

  // ==========================================================================
  // 3. 90-Day Compounding Heatmap (.tactile-card + Mango/Coral 5-Step Ramp)
  // ==========================================================================
  const heatmapStudioCard = includeHeatmap ? (
    <section aria-label="90 天复利热力图" className="tactile-card rounded-2xl p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold tracking-tight text-[#f7f8fc]">
            90 天复利热力图
          </h2>
          <p className="mt-0.5 text-[11.5px] text-[#98a2be]">
            近 13 周持续复利密度
          </p>
        </div>

        <div className="flex items-baseline gap-4 tabular-nums">
          <div className="text-right">
            <div className="font-mono text-lg font-bold leading-none text-[#f7f8fc]">
              {activeDays90}
            </div>
            <div className="mt-1 text-[10.5px] text-[#98a2be]">活跃天</div>
          </div>
          <div className="text-right">
            <div className="font-mono text-lg font-bold leading-none text-[#ffb627]">
              {perfectDays90}
            </div>
            <div className="mt-1 text-[10.5px] text-[#98a2be]">满贯天</div>
          </div>
        </div>
      </div>

      {/* Crisp 13×7 Rounded-Square Matrix (Horizontally scrollable bigger cells on mobile) */}
      <div className="mt-4 flex items-start gap-2">
        <div className="flex shrink-0 flex-col justify-between self-stretch py-1 text-[10px] font-medium leading-none text-[#98a2be]">
          <span>日</span>
          <span>三</span>
          <span>六</span>
        </div>

        <div
          ref={heatmapScrollRef}
          className="min-w-0 flex-1 overflow-x-auto pb-1 sm:overflow-visible sm:pb-0"
        >
          <div
            className="grid min-w-[430px] gap-[5px] sm:min-w-0"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, heatmapColumns.length)}, minmax(0, 1fr))`,
            }}
          >
            {heatmapColumns.map((col, colIdx) => (
              <div key={colIdx} className="flex flex-col gap-[5px]">
                {col.map((day, rowIdx) => {
                  if (!day) {
                    return (
                      <div
                        key={`empty-${colIdx}-${rowIdx}`}
                        className="aspect-square w-full rounded-[5px] bg-transparent"
                      />
                    );
                  }
                  const isSelected = activeHeatmapDay?.date === day.date;
                  const isToday = day.date === dashboard.date;
                  return (
                    <button
                      key={day.date}
                      type="button"
                      onMouseEnter={() => setInspectedDay(day)}
                      onFocus={() => setInspectedDay(day)}
                      onClick={() => setInspectedDay(day)}
                      aria-label={`${day.date}：专注 ${day.total_minutes} 分钟，战利品 ${day.logs_count} 条，总 XP +${day.xp_earned}`}
                      className={`aspect-square w-full rounded-[5px] transition-colors focus:outline-none ${
                        HEATMAP_LEVEL_CLASSES[day.level]
                      } ${
                        isToday
                          ? 'ring-[1.5px] ring-[#ffb627] ring-offset-1 ring-offset-[#1d202e]'
                          : isSelected
                            ? 'ring-[1.5px] ring-[#f7f8fc] ring-offset-1 ring-offset-[#1d202e]'
                            : 'hover:brightness-125'
                      }`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="mt-1 text-right text-[10px] text-[#98a2be] sm:hidden">
        ← 左右滑动选择历史日期 →
      </p>

      {/* Selected Day Hover/Click Readout + 5-Step Legend */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3 text-[11.5px]">
        {activeHeatmapDay ? (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 font-mono tabular-nums text-[#c4cbe0]">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#f7f8fc]">
              <span>{activeHeatmapDay.date}</span>
              {activeHeatmapDay.date === dashboard.date && (
                <span className="rounded bg-[#ffb627]/16 px-1 py-0.5 font-sans text-[10px] font-bold leading-none text-[#ffc44d]">
                  今日
                </span>
              )}
            </span>
            <span>{activeHeatmapDay.total_minutes}m</span>
            <span>{activeHeatmapDay.logs_count}项</span>
            <span
              title="当日总 XP（战果流水 + 番茄专注）"
              className="font-bold text-[#ffb627]"
            >
              +{activeHeatmapDay.xp_earned} XP
            </span>
            {onInspectDate && (
              <button
                type="button"
                onClick={() => onInspectDate(activeHeatmapDay.date)}
                className="btn-secondary inline-flex min-h-[40px] h-10 items-center rounded-lg px-2.5 font-sans text-[11px] font-semibold text-[#f7f8fc] sm:min-h-0 sm:h-7 sm:px-2"
              >
                查看当日明细
              </button>
            )}
          </div>
        ) : (
          <span className="text-[#98a2be]">点击或悬停方格查看当日明细</span>
        )}

        <div className="flex items-center gap-1" title="活跃强度由低到高">
          <span className="mr-0.5 text-[10px] text-[#98a2be]">少</span>
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              className={`h-2.5 w-2.5 rounded-[3px] ${HEATMAP_LEVEL_CLASSES[lvl]}`}
            />
          ))}
          <span className="ml-0.5 text-[10px] text-[#98a2be]">多</span>
        </div>
      </div>

      {/* Integrated 7-Day 4-Pillar Balance Breakdown (Always Visible & Diagnostic) */}
      <div className="mt-4 border-t border-white/[0.07] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-[#f7f8fc]">
            近 7 日支柱均衡度
          </span>
          {total7dMinutes > 0 ? (
            <span className="font-mono text-[11px] tabular-nums text-[#c4cbe0]">
              累计 <strong className="text-[#ffb627]">{total7dMinutes}m</strong>
            </span>
          ) : (
            <span className="font-mono text-[11px] tabular-nums text-[#98a2be]">
              周目标{' '}
              {CORE_PILLAR_ORDER.reduce(
                (acc, p) => acc + (dashboard.pillars[p]?.target_minutes ?? 60) * 7,
                0,
              )}
              m
            </span>
          )}
        </div>

        {total7dMinutes > 0 ? (
          <>
            <div className="mt-2.5 flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full border border-white/[0.06] bg-[#131621] p-[1px]">
              {sortedWeeklyTotals.map(({ pillar, minutes }) => {
                const widthPct = (minutes / total7dMinutes) * 100;
                return (
                  <div
                    key={pillar}
                    style={{ width: `${widthPct}%` }}
                    className={`h-full first:rounded-l-full last:rounded-r-full ${PILLAR_BAR_COLORS[pillar]}`}
                    title={`${PILLAR_META[pillar].shortLabel} ${minutes}m`}
                  />
                );
              })}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              {CORE_PILLAR_ORDER.map((pillar) => {
                const mins = weekly_pillar_totals[pillar] ?? 0;
                const weeklyTarget =
                  (dashboard.pillars[pillar]?.target_minutes ?? 60) * 7;
                const share =
                  total7dMinutes > 0
                    ? Math.round((mins / total7dMinutes) * 100)
                    : 0;
                const targetCompletion = Math.min(
                  100,
                  Math.round((mins / Math.max(1, weeklyTarget)) * 100),
                );
                return (
                  <div key={pillar} className="tactile-well rounded-xl p-2.5">
                    <div className="flex items-center justify-between gap-1.5 tabular-nums">
                      <span className="flex items-center gap-1.5 font-semibold text-[#f7f8fc]">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-[3px] ${PILLAR_BAR_COLORS[pillar]}`}
                        />
                        <span>{PILLAR_META[pillar].shortLabel}</span>
                      </span>
                      <span className="font-mono text-[11px] font-bold text-[#c4cbe0]">
                        {mins}m · {share}%
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#1d202e]">
                      <div
                        className={`h-full rounded-full ${PILLAR_BAR_COLORS[pillar]}`}
                        style={{ width: `${targetCompletion}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : (
          <div className="mt-2.5 grid grid-cols-2 gap-2 text-xs">
            {CORE_PILLAR_ORDER.map((pillar) => {
              const weeklyTarget =
                (dashboard.pillars[pillar]?.target_minutes ?? 60) * 7;
              return (
                <div
                  key={pillar}
                  className="tactile-well flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 tabular-nums"
                >
                  <span className="flex items-center gap-1.5 font-medium text-[#c4cbe0]">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-[3px] ${PILLAR_BAR_COLORS[pillar]}`}
                    />
                    <span>{PILLAR_META[pillar].shortLabel}</span>
                  </span>
                  <span className="font-mono text-[11px] text-[#98a2be]">
                    0/{weeklyTarget}m
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  ) : null;

  // Render tailored slice according to `sections`
  if (sections === 'loot') {
    return lootSection;
  }

  if (sections === 'weekly') {
    return weeklySection;
  }

  if (sections === 'heatmap_studio') {
    return (
      <aside aria-label="90 天热力图与趋势分布" className="flex min-w-0 flex-col gap-4">
        {collapsibleAnalyticsOnMobile && (
          <button
            type="button"
            onClick={() => setMobileAnalyticsOpen((open) => !open)}
            aria-expanded={mobileAnalyticsOpen}
            className="tactile-card flex min-h-[52px] items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition hover:border-white/[0.14] lg:hidden"
          >
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#f7f8fc]">
                90 天热力图与 7 日趋势
              </p>
              <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#c4cbe0]">
                活跃 {activeDays90}天 · 满贯 {perfectDays90}天 · 近 7 日 {total7dMinutes}m
              </p>
            </div>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-[#ffb627] transition-transform duration-200 ${
                mobileAnalyticsOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        )}

        <div
          className={
            collapsibleAnalyticsOnMobile
              ? `${mobileAnalyticsOpen ? 'flex' : 'hidden'} flex-col gap-4 lg:flex`
              : 'flex flex-col gap-4'
          }
        >
          {heatmapStudioCard}
          {/* On mobile when collapsible accordion is used, also include the 7-day smooth area curve */}
          {collapsibleAnalyticsOnMobile && (
            <div className="lg:hidden">{weeklySection}</div>
          )}
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="今日战利品与复利统计"
      className="flex min-w-0 flex-col gap-5"
    >
      {sections === 'all' && lootSection}
      {heatmapStudioCard}
      {weeklySection}
    </aside>
  );
});
