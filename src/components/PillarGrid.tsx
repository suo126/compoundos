'use client';

import { useState, type FormEvent } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Dumbbell,
  ExternalLink,
  Languages,
  Loader2,
  Play,
  ReceiptText,
  Sparkles,
  Upload,
  Wand2,
} from 'lucide-react';
import { PROMPT_TEMPLATES, buildPrompt } from '@/lib/prompts';
import type {
  ApiErrorResponse,
  DailyCorePillar,
  DashboardResponse,
  GetVocabResponse,
  Pillar,
  VocabImportRequest,
  VocabImportResponse,
  VocabQueueRecord,
} from '@/types/compound';
import {
  CORE_PILLAR_ORDER,
  PILLAR_META,
  copyTextToClipboard,
  isValidHttpUrl,
} from './ui-meta';

interface PillarGridProps {
  dashboard: DashboardResponse;
  pendingVocab: VocabQueueRecord[];
  activeTimerPillar: Pillar | null;
  isTimerRunning: boolean;
  onStartFocus: (pillar: DailyCorePillar) => void;
  onOpenCheckout: (pillar: Pillar, defaultTab?: 'gemini_json' | 'quick_loot') => void;
  onOpenSettingsForEnglishUrl: () => void;
  onVocabImported: () => Promise<void>;
  onUnauthorized: () => void;
  onNotify: (payload: {
    message: string;
    xp?: number;
    tone?: 'success' | 'info' | 'error';
  }) => void;
}

const PILLAR_ICONS: Record<DailyCorePillar, typeof Languages> = {
  english: Languages,
  coding: Code2,
  reading: BookOpen,
  fitness: Dumbbell,
};

export function PillarGrid({
  dashboard,
  pendingVocab,
  activeTimerPillar,
  isTimerRunning,
  onStartFocus,
  onOpenCheckout,
  onOpenSettingsForEnglishUrl,
  onVocabImported,
  onUnauthorized,
  onNotify,
}: PillarGridProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [vocabPanelOpen, setVocabPanelOpen] = useState(false);
  const [vocabInput, setVocabInput] = useState('');
  const [importingVocab, setImportingVocab] = useState(false);
  const [copyingEnglish, setCopyingEnglish] = useState(false);

  const hasEnglishUrl = isValidHttpUrl(dashboard.english_site_url);

  function markCopied(key: string) {
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
  }

  async function handleCopyPillarPrompt(pillar: DailyCorePillar) {
    const meta = PILLAR_META[pillar];

    if (pillar === 'english') {
      setCopyingEnglish(true);
      try {
        let vocabToInject: VocabQueueRecord[] = pendingVocab;
        // Fetch freshest pending vocab queue so {{PENDING_VOCAB}} is always up-to-date
        try {
          const res = await fetch('/api/vocab/import?practiced=false&limit=20', {
            cache: 'no-store',
          });
          if (res.status === 401) {
            onUnauthorized();
            return;
          }
          if (res.ok) {
            const data = (await res.json()) as GetVocabResponse;
            if (data.ok && Array.isArray(data.items)) {
              vocabToInject = data.items;
            }
          }
        } catch {
          // Fall back to already loaded pendingVocab
        }

        const promptText = buildPrompt('english', {
          pendingVocab: vocabToInject,
        });
        const ok = await copyTextToClipboard(promptText);
        if (ok) {
          markCopied('english');
          onNotify({
            message:
              vocabToInject.length > 0
                ? `已复制「英语纠偏」提示词（已注入 ${vocabToInject.length} 个待练生词）`
                : '已复制「英语纠偏」提示词（生词队列为空，已自动降级为自由输入模式）',
            tone: 'success',
          });
        } else {
          onNotify({ message: '剪贴板写入失败，请检查浏览器权限', tone: 'error' });
        }
      } finally {
        setCopyingEnglish(false);
      }
      return;
    }

    const templateId = meta.promptTemplateId;
    const promptText = buildPrompt(templateId);
    const ok = await copyTextToClipboard(promptText);
    if (ok) {
      markCopied(pillar);
      onNotify({
        message: `已复制「${PROMPT_TEMPLATES[templateId].name}」提示词，直接粘贴给 Gemini 即可开练`,
        tone: 'success',
      });
    } else {
      onNotify({ message: '剪贴板写入失败，请检查浏览器权限', tone: 'error' });
    }
  }

  async function handleCopyStandalonePrompt(templateId: 'tweet' | 'checkout_only') {
    const promptText = buildPrompt(templateId);
    const ok = await copyTextToClipboard(promptText);
    if (ok) {
      markCopied(templateId);
      onNotify({
        message: `已复制「${PROMPT_TEMPLATES[templateId].name}」提示词`,
        tone: 'success',
      });
    } else {
      onNotify({ message: '剪贴板写入失败，请检查浏览器权限', tone: 'error' });
    }
  }

  function handleOpenEnglishSite() {
    if (!hasEnglishUrl) {
      onNotify({
        message: '尚未配置英语背单词网站 URL，请先在设置中填写',
        tone: 'info',
      });
      onOpenSettingsForEnglishUrl();
      return;
    }
    window.open(dashboard.english_site_url.trim(), '_blank', 'noopener,noreferrer');
  }

  async function handleImportVocab(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = vocabInput.trim();
    if (!raw || importingVocab) return;

    setImportingVocab(true);
    try {
      const payload: VocabImportRequest = { raw_text: raw };
      const res = await fetch('/api/vocab/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | VocabImportResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onNotify({
          message:
            data && !data.ok && data.error
              ? data.error
              : '生词导入失败，请检查输入格式',
          tone: 'error',
        });
        return;
      }

      setVocabInput('');
      await onVocabImported();
      onNotify({
        message: `成功入库 ${data.inserted_count} 个生词${
          data.skipped_count > 0 ? `（跳过重复 ${data.skipped_count} 个）` : ''
        }`,
        tone: 'success',
      });
    } catch {
      onNotify({ message: '网络异常，生词导入失败', tone: 'error' });
    } finally {
      setImportingVocab(false);
    }
  }

  return (
    <section aria-label="四大复利支柱">
      {/* Section Header + Tweet/Inspiration & Checkout Prompt Shortcuts */}
      <div className="mb-3.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-zinc-100 sm:text-base">
            四大核心支柱
          </h2>
          <span className="rounded-md border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            DAILY 4×60M
          </span>
        </div>

        {/* Extra Prompt Shortcuts: Tweet/Inspiration Distillation + Standalone Checkout */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyStandalonePrompt('tweet')}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-rose-500/25 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-200 transition hover:border-rose-400/40 hover:bg-rose-500/15 active:scale-[0.98]"
          >
            {copiedKey === 'tweet' ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Wand2 className="h-3.5 w-3.5 text-rose-400" />
            )}
            <span>推文/灵感提纯提示词</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyStandalonePrompt('checkout_only')}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-800/90 hover:text-zinc-100 active:scale-[0.98]"
          >
            {copiedKey === 'checkout_only' ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-zinc-400" />
            )}
            <span>独立结账指令</span>
          </button>
        </div>
      </div>

      {/* 4 Pillar Cards Grid */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        {CORE_PILLAR_ORDER.map((pillarKey) => {
          const meta = PILLAR_META[pillarKey];
          const Icon = PILLAR_ICONS[pillarKey];
          const progress = dashboard.pillars[pillarKey] ?? {
            pillar: pillarKey,
            focused_minutes: 0,
            target_minutes: 60,
            completion_percent: 0,
            completed: false,
            logs_count: 0,
          };

          const pct = Math.max(
            0,
            Math.min(100, Math.round(progress.completion_percent)),
          );
          const isCompleted = progress.completed;
          const isActiveFocus = isTimerRunning && activeTimerPillar === pillarKey;
          const isCopied = copiedKey === pillarKey;

          return (
            <article
              key={pillarKey}
              className={`surface-card relative flex flex-col justify-between rounded-2xl border p-4 transition-all duration-200 sm:p-4.5 ${
                isCompleted
                  ? 'border-emerald-500/35 shadow-[0_0_24px_-10px_rgba(16,185,129,0.28)]'
                  : isActiveFocus
                    ? 'border-amber-500/45 shadow-[0_0_24px_-10px_rgba(245,158,11,0.3)]'
                    : 'border-zinc-800/90 hover:border-zinc-700/90'
              }`}
            >
              {/* Card Header */}
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                        isCompleted
                          ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-400'
                          : `${meta.accentBorder} ${meta.accentBgSoft} ${meta.accentText}`
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h3 className="truncate text-sm font-semibold text-zinc-100">
                          {meta.label}
                        </h3>
                        {isCompleted && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            达成
                          </span>
                        )}
                        {isActiveFocus && !isCompleted && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
                            专注中
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                        {meta.description}
                      </p>
                    </div>
                  </div>

                  {/* Top-Right Slot: English external vocab site button OR Logs badge */}
                  {pillarKey === 'english' ? (
                    <button
                      type="button"
                      onClick={handleOpenEnglishSite}
                      title={
                        hasEnglishUrl
                          ? `打开背单词网站：${dashboard.english_site_url}`
                          : '点击前往设置配置背单词网站 URL'
                      }
                      className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition active:scale-[0.97] ${
                        hasEnglishUrl
                          ? 'border-sky-500/30 bg-sky-500/10 text-sky-300 hover:border-sky-400/50 hover:bg-sky-500/15'
                          : 'border-zinc-700/80 bg-zinc-900 text-zinc-400 hover:border-amber-500/40 hover:text-amber-300'
                      }`}
                    >
                      <span>去背单词</span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  ) : (
                    <span className="shrink-0 rounded-md border border-zinc-800/90 bg-zinc-950/60 px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-400">
                      {progress.logs_count} 战果
                    </span>
                  )}
                </div>

                {/* Metric + Progress Bar */}
                <div className="mt-3.5">
                  <div className="mb-1.5 flex items-baseline justify-between gap-2">
                    <div className="flex items-baseline gap-1 font-mono tabular-nums">
                      <span
                        className={`text-xl font-bold tracking-tight ${
                          isCompleted ? 'text-emerald-300' : 'text-zinc-100'
                        }`}
                      >
                        {progress.focused_minutes}
                      </span>
                      <span className="text-xs text-zinc-500">
                        / {progress.target_minutes}
                        {meta.targetSuffix}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                      {pillarKey === 'english' && (
                        <span className="text-zinc-500">
                          {progress.logs_count} 战果
                        </span>
                      )}
                      <span
                        className={
                          isCompleted
                            ? 'font-semibold text-emerald-400'
                            : 'text-zinc-400'
                        }
                      >
                        {pct}%
                      </span>
                    </div>
                  </div>

                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800/90">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isCompleted
                          ? 'bg-gradient-to-r from-emerald-500 to-emerald-300'
                          : meta.barColor
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Unified 3 Primary Buttons */}
              <div className="mt-4 grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => onStartFocus(pillarKey)}
                  className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl bg-amber-500/14 px-1.5 py-2 text-xs font-semibold text-amber-200 ring-1 ring-inset ring-amber-500/30 transition hover:bg-amber-500/22 active:scale-[0.98] sm:px-2"
                >
                  <Play className="h-3.5 w-3.5 shrink-0 fill-amber-400/40 text-amber-400" />
                  <span className="truncate">开始专注</span>
                </button>

                <button
                  type="button"
                  disabled={pillarKey === 'english' && copyingEnglish}
                  onClick={() => void handleCopyPillarPrompt(pillarKey)}
                  title={meta.promptActionLabel}
                  className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/90 px-1.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800 active:scale-[0.98] disabled:opacity-60 sm:px-2"
                >
                  {pillarKey === 'english' && copyingEnglish ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-sky-400" />
                  ) : isCopied ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  )}
                  <span className="truncate">
                    {isCopied ? '已复制' : '复制提示词'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onOpenCheckout(
                      pillarKey,
                      pillarKey === 'fitness' ? 'quick_loot' : 'gemini_json',
                    )
                  }
                  className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/90 px-1.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-emerald-500/40 hover:bg-emerald-500/10 hover:text-emerald-200 active:scale-[0.98] sm:px-2"
                >
                  <ReceiptText className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="truncate">结账打卡</span>
                </button>
              </div>

              {/* English Pillar Exclusive: Collapsible Vocab Import Panel */}
              {pillarKey === 'english' && (
                <div className="mt-3 border-t border-zinc-800/80 pt-2.5">
                  <button
                    type="button"
                    onClick={() => setVocabPanelOpen((v) => !v)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-1 py-1 text-left text-xs text-zinc-400 transition hover:text-zinc-200"
                  >
                    <span className="flex items-center gap-1.5 font-medium">
                      <Upload className="h-3.5 w-3.5 text-sky-400" />
                      <span>导入生词（预留入口）</span>
                      <span className="rounded-full border border-sky-500/25 bg-sky-500/10 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-sky-300">
                        待练 {dashboard.pending_vocab_count} 词
                      </span>
                    </span>
                    {vocabPanelOpen ? (
                      <ChevronUp className="h-3.5 w-3.5 text-zinc-500" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
                    )}
                  </button>

                  {vocabPanelOpen && (
                    <div className="mt-2 space-y-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950/75 p-3">
                      <form onSubmit={handleImportVocab} className="space-y-2">
                        <textarea
                          rows={3}
                          value={vocabInput}
                          onChange={(e) => setVocabInput(e.target.value)}
                          placeholder={
                            '每行一个生词或 CSV，例如：\nubiquitous - 无处不在的\nephemereal, 短暂的\nleverage'
                          }
                          className="w-full resize-none rounded-lg border border-zinc-800 bg-zinc-900/90 px-2.5 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500/50 focus:outline-none focus:ring-1 focus:ring-sky-500/30"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1 text-[11px] text-zinc-500">
                            <Sparkles className="h-3 w-3 text-sky-400" />
                            复制英语提示词时自动注入
                          </span>
                          <button
                            type="submit"
                            disabled={importingVocab || !vocabInput.trim()}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-500/20 px-3 text-xs font-semibold text-sky-200 ring-1 ring-inset ring-sky-500/35 transition hover:bg-sky-500/30 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            {importingVocab ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="h-3.5 w-3.5" />
                            )}
                            <span>入库待练</span>
                          </button>
                        </div>
                      </form>

                      {pendingVocab.length > 0 && (
                        <div className="border-t border-zinc-800/70 pt-2">
                          <p className="mb-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                            当前待练队列预览（前 {Math.min(8, pendingVocab.length)} 词）
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {pendingVocab.slice(0, 8).map((v) => (
                              <span
                                key={v.id}
                                title={v.note ?? undefined}
                                className="inline-flex max-w-full items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-300"
                              >
                                <span className="truncate font-medium text-sky-300">
                                  {v.word}
                                </span>
                                {v.note && (
                                  <span className="truncate text-[10px] text-zinc-500">
                                    · {v.note}
                                  </span>
                                )}
                              </span>
                            ))}
                            {pendingVocab.length > 8 && (
                              <span className="rounded-md bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                                +{pendingVocab.length - 8}
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
