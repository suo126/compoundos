'use client';

import { useMemo, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import type { BookTocChapter, Pillar } from '@/types/compound';
import { buildChapterSocraticPrompt } from '@/lib/book-toc';
import { AiLaunchBar } from '@/components/AiLaunchBar';

export interface ReadingOutputLaunchContext {
  bookTitle: string;
  matchedChapters: BookTocChapter[];
  chapterLabel: string;
  pageRangeLabel?: string;
  initialThoughts?: string;
}

interface ReadingOutputLaunchCardProps {
  context: ReadingOutputLaunchContext;
  onDismiss: () => void;
  onOpenCheckout: (
    pillar: Pillar,
    presetText?: string,
    preferredTab?: 'quick_loot' | 'gemini_json',
  ) => void;
  onToast: (msg: string, xp?: number) => void;
}

export function ReadingOutputLaunchCard({
  context,
  onDismiss,
  onOpenCheckout,
  onToast,
}: ReadingOutputLaunchCardProps) {
  const [keywordsInput, setKeywordsInput] = useState(() =>
    Array.from(
      new Set(context.matchedChapters.flatMap((ch) => ch.keywords)),
    ).join('、'),
  );
  const [rawThoughts, setRawThoughts] = useState(
    context.initialThoughts?.trim() ?? '',
  );
  const [confusion, setConfusion] = useState('');

  const parsedKeywords = useMemo(
    () =>
      keywordsInput
        .split(/[、,，;；/]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    [keywordsInput],
  );

  const customPrompt = useMemo(
    () =>
      buildChapterSocraticPrompt({
        bookTitle: context.bookTitle,
        matchedChapters: context.matchedChapters,
        chapterLabel: context.chapterLabel,
        pageRangeLabel: context.pageRangeLabel,
        keywords: parsedKeywords,
        rawThoughts,
        confusion,
      }),
    [
      confusion,
      context.bookTitle,
      context.chapterLabel,
      context.matchedChapters,
      context.pageRangeLabel,
      parsedKeywords,
      rawThoughts,
    ],
  );

  return (
    <section
      aria-label="2 分钟输出启动卡"
      className="animate-toast-enter tactile-card space-y-3.5 rounded-2xl border-[#ffb627]/45 bg-gradient-to-br from-[#272219] via-[#1d202e] to-[#1d202e] p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-[#ffb627]/40 bg-[#ffb627]/16 px-2.5 py-0.5 text-[11px] font-bold text-[#ffd275]">
              <Sparkles className="h-3 w-3" />
              <span>2 分钟输出启动卡</span>
            </span>
            <h3 className="truncate text-sm font-extrabold text-[#f7f8fc]">
              《{context.bookTitle}》· {context.chapterLabel}
            </h3>
            {context.pageRangeLabel && (
              <span className="rounded-md border border-white/[0.1] bg-[#131621] px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-[#c4cbe0]">
                {context.pageRangeLabel}
              </span>
            )}
          </div>
          <p className="text-xs text-[#c4cbe0]">
            进度已记下。趁热补 1 句原始想法或反直觉困惑，直接发给 AI 开启本章专属苏格拉底拷问。
          </p>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="收起输出启动卡"
          className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-[#c4cbe0] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 10-Second Inline Context Enrichment */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div className="space-y-1">
          <label
            htmlFor="output-card-keywords"
            className="block text-[11px] font-semibold text-[#c4cbe0]"
          >
            本章核心关键词（1–3 个）
          </label>
          <input
            id="output-card-keywords"
            type="text"
            value={keywordsInput}
            onChange={(e) => setKeywordsInput(e.target.value)}
            placeholder="例如：身份投票、提示触发…"
            className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="output-card-thoughts"
            className="block text-[11px] font-semibold text-[#c4cbe0]"
          >
            这章讲了什么 / 摘录（选填）
          </label>
          <input
            id="output-card-thoughts"
            type="text"
            value={rawThoughts}
            onChange={(e) => setRawThoughts(e.target.value)}
            placeholder="越真实口语越好…"
            className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
          />
        </div>

        <div className="space-y-1">
          <label
            htmlFor="output-card-confusion"
            className="block text-[11px] font-semibold text-[#c4cbe0]"
          >
            哪个地方反直觉 / 困惑
          </label>
          <input
            id="output-card-confusion"
            type="text"
            value={confusion}
            onChange={(e) => setConfusion(e.target.value)}
            placeholder="例如：为何先定身份再定目标…"
            className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
          />
        </div>
      </div>

      <AiLaunchBar
        prompt={customPrompt}
        pillar="reading"
        label="本章定制苏格拉底拷问提示词"
        onOpenCheckout={onOpenCheckout}
        onToast={onToast}
      />
    </section>
  );
}
