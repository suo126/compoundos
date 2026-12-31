'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Check, RotateCcw } from 'lucide-react';
import type { CheckoutResponse, SyncChannel, SyncChannelResult } from '@/types/compound';
import { DEMO_MODE, checkoutJson, newIdempotencyKey } from '@/lib/v2/client';
import {
  DRAFT_KEY_PASTE_JSON,
  normalizePasteJsonDraft,
  type PasteJsonDraft,
} from '@/lib/v2/draft-store';
import { parseCheckoutPreview } from '@/lib/v2/v22';
import { enqueueOfflineWrite, flushOfflineOutbox } from '@/lib/offline-outbox';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { useV2 } from './context';
import { DraftRestoreChip } from './DraftRestoreChip';
import { SoftCapsule } from './SoftCapsule';
import { useDraftPersist } from './useDraftPersist';
import { Button, SectionLabel, Sheet, Tag } from './ui';

const SYNC_CHANNELS: ReadonlyArray<{ key: SyncChannel; label: string }> = [
  { key: 'notion', label: 'Notion' },
  { key: 'sheets', label: 'Sheets' },
  { key: 'docs', label: 'Docs' },
  { key: 'n8n', label: 'n8n' },
];

function formatChannelState(res: SyncChannelResult | undefined): {
  label: string;
  tone: 'accent' | 'neutral' | 'warn';
  detail: string | null;
} {
  if (!res || res.status === 'skipped') {
    return { label: '已跳过', tone: 'neutral', detail: null };
  }
  if (res.status === 'ok') {
    return { label: '已同步', tone: 'accent', detail: null };
  }
  const err = res.error ? res.error.slice(0, 60) : '同步失败';
  return { label: '失败', tone: 'warn', detail: err };
}

export function PasteJsonCheckoutSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;
  return <PasteJsonCheckoutSheetInner onClose={onClose} />;
}

function PasteJsonCheckoutSheetInner({ onClose }: { onClose: () => void }) {
  const { data, refresh, toast } = useV2();
  const [rawText, setRawText] = useState('');
  const [debouncedText, setDebouncedText] = useState('');
  const [durationInput, setDurationInput] = useState('');
  const [durationEdited, setDurationEdited] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [offlineQueued, setOfflineQueued] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);
  const [receipt, setReceipt] = useState<CheckoutResponse | null>(null);
  const submitLock = useSubmitLock();
  const retryLock = useSubmitLock();

  const draftValue = useMemo<PasteJsonDraft>(
    () => ({ rawText, durationInput, durationEdited }),
    [rawText, durationInput, durationEdited],
  );
  const handleDraftRestored = useCallback((draft: PasteJsonDraft) => {
    setRawText(draft.rawText);
    setDebouncedText(draft.rawText);
    setDurationInput(draft.durationInput);
    setDurationEdited(draft.durationEdited);
  }, []);
  const { restoredAt, clear: clearJsonDraft } = useDraftPersist<PasteJsonDraft>({
    key: DRAFT_KEY_PASTE_JSON,
    value: draftValue,
    enabled: receipt === null,
    validate: normalizePasteJsonDraft,
    onRestored: handleDraftRestored,
  });

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedText(rawText), 400);
    return () => window.clearTimeout(t);
  }, [rawText]);

  const preview = useMemo(() => {
    if (!debouncedText.trim()) return null;
    return parseCheckoutPreview(debouncedText);
  }, [debouncedText]);

  const effectiveDurationStr = durationEdited
    ? durationInput
    : preview && preview.ok && preview.extractedDurationMinutes
      ? String(preview.extractedDurationMinutes)
      : durationInput;

  function parseNow() {
    setDebouncedText(rawText);
    setSubmitError(null);
  }

  async function handleSubmit() {
    if (submitting || !submitLock.tryLock()) return;
    try {
      const latest = parseCheckoutPreview(rawText);
      if (!latest.ok) {
        setDebouncedText(rawText);
        setSubmitError(latest.error);
        return;
      }

      const parsedDur = Number(effectiveDurationStr);
      const durationMinutes =
        effectiveDurationStr.trim() && Number.isFinite(parsedDur) && parsedDur >= 1
          ? Math.min(600, Math.round(parsedDur))
          : undefined;

      const checkoutInput = {
        raw_json: rawText.trim(),
        payload: latest.data,
        ...(durationMinutes ? { duration_minutes: durationMinutes } : {}),
        ...(data?.today ? { log_date: data.today } : {}),
      };

      setSubmitting(true);
      setSubmitError(null);
      const res = await checkoutJson(checkoutInput);
      setSubmitting(false);

      if (!res.ok) {
        if (res.code === 'NETWORK' || res.status === 0) {
          await enqueueOfflineWrite({
            url: '/api/checkout',
            method: 'POST',
            body: { mode: 'gemini_json', ...checkoutInput },
            idempotencyKey: newIdempotencyKey(),
            label: `结账：${latest.summary.title.slice(0, 40) || 'JSON 结账'}`,
          });
          setRawText('');
          setDebouncedText('');
          setDurationInput('');
          setDurationEdited(false);
          clearJsonDraft();
          setOfflineQueued(true);
          return;
        }
        setSubmitError(res.error);
        return;
      }

      clearJsonDraft();
      setOfflineQueued(false);
      setReceipt(res.data);
      toast(`已写入：${res.data.payload.title}`, 'success');
      void refresh();
    } finally {
      setSubmitting(false);
      submitLock.release();
    }
  }

  async function handleRetrySync() {
    if (DEMO_MODE || !retryLock.tryLock()) return;
    setRetryingSync(true);
    try {
      const summary = await flushOfflineOutbox();
      if (summary.replayed > 0) {
        setOfflineQueued(false);
        toast('已同步到云端', 'success');
        void refresh();
      }
    } finally {
      setRetryingSync(false);
      retryLock.release();
    }
  }

  function handleClearDraft() {
    setRawText('');
    setDebouncedText('');
    setDurationInput('');
    setDurationEdited(false);
    setSubmitError(null);
    clearJsonDraft();
  }

  function resetForAnother() {
    setRawText('');
    setDebouncedText('');
    setDurationInput('');
    setDurationEdited(false);
    setSubmitError(null);
    setOfflineQueued(false);
    setReceipt(null);
    clearJsonDraft();
  }

  function handleClose() {
    if (receipt !== null || offlineQueued) {
      clearJsonDraft();
    }
    onClose();
  }

  const canSubmit = Boolean(preview && preview.ok);

  return (
    <Sheet
      open
      onClose={handleClose}
      title="贴 JSON 结账"
      wide
      footer={
        receipt ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button size="md" variant="secondary" onClick={resetForAnother}>
              继续贴一条
            </Button>
            <Button size="md" onClick={handleClose}>
              完成
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13px] text-v2-ink-3">
              {preview && preview.ok ? '已解析就绪' : '粘贴后自动预览'}
            </span>
            <Button
              size="md"
              loading={submitting}
              disabled={!canSubmit}
              onClick={() => void handleSubmit()}
            >
              写入复利记录
            </Button>
          </div>
        )
      }
    >
      {receipt ? (
        <div className="space-y-5 pt-1">
          <div className="flex items-start gap-3 rounded-[14px] bg-v2-accent-soft p-4">
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-v2-accent text-v2-on-accent">
              <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="v2-serif-title text-[16px] text-v2-accent-ink">
                已写入：{receipt.payload.title}
              </p>
              <p className="v2-serif mt-1 text-[13px] text-v2-accent-ink">
                {receipt.payload.loot_summary}
              </p>
            </div>
          </div>

          <section aria-label="四路同步状态" className="space-y-2">
            <SectionLabel>四路同步状态</SectionLabel>
            <ul className="divide-y divide-v2-line border-y border-v2-line text-[13px]">
              {SYNC_CHANNELS.map(({ key, label }) => {
                const info = formatChannelState(receipt.sync_status?.[key]);
                return (
                  <li key={key} className="flex items-center justify-between gap-3 py-2.5">
                    <span className="font-medium text-v2-ink">{label}</span>
                    <div className="flex min-w-0 items-center gap-2">
                      {info.detail && (
                        <span className="truncate text-[12px] text-v2-warn">{info.detail}</span>
                      )}
                      <Tag tone={info.tone}>{info.label}</Tag>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      ) : (
        <div className="space-y-5 pt-1">
          <section aria-label="粘贴结账 JSON" className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <SectionLabel>粘贴外部 AI 返回的结账 JSON</SectionLabel>
              <Button size="md" variant="ghost" onClick={parseNow} disabled={!rawText.trim()}>
                解析预览
              </Button>
            </div>
            <textarea
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                if (submitError) setSubmitError(null);
              }}
              rows={6}
              aria-label="结账 JSON 文本"
              placeholder={'粘贴 AI 返回的 ```json 结账卡片，或纯 JSON 对象（前后带寒暄也能自动提取）'}
              className="block w-full resize-y rounded-[12px] border border-v2-line-strong bg-v2-well px-3.5 py-2.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
            />
            {restoredAt !== null && (
              <div className="flex justify-end -mt-1">
                <DraftRestoreChip updatedAt={restoredAt} onClear={handleClearDraft} />
              </div>
            )}
          </section>

          {offlineQueued && (
            <SoftCapsule
              actionLabel="重试"
              actionLoading={retryingSync}
              onAction={() => void handleRetrySync()}
            >
              已存本机，联网后自动同步
            </SoftCapsule>
          )}

          {preview && !preview.ok && (
            <div role="alert" className="rounded-[12px] bg-v2-warn-soft p-3.5 text-[13px] text-v2-warn">
              <p className="font-medium">{preview.error}</p>
              <p className="mt-1 opacity-85">粘贴 AI 返回的 ```json 结账卡片，或纯 JSON 对象。</p>
            </div>
          )}

          {submitError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-v2-danger-soft px-3.5 py-3 text-[13px] text-v2-danger"
            >
              <span className="flex items-center gap-2">
                <AlertCircle aria-hidden className="h-4 w-4 shrink-0" />
                <span>写入失败：{submitError}</span>
              </span>
              <Button
                size="md"
                variant="secondary"
                icon={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={() => void handleSubmit()}
              >
                重试
              </Button>
            </div>
          )}

          {preview && preview.ok && (
            <section aria-label="结账预览" className="space-y-4 border-t border-v2-line pt-4">
              <SectionLabel>解析预览</SectionLabel>
              <dl className="divide-y divide-v2-line border-y border-v2-line text-[14px]">
                <div className="py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Tag tone="accent">{preview.summary.pillarLabel}</Tag>
                    <Tag>{preview.summary.sourceTypeLabel}</Tag>
                    {preview.summary.sourceName && (
                      <span className="text-[12px] text-v2-ink-3">{preview.summary.sourceName}</span>
                    )}
                    {preview.summary.chapter && (
                      <span className="text-[12px] text-v2-ink-3">· {preview.summary.chapter}</span>
                    )}
                  </div>
                  <h3 className="v2-serif-title mt-2 text-[17px] text-v2-ink">
                    {preview.summary.title}
                  </h3>
                  <p className="v2-serif mt-1 text-[14px] text-v2-ink-2">
                    {preview.summary.lootSummary}
                  </p>
                </div>

                {preview.summary.takeaways.length > 0 && (
                  <div className="py-3">
                    <dt className="text-[12px] font-semibold text-v2-ink-3">核心要点</dt>
                    <dd className="mt-1.5">
                      <ul className="list-disc space-y-1 pl-5 text-[14px] text-v2-ink-2">
                        {preview.summary.takeaways.map((tk, idx) => (
                          <li key={idx} className="v2-serif">
                            {tk}
                          </li>
                        ))}
                      </ul>
                    </dd>
                  </div>
                )}

                {preview.summary.actionScenario && (
                  <div className="py-3">
                    <dt className="text-[12px] font-semibold text-v2-ink-3">应用场景</dt>
                    <dd className="v2-serif mt-1 text-[14px] text-v2-ink-2">
                      {preview.summary.actionScenario}
                    </dd>
                  </div>
                )}

                {preview.summary.reviewQuestion && (
                  <div className="py-3">
                    <dt className="text-[12px] font-semibold text-v2-ink-3">复习题</dt>
                    <dd className="v2-serif mt-1 text-[14px] text-v2-ink-2">
                      {preview.summary.reviewQuestion}
                    </dd>
                  </div>
                )}

                {preview.summary.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 py-3">
                    {preview.summary.tags.map((t) => (
                      <Tag key={t} tone="accent">
                        #{t}
                      </Tag>
                    ))}
                  </div>
                )}
              </dl>

              <label className="block">
                <span className="text-[13px] font-semibold text-v2-ink-3">
                  本次学习时长（分钟，可选，1–600）
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={600}
                  value={effectiveDurationStr}
                  onChange={(e) => {
                    setDurationEdited(true);
                    setDurationInput(e.target.value);
                  }}
                  placeholder="留空不计入专注时长"
                  aria-label="学习时长（分钟）"
                  className="v2-num mt-1.5 h-11 w-full rounded-[12px] border border-v2-line-strong bg-v2-well px-3.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
                />
              </label>
            </section>
          )}
        </div>
      )}
    </Sheet>
  );
}
