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
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-rose-500/25 bg-rose-500/10 text-rose-400">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-zinc-100 sm:text-base">
                10 秒金句与推文闪记箱
              </h2>
              <span className="rounded-full border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-zinc-400">
                待深挖 {items.length} · 已归档 {processedCount}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500">
              随手粘贴即奖 +{INBOX_CAPTURE_XP} XP · 积攒后勾选打包发给 Gemini 交叉拷问
            </p>
          </div>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={toggleSelectAll}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
          >
            {allSelected ? (
              <CheckSquare className="h-3.5 w-3.5 text-amber-400" />
            ) : (
              <Square className="h-3.5 w-3.5 text-zinc-500" />
            )}
            <span>{allSelected ? '取消全选' : '全选待深挖'}</span>
          </button>
        )}
      </div>

      {/* Always-Ready 10-Second Minimalist Capture Composer */}
      <form
        onSubmit={handleFormSubmit}
        className="surface-card rounded-2xl border border-zinc-800/90 p-3.5 transition-colors focus-within:border-amber-500/40 sm:p-4"
      >
        {/* Top Row: Source Switcher + Optional Source Title */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-950/90 p-1">
            {SOURCE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = sourceType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSourceType(opt.id)}
                  className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition ${
                    active
                      ? INBOX_SOURCE_META[opt.id].pillActiveClass
                      : 'border-transparent text-zinc-400 hover:text-zinc-200'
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
              className="h-9 w-full rounded-xl border border-zinc-800/90 bg-zinc-950/75 px-3 pr-7 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/50 focus:outline-none"
            />
            {sourceTitle && (
              <button
                type="button"
                onClick={() => setSourceTitle('')}
                aria-label="清空出处标题"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* One-Tap Active Book Title Shortcuts (When Source = Book) */}
        {sourceType === 'book' && readingBooks.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-zinc-500">在读快选：</span>
            {readingBooks.slice(0, 4).map((b) => {
              const active = sourceTitle.trim() === b.title;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSourceTitle(active ? '' : b.title)}
                  className={`max-w-[160px] truncate rounded-md border px-2 py-0.5 text-[11px] transition ${
                    active
                      ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                      : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  《{b.title}》
                </button>
              );
            })}
          </div>
        )}

        {/* Minimalist Textarea */}
        <div className="mt-2.5">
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
            className="w-full resize-none rounded-xl border border-zinc-800/80 bg-zinc-950/90 px-3 py-2.5 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/50 focus:outline-none focus:ring-1 focus:ring-amber-500/20"
          />
        </div>

        {/* Composer Footer */}
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleQuickPaste()}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-amber-400" />
              <span>一键粘贴</span>
            </button>
            <span className="hidden text-[11px] text-zinc-600 sm:inline">
              ⌘ / Ctrl + Enter 快速存入
            </span>
          </div>

          <button
            type="submit"
            disabled={submitting || !content.trim()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-semibold text-zinc-950 shadow-[0_6px_18px_-6px_rgba(245,158,11,0.5)] transition hover:bg-amber-400 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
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
              className="h-24 animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="surface-card rounded-2xl border border-dashed border-zinc-800/90 px-5 py-6 text-center">
          <p className="text-xs font-medium text-zinc-300">
            当前闪记箱已清空（累计已归档 {processedCount} 条）
          </p>
          <p className="mt-1 text-[11px] text-zinc-500">
            看书或刷推文遇到触动你的句子，直接丢进上方输入框，周末或晚间批量发给 Gemini 深挖转正。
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
                className={`group relative cursor-pointer rounded-2xl border p-3.5 text-left transition sm:p-4 ${
                  selected
                    ? 'border-amber-400/55 bg-amber-500/[0.07] shadow-[0_0_20px_-12px_rgba(245,158,11,0.5)]'
                    : 'surface-card border-zinc-800/90 hover:border-zinc-700'
                }`}
              >
                {/* Top Meta Row */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span
                      className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                        selected
                          ? 'border-amber-400 bg-amber-400 text-zinc-950'
                          : 'border-zinc-700 bg-zinc-900 text-transparent group-hover:border-zinc-500'
                      }`}
                    >
                      <Check className="h-3 w-3 stroke-[3]" />
                    </span>

                    <span
                      className={`inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>

                    {item.source_title && (
                      <span className="max-w-[180px] truncate text-xs font-medium text-zinc-300">
                        {item.source_type === 'book'
                          ? `《${item.source_title}》`
                          : item.source_title}
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="font-mono text-[10px] tabular-nums text-zinc-500">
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
                      className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 transition hover:bg-zinc-800 hover:text-rose-400 disabled:opacity-40"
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
                <p className="mt-2.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-zinc-200 sm:text-sm">
                  {item.content}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* Contextual Batch Action Bar (Appears when >= 1 item selected) */}
      {activeSelectedIds.length > 0 && (
        <div className="sticky bottom-[calc(var(--mobile-tabbar-height)+env(safe-area-inset-bottom,0px)+12px)] z-20 lg:bottom-4">
          <div className="surface-elevated flex flex-col gap-2.5 rounded-2xl border border-amber-500/35 px-4 py-3 shadow-[0_14px_38px_-10px_rgba(0,0,0,0.85)] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center justify-between gap-2 sm:justify-start">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                <span className="flex h-5 min-w-[20px] items-center justify-center rounded-md bg-amber-500/20 px-1.5 font-mono text-[11px] font-bold tabular-nums text-amber-300">
                  {activeSelectedIds.length}
                </span>
                <span>条闪记已勾选</span>
              </span>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="text-[11px] text-zinc-400 transition hover:text-zinc-200"
              >
                取消选择
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyGeminiPrompt()}
                className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-400 px-3.5 text-xs font-semibold text-zinc-950 shadow-[0_6px_18px_-4px_rgba(245,158,11,0.5)] transition hover:brightness-105 active:scale-[0.98] sm:flex-none"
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
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20 active:scale-[0.98] disabled:opacity-50"
              >
                {archiving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Archive className="h-3.5 w-3.5" />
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
