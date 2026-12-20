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
import { PillarEmblemSvg } from './TactileIcons';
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
      <div className="mb-3.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-sm font-bold tracking-tight text-[#f7f8fc] sm:text-[15px]">
          四大核心支柱
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyStandalonePrompt('tweet')}
            className="btn-secondary inline-flex min-h-[40px] h-10 items-center gap-1.5 rounded-[10px] px-3 text-xs font-semibold sm:min-h-0 sm:h-8 sm:px-2.5"
          >
            {copiedKey === 'tweet' ? (
              <Check className="h-3.5 w-3.5 text-[#3de0b6]" />
            ) : (
              <Wand2 className="h-3.5 w-3.5 text-[#ffb627]" />
            )}
            <span>推文提纯词</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyStandalonePrompt('checkout_only')}
            className="btn-secondary inline-flex min-h-[40px] h-10 items-center gap-1.5 rounded-[10px] px-3 text-xs font-semibold sm:min-h-0 sm:h-8 sm:px-2.5"
          >
            {copiedKey === 'checkout_only' ? (
              <Check className="h-3.5 w-3.5 text-[#3de0b6]" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-[#c4cbe0]" />
            )}
            <span>独立结账指令</span>
          </button>
        </div>
      </div>

      {/* 4 Pillar Tactile Cards Grid */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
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
              className={`tactile-card relative flex flex-col justify-between rounded-2xl p-4 transition sm:p-5 ${
                isActiveFocus ? 'ring-1 ring-[#ffb627]/55' : ''
              }`}
            >
              {/* Card Header */}
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <PillarEmblemSvg pillar={pillarKey} className="h-9 w-9" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-sm font-bold text-[#f7f8fc]">
                          {meta.label}
                        </h3>
                        {metric.completed && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-[#2dd4a8]/30 bg-[#2dd4a8]/14 px-1.5 py-0.5 text-[10.5px] font-bold text-[#3de0b6]">
                            <Check className="h-3 w-3 stroke-[2.6]" />
                            已完成
                          </span>
                        )}
                        {isActiveFocus && !metric.completed && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#ffb627]/32 bg-[#ffb627]/14 px-1.5 py-0.5 text-[10.5px] font-bold text-[#ffc44d]">
                            专注中
                          </span>
                        )}
                      </div>
                      <p className="mt-1 truncate text-[11.5px] text-[#98a2be]">
                        {meta.description}
                      </p>
                    </div>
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
                      className="btn-secondary inline-flex min-h-[40px] h-10 shrink-0 items-center gap-1 rounded-[10px] px-2.5 text-xs font-semibold sm:min-h-0 sm:h-7 sm:px-2 sm:text-[11px]"
                    >
                      <span>刷词</span>
                      <ExternalLink className="h-3 w-3 text-[#62b3ff]" />
                    </button>
                  )}
                </div>

                {/* Core Metric + Colored Progress Bar */}
                <div className="mt-4">
                  <div className="mb-2 flex items-baseline justify-between gap-2 tabular-nums">
                    <div>
                      <span className="font-mono text-2xl font-bold tracking-tight text-[#f7f8fc]">
                        {metric.primaryValue}
                      </span>
                      {metric.primaryUnit && (
                        <span className="ml-0.5 font-mono text-xs text-[#98a2be]">
                          {metric.primaryUnit}
                        </span>
                      )}
                    </div>
                    <span
                      className={`text-xs font-medium ${
                        metric.completed ? 'text-[#3de0b6]' : 'text-[#98a2be]'
                      }`}
                    >
                      {metric.secondaryText}
                    </span>
                  </div>

                  <div className="h-2 w-full overflow-hidden rounded-full border border-white/[0.06] bg-[#131621]">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${meta.barColor}`}
                      style={{ width: `${metric.barPercent}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Tactile 3-Action Row */}
              <div className="mt-4 grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => onStartFocus(pillarKey)}
                  className="btn-primary flex min-h-[40px] h-10 items-center justify-center gap-1 rounded-[10px] px-2 text-xs font-bold text-white sm:min-h-0 sm:h-9"
                >
                  <Play className="h-3 w-3 shrink-0 fill-current" />
                  <span className="truncate">专注</span>
                </button>

                <button
                  type="button"
                  disabled={pillarKey === 'english' && copyingEnglish}
                  onClick={() => void handleCopyPillarPrompt(pillarKey)}
                  title={meta.promptActionLabel}
                  className="btn-secondary flex min-h-[40px] h-10 items-center justify-center gap-1 rounded-[10px] px-2 text-xs font-semibold disabled:opacity-50 sm:min-h-0 sm:h-9"
                >
                  {pillarKey === 'english' && copyingEnglish ? (
                    <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                  ) : isCopied ? (
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#3de0b6]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 shrink-0 text-[#c4cbe0]" />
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
                  className="btn-secondary flex min-h-[40px] h-10 items-center justify-center gap-1 rounded-[10px] px-2 text-xs font-semibold sm:min-h-0 sm:h-9"
                >
                  <ReceiptText className="h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
                  <span className="truncate">结账</span>
                </button>
              </div>

              {/* English Pillar Collapsible Vocab Import Panel */}
              {pillarKey === 'english' && (
                <div className="mt-3.5 border-t border-white/[0.07] pt-2.5">
                  <button
                    type="button"
                    onClick={() => setVocabPanelOpen((v) => !v)}
                    className="flex min-h-[40px] w-full items-center justify-between gap-2 py-1 text-left text-xs text-[#c4cbe0] transition hover:text-[#f7f8fc] sm:min-h-0"
                  >
                    <span className="flex items-center gap-2">
                      <Upload className="h-3.5 w-3.5 text-[#62b3ff]" />
                      <span className="font-medium">快速导入生词</span>
                      <span className="font-mono text-[11px] tabular-nums text-[#98a2be]">
                        待练 {dashboard.pending_vocab_count}
                      </span>
                    </span>
                    {vocabPanelOpen ? (
                      <ChevronUp className="h-3.5 w-3.5 text-[#98a2be]" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-[#98a2be]" />
                    )}
                  </button>

                  {vocabPanelOpen && (
                    <div className="tactile-well mt-2 space-y-2.5 rounded-xl p-3">
                      <form onSubmit={handleImportVocab} className="space-y-2">
                        <textarea
                          rows={3}
                          value={vocabInput}
                          onChange={(e) => setVocabInput(e.target.value)}
                          placeholder={
                            '每行一个生词或 CSV，例如：\nubiquitous - 无处不在的\nleverage'
                          }
                          className="input-obsidian w-full resize-none rounded-lg px-2.5 py-2 font-mono text-xs"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-[#98a2be]">
                            复制英语提示词时自动注入
                          </span>
                          <button
                            type="submit"
                            disabled={importingVocab || !vocabInput.trim()}
                            className="btn-primary inline-flex min-h-[40px] h-10 items-center gap-1.5 rounded-[10px] px-3 text-xs font-bold text-white sm:min-h-0 sm:h-8"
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
                        <div className="border-t border-white/[0.07] pt-2">
                          <div className="flex flex-wrap gap-1.5">
                            {pendingVocab.slice(0, 8).map((v) => (
                              <span
                                key={v.id}
                                title={v.note ?? undefined}
                                className="inline-flex max-w-full items-center gap-1 rounded-md border border-white/[0.08] bg-[#1d202e] px-2 py-0.5 text-[11px] text-[#f7f8fc]"
                              >
                                <span className="truncate font-semibold">
                                  {v.word}
                                </span>
                                {v.note && (
                                  <span className="truncate text-[10px] text-[#98a2be]">
                                    {v.note}
                                  </span>
                                )}
                              </span>
                            ))}
                            {pendingVocab.length > 8 && (
                              <span className="rounded-md border border-white/[0.08] bg-[#1d202e] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#98a2be]">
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
