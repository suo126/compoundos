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
  groupTodayLoot,
  isValidHttpUrl,
  parseFitnessLootItem,
} from './ui-meta';

interface MotivationPanelProps {
  dashboard: DashboardResponse;
  onOpenQuickLoot: () => void;
  /** 手机端默认折叠 90 天热力图与 7 日分布，避免首屏过长；桌面端始终展开 */
  collapsibleAnalyticsOnMobile?: boolean;
  /** 可拆分为仅渲染今日战利品（loot）或仅渲染底部统计双卡（analytics），默认 all */
  sections?: 'all' | 'loot' | 'analytics';
}

const HEATMAP_LEVEL_CLASSES: Record<HeatmapDay['level'], string> = {
  0: 'bg-[#1c1e22]',
  1: 'bg-[#3b2f1e]',
  2: 'bg-[#6b4e27]',
  3: 'bg-[#a67633]',
  4: 'bg-[#d99b43]',
};

const PILLAR_STACK_ORDER: readonly Pillar[] = [
  'english',
  'coding',
  'reading',
  'fitness',
  'thinking',
];

const PILLAR_BAR_COLORS: Record<Pillar, string> = {
  english: 'bg-[#7aa2c4]',
  coding: 'bg-[#9b8bc2]',
  reading: 'bg-[#d99b43]',
  fitness: 'bg-[#6fb38a]',
  thinking: 'bg-[#bf838e]',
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

  const todayTotalLootXp = useMemo(
    () => today_loot.reduce((sum, item) => sum + (item.xp_earned || 0), 0),
    [today_loot],
  );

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

  const activeWeekDay =
    selectedWeekDay ??
    (weekly_pillar_distribution.length > 0
      ? weekly_pillar_distribution[weekly_pillar_distribution.length - 1]
      : null);

  const showLoot = sections === 'all' || sections === 'loot';
  const showAnalytics = sections === 'all' || sections === 'analytics';
  const splitAnalyticsRow = sections === 'analytics';

  const heatmapCard = (
    <section className="surface-card flex flex-col justify-between rounded-xl p-4 sm:p-5">
      <div>
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5]">
            90 天热力图
          </h2>
          <div className="flex items-center gap-2 text-[11px] tabular-nums text-[#8a8f98]">
            <span>活跃 {activeDays90}天</span>
            {perfectDays90 > 0 && (
              <span className="text-[#d99b43]">满贯 {perfectDays90}天</span>
            )}
          </div>
        </div>

        {/* Compact proportional matrix — no scrollbar, constrained cell size */}
        <div className="flex items-center gap-2 overflow-hidden">
          <div className="flex shrink-0 flex-col justify-between self-stretch py-0.5 text-[10px] leading-none text-[#5c616b]">
            <span>日</span>
            <span>三</span>
            <span>六</span>
          </div>

          <div
            className="grid flex-1 gap-[3px]"
            style={{
              maxWidth: `${Math.max(1, heatmapColumns.length) * 20}px`,
              gridTemplateColumns: `repeat(${Math.max(1, heatmapColumns.length)}, minmax(0, 1fr))`,
            }}
          >
            {heatmapColumns.map((col, colIdx) => (
              <div key={colIdx} className="flex flex-col gap-[3px]">
                {col.map((day, rowIdx) => {
                  if (!day) {
                    return (
                      <div
                        key={`empty-${colIdx}-${rowIdx}`}
                        className="aspect-square w-full max-w-[17px] rounded-[3px] bg-transparent"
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
                      aria-label={`${day.date}：专注 ${day.total_minutes} 分钟，战利品 ${day.logs_count} 条`}
                      className={`aspect-square w-full max-w-[17px] rounded-[3px] transition-opacity focus:outline-none ${
                        HEATMAP_LEVEL_CLASSES[day.level]
                      } ${
                        isSelected
                          ? 'ring-1 ring-[#f2f3f5]/85'
                          : 'hover:opacity-80'
                      }`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Interactive Selected Day Readout + Compact Legend */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 text-[11px]">
        {activeHeatmapDay ? (
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums text-[#8a8f98]">
            <span className="font-medium text-[#d4d7de]">
              {activeHeatmapDay.date}
            </span>
            <span>{activeHeatmapDay.total_minutes}m</span>
            <span>{activeHeatmapDay.logs_count} 项</span>
            <span className="text-[#d99b43]">+{activeHeatmapDay.xp_earned} XP</span>
          </div>
        ) : (
          <span className="text-[#6c727f]">点击方格查看当日明细</span>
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
    </section>
  );

  const weeklyCard = (
    <section className="surface-card flex flex-col justify-between rounded-xl p-4 sm:p-5">
      <div>
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5]">
            近 7 日投入
          </h2>
          <span className="text-xs tabular-nums text-[#8a8f98]">
            合计 <strong className="font-semibold text-[#f2f3f5]">{total7dMinutes}</strong>m
          </span>
        </div>

        {/* 7-Day Vertical Bars */}
        <div className="grid grid-cols-7 gap-2 pt-1">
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
                className="group flex flex-col items-center gap-1.5 focus:outline-none"
              >
                <span
                  className={`text-[10px] tabular-nums ${
                    isSelected ? 'font-medium text-[#d4d7de]' : 'text-[#6c727f]'
                  }`}
                >
                  {day.total_minutes > 0 ? day.total_minutes : '—'}
                </span>

                <div
                  className={`flex h-24 w-4 flex-col justify-end overflow-hidden rounded-sm bg-[#1c1e22] transition sm:w-6 ${
                    isSelected ? 'ring-1 ring-white/20' : 'opacity-85 group-hover:opacity-100'
                  }`}
                >
                  {day.total_minutes > 0 && (
                    <div
                      className="flex w-full flex-col-reverse gap-[1px]"
                      style={{
                        height: `${Math.max(10, totalHeightPct)}%`,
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
                  className={`text-[10px] ${
                    isSelected
                      ? 'font-medium text-[#f2f3f5]'
                      : 'text-[#6c727f]'
                  }`}
                >
                  {formatShortWeekday(day.date)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Day Inline Breakdown */}
      {activeWeekDay && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 text-[11px]">
          <span className="font-medium tabular-nums text-[#a1a6b0]">
            {activeWeekDay.date.slice(5)}
          </span>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums text-[#8a8f98]">
            {PILLAR_STACK_ORDER.map((p) => {
              const mins = activeWeekDay[p] ?? 0;
              if (mins === 0 && (weekly_pillar_totals[p] ?? 0) === 0) return null;
              return (
                <span key={p} className="inline-flex items-center gap-1">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${PILLAR_BAR_COLORS[p]}`}
                  />
                  <span>{PILLAR_META[p].shortLabel}</span>
                  <strong className="font-medium text-[#d4d7de]">{mins}m</strong>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );

  return (
    <aside
      aria-label={
        sections === 'loot'
          ? '今日战利品'
          : sections === 'analytics'
            ? '90 天热力图与近 7 日投入'
            : '今日战利品与复利统计'
      }
      className="flex min-w-0 flex-col gap-4"
    >
      {/* ================================================================== */}
      {/* 1. Today's Loot Ledger (Compact, De-duplicated, SGT Timezone)      */}
      {/* ================================================================== */}
      {showLoot && (
      <section className="surface-card rounded-xl p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 pb-3">
          <div className="flex items-baseline gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5]">
              今日战利品
            </h2>
            <span className="text-xs tabular-nums text-[#6c727f]">
              {today_loot.length} 条
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenQuickLoot}
            className="inline-flex h-7 items-center gap-1 rounded-md bg-[#1c1e22] px-2.5 text-xs font-medium text-[#d4d7de] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>快记</span>
          </button>
        </div>

        {/* Itemized / Folded Stream */}
        {groupedLoot.length === 0 ? (
          <div className="rounded-lg bg-[#0c0d0f]/60 px-4 py-5 text-center">
            <p className="text-xs text-[#8a8f98]">今日暂无记录</p>
            <p className="mt-1 text-[11px] text-[#5c616b]">
              完成专注或点击「快记」沉淀第一条复利战果
            </p>
          </div>
        ) : (
          <ul className="max-h-[300px] divide-y divide-white/[0.05] overflow-y-auto border-t border-white/[0.06] pr-0.5">
            {groupedLoot.map((row) => {
              const meta = PILLAR_META[row.pillar] ?? PILLAR_META.thinking;
              const canExpand = row.items.length > 1;
              const isExpanded = expandedGroupKeys.has(row.key);

              return (
                <li key={row.key} className="py-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotColor}`}
                        />
                        {canExpand ? (
                          <button
                            type="button"
                            onClick={() => toggleExpandGroup(row.key)}
                            className="flex min-w-0 items-center gap-1.5 text-left"
                          >
                            <span className="truncate text-[13px] font-medium text-[#f2f3f5] hover:text-white">
                              {row.title}
                            </span>
                            {row.countLabel && (
                              <span className="shrink-0 rounded bg-[#1c1e22] px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-[#a1a6b0]">
                                {row.countLabel}
                              </span>
                            )}
                            {row.isPr && (
                              <span className="shrink-0 text-[10px] font-semibold text-[#d99b43]">
                                PR
                              </span>
                            )}
                            <ChevronRight
                              className={`h-3 w-3 shrink-0 text-[#5c616b] transition-transform ${
                                isExpanded ? 'rotate-90 text-[#a1a6b0]' : ''
                              }`}
                            />
                          </button>
                        ) : (
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-[13px] font-medium text-[#f2f3f5]">
                              {row.title}
                            </span>
                            {row.countLabel && (
                              <span className="shrink-0 rounded bg-[#1c1e22] px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-[#a1a6b0]">
                                {row.countLabel}
                              </span>
                            )}
                            {row.isPr && (
                              <span className="shrink-0 text-[10px] font-semibold text-[#d99b43]">
                                PR
                              </span>
                            )}
                            {row.notionUrl && isValidHttpUrl(row.notionUrl) && (
                              <a
                                href={row.notionUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="在 Notion 中查看"
                                className="shrink-0 text-[#6c727f] transition hover:text-[#d4d7de]"
                              >
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        )}
                      </div>

                      {row.subtitle && (
                        <p className="mt-0.5 truncate pl-3.5 text-[11px] text-[#8a8f98]">
                          {row.subtitle}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-baseline gap-2.5 tabular-nums">
                      <span className="text-[11px] text-[#6c727f]">
                        {row.latestTime}
                      </span>
                      <span className="min-w-[42px] text-right text-xs font-medium text-[#d99b43]">
                        +{row.totalXp}
                      </span>
                    </div>
                  </div>

                  {/* Expanded individual entries for folded items */}
                  {canExpand && isExpanded && (
                    <ul className="mt-2 space-y-1 pl-3.5">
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
                            className="flex items-center justify-between gap-2 text-[11px] text-[#8a8f98]"
                          >
                            <span className="truncate">{detail}</span>
                            <span className="shrink-0 tabular-nums text-[#6c727f]">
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

        {/* Quiet Summary Footer */}
        <div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-3 text-xs">
          <div className="flex items-center gap-2 text-[#8a8f98] tabular-nums">
            <span>专注 {todayFocusedMinutes}m</span>
            {isGrandSlam && (
              <span className="font-medium text-[#d99b43]">· 今日全满贯</span>
            )}
          </div>
          <span className="font-semibold tabular-nums text-[#d99b43]">
            +{todayTotalLootXp} XP
          </span>
        </div>
      </section>
      )}

      {/* Mobile Collapsible Analytics Trigger */}
      {showAnalytics && collapsibleAnalyticsOnMobile && (
        <button
          type="button"
          onClick={() => setMobileAnalyticsOpen((open) => !open)}
          aria-expanded={mobileAnalyticsOpen}
          className="surface-card flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-left transition hover:bg-[#181a1f] lg:hidden"
        >
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#f2f3f5]">
              90 天热力图与 7 日分布
            </p>
            <p className="mt-0.5 text-[11px] tabular-nums text-[#6c727f]">
              活跃 {activeDays90} 天 · 全满贯 {perfectDays90} 天 · 近 7 日 {total7dMinutes}m
            </p>
          </div>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-[#6c727f] transition-transform duration-200 ${
              mobileAnalyticsOpen ? 'rotate-180' : ''
            }`}
          />
        </button>
      )}

      {showAnalytics && (
        <div
          className={
            splitAnalyticsRow
              ? collapsibleAnalyticsOnMobile
                ? `${mobileAnalyticsOpen ? 'grid' : 'hidden'} grid-cols-1 gap-4 lg:grid lg:grid-cols-[minmax(0,60fr)_minmax(0,40fr)] lg:gap-5`
                : 'grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,60fr)_minmax(0,40fr)] lg:gap-5'
              : collapsibleAnalyticsOnMobile
                ? `${mobileAnalyticsOpen ? 'flex' : 'hidden'} flex-col gap-4 lg:flex`
                : 'flex flex-col gap-4'
          }
        >
          {splitAnalyticsRow ? (
            <>
              {weeklyCard}
              {heatmapCard}
            </>
          ) : (
            <>
              {heatmapCard}
              {weeklyCard}
            </>
          )}
        </div>
      )}
    </aside>
  );
}
