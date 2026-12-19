'use client';

import { useMemo, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  ChevronDown,
  ExternalLink,
  Plus,
  Receipt,
  Sparkles,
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
  isValidHttpUrl,
} from './ui-meta';

interface MotivationPanelProps {
  dashboard: DashboardResponse;
  onOpenQuickLoot: () => void;
  /** 手机端默认折叠 90 天热力图与 7 日分布，避免首屏过长；桌面端始终展开 */
  collapsibleAnalyticsOnMobile?: boolean;
}

const HEATMAP_LEVEL_CLASSES: Record<HeatmapDay['level'], string> = {
  0: 'bg-zinc-900/95 border-zinc-800/80',
  1: 'bg-emerald-950 border-emerald-800/70',
  2: 'bg-emerald-800/80 border-emerald-600/60',
  3: 'bg-emerald-500/85 border-emerald-400/70',
  4: 'bg-emerald-400 border-amber-400 ring-1 ring-amber-400/70 shadow-[0_0_8px_rgba(245,158,11,0.38)]',
};

const PILLAR_STACK_ORDER: readonly Pillar[] = [
  'english',
  'coding',
  'reading',
  'fitness',
  'thinking',
];

const PILLAR_BAR_COLORS: Record<Pillar, string> = {
  english: 'bg-sky-400',
  coding: 'bg-violet-400',
  reading: 'bg-amber-400',
  fitness: 'bg-emerald-400',
  thinking: 'bg-rose-400',
};

export function MotivationPanel({
  dashboard,
  onOpenQuickLoot,
  collapsibleAnalyticsOnMobile = false,
}: MotivationPanelProps) {
  const [mobileAnalyticsOpen, setMobileAnalyticsOpen] = useState(false);
  const {
    date,
    today_loot,
    overall_progress_percent,
    heatmap_90d,
    weekly_pillar_distribution,
    weekly_pillar_totals,
  } = dashboard;

  const isGrandSlam = Math.round(overall_progress_percent) >= 100;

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

  // Organize 90 days into columns of 7 rows (GitHub style, aligned to weekday)
  const heatmapColumns = useMemo(() => {
    const days = heatmap_90d.slice(-90);
    if (days.length === 0) return [] as Array<Array<HeatmapDay | null>>;

    const firstDateParts = days[0].date.split('-').map(Number);
    const firstDayOfWeek =
      firstDateParts.length === 3 && !firstDateParts.some(Number.isNaN)
        ? new Date(
            firstDateParts[0],
            firstDateParts[1] - 1,
            firstDateParts[2],
          ).getDay()
        : 0;

    // Pad leading cells so Sunday=0 .. Saturday=6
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
    const peak = Math.max(
      60,
      ...weekly_pillar_distribution.map((d) => d.total_minutes || 0),
    );
    return peak;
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

  return (
    <aside
      aria-label="双引擎激励看板"
      className="flex min-w-0 flex-col gap-4"
    >
      {/* ================================================================== */}
      {/* ENGINE 1: Today's Loot Receipt (Thermal Receipt / Mission Clear)   */}
      {/* ================================================================== */}
      <section className="relative overflow-hidden rounded-2xl border border-zinc-800/90 bg-[#101013] shadow-[0_14px_40px_-16px_rgba(0,0,0,0.85)]">
        {/* Subtle perforated receipt top */}
        <div className="receipt-serrated-top h-1.5 w-full opacity-90" />

        <div className="px-4 pb-4 pt-3 sm:px-5">
          {/* Receipt Header */}
          <div className="flex items-start justify-between gap-2 border-b border-dashed border-zinc-800 pb-3">
            <div>
              <div className="flex items-center gap-1.5">
                <Receipt className="h-4 w-4 text-amber-400" />
                <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
                  今日战利品小票
                </h2>
              </div>
              <p className="mt-0.5 font-mono text-[10px] tracking-wider text-zinc-500">
                COMPOUNDOS // RECEIPT #{date.replace(/-/g, '')}
              </p>
            </div>

            <button
              type="button"
              onClick={onOpenQuickLoot}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-emerald-500/40 hover:bg-emerald-500/10 hover:text-emerald-200"
            >
              <Plus className="h-3 w-3" />
              <span>快记</span>
            </button>
          </div>

          {/* Itemized Loot Stream */}
          {today_loot.length === 0 ? (
            <div className="my-4 rounded-xl border border-dashed border-zinc-800/90 bg-zinc-950/60 px-4 py-6 text-center">
              <p className="font-mono text-xs text-zinc-400">
                [ 0 ITEMS LOGGED TODAY ]
              </p>
              <p className="mt-1.5 text-xs text-zinc-500">
                完成一轮番茄钟或点击「结账打卡」，在此打印你的第一条复利战果
              </p>
            </div>
          ) : (
            <ul className="my-3 max-h-[300px] space-y-2.5 overflow-y-auto pr-0.5">
              {today_loot.map((item) => {
                const meta = PILLAR_META[item.pillar] ?? PILLAR_META.thinking;
                return (
                  <li
                    key={item.id}
                    className="group rounded-xl border border-zinc-800/70 bg-zinc-950/70 p-2.5 transition hover:border-zinc-700/80"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotColor}`}
                          />
                          <span
                            className={`text-[10px] font-semibold ${meta.accentText}`}
                          >
                            {meta.shortLabel}
                          </span>
                          <span className="font-mono text-[10px] text-zinc-600">
                            {formatTimeHHMM(item.created_at)}
                          </span>
                          {item.notion_url && isValidHttpUrl(item.notion_url) && (
                            <a
                              href={item.notion_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="在 Notion 中查看"
                              className="text-zinc-500 transition hover:text-zinc-200"
                            >
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                        <p className="mt-1 truncate text-xs font-semibold text-zinc-100">
                          {item.title}
                        </p>
                        {item.loot_summary &&
                          item.loot_summary !== item.title && (
                            <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-zinc-400">
                              {item.loot_summary}
                            </p>
                          )}
                      </div>

                      <span className="shrink-0 rounded-md border border-amber-500/25 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-amber-300">
                        +{item.xp_earned} XP
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {/* Receipt Footer & Grand Slam Seal */}
          <div className="relative border-t border-dashed border-zinc-800 pt-3">
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="text-zinc-500">TODAY ITEMS</span>
              <span className="tabular-nums text-zinc-200">
                {today_loot.length} 项 · {todayFocusedMinutes} min
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between font-mono text-xs">
              <span className="text-zinc-500">RECEIPT XP</span>
              <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-amber-300">
                <Sparkles className="h-3 w-3 text-amber-400" />+
                {todayTotalLootXp} XP
              </span>
            </div>

            {/* Grand Slam Stamp */}
            <div className="mt-3 flex items-center justify-between rounded-xl border border-zinc-800/80 bg-zinc-950/75 px-3 py-2">
              {isGrandSlam ? (
                <>
                  <div className="flex items-center gap-2">
                    <Award className="h-4 w-4 text-amber-400" />
                    <span className="text-xs font-semibold text-amber-300">
                      今日全满贯已盖章
                    </span>
                  </div>
                  <span className="-rotate-3 rounded-md border-2 border-amber-400/70 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold tracking-widest text-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.3)]">
                    GRAND SLAM
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[11px] text-zinc-500">
                    全满贯印章进度
                  </span>
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-zinc-300">
                    还差 {Math.max(0, 100 - Math.round(overall_progress_percent))}%
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Subtle perforated receipt bottom */}
        <div className="receipt-serrated-bottom h-1.5 w-full opacity-90" />
      </section>

      {/* Mobile Collapsible Analytics Trigger (V2 Today Slim Mode) */}
      {collapsibleAnalyticsOnMobile && (
        <button
          type="button"
          onClick={() => setMobileAnalyticsOpen((open) => !open)}
          aria-expanded={mobileAnalyticsOpen}
          className="surface-card flex items-center justify-between gap-3 rounded-2xl border border-zinc-800/90 px-4 py-3 text-left transition hover:border-zinc-700 lg:hidden"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Activity className="h-4 w-4 shrink-0 text-emerald-400" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-zinc-200">
                90 天复利热力图与 7 日投入
              </p>
              <p className="font-mono text-[10px] text-zinc-500">
                活跃 {activeDays90}d · 全满贯 {perfectDays90}d · 近 7 日 {total7dMinutes}m
              </p>
            </div>
          </div>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200 ${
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
      {/* ================================================================== */}
      {/* ENGINE 2A: 90-Day GitHub-Style Compound Heatmap                    */}
      {/* ================================================================== */}
      <section className="surface-card rounded-2xl border border-zinc-800/90 p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
              90 天复利热力图
            </h2>
          </div>
          <div className="flex items-center gap-2 font-mono text-[10px] tabular-nums text-zinc-400">
            <span>活跃 {activeDays90}d</span>
            <span className="text-zinc-700">·</span>
            <span className="text-amber-300">全满贯 {perfectDays90}d</span>
          </div>
        </div>

        {/* Heatmap Grid — fits cleanly inside 375px and desktop 35% column */}
        <div className="overflow-x-auto pb-1">
          <div
            className="grid w-full gap-[3px]"
            style={{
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
                        className="aspect-square w-full rounded-[3px] bg-transparent"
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
                      className={`aspect-square w-full rounded-[3px] border transition-transform hover:scale-110 focus:outline-none ${
                        HEATMAP_LEVEL_CLASSES[day.level]
                      } ${isSelected ? 'scale-110 ring-1 ring-white/80' : ''}`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        {/* Interactive Inspected Day Telemetry Readout */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-800/80 bg-zinc-950/75 px-3 py-2 text-[11px]">
          {activeHeatmapDay ? (
            <>
              <div className="flex items-center gap-1.5 font-mono">
                <span className="font-semibold text-zinc-200">
                  {activeHeatmapDay.date}
                </span>
                {activeHeatmapDay.level === 4 && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 ring-1 ring-inset ring-amber-400/35">
                    全满贯
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2.5 font-mono tabular-nums text-zinc-400">
                <span>
                  <strong className="text-zinc-100">
                    {activeHeatmapDay.total_minutes}
                  </strong>
                  m
                </span>
                <span>
                  <strong className="text-zinc-100">
                    {activeHeatmapDay.logs_count}
                  </strong>{' '}
                  战果
                </span>
                <span className="text-amber-300">
                  +{activeHeatmapDay.xp_earned} XP
                </span>
              </div>
            </>
          ) : (
            <span className="text-zinc-500">悬停或点击方格查看当日复利数据</span>
          )}
        </div>

        {/* Compact Legend */}
        <div className="mt-2.5 flex items-center justify-between text-[10px] text-zinc-500">
          <span>低活跃</span>
          <div className="flex items-center gap-1.5">
            {([0, 1, 2, 3, 4] as const).map((lvl) => (
              <span
                key={lvl}
                title={lvl === 4 ? '全满贯完美日' : `强度 ${lvl}`}
                className={`h-2.5 w-2.5 rounded-[2px] border ${HEATMAP_LEVEL_CLASSES[lvl]}`}
              />
            ))}
          </div>
          <span className="text-amber-400/90">金边=全满贯</span>
        </div>
      </section>

      {/* ================================================================== */}
      {/* ENGINE 2B: Last 7 Days Pillar Distribution Stacked Bar Chart       */}
      {/* ================================================================== */}
      <section className="surface-card rounded-2xl border border-zinc-800/90 p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-amber-400" />
            <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
              近 7 日支柱投入分布
            </h2>
          </div>
          <span className="font-mono text-[11px] tabular-nums text-zinc-400">
            总计 <strong className="text-zinc-100">{total7dMinutes}</strong>m
          </span>
        </div>

        {/* 7-Day Vertical Stacked Bars */}
        <div className="grid grid-cols-7 gap-2 pt-2">
          {weekly_pillar_distribution.map((day) => {
            const totalHeightPct =
              maxWeeklyMinutes > 0
                ? Math.min(100, Math.round((day.total_minutes / maxWeeklyMinutes) * 100))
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
                <span className="font-mono text-[10px] tabular-nums text-zinc-500 group-hover:text-zinc-200">
                  {day.total_minutes > 0 ? day.total_minutes : '·'}
                </span>

                <div
                  className={`flex h-28 w-full max-w-[28px] flex-col justify-end overflow-hidden rounded-lg border bg-zinc-950/90 p-0.5 transition ${
                    isSelected
                      ? 'border-zinc-500/80 bg-zinc-900'
                      : 'border-zinc-800/80 group-hover:border-zinc-700'
                  }`}
                >
                  {day.total_minutes > 0 ? (
                    <div
                      className="flex w-full flex-col-reverse gap-[1px] overflow-hidden rounded-[5px]"
                      style={{
                        height: `${Math.max(8, totalHeightPct)}%`,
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
                            className={`w-full ${PILLAR_BAR_COLORS[p]} opacity-90`}
                          />
                        );
                      })}
                    </div>
                  ) : (
                    <div className="h-1 w-full rounded bg-zinc-800/60" />
                  )}
                </div>

                <span
                  className={`font-mono text-[10px] ${
                    isSelected
                      ? 'font-semibold text-amber-300'
                      : 'text-zinc-500'
                  }`}
                >
                  {formatShortWeekday(day.date)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Selected Day Breakdown */}
        {activeWeekDay && (
          <div className="mt-3 rounded-xl border border-zinc-800/80 bg-zinc-950/75 px-3 py-2">
            <div className="mb-1.5 flex items-center justify-between font-mono text-[11px]">
              <span className="text-zinc-300">{activeWeekDay.date} 明细</span>
              <span className="tabular-nums text-zinc-400">
                共 {activeWeekDay.total_minutes} min
              </span>
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {PILLAR_STACK_ORDER.map((p) => (
                <span
                  key={p}
                  className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums text-zinc-400"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${PILLAR_BAR_COLORS[p]}`}
                  />
                  <span>{PILLAR_META[p].shortLabel}</span>
                  <strong className="text-zinc-200">{activeWeekDay[p]}m</strong>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* 7-Day Pillar Totals Legend */}
        <div className="mt-3 grid grid-cols-2 gap-1.5 sm:grid-cols-5 lg:grid-cols-2 xl:grid-cols-3">
          {PILLAR_STACK_ORDER.map((p) => (
            <div
              key={p}
              className="flex items-center justify-between rounded-lg border border-zinc-800/70 bg-zinc-900/50 px-2 py-1 text-[11px]"
            >
              <span className="flex items-center gap-1.5 text-zinc-400">
                <span
                  className={`h-2 w-2 rounded-full ${PILLAR_BAR_COLORS[p]}`}
                />
                <span>{PILLAR_META[p].shortLabel}</span>
              </span>
              <span className="font-mono font-semibold tabular-nums text-zinc-200">
                {weekly_pillar_totals[p] ?? 0}m
              </span>
            </div>
          ))}
        </div>
      </section>
      </div>
    </aside>
  );
}
