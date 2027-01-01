'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { ArrowRight, Check, Copy, RotateCcw, Trash2 } from 'lucide-react';
import type { ReadingInboxItem, ReadingInboxSourceType } from '@/types/compound';
import { buildReadingInboxPrompt } from '@/lib/prompts';
import {
  DEMO_MODE,
  createReadingInbox,
  deleteReadingInbox,
  fetchReadingInbox,
  newIdempotencyKey,
  setReadingInboxProcessed,
} from '@/lib/v2/client';
import {
  DRAFT_KEY_READING_INBOX,
  normalizeReadingInboxDraft,
  type ReadingInboxDraft,
} from '@/lib/v2/draft-store';
import { mapInboxSourceToOutputSource } from '@/lib/v2/v22';
import { V24_ASSETS } from '@/lib/v2/v24';
import { enqueueOfflineWrite, flushOfflineOutbox } from '@/lib/offline-outbox';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { useV2 } from '../context';
import { AssetIcon } from '../V2Media';
import { DraftRestoreChip } from '../DraftRestoreChip';
import { SoftCapsule } from '../SoftCapsule';
import { useDraftPersist } from '../useDraftPersist';
import { Button, Chip, Tag, cx } from '../ui';

const SOURCE_OPTIONS: ReadonlyArray<{ value: ReadingInboxSourceType; label: string }> = [
  { value: 'book', label: '书摘' },
  { value: 'tweet', label: '推文' },
  { value: 'idea', label: '灵感' },
];

const SOURCE_LABELS: Record<ReadingInboxSourceType, string> = {
  book: '书摘',
  tweet: '推文',
  idea: '灵感',
};

type InboxFilter = 'unprocessed' | 'processed' | 'all';

export function ReadingInboxSection() {
  const { navigate, setOutputPreset, toast } = useV2();
  const [items, setItems] = useState<ReadingInboxItem[]>([]);
  const [unprocessedCount, setUnprocessedCount] = useState(0);
  const [processedCount, setProcessedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<InboxFilter>('unprocessed');

  const [sourceType, setSourceType] = useState<ReadingInboxSourceType>('book');
  const [sourceTitle, setSourceTitle] = useState('');
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [offlineQueued, setOfflineQueued] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [fallbackPrompt, setFallbackPrompt] = useState<string | null>(null);
  const submitLock = useSubmitLock();
  const retryLock = useSubmitLock();

  const inboxDraftValue = useMemo<ReadingInboxDraft>(
    () => ({ sourceType, sourceTitle, content }),
    [sourceType, sourceTitle, content],
  );
  const handleInboxRestored = useCallback((draft: ReadingInboxDraft) => {
    setSourceType(draft.sourceType);
    setSourceTitle(draft.sourceTitle);
    setContent(draft.content);
  }, []);
  const { restoredAt, clear: clearInboxDraft } = useDraftPersist<ReadingInboxDraft>({
    key: DRAFT_KEY_READING_INBOX,
    value: inboxDraftValue,
    validate: normalizeReadingInboxDraft,
    onRestored: handleInboxRestored,
  });

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchReadingInbox('all');
    if (res.ok) {
      setItems(res.data.items);
      setUnprocessedCount(res.data.unprocessed_count);
      setProcessedCount(res.data.processed_count);
      setError(null);
    } else if (res.status !== 401) {
      setError(res.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const filtered = useMemo(() => {
    if (filter === 'unprocessed') return items.filter((i) => !i.processed);
    if (filter === 'processed') return items.filter((i) => i.processed);
    return items;
  }, [items, filter]);

  const selectedItems = useMemo(() => {
    const set = new Set(selectedIds);
    return items.filter((i) => set.has(i.id));
  }, [items, selectedIds]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const clean = content.trim();
    if (!clean || submitting || !submitLock.tryLock()) return;
    const payload = {
      source_type: sourceType,
      source_title: sourceTitle.trim() || null,
      content: clean,
    };
    setSubmitting(true);
    try {
      const res = await createReadingInbox(payload);
      if (!res.ok) {
        if (res.code === 'NETWORK' || res.status === 0) {
          await enqueueOfflineWrite({
            url: '/api/reading/inbox',
            method: 'POST',
            body: payload,
            idempotencyKey: newIdempotencyKey(),
            label: `闪记：${clean.slice(0, 40)}`,
          });
          setContent('');
          setSourceTitle('');
          clearInboxDraft();
          setOfflineQueued(true);
          return;
        }
        toast(`存入失败：${res.error}`, 'error');
        return;
      }
      setContent('');
      setSourceTitle('');
      clearInboxDraft();
      setOfflineQueued(false);
      toast('已收进灵感箱', 'success');
      void load();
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
        void load();
      }
    } finally {
      setRetryingSync(false);
      retryLock.release();
    }
  }

  function handleClearDraft() {
    setContent('');
    setSourceTitle('');
    clearInboxDraft();
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function copyPromptFor(targetItems: ReadingInboxItem[]) {
    if (targetItems.length === 0) return;
    const prompt = buildReadingInboxPrompt(targetItems);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(prompt);
        toast(`已复制 ${targetItems.length} 条闪记整理提示词`, 'success');
        return;
      }
    } catch {
      // 降级展示文本框
    }
    setFallbackPrompt(prompt);
    toast('浏览器未开放剪贴板，已展开文本供全选复制');
  }

  function sendToOutput(item: ReadingInboxItem) {
    setOutputPreset({
      text: item.content,
      source: mapInboxSourceToOutputSource(item.source_type),
      ref: item.source_title?.trim() || undefined,
    });
    navigate('output');
  }

  async function toggleProcessed(item: ReadingInboxItem) {
    if (busyId) return;
    setBusyId(item.id);
    const nextProcessed = !item.processed;
    const res = await setReadingInboxProcessed({ id: item.id, processed: nextProcessed });
    setBusyId(null);
    if (!res.ok) {
      toast(`更新状态失败：${res.error}`, 'error');
      return;
    }
    setSelectedIds((prev) => prev.filter((x) => x !== item.id));
    toast(nextProcessed ? '已标记已整理' : '已恢复待整理', 'success');
    void load();
  }

  async function removeItem(id: string) {
    if (busyId) return;
    setBusyId(id);
    const res = await deleteReadingInbox(id);
    setBusyId(null);
    if (!res.ok) {
      toast(`删除失败：${res.error}`, 'error');
      return;
    }
    setConfirmDeleteId(null);
    setSelectedIds((prev) => prev.filter((x) => x !== id));
    toast('已删除');
    void load();
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2.5">
        <AssetIcon src={V24_ASSETS.readingSpark} size={26} />
        <h2 className="text-[16px] font-semibold text-v2-ink">灵感收件箱</h2>
      </div>

      {/* 快速收集区 */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-3 rounded-[22px] bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]"
      >
        <div className="flex flex-wrap items-center gap-2">
          {SOURCE_OPTIONS.map((opt) => (
            <Chip
              key={opt.value}
              selected={sourceType === opt.value}
              onClick={() => setSourceType(opt.value)}
            >
              {opt.label}
            </Chip>
          ))}
        </div>
        <input
          value={sourceTitle}
          onChange={(e) => setSourceTitle(e.target.value)}
          maxLength={160}
          placeholder="书名 / 来源（可选）"
          aria-label="书名或来源"
          className="h-11 w-full rounded-[14px] border border-v2-line bg-v2-well px-3.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-terra"
        />
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={3}
          maxLength={4000}
          placeholder="丢一句金句、推文或灵感…"
          aria-label="灵感箱内容"
          className="v2-serif block w-full resize-y rounded-[14px] border border-v2-line bg-v2-well px-3.5 py-2.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-terra"
        />
        {restoredAt !== null && (
          <div className="flex justify-end -mt-2">
            <DraftRestoreChip updatedAt={restoredAt} onClear={handleClearDraft} />
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <span className="v2-num text-[12px] text-v2-ink-3">
            {content.length > 0 ? `${content.length}/4000` : '随手记下，之后再集中整理'}
          </span>
          <Button type="submit" size="md" loading={submitting} disabled={!content.trim()}>
            丢进收件箱
          </Button>
        </div>
        {offlineQueued && (
          <SoftCapsule
            actionLabel="重试"
            actionLoading={retryingSync}
            onAction={() => void handleRetrySync()}
          >
            已存本机，联网后自动同步
          </SoftCapsule>
        )}
      </form>

      {/* 筛选与多选打包条 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="v2-scroll-x flex min-w-0 max-w-full gap-2 pr-4 sm:pr-0">
          <Chip selected={filter === 'unprocessed'} onClick={() => setFilter('unprocessed')}>
            待整理 <span className="v2-num text-[12px] opacity-70">{unprocessedCount}</span>
          </Chip>
          <Chip selected={filter === 'processed'} onClick={() => setFilter('processed')}>
            已整理 <span className="v2-num text-[12px] opacity-70">{processedCount}</span>
          </Chip>
          <Chip selected={filter === 'all'} onClick={() => setFilter('all')}>
            全部 <span className="v2-num text-[12px] opacity-70">{items.length}</span>
          </Chip>
          <span aria-hidden="true" className="w-2 shrink-0 sm:hidden" />
        </div>

        {selectedItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="md"
              variant="secondary"
              icon={<Copy className="h-4 w-4" />}
              onClick={() => void copyPromptFor(selectedItems)}
            >
              已选 {selectedItems.length} 条 · 复制整理提示词
            </Button>
            <Button size="md" variant="ghost" onClick={() => setSelectedIds([])}>
              取消选择
            </Button>
          </div>
        )}
      </div>

      {fallbackPrompt && (
        <div className="space-y-2">
          <textarea
            readOnly
            value={fallbackPrompt}
            rows={5}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="闪记整理提示词文本"
            className="block w-full rounded-[14px] border border-v2-line bg-v2-well p-3 text-v2-ink outline-none"
          />
          <Button size="md" variant="ghost" onClick={() => setFallbackPrompt(null)}>
            收起
          </Button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-[12px] bg-v2-warn-soft px-4 py-3 text-[14px] text-v2-warn"
        >
          <span>灵感箱加载失败：{error}</span>
          <button type="button" onClick={() => void load()} className="font-semibold underline underline-offset-4">
            重试
          </button>
        </div>
      )}

      {loading && items.length === 0 ? (
        <div aria-hidden className="space-y-3">
          <div className="v2-skeleton h-20 w-full" />
          <div className="v2-skeleton h-20 w-full" />
        </div>
      ) : filtered.length === 0 ? (
        <p className="pt-6 text-[15px] text-v2-ink-2">
          {filter === 'unprocessed' ? '待整理灵感箱是空的。' : '还没有符合条件的记录。'}
        </p>
      ) : (
        <ul className="divide-y divide-v2-line border-t border-v2-line">
          {filtered.map((item) => {
            const isSelected = selectedIds.includes(item.id);
            const isLong = item.content.length > 140;
            const isExpanded = Boolean(expandedIds[item.id]);
            const isConfirmingDelete = confirmDeleteId === item.id;
            return (
              <li key={item.id} className="py-4">
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isSelected}
                    aria-label="勾选打包这条闪记"
                    onClick={() => toggleSelect(item.id)}
                    className="flex h-11 w-11 -ml-2 -mt-2 shrink-0 items-center justify-center rounded-full hover:bg-v2-well"
                  >
                    <span
                      className={cx(
                        'flex h-5 w-5 items-center justify-center rounded-[6px] border transition-colors',
                        isSelected
                          ? 'border-v2-accent bg-v2-accent text-v2-on-accent'
                          : 'border-v2-line bg-v2-surface',
                      )}
                    >
                      {isSelected && <Check className="h-3.5 w-3.5" strokeWidth={2.5} />}
                    </span>
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Tag tone={item.processed ? 'neutral' : 'accent'}>
                        {SOURCE_LABELS[item.source_type]}
                      </Tag>
                      {item.source_title && (
                        <span className="truncate text-[13px] font-medium text-v2-ink-2">
                          {item.source_title}
                        </span>
                      )}
                      <span className="v2-num ml-auto text-[12px] text-v2-ink-3">
                        {item.created_at.slice(0, 10)}
                      </span>
                    </div>

                    <p
                      className={cx(
                        'v2-serif mt-2 whitespace-pre-wrap text-[15px] text-v2-ink',
                        isLong && !isExpanded && 'line-clamp-3',
                      )}
                    >
                      {item.content}
                    </p>
                    {isLong && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                        }
                        className="mt-1 inline-flex h-11 items-center text-[13px] font-medium text-v2-ink-3 hover:text-v2-ink"
                      >
                        {isExpanded ? '收起全文' : '展开全文'}
                      </button>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button
                        size="md"
                        variant="secondary"
                        icon={<ArrowRight className="h-4 w-4" />}
                        onClick={() => sendToOutput(item)}
                      >
                        转去输出
                      </Button>
                      <Button
                        size="md"
                        variant="ghost"
                        loading={busyId === item.id}
                        icon={item.processed ? <RotateCcw className="h-4 w-4" /> : <Check className="h-4 w-4" />}
                        onClick={() => void toggleProcessed(item)}
                      >
                        {item.processed ? '恢复待整理' : '标记已整理'}
                      </Button>
                      <Button
                        size="md"
                        variant="ghost"
                        icon={<Copy className="h-4 w-4" />}
                        onClick={() => void copyPromptFor([item])}
                      >
                        复制整理提示词
                      </Button>
                      {isConfirmingDelete ? (
                        <>
                          <Button
                            size="md"
                            variant="danger"
                            loading={busyId === item.id}
                            onClick={() => void removeItem(item.id)}
                          >
                            确认删除
                          </Button>
                          <Button size="md" variant="ghost" onClick={() => setConfirmDeleteId(null)}>
                            算了
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="md"
                          variant="danger"
                          icon={<Trash2 className="h-4 w-4" />}
                          onClick={() => setConfirmDeleteId(item.id)}
                        >
                          删除
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
