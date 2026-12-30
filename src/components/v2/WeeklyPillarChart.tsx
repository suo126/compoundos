'use client';

import { useMemo } from 'react';
import {
  DAILY_CORE_PILLARS,
  type DailyCorePillar,
  type Pillar,
  type WeeklyPillarDay,
} from '@/types/compound';
import { PILLAR_LABELS_CN } from '@/lib/v2/extended';
import { buildWeeklyPillarSeries } from '@/lib/v2/v23';
import { PillarEmblemSvg } from '@/components/TactileIcons';
import { cx } from './ui';

const BAR_CLASS: Record<DailyCorePillar, string> = {
  english: 'v2-bar-english',
  coding: 'v2-bar-coding',
  reading: 'v2-bar-reading',
  fitness: 'v2-bar-fitness',
};

export function WeeklyPillarChart({
  weekly,
  totals,
  today,
}: {
  weekly: readonly WeeklyPillarDay[];
  totals?: Partial<Record<Pillar, number>> | null;
  today?: string | null;
}) {
  const series = useMemo(() => buildWeeklyPillarSeries(weekly), [weekly]);

  const effectiveTotals: Record<DailyCorePillar, number> = {
    english: totals?.english ?? series.totals.english,
    coding: totals?.coding ?? series.totals.coding,
    reading: totals?.reading ?? series.totals.reading,
    fitness: totals?.fitness ?? series.totals.fitness,
  };
  const thinkingTotal = totals?.thinking ?? series.totals.thinking;
  const hasAnyMinutes = series.days.some((d) => d.total > 0);

  if (series.days.length === 0 || !hasAnyMinutes) {
    return (
      <p className="py-4 text-[14px] text-v2-ink-3">
        最近 7 天还没有专注记录
      </p>
    );
  }

  const ariaSummary = `最近 7 天四栏分布：英语 ${effectiveTotals.english} 分钟、编程 ${effectiveTotals.coding} 分钟、阅读 ${effectiveTotals.reading} 分钟、健身 ${effectiveTotals.fitness} 分钟`;

  return (
    <div>
      <div
        role="img"
        aria-label={ariaSummary}
        className="grid h-[112px] grid-cols-7 items-end gap-2 pt-2"
      >
        {series.days.map((day) => {
          const isToday = Boolean(today && day.date === today);
          const heightPct = day.total > 0 ? Math.max(8, Math.round((day.total / series.maxTotal) * 100)) : 0;
          return (
            <div key={day.date || day.weekday} className="flex h-full flex-col items-center justify-end gap-1.5">
              <div className="flex w-full flex-1 items-end justify-center">
                {day.total > 0 ? (
                  <div
                    title={`${day.date} · 英语 ${day.english}分 / 编程 ${day.coding}分 / 阅读 ${day.reading}分 / 健身 ${day.fitness}分`}
                    className="flex w-full max-w-[28px] flex-col-reverse overflow-hidden rounded-[4px]"
                    style={{ height: `${heightPct}%` }}
                  >
                    {DAILY_CORE_PILLARS.map((p) => {
                      const val = day[p];
                      if (val <= 0) return null;
                      return (
                        <span
                          key={p}
                          className={cx('block w-full', BAR_CLASS[p])}
                          style={{ flexGrow: val, minHeight: '2px' }}
                        />
                      );
                    })}
                  </div>
                ) : (
                  <span className="block h-[2px] w-full max-w-[28px] rounded-full bg-v2-line" />
                )}
              </div>
              <span
                className={cx(
                  'v2-num text-[11px] leading-none',
                  isToday
                    ? 'font-semibold text-v2-ink underline underline-offset-4'
                    : 'text-v2-ink-3',
                )}
              >
                {day.weekday || day.date.slice(5)}
              </span>
            </div>
          );
        })}
      </div>

      {/* 图例与文字汇总 */}
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-[13px] sm:grid-cols-4">
        {DAILY_CORE_PILLARS.map((p) => (
          <div key={p} className="flex items-center justify-between gap-2 sm:justify-start">
            <dt className="flex items-center gap-1.5 text-v2-ink-2">
              <PillarEmblemSvg pillar={p} className="h-6 w-6 rounded-[8px]" />
              <span>{PILLAR_LABELS_CN[p]}</span>
            </dt>
            <dd className="v2-num font-medium text-v2-ink">{effectiveTotals[p]} 分</dd>
          </div>
        ))}
      </dl>

      {thinkingTotal > 0 && (
        <p className="v2-num mt-2 text-[12px] text-v2-ink-3">
          另含思考 {thinkingTotal} 分钟（未计入四栏堆叠）
        </p>
      )}
    </div>
  );
}
