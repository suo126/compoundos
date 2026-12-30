'use client';

import { useEffect, useRef } from 'react';
import { HEATMAP_WEEKS, formatMinutes, type OutputStats } from '@/lib/v2/output';
import { cx } from './ui';

function level(count: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0) return 0;
  if (count === 1) return 1;
  if (count === 2) return 2;
  if (count === 3) return 3;
  return 4;
}

export function StatsRow({ stats, loading }: { stats: OutputStats | null; loading?: boolean }) {
  const minutes = stats ? formatMinutes(stats.week_minutes) : '';
  const [minNum, ...minRest] = minutes.split(' ');
  const items = [
    { label: '连续输出', value: stats ? String(stats.streak_days) : '–', unit: '天' },
    { label: '本周输出', value: stats ? String(stats.week_outputs) : '–', unit: '条' },
    {
      label: '本周学习',
      value: stats ? (minNum ?? '0') : '–',
      unit: stats ? minRest.join(' ') : '',
    },
  ];
  return (
    <dl className="grid grid-cols-3 divide-x divide-v2-line">
      {items.map((it, i) => (
        <div key={it.label} className={cx('min-w-0', i === 0 ? 'pr-3' : 'px-3')}>
          <dt className="text-[13px] text-v2-ink-3">{it.label}</dt>
          <dd className="mt-1 flex items-baseline gap-1 whitespace-nowrap">
            {loading && !stats ? (
              <span className="v2-skeleton inline-block h-6 w-10" />
            ) : (
              <>
                <span className="v2-num text-[22px] font-semibold leading-none text-v2-ink">{it.value}</span>
                <span className="truncate text-[13px] text-v2-ink-2">{it.unit}</span>
              </>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const WEEKDAY_LABELS = ['一', '', '三', '', '五', '', ''];

export function Heatmap({
  stats,
  today,
  highlightToday,
  weeks = HEATMAP_WEEKS,
  onSelectDate,
  selectedDate,
}: {
  stats: OutputStats | null;
  today: string | null;
  highlightToday?: boolean;
  /** 显示最近几周（≤ HEATMAP_WEEKS），窄栏里少显示几周让格子不至于太小 */
  weeks?: number;
  /** 传入后开启按日期回看交互（WAI-ARIA grid + 手机端横向滚动保证可点尺寸） */
  onSelectDate?: (date: string) => void;
  selectedDate?: string | null;
}) {
  const shownWeeks = Math.max(1, Math.min(HEATMAP_WEEKS, weeks));
  const all = stats?.heatmap ?? [];
  const cells = all.slice((HEATMAP_WEEKS - shownWeeks) * 7);
  const total = shownWeeks * 7;
  const padded: Array<{ date: string; count: number } | null> = [...cells];
  while (padded.length < total) padded.push(null);
  const totalOutputs = cells.reduce((s, c) => s + c.count, 0);

  const interactive = Boolean(onSelectDate);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!interactive) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollLeft = el.scrollWidth;
  }, [interactive, shownWeeks, cells.length]);

  const gridEl = (
    <div
      role={interactive ? 'grid' : 'img'}
      aria-label={
        interactive
          ? `最近 ${shownWeeks} 周输出热力图，点选日期回看当天`
          : `最近 ${shownWeeks} 周共输出 ${totalOutputs} 条`
      }
      className={cx(
        'grid grid-flow-col grid-rows-7 gap-[3px]',
        interactive ? 'w-max lg:w-full' : 'min-w-0 flex-1',
      )}
      style={{ gridTemplateColumns: `repeat(${shownWeeks}, minmax(0, 1fr))` }}
    >
      {padded.map((c, i) => {
        if (!c) {
          return (
            <span
              key={`pad-${i}`}
              className={interactive ? 'h-5 w-5 lg:h-auto lg:w-auto lg:aspect-square' : 'aspect-square'}
            />
          );
        }
        const isSelected = Boolean(selectedDate && selectedDate === c.date);
        const cellCls = cx(
          'rounded-[2px]',
          interactive
            ? 'v2-heat-cell-interactive h-5 w-5 cursor-pointer lg:h-auto lg:w-auto lg:aspect-square'
            : 'aspect-square',
          `v2-heat-${level(c.count)}`,
          highlightToday && c.date === today && 'v2-cell-pop',
          isSelected && 'ring-2 ring-v2-accent ring-offset-1 ring-offset-v2-bg',
        );

        if (interactive && onSelectDate) {
          return (
            <span
              key={c.date}
              role="gridcell"
              tabIndex={0}
              aria-label={`${c.date}，${c.count} 条输出，回看当天`}
              aria-selected={isSelected}
              title={`${c.date} · ${c.count} 条`}
              onClick={() => onSelectDate(c.date)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectDate(c.date);
                }
              }}
              className={cellCls}
            />
          );
        }

        return (
          <span
            key={c.date}
            title={`${c.date} · ${c.count} 条`}
            className={cellCls}
          />
        );
      })}
    </div>
  );

  return (
    <figure className="m-0">
      <div className="flex gap-1.5">
        <div aria-hidden className="grid shrink-0 grid-rows-7 gap-[3px] text-[10px] leading-none text-v2-ink-3">
          {WEEKDAY_LABELS.map((l, i) => (
            <span key={i} className="flex items-center">
              {l}
            </span>
          ))}
        </div>
        {interactive ? (
          <div ref={scrollRef} className="v2-scroll-x min-w-0 flex-1 overflow-x-auto pb-0.5 lg:overflow-visible">
            {gridEl}
          </div>
        ) : (
          gridEl
        )}
      </div>
      <figcaption className="mt-2 flex items-center justify-between text-[12px] text-v2-ink-3">
        <span>
          最近 {shownWeeks} 周 · <span className="v2-num">{totalOutputs}</span> 条
          {interactive && <span className="ml-1.5">· 点选格子回看</span>}
        </span>
        <span className="flex items-center gap-1" aria-hidden>
          少
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className={cx('h-2.5 w-2.5 rounded-[2px]', `v2-heat-${l}`)} />
          ))}
          多
        </span>
      </figcaption>
    </figure>
  );
}
