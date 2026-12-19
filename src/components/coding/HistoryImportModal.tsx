'use client';

import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  ExternalLink,
  History,
  Loader2,
  MinusCircle,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { HISTORICAL_CODING_EXTRACT_PROMPT } from '@/lib/prompts';
import type { ApiErrorResponse, SyncChannelResult } from '@/types/compound';
import { copyTextToClipboard, isValidHttpUrl } from '@/components/ui-meta';
import {
  parseHistoricalCodingText,
  type HistoricalImportChannelKey,
  type HistoricalImportResponse,
  type NormalizedHistoricalCodingItem,
} from './coding-utils';

interface HistoryImportModalProps {
  open: boolean;
  onClose: () => void;
  onImportComplete: (res: HistoricalImportResponse) => Promise<void>;
  onUnauthorized: () => void;
  onToast: (msg: string, xp?: number) => void;
}

const CHANNEL_LABELS: Record<HistoricalImportChannelKey, string> = {
  supabase: '知识库',
  notion: 'Notion',
  sheets: 'Sheets',
  docs: 'Docs',
  roadmap: '路线图',
};

const CHANNEL_ORDER: readonly HistoricalImportChannelKey[] = [
  'supabase',
  'notion',
  'sheets',
  'docs',
  'roadmap',
] as const;

export function HistoryImportModal({
  open,
  onClose,
  onImportComplete,
  onUnauthorized,
  onToast,
}: HistoryImportModalProps) {
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);

  const [rawText, setRawText] = useState('');
  const [excludedIndices, setExcludedIndices] = useState<Set<number>>(() => new Set());
  const [syncToRoadmap, setSyncToRoadmap] = useState(true);
  const [roadmapPhase, setRoadmapPhase] = useState('历史补录 · 已掌握');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<HistoricalImportResponse | null>(null);

  const parsedPreview = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseHistoricalCodingText(rawText);
  }, [rawText]);

  const activeItems = useMemo<NormalizedHistoricalCodingItem[]>(() => {
    if (!parsedPreview || !parsedPreview.ok) return [];
    return parsedPreview.items.filter((_, idx) => !excludedIndices.has(idx));
  }, [parsedPreview, excludedIndices]);

  if (!open) return null;

  async function handleCopyPrompt() {
    const ok = await copyTextToClipboard(HISTORICAL_CODING_EXTRACT_PROMPT);
    if (ok) {
      setCopiedPrompt(true);
      onToast('已复制历史课程提取提示词，去旧 Gemini 聊天粘贴发送！');
      window.setTimeout(() => setCopiedPrompt(false), 2000);
    }
  }

  function handleRawTextChange(value: string) {
    setRawText(value);
    setExcludedIndices(new Set());
    setSubmitError(null);
  }

  async function handlePasteClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        handleRawTextChange(text);
      }
    } catch {
      onToast('请直接在下方输入框内按 Ctrl/Cmd+V 或长按粘贴');
    }
  }

  function toggleExcludeItem(index: number) {
    setExcludedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(index)) {
        next.delete(index);
      } else {
        next.add(index);
      }
      return next;
    });
  }

  function resetWizard() {
    setRawText('');
    setExcludedIndices(new Set());
    setSubmitError(null);
    setResult(null);
  }

  async function handleSyncSubmit() {
    if (submitting || activeItems.length === 0) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch('/api/coding/import-history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: activeItems,
          sync_to_roadmap: syncToRoadmap,
          roadmap_phase: roadmapPhase.trim() || '历史补录 · 已掌握',
        }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | HistoricalImportResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        setSubmitError(
          data && !data.ok && data.error
            ? data.error
            : `批量同步失败（HTTP ${res.status}）`,
        );
        return;
      }

      setResult(data);
      await onImportComplete(data);
    } catch {
      setSubmitError('网络异常，未能连接到历史课程批量同步服务');
    } finally {
      setSubmitting(false);
    }
  }

  function renderChannelPill(
    key: HistoricalImportChannelKey,
    ch: SyncChannelResult,
  ) {
    const isOk = ch.status === 'ok';
    const isErr = ch.status === 'error';
    const hasLink = ch.ref ? isValidHttpUrl(ch.ref) : false;

    const pillClass = isOk
      ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300'
      : isErr
        ? 'border-rose-500/35 bg-rose-500/12 text-rose-300'
        : 'border-zinc-800 bg-zinc-900 text-zinc-500';

    const content = (
      <span
        title={ch.error ?? ch.ref ?? undefined}
        className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${pillClass}`}
      >
        {isOk ? (
          <CheckCircle2 className="h-2.5 w-2.5 shrink-0" />
        ) : isErr ? (
          <AlertCircle className="h-2.5 w-2.5 shrink-0" />
        ) : (
          <MinusCircle className="h-2.5 w-2.5 shrink-0" />
        )}
        <span>{CHANNEL_LABELS[key]}</span>
        {hasLink && <ExternalLink className="h-2.5 w-2.5 shrink-0" />}
      </span>
    );

    if (hasLink && ch.ref) {
      return (
        <a
          key={key}
          href={ch.ref}
          target="_blank"
          rel="noopener noreferrer"
          className="transition hover:brightness-110"
        >
          {content}
        </a>
      );
    }
    return <span key={key}>{content}</span>;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="历史编程课程批量补录弹窗"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="surface-elevated flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-zinc-800/90 sm:rounded-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-800/80 px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-violet-500/35 bg-violet-500/15 text-violet-300">
              <History className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-zinc-100 sm:text-base">
                历史编程课程批量补录器
              </h2>
              <p className="truncate text-[11px] text-zinc-400">
                两步把旧 Gemini 编程聊天记录一键提纯入库 · 同步 Notion / Sheets / Docs 与路线图
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭弹窗"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 transition hover:text-zinc-100 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 pb-safe">
          {result ? (
            /* Batch Import Result View */
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                    <span className="text-sm font-semibold text-emerald-200">
                      历史课程批量同步完成！
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-amber-300">
                    <Sparkles className="h-3.5 w-3.5" />+{result.xp_earned} XP
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 text-center font-mono">
                  <div className="rounded-xl border border-emerald-500/25 bg-zinc-950/60 px-2 py-2">
                    <div className="text-base font-bold text-emerald-300">
                      {result.importedCount}
                    </div>
                    <div className="text-[10px] text-zinc-400">成功入库</div>
                  </div>
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 px-2 py-2">
                    <div
                      className={`text-base font-bold ${
                        result.failedCount > 0 ? 'text-rose-400' : 'text-zinc-300'
                      }`}
                    >
                      {result.failedCount}
                    </div>
                    <div className="text-[10px] text-zinc-400">单条失败</div>
                  </div>
                  <div className="rounded-xl border border-violet-500/25 bg-zinc-950/60 px-2 py-2">
                    <div className="text-base font-bold text-violet-300">
                      {result.roadmap_synced_count}
                    </div>
                    <div className="text-[10px] text-zinc-400">路线图点亮</div>
                  </div>
                </div>
              </div>

              {/* Channel Aggregate Summary */}
              <div>
                <p className="mb-2 text-xs font-medium text-zinc-400">
                  各通道汇总状态
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {CHANNEL_ORDER.map((key) => {
                    const stats = result.channel_summary[key];
                    const tone =
                      stats.error > 0
                        ? 'border-rose-500/30 bg-rose-500/10'
                        : stats.ok > 0
                          ? 'border-emerald-500/30 bg-emerald-500/10'
                          : 'border-zinc-800 bg-zinc-900/70';

                    return (
                      <div
                        key={key}
                        className={`rounded-xl border px-2.5 py-2 text-center ${tone}`}
                      >
                        <div className="text-[11px] font-semibold text-zinc-200">
                          {CHANNEL_LABELS[key]}
                        </div>
                        <div className="mt-1 font-mono text-[10px] tabular-nums text-zinc-400">
                          {stats.ok > 0 && (
                            <span className="text-emerald-300">✓{stats.ok} </span>
                          )}
                          {stats.skipped > 0 && (
                            <span className="text-zinc-500">-{stats.skipped} </span>
                          )}
                          {stats.error > 0 && (
                            <span className="text-rose-300">✗{stats.error}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Per-Item Breakdown */}
              <div>
                <p className="mb-2 text-xs font-medium text-zinc-400">
                  逐条入库详情（共 {result.results.length} 条）
                </p>
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {result.results.map((item, idx) => (
                    <div
                      key={`${item.lesson_title}-${idx}`}
                      className={`rounded-xl border p-3 ${
                        item.ok
                          ? 'border-zinc-800/90 bg-zinc-950/70'
                          : 'border-rose-500/35 bg-rose-500/[0.08]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          {item.ok ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                          ) : (
                            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                          )}
                          <span className="break-words text-xs font-semibold text-zinc-100">
                            {idx + 1}. {item.lesson_title}
                          </span>
                        </div>
                      </div>

                      {item.error && (
                        <p className="mt-1.5 text-[11px] text-rose-300">
                          错误：{item.error}
                        </p>
                      )}

                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {CHANNEL_ORDER.map((chKey) =>
                          renderChannelPill(chKey, item.channels[chKey]),
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={resetWizard}
                  className="flex h-11 flex-1 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800"
                >
                  继续导入另一段旧聊天
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex h-11 flex-1 items-center justify-center rounded-xl bg-violet-500 text-xs font-semibold text-zinc-950 transition hover:bg-violet-400"
                >
                  完成并查看知识库
                </button>
              </div>
            </div>
          ) : (
            /* Two-Step Import Wizard */
            <div className="space-y-5">
              {/* STEP 1 */}
              <div className="rounded-2xl border border-violet-500/30 bg-violet-500/[0.06] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center rounded-md bg-violet-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-violet-200 ring-1 ring-inset ring-violet-400/35">
                        STEP 1
                      </span>
                      <h3 className="text-xs font-semibold text-zinc-100 sm:text-sm">
                        复制历史课程提纯提示词
                      </h3>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                      发到你之前学编程的<strong className="text-violet-200">旧 Gemini 聊天</strong>里，让 AI 一次性把你学过的多节课拆成标准 JSON 数组卡片。
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyPrompt()}
                    className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition ${
                      copiedPrompt
                        ? 'bg-emerald-500 text-zinc-950'
                        : 'bg-violet-500 text-zinc-950 hover:bg-violet-400'
                    }`}
                  >
                    {copiedPrompt ? (
                      <>
                        <Check className="h-3.5 w-3.5 stroke-[2.6]" />
                        <span>已复制提示词</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>一键复制提取提示词</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => setShowPromptPreview((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-[11px] text-violet-300/90 hover:text-violet-200"
                  >
                    {showPromptPreview ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {showPromptPreview ? '收起提示词原文' : '预览 HISTORICAL_CODING_EXTRACT_PROMPT 原文'}
                    </span>
                  </button>

                  {showPromptPreview && (
                    <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-zinc-800 bg-zinc-950/90 p-3 font-mono text-[11px] leading-relaxed text-zinc-400">
                      {HISTORICAL_CODING_EXTRACT_PROMPT}
                    </pre>
                  )}
                </div>
              </div>

              {/* STEP 2 */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center rounded-md bg-emerald-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-200 ring-1 ring-inset ring-emerald-400/35">
                      STEP 2
                    </span>
                    <h3 className="text-xs font-semibold text-zinc-100 sm:text-sm">
                      粘贴 AI 吐出的 JSON（支持数组或单条对象）
                    </h3>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {rawText && (
                      <button
                        type="button"
                        onClick={() => handleRawTextChange('')}
                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-[11px] text-zinc-400 hover:text-zinc-200"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>清空</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handlePasteClipboard()}
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/12 px-2.5 text-[11px] font-medium text-amber-200 transition hover:bg-amber-500/20"
                    >
                      <ClipboardPaste className="h-3 w-3" />
                      <span>一键粘贴</span>
                    </button>
                  </div>
                </div>

                <textarea
                  rows={6}
                  value={rawText}
                  onChange={(e) => handleRawTextChange(e.target.value)}
                  placeholder={
                    '把旧 Gemini 对话输出的 ```json [ { "lesson_title": "...", ... } ] ``` 整段粘贴到这里，系统会自动剥离围栏并实时预览每条知识点'
                  }
                  className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 p-3 font-mono text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-violet-400/60 focus:outline-none focus:ring-1 focus:ring-violet-400/25"
                />

                {/* Real-time Parse Feedback */}
                {parsedPreview && !parsedPreview.ok && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{parsedPreview.error}</span>
                  </div>
                )}

                {parsedPreview && parsedPreview.ok && (
                  <div className="space-y-2.5 rounded-2xl border border-emerald-500/30 bg-zinc-950/75 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                        <CheckCircle2 className="h-4 w-4" />
                        已实时解析出 {parsedPreview.items.length} 条课程知识点
                        {excludedIndices.size > 0 && (
                          <span className="font-normal text-zinc-400">
                            （本次将同步 {activeItems.length} 条）
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[11px] text-amber-300">
                        预计 +{activeItems.length * 15} XP
                      </span>
                    </div>

                    {parsedPreview.invalidItems.length > 0 && (
                      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                        注意：有 {parsedPreview.invalidItems.length} 条记录格式不完整已自动略过（
                        {parsedPreview.invalidItems[0]?.error}）。
                      </div>
                    )}

                    {/* Parsed Cards Preview List */}
                    <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                      {parsedPreview.items.map((item, idx) => {
                        const excluded = excludedIndices.has(idx);
                        return (
                          <div
                            key={`${item.lesson_title}-${idx}`}
                            className={`rounded-xl border p-2.5 transition ${
                              excluded
                                ? 'border-zinc-800/60 bg-zinc-950/40 opacity-50'
                                : 'border-zinc-800 bg-zinc-900/75'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-[10px] font-semibold text-violet-300">
                                    #{idx + 1}
                                  </span>
                                  <p className="truncate text-xs font-semibold text-zinc-100">
                                    {item.lesson_title}
                                  </p>
                                </div>
                                <p className="mt-1 line-clamp-1 text-[11px] text-zinc-400">
                                  {item.loot_summary}
                                </p>
                                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                  <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                                    {item.takeaways.length} 条结论
                                  </span>
                                  {item.tags.slice(0, 4).map((tag) => (
                                    <span
                                      key={tag}
                                      className="rounded border border-violet-500/25 bg-violet-500/10 px-1.5 py-0.5 text-[10px] text-violet-200"
                                    >
                                      #{tag}
                                    </span>
                                  ))}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => toggleExcludeItem(idx)}
                                className="shrink-0 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-[10px] text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
                              >
                                {excluded ? '恢复' : '移除'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Sync to Roadmap Option */}
                <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/60 p-3.5">
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={syncToRoadmap}
                      onChange={(e) => setSyncToRoadmap(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-zinc-600 accent-violet-400"
                    />
                    <div className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-zinc-100">
                        同步生成路线图已完成节点
                      </span>
                      <span className="mt-0.5 block text-[11px] text-zinc-400">
                        勾选后将在「可视化通关路线图」中自动插入或点亮对应的已通关节点，补齐历史学习进度条。
                      </span>
                    </div>
                  </label>

                  {syncToRoadmap && (
                    <div className="mt-2.5 pl-6">
                      <label className="mb-1 block text-[11px] text-zinc-500">
                        归入路线图阶段名称（同名现有节点会自动点亮不重复创建）
                      </label>
                      <input
                        type="text"
                        value={roadmapPhase}
                        onChange={(e) => setRoadmapPhase(e.target.value)}
                        placeholder="历史补录 · 已掌握"
                        className="h-8 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-xs text-zinc-200 focus:border-violet-400/60 focus:outline-none sm:max-w-xs"
                      />
                    </div>
                  )}
                </div>

                {submitError && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                    {submitError}
                  </div>
                )}

                {/* Submit Button */}
                <button
                  type="button"
                  disabled={submitting || activeItems.length === 0}
                  onClick={() => void handleSyncSubmit()}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 via-violet-400 to-emerald-400 text-sm font-semibold text-zinc-950 shadow-[0_8px_24px_-6px_rgba(139,92,246,0.45)] transition hover:brightness-105 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>
                        正在逐条同步 {activeItems.length} 条课程到知识库 / Notion / Google…
                      </span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4" />
                      <span>
                        {activeItems.length > 0
                          ? `一键同步到知识库（共 ${activeItems.length} 条）`
                          : '一键同步到知识库'}
                      </span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
