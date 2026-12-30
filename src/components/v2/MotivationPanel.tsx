'use client';

import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import type { WeeklyInsightsResponse } from '@/types/compound';
import { TWO_MINUTE_ICEBREAKERS } from '@/lib/atomic-habits';
import { fetchWeeklyInsights } from '@/lib/v2/client';
import { PILLAR_LABELS_CN } from '@/lib/v2/extended';
import { formatMinutes } from '@/lib/v2/output';
import { pickMinimalActionPillar } from '@/lib/v2/v23';
import { useV2 } from './context';
import { WeeklyPillarChart } from './WeeklyPillarChart';
import { Button } from './ui';

export function MotivationPanel({
  onCloseSheet,
  weeklyInsights,
}: {
  onCloseSheet?: () => void;
  weeklyInsights?: WeeklyInsightsResponse | null;
}) {
  const { dashboard, dashboardLoading, data, pomodoro, toast } = useV2();
  const [fetchedInsights, setFetchedInsights] = useState<WeeklyInsightsResponse | null>(null);

  useEffect(() => {
    if (weeklyInsights !== undefined) return;
    let cancelled = false;
    void fetchWeeklyInsights()
      .then((res) => {
        if (!cancelled && res.ok) setFetchedInsights(res.data);
      })
      .catch(() => {
        // 静默省略上周对比
      });
    return () => {
      cancelled = true;
    };
  }, [weeklyInsights]);

  const insights = weeklyInsights ?? fetchedInsights;

  if (dashboardLoading && !dashboard) {
    return (
      <div aria-hidden className="space-y-3 py-2">
        <div className="v2-skeleton h-24 w-full" />
        <div className="v2-skeleton h-4 w-52" />
      </div>
    );
  }

  const weekOutputs = data?.stats.week_outputs ?? insights?.summary.current_logs ?? 0;
  const weekMinutes = data?.stats.week_minutes ?? insights?.summary.current_minutes ?? 0;
  const streakDays = dashboard?.stats.current_streak ?? data?.stats.streak_days ?? 0;

  let deltaText = '';
  if (insights?.summary) {
    const diff = insights.summary.current_minutes - insights.summary.prev_minutes;
    if (diff > 0) deltaText = `较上周 +${diff} 分钟`;
    else if (diff < 0) deltaText = `较上周 ${diff} 分钟`;
    else if (insights.summary.current_minutes > 0) deltaText = '与上周持平';
  }

  const minimalPillar = pickMinimalActionPillar(dashboard?.pillars);
  const icebreaker = minimalPillar ? TWO_MINUTE_ICEBREAKERS[minimalPillar] : null;

  function handleStartTwoMin() {
    if (!minimalPillar) return;
    pomodoro.start(minimalPillar, 2);
    toast(`${PILLAR_LABELS_CN[minimalPillar]} 2 分钟计时已开始，先动起来`, 'success');
    onCloseSheet?.();
  }

  return (
    <div className="space-y-5">
      <WeeklyPillarChart
        weekly={dashboard?.weekly_pillar_distribution ?? []}
        totals={dashboard?.weekly_pillar_totals ?? null}
        today={dashboard?.date ?? data?.today ?? null}
      />

      {/* 动力摘要行 */}
      <p className="v2-num flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-v2-ink-2">
        <span>
          本周产出 <strong className="font-semibold text-v2-ink">{weekOutputs}</strong> 条
        </span>
        <span aria-hidden="true" className="text-v2-ink-3">·</span>
        <span>
          本周学习 <strong className="font-semibold text-v2-ink">{formatMinutes(weekMinutes)}</strong>
        </span>
        <span aria-hidden="true" className="text-v2-ink-3">·</span>
        <span>
          连续 <strong className="font-semibold text-v2-ink">{streakDays}</strong> 天
        </span>
        {deltaText && (
          <>
            <span aria-hidden="true" className="text-v2-ink-3">·</span>
            <span className="text-v2-accent-ink">{deltaText}</span>
          </>
        )}
      </p>

      {/* 今日最小动作建议 */}
      {dashboard && (
        <div className="border-t border-v2-line pt-4">
          {minimalPillar && icebreaker ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-v2-ink">
                  今日最小动作 · {PILLAR_LABELS_CN[minimalPillar]}：{icebreaker.label}
                </p>
                <p className="mt-0.5 text-[13px] text-v2-ink-3">{icebreaker.microAction}</p>
              </div>
              <Button
                size="md"
                variant="secondary"
                icon={<Play className="h-3.5 w-3.5" />}
                onClick={handleStartTwoMin}
                className="shrink-0"
              >
                开始 2 分钟
              </Button>
            </div>
          ) : (
            <p className="text-[14px] text-v2-ink-2">今天四栏都有进展</p>
          )}
        </div>
      )}
    </div>
  );
}
