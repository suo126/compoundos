'use client';

import { useState, type FormEvent } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Loader2,
  Play,
  ReceiptText,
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
  getPillarMetricDisplay,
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
      {/* Section Header + Prompt Shortcuts */}
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5] sm:text-[15px]">
          四大核心支柱
        </h2>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleCopyStandalonePrompt('tweet')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#141518] px-2.5 text-xs font-medium text-[#a1a6b0] transition hover:bg-[#1c1e22] hover:text-[#f2f3f5]"
          >
            {copiedKey === 'tweet' ? (
              <Check className="h-3.5 w-3.5 text-[#d99b43]" />
            ) : (
              <Wand2 className="h-3.5 w-3.5 text-[#6c727f]" />
            )}
            <span>推文提纯词</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyStandalonePrompt('checkout_only')}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#141518] px-2.5 text-xs font-medium text-[#a1a6b0] transition hover:bg-[#1c1e22] hover:text-[#f2f3f5]"
          >
            {copiedKey === 'checkout_only' ? (
              <Check className="h-3.5 w-3.5 text-[#d99b43]" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-[#6c727f]" />
            )}
            <span>独立结账指令</span>
          </button>
        </div>
      </div>

      {/* 4 Pillar Cards Grid */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {CORE_PILLAR_ORDER.map((pillarKey) => {
          const meta = PILLAR_META[pillarKey];
          const progress = dashboard.pillars[pillarKey];
          const metric = getPillarMetricDisplay(
            pillarKey,
            progress,
            dashboard.today_loot,
          );
          const isActiveFocus = isTimerRunning && activeTimerPillar === pillarKey;
          const isCopied = copiedKey === pillarKey;

          return (
            <article
              key={pillarKey}
              className={`surface-card relative flex flex-col justify-between rounded-xl p-4 transition-colors sm:p-5 ${
                isActiveFocus ? 'ring-1 ring-[#d99b43]/45' : ''
              }`}
            >
              {/* Card Header */}
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotColor}`}
                      />
                      <h3 className="truncate text-sm font-semibold text-[#f2f3f5]">
                        {meta.label}
                      </h3>
                      {metric.completed && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-[#d99b43]">
                          <Check className="h-3 w-3 stroke-[2.5]" />
                          已达成
                        </span>
                      )}
                      {isActiveFocus && !metric.completed && (
                        <span className="text-[11px] font-medium text-[#d99b43]">
                          专注中
                        </span>
                      )}
                    </div>
                    <p className="mt-1 truncate text-[11px] text-[#6c727f]">
                      {meta.description}
                    </p>
                  </div>

                  {pillarKey === 'english' && (
                    <button
                      type="button"
                      onClick={handleOpenEnglishSite}
                      title={
                        hasEnglishUrl
                          ? `打开背单词网站：${dashboard.english_site_url}`
                          : '点击前往设置配置背单词网站 URL'
                      }
                      className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#1c1e22] px-2 py-1 text-[11px] font-medium text-[#a1a6b0] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
                    >
                      <span>刷词</span>
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  )}
                </div>

                {/* Core Metric + Slim Single-Accent Progress Bar */}
                <div className="mt-4">
                  <div className="mb-2 flex items-baseline justify-between gap-2 tabular-nums">
                    <div>
                      <span className="text-2xl font-semibold tracking-tight text-[#f2f3f5]">
                        {metric.primaryValue}
                      </span>
                      {metric.primaryUnit && (
                        <span className="ml-0.5 text-xs text-[#6c727f]">
                          {metric.primaryUnit}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-[#8a8f98]">
                      {metric.secondaryText}
                    </span>
                  </div>

                  <div className="h-1 w-full overflow-hidden rounded-full bg-[#1c1e22]">
                    <div
                      className="h-full rounded-full bg-[#d99b43] transition-all duration-500"
                      style={{ width: `${metric.barPercent}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Quiet 3-Action Row */}
              <div className="mt-4 grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => onStartFocus(pillarKey)}
                  className="flex h-9 items-center justify-center gap-1 rounded-lg bg-[#f2f3f5] px-2 text-xs font-semibold text-[#0c0d0f] transition hover:bg-white active:scale-[0.98]"
                >
                  <Play className="h-3 w-3 shrink-0 fill-current" />
                  <span className="truncate">专注</span>
                </button>

                <button
                  type="button"
                  disabled={pillarKey === 'english' && copyingEnglish}
                  onClick={() => void handleCopyPillarPrompt(pillarKey)}
                  title={meta.promptActionLabel}
                  className="flex h-9 items-center justify-center gap-1 rounded-lg bg-[#1c1e22] px-2 text-xs font-medium text-[#d4d7de] transition hover:bg-[#252830] hover:text-[#f2f3f5] active:scale-[0.98] disabled:opacity-50"
                >
                  {pillarKey === 'english' && copyingEnglish ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  ) : isCopied ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#d99b43]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0 text-[#8a8f98]" />
                  )}
                  <span className="truncate">{isCopied ? '已复制' : '提示词'}</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onOpenCheckout(
                      pillarKey,
                      pillarKey === 'fitness' ? 'quick_loot' : 'gemini_json',
                    )
                  }
                  className="flex h-9 items-center justify-center gap-1 rounded-lg bg-[#1c1e22] px-2 text-xs font-medium text-[#d4d7de] transition hover:bg-[#252830] hover:text-[#f2f3f5] active:scale-[0.98]"
                >
                  <ReceiptText className="h-3.5 w-3.5 shrink-0 text-[#8a8f98]" />
                  <span className="truncate">结账</span>
                </button>
              </div>

              {/* English Pillar Collapsible Vocab Import Panel */}
              {pillarKey === 'english' && (
                <div className="mt-3 border-t border-white/[0.06] pt-2.5">
                  <button
                    type="button"
                    onClick={() => setVocabPanelOpen((v) => !v)}
                    className="flex w-full items-center justify-between gap-2 py-1 text-left text-xs text-[#8a8f98] transition hover:text-[#f2f3f5]"
                  >
                    <span className="flex items-center gap-2">
                      <Upload className="h-3.5 w-3.5 text-[#6c727f]" />
                      <span>快速导入生词</span>
                      <span className="text-[11px] tabular-nums text-[#6c727f]">
                        待练 {dashboard.pending_vocab_count}
                      </span>
                    </span>
                    {vocabPanelOpen ? (
                      <ChevronUp className="h-3.5 w-3.5 text-[#6c727f]" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-[#6c727f]" />
                    )}
                  </button>

                  {vocabPanelOpen && (
                    <div className="mt-2 space-y-2.5 rounded-lg bg-[#0c0d0f]/75 p-3">
                      <form onSubmit={handleImportVocab} className="space-y-2">
                        <textarea
                          rows={3}
                          value={vocabInput}
                          onChange={(e) => setVocabInput(e.target.value)}
                          placeholder={
                            '每行一个生词或 CSV，例如：\nubiquitous - 无处不在的\nleverage'
                          }
                          className="w-full resize-none rounded-lg bg-[#141518] px-2.5 py-2 font-mono text-xs text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-[#6c727f]">
                            复制英语提示词时自动注入
                          </span>
                          <button
                            type="submit"
                            disabled={importingVocab || !vocabInput.trim()}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#f2f3f5] px-3 text-xs font-semibold text-[#0c0d0f] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {importingVocab ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="h-3.5 w-3.5" />
                            )}
                            <span>入库</span>
                          </button>
                        </div>
                      </form>

                      {pendingVocab.length > 0 && (
                        <div className="border-t border-white/[0.06] pt-2">
                          <div className="flex flex-wrap gap-1.5">
                            {pendingVocab.slice(0, 8).map((v) => (
                              <span
                                key={v.id}
                                title={v.note ?? undefined}
                                className="inline-flex max-w-full items-center gap-1 rounded-md bg-[#1c1e22] px-2 py-0.5 text-[11px] text-[#d4d7de]"
                              >
                                <span className="truncate font-medium">
                                  {v.word}
                                </span>
                                {v.note && (
                                  <span className="truncate text-[10px] text-[#6c727f]">
                                    {v.note}
                                  </span>
                                )}
                              </span>
                            ))}
                            {pendingVocab.length > 8 && (
                              <span className="rounded-md bg-[#1c1e22] px-1.5 py-0.5 text-[10px] tabular-nums text-[#6c727f]">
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
