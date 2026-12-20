'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Loader2,
  Plus,
  ReceiptText,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  buildInterrogationPrompt,
  buildPrompt,
  type InterrogationPillar,
} from '@/lib/prompts';
import {
  ALL_PILLARS,
  type ApiErrorResponse,
  type CheckoutPayload,
  type CheckoutRequest,
  type CheckoutResponse,
  type Pillar,
  type VocabQueueRecord,
} from '@/types/compound';
import { SyncStatusBadges, SyncThinkingLoader } from './SyncStatusBadges';
import {
  PILLAR_META,
  copyTextToClipboard,
  parseGeminiCheckoutJson,
} from './ui-meta';

export type CheckoutTab = 'gemini_json' | 'quick_loot';
type ModalTab = CheckoutTab | 'gemini_prompt';

interface CheckoutModalProps {
  open: boolean;
  initialTab: CheckoutTab;
  initialPillar: Pillar;
  initialPresetText?: string;
  fromPomodoro?: boolean;
  pendingVocab: VocabQueueRecord[];
  onClose: () => void;
  onCheckoutSuccess: (res: CheckoutResponse) => Promise<void>;
  onSyncingChange?: (syncing: boolean) => void;
  onUnauthorized: () => void;
  onNotify: (payload: {
    message: string;
    xp?: number;
    tone?: 'success' | 'info' | 'error';
  }) => void;
}

const INTERROGATION_PILLARS: ReadonlyArray<{
  id: InterrogationPillar;
  label: string;
}> = [
  { id: 'reading', label: '阅读' },
  { id: 'coding', label: '编程' },
  { id: 'english', label: '英语' },
  { id: 'thinking', label: '思维' },
];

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
  onSyncingChange,
  onUnauthorized,
  onNotify,
}: CheckoutModalProps) {
  const trimmedPreset = initialPresetText?.trim() ?? '';
  const initialGeminiParse =
    initialTab === 'gemini_json' && trimmedPreset
      ? parseGeminiCheckoutJson(trimmedPreset, initialPillar)
      : null;

  const [tab, setTab] = useState<ModalTab>(initialTab);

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
  const [geminiDuration, setGeminiDuration] = useState(
    initialGeminiParse && initialGeminiParse.ok && initialGeminiParse.durationMinutes
      ? String(initialGeminiParse.durationMinutes)
      : '',
  );
  const [selectedVocabIds, setSelectedVocabIds] = useState<string[]>([]);
  const [promptPillar, setPromptPillar] = useState<InterrogationPillar>(
    initialPillar === 'fitness' ? 'reading' : initialPillar,
  );
  const [copiedInterrogationPrompt, setCopiedInterrogationPrompt] = useState(false);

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
  const [submitStartedAt, setSubmitStartedAt] = useState<number | undefined>(
    undefined,
  );
  const [lastElapsedMs, setLastElapsedMs] = useState<number | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [result, setResult] = useState<CheckoutResponse | null>(null);
  const [copiedCheckoutPrompt, setCopiedCheckoutPrompt] = useState(false);
  const progressPanelRef = useRef<HTMLDivElement | null>(null);

  const generatedInterrogationPrompt = useMemo(
    () =>
      buildInterrogationPrompt(promptPillar, {
        vocabWords:
          promptPillar === 'english'
            ? pendingVocab.slice(0, 8).map((v) => v.word)
            : undefined,
      }),
    [promptPillar, pendingVocab],
  );

  useEffect(() => {
    return () => {
      onSyncingChange?.(false);
    };
  }, [onSyncingChange]);

  useEffect(() => {
    if (!submitting) return;
    const el = progressPanelRef.current;
    if (!el) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({
      block: 'nearest',
      behavior: reduced ? 'auto' : 'smooth',
    });
  }, [submitting]);

  if (!open) return null;

  function handleRawJsonChange(value: string) {
    setRawJson(value);
    setSubmitError(null);
    if (!value.trim()) {
      setDraftPayload(null);
      setParseError(null);
      return;
    }
    const parsed = parseGeminiCheckoutJson(value, promptPillar);
    if (parsed.ok) {
      setDraftPayload(parsed.payload);
      setParseError(null);
      if (parsed.durationMinutes && !geminiDuration.trim()) {
        setGeminiDuration(String(parsed.durationMinutes));
      }
    } else {
      setDraftPayload(null);
      setParseError(parsed.error);
    }
  }

  async function handleCopyInterrogationPrompt() {
    const ok = await copyTextToClipboard(generatedInterrogationPrompt);
    if (ok) {
      setCopiedInterrogationPrompt(true);
      onNotify({
        message: `已复制「${PILLAR_META[promptPillar].shortLabel}」Gemini 拷问提示词，拷问完发送「结账」即可粘贴入库`,
        tone: 'success',
      });
      window.setTimeout(() => setCopiedInterrogationPrompt(false), 1800);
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
    const startedAt = Date.now();
    setSubmitStartedAt(startedAt);
    setLastElapsedMs(null);
    setSubmitting(true);
    setSubmitError(null);
    onSyncingChange?.(true);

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

      setLastElapsedMs(Math.max(1, Date.now() - startedAt));
      setResult(data);
      await onCheckoutSuccess(data);
    } catch {
      setSubmitError('网络异常，未能连接到结账服务');
    } finally {
      setSubmitting(false);
      onSyncingChange?.(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="结账与快记弹窗"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#090b12]/80 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="surface-elevated flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-3">
            <span
              className="inline-grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[#ffb627]/32 border-b-[3px] border-b-[#543705] bg-gradient-to-b from-[#3d2d14] to-[#291e0e] text-[#ffd275] shadow-[inset_0_1px_0_rgba(255,228,165,0.22)]"
              aria-hidden="true"
            >
              <ReceiptText className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[#f7f8fc] sm:text-base">
                结账 / 快记
              </h2>
              <p className="text-[11px] text-[#98a2be]">
                入库并自动分发 Notion · Sheets · Docs · n8n
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="关闭结账弹窗"
            aria-label="关闭结账弹窗"
            className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#c4cbe0] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 pb-safe">
          {result ? (
            <div className="space-y-4">
              <div className="tactile-card rounded-2xl border-[#2dd4a8]/35 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-[#2dd4a8]" />
                    <span className="text-sm font-bold text-[#f7f8fc]">
                      已入库并完成结算
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <SyncThinkingLoader
                      running={false}
                      elapsedMs={lastElapsedMs}
                      settled
                    />
                    <span className="rounded-lg border border-[#ffb627]/40 bg-[#ffb627]/16 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-[#ffd275]">
                      +{result.xp_earned} XP
                    </span>
                  </div>
                </div>
                <p className="mt-3 text-sm font-bold text-[#f7f8fc]">
                  {result.payload.title}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#c4cbe0]">
                  {result.payload.loot_summary}
                </p>
              </div>

              <SyncStatusBadges
                syncStatus={result.sync_status}
                durationMs={lastElapsedMs}
                includeN8n
                variant="detailed"
              />

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setResult(null);
                    setSubmitStartedAt(undefined);
                    setLastElapsedMs(null);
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
                  className="btn-secondary flex h-11 flex-1 items-center justify-center text-xs font-bold"
                >
                  继续记录
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="btn-primary flex h-11 flex-1 items-center justify-center text-xs font-bold"
                >
                  返回工作台
                </button>
              </div>
            </div>
          ) : (
            <div>
              {/* Tactile 3-Tab Rocker */}
              <div className="tactile-well mb-4 grid grid-cols-3 gap-1 rounded-2xl p-1">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setTab('gemini_json');
                    setSubmitError(null);
                  }}
                  className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:h-9 sm:px-2.5 sm:text-xs ${
                    tab === 'gemini_json'
                      ? 'border border-white/[0.11] bg-[#252a3d] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_3px_8px_rgba(0,0,0,0.35)]'
                      : 'border border-transparent text-[#98a2be] hover:text-[#f7f8fc]'
                  }`}
                >
                  <ClipboardPaste className="hidden h-3.5 w-3.5 shrink-0 text-[#4da6ff] sm:inline" />
                  <span className="truncate">粘贴 JSON 入库</span>
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setTab('quick_loot');
                    setSubmitError(null);
                  }}
                  className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:h-9 sm:px-2.5 sm:text-xs ${
                    tab === 'quick_loot'
                      ? 'border border-white/[0.11] bg-[#252a3d] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_3px_8px_rgba(0,0,0,0.35)]'
                      : 'border border-transparent text-[#98a2be] hover:text-[#f7f8fc]'
                  }`}
                >
                  <Zap className="hidden h-3.5 w-3.5 shrink-0 text-[#2dd4a8] sm:inline" />
                  <span className="truncate">快速记账</span>
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setTab('gemini_prompt');
                    setSubmitError(null);
                  }}
                  className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-1.5 text-[11px] font-bold transition disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0 sm:h-9 sm:px-2.5 sm:text-xs ${
                    tab === 'gemini_prompt'
                      ? 'border border-white/[0.11] bg-[#252a3d] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_3px_8px_rgba(0,0,0,0.35)]'
                      : 'border border-transparent text-[#98a2be] hover:text-[#f7f8fc]'
                  }`}
                >
                  <Sparkles className="hidden h-3.5 w-3.5 shrink-0 text-[#ffb627] sm:inline" />
                  <span className="truncate">Gemini 提示词</span>
                </button>
              </div>

              {fromPomodoro && (
                <div className="mb-3.5 rounded-xl border border-[#2dd4a8]/35 bg-[#2dd4a8]/12 px-3.5 py-2 text-xs text-[#7bf0cf]">
                  番茄钟时长与 XP 已自动入账；此处只需记录知识卡片，附加时长可留空。
                </div>
              )}

              {tab === 'gemini_json' ? (
                <form onSubmit={handleSubmitGemini} className="space-y-4">
                  {/* Compact Quick Prompt Shortcut Strip */}
                  <div className="tactile-well flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {INTERROGATION_PILLARS.map((item) => {
                        const pMeta = PILLAR_META[item.id];
                        const active = promptPillar === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setPromptPillar(item.id)}
                            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition sm:min-h-0 sm:h-7 sm:px-2 sm:text-[11px] ${
                              active
                                ? `${pMeta.accentBorder} ${pMeta.accentBgSoft} text-[#f7f8fc]`
                                : 'border-transparent text-[#98a2be] hover:text-[#f7f8fc]'
                            }`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${pMeta.dotColor}`} />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleCopyInterrogationPrompt()}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-8 ${
                        copiedInterrogationPrompt ? 'btn-mint' : 'btn-mango'
                      }`}
                    >
                      {copiedInterrogationPrompt ? (
                        <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {copiedInterrogationPrompt
                          ? '已复制拷问词'
                          : '复制拷问提示词'}
                      </span>
                    </button>
                  </div>

                  <div>
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <label
                        htmlFor="gemini-json-input"
                        className="text-xs font-semibold text-[#c4cbe0]"
                      >
                        粘贴 Gemini 输出的 JSON（自动剥离围栏与闲聊）
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyCheckoutCommand()}
                          title="复制独立结账指令，粘贴到任意已有 Gemini 对话末尾"
                          className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-2.5 text-xs text-[#c4cbe0] sm:min-h-0 sm:h-7 sm:px-2 sm:text-[11px]"
                        >
                          {copiedCheckoutPrompt ? (
                            <Check className="h-3 w-3 text-[#2dd4a8]" />
                          ) : (
                            <Copy className="h-3 w-3 text-[#ffb627]" />
                          )}
                          <span>独立结账指令</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePasteFromClipboard()}
                          className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-3 text-xs text-[#f7f8fc] sm:min-h-0 sm:h-7 sm:px-2.5 sm:text-[11px]"
                        >
                          <ClipboardPaste className="h-3 w-3 text-[#4da6ff]" />
                          <span>粘贴</span>
                        </button>
                      </div>
                    </div>

                    <textarea
                      id="gemini-json-input"
                      rows={5}
                      value={rawJson}
                      onChange={(e) => handleRawJsonChange(e.target.value)}
                      placeholder={'直接粘贴 Gemini 整段回复或 ```json { ... } ```，下方实时解析（容忍尾随逗号与多余字段）'}
                      className="input-obsidian w-full rounded-xl p-3 font-mono text-xs leading-relaxed"
                    />

                    {parseError && (
                      <div
                        role="alert"
                        className="mt-2 flex items-start gap-2 rounded-xl border border-[#ff5c5c]/35 bg-[#ff5c5c]/12 px-3 py-2 text-xs text-[#ffb3b3]"
                      >
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#ff5c5c]" />
                        <span>{parseError}</span>
                      </div>
                    )}
                  </div>

                  {draftPayload && (
                    <div className="tactile-well space-y-3 rounded-2xl border-[#2dd4a8]/28 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#5ce8c3]">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[#2dd4a8]" />
                          解析成功，可微调后提交
                        </span>
                        <select
                          value={draftPayload.pillar}
                          onChange={(e) =>
                            updateDraftField('pillar', e.target.value as Pillar)
                          }
                          aria-label="选择所属支柱"
                          className="input-obsidian h-10 rounded-xl px-2.5 text-xs font-semibold sm:h-8"
                        >
                          {ALL_PILLARS.map((p) => (
                            <option key={p} value={p}>
                              {PILLAR_META[p].label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-[#98a2be]">
                          标题
                        </label>
                        <input
                          type="text"
                          value={draftPayload.title}
                          onChange={(e) =>
                            updateDraftField('title', e.target.value)
                          }
                          className="input-obsidian h-10 w-full rounded-xl px-3 text-xs font-semibold sm:h-9"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-[#98a2be]">
                          一句话摘要
                        </label>
                        <input
                          type="text"
                          value={draftPayload.loot_summary}
                          onChange={(e) =>
                            updateDraftField('loot_summary', e.target.value)
                          }
                          className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
                        />
                      </div>

                      <div>
                        <div className="mb-1 flex items-center justify-between">
                          <label className="text-[11px] font-medium text-[#98a2be]">
                            核心结论（{draftPayload.takeaways.length} 条）
                          </label>
                          <button
                            type="button"
                            onClick={addTakeaway}
                            className="btn-tertiary inline-flex min-h-[40px] items-center gap-1 px-2 text-xs font-semibold text-[#ffd275] sm:min-h-0 sm:h-7 sm:text-[11px]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>添加</span>
                          </button>
                        </div>
                        <div className="space-y-1.5">
                          {draftPayload.takeaways.map((item, idx) => (
                            <div key={idx} className="flex items-center gap-1.5">
                              <span className="w-4 shrink-0 text-center font-mono text-[11px] font-bold tabular-nums text-[#ffb627]">
                                {idx + 1}.
                              </span>
                              <input
                                type="text"
                                value={item}
                                onChange={(e) =>
                                  updateTakeaway(idx, e.target.value)
                                }
                                className="input-obsidian h-10 flex-1 rounded-xl px-2.5 text-xs sm:h-8"
                              />
                              {draftPayload.takeaways.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => removeTakeaway(idx)}
                                  aria-label="删除结论"
                                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#98a2be] transition hover:bg-[#ff5c5c]/14 hover:text-[#ff9b9b] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="mb-1 block text-[11px] font-medium text-[#98a2be]">
                          主动回忆自测题
                        </label>
                        <textarea
                          rows={2}
                          value={draftPayload.review_question}
                          onChange={(e) =>
                            updateDraftField('review_question', e.target.value)
                          }
                          className="input-obsidian w-full resize-none rounded-xl px-3 py-2 text-xs"
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] font-medium text-[#98a2be]">
                            迁移场景
                          </label>
                          <input
                            type="text"
                            value={draftPayload.action_scenario}
                            onChange={(e) =>
                              updateDraftField('action_scenario', e.target.value)
                            }
                            className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] font-medium text-[#98a2be]">
                            附加分钟（选填）
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={600}
                            value={geminiDuration}
                            onChange={(e) => setGeminiDuration(e.target.value)}
                            placeholder="如 30"
                            className="input-obsidian h-10 w-full rounded-xl px-3 text-xs tabular-nums sm:h-9"
                          />
                        </div>
                      </div>

                      {draftPayload.pillar === 'english' &&
                        pendingVocab.length > 0 && (
                          <div className="border-t border-white/[0.08] pt-3">
                            <p className="mb-2 text-[11px] font-medium text-[#c4cbe0]">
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
                                    className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition sm:min-h-0 sm:h-7 sm:px-2 sm:text-[11px] ${
                                      checked
                                        ? 'border-[#4da6ff]/50 bg-[#4da6ff]/18 text-[#9ad0ff]'
                                        : 'border-white/[0.09] bg-[#1d202e] text-[#c4cbe0] hover:text-[#f7f8fc]'
                                    }`}
                                  >
                                    {checked && <Check className="h-3 w-3 text-[#4da6ff]" />}
                                    <span>{v.word}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                    </div>
                  )}

                  {submitting && (
                    <div
                      ref={progressPanelRef}
                      className="sync-stage-enter space-y-2.5"
                    >
                      <SyncThinkingLoader
                        running
                        startedAt={submitStartedAt}
                      />
                      <SyncStatusBadges
                        isRunning
                        startedAt={submitStartedAt}
                        includeN8n
                        variant="detailed"
                      />
                    </div>
                  )}

                  {submitError && (
                    <div className="rounded-xl border border-[#ff5c5c]/35 bg-[#ff5c5c]/12 px-3.5 py-2.5 text-xs text-[#ffb3b3]">
                      {submitError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || !draftPayload}
                    className="btn-primary flex h-11 w-full items-center justify-center gap-2 text-xs font-bold"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                        <span>正在入库并并发同步外部通道…</span>
                      </>
                    ) : (
                      <span>一键入库并同步知识库（Notion · Sheets · Docs）</span>
                    )}
                  </button>
                </form>
              ) : tab === 'quick_loot' ? (
                <form onSubmit={handleSubmitQuickLoot} className="space-y-4">
                  {/* Colorful Pillar Selector */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#f7f8fc]">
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
                            className={`flex min-h-[40px] items-center justify-center gap-1 rounded-xl border px-1 text-xs font-semibold transition sm:min-h-0 sm:h-9 ${
                              active
                                ? `${meta.accentBorder} ${meta.accentBgSoft} text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`
                                : 'border-white/[0.08] bg-[#131621] text-[#98a2be] hover:border-white/[0.16] hover:text-[#f7f8fc]'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotColor}`}
                            />
                            <span className="truncate">{meta.shortLabel}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Summary */}
                  <div>
                    <label
                      htmlFor="quick-loot-summary"
                      className="mb-1.5 block text-xs font-semibold text-[#f7f8fc]"
                    >
                      一句话战利品摘要 <span className="text-[#ffb627]">*</span>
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
                      className="input-obsidian w-full resize-none rounded-xl px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  {/* Duration Presets */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#f7f8fc]">
                      投入分钟（选填）
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {QUICK_DURATION_PRESETS.map((mins) => {
                        const active = quickDuration === String(mins);
                        return (
                          <button
                            key={mins}
                            type="button"
                            onClick={() => setQuickDuration(String(mins))}
                            className={`min-h-[40px] rounded-xl border px-3 text-xs font-semibold tabular-nums transition sm:min-h-0 sm:h-8 ${
                              active
                                ? 'border-[#ffb627]/50 bg-[#ffb627]/18 text-[#ffd275]'
                                : 'border-white/[0.09] bg-[#131621] text-[#c4cbe0] hover:border-white/[0.18] hover:text-[#f7f8fc]'
                            }`}
                          >
                            +{mins}m
                          </button>
                        );
                      })}
                      <input
                        type="number"
                        min={0}
                        max={600}
                        value={quickDuration}
                        onChange={(e) => setQuickDuration(e.target.value)}
                        placeholder="自定义"
                        className="input-obsidian h-10 w-24 rounded-xl px-2.5 text-xs tabular-nums sm:h-8"
                      />
                    </div>
                  </div>

                  {/* Optional Title & Tags */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#98a2be]">
                        卡片标题（留空自动截取）
                      </label>
                      <input
                        type="text"
                        maxLength={200}
                        value={quickTitle}
                        onChange={(e) => setQuickTitle(e.target.value)}
                        placeholder="可选标题"
                        className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#98a2be]">
                        标签（空格或逗号分隔）
                      </label>
                      <input
                        type="text"
                        value={quickTagsText}
                        onChange={(e) => setQuickTagsText(e.target.value)}
                        placeholder="例：力量训练 硬拉 PR"
                        className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-[#98a2be]">
                      补充笔记（选填）
                    </label>
                    <textarea
                      rows={2}
                      value={quickNotes}
                      onChange={(e) => setQuickNotes(e.target.value)}
                      placeholder="关键感受、配速/重量记录、书摘页码…"
                      className="input-obsidian w-full resize-none rounded-xl px-3 py-2 text-xs"
                    />
                  </div>

                  {submitting && (
                    <div
                      ref={progressPanelRef}
                      className="sync-stage-enter space-y-2.5"
                    >
                      <SyncThinkingLoader
                        running
                        startedAt={submitStartedAt}
                      />
                      <SyncStatusBadges
                        isRunning
                        startedAt={submitStartedAt}
                        includeN8n
                        variant="detailed"
                      />
                    </div>
                  )}

                  {submitError && (
                    <div className="rounded-xl border border-[#ff5c5c]/35 bg-[#ff5c5c]/12 px-3.5 py-2.5 text-xs text-[#ffb3b3]">
                      {submitError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || !quickSummary.trim()}
                    className="btn-primary flex h-11 w-full items-center justify-center gap-2 text-xs font-bold"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
                        <span>正在入库并并发同步外部通道…</span>
                      </>
                    ) : (
                      <span>完成入库与打卡</span>
                    )}
                  </button>
                </form>
              ) : (
                /* Tab 3: Gemini 提示词 Studio */
                <div className="space-y-4">
                  <div>
                    <p className="mb-2 text-xs font-semibold text-[#f7f8fc]">
                      选择拷问支柱模板
                    </p>
                    <div className="grid grid-cols-4 gap-2">
                      {INTERROGATION_PILLARS.map((item) => {
                        const pMeta = PILLAR_META[item.id];
                        const active = promptPillar === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setPromptPillar(item.id)}
                            className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition sm:min-h-0 sm:h-9 ${
                              active
                                ? `${pMeta.accentBorder} ${pMeta.accentBgSoft} text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`
                                : 'border-white/[0.08] bg-[#131621] text-[#98a2be] hover:border-white/[0.16] hover:text-[#f7f8fc]'
                            }`}
                          >
                            <span className={`h-2 w-2 rounded-full ${pMeta.dotColor}`} />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2 text-xs text-[#98a2be]">
                      {PILLAR_META[promptPillar].description} · 完成拷问后发送「结账」，复制返回的 JSON 回到第一页入库。
                    </p>
                  </div>

                  {/* Prompt Preview Well */}
                  <div className="tactile-well max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-2xl p-3.5 font-mono text-[11px] leading-relaxed text-[#c4cbe0]">
                    {generatedInterrogationPrompt}
                  </div>

                  {/* Actions */}
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <button
                      type="button"
                      onClick={() => void handleCopyInterrogationPrompt()}
                      className={`inline-flex h-11 flex-1 items-center justify-center gap-1.5 px-4 text-xs font-bold ${
                        copiedInterrogationPrompt ? 'btn-mint' : 'btn-mango'
                      }`}
                    >
                      {copiedInterrogationPrompt ? (
                        <Check className="h-4 w-4 stroke-[2.5]" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      <span>
                        {copiedInterrogationPrompt
                          ? '已复制拷问提示词'
                          : `复制「${PILLAR_META[promptPillar].shortLabel}」拷问提示词`}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopyCheckoutCommand()}
                      className="btn-secondary inline-flex h-11 items-center justify-center gap-1.5 px-4 text-xs"
                    >
                      {copiedCheckoutPrompt ? (
                        <Check className="h-3.5 w-3.5 text-[#2dd4a8]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-[#ffb627]" />
                      )}
                      <span>复制独立结账指令</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setTab('gemini_json')}
                    className="btn-primary flex h-11 w-full items-center justify-center gap-1.5 text-xs font-bold"
                  >
                    <span>已拿到 Gemini JSON，去粘贴入库</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
