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
      ? 'border border-[#6e85ff]/30 bg-[#5e72eb]/15 text-[#b4c4ff]'
      : isErr
        ? 'border border-[#f87171]/25 bg-[#f87171]/12 text-[#fca5a5]'
        : 'border border-white/[0.06] bg-white/[0.03] text-[#646e82]';

    const content = (
      <span
        title={ch.error ?? ch.ref ?? undefined}
        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium ${pillClass}`}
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="surface-elevated flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-[#9aa3b5]">
              <History className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold text-[#f7f8fb] sm:text-base">
                历史编程课程批量补录
              </h2>
              <p className="truncate text-[11px] text-[#9aa3b5]">
                两步将旧 Gemini 编程记录提纯入库 · 同步 Notion / Sheets / Docs 与路线图
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭弹窗"
            className="btn-secondary flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#9aa3b5] transition disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 pb-safe">
          {result ? (
            /* Batch Import Result View */
            <div className="space-y-4">
              <div className="rounded-xl border border-white/[0.06] bg-[#080a0f]/75 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#34d399]" />
                    <span className="text-sm font-semibold text-[#f7f8fb]">
                      历史课程批量同步完成
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-md border border-[#6e85ff]/30 bg-[#5e72eb]/18 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#b4c4ff]">
                    <Sparkles className="h-3.5 w-3.5" />+{result.xp_earned} XP
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg border border-white/[0.05] bg-white/[0.03] px-2 py-2.5">
                    <div className="text-lg font-semibold tabular-nums text-[#f7f8fb]">
                      {result.importedCount}
                    </div>
                    <div className="text-[11px] text-[#646e82]">成功入库</div>
                  </div>
                  <div className="rounded-lg border border-white/[0.05] bg-white/[0.03] px-2 py-2.5">
                    <div
                      className={`text-lg font-semibold tabular-nums ${
                        result.failedCount > 0 ? 'text-[#fca5a5]' : 'text-[#9aa3b5]'
                      }`}
                    >
                      {result.failedCount}
                    </div>
                    <div className="text-[11px] text-[#646e82]">单条失败</div>
                  </div>
                  <div className="rounded-lg border border-white/[0.05] bg-white/[0.03] px-2 py-2.5">
                    <div className="text-lg font-semibold tabular-nums text-[#8ba0ff]">
                      {result.roadmap_synced_count}
                    </div>
                    <div className="text-[11px] text-[#646e82]">路线图点亮</div>
                  </div>
                </div>
              </div>

              {/* Channel Aggregate Summary */}
              <div>
                <p className="mb-2 text-xs font-medium text-[#9aa3b5]">
                  各通道汇总状态
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {CHANNEL_ORDER.map((key) => {
                    const stats = result.channel_summary[key];
                    return (
                      <div
                        key={key}
                        className="rounded-xl border border-white/[0.06] bg-[#080a0f]/75 px-2.5 py-2 text-center"
                      >
                        <div className="text-[11px] font-medium text-[#e2e6f0]">
                          {CHANNEL_LABELS[key]}
                        </div>
                        <div className="mt-1 text-[11px] tabular-nums text-[#646e82]">
                          {stats.ok > 0 && (
                            <span className="text-[#8ba0ff]">✓{stats.ok} </span>
                          )}
                          {stats.skipped > 0 && (
                            <span className="text-[#646e82]">-{stats.skipped} </span>
                          )}
                          {stats.error > 0 && (
                            <span className="text-[#fca5a5]">✗{stats.error}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Per-Item Breakdown */}
              <div>
                <p className="mb-2 text-xs font-medium text-[#9aa3b5]">
                  逐条入库详情（共 {result.results.length} 条）
                </p>
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {result.results.map((item, idx) => (
                    <div
                      key={`${item.lesson_title}-${idx}`}
                      className={`rounded-xl border p-3 ${
                        item.ok
                          ? 'border-white/[0.06] bg-[#080a0f]/75'
                          : 'border-[#f87171]/25 bg-[#f87171]/[0.08]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          {item.ok ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#8ba0ff]" />
                          ) : (
                            <AlertCircle className="h-4 w-4 shrink-0 text-[#fca5a5]" />
                          )}
                          <span className="break-words text-xs font-semibold text-[#f7f8fb]">
                            {idx + 1}. {item.lesson_title}
                          </span>
                        </div>
                      </div>

                      {item.error && (
                        <p className="mt-1.5 text-[11px] text-[#fca5a5]">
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
                  className="btn-secondary flex h-10 flex-1 items-center justify-center rounded-xl text-xs font-medium transition"
                >
                  继续导入另一段旧聊天
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-primary flex h-10 flex-1 items-center justify-center rounded-xl text-xs font-medium transition"
                >
                  完成并查看知识库
                </button>
              </div>
            </div>
          ) : (
            /* Two-Step Import Wizard */
            <div className="space-y-5">
              {/* STEP 1 */}
              <div className="rounded-xl border border-white/[0.06] bg-[#080a0f]/75 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center rounded border border-[#6e85ff]/30 bg-[#5e72eb]/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#8ba0ff]">
                        01
                      </span>
                      <h3 className="text-xs font-semibold text-[#f7f8fb] sm:text-sm">
                        复制历史课程提纯提示词
                      </h3>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#9aa3b5]">
                      发到之前的<span className="text-[#e2e6f0]">旧 Gemini 聊天</span>里，让 AI 一次性把学过的多节课拆成标准 JSON 数组卡片。
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyPrompt()}
                    className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition ${
                      copiedPrompt
                        ? 'btn-secondary border-[#6e85ff]/40 text-[#b4c4ff]'
                        : 'btn-primary'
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
                        <span>一键复制提示词</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => setShowPromptPreview((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-[11px] text-[#9aa3b5] transition hover:text-[#f7f8fb]"
                  >
                    {showPromptPreview ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {showPromptPreview ? '收起提示词原文' : '预览提示词原文'}
                    </span>
                  </button>

                  {showPromptPreview && (
                    <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-white/[0.06] bg-white/[0.03] p-3 font-mono text-[11px] leading-relaxed text-[#9aa3b5]">
                      {HISTORICAL_CODING_EXTRACT_PROMPT}
                    </pre>
                  )}
                </div>
              </div>

              {/* STEP 2 */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center rounded border border-[#6e85ff]/30 bg-[#5e72eb]/15 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#8ba0ff]">
                      02
                    </span>
                    <h3 className="text-xs font-semibold text-[#f7f8fb] sm:text-sm">
                      粘贴 AI 吐出的 JSON（支持数组或单条对象）
                    </h3>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {rawText && (
                      <button
                        type="button"
                        onClick={() => handleRawTextChange('')}
                        className="btn-secondary inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] text-[#9aa3b5] transition"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>清空</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handlePasteClipboard()}
                      className="btn-secondary inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-medium transition"
                    >
                      <ClipboardPaste className="h-3 w-3 text-[#9aa3b5]" />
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
                  className="input-obsidian w-full rounded-xl p-3 font-mono text-xs leading-relaxed placeholder:text-[#646e82]"
                />

                {/* Real-time Parse Feedback */}
                {parsedPreview && !parsedPreview.ok && (
                  <div className="flex items-start gap-2 rounded-xl border border-[#f87171]/25 bg-[#f87171]/[0.08] px-3 py-2.5 text-xs text-[#fca5a5]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{parsedPreview.error}</span>
                  </div>
                )}

                {parsedPreview && parsedPreview.ok && (
                  <div className="space-y-2.5 rounded-xl border border-white/[0.06] bg-[#080a0f]/75 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#f7f8fb]">
                        <CheckCircle2 className="h-4 w-4 text-[#8ba0ff]" />
                        已解析出 {parsedPreview.items.length} 条课程知识点
                        {excludedIndices.size > 0 && (
                          <span className="font-normal text-[#9aa3b5]">
                            （本次将同步 {activeItems.length} 条）
                          </span>
                        )}
                      </span>
                      <span className="text-xs font-medium tabular-nums text-[#8ba0ff]">
                        预计 +{activeItems.length * 15} XP
                      </span>
                    </div>

                    {parsedPreview.invalidItems.length > 0 && (
                      <div className="rounded-lg border border-[#5e72eb]/25 bg-[#5e72eb]/[0.1] px-2.5 py-1.5 text-[11px] text-[#b4c4ff]">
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
                            className={`rounded-xl border border-white/[0.05] bg-white/[0.03] p-2.5 transition ${
                              excluded ? 'opacity-45' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[10px] font-semibold tabular-nums text-[#646e82]">
                                    #{idx + 1}
                                  </span>
                                  <p className="truncate text-xs font-semibold text-[#f7f8fb]">
                                    {item.lesson_title}
                                  </p>
                                </div>
                                <p className="mt-1 line-clamp-1 text-[11px] text-[#9aa3b5]">
                                  {item.loot_summary}
                                </p>
                                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                  <span className="rounded border border-white/[0.06] bg-white/[0.04] px-1.5 py-0.5 text-[10px] tabular-nums text-[#9aa3b5]">
                                    {item.takeaways.length} 条结论
                                  </span>
                                  {item.tags.slice(0, 4).map((tag) => (
                                    <span
                                      key={tag}
                                      className="rounded border border-white/[0.06] bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-[#9aa3b5]"
                                    >
                                      #{tag}
                                    </span>
                                  ))}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => toggleExcludeItem(idx)}
                                className="btn-secondary shrink-0 rounded-md px-2 py-1 text-[10px] transition"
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
                <div className="rounded-xl border border-white/[0.06] bg-[#080a0f]/75 p-3.5">
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={syncToRoadmap}
                      onChange={(e) => setSyncToRoadmap(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded accent-[#5e72eb]"
                    />
                    <div className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-[#f7f8fb]">
                        同步生成路线图已完成节点
                      </span>
                      <span className="mt-0.5 block text-[11px] text-[#9aa3b5]">
                        勾选后将在「可视化通关路线图」中自动插入或点亮对应的已通关节点，补齐历史学习进度。
                      </span>
                    </div>
                  </label>

                  {syncToRoadmap && (
                    <div className="mt-2.5 pl-6">
                      <label className="mb-1 block text-[11px] text-[#646e82]">
                        归入路线图阶段名称（同名现有节点会自动点亮不重复创建）
                      </label>
                      <input
                        type="text"
                        value={roadmapPhase}
                        onChange={(e) => setRoadmapPhase(e.target.value)}
                        placeholder="历史补录 · 已掌握"
                        className="input-obsidian h-8 w-full rounded-lg px-2.5 text-xs sm:max-w-xs"
                      />
                    </div>
                  )}
                </div>

                {submitError && (
                  <div className="rounded-xl border border-[#f87171]/25 bg-[#f87171]/[0.08] px-3 py-2 text-xs text-[#fca5a5]">
                    {submitError}
                  </div>
                )}

                {/* Submit Button */}
                <button
                  type="button"
                  disabled={submitting || activeItems.length === 0}
                  onClick={() => void handleSyncSubmit()}
                  className="btn-primary flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-medium transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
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
