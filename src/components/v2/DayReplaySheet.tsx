'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, PenLine, RotateCcw } from 'lucide-react';
import type { GetVaultResponse } from '@/types/compound';
import { fetchVaultDay } from '@/lib/v2/client';
import { PILLAR_LABELS_CN } from '@/lib/v2/extended';
import { formatClockTime, summarizeDayReplay } from '@/lib/v2/v23';
import { useV2 } from './context';
import { Button, SectionLabel, Sheet, Tag, relativeDay } from './ui';

export function DayReplaySheet({
  date,
  onClose,
}: {
  date: string | null;
  onClose: () => void;
}) {
  if (!date) return null;
  return <DayReplaySheetInner key={date} date={date} onClose={onClose} />;
}

function DayReplaySheetInner({
  date,
  onClose,
}: {
  date: string;
  onClose: () => void;
}) {
  const { data, navigate, toast } = useV2();
  const [vault, setVault] = useState<GetVaultResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetchVaultDay(date);
    if (res.ok) {
      setVault(res.data);
    } else if (res.status !== 401) {
      setError(res.error);
    }
    setLoading(false);
  }, [date]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const items = useMemo(() => vault?.items ?? [], [vault?.items]);
  const sessions = useMemo(() => vault?.day_sessions ?? [], [vault?.day_sessions]);
  const summary = useMemo(() => summarizeDayReplay(items, sessions), [items, sessions]);
  const firstCardId = useMemo(
    () => items.find((i) => !i.is_micro_log)?.id ?? undefined,
    [items],
  );
  const today = data?.today ?? date;

  function goToLibrary() {
    onClose();
    navigate('library', { section: 'cards', ...(firstCardId ? { cardId: firstCardId } : {}) });
  }

  function goToOutput() {
    onClose();
    navigate('output');
    toast(date === today ? '到输出页补记今天学到的' : `到输出页补记 ${date} 学到的`);
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={`回看 ${date}`}
      wide
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            size="md"
            variant="secondary"
            icon={<ArrowRight className="h-4 w-4" />}
            onClick={goToLibrary}
          >
            去知识库看
          </Button>
          <Button
            size="md"
            icon={<PenLine className="h-4 w-4" />}
            onClick={goToOutput}
          >
            补记一条
          </Button>
        </div>
      }
    >
      {loading && !vault ? (
        <div aria-hidden className="space-y-3 pt-2">
          <div className="v2-skeleton h-5 w-48" />
          <div className="v2-skeleton h-16 w-full" />
          <div className="v2-skeleton h-16 w-full" />
        </div>
      ) : error && !vault ? (
        <div className="py-6">
          <p className="text-[14px] text-v2-warn">当天记录没加载出来：{error}</p>
          <Button
            size="md"
            variant="secondary"
            icon={<RotateCcw className="h-4 w-4" />}
            className="mt-4"
            onClick={() => void load()}
          >
            重试
          </Button>
        </div>
      ) : (
        <div className="space-y-5 pt-1">
          {/* 头部摘要行 */}
          <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-[18px] bg-v2-well px-4 py-3">
            <p className="v2-num text-[14px] text-v2-ink-2">
              共 <strong className="font-semibold text-v2-ink">{summary.count}</strong> 条记录
              <span aria-hidden="true" className="mx-2 text-v2-ink-3">·</span>
              专注 <strong className="font-semibold text-v2-ink">{summary.totalMinutes}</strong> 分钟
              {summary.totalXp > 0 && (
                <>
                  <span aria-hidden="true" className="mx-2 text-v2-ink-3">·</span>
                  <span className="font-medium text-v2-accent-ink">XP +{summary.totalXp}</span>
                </>
              )}
            </p>
            <span className="v2-num text-[12px] text-v2-ink-3">
              {date} · {relativeDay(date, today)}
            </span>
          </div>

          {/* 专注时段 */}
          {sessions.length > 0 && (
            <section aria-label="当天专注时段">
              <SectionLabel>专注时段</SectionLabel>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {sessions.map((s) => (
                  <Tag key={s.id} tone="accent">
                    <span className="v2-num">
                      {PILLAR_LABELS_CN[s.pillar] ?? s.pillar} {s.duration_minutes}m
                    </span>
                  </Tag>
                ))}
              </div>
            </section>
          )}

          {/* 记录列表 */}
          {items.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-[15px] text-v2-ink-2">这一天没有记录</p>
              <Button variant="secondary" className="mt-4" onClick={goToOutput}>
                补记一条
              </Button>
            </div>
          ) : (
            <section aria-label="当天记录列表">
              <SectionLabel>当天记录</SectionLabel>
              <ul className="mt-2 divide-y divide-v2-line border-t border-v2-line">
                {items.map((item) => (
                  <li key={item.id} className="py-3.5">
                    <div className="flex items-center gap-2">
                      <span className="v2-num text-[12px] text-v2-ink-3">
                        {formatClockTime(item.created_at)}
                      </span>
                      <Tag>{PILLAR_LABELS_CN[item.pillar] ?? item.pillar}</Tag>
                      {item.is_micro_log && <Tag>微记录</Tag>}
                      {item.xp_earned > 0 && (
                        <span className="v2-num ml-auto text-[12px] font-medium text-v2-accent-ink">
                          +{item.xp_earned} XP
                        </span>
                      )}
                    </div>
                    <h3 className="v2-serif-title mt-1.5 text-[15px] text-v2-ink">
                      {item.title}
                    </h3>
                    {item.loot_summary && (
                      <p className="v2-serif mt-1 line-clamp-2 text-[14px] text-v2-ink-2">
                        {item.loot_summary}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Sheet>
  );
}
