'use client';

import { useState, type FormEvent, type RefObject } from 'react';
import {
  Archive,
  BookOpen,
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
import { buildReadingInboxPrompt } from '@/lib/prompts';
import type {
  ApiErrorResponse,
  BookItem,
  DeleteReadingInboxResponse,
  PatchReadingInboxResponse,
  ReadingInboxItem,
  ReadingInboxSourceType,
} from '@/types/compound';
import { copyTextToClipboard } from '@/components/ui-meta';
import {
  INBOX_CAPTURE_XP,
  INBOX_SOURCE_META,
  formatCompactTimestamp,
  type CreateReadingInboxExtendedResponse,
} from './types';

interface InsightInboxProps {
  items: ReadingInboxItem[];
  processedCount: number;
  readingBooks: BookItem[];
  loading: boolean;
  composerTextareaRef: RefObject<HTMLTextAreaElement | null>;
  onItemCreated: (res: CreateReadingInboxExtendedResponse) => void;
  onItemsArchived: (archivedIds: string[]) => void;
  onItemDeleted: (deletedId: string) => void;
  onUnauthorized: () => void;
  onToast: (msg: string, xp?: number) => void;
}

const SOURCE_OPTIONS: Array<{
  id: ReadingInboxSourceType;
  label: string;
  icon: typeof BookOpen;
}> = [
  { id: 'book', label: '书籍', icon: BookOpen },
  { id: 'tweet', label: '推文', icon: MessageSquareQuote },
  { id: 'idea', label: '灵感', icon: Lightbulb },
];

export function InsightInbox({
  items,
  processedCount,
  readingBooks,
  loading,
  composerTextareaRef,
  onItemCreated,
  onItemsArchived,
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
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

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
    try {
      const text = await navigator.clipboard.readText();
      if (text?.trim()) {
        setContent((prev) => (prev.trim() ? `${prev.trim()}\n${text.trim()}` : text.trim()));
        composerTextareaRef.current?.focus();
      } else {
        onToast('剪贴板暂无文本内容');
      }
    } catch {
      onToast('请在输入框内长按或 Ctrl/Cmd+V 粘贴');
      composerTextareaRef.current?.focus();
    }
  }

  async function submitCapture() {
    const cleanContent = content.trim();
    if (!cleanContent || submitting) return;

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
        );
        return;
      }

      setContent('');
      onItemCreated(data);
      onToast('已存入闪记箱，可继续看书！', data.xp_earned ?? INBOX_CAPTURE_XP);
    } catch {
      onToast('网络异常，未能存入闪记箱');
    } finally {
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
        `已打包 ${selectedItems.length} 条闪记为 Gemini 深度拷问提示词，快去粘贴深挖！`,
      );
      window.setTimeout(() => setCopiedPrompt(false), 2200);
    } else {
      onToast('复制失败，请检查浏览器剪贴板权限');
    }
  }

  async function handleArchiveSelected() {
    if (activeSelectedIds.length === 0 || archiving) return;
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
        );
        return;
      }

      const archivedSnapshot = [...activeSelectedIds];
      setSelectedIds([]);
      onItemsArchived(archivedSnapshot);
      onToast(`已结账归档 ${data.updated_count || archivedSnapshot.length} 条闪记`);
    } catch {
      onToast('网络异常，归档未完成');
    } finally {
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
        );
        return;
      }

      setSelectedIds((prev) => prev.filter((x) => x !== id));
      onItemDeleted(id);
      onToast('已删除该条闪记');
    } catch {
      onToast('网络异常，删除失败');
    } finally {
      setDeletingId(null);
    }
  }

  const currentSourceMeta = INBOX_SOURCE_META[sourceType];

  return (
    <section aria-label="10 秒金句与推文闪记箱" className="space-y-3">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-[#8a8f98]" />
            <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5] sm:text-base">
              10 秒金句与推文闪记箱
            </h2>
            <span className="text-xs tabular-nums text-[#6c727f]">
              待深挖 {items.length} · 已归档 {processedCount}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#6c727f]">
            随手粘贴即奖 +{INBOX_CAPTURE_XP} XP · 积攒后勾选打包发给 Gemini 交叉拷问
          </p>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={toggleSelectAll}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1c1e22] px-2.5 text-xs font-medium text-[#d1d5db] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
          >
            {allSelected ? (
              <CheckSquare className="h-3.5 w-3.5 text-[#d99b43]" />
            ) : (
              <Square className="h-3.5 w-3.5 text-[#6c727f]" />
            )}
            <span>{allSelected ? '取消全选' : '全选待深挖'}</span>
          </button>
        )}
      </div>

      {/* Always-Ready 10-Second Minimalist Capture Composer */}
      <form
        onSubmit={handleFormSubmit}
        className="surface-card rounded-xl p-4 transition focus-within:ring-1 focus-within:ring-[#d99b43]/40 sm:p-5"
      >
        {/* Top Row: Source Switcher + Optional Source Title */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-lg bg-[#0c0d0f] p-1">
            {SOURCE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = sourceType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSourceType(opt.id)}
                  className={`inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition ${
                    active
                      ? INBOX_SOURCE_META[opt.id].pillActiveClass
                      : 'text-[#6c727f] hover:text-[#d1d5db]'
                  }`}
                >
                  <Icon className="h-3 w-3" />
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
              className="h-9 w-full rounded-lg bg-[#0c0d0f] px-3 pr-7 text-xs text-[#f2f3f5] placeholder:text-[#6c727f] ring-1 ring-white/[0.06] focus:ring-[#d99b43]/50 focus:outline-none"
            />
            {sourceTitle && (
              <button
                type="button"
                onClick={() => setSourceTitle('')}
                aria-label="清空出处标题"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#6c727f] hover:text-[#f2f3f5]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* One-Tap Active Book Title Shortcuts (When Source = Book) */}
        {sourceType === 'book' && readingBooks.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[#6c727f]">在读快选：</span>
            {readingBooks.slice(0, 4).map((b) => {
              const active = sourceTitle.trim() === b.title;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSourceTitle(active ? '' : b.title)}
                  className={`max-w-[160px] truncate rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                    active
                      ? 'bg-[#d99b43]/15 text-[#d99b43]'
                      : 'bg-[#0c0d0f] text-[#8a8f98] hover:bg-[#1c1e22] hover:text-[#f2f3f5]'
                  }`}
                >
                  《{b.title}》
                </button>
              );
            })}
          </div>
        )}

        {/* Minimalist Textarea */}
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
            placeholder="切进来粘贴一句金句、推文摘录或碎片想法，点发送即可切回看书 App…"
            className="w-full resize-none rounded-lg bg-[#0c0d0f] px-3 py-2.5 text-sm leading-relaxed text-[#f2f3f5] placeholder:text-[#6c727f] ring-1 ring-white/[0.06] focus:ring-[#d99b43]/50 focus:outline-none"
          />
        </div>

        {/* Composer Footer */}
        <div className="mt-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleQuickPaste()}
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#1c1e22] px-2.5 text-xs font-medium text-[#d1d5db] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-[#8a8f98]" />
              <span>一键粘贴</span>
            </button>
            <span className="hidden text-[11px] text-[#6c727f] sm:inline">
              ⌘ / Ctrl + Enter 快速存入
            </span>
          </div>

          <button
            type="submit"
            disabled={submitting || !content.trim()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#f2f3f5] px-4 text-xs font-semibold text-[#0c0d0f] transition hover:bg-white active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            <span>存入闪记 +{INBOX_CAPTURE_XP} XP</span>
          </button>
        </div>
      </form>

      {/* Unprocessed Inbox List */}
      {loading ? (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-24 animate-pulse rounded-xl bg-[#141518]"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="surface-card rounded-xl px-5 py-6 text-center">
          <p className="text-xs font-medium text-[#d1d5db]">
            当前闪记箱已清空（累计已归档 {processedCount} 条）
          </p>
          <p className="mt-1 text-xs text-[#6c727f]">
            看书或刷推文遇到触动你的句子，直接丢进上方输入框，晚间批量发给 Gemini 深挖转正。
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
                className={`group relative cursor-pointer rounded-xl p-4 text-left transition ${
                  selected
                    ? 'bg-[#1c1e22] ring-1 ring-[#d99b43]/45'
                    : 'surface-card hover:bg-[#1c1e22]/75'
                }`}
              >
                {/* Top Meta Row */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded transition ${
                        selected
                          ? 'bg-[#d99b43] text-[#0c0d0f]'
                          : 'bg-[#0c0d0f] ring-1 ring-white/[0.14] text-transparent group-hover:ring-white/30'
                      }`}
                    >
                      <Check className="h-3 w-3 stroke-[3]" />
                    </span>

                    <span
                      className={`inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[10px] font-medium ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>

                    {item.source_title && (
                      <span className="max-w-[180px] truncate text-xs font-medium text-[#d1d5db]">
                        {item.source_type === 'book'
                          ? `《${item.source_title}》`
                          : item.source_title}
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="text-[11px] tabular-nums text-[#6c727f]">
                      {formatCompactTimestamp(item.created_at)}
                    </span>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteItem(item.id);
                      }}
                      aria-label="删除该条闪记"
                      className="flex h-6 w-6 items-center justify-center rounded-md text-[#6c727f] transition hover:bg-[#d97777]/15 hover:text-[#e29797] disabled:opacity-40"
                    >
                      {isDeleting ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Trash2 className="h-3 w-3" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Quote / Idea Content */}
                <p className="mt-2.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-[#e4e6eb] sm:text-sm">
                  {item.content}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Contextual Batch Action Bar */}
      {activeSelectedIds.length > 0 && (
        <div className="sticky bottom-[calc(var(--mobile-tabbar-height)+env(safe-area-inset-bottom,0px)+var(--floating-capsule-offset,0px)+12px)] z-30 lg:bottom-[calc(1rem+var(--desktop-capsule-offset,0px))]">
          <div className="surface-elevated flex flex-col gap-2.5 rounded-xl px-4 py-3 ring-1 ring-white/[0.1] shadow-xl sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center justify-between gap-2 sm:justify-start">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#f2f3f5]">
                <span className="flex h-5 min-w-[20px] items-center justify-center rounded bg-[#d99b43]/15 px-1.5 text-[11px] font-semibold tabular-nums text-[#d99b43]">
                  {activeSelectedIds.length}
                </span>
                <span>条闪记已勾选</span>
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-xs text-[#8a8f98] transition hover:text-[#f2f3f5]"
              >
                取消选择
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyGeminiPrompt()}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#f2f3f5] px-3.5 text-xs font-semibold text-[#0c0d0f] transition hover:bg-white active:scale-[0.98] sm:flex-none"
              >
                {copiedPrompt ? (
                  <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>
                  {copiedPrompt
                    ? '已复制深度拷问提示词'
                    : '打包发给 Gemini 深挖（复制提示词）'}
                </span>
              </button>

              <button
                type="button"
                disabled={archiving}
                onClick={() => void handleArchiveSelected()}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#1c1e22] px-3.5 text-xs font-medium text-[#d1d5db] transition hover:bg-[#252830] hover:text-[#f2f3f5] active:scale-[0.98] disabled:opacity-50"
              >
                {archiving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Archive className="h-3.5 w-3.5 text-[#8a8f98]" />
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
