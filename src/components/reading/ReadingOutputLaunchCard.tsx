'use client';

import { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  Loader2,
  MessageSquareQuote,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type { BookTocChapter, Pillar, ToastTone } from '@/types/compound';
import { buildChapterSocraticPrompt } from '@/lib/book-toc';
import { loadCheckoutDraft, saveCheckoutDraft } from '@/lib/checkout-drafts';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { AiLaunchBar } from '@/components/AiLaunchBar';

export type ReadingStructuredProgress =
  | { mode: 'page'; from_page: number; to_page?: number }
  | { mode: 'chapter'; chapter_label: string };

export interface ReadingOutputLaunchContext {
  bookTitle: string;
  matchedChapters: BookTocChapter[];
  chapterLabel: string;
  pageRangeLabel?: string;
  progress?: ReadingStructuredProgress;
  initialThoughts?: string;
}

interface ReadingPromptItem {
  question: string;
}

interface ReadingAssistState {
  prompts: ReadingPromptItem[];
  modelUsed: string | null;
  fallbackFrom: string | null;
}

interface ReadingOutputLaunchCardProps {
  context: ReadingOutputLaunchContext;
  onDismiss: () => void;
  onOpenCheckout: (
    pillar: Pillar,
    presetText?: string,
    preferredTab?: 'quick_loot' | 'gemini_json',
  ) => void;
  onToast: (msg: string, xp?: number, tone?: ToastTone) => void;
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

  const [generating, setGenerating] = useState(false);
  const [assistError, setAssistError] = useState<string | null>(null);
  const [assistResult, setAssistResult] = useState<ReadingAssistState | null>(null);
  const generateLock = useSubmitLock();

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

  const resolvedProgress: ReadingStructuredProgress = useMemo(() => {
    if (context.progress) return context.progress;
    return {
      mode: 'chapter',
      chapter_label: context.chapterLabel || '当前阅读进度',
    };
  }, [context.chapterLabel, context.progress]);

  async function handleGenerateFeynmanPrompts() {
    if (!generateLock.tryLock()) return;
    setGenerating(true);
    setAssistError(null);

    const noteParts = [rawThoughts.trim(), confusion.trim()].filter(Boolean);
    const mergedNote = noteParts.join('；').slice(0, 800);

    try {
      const res = await fetch('/api/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'reading_prompts',
          book_title: context.bookTitle,
          progress: resolvedProgress,
          ...(mergedNote ? { note: mergedNote } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | {
            ok: true;
            result: { prompts: ReadingPromptItem[] };
            model_used: string;
            fallback_from: string | null;
          }
        | { ok: false; error?: string }
        | null;

      if (!res.ok || !data || !data.ok || !Array.isArray(data.result?.prompts)) {
        setAssistError(
          data && !data.ok && data.error
            ? data.error
            : `生成追问失败（HTTP ${res.status}），可继续使用下方外跳提示词`,
        );
        return;
      }

      setAssistResult({
        prompts: data.result.prompts,
        modelUsed: data.model_used ?? null,
        fallbackFrom: data.fallback_from ?? null,
      });
    } catch {
      setAssistError('网络异常，暂时无法连接 AI 助手，可继续使用下方外跳提示词');
    } finally {
      generateLock.release();
      setGenerating(false);
    }
  }

  function handleSavePromptToDraft(question: string) {
    const existing = loadCheckoutDraft('reading');
    const progressTag = context.pageRangeLabel || context.chapterLabel;
    const draftSummary = `《${context.bookTitle}》${progressTag ? `（${progressTag}）` : ''}：${question}`;

    saveCheckoutDraft('reading', {
      quickSummary: draftSummary.slice(0, 500),
      quickTitle: existing?.quickTitle || `《${context.bookTitle}》费曼追问`,
      quickNotes: [existing?.quickNotes, rawThoughts.trim(), confusion.trim()]
        .filter(Boolean)
        .join('\n')
        .slice(0, 2000),
      quickDuration: existing?.quickDuration ?? '',
      quickTagsText: existing?.quickTagsText || '阅读 费曼追问',
      rawInput: question,
      geminiDuration: existing?.geminiDuration ?? '',
      draftTagsText: existing?.draftTagsText ?? '阅读 费曼追问',
      draftPayload: existing?.draftPayload ?? null,
      dirtyFields: existing?.dirtyFields ?? [],
      updatedAt: new Date().toISOString(),
    });
    onToast('已存入结账草稿', undefined, 'success');
  }

  return (
    <section
      aria-label="2 分钟输出启动卡"
      className="animate-toast-enter tactile-card space-y-4 rounded-2xl border-amber-accent/45 bg-tint-amber p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-accent/40 bg-amber-accent/16 px-2.5 py-0.5 text-[11px] font-bold text-amber-ink">
              <Sparkles className="h-3 w-3" />
              <span>2 分钟输出启动卡</span>
            </span>
            <h3 className="truncate text-sm font-extrabold text-ink">
              《{context.bookTitle}》· {context.chapterLabel}
            </h3>
            {context.pageRangeLabel && (
              <span className="rounded-md border border-hairline bg-well px-2 py-0.5 font-mono text-[10.5px] tabular-nums text-ink-2">
                {context.pageRangeLabel}
              </span>
            )}
          </div>
          <p className="text-xs text-ink-2">
            进度已记下。趁热补 1 句原始想法或反直觉困惑，直接生成费曼追问或发给 AI 开启拷问。
          </p>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          aria-label="收起输出启动卡"
          className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-ink-2 sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 10-Second Inline Context Enrichment */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <label
            htmlFor="output-card-keywords"
            className="block text-[11px] font-semibold text-ink-2"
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
            className="block text-[11px] font-semibold text-ink-2"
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
            className="block text-[11px] font-semibold text-ink-2"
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

      {/* In-App AI Feynman Prompts Action & Results */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerateFeynmanPrompts()}
            className="btn-mint v13-jelly inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold disabled:opacity-55 sm:min-h-[34px]"
          >
            {generating ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>正在生成费曼追问…</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>AI 费曼追问 · 3 个</span>
              </>
            )}
          </button>

          {assistResult?.modelUsed && (
            <span className="text-[11px] text-ink-muted">
              {assistResult.fallbackFrom
                ? `主力模型繁忙，本次由 ${assistResult.modelUsed} 回答`
                : `由 ${assistResult.modelUsed} 生成`}
            </span>
          )}
        </div>

        {assistError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-coral-accent/35 bg-coral-accent/12 px-3 py-2 text-xs text-coral-ink"
          >
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span className="break-words">{assistError}</span>
            </div>
            <button
              type="button"
              disabled={generating}
              onClick={() => void handleGenerateFeynmanPrompts()}
              className="btn-secondary inline-flex min-h-[36px] shrink-0 items-center gap-1 px-2.5 text-[11px] font-bold sm:min-h-[28px]"
            >
              <RefreshCw className="h-3 w-3" />
              <span>重试</span>
            </button>
          </div>
        )}

        {assistResult && assistResult.prompts.length > 0 && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {assistResult.prompts.map((item, idx) => (
              <div
                key={`${idx}-${item.question.slice(0, 16)}`}
                className="tactile-well flex min-w-0 flex-col justify-between gap-3 rounded-xl p-3"
              >
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-accent/18 font-mono text-[11px] font-bold tabular-nums text-amber-ink">
                    {idx + 1}
                  </span>
                  <p className="min-w-0 flex-1 break-words text-xs leading-relaxed text-ink">
                    {item.question}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 border-t border-hairline pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCheckout('reading', item.question, 'gemini_json')
                    }
                    className="btn-secondary inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-bold text-ink sm:min-h-[30px]"
                  >
                    <MessageSquareQuote className="h-3 w-3 text-sky-ink" />
                    <span>送入拷问</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSavePromptToDraft(item.question)}
                    className="btn-tertiary inline-flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-ink-2 sm:min-h-[30px]"
                  >
                    <BookmarkPlus className="h-3 w-3 text-mint-ink" />
                    <span>存为草稿</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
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
