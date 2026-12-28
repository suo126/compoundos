'use client';

import { useRef, useState, type FormEvent, type RefObject } from 'react';
import {
  Archive,
  ArrowUpRight,
  BookOpen,
  BrainCircuit,
  Check,
  CheckSquare,
  ClipboardPaste,
  Copy,
  Lightbulb,
  Loader2,
  MessageSquareQuote,
  Send,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { createIdempotencyKey } from '@/lib/idempotency';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { emitMilestoneFeedback } from '@/lib/milestone-feedback';
import { API_CACHE_KEYS, invalidateApiCache } from '@/lib/client-cache';
import { buildReadingInboxPrompt } from '@/lib/prompts';
import { savePersistedSyncStatus } from '@/components/sidebar/useSidebarContext';
import type {
  ApiErrorResponse,
  BookItem,
  CheckoutPayload,
  CheckoutResponse,
  DeleteReadingInboxResponse,
  PatchReadingInboxResponse,
  ReadingInboxItem,
  ReadingInboxSourceType,
  ToastTone,
} from '@/types/compound';
import { copyTextToClipboard } from '@/lib/ui-meta';
import { V12EmptyStateCard } from '@/components/page-chrome/PastelBentoGrid';
import { V12_ASSETS } from '@/lib/page-registry';
import {
  INBOX_CAPTURE_XP,
  INBOX_SOURCE_META,
  formatCompactTimestamp,
  type CreateReadingInboxExtendedResponse,
} from '@/lib/reading-domain';

interface InsightInboxProps {
  items: ReadingInboxItem[];
  processedCount: number;
  readingBooks: BookItem[];
  loading: boolean;
  composerTextareaRef: RefObject<HTMLTextAreaElement | null>;
  onItemCreated: (res: CreateReadingInboxExtendedResponse) => void;
  onItemsArchived: (archivedIds: string[]) => void;
  onInboxPromoted?: (
    promotedIds: string[],
    res: CheckoutResponse,
  ) => Promise<void> | void;
  onItemDeleted: (deletedId: string) => void;
  onUnauthorized: () => void;
  onToast: (msg: string, xp?: number, tone?: ToastTone) => void;
}

const GEMINI_APP_URL = 'https://gemini.google.com/app';

function truncateInline(text: string, maxLen: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function buildMentalModelPayloadFromInbox(
  targetItems: readonly ReadingInboxItem[],
): CheckoutPayload {
  const allFromBooks = targetItems.every((item) => item.source_type === 'book');
  const pillar = allFromBooks ? 'reading' : 'thinking';
  const sourceType = allFromBooks ? 'reading' : 'tweet';

  const sourceTitles = Array.from(
    new Set(
      targetItems
        .map((item) => item.source_title?.trim() ?? '')
        .filter(Boolean),
    ),
  );

  let title: string;
  if (targetItems.length === 1) {
    const only = targetItems[0]!;
    const snippet = truncateInline(only.content, 26);
    if (only.source_title?.trim()) {
      const prefix =
        only.source_type === 'book'
          ? `《${only.source_title.trim()}》`
          : only.source_title.trim();
      title = truncateInline(`${prefix} · ${snippet}`, 48);
    } else {
      title = truncateInline(only.content, 36);
    }
  } else if (sourceTitles.length === 1) {
    const src = sourceTitles[0]!;
    const prefix = allFromBooks ? `《${src}》` : src;
    title = truncateInline(`${prefix} · 核心洞见提纯（${targetItems.length} 条）`, 48);
  } else {
    title = truncateInline(
      `思维模型提纯 · ${truncateInline(targetItems[0]?.content ?? '闪记汇总', 20)} 等 ${targetItems.length} 条`,
      48,
    );
  }

  const takeaways = targetItems
    .map((item) => {
      const clean = item.content.replace(/\s+/g, ' ').trim();
      if (targetItems.length > 1 && item.source_title?.trim()) {
        const label =
          item.source_type === 'book'
            ? `《${item.source_title.trim()}》`
            : item.source_title.trim();
        return `${label}：${truncateInline(clean, 140)}`;
      }
      return truncateInline(clean, 160);
    })
    .filter(Boolean)
    .slice(0, 6);

  const primaryContent = targetItems[0]?.content.trim() ?? title;
  const lootSummary =
    targetItems.length === 1
      ? truncateInline(primaryContent, 110)
      : truncateInline(
          `从 ${targetItems.length} 条闪记升格：${truncateInline(primaryContent, 80)}`,
          110,
        );

  const tags = Array.from(
    new Set([
      ...sourceTitles.slice(0, 3),
      allFromBooks ? '书籍洞见' : '思维模型',
      '闪记升格',
    ]),
  ).slice(0, 5);

  const actionScenario = allFromBooks
    ? '下次遇到相关判断或写作沟通时，先对照这条书摘原则校准自己的直觉与方案。'
    : '下次面对同类决策、信息噪音或产品取舍时，主动调用该思维模型做一次反向检验。';

  const reviewQuestion = `不看原文，请用自己的话复述「${title}」的核心机制，并举一个它在现实中失效或适用的具体例子？`;

  const notesSections = targetItems.map((item, idx) => {
    const metaLabel = INBOX_SOURCE_META[item.source_type]?.label ?? '灵感';
    const srcPart = item.source_title?.trim()
      ? ` · ${item.source_type === 'book' ? `《${item.source_title.trim()}》` : item.source_title.trim()}`
      : '';
    return `### 摘录 ${idx + 1}（${metaLabel}${srcPart}）\n${item.content.trim()}`;
  });

  const fullNotes = [
    `## ${title}`,
    '',
    ...notesSections,
    '',
    '### 迁移应用场景',
    actionScenario,
    '',
    '### 主动回忆自测题',
    reviewQuestion,
  ].join('\n');

  return {
    title,
    pillar,
    takeaways: takeaways.length > 0 ? takeaways : [lootSummary],
    action_scenario: actionScenario,
    review_question: reviewQuestion,
    loot_summary: lootSummary,
    tags,
    source_type: sourceType,
    full_notes: fullNotes,
  };
}

const SOURCE_OPTIONS: Array<{
  id: ReadingInboxSourceType;
  label: string;
  icon: typeof BookOpen;
  dotColor: string;
}> = [
  { id: 'book', label: '书籍', icon: BookOpen, dotColor: 'bg-amber-accent' },
  { id: 'tweet', label: '推文', icon: MessageSquareQuote, dotColor: 'bg-sky-accent' },
  { id: 'idea', label: '灵感', icon: Lightbulb, dotColor: 'bg-coral-accent' },
];

export function InsightInbox({
  items,
  processedCount,
  readingBooks,
  loading,
  composerTextareaRef,
  onItemCreated,
  onItemsArchived,
  onInboxPromoted,
  onItemDeleted,
  onUnauthorized,
  onToast,
}: InsightInboxProps) {
  const [sourceType, setSourceType] = useState<ReadingInboxSourceType>('book');
  const [sourceTitle, setSourceTitle] = useState('');
  const [content, setContent] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [archiving, setArchiving] = useState(false);
  const [promotingKey, setPromotingKey] = useState<string | 'batch' | null>(
    null,
  );
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const captureLock = useSubmitLock();
  const pasteLock = useSubmitLock();
  const promoteLock = useSubmitLock();
  const archiveLock = useSubmitLock();
  const promoteIdempRef = useRef<{ fingerprint: string; key: string } | null>(
    null,
  );

  // 过滤掉已不在当前列表中的勾选 ID
  const validItemIdSet = new Set(items.map((item) => item.id));
  const activeSelectedIds = selectedIds.filter((id) => validItemIdSet.has(id));
  const selectedItems = items.filter((item) => activeSelectedIds.includes(item.id));
  const allSelected =
    items.length > 0 && activeSelectedIds.length === items.length;

  function toggleSelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((item) => item.id));
    }
  }

  async function handleQuickPaste() {
    if (!pasteLock.tryLock()) return;
    try {
      const text = await navigator.clipboard.readText();
      if (text?.trim()) {
        setContent((prev) =>
          prev.trim() ? `${prev.trim()}\n${text.trim()}` : text.trim(),
        );
        composerTextareaRef.current?.focus();
      } else {
        onToast('剪贴板暂无文本内容', undefined, 'info');
      }
    } catch {
      onToast('请在输入框内长按或 Ctrl/Cmd+V 粘贴', undefined, 'info');
      composerTextareaRef.current?.focus();
    } finally {
      pasteLock.release();
    }
  }

  async function submitCapture() {
    const cleanContent = content.trim();
    if (!cleanContent || submitting || !captureLock.tryLock()) return;

    setSubmitting(true);
    try {
      const res = await fetch('/api/reading/inbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_type: sourceType,
          source_title: sourceTitle.trim() || null,
          content: cleanContent,
        }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | CreateReadingInboxExtendedResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error
            ? data.error
            : '存入闪记失败，请稍后重试',
          undefined,
          'error',
        );
        return;
      }

      invalidateApiCache([
        API_CACHE_KEYS.readingOverview,
        API_CACHE_KEYS.dashboard,
      ]);
      setContent('');
      onItemCreated(data);
      onToast('已存入闪记箱，可继续看书！', data.xp_earned ?? INBOX_CAPTURE_XP);
    } catch {
      onToast('网络异常，未能存入闪记箱', undefined, 'error');
    } finally {
      captureLock.release();
      setSubmitting(false);
    }
  }

  function handleFormSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void submitCapture();
  }

  async function handleCopyGeminiPrompt() {
    if (selectedItems.length === 0) return;
    const prompt = buildReadingInboxPrompt(selectedItems);
    const ok = await copyTextToClipboard(prompt);
    if (ok) {
      setCopiedPrompt(true);
      onToast(
        `已打包 ${selectedItems.length} 条闪记为 Gemini 拷问提示词，点击「去 Gemini」即可粘贴深挖`,
        undefined,
        'success',
      );
      window.setTimeout(() => setCopiedPrompt(false), 6000);
    } else {
      onToast('复制失败，请检查浏览器剪贴板权限', undefined, 'error');
    }
  }

  async function handlePromoteItems(
    targetItems: ReadingInboxItem[],
    key: string | 'batch',
  ) {
    if (
      targetItems.length === 0 ||
      promotingKey !== null ||
      archiving ||
      archiveLock.isLocked() ||
      !promoteLock.tryLock()
    ) {
      return;
    }
    setPromotingKey(key);

    const targetIds = targetItems.map((item) => item.id);
    const payload = buildMentalModelPayloadFromInbox(targetItems);
    const fingerprint = [...targetIds].sort().join(',');
    if (promoteIdempRef.current?.fingerprint !== fingerprint) {
      promoteIdempRef.current = {
        fingerprint,
        key: createIdempotencyKey('inbox-promote'),
      };
    }
    const idempotencyKey = promoteIdempRef.current.key;

    try {
      // 1) 直接以标准思维模型载荷写入 /api/checkout（+30 XP，立即进入思维模型陈列墙）
      const checkoutRes = await fetch('/api/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          mode: 'gemini_json',
          payload,
        }),
      });

      if (checkoutRes.status === 401) {
        onUnauthorized();
        return;
      }

      const checkoutData = (await checkoutRes.json().catch(() => null)) as
        | CheckoutResponse
        | ApiErrorResponse
        | null;

      if (!checkoutRes.ok || !checkoutData || !checkoutData.ok) {
        onToast(
          checkoutData && !checkoutData.ok && checkoutData.error
            ? checkoutData.error
            : '升格思维模型失败，请稍后重试',
          undefined,
          'error',
        );
        return;
      }

      promoteIdempRef.current = null;
      emitMilestoneFeedback(checkoutData);

      if (checkoutData.sync_status) {
        savePersistedSyncStatus(checkoutData.sync_status);
      }
      invalidateApiCache([
        API_CACHE_KEYS.readingOverview,
        API_CACHE_KEYS.dashboard,
        API_CACHE_KEYS.reviews,
        API_CACHE_KEYS.weeklyInsights,
        '/api/vault',
      ]);

      // 2) 自动将对应闪记条目标记为已归档，严格检查响应与 401，避免静默失败导致刷新后重复升格
      let archiveSucceeded = false;
      let archiveErrorMsg: string | null = null;
      try {
        const archiveRes = await fetch('/api/reading/inbox', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ids: targetIds,
            processed: true,
          }),
        });

        if (archiveRes.status === 401) {
          onToast(
            '思维模型已入库，但会话已失效导致闪记归档未完成，请重新解锁后手动归档（勿重复升格）',
            checkoutData.xp_earned,
            'warning',
          );
          onUnauthorized();
          return;
        }

        const archiveData = (await archiveRes.json().catch(() => null)) as
          | PatchReadingInboxResponse
          | ApiErrorResponse
          | null;

        if (archiveRes.ok && archiveData && archiveData.ok) {
          archiveSucceeded = true;
        } else {
          archiveErrorMsg =
            archiveData && !archiveData.ok && archiveData.error
              ? archiveData.error
              : `HTTP ${archiveRes.status}`;
        }
      } catch {
        archiveErrorMsg = '网络异常';
      }

      if (archiveSucceeded) {
        const promotedSet = new Set(targetIds);
        setSelectedIds((prev) => prev.filter((id) => !promotedSet.has(id)));

        if (onInboxPromoted) {
          await Promise.resolve(onInboxPromoted(targetIds, checkoutData));
        } else {
          onItemsArchived(targetIds);
        }

        onToast(
          targetIds.length === 1
            ? '已直接升格为永久思维模型并收录至陈列墙！'
            : `已将 ${targetIds.length} 条闪记合并升格为思维模型！`,
          checkoutData.xp_earned,
        );
      } else {
        if (onInboxPromoted) {
          await Promise.resolve(onInboxPromoted([], checkoutData));
        }
        onToast(
          `思维模型已入库，但原闪记自动归档失败（${archiveErrorMsg ?? '请重试'}），请勿重复升格，勾选后点「已结账归档」即可`,
          checkoutData.xp_earned,
          'warning',
        );
      }
    } catch {
      onToast('网络异常，升格思维模型未完成', undefined, 'error');
    } finally {
      promoteLock.release();
      setPromotingKey(null);
    }
  }

  async function handleArchiveSelected() {
    if (
      activeSelectedIds.length === 0 ||
      archiving ||
      promoteLock.isLocked() ||
      !archiveLock.tryLock()
    ) {
      return;
    }
    setArchiving(true);

    try {
      const res = await fetch('/api/reading/inbox', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ids: activeSelectedIds,
          processed: true,
        }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | PatchReadingInboxResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error
            ? data.error
            : '归档闪记失败，请稍后重试',
          undefined,
          'error',
        );
        return;
      }

      const archivedSnapshot = [...activeSelectedIds];
      invalidateApiCache([API_CACHE_KEYS.readingOverview]);
      setSelectedIds([]);
      onItemsArchived(archivedSnapshot);
      onToast(
        `已结账归档 ${data.updated_count || archivedSnapshot.length} 条闪记`,
        undefined,
        'success',
      );
    } catch {
      onToast('网络异常，归档未完成', undefined, 'error');
    } finally {
      archiveLock.release();
      setArchiving(false);
    }
  }

  async function handleDeleteItem(id: string) {
    if (deletingId) return;
    setDeletingId(id);
    try {
      const res = await fetch(
        `/api/reading/inbox?id=${encodeURIComponent(id)}`,
        { method: 'DELETE' },
      );

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | DeleteReadingInboxResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error ? data.error : '删除闪记失败',
          undefined,
          'error',
        );
        return;
      }

      invalidateApiCache([API_CACHE_KEYS.readingOverview]);
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      onItemDeleted(id);
      onToast('已删除该条闪记', undefined, 'success');
    } catch {
      onToast('网络异常，删除失败', undefined, 'error');
    } finally {
      setDeletingId(null);
    }
  }

  const currentSourceMeta = INBOX_SOURCE_META[sourceType];
  const hasDraftContent = content.trim().length > 0;

  return (
    <section aria-label="10 秒金句与推文闪记箱" className="space-y-3.5">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-amber-ink" />
            <h2 className="text-[15px] font-bold tracking-tight text-ink">
              金句与推文闪记箱
            </h2>
            {(items.length > 0 || processedCount > 0) && (
              <span className="font-mono text-xs tabular-nums text-ink-muted">
                待深挖 {items.length} · 已归档 {processedCount}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">
            随手存入即奖 +{INBOX_CAPTURE_XP} XP · 可 1 键直接升格为思维模型 (+30 XP)，也支持勾选发给 Gemini 深挖
          </p>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={toggleSelectAll}
            className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-8 sm:px-2.5"
          >
            {allSelected ? (
              <CheckSquare className="h-3.5 w-3.5 text-amber-ink" />
            ) : (
              <Square className="h-3.5 w-3.5 text-ink-muted" />
            )}
            <span>{allSelected ? '取消全选' : '全选待深挖'}</span>
          </button>
        )}
      </div>

      {/* Tactile Quick-Capture Composer */}
      <form
        onSubmit={handleFormSubmit}
        className="tactile-card rounded-2xl p-4 transition focus-within:border-amber-accent/45 sm:p-5"
      >
        {/* Top Row: Colorful Source Pills + Optional Source Title */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="tactile-well inline-flex items-center gap-1 rounded-xl p-1">
            {SOURCE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = sourceType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSourceType(opt.id)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition sm:min-h-0 sm:h-8 sm:px-2.5 ${
                    active
                      ? INBOX_SOURCE_META[opt.id].pillActiveClass
                      : 'border-transparent text-ink-muted hover:text-ink'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${opt.dotColor}`}
                    aria-hidden="true"
                  />
                  <Icon className="h-3.5 w-3.5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <div className="relative min-w-[170px] flex-1">
            <input
              type="text"
              value={sourceTitle}
              onChange={(e) => setSourceTitle(e.target.value)}
              placeholder={currentSourceMeta.placeholderTitle}
              aria-label="书名或主题（选填）"
              className="input-obsidian h-10 w-full rounded-xl pl-3 pr-10 text-xs sm:h-9 sm:pr-8"
            />
            {sourceTitle && (
              <button
                type="button"
                onClick={() => setSourceTitle('')}
                title="清空出处标题"
                aria-label="清空出处标题"
                className="absolute right-0 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center text-ink-muted transition hover:text-ink sm:right-1 sm:h-7 sm:w-7"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* One-Tap Active Book Title Shortcuts (When Source = Book) */}
        {sourceType === 'book' && readingBooks.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-ink-muted">
              在读快选：
            </span>
            {readingBooks.slice(0, 4).map((b) => {
              const active = sourceTitle.trim() === b.title;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSourceTitle(active ? '' : b.title)}
                  className={`inline-flex min-h-[40px] max-w-[180px] items-center truncate rounded-lg border px-2.5 text-xs font-medium transition sm:min-h-0 sm:h-7 sm:text-[11px] ${
                    active
                      ? 'border-amber-accent/45 bg-amber-accent/18 text-amber-ink'
                      : 'border-hairline bg-well text-ink-2 hover:border-hairline-strong hover:text-ink'
                  }`}
                >
                  <span className="truncate">《{b.title}》</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Recessed Textarea */}
        <div className="mt-3">
          <textarea
            ref={composerTextareaRef}
            rows={2}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void submitCapture();
              }
            }}
            placeholder="粘贴一句金句、推文摘录或碎片想法，按 ⌘↵ 或点击「存入闪记」立即归档…"
            className="input-obsidian w-full resize-none rounded-xl px-3.5 py-2.5 text-sm leading-relaxed"
          />
        </div>

        {/* Composer Footer */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleQuickPaste()}
              className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-9"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-sky-ink" />
              <span>一键粘贴</span>
            </button>
            <span className="hidden rounded-md border border-amber-accent/25 bg-amber-accent/12 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-amber-ink sm:inline-flex">
              +{INBOX_CAPTURE_XP} XP
            </span>
          </div>

          <button
            type="submit"
            disabled={submitting || !hasDraftContent}
            title={`存入闪记箱 (+${INBOX_CAPTURE_XP} XP · 快捷键 ⌘↵)`}
            className={`inline-flex min-h-[40px] items-center gap-2 px-4 text-xs disabled:cursor-not-allowed sm:min-h-0 sm:h-9 ${
              hasDraftContent
                ? 'btn-mango'
                : 'btn-secondary opacity-55'
            }`}
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            <span>存入闪记</span>
            <kbd
              className={`hidden rounded px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none sm:inline ${
                hasDraftContent
                  ? 'border border-[#181207]/25 bg-[#181207]/12 text-[var(--ink-dark)]'
                  : 'border border-hairline-strong bg-[var(--surface-tint-soft)] text-ink-2'
              }`}
            >
              ⌘↵
            </kbd>
          </button>
        </div>
      </form>

      {/* Unprocessed Inbox List */}
      {loading ? (
        <div className="h-16 animate-pulse rounded-2xl bg-[var(--surface-tint-soft)]" />
      ) : items.length === 0 ? (
        <V12EmptyStateCard
          compact
          iconSrc={V12_ASSETS.iconReadingSpark}
          tone="cream"
          title="待深挖闪记已清空"
          description={
            processedCount > 0
              ? `累计已归档 ${processedCount} 条金句，随时在上方记录新灵感或一键粘贴。`
              : '在上方随手记下金句或推文摘录，晚间批量发给 Gemini 深度提纯为思维模型。'
          }
          actions={
            <button
              type="button"
              onClick={() => composerTextareaRef.current?.focus()}
              className="btn-mango inline-flex min-h-[40px] items-center gap-1.5 px-3.5 text-xs font-extrabold sm:h-8 sm:min-h-0"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>记一句金句</span>
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {items.map((item) => {
            const selected = activeSelectedIds.includes(item.id);
            const meta =
              INBOX_SOURCE_META[item.source_type] ?? INBOX_SOURCE_META.idea;
            const isDeleting = deletingId === item.id;

            return (
              <div
                key={item.id}
                role="checkbox"
                aria-checked={selected}
                tabIndex={0}
                onClick={() => toggleSelect(item.id)}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    toggleSelect(item.id);
                  }
                }}
                className={`tactile-card group relative cursor-pointer rounded-2xl p-4 text-left transition ${
                  selected
                    ? '!border-amber-accent/60 !bg-surface-raised ring-1 ring-amber-accent/25'
                    : 'hover:border-hairline-strong'
                }`}
              >
                {/* Top Meta Row */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] transition ${
                        selected
                          ? 'bg-amber-accent text-[var(--ink-dark)] shadow-[0_1px_4px_rgba(255,182,39,0.45)]'
                          : 'border border-hairline-strong bg-well text-transparent group-hover:border-hairline-strong'
                      }`}
                    >
                      <Check className="h-3 w-3 stroke-[3]" />
                    </span>

                    <span
                      className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>

                    {item.source_title && (
                      <span className="max-w-[180px] truncate text-xs font-semibold text-ink">
                        {item.source_type === 'book'
                          ? `《${item.source_title}》`
                          : item.source_title}
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                      {formatCompactTimestamp(item.created_at)}
                    </span>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteItem(item.id);
                      }}
                      title="删除该条闪记"
                      aria-label="删除该条闪记"
                      className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-ink-muted transition hover:bg-coral-accent/16 hover:text-coral-ink disabled:opacity-40 sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7"
                    >
                      {isDeleting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Quote / Idea Content */}
                <p className="mt-2.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-ink sm:text-sm">
                  {item.content}
                </p>

                {/* Instant 1-Tap Promote to Mental Model Footer */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2.5">
                  <span className="text-[11px] text-ink-muted">
                    {selected ? '已勾选 · 可在底部批量操作' : '点击卡片勾选'}
                  </span>
                  <button
                    type="button"
                    disabled={promotingKey !== null || archiving}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handlePromoteItems([item], item.id);
                    }}
                    className="btn-mint inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-8 sm:px-2.5"
                  >
                    {promotingKey === item.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <BrainCircuit className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>直接升格为思维模型 (+30 XP)</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Contextual Batch Action Bar */}
      {activeSelectedIds.length > 0 && (
        <div className="sticky bottom-[calc(var(--mobile-tabbar-height)+env(safe-area-inset-bottom,0px)+var(--floating-capsule-offset,0px)+12px)] z-30 lg:bottom-[calc(1rem+var(--desktop-capsule-offset,0px))]">
          <div className="surface-elevated flex flex-col gap-2.5 rounded-2xl px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center justify-between gap-2 sm:justify-start">
              <span className="inline-flex items-center gap-2 text-xs font-semibold text-ink">
                <span className="flex h-6 min-w-[24px] items-center justify-center rounded-lg border border-amber-accent/40 bg-amber-accent/18 px-1.5 font-mono text-xs font-bold tabular-nums text-amber-ink">
                  {activeSelectedIds.length}
                </span>
                <span>条闪记已勾选</span>
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="btn-tertiary min-h-[40px] px-2.5 text-xs sm:min-h-0 sm:h-7"
              >
                取消选择
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={promotingKey !== null || archiving}
                onClick={() => void handlePromoteItems(selectedItems, 'batch')}
                className="btn-mint inline-flex min-h-[40px] min-w-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-9 sm:flex-none"
              >
                {promotingKey === 'batch' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <BrainCircuit className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>直接升格为思维模型 (+30 XP)</span>
              </button>

              <div className="inline-flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleCopyGeminiPrompt()}
                  className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-9 ${
                    copiedPrompt ? 'btn-sky' : 'btn-secondary'
                  }`}
                >
                  {copiedPrompt ? (
                    <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {copiedPrompt ? '已复制提示词' : '打包发给 Gemini 深挖'}
                  </span>
                </button>
                <a
                  href={GEMINI_APP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="在新标签页打开 Gemini"
                  aria-label="打开 Gemini"
                  className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-9 ${
                    copiedPrompt ? 'btn-sky' : 'btn-secondary'
                  }`}
                >
                  {copiedPrompt && <span>去 Gemini</span>}
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                </a>
              </div>

              <button
                type="button"
                disabled={archiving || promotingKey !== null}
                onClick={() => void handleArchiveSelected()}
                className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-9"
              >
                {archiving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Archive className="h-3.5 w-3.5 text-mint-ink" />
                )}
                <span>已结账归档</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
