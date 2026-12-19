'use client';

import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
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
  /** 手机端默认折叠 90 天热力图与 7 日分布，避免首屏过长；桌面端始终展开 */
  collapsibleAnalyticsOnMobile?: boolean;
  /** 可按需独立渲染不同区块（all | loot | weekly | heatmap_studio | analytics） */
  sections?: 'all' | 'loot' | 'weekly' | 'heatmap_studio' | 'analytics';
}

const HEATMAP_LEVEL_CLASSES: Record<HeatmapDay['level'], string> = {
  0: 'bg-white/[0.045]',
  1: 'bg-[#352816]',
  2: 'bg-[#664920]',
  3: 'bg-[#a4732c]',
  4: 'bg-[#e5b15c]',
};

const PILLAR_STACK_ORDER: readonly Pillar[] = [
  'english',
  'coding',
  'reading',
  'fitness',
  'thinking',
];

const PILLAR_BAR_COLORS: Record<Pillar, string> = {
  english: 'bg-[#60a5fa]',
  coding: 'bg-[#a78bfa]',
  reading: 'bg-[#38bdf8]',
  fitness: 'bg-[#34d399]',
  thinking: 'bg-[#e5b15c]',
};

export function MotivationPanel({
  dashboard,
  onOpenQuickLoot,
  collapsibleAnalyticsOnMobile = false,
  sections = 'all',
}: MotivationPanelProps) {
  const [mobileAnalyticsOpen, setMobileAnalyticsOpen] = useState(false);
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

  const isGrandSlam = Math.round(overall_progress_percent) >= 100;

  const groupedLoot = useMemo(() => groupTodayLoot(today_loot), [today_loot]);

  const todayXp = useMemo(() => getTodayXpSummary(dashboard), [dashboard]);

  const todayFocusedMinutes = useMemo(
    () =>
      CORE_PILLAR_ORDER.reduce(
        (sum, p) => sum + (dashboard.pillars[p]?.focused_minutes ?? 0),
        0,
      ),
    [dashboard.pillars],
  );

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
  }, [heatmap_90d]);

  const perfectDays90 = useMemo(
    () => heatmap_90d.filter((d) => d.level === 4).length,
    [heatmap_90d],
  );
  const activeDays90 = useMemo(
    () => heatmap_90d.filter((d) => d.level > 0).length,
    [heatmap_90d],
  );

  const defaultSelectedHeatmapDay = useMemo(() => {
    if (heatmap_90d.length === 0) return null;
    return heatmap_90d[heatmap_90d.length - 1];
  }, [heatmap_90d]);

  const [inspectedDay, setInspectedDay] = useState<HeatmapDay | null>(null);
  const activeHeatmapDay = inspectedDay ?? defaultSelectedHeatmapDay;

  const [selectedWeekDay, setSelectedWeekDay] =
    useState<WeeklyPillarDay | null>(null);

  const maxWeeklyMinutes = useMemo(() => {
    return Math.max(
      60,
      ...weekly_pillar_distribution.map((d) => d.total_minutes || 0),
    );
  }, [weekly_pillar_distribution]);

  const total7dMinutes = useMemo(
    () =>
      ALL_PILLARS.reduce((acc, p) => acc + (weekly_pillar_totals[p] ?? 0), 0),
    [weekly_pillar_totals],
  );

  const sortedWeeklyTotals = useMemo(() => {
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
  }, [weekly_pillar_totals, total7dMinutes]);

  const activeWeekDay =
    selectedWeekDay ??
    (weekly_pillar_distribution.length > 0
      ? weekly_pillar_distribution[weekly_pillar_distribution.length - 1]
      : null);

  // ==========================================================================
  // 1. Open Canvas Loot Ledger (Zero Heavy Outer Box!)
  // ==========================================================================
  const lootSection = (
    <section aria-label="今日战利品" className="min-w-0">
      <div className="flex items-center justify-between gap-2 pb-3">
        <div className="flex items-baseline gap-2.5">
          <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5]">
            今日战利品
          </h2>
          <span className="font-mono text-xs tabular-nums text-[#8e95a2]">
            {today_loot.length} 条
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenQuickLoot}
          title="10 秒极速记录一条复利战果"
          className="btn-secondary inline-flex h-10 items-center gap-1 rounded-lg px-3 text-xs font-medium transition active:scale-95 sm:h-7 sm:rounded-md sm:px-2.5"
        >
          <Plus className="h-3.5 w-3.5 text-[#e5b15c]" />
          <span>快记</span>
        </button>
      </div>

      {groupedLoot.length === 0 ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#141518] px-4 py-3.5">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#bcc2ce]">今日暂无战果记录</p>
            <p className="mt-0.5 text-[11px] text-[#8e95a2]">
              完成番茄专注或点击「快记」沉淀第一条复利记录
            </p>
          </div>
        </div>
      ) : (
        <ul className="max-h-[360px] divide-y divide-white/[0.06] overflow-y-auto border-y border-white/[0.08]">
          {groupedLoot.map((row) => {
            const meta = PILLAR_META[row.pillar] ?? PILLAR_META.thinking;
            const canExpand = row.items.length > 1;
            const isExpanded = expandedGroupKeys.has(row.key);

            return (
              <li
                key={row.key}
                className="py-3 transition-colors hover:bg-white/[0.02]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotColor}`}
                      />
                      {canExpand ? (
                        <button
                          type="button"
                          onClick={() => toggleExpandGroup(row.key)}
                          className="flex min-w-0 items-center gap-2 text-left"
                        >
                          <span className="truncate text-[13.5px] font-medium text-[#f2f3f5] hover:text-white">
                            {row.title}
                          </span>
                          {row.countLabel && (
                            <span className="shrink-0 rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[#bcc2ce]">
                              {row.countLabel}
                            </span>
                          )}
                          {row.isPr && (
                            <span className="shrink-0 rounded bg-[#d99b43]/18 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#e5b15c]">
                              PR
                            </span>
                          )}
                          <ChevronRight
                            className={`h-3.5 w-3.5 shrink-0 text-[#8e95a2] transition-transform ${
                              isExpanded ? 'rotate-90 text-[#e5b15c]' : ''
                            }`}
                          />
                        </button>
                      ) : (
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-[13.5px] font-medium text-[#f2f3f5]">
                            {row.title}
                          </span>
                          {row.countLabel && (
                            <span className="shrink-0 rounded bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[#bcc2ce]">
                              {row.countLabel}
                            </span>
                          )}
                          {row.isPr && (
                            <span className="shrink-0 rounded bg-[#d99b43]/18 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#e5b15c]">
                              PR
                            </span>
                          )}
                          {row.notionUrl && isValidHttpUrl(row.notionUrl) && (
                            <a
                              href={row.notionUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="在 Notion 中查看"
                              className="shrink-0 text-[#8e95a2] transition hover:text-[#f2f3f5]"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      )}
                    </div>

                    {row.subtitle && (
                      <p className="mt-0.5 truncate pl-4 text-xs text-[#9aa0ad]">
                        {row.subtitle}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-baseline gap-3 font-mono tabular-nums">
                    <span className="text-[11px] text-[#8e95a2]">
                      {row.latestTime}
                    </span>
                    <span className="min-w-[44px] text-right text-xs font-medium text-[#e5b15c]">
                      +{row.totalXp}
                    </span>
                  </div>
                </div>

                {/* Expanded individual entries for folded items */}
                {canExpand && isExpanded && (
                  <ul className="mt-2.5 space-y-1.5 pl-4">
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
                          className="flex items-center justify-between gap-2 text-xs text-[#bcc2ce]"
                        >
                          <span className="truncate">{detail}</span>
                          <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#8e95a2]">
                            {formatTimeHHMM(sub.created_at)} · +{sub.xp_earned}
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

      {/* Quiet Ledger Summary Footer (Unified Today Total XP) */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-[#9aa0ad] tabular-nums">
          <span>专注 {todayFocusedMinutes}m</span>
          {todayXp.focusXp > 0 && (
            <span className="font-mono text-[11px] text-[#8e95a2]">
              · 战果 +{todayXp.lootXp} / 专注 +{todayXp.focusXp}
            </span>
          )}
          {isGrandSlam && (
            <span className="font-medium text-[#34d399]">· 今日全满贯</span>
          )}
        </div>
        <span
          title="今日总 XP（战果流水 + 番茄专注）"
          className="font-mono font-semibold tabular-nums text-[#e5b15c]"
        >
          今日总 +{todayXp.totalTodayXp} XP
        </span>
      </div>
    </section>
  );

  // ==========================================================================
  // 2. Open Canvas 7-Day Trend Bar Chart (Zero Enclosing Box!)
  // ==========================================================================
  const weeklySection = (
    <section aria-label="近 7 日投入" className="min-w-0">
      <div className="mb-4 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5]">
          近 7 日投入
        </h2>
        <span className="font-mono text-xs tabular-nums text-[#9aa0ad]">
          合计 <strong className="font-semibold text-[#f2f3f5]">{total7dMinutes}</strong>m
        </span>
      </div>

      {/* 7-Day Vertical Bars */}
      <div className="grid grid-cols-7 gap-2.5 pt-1">
        {weekly_pillar_distribution.map((day) => {
          const totalHeightPct =
            maxWeeklyMinutes > 0
              ? Math.min(
                  100,
                  Math.round((day.total_minutes / maxWeeklyMinutes) * 100),
                )
              : 0;
          const isSelected = activeWeekDay?.date === day.date;

          return (
            <button
              key={day.date}
              type="button"
              onMouseEnter={() => setSelectedWeekDay(day)}
              onFocus={() => setSelectedWeekDay(day)}
              onClick={() => setSelectedWeekDay(day)}
              className="group flex flex-col items-center gap-2 focus:outline-none"
            >
              <span
                className={`font-mono text-[10px] tabular-nums ${
                  isSelected ? 'font-medium text-[#f2f3f5]' : 'text-[#8e95a2]'
                }`}
              >
                {day.total_minutes > 0 ? day.total_minutes : '—'}
              </span>

              <div
                className={`flex h-24 w-5 flex-col justify-end overflow-hidden rounded-md bg-white/[0.045] transition sm:w-7 ${
                  isSelected
                    ? 'ring-1 ring-[#e5b15c]/60'
                    : 'opacity-85 group-hover:opacity-100'
                }`}
              >
                {day.total_minutes > 0 && (
                  <div
                    className="flex w-full flex-col-reverse gap-[1px]"
                    style={{
                      height: `${Math.max(12, totalHeightPct)}%`,
                    }}
                  >
                    {PILLAR_STACK_ORDER.map((p) => {
                      const mins = day[p] ?? 0;
                      if (mins <= 0) return null;
                      const segPct = (mins / day.total_minutes) * 100;
                      return (
                        <div
                          key={p}
                          style={{ height: `${segPct}%` }}
                          className={`w-full ${PILLAR_BAR_COLORS[p]}`}
                        />
                      );
                    })}
                  </div>
                )}
              </div>

              <span
                className={`text-[11px] ${
                  isSelected
                    ? 'font-medium text-[#f2f3f5]'
                    : 'text-[#8e95a2]'
                }`}
              >
                {formatShortWeekday(day.date)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected Day Inline Breakdown */}
      {activeWeekDay && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3 text-[11px]">
          <span className="font-mono font-medium tabular-nums text-[#9aa0ad]">
            {activeWeekDay.date.slice(5)}
          </span>
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 tabular-nums text-[#9aa0ad]">
            {PILLAR_STACK_ORDER.map((p) => {
              const mins = activeWeekDay[p] ?? 0;
              if (mins === 0 && (weekly_pillar_totals[p] ?? 0) === 0) return null;
              return (
                <span key={p} className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${PILLAR_BAR_COLORS[p]}`}
                  />
                  <span>{PILLAR_META[p].shortLabel}</span>
                  <strong className="font-mono font-medium text-[#f2f3f5]">
                    {mins}m
                  </strong>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );

  // ==========================================================================
  // 3. Sculpted Obsidian Studio Panel (90d Warm-Amber Heatmap + Pillar Split)
  // ==========================================================================
  const heatmapStudioCard = (
    <section className="surface-glass rounded-2xl p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5]">
            90 天复利热力图
          </h2>
          <p className="mt-0.5 text-[11px] text-[#8e95a2]">
            近 13 周持续复利密度
          </p>
        </div>

        <div className="flex items-baseline gap-4 tabular-nums">
          <div className="text-right">
            <div className="text-lg font-semibold leading-none text-[#f2f3f5]">
              {activeDays90}
            </div>
            <div className="mt-1 text-[10px] text-[#8e95a2]">活跃天</div>
          </div>
          <div className="text-right">
            <div className="text-lg font-semibold leading-none text-[#e5b15c]">
              {perfectDays90}
            </div>
            <div className="mt-1 text-[10px] text-[#8e95a2]">满贯天</div>
          </div>
        </div>
      </div>

      {/* Compact Proportional Matrix — Warm Amber Levels, Zero Scrollbar */}
      <div className="mt-4 flex items-center gap-2 overflow-hidden">
        <div className="flex shrink-0 flex-col justify-between self-stretch py-0.5 text-[10px] leading-none text-[#8e95a2]">
          <span>日</span>
          <span>三</span>
          <span>六</span>
        </div>

        <div
          className="grid flex-1 gap-[5px]"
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
                      className="aspect-square w-full rounded-[4px] bg-transparent"
                    />
                  );
                }
                const isSelected = activeHeatmapDay?.date === day.date;
                return (
                  <button
                    key={day.date}
                    type="button"
                    onMouseEnter={() => setInspectedDay(day)}
                    onFocus={() => setInspectedDay(day)}
                    onClick={() => setInspectedDay(day)}
                    aria-label={`${day.date}：专注 ${day.total_minutes} 分钟，战利品 ${day.logs_count} 条，总 XP +${day.xp_earned}`}
                    className={`aspect-square w-full rounded-[4px] transition-all focus:outline-none ${
                      HEATMAP_LEVEL_CLASSES[day.level]
                    } ${
                      isSelected
                        ? 'ring-1 ring-[#f2f3f5] ring-offset-1 ring-offset-[#141518]'
                        : 'hover:brightness-125'
                    }`}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Selected Day Readout + Legend */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3 text-[11px]">
        {activeHeatmapDay ? (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono tabular-nums text-[#9aa0ad]">
            <span className="font-medium text-[#f2f3f5]">
              {activeHeatmapDay.date}
            </span>
            <span>{activeHeatmapDay.total_minutes}m</span>
            <span>{activeHeatmapDay.logs_count}项</span>
            <span
              title="当日总 XP（战果流水 + 番茄专注）"
              className="text-[#e5b15c]"
            >
              总 +{activeHeatmapDay.xp_earned} XP
            </span>
          </div>
        ) : (
          <span className="text-[#8e95a2]">点击方格查看当日明细</span>
        )}

        <div className="flex items-center gap-1" title="活跃强度由低到高">
          {([0, 1, 2, 3, 4] as const).map((lvl) => (
            <span
              key={lvl}
              className={`h-2.5 w-2.5 rounded-[2px] ${HEATMAP_LEVEL_CLASSES[lvl]}`}
            />
          ))}
        </div>
      </div>

      {/* Integrated 7-Day Pillar Proportion Bar */}
      {total7dMinutes > 0 && (
        <div className="mt-5 border-t border-white/[0.07] pt-4">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-[#e6e8ec]">
              近 7 日支柱分布
            </span>
            <span className="font-mono text-[11px] tabular-nums text-[#8e95a2]">
              {total7dMinutes}m 总计
            </span>
          </div>

          <div className="mt-2.5 flex h-2 w-full gap-[2px] overflow-hidden rounded-full bg-white/[0.06]">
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

          <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
            {sortedWeeklyTotals.map(({ pillar, minutes, percent }) => (
              <div
                key={pillar}
                className="flex items-center justify-between gap-2 tabular-nums"
              >
                <span className="flex items-center gap-2 text-[#bcc2ce]">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${PILLAR_BAR_COLORS[pillar]}`}
                  />
                  <span>{PILLAR_META[pillar].shortLabel}</span>
                </span>
                <span className="font-mono text-[11px] text-[#e6e8ec]">
                  {minutes}m
                  <span className="ml-1 text-[#8e95a2]">{percent}%</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );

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
            className="surface-glass flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-left transition hover:bg-white/[0.04] lg:hidden"
          >
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#f2f3f5]">
                90 天热力图与 7 日分布
              </p>
              <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#9aa0ad]">
                活跃 {activeDays90}天 · 满贯 {perfectDays90}天 · 近 7 日 {total7dMinutes}m
              </p>
            </div>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-[#9aa0ad] transition-transform duration-200 ${
                mobileAnalyticsOpen ? 'rotate-180' : ''
              }`}
            />
          </button>
        )}

        <div
          className={
            collapsibleAnalyticsOnMobile
              ? `${mobileAnalyticsOpen ? 'flex' : 'hidden'} flex-col gap-5 lg:flex`
              : 'flex flex-col gap-5'
          }
        >
          {heatmapStudioCard}
          {/* On mobile when expanded, also include the 7-day stacked bars */}
          <div className="surface-glass rounded-2xl p-4 lg:hidden">
            {weeklySection}
          </div>
        </div>
      </aside>
    );
  }

  return (
    <aside
      aria-label="今日战利品与复利统计"
      className="flex min-w-0 flex-col gap-6"
    >
      {sections === 'all' && lootSection}
      {heatmapStudioCard}
      <div className="surface-glass rounded-2xl p-5">{weeklySection}</div>
    </aside>
  );
}
