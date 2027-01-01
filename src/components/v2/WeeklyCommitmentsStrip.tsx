'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronUp } from 'lucide-react';
import { fetchCommitments, updateCommitment } from '@/lib/v2/client';
import type { WeeklyCommitmentRecord } from '@/lib/v2/v22';
import { useV2 } from './context';
import { cx } from './ui';

export function WeeklyCommitmentsStrip() {
  const { navigate, toast } = useV2();
  const [items, setItems] = useState<WeeklyCommitmentRecord[]>([]);
  const [isLocal, setIsLocal] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetchCommitments();
      if (res.ok) {
        setItems(res.data.commitments);
        setIsLocal(Boolean(res.data.local));
      }
    } catch {
      // 静默失败，不打扰输出页
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  if (!loaded || items.length === 0) return null;

  const remaining = items.filter((i) => !i.completed).length;

  async function toggleItem(item: WeeklyCommitmentRecord) {
    if (busyId) return;
    const prevItems = items;
    const nextCompleted = !item.completed;
    setBusyId(item.id);
    setItems((curr) =>
      curr.map((c) => (c.id === item.id ? { ...c, completed: nextCompleted } : c)),
    );
    const res = await updateCommitment(
      { id: item.id, completed: nextCompleted },
      { forceLocal: isLocal },
    );
    setBusyId(null);
    if (!res.ok) {
      setItems(prevItems);
      toast(`更新承诺失败：${res.error}`, 'error');
      return;
    }
    setItems((curr) =>
      curr.map((c) => (c.id === item.id ? res.data.commitment : c)),
    );
  }

  return (
    <section aria-label="本周承诺" className="mt-5 border-t border-v2-line">
      <div className="flex min-h-11 items-center justify-between gap-2 py-0.5">
        <span className="v2-num truncate text-[13px] text-v2-ink-2">
          本周承诺 · 未完成 <span className="font-semibold text-v2-ink">{remaining}</span> / 共{' '}
          <span className="font-semibold text-v2-ink">{items.length}</span> 项
        </span>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex h-11 shrink-0 items-center gap-1 rounded-full px-3 text-[13px] font-medium text-v2-ink-3 transition-colors hover:bg-v2-well hover:text-v2-ink"
        >
          <span>{expanded ? '收起' : '展开'}</span>
          {expanded ? (
            <ChevronUp aria-hidden className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown aria-hidden className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {expanded && (
        <div className="v2-rise pb-2">
          <div className="rounded-[20px] bg-v2-surface px-4 py-1 shadow-[var(--v2-shadow-subtle)]">
            <ul className="divide-y divide-v2-line">
              {items.map((item) => (
                <li key={item.id} className="flex items-start gap-2.5 py-2">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={item.completed}
                    aria-label={`标记完成：如果${item.trigger_if}，那么${item.action_then}`}
                    disabled={busyId === item.id}
                    onClick={() => void toggleItem(item)}
                    className="-ml-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-v2-well"
                  >
                    <span
                      className={cx(
                        'flex h-5 w-5 items-center justify-center rounded-[7px] border transition-colors',
                        item.completed
                          ? 'border-transparent bg-v2-forest text-v2-on-forest'
                          : 'border-v2-line bg-v2-well',
                      )}
                    >
                      {item.completed && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
                    </span>
                  </button>
                  <span
                    className={cx(
                      'v2-serif min-w-0 flex-1 pt-1.5 text-[14px] leading-[1.6]',
                      item.completed ? 'text-v2-ink-3 line-through' : 'text-v2-ink',
                    )}
                  >
                    如果 {item.trigger_if}，那么 {item.action_then}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-1.5 flex justify-end">
            <button
              type="button"
              onClick={() => navigate('library', { section: 'weekly' })}
              className="inline-flex h-11 items-center gap-1 rounded-full px-3 text-[13px] font-medium text-v2-accent-ink hover:bg-v2-accent-soft"
            >
              <span>管理全部</span>
              <ArrowRight aria-hidden className="h-3.5 w-3.5 text-v2-terra" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
