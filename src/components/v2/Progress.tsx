'use client';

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
}: {
  stats: OutputStats | null;
  today: string | null;
  highlightToday?: boolean;
  /** 显示最近几周（≤ HEATMAP_WEEKS），窄栏里少显示几周让格子不至于太小 */
  weeks?: number;
}) {
  const shownWeeks = Math.max(1, Math.min(HEATMAP_WEEKS, weeks));
  const all = stats?.heatmap ?? [];
  const cells = all.slice((HEATMAP_WEEKS - shownWeeks) * 7);
  const total = shownWeeks * 7;
  const padded: Array<{ date: string; count: number } | null> = [...cells];
  while (padded.length < total) padded.push(null);
  const totalOutputs = cells.reduce((s, c) => s + c.count, 0);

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
        <div
          role="img"
          aria-label={`最近 ${shownWeeks} 周共输出 ${totalOutputs} 条`}
          className="grid min-w-0 flex-1 grid-flow-col grid-rows-7 gap-[3px]"
          style={{ gridTemplateColumns: `repeat(${shownWeeks}, minmax(0, 1fr))` }}
        >
          {padded.map((c, i) =>
            c ? (
              <span
                key={c.date}
                title={`${c.date} · ${c.count} 条`}
                className={cx(
                  'aspect-square rounded-[2px]',
                  `v2-heat-${level(c.count)}`,
                  highlightToday && c.date === today && 'v2-cell-pop',
                )}
              />
            ) : (
              <span key={`pad-${i}`} className="aspect-square" />
            ),
          )}
        </div>
      </div>
      <figcaption className="mt-2 flex items-center justify-between text-[12px] text-v2-ink-3">
        <span>
          最近 {shownWeeks} 周 · <span className="v2-num">{totalOutputs}</span> 条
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
