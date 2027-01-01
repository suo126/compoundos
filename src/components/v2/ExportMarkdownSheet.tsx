'use client';

import { useEffect, useMemo, useState } from 'react';
import { Archive, Copy, Download, FileText } from 'lucide-react';
import type {
  BookItem,
  CodingMilestone,
  LearningLoopPayload,
  WeeklyInsightsResponse,
} from '@/types/compound';
import type { ReadingOverviewResponse } from '@/lib/reading-domain';
import type { FitnessOverviewData } from '@/lib/fitness-meta';
import {
  fetchBooks,
  fetchCodingRoadmap,
  fetchFitnessOverview,
  fetchLearningLoop,
  fetchReadingOverview,
  fetchWeeklyInsights,
} from '@/lib/v2/client';
import {
  buildMarkdownZip,
  buildSingleMarkdown,
  computeMarkdownExportStats,
  type MarkdownExportInput,
} from '@/lib/v2/export-markdown';
import {
  buildNightlySummary,
  pickCurrentReadingBook,
  readMoodLabelForDate,
} from '@/lib/v2/nightly-summary';
import { getReviewsDoneCount } from '@/lib/v2/review-log';
import { useV2 } from './context';
import { useCardLinks } from './useCardLinks';
import { Button, Sheet } from './ui';

export interface ExportMarkdownSheetProps {
  open: boolean;
  onClose: () => void;
  /** 可选：今日晚间总结 Markdown（由外层集成方按需传入，写入压缩包 LOG.md） */
  nightlyMarkdown?: string | null;
}

interface ExtraExportData {
  books: BookItem[];
  learningLoop: LearningLoopPayload | null;
  readingOverview: ReadingOverviewResponse | null;
  codingMilestones: CodingMilestone[];
  weeklyInsights: WeeklyInsightsResponse | null;
  fitnessOverview: FitnessOverviewData | null;
}

const EMPTY_EXTRA: ExtraExportData = {
  books: [],
  learningLoop: null,
  readingOverview: null,
  codingMilestones: [],
  weeklyInsights: null,
  fitnessOverview: null,
};

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportMarkdownSheet({
  open,
  onClose,
  nightlyMarkdown,
}: ExportMarkdownSheetProps) {
  const { data, dashboard, toast } = useV2();
  const { links } = useCardLinks(toast);
  const [extra, setExtra] = useState<ExtraExportData>(EMPTY_EXTRA);
  const [loadingExtra, setLoadingExtra] = useState(false);
  const [copying, setCopying] = useState(false);
  const [localNightlySignals, setLocalNightlySignals] = useState<{
    reviewedCount: number;
    moodLabel: string | null;
  }>({ reviewedCount: 0, moodLabel: null });

  const today = data?.today ?? dashboard?.date ?? '';

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    const timer = window.setTimeout(() => {
      if (today) {
        setLocalNightlySignals({
          reviewedCount: getReviewsDoneCount(today),
          moodLabel: readMoodLabelForDate(today),
        });
      }
      setLoadingExtra(true);
      void Promise.allSettled([
        fetchBooks(),
        fetchLearningLoop(),
        fetchReadingOverview(),
        fetchCodingRoadmap(),
        fetchWeeklyInsights(),
        fetchFitnessOverview(),
      ]).then(([booksRes, loopRes, readingRes, codingRes, weeklyRes, fitnessRes]) => {
        if (cancelled) return;
        const books =
          booksRes.status === 'fulfilled' && booksRes.value.ok
            ? booksRes.value.data.books
            : [];
        const learningLoop =
          loopRes.status === 'fulfilled' && loopRes.value.ok
            ? loopRes.value.data
            : null;
        const readingOverview =
          readingRes.status === 'fulfilled' && readingRes.value.ok
            ? readingRes.value.data
            : null;
        const codingMilestones =
          codingRes.status === 'fulfilled' && codingRes.value.ok
            ? codingRes.value.data.milestones
            : [];
        const weeklyInsights =
          weeklyRes.status === 'fulfilled' && weeklyRes.value.ok
            ? weeklyRes.value.data
            : null;
        const fitnessOverview =
          fitnessRes.status === 'fulfilled' && fitnessRes.value.ok
            ? fitnessRes.value.data
            : null;

        setExtra({
          books,
          learningLoop,
          readingOverview,
          codingMilestones,
          weeklyInsights,
          fitnessOverview,
        });
        setLoadingExtra(false);
      });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, today]);

  const exportedDate = today || new Date().toISOString().slice(0, 10);

  const effectiveNightlyMarkdown = useMemo(() => {
    if (nightlyMarkdown !== undefined) return nightlyMarkdown;
    if (!today) return null;
    return buildNightlySummary({
      today,
      cards: data?.cards ?? [],
      reviewedCount: localNightlySignals.reviewedCount,
      dueCount: data?.stats.due_count ?? 0,
      dashboard,
      fitnessOverview: extra.fitnessOverview,
      moodLabel: localNightlySignals.moodLabel,
      readingBook: pickCurrentReadingBook(extra.books),
    }).markdown;
  }, [
    nightlyMarkdown,
    today,
    data?.cards,
    data?.stats.due_count,
    localNightlySignals,
    dashboard,
    extra.fitnessOverview,
    extra.books,
  ]);

  const exportInput = useMemo<MarkdownExportInput>(
    () => ({
      exportedDate,
      cards: data?.cards ?? [],
      links,
      books: extra.books,
      learningLoop: extra.learningLoop,
      readingOverview: extra.readingOverview,
      codingMilestones: extra.codingMilestones,
      weeklyInsights: extra.weeklyInsights,
      nightlyMarkdown: effectiveNightlyMarkdown,
    }),
    [exportedDate, data?.cards, links, extra, effectiveNightlyMarkdown],
  );

  const stats = useMemo(
    () => computeMarkdownExportStats(exportInput),
    [exportInput],
  );

  function handleDownloadMd() {
    try {
      const md = buildSingleMarkdown(exportInput);
      const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      triggerBlobDownload(blob, `compoundos-knowledge-${exportedDate}.md`);
      toast('已下载 Markdown 文件', 'success');
    } catch {
      toast('生成 Markdown 失败，请重试', 'error');
    }
  }

  async function handleCopyAll() {
    if (copying) return;
    setCopying(true);
    try {
      const md = buildSingleMarkdown(exportInput);
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('clipboard unavailable');
      }
      await navigator.clipboard.writeText(md);
      toast('已复制全部 Markdown', 'success');
    } catch {
      toast('复制失败，请检查剪贴板权限', 'error');
    } finally {
      setCopying(false);
    }
  }

  function handleDownloadZip() {
    try {
      const zipBytes = buildMarkdownZip(exportInput);
      const blob = new Blob([zipBytes], { type: 'application/zip' });
      triggerBlobDownload(blob, `compoundos-knowledge-${exportedDate}.zip`);
      toast('已下载知识库压缩包', 'success');
    } catch {
      toast('生成压缩包失败，请重试', 'error');
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="导出知识库 (Markdown)"
      icon={<FileText aria-hidden className="h-4 w-4 shrink-0 text-v2-ink-2" />}
    >
      <div className="space-y-5 pt-2">
        <div className="rounded-[14px] border border-v2-line bg-v2-well px-4 py-3.5">
          <p className="v2-num text-[14px] leading-relaxed text-v2-ink-2">
            共 <span className="font-semibold text-v2-ink">{stats.cardCount}</span> 张卡片
            <span aria-hidden="true" className="mx-1.5 text-v2-ink-3">·</span>
            <span className="font-semibold text-v2-ink">{stats.linkCount}</span> 条双向关联
            <span aria-hidden="true" className="mx-1.5 text-v2-ink-3">·</span>
            书单 <span className="font-semibold text-v2-ink">{stats.bookCount}</span> 本
          </p>
          <p className="mt-1.5 text-[12px] text-v2-ink-3">
            {loadingExtra
              ? '正在补充书单与学习记录，你也可以直接导出当前卡片。'
              : '全部在本地浏览器生成，不上传任何数据；.zip 附带 Obsidian 双向链接与 YAML 元信息。'}
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          <Button
            size="md"
            variant="primary"
            block
            icon={<Download className="h-4 w-4 shrink-0" />}
            onClick={handleDownloadMd}
          >
            下载 .md 文件
          </Button>
          <div className="grid grid-cols-2 gap-2.5">
            <Button
              size="md"
              variant="secondary"
              block
              loading={copying}
              icon={<Copy className="h-4 w-4 shrink-0" />}
              onClick={() => void handleCopyAll()}
            >
              复制全部
            </Button>
            <Button
              size="md"
              variant="secondary"
              block
              icon={<Archive className="h-4 w-4 shrink-0" />}
              onClick={handleDownloadZip}
            >
              下载 .zip
            </Button>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
