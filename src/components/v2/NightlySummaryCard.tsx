'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Copy, Download, Moon } from 'lucide-react';
import type { BookItem } from '@/types/compound';
import type { FitnessOverviewData } from '@/lib/fitness-meta';
import { fetchBooks, fetchFitnessOverview } from '@/lib/v2/client';
import {
  NIGHTLY_MOOD_CHANGE_EVENT,
  buildNightlySummary,
  formatNightlyFilename,
  pickCurrentReadingBook,
  readMoodLabelForDate,
  type NightlySummaryResult,
} from '@/lib/v2/nightly-summary';
import { REVIEWS_DONE_CHANGE_EVENT, getReviewsDoneCount } from '@/lib/v2/review-log';
import { useV2 } from './context';
import { Button, Sheet, cx } from './ui';

function useNightlySummaryData(active: boolean) {
  const { data, dashboard, toast } = useV2();
  const today = data?.today ?? dashboard?.date ?? '';

  const [fitnessOverview, setFitnessOverview] = useState<FitnessOverviewData | null>(null);
  const [books, setBooks] = useState<BookItem[] | null>(null);
  const [enriching, setEnriching] = useState(false);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [moodLabel, setMoodLabel] = useState<string | null>(null);

  const syncLocalSignals = useCallback(() => {
    if (!today) return;
    setReviewedCount(getReviewsDoneCount(today));
    setMoodLabel(readMoodLabelForDate(today));
  }, [today]);

  // 监听状态色块点击、正式复习完成与跨标签页存储变化，实时刷新夜结内容
  useEffect(() => {
    if (!today) return;
    const t = window.setTimeout(syncLocalSignals, 0);
    const onSignal = () => syncLocalSignals();
    window.addEventListener(NIGHTLY_MOOD_CHANGE_EVENT, onSignal);
    window.addEventListener(REVIEWS_DONE_CHANGE_EVENT, onSignal);
    window.addEventListener('storage', onSignal);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener(NIGHTLY_MOOD_CHANGE_EVENT, onSignal);
      window.removeEventListener(REVIEWS_DONE_CHANGE_EVENT, onSignal);
      window.removeEventListener('storage', onSignal);
    };
  }, [today, active, syncLocalSignals]);

  // 仅在展开卡片或打开弹窗时按需拉取健身与书架数据，静默降级不阻塞展示
  useEffect(() => {
    if (!active || !today) return;
    let cancelled = false;
    const startTimer = window.setTimeout(() => {
      if (!cancelled) setEnriching(true);
      void Promise.allSettled([fetchFitnessOverview(), fetchBooks()]).then(
        ([fitnessRes, booksRes]) => {
          if (cancelled) return;
          if (fitnessRes.status === 'fulfilled' && fitnessRes.value.ok) {
            setFitnessOverview(fitnessRes.value.data);
          }
          if (booksRes.status === 'fulfilled' && booksRes.value.ok) {
            setBooks(booksRes.value.data.books);
          }
          setEnriching(false);
        },
      );
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(startTimer);
    };
  }, [active, today]);

  const readingBook = useMemo(() => pickCurrentReadingBook(books), [books]);
  const cards = data?.cards;
  const dueCount = data?.stats.due_count ?? 0;

  const summary = useMemo(
    () =>
      buildNightlySummary({
        today,
        cards: cards ?? [],
        reviewedCount,
        dueCount,
        dashboard,
        fitnessOverview,
        moodLabel,
        readingBook,
      }),
    [
      today,
      cards,
      reviewedCount,
      dueCount,
      dashboard,
      fitnessOverview,
      moodLabel,
      readingBook,
    ],
  );

  const handleCopy = useCallback(async () => {
    if (!summary.markdown) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(summary.markdown);
        toast('已复制今日夜结', 'success');
        return;
      }
    } catch {
      // 忽略异常，走下方提示
    }
    toast('复制未成功，可长按上方文字手动复制', 'error');
  }, [summary.markdown, toast]);

  const handleDownload = useCallback(() => {
    if (!today || !summary.markdown) return;
    try {
      const filename = formatNightlyFilename(today);
      const blob = new Blob([`${summary.markdown}\n`], {
        type: 'text/markdown;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast(`已下载 ${filename}`, 'success');
    } catch {
      toast('下载未成功，请先复制内容', 'error');
    }
  }, [today, summary.markdown, toast]);

  return {
    today,
    summary,
    enriching,
    handleCopy,
    handleDownload,
  };
}

function NightlyLinesView({
  summary,
  enriching,
}: {
  summary: NightlySummaryResult;
  enriching: boolean;
}) {
  if (summary.isEmpty) {
    return (
      <div className="rounded-[20px] bg-v2-surface px-4 py-4 shadow-[var(--v2-shadow-subtle)]">
        <p className="v2-serif select-text text-[14px] leading-[1.7] text-v2-ink-2">
          {summary.markdown}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-[20px] bg-v2-surface px-4 py-4 shadow-[var(--v2-shadow-subtle)]">
      <div className="select-text space-y-1.5">
        {summary.lines.map((line, idx) => {
          const isHeader = line.startsWith('## ');
          return (
            <p
              key={`${idx}-${line}`}
              className={cx(
                'v2-num break-words',
                isHeader
                  ? 'v2-serif-title border-b border-v2-line pb-2 text-[15px] text-v2-ink'
                  : 'v2-serif text-[14px] leading-[1.65] text-v2-ink-2',
              )}
            >
              {line}
            </p>
          );
        })}
      </div>
      {enriching && (
        <p className="mt-2 text-[12px] text-v2-ink-3">正在补齐健身与书架记录…</p>
      )}
    </div>
  );
}

/**
 * 输出页「今日 8 行夜结」折叠条：默认折叠为一条安静纸质行，展开后按需汇总今日内容。
 */
export function NightlySummaryCard({ className }: { className?: string }) {
  const [expanded, setExpanded] = useState(false);
  const { today, summary, enriching, handleCopy, handleDownload } =
    useNightlySummaryData(expanded);

  if (!today) return null;

  return (
    <section
      aria-label="今日 8 行夜结"
      className={cx('mt-4 border-t border-v2-line', className)}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between gap-2 py-2 text-left text-[13px] font-medium text-v2-ink-2 hover:text-v2-ink"
      >
        <span className="inline-flex min-w-0 items-center gap-2">
          <Moon aria-hidden className="h-4 w-4 shrink-0 text-v2-ink-3" strokeWidth={1.8} />
          <span className="truncate">今日 8 行夜结</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-[12px] text-v2-ink-3">
          <span>{expanded ? '收起' : '展开'}</span>
          {expanded ? (
            <ChevronUp aria-hidden className="h-4 w-4" strokeWidth={1.8} />
          ) : (
            <ChevronDown aria-hidden className="h-4 w-4" strokeWidth={1.8} />
          )}
        </span>
      </button>

      {expanded && (
        <div className="v2-rise space-y-3 pb-2 pt-1">
          <NightlyLinesView summary={summary} enriching={enriching} />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="md"
              variant="secondary"
              icon={<Copy className="h-4 w-4" />}
              onClick={() => void handleCopy()}
              className="min-h-11 min-w-[44px] rounded-full border-0 bg-v2-well text-v2-ink hover:brightness-[0.97]"
            >
              复制
            </Button>
            <Button
              size="md"
              variant="secondary"
              icon={<Download className="h-4 w-4" />}
              onClick={handleDownload}
              className="min-h-11 min-w-[44px] rounded-full border-0 bg-v2-well text-v2-ink hover:brightness-[0.97]"
            >
              下载 .md
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * 快寻（Cmd+K）唤起的「今日 8 行夜结」底部/居中弹窗，复用 Sheet 原语。
 */
export function NightlySummarySheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { today, summary, enriching, handleCopy, handleDownload } =
    useNightlySummaryData(open);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="今日 8 行夜结"
      icon={<Moon aria-hidden className="h-5 w-5 text-v2-ink-3" strokeWidth={1.8} />}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            size="md"
            variant="secondary"
            icon={<Copy className="h-4 w-4" />}
            disabled={!today}
            onClick={() => void handleCopy()}
            className="min-h-11 min-w-[44px] rounded-full border-0 bg-v2-well text-v2-ink hover:brightness-[0.97]"
          >
            复制
          </Button>
          <Button
            size="md"
            variant="primary"
            icon={<Download className="h-4 w-4" />}
            disabled={!today}
            onClick={handleDownload}
            className="min-h-11 min-w-[44px] rounded-full bg-v2-accent text-v2-on-accent"
          >
            下载 .md
          </Button>
        </div>
      }
    >
      <div className="space-y-3 pt-1">
        {today ? (
          <>
            <p className="v2-num text-[12px] text-v2-ink-3">
              {today} · 最多 8 行，可直接粘贴到日记或导出为 Markdown
            </p>
            <NightlyLinesView summary={summary} enriching={enriching} />
          </>
        ) : (
          <p className="py-6 text-[14px] text-v2-ink-3">正在读取今日记录…</p>
        )}
      </div>
    </Sheet>
  );
}
