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
      ? 'border border-[#2dd4a8]/35 bg-[#2dd4a8]/14 text-[#74edd0]'
      : isErr
        ? 'border border-[#ff5c5c]/35 bg-[#ff5c5c]/14 text-[#ff9494]'
        : 'border border-white/[0.08] bg-white/[0.04] text-[#98a2be]';

    const content = (
      <span
        title={ch.error ?? ch.ref ?? undefined}
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${pillClass}`}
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
      <div className="surface-elevated flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border-b-[3px] border-b-black/55 sm:rounded-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#4da6ff]/30 border-b-[2.5px] border-b-[#143157] bg-gradient-to-b from-[#1e314f] to-[#16233a] text-[#62b3ff]">
              <History className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-extrabold text-[#f7f8fc] sm:text-base">
                历史编程课程批量补录
              </h2>
              <p className="truncate text-[11px] text-[#aeb6cc]">
                两步将旧 Gemini 编程记录提纯入库 · 同步 Notion / Sheets / Docs 与路线图
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="关闭弹窗"
            className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-[#c4cbe0] transition disabled:opacity-40 sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 pb-safe">
          {result ? (
            /* Batch Import Result View */
            <div className="space-y-4">
              <div className="tactile-well rounded-2xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#2dd4a8]" />
                    <span className="text-sm font-extrabold text-[#f7f8fc]">
                      历史课程批量同步完成
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#ffb627]/35 bg-[#ffb627]/16 px-2.5 py-0.5 text-xs font-bold tabular-nums text-[#ffd170]">
                    <Sparkles className="h-3.5 w-3.5" />+{result.xp_earned} XP
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl border border-white/[0.08] bg-[#1d202e] px-2 py-2.5">
                    <div className="text-lg font-extrabold tabular-nums text-[#2dd4a8]">
                      {result.importedCount}
                    </div>
                    <div className="text-[11px] text-[#aeb6cc]">成功入库</div>
                  </div>
                  <div className="rounded-xl border border-white/[0.08] bg-[#1d202e] px-2 py-2.5">
                    <div
                      className={`text-lg font-extrabold tabular-nums ${
                        result.failedCount > 0 ? 'text-[#ff9494]' : 'text-[#aeb6cc]'
                      }`}
                    >
                      {result.failedCount}
                    </div>
                    <div className="text-[11px] text-[#aeb6cc]">单条失败</div>
                  </div>
                  <div className="rounded-xl border border-white/[0.08] bg-[#1d202e] px-2 py-2.5">
                    <div className="text-lg font-extrabold tabular-nums text-[#ffb627]">
                      {result.roadmap_synced_count}
                    </div>
                    <div className="text-[11px] text-[#aeb6cc]">路线图点亮</div>
                  </div>
                </div>
              </div>

              {/* Channel Aggregate Summary */}
              <div>
                <p className="mb-2 text-xs font-bold text-[#c4cbe0]">
                  各通道汇总状态
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {CHANNEL_ORDER.map((key) => {
                    const stats = result.channel_summary[key];
                    return (
                      <div
                        key={key}
                        className="tactile-well rounded-xl px-2.5 py-2 text-center"
                      >
                        <div className="text-[11px] font-bold text-[#f7f8fc]">
                          {CHANNEL_LABELS[key]}
                        </div>
                        <div className="mt-1 font-mono text-[11px] tabular-nums text-[#98a2be]">
                          {stats.ok > 0 && (
                            <span className="text-[#2dd4a8]">ok:{stats.ok} </span>
                          )}
                          {stats.skipped > 0 && (
                            <span className="text-[#98a2be]">-{stats.skipped} </span>
                          )}
                          {stats.error > 0 && (
                            <span className="text-[#ff9494]">err:{stats.error}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Per-Item Breakdown */}
              <div>
                <p className="mb-2 text-xs font-bold text-[#c4cbe0]">
                  逐条入库详情（共 <span className="tabular-nums">{result.results.length}</span> 条）
                </p>
                <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                  {result.results.map((item, idx) => (
                    <div
                      key={`${item.lesson_title}-${idx}`}
                      className={`rounded-xl border p-3 ${
                        item.ok
                          ? 'tactile-well'
                          : 'border-[#ff5c5c]/32 bg-[#ff5c5c]/[0.09]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          {item.ok ? (
                            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2dd4a8]" />
                          ) : (
                            <AlertCircle className="h-4 w-4 shrink-0 text-[#ff9494]" />
                          )}
                          <span className="break-words text-xs font-bold text-[#f7f8fc]">
                            {idx + 1}. {item.lesson_title}
                          </span>
                        </div>
                      </div>

                      {item.error && (
                        <p className="mt-1.5 text-[11px] text-[#ff9494]">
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

              <div className="flex flex-col gap-2 pt-2 sm:flex-row">
                <button
                  type="button"
                  onClick={resetWizard}
                  className="btn-secondary flex min-h-[40px] flex-1 items-center justify-center rounded-xl text-xs transition sm:h-10"
                >
                  继续导入另一段旧聊天
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-primary flex min-h-[40px] flex-1 items-center justify-center rounded-xl text-xs transition sm:h-10"
                >
                  完成并查看知识库
                </button>
              </div>
            </div>
          ) : (
            /* Two-Step Import Wizard */
            <div className="space-y-5">
              {/* STEP 1 */}
              <div className="tactile-well rounded-2xl p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center rounded-full border border-[#ffb627]/35 bg-[#ffb627]/16 px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#ffd170]">
                        01
                      </span>
                      <h3 className="text-xs font-extrabold text-[#f7f8fc] sm:text-sm">
                        复制历史课程提纯提示词
                      </h3>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#aeb6cc]">
                      发到之前的<span className="font-semibold text-[#f7f8fc]">旧 Gemini 聊天</span>里，让 AI 一次性把学过的多节课拆成标准 JSON 数组卡片。
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyPrompt()}
                    className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 px-3.5 text-xs sm:min-h-0 sm:h-9 ${
                      copiedPrompt ? 'btn-mint' : 'btn-primary'
                    }`}
                  >
                    {copiedPrompt ? (
                      <>
                        <Check className="h-3.5 w-3.5 stroke-[2.8]" />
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
                    className="inline-flex min-h-[40px] items-center gap-1 text-[11px] font-semibold text-[#aeb6cc] transition hover:text-[#f7f8fc] sm:min-h-0"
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
                    <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-white/[0.08] bg-[#181b28] p-3 font-mono text-[11px] leading-relaxed text-[#c4cbe0]">
                      {HISTORICAL_CODING_EXTRACT_PROMPT}
                    </pre>
                  )}
                </div>
              </div>

              {/* STEP 2 */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center rounded-full border border-[#4da6ff]/35 bg-[#4da6ff]/16 px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#8ac6ff]">
                      02
                    </span>
                    <h3 className="text-xs font-extrabold text-[#f7f8fc] sm:text-sm">
                      粘贴 AI 吐出的 JSON（支持数组或单条对象）
                    </h3>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {rawText && (
                      <button
                        type="button"
                        onClick={() => handleRawTextChange('')}
                        className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-2.5 text-[11px] sm:min-h-0 sm:h-8"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>清空</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handlePasteClipboard()}
                      className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-3 text-[11px] sm:min-h-0 sm:h-8"
                    >
                      <ClipboardPaste className="h-3 w-3 text-[#ffb627]" />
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
                  className="input-obsidian w-full rounded-xl p-3 font-mono text-xs leading-relaxed"
                />

                {/* Real-time Parse Feedback */}
                {parsedPreview && !parsedPreview.ok && (
                  <div className="flex items-start gap-2 rounded-xl border border-[#ff5c5c]/32 bg-[#ff5c5c]/[0.09] px-3 py-2.5 text-xs text-[#ff9494]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{parsedPreview.error}</span>
                  </div>
                )}

                {parsedPreview && parsedPreview.ok && (
                  <div className="tactile-well space-y-2.5 rounded-2xl p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#f7f8fc]">
                        <CheckCircle2 className="h-4 w-4 text-[#2dd4a8]" />
                        已解析出 <span className="tabular-nums">{parsedPreview.items.length}</span> 条课程知识点
                        {excludedIndices.size > 0 && (
                          <span className="font-normal text-[#aeb6cc]">
                            （本次将同步 <span className="tabular-nums">{activeItems.length}</span> 条）
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-xs font-bold tabular-nums text-[#ffb627]">
                        预计 +{activeItems.length * 15} XP
                      </span>
                    </div>

                    {parsedPreview.invalidItems.length > 0 && (
                      <div className="rounded-xl border border-[#ffb627]/30 bg-[#ffb627]/[0.1] px-3 py-2 text-[11px] text-[#ffe09e]">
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
                            className={`rounded-xl border border-white/[0.08] bg-[#1d202e] p-2.5 transition ${
                              excluded ? 'opacity-45' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-mono text-[10px] font-bold tabular-nums text-[#98a2be]">
                                    #{idx + 1}
                                  </span>
                                  <p className="truncate text-xs font-bold text-[#f7f8fc]">
                                    {item.lesson_title}
                                  </p>
                                </div>
                                <p className="mt-1 line-clamp-1 text-[11px] text-[#aeb6cc]">
                                  {item.loot_summary}
                                </p>
                                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                  <span className="rounded-full border border-[#2dd4a8]/28 bg-[#2dd4a8]/12 px-2 py-0.5 text-[10px] font-bold tabular-nums text-[#74edd0]">
                                    {item.takeaways.length} 条结论
                                  </span>
                                  {item.tags.slice(0, 4).map((tag) => (
                                    <span
                                      key={tag}
                                      className="rounded-full border border-white/[0.08] bg-[#131621] px-2 py-0.5 text-[10px] text-[#c4cbe0]"
                                    >
                                      #{tag}
                                    </span>
                                  ))}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => toggleExcludeItem(idx)}
                                className="btn-secondary min-h-[40px] shrink-0 rounded-lg px-2.5 text-[11px] sm:min-h-0 sm:h-7"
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
                <div className="tactile-well rounded-2xl p-3.5">
                  <label className="flex cursor-pointer items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={syncToRoadmap}
                      onChange={(e) => setSyncToRoadmap(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded accent-[#ffb627]"
                    />
                    <div className="min-w-0 flex-1">
                      <span className="block text-xs font-bold text-[#f7f8fc]">
                        同步生成路线图已完成节点
                      </span>
                      <span className="mt-0.5 block text-[11px] text-[#aeb6cc]">
                        勾选后将在「工程闯关路线图」中自动插入或点亮对应的已通关节点，补齐历史学习进度。
                      </span>
                    </div>
                  </label>

                  {syncToRoadmap && (
                    <div className="mt-2.5 pl-6">
                      <label className="mb-1 block text-[11px] font-semibold text-[#98a2be]">
                        归入路线图阶段名称（同名现有节点会自动点亮不重复创建）
                      </label>
                      <input
                        type="text"
                        value={roadmapPhase}
                        onChange={(e) => setRoadmapPhase(e.target.value)}
                        placeholder="历史补录 · 已掌握"
                        className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9 sm:max-w-xs"
                      />
                    </div>
                  )}
                </div>

                {submitError && (
                  <div className="rounded-xl border border-[#ff5c5c]/32 bg-[#ff5c5c]/[0.09] px-3 py-2 text-xs text-[#ff9494]">
                    {submitError}
                  </div>
                )}

                {/* Submit Button */}
                <button
                  type="button"
                  disabled={submitting || activeItems.length === 0}
                  onClick={() => void handleSyncSubmit()}
                  className="btn-primary flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl text-sm transition disabled:cursor-not-allowed sm:h-11"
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
