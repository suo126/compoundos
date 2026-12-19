'use client';

import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Loader2,
  MinusCircle,
  Plus,
  ReceiptText,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { buildPrompt } from '@/lib/prompts';
import {
  ALL_PILLARS,
  type ApiErrorResponse,
  type CheckoutPayload,
  type CheckoutRequest,
  type CheckoutResponse,
  type Pillar,
  type SyncChannel,
  type SyncStatus,
  type VocabQueueRecord,
} from '@/types/compound';
import {
  PILLAR_META,
  copyTextToClipboard,
  isValidHttpUrl,
  parseGeminiCheckoutJson,
} from './ui-meta';

export type CheckoutTab = 'gemini_json' | 'quick_loot';

interface CheckoutModalProps {
  open: boolean;
  initialTab: CheckoutTab;
  initialPillar: Pillar;
  initialPresetText?: string;
  fromPomodoro?: boolean;
  pendingVocab: VocabQueueRecord[];
  onClose: () => void;
  onCheckoutSuccess: (res: CheckoutResponse) => Promise<void>;
  onUnauthorized: () => void;
  onNotify: (payload: {
    message: string;
    xp?: number;
    tone?: 'success' | 'info' | 'error';
  }) => void;
}

const SYNC_CHANNEL_LABELS: Record<SyncChannel, string> = {
  notion: 'Notion',
  sheets: 'Sheets',
  docs: 'Docs',
  n8n: 'n8n',
};

const QUICK_DURATION_PRESETS = [15, 30, 45, 60] as const;

export function CheckoutModal({
  open,
  initialTab,
  initialPillar,
  initialPresetText,
  fromPomodoro = false,
  pendingVocab,
  onClose,
  onCheckoutSuccess,
  onUnauthorized,
  onNotify,
}: CheckoutModalProps) {
  const trimmedPreset = initialPresetText?.trim() ?? '';
  const initialGeminiParse =
    initialTab === 'gemini_json' && trimmedPreset
      ? parseGeminiCheckoutJson(trimmedPreset, initialPillar)
      : null;

  const [tab, setTab] = useState<CheckoutTab>(initialTab);

  // Tab 1: Gemini JSON state
  const [rawJson, setRawJson] = useState(
    initialTab === 'gemini_json' ? trimmedPreset : '',
  );
  const [parseError, setParseError] = useState<string | null>(
    initialGeminiParse && !initialGeminiParse.ok ? initialGeminiParse.error : null,
  );
  const [draftPayload, setDraftPayload] = useState<CheckoutPayload | null>(
    initialGeminiParse && initialGeminiParse.ok ? initialGeminiParse.payload : null,
  );
  const [geminiDuration, setGeminiDuration] = useState('');
  const [selectedVocabIds, setSelectedVocabIds] = useState<string[]>([]);

  // Tab 2: Quick Loot state
  const [quickPillar, setQuickPillar] = useState<Pillar>(initialPillar);
  const [quickSummary, setQuickSummary] = useState(
    initialTab === 'quick_loot' ? trimmedPreset : '',
  );
  const [quickTitle, setQuickTitle] = useState('');
  const [quickNotes, setQuickNotes] = useState('');
  const [quickDuration, setQuickDuration] = useState('');
  const [quickTagsText, setQuickTagsText] = useState('');

  // Shared submit/result state
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<CheckoutResponse | null>(null);
  const [copiedCheckoutPrompt, setCopiedCheckoutPrompt] = useState(false);

  if (!open) return null;

  function handleRawJsonChange(value: string) {
    setRawJson(value);
    setSubmitError(null);
    if (!value.trim()) {
      setDraftPayload(null);
      setParseError(null);
      return;
    }
    const parsed = parseGeminiCheckoutJson(value, initialPillar);
    if (parsed.ok) {
      setDraftPayload(parsed.payload);
      setParseError(null);
    } else {
      setDraftPayload(null);
      setParseError(parsed.error);
    }
  }

  async function handlePasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        handleRawJsonChange(text);
      }
    } catch {
      onNotify({
        message: '请直接在下方输入框内长按或 Ctrl/Cmd+V 粘贴',
        tone: 'info',
      });
    }
  }

  async function handleCopyCheckoutCommand() {
    const ok = await copyTextToClipboard(buildPrompt('checkout_only'));
    if (ok) {
      setCopiedCheckoutPrompt(true);
      onNotify({ message: '已复制「独立结账指令」', tone: 'success' });
      window.setTimeout(() => setCopiedCheckoutPrompt(false), 1600);
    }
  }

  function updateDraftField<K extends keyof CheckoutPayload>(
    key: K,
    value: CheckoutPayload[K],
  ) {
    setDraftPayload((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function updateTakeaway(index: number, value: string) {
    setDraftPayload((prev) => {
      if (!prev) return prev;
      const next = [...prev.takeaways];
      next[index] = value;
      return { ...prev, takeaways: next };
    });
  }

  function addTakeaway() {
    setDraftPayload((prev) =>
      prev ? { ...prev, takeaways: [...prev.takeaways, ''] } : prev,
    );
  }

  function removeTakeaway(index: number) {
    setDraftPayload((prev) => {
      if (!prev || prev.takeaways.length <= 1) return prev;
      return {
        ...prev,
        takeaways: prev.takeaways.filter((_, i) => i !== index),
      };
    });
  }

  function toggleVocabId(id: string) {
    setSelectedVocabIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleSubmitGemini(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    if (!draftPayload) {
      setSubmitError(parseError ?? '请先粘贴合法的 Gemini 结账 JSON');
      return;
    }

    const cleanedTakeaways = draftPayload.takeaways
      .map((t) => t.trim())
      .filter(Boolean);
    if (!draftPayload.title.trim() || cleanedTakeaways.length === 0) {
      setSubmitError('标题与至少 1 条核心结论不能为空');
      return;
    }

    const parsedDuration = geminiDuration.trim()
      ? Number(geminiDuration.trim())
      : undefined;
    const validDuration =
      typeof parsedDuration === 'number' &&
      Number.isFinite(parsedDuration) &&
      parsedDuration > 0
        ? Math.min(600, Math.round(parsedDuration))
        : undefined;

    const finalPayload: CheckoutPayload = {
      ...draftPayload,
      title: draftPayload.title.trim(),
      takeaways: cleanedTakeaways,
      action_scenario: draftPayload.action_scenario.trim(),
      review_question: draftPayload.review_question.trim(),
      loot_summary:
        draftPayload.loot_summary.trim() || draftPayload.title.trim(),
      tags: draftPayload.tags.map((t) => t.trim()).filter(Boolean),
    };

    const reqBody: CheckoutRequest = {
      mode: 'gemini_json',
      payload: finalPayload,
      raw_json: rawJson.trim() || undefined,
      duration_minutes: validDuration,
      practiced_vocab_ids:
        finalPayload.pillar === 'english' && selectedVocabIds.length > 0
          ? selectedVocabIds
          : undefined,
    };

    await submitCheckout(reqBody);
  }

  async function handleSubmitQuickLoot(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting) return;
    const summary = quickSummary.trim();
    if (!summary) {
      setSubmitError('请填写一句今日战利品摘要');
      return;
    }

    const title = quickTitle.trim() || summary.slice(0, 36);
    const parsedDuration = quickDuration.trim()
      ? Number(quickDuration.trim())
      : undefined;
    const validDuration =
      typeof parsedDuration === 'number' &&
      Number.isFinite(parsedDuration) &&
      parsedDuration > 0
        ? Math.min(600, Math.round(parsedDuration))
        : undefined;

    const tags = quickTagsText
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const reqBody: CheckoutRequest = {
      mode: 'quick_loot',
      pillar: quickPillar,
      title,
      loot_summary: summary,
      duration_minutes: validDuration,
      notes: quickNotes.trim() || undefined,
      tags: tags.length > 0 ? tags : undefined,
    };

    await submitCheckout(reqBody);
  }

  async function submitCheckout(body: CheckoutRequest) {
    setSubmitting(true);
    setSubmitError(null);

    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | CheckoutResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        setSubmitError(
          data && !data.ok && data.error
            ? data.error
            : '结账提交失败，请检查内容后重试',
        );
        return;
      }

      setResult(data);
      await onCheckoutSuccess(data);
    } catch {
      setSubmitError('网络异常，未能连接到结账服务');
    } finally {
      setSubmitting(false);
    }
  }

  function renderSyncBadges(syncStatus: SyncStatus) {
    const channels: SyncChannel[] = ['notion', 'sheets', 'docs', 'n8n'];
    return (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {channels.map((ch) => {
          const item = syncStatus[ch];
          const isOk = item.status === 'ok';
          const isErr = item.status === 'error';
          const hasLink = item.ref ? isValidHttpUrl(item.ref) : false;

          return (
            <div
              key={ch}
              title={item.error ?? item.ref ?? undefined}
              className={`flex flex-col gap-1 rounded-xl border p-2.5 ${
                isOk
                  ? 'border-emerald-500/35 bg-emerald-500/10'
                  : isErr
                    ? 'border-rose-500/35 bg-rose-500/10'
                    : 'border-zinc-800 bg-zinc-900/80'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-mono text-xs font-semibold text-zinc-100">
                  {SYNC_CHANNEL_LABELS[ch]}
                </span>
                {isOk ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                ) : isErr ? (
                  <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
                ) : (
                  <MinusCircle className="h-3.5 w-3.5 text-zinc-500" />
                )}
              </div>
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`truncate text-[11px] ${
                    isOk
                      ? 'text-emerald-300'
                      : isErr
                        ? 'text-rose-300'
                        : 'text-zinc-500'
                  }`}
                >
                  {isOk
                    ? '已同步'
                    : isErr
                      ? item.error || '同步失败'
                      : item.error || '未配置跳过'}
                </span>
                {hasLink && item.ref && (
                  <a
                    href={item.ref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 text-emerald-300 hover:text-emerald-200"
                    aria-label={`打开 ${SYNC_CHANNEL_LABELS[ch]} 链接`}
                  >
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="10 秒结账收口弹窗"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="surface-elevated flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-zinc-800/90 sm:rounded-2xl">
        {/* Modal Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-zinc-800/80 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/12 text-emerald-400">
              <ReceiptText className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100 sm:text-base">
                10 秒结账收口
              </h2>
              <p className="text-[11px] text-zinc-500">
                一处入库 · 自动四路分发 Notion / Sheets / Docs / n8n
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭结账弹窗"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 transition hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 pb-safe">
          {result ? (
            /* Post-Checkout Sync Receipt View */
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                    <span className="text-sm font-semibold text-emerald-200">
                      战利品已入库并完成结算！
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 font-mono text-xs font-semibold text-amber-300">
                    <Sparkles className="h-3.5 w-3.5" />+{result.xp_earned} XP
                  </span>
                </div>
                <p className="mt-2 text-sm font-medium text-zinc-100">
                  {result.payload.title}
                </p>
                <p className="mt-1 text-xs text-zinc-300">
                  {result.payload.loot_summary}
                </p>
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-zinc-400">
                  四端通道同步结果
                </p>
                {renderSyncBadges(result.sync_status)}
              </div>

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setRawJson('');
                    setParseError(null);
                    setDraftPayload(null);
                    setGeminiDuration('');
                    setSelectedVocabIds([]);
                    setQuickSummary('');
                    setQuickTitle('');
                    setQuickNotes('');
                    setQuickDuration('');
                    setQuickTagsText('');
                    setSubmitError(null);
                  }}
                  className="flex h-11 flex-1 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800"
                >
                  继续记录一条
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex h-11 flex-1 items-center justify-center rounded-xl bg-amber-500 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
                >
                  返回指挥舱
                </button>
              </div>
            </div>
          ) : (
            /* Tabs + Forms */
            <div>
              {/* Segmented Tabs */}
              <div className="mb-4 grid grid-cols-2 gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setTab('gemini_json');
                    setSubmitError(null);
                  }}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition ${
                    tab === 'gemini_json'
                      ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <ClipboardPaste className="h-3.5 w-3.5 text-amber-400" />
                  <span>Gemini 结账解析</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('quick_loot');
                    setSubmitError(null);
                  }}
                  className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition ${
                    tab === 'quick_loot'
                      ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <Zap className="h-3.5 w-3.5 text-emerald-400" />
                  <span>手机 10 秒快记</span>
                </button>
              </div>

              {fromPomodoro && (
                <div className="mb-3 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] px-3 py-2 text-[11px] text-emerald-200">
                  刚刚完成的番茄钟时长与 XP 已自动入账；此处只需沉淀知识战利品，额外时长可留空以免重复计算。
                </div>
              )}

              {tab === 'gemini_json' ? (
                <form onSubmit={handleSubmitGemini} className="space-y-4">
                  {/* Paste Box */}
                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="gemini-json-input"
                        className="text-xs font-medium text-zinc-300"
                      >
                        粘贴 Gemini 输出的结账 JSON（支持带 ```json 围栏）
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyCheckoutCommand()}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-400 transition hover:text-zinc-200"
                        >
                          {copiedCheckoutPrompt ? (
                            <Check className="h-3 w-3 text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>复制结账指令</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePasteFromClipboard()}
                          className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-300 transition hover:bg-amber-500/20"
                        >
                          <ClipboardPaste className="h-3 w-3" />
                          <span>一键粘贴</span>
                        </button>
                      </div>
                    </div>

                    <textarea
                      id="gemini-json-input"
                      rows={5}
                      value={rawJson}
                      onChange={(e) => handleRawJsonChange(e.target.value)}
                      placeholder={'粘贴向 Gemini 发送「结账」后生成的 ```json { ... } ``` 内容，下方即时解析预览'}
                      className="w-full rounded-xl border border-zinc-800 bg-zinc-950/90 p-3 font-mono text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none focus:ring-1 focus:ring-amber-500/25"
                    />

                    {parseError && (
                      <div className="mt-2 flex items-center gap-1.5 text-xs text-rose-400">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>{parseError}</span>
                      </div>
                    )}
                  </div>

                  {/* Live Editable Preview */}
                  {draftPayload && (
                    <div className="space-y-3 rounded-2xl border border-emerald-500/25 bg-zinc-950/75 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          JSON 解析成功 · 提交前可快速微调
                        </span>
                        <select
                          value={draftPayload.pillar}
                          onChange={(e) =>
                            updateDraftField('pillar', e.target.value as Pillar)
                          }
                          aria-label="选择所属支柱"
                          className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-xs font-medium text-zinc-200 focus:border-amber-500/60 focus:outline-none"
                        >
                          {ALL_PILLARS.map((p) => (
                            <option key={p} value={p}>
                              {PILLAR_META[p].label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Title */}
                      <div>
                        <label className="mb-1 block text-[11px] text-zinc-500">
                          主题标题
                        </label>
                        <input
                          type="text"
                          value={draftPayload.title}
                          onChange={(e) =>
                            updateDraftField('title', e.target.value)
                          }
                          className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-900/90 px-3 text-xs font-medium text-zinc-100 focus:border-amber-500/50 focus:outline-none"
                        />
                      </div>

                      {/* Loot Summary */}
                      <div>
                        <label className="mb-1 block text-[11px] text-zinc-500">
                          一句话战利品摘要（将印在今日小票上）
                        </label>
                        <input
                          type="text"
                          value={draftPayload.loot_summary}
                          onChange={(e) =>
                            updateDraftField('loot_summary', e.target.value)
                          }
                          className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-900/90 px-3 text-xs text-zinc-100 focus:border-amber-500/50 focus:outline-none"
                        />
                      </div>

                      {/* Takeaways */}
                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label className="text-[11px] text-zinc-500">
                            核心结论（{draftPayload.takeaways.length} 条）
                          </label>
                          <button
                            type="button"
                            onClick={addTakeaway}
                            className="inline-flex items-center gap-0.5 text-[11px] text-amber-400 hover:text-amber-300"
                          >
                            <Plus className="h-3 w-3" />
                            <span>添加一条</span>
                          </button>
                        </div>
                        <div className="space-y-1.5">
                          {draftPayload.takeaways.map((item, idx) => (
                            <div key={idx} className="flex items-center gap-1.5">
                              <span className="w-4 shrink-0 text-center font-mono text-[10px] text-zinc-500">
                                {idx + 1}.
                              </span>
                              <input
                                type="text"
                                value={item}
                                onChange={(e) =>
                                  updateTakeaway(idx, e.target.value)
                                }
                                className="h-8 flex-1 rounded-lg border border-zinc-800 bg-zinc-900/90 px-2.5 text-xs text-zinc-100 focus:border-amber-500/50 focus:outline-none"
                              />
                              {draftPayload.takeaways.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => removeTakeaway(idx)}
                                  aria-label="删除结论"
                                  className="rounded p-1 text-zinc-600 hover:text-rose-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Review Question */}
                      <div>
                        <label className="mb-1 block text-[11px] text-zinc-500">
                          盲盒自测题（1/3/7/14/30 天后抽检）
                        </label>
                        <textarea
                          rows={2}
                          value={draftPayload.review_question}
                          onChange={(e) =>
                            updateDraftField('review_question', e.target.value)
                          }
                          className="w-full resize-none rounded-lg border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/50 focus:outline-none"
                        />
                      </div>

                      {/* Action Scenario & Optional Duration */}
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] text-zinc-500">
                            迁移应用场景
                          </label>
                          <input
                            type="text"
                            value={draftPayload.action_scenario}
                            onChange={(e) =>
                              updateDraftField('action_scenario', e.target.value)
                            }
                            className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-900/90 px-3 text-xs text-zinc-100 focus:border-amber-500/50 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-zinc-500">
                            附加专注分钟（选填）
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={600}
                            value={geminiDuration}
                            onChange={(e) => setGeminiDuration(e.target.value)}
                            placeholder="如 30"
                            className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-900/90 px-3 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/50 focus:outline-none"
                          />
                        </div>
                      </div>

                      {/* English Practiced Vocab Checkboxes */}
                      {draftPayload.pillar === 'english' &&
                        pendingVocab.length > 0 && (
                          <div className="border-t border-zinc-800/80 pt-2.5">
                            <p className="mb-1.5 text-[11px] text-sky-300">
                              勾选本次已练完的生词（提交后自动消词）：
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {pendingVocab.slice(0, 12).map((v) => {
                                const checked = selectedVocabIds.includes(v.id);
                                return (
                                  <button
                                    key={v.id}
                                    type="button"
                                    onClick={() => toggleVocabId(v.id)}
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 font-mono text-[11px] transition ${
                                      checked
                                        ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                                        : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700'
                                    }`}
                                  >
                                    {checked && <Check className="h-3 w-3" />}
                                    <span>{v.word}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                    </div>
                  )}

                  {submitError && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                      {submitError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || !draftPayload}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-emerald-400 text-sm font-semibold text-zinc-950 shadow-[0_8px_24px_-6px_rgba(245,158,11,0.4)] transition hover:brightness-105 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>正在入库并四路同步…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-4 w-4" />
                        <span>确认结账并四路同步</span>
                      </>
                    )}
                  </button>
                </form>
              ) : (
                /* Tab 2: 10-second Mobile Quick Loot */
                <form onSubmit={handleSubmitQuickLoot} className="space-y-4">
                  {/* Pillar Pills */}
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                      选择支柱
                    </label>
                    <div className="grid grid-cols-5 gap-1.5">
                      {ALL_PILLARS.map((p) => {
                        const meta = PILLAR_META[p];
                        const active = quickPillar === p;
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setQuickPillar(p)}
                            className={`min-h-[42px] rounded-xl border text-xs font-semibold transition ${
                              active
                                ? `${meta.accentBorder} ${meta.accentBgSoft} ${meta.accentText}`
                                : 'border-zinc-800 bg-zinc-900/75 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                            }`}
                          >
                            {meta.shortLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 1-Sentence Loot Summary (Required) */}
                  <div>
                    <label
                      htmlFor="quick-loot-summary"
                      className="mb-1.5 block text-xs font-medium text-zinc-300"
                    >
                      一句话战利品摘要 <span className="text-amber-400">*</span>
                    </label>
                    <textarea
                      id="quick-loot-summary"
                      rows={2}
                      required
                      maxLength={500}
                      value={quickSummary}
                      onChange={(e) => {
                        setQuickSummary(e.target.value);
                        setSubmitError(null);
                      }}
                      placeholder="例：完成 65 分钟胸背力量训练，硬拉稳住 100kg 4×5"
                      className="w-full resize-none rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none focus:ring-1 focus:ring-emerald-500/25"
                    />
                  </div>

                  {/* Quick Focus Duration Presets + Input */}
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                      本次投入分钟（选填，自动计入支柱进度）
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {QUICK_DURATION_PRESETS.map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => setQuickDuration(String(mins))}
                          className={`h-9 rounded-lg border px-3 font-mono text-xs font-semibold transition ${
                            quickDuration === String(mins)
                              ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                              : 'border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                          }`}
                        >
                          +{mins}m
                        </button>
                      ))}
                      <input
                        type="number"
                        min={0}
                        max={600}
                        value={quickDuration}
                        onChange={(e) => setQuickDuration(e.target.value)}
                        placeholder="自定义分钟"
                        className="h-9 w-28 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Optional Title & Notes */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-500">
                        卡片标题（留空则自动截取摘要）
                      </label>
                      <input
                        type="text"
                        maxLength={200}
                        value={quickTitle}
                        onChange={(e) => setQuickTitle(e.target.value)}
                        placeholder="可选标题"
                        className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-950/90 px-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-zinc-500">
                        标签（空格或逗号分隔，选填）
                      </label>
                      <input
                        type="text"
                        value={quickTagsText}
                        onChange={(e) => setQuickTagsText(e.target.value)}
                        placeholder="例：力量训练 硬拉 PR"
                        className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-950/90 px-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-500">
                      补充笔记（选填）
                    </label>
                    <textarea
                      rows={2}
                      value={quickNotes}
                      onChange={(e) => setQuickNotes(e.target.value)}
                      placeholder="关键感受、配速/重量记录、书摘页码…"
                      className="w-full resize-none rounded-xl border border-zinc-800 bg-zinc-950/90 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-zinc-700 focus:outline-none"
                    />
                  </div>

                  {submitError && (
                    <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                      {submitError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || !quickSummary.trim()}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 text-sm font-semibold text-zinc-950 shadow-[0_8px_24px_-6px_rgba(16,185,129,0.45)] transition hover:bg-emerald-400 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>极速入库中…</span>
                      </>
                    ) : (
                      <>
                        <Zap className="h-4 w-4" />
                        <span>1 秒完成入库与打卡</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
