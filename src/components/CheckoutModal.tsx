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
              className="flex flex-col gap-1 rounded-lg bg-[#0c0d0f]/75 p-2.5"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-medium text-[#f2f3f5]">
                  {SYNC_CHANNEL_LABELS[ch]}
                </span>
                {isOk ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#6fb38a]" />
                ) : isErr ? (
                  <AlertCircle className="h-3.5 w-3.5 text-[#d97777]" />
                ) : (
                  <MinusCircle className="h-3.5 w-3.5 text-[#5c616b]" />
                )}
              </div>
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`truncate text-[11px] ${
                    isOk
                      ? 'text-[#84be9b]'
                      : isErr
                        ? 'text-[#e29797]'
                        : 'text-[#6c727f]'
                  }`}
                >
                  {isOk
                    ? '已同步'
                    : isErr
                      ? item.error || '同步失败'
                      : item.error || '未配置'}
                </span>
                {hasLink && item.ref && (
                  <a
                    href={item.ref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 text-[#a1a6b0] hover:text-[#f2f3f5]"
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
      aria-label="结账与快记弹窗"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="surface-elevated flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl ring-1 ring-white/[0.08] sm:rounded-xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-[#f2f3f5] sm:text-[15px]">
              结账 / 快记
            </h2>
            <p className="text-[11px] text-[#6c727f]">
              入库并自动分发 Notion · Sheets · Docs · n8n
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭结账弹窗"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1c1e22] text-[#8a8f98] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 pb-safe">
          {result ? (
            <div className="space-y-4">
              <div className="rounded-xl bg-[#0c0d0f]/75 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#6fb38a]" />
                    <span className="text-sm font-semibold text-[#f2f3f5]">
                      已入库并完成结算
                    </span>
                  </div>
                  <span className="text-xs font-semibold tabular-nums text-[#d99b43]">
                    +{result.xp_earned} XP
                  </span>
                </div>
                <p className="mt-2 text-sm font-medium text-[#f2f3f5]">
                  {result.payload.title}
                </p>
                <p className="mt-1 text-xs text-[#8a8f98]">
                  {result.payload.loot_summary}
                </p>
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-[#8a8f98]">
                  通道同步状态
                </p>
                {renderSyncBadges(result.sync_status)}
              </div>

              <div className="flex items-center gap-2 pt-1">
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
                  className="flex h-10 flex-1 items-center justify-center rounded-lg bg-[#1c1e22] text-xs font-medium text-[#d4d7de] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
                >
                  继续记录
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="flex h-10 flex-1 items-center justify-center rounded-lg bg-[#f2f3f5] text-xs font-semibold text-[#0c0d0f] transition hover:bg-white"
                >
                  返回工作台
                </button>
              </div>
            </div>
          ) : (
            <div>
              {/* Segmented Tabs */}
              <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-[#0c0d0f] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setTab('gemini_json');
                    setSubmitError(null);
                  }}
                  className={`flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition ${
                    tab === 'gemini_json'
                      ? 'bg-[#1c1e22] text-[#f2f3f5]'
                      : 'text-[#6c727f] hover:text-[#d4d7de]'
                  }`}
                >
                  <ClipboardPaste className="h-3.5 w-3.5" />
                  <span>Gemini 结账解析</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('quick_loot');
                    setSubmitError(null);
                  }}
                  className={`flex h-8 items-center justify-center gap-1.5 rounded-md text-xs font-medium transition ${
                    tab === 'quick_loot'
                      ? 'bg-[#1c1e22] text-[#f2f3f5]'
                      : 'text-[#6c727f] hover:text-[#d4d7de]'
                  }`}
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>10 秒快记</span>
                </button>
              </div>

              {fromPomodoro && (
                <div className="mb-3 rounded-lg bg-[#d99b43]/10 px-3 py-2 text-[11px] text-[#e3b162]">
                  番茄钟时长与 XP 已自动入账；此处只需记录知识卡片，附加时长可留空。
                </div>
              )}

              {tab === 'gemini_json' ? (
                <form onSubmit={handleSubmitGemini} className="space-y-4">
                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="gemini-json-input"
                        className="text-xs font-medium text-[#a1a6b0]"
                      >
                        粘贴 Gemini 结账 JSON
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyCheckoutCommand()}
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-[#1c1e22] px-2 text-[11px] text-[#a1a6b0] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
                        >
                          {copiedCheckoutPrompt ? (
                            <Check className="h-3 w-3 text-[#d99b43]" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>结账指令</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePasteFromClipboard()}
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-[#1c1e22] px-2.5 text-[11px] font-medium text-[#f2f3f5] transition hover:bg-[#252830]"
                        >
                          <ClipboardPaste className="h-3 w-3" />
                          <span>粘贴</span>
                        </button>
                      </div>
                    </div>

                    <textarea
                      id="gemini-json-input"
                      rows={5}
                      value={rawJson}
                      onChange={(e) => handleRawJsonChange(e.target.value)}
                      placeholder={'粘贴 Gemini 返回的 ```json { ... } ``` 内容，下方实时解析'}
                      className="w-full rounded-lg bg-[#0c0d0f] p-3 font-mono text-xs leading-relaxed text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                    />

                    {parseError && (
                      <div className="mt-2 flex items-center gap-1.5 text-xs text-[#e29797]">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>{parseError}</span>
                      </div>
                    )}
                  </div>

                  {draftPayload && (
                    <div className="space-y-3 rounded-xl bg-[#0c0d0f]/75 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#84be9b]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          解析成功，可微调后提交
                        </span>
                        <select
                          value={draftPayload.pillar}
                          onChange={(e) =>
                            updateDraftField('pillar', e.target.value as Pillar)
                          }
                          aria-label="选择所属支柱"
                          className="rounded-md bg-[#1c1e22] px-2.5 py-1 text-xs font-medium text-[#f2f3f5] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                        >
                          {ALL_PILLARS.map((p) => (
                            <option key={p} value={p}>
                              {PILLAR_META[p].label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] text-[#6c727f]">
                          标题
                        </label>
                        <input
                          type="text"
                          value={draftPayload.title}
                          onChange={(e) =>
                            updateDraftField('title', e.target.value)
                          }
                          className="h-9 w-full rounded-lg bg-[#141518] px-3 text-xs font-medium text-[#f2f3f5] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] text-[#6c727f]">
                          一句话摘要
                        </label>
                        <input
                          type="text"
                          value={draftPayload.loot_summary}
                          onChange={(e) =>
                            updateDraftField('loot_summary', e.target.value)
                          }
                          className="h-9 w-full rounded-lg bg-[#141518] px-3 text-xs text-[#f2f3f5] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                        />
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label className="text-[11px] text-[#6c727f]">
                            核心结论（{draftPayload.takeaways.length} 条）
                          </label>
                          <button
                            type="button"
                            onClick={addTakeaway}
                            className="inline-flex items-center gap-0.5 text-[11px] text-[#d99b43] hover:text-[#e5b363]"
                          >
                            <Plus className="h-3 w-3" />
                            <span>添加</span>
                          </button>
                        </div>
                        <div className="space-y-1.5">
                          {draftPayload.takeaways.map((item, idx) => (
                            <div key={idx} className="flex items-center gap-1.5">
                              <span className="w-4 shrink-0 text-center text-[11px] tabular-nums text-[#6c727f]">
                                {idx + 1}.
                              </span>
                              <input
                                type="text"
                                value={item}
                                onChange={(e) =>
                                  updateTakeaway(idx, e.target.value)
                                }
                                className="h-8 flex-1 rounded-lg bg-[#141518] px-2.5 text-xs text-[#f2f3f5] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                              />
                              {draftPayload.takeaways.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => removeTakeaway(idx)}
                                  aria-label="删除结论"
                                  className="rounded p-1 text-[#5c616b] hover:text-[#e29797]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] text-[#6c727f]">
                          主动回忆自测题
                        </label>
                        <textarea
                          rows={2}
                          value={draftPayload.review_question}
                          onChange={(e) =>
                            updateDraftField('review_question', e.target.value)
                          }
                          className="w-full resize-none rounded-lg bg-[#141518] px-3 py-2 text-xs text-[#f2f3f5] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] text-[#6c727f]">
                            迁移场景
                          </label>
                          <input
                            type="text"
                            value={draftPayload.action_scenario}
                            onChange={(e) =>
                              updateDraftField('action_scenario', e.target.value)
                            }
                            className="h-9 w-full rounded-lg bg-[#141518] px-3 text-xs text-[#f2f3f5] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-[#6c727f]">
                            附加分钟（选填）
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={600}
                            value={geminiDuration}
                            onChange={(e) => setGeminiDuration(e.target.value)}
                            placeholder="如 30"
                            className="h-9 w-full rounded-lg bg-[#141518] px-3 text-xs tabular-nums text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                          />
                        </div>
                      </div>

                      {draftPayload.pillar === 'english' &&
                        pendingVocab.length > 0 && (
                          <div className="border-t border-white/[0.06] pt-2.5">
                            <p className="mb-1.5 text-[11px] text-[#8a8f98]">
                              勾选本次已练完的生词：
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {pendingVocab.slice(0, 12).map((v) => {
                                const checked = selectedVocabIds.includes(v.id);
                                return (
                                  <button
                                    key={v.id}
                                    type="button"
                                    onClick={() => toggleVocabId(v.id)}
                                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] transition ${
                                      checked
                                        ? 'bg-[#f2f3f5] font-medium text-[#0c0d0f]'
                                        : 'bg-[#1c1e22] text-[#a1a6b0] hover:text-[#f2f3f5]'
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
                    <div className="rounded-lg bg-[#d97777]/12 px-3 py-2 text-xs text-[#e29797]">
                      {submitError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || !draftPayload}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#f2f3f5] text-[13px] font-semibold text-[#0c0d0f] transition hover:bg-white active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>入库并同步中…</span>
                      </>
                    ) : (
                      <span>确认结账并同步</span>
                    )}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleSubmitQuickLoot} className="space-y-4">
                  {/* Pillar Selector */}
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#a1a6b0]">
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
                            className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition ${
                              active
                                ? 'bg-[#f2f3f5] font-semibold text-[#0c0d0f]'
                                : 'bg-[#1c1e22] text-[#a1a6b0] hover:bg-[#252830] hover:text-[#f2f3f5]'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${meta.dotColor}`}
                            />
                            <span>{meta.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Summary */}
                  <div>
                    <label
                      htmlFor="quick-loot-summary"
                      className="mb-1.5 block text-xs font-medium text-[#a1a6b0]"
                    >
                      一句话战利品摘要 <span className="text-[#d99b43]">*</span>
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
                      placeholder="例：完成 60 分钟胸背力量训练，硬拉稳住 100kg 4×5"
                      className="w-full resize-none rounded-lg bg-[#0c0d0f] px-3 py-2.5 text-sm text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                    />
                  </div>

                  {/* Duration Presets */}
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-[#a1a6b0]">
                      投入分钟（选填）
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {QUICK_DURATION_PRESETS.map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => setQuickDuration(String(mins))}
                          className={`h-8 rounded-lg px-3 text-xs font-medium tabular-nums transition ${
                            quickDuration === String(mins)
                              ? 'bg-[#252830] font-semibold text-[#f2f3f5] ring-1 ring-[#d99b43]/50'
                              : 'bg-[#1c1e22] text-[#a1a6b0] hover:text-[#f2f3f5]'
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
                        placeholder="自定义"
                        className="h-8 w-24 rounded-lg bg-[#0c0d0f] px-2.5 text-xs tabular-nums text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                      />
                    </div>
                  </div>

                  {/* Optional Title & Tags */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] text-[#6c727f]">
                        卡片标题（留空自动截取）
                      </label>
                      <input
                        type="text"
                        maxLength={200}
                        value={quickTitle}
                        onChange={(e) => setQuickTitle(e.target.value)}
                        placeholder="可选标题"
                        className="h-9 w-full rounded-lg bg-[#0c0d0f] px-3 text-xs text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-[#6c727f]">
                        标签（空格或逗号分隔）
                      </label>
                      <input
                        type="text"
                        value={quickTagsText}
                        onChange={(e) => setQuickTagsText(e.target.value)}
                        placeholder="例：力量训练 硬拉 PR"
                        className="h-9 w-full rounded-lg bg-[#0c0d0f] px-3 text-xs text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] text-[#6c727f]">
                      补充笔记（选填）
                    </label>
                    <textarea
                      rows={2}
                      value={quickNotes}
                      onChange={(e) => setQuickNotes(e.target.value)}
                      placeholder="关键感受、配速/重量记录、书摘页码…"
                      className="w-full resize-none rounded-lg bg-[#0c0d0f] px-3 py-2 text-xs text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
                    />
                  </div>

                  {submitError && (
                    <div className="rounded-lg bg-[#d97777]/12 px-3 py-2 text-xs text-[#e29797]">
                      {submitError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || !quickSummary.trim()}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#f2f3f5] text-[13px] font-semibold text-[#0c0d0f] transition hover:bg-white active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>入库中…</span>
                      </>
                    ) : (
                      <span>完成入库与打卡</span>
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
