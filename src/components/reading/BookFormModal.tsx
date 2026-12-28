'use client';

import { useState, type FormEvent } from 'react';
import { ChevronDown, ChevronUp, Loader2, Trash2, X } from 'lucide-react';
import type {
  ApiErrorResponse,
  BookItem,
  BookStatus,
  CheckoutResponse,
  CreateBookResponse,
  DeleteBookResponse,
} from '@/types/compound';
import { createIdempotencyKey } from '@/lib/idempotency';
import { ModalShell } from '@/components/ModalShell';
import { PillarEmblemSvg } from '@/components/TactileIcons';
import {
  BOOK_CATEGORY_PRESETS,
  BOOK_STATUS_META,
  saveLocalBookChapter,
  suggestNextChapterLabel,
  type BookChapterSnapshot,
  type PatchBookExtendedResponse,
} from '@/lib/reading-domain';

interface BookFormModalProps {
  open: boolean;
  editingBook: BookItem | null;
  initialChapter?: string | null;
  onClose: () => void;
  onSaved: (
    book: BookItem,
    mode: 'create' | 'edit',
    xpEarned?: number,
    justFinished?: boolean,
  ) => void;
  onChapterLogged?: (
    snapshot: BookChapterSnapshot,
    res?: CheckoutResponse,
    bookId?: string,
  ) => void;
  onDeleted: (bookId: string) => void;
  onUnauthorized: () => void;
}

const TOTAL_PAGE_PRESETS = [200, 300, 400, 500] as const;

const STATUS_ACTIVE_STYLES: Record<BookStatus, string> = {
  reading:
    'border-amber-accent/50 bg-amber-accent/18 text-amber-ink dark:shadow-[inset_0_1px_0_rgba(255,236,184,0.2)]',
  wishlist:
    'border-sky-accent/50 bg-sky-accent/18 text-sky-ink dark:shadow-[inset_0_1px_0_rgba(194,228,255,0.2)]',
  finished:
    'border-mint-accent/50 bg-mint-accent/18 text-mint-ink dark:shadow-[inset_0_1px_0_rgba(186,255,236,0.2)]',
};

export function BookFormModal({
  open,
  editingBook,
  initialChapter,
  onClose,
  onSaved,
  onChapterLogged,
  onDeleted,
  onUnauthorized,
}: BookFormModalProps) {
  const isEdit = Boolean(editingBook);
  const hasExistingPages = Boolean(
    editingBook &&
      (editingBook.current_page > 0 || editingBook.total_pages !== 100),
  );

  const [title, setTitle] = useState(editingBook?.title ?? '');
  const [author, setAuthor] = useState(editingBook?.author ?? '');
  const [category, setCategory] = useState(editingBook?.category ?? '');
  const [chapter, setChapter] = useState(initialChapter ?? '');
  const [chapterSummary, setChapterSummary] = useState('');
  const [showOptionalPages, setShowOptionalPages] = useState(hasExistingPages);
  const [totalPages, setTotalPages] = useState(
    editingBook ? String(editingBook.total_pages) : '',
  );
  const [currentPage, setCurrentPage] = useState(
    editingBook && editingBook.current_page > 0
      ? String(editingBook.current_page)
      : '',
  );
  const [status, setStatus] = useState<BookStatus>(
    editingBook?.status ?? 'reading',
  );
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting || deleting) return;

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('请填写书名');
      return;
    }

    // 页码完全选填：留空时新建默认 100（API 默认），编辑保留原 total_pages
    let resolvedTotalPages: number | undefined;
    if (totalPages.trim() !== '') {
      const parsedTotal = Math.round(Number(totalPages));
      if (!Number.isFinite(parsedTotal) || parsedTotal < 1 || parsedTotal > 20000) {
        setError('总页数（选填）需为 1 ~ 20000 之间的整数');
        return;
      }
      resolvedTotalPages = parsedTotal;
    } else if (editingBook) {
      resolvedTotalPages = editingBook.total_pages;
    }

    let resolvedCurrentPage: number | undefined;
    if (currentPage.trim() !== '') {
      const parsedCurrent = Math.round(Number(currentPage));
      if (!Number.isFinite(parsedCurrent) || parsedCurrent < 0) {
        setError('当前页数（选填）不能为负数');
        return;
      }
      const cap = resolvedTotalPages ?? editingBook?.total_pages ?? 100;
      resolvedCurrentPage = Math.min(cap, parsedCurrent);
    } else if (editingBook) {
      resolvedCurrentPage = editingBook.current_page;
    }

    const cleanChapter = chapter.trim();
    const cleanSummary = chapterSummary.trim();
    const willLogChapterCheckout = cleanSummary.length > 0;

    setSubmitting(true);
    setError(null);

    try {
      let savedBook: BookItem;
      let patchXpEarned: number | undefined;
      let patchJustFinished: boolean | undefined;

      if (isEdit && editingBook) {
        const res = await fetch('/api/reading/books', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: editingBook.id,
            title: cleanTitle,
            author: author.trim() || null,
            category: category.trim() || null,
            total_pages: resolvedTotalPages,
            current_page: resolvedCurrentPage,
            status,
            skip_activity_log: willLogChapterCheckout ? true : undefined,
          }),
        });

        if (res.status === 401) {
          onUnauthorized();
          return;
        }

        const data = (await res.json().catch(() => null)) as
          | PatchBookExtendedResponse
          | ApiErrorResponse
          | null;

        if (!res.ok || !data || !data.ok) {
          setError(
            data && !data.ok && data.error
              ? data.error
              : '更新书籍失败，请稍后重试',
          );
          return;
        }

        savedBook = data.book;
        patchXpEarned = data.xp_earned;
        patchJustFinished = data.just_finished;
      } else {
        const res = await fetch('/api/reading/books', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: cleanTitle,
            author: author.trim() || null,
            category: category.trim() || null,
            total_pages: resolvedTotalPages,
            current_page: resolvedCurrentPage,
            status,
          }),
        });

        if (res.status === 401) {
          onUnauthorized();
          return;
        }

        const data = (await res.json().catch(() => null)) as
          | CreateBookResponse
          | ApiErrorResponse
          | null;

        if (!res.ok || !data || !data.ok) {
          setError(
            data && !data.ok && data.error
              ? data.error
              : '添加书籍失败，请稍后重试',
          );
          return;
        }

        savedBook = data.book;
      }

      // 持久化当前章节到 localStorage；若填写了本章收获则同步写入 daily_logs + Notion/Sheets/Docs
      if (cleanChapter || cleanSummary) {
        const snapshot: BookChapterSnapshot = {
          book_title: savedBook.title,
          chapter: cleanChapter || '阅读进度',
          summary: cleanSummary,
          updated_at: new Date().toISOString(),
        };
        saveLocalBookChapter(snapshot, savedBook.id);

        if (willLogChapterCheckout) {
          const tags = [
            '阅读进度',
            `book:${savedBook.title}`,
            ...(cleanChapter ? [`chapter:${cleanChapter}`] : []),
            ...(savedBook.category ? [savedBook.category] : []),
          ];
          const checkoutTitle = cleanChapter
            ? `《${savedBook.title}》${cleanChapter}`
            : `《${savedBook.title}》阅读收获`;
          const pageNote =
            resolvedCurrentPage && resolvedCurrentPage > 0
              ? `当前页码：第 ${resolvedCurrentPage}/${savedBook.total_pages} 页`
              : undefined;

          const checkoutRes = await fetch('/api/checkout', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Idempotency-Key': createIdempotencyKey('book-log'),
            },
            body: JSON.stringify({
              mode: 'quick_loot',
              pillar: 'reading',
              title: checkoutTitle,
              loot_summary: cleanSummary,
              tags,
              notes: pageNote,
            }),
          });

          if (checkoutRes.ok) {
            const checkoutData = (await checkoutRes.json().catch(() => null)) as
              | CheckoutResponse
              | null;
            if (checkoutData?.ok) {
              onChapterLogged?.(
                { ...snapshot, log_id: checkoutData.log.id },
                checkoutData,
                savedBook.id,
              );
              onSaved(
                savedBook,
                isEdit ? 'edit' : 'create',
                checkoutData.xp_earned,
                patchJustFinished,
              );
              onClose();
              return;
            }
          }
        } else {
          onChapterLogged?.(snapshot, undefined, savedBook.id);
        }
      }

      onSaved(
        savedBook,
        isEdit ? 'edit' : 'create',
        patchXpEarned,
        patchJustFinished,
      );
      onClose();
    } catch {
      setError('网络异常，未能连接到服务');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!editingBook || deleting || submitting) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }

    setDeleting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/reading/books?id=${encodeURIComponent(editingBook.id)}`,
        { method: 'DELETE' },
      );

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | DeleteBookResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        setError(
          data && !data.ok && data.error
            ? data.error
            : '删除书籍失败，请重试',
        );
        return;
      }

      onDeleted(editingBook.id);
      onClose();
    } catch {
      setError('网络异常，删除失败');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      closeDisabled={submitting || deleting}
      ariaLabel={isEdit ? '编辑书籍与进度' : '添加书籍 / 记章节进度'}
      panelClassName="surface-elevated flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl"
    >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-hairline px-5 py-4">
          <div className="flex items-center gap-3">
            <PillarEmblemSvg pillar="reading" className="h-9 w-9" />
            <div>
              <h2 className="text-sm font-bold text-ink sm:text-base">
                {isEdit ? '编辑书籍 / 记进度' : '添加书籍 / 记进度'}
              </h2>
              <p className="text-[11px] text-ink-muted">
                章节与核心收获优先，页码完全选填
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            title="关闭弹窗"
            className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-ink-2 sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 space-y-4 overflow-y-auto px-5 py-4 pb-safe"
        >
          {/* Title */}
          <div>
            <label
              htmlFor="book-title-input"
              className="mb-1.5 block text-xs font-semibold text-ink"
            >
              书名 <span className="text-amber-ink">*</span>
            </label>
            <input
              id="book-title-input"
              type="text"
              autoFocus
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：影响力 / 穷查理宝典 / 思考，快与慢"
              className="input-obsidian h-10 w-full rounded-xl px-3.5 text-sm"
            />
          </div>

          {/* Primary Reading Progress: Chapter + Core Content */}
          <div className="tactile-well space-y-3 rounded-xl p-3.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="book-chapter-input"
                className="text-xs font-semibold text-ink"
              >
                当前章节 / 小节（选填）
              </label>
              <button
                type="button"
                disabled={!suggestNextChapterLabel(chapter)}
                title={
                  suggestNextChapterLabel(chapter)
                    ? `递增至「${suggestNextChapterLabel(chapter)}」`
                    : '当前为页码或非章节标签，请手动输入章节名（如 第 1 章）'
                }
                onClick={() => {
                  const next = suggestNextChapterLabel(chapter);
                  if (next) setChapter(next);
                }}
                className="btn-mango inline-flex min-h-[40px] items-center px-3 text-xs disabled:cursor-not-allowed disabled:opacity-45 sm:min-h-0 sm:h-7 sm:px-2.5 sm:text-[11px]"
              >
                +1 章
              </button>
            </div>
            <input
              id="book-chapter-input"
              type="text"
              value={chapter}
              onChange={(e) => setChapter(e.target.value)}
              placeholder="例如：第 3 章 承诺与一致"
              maxLength={80}
              className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
            />

            <div>
              <label
                htmlFor="book-chapter-summary-input"
                className="mb-1.5 block text-xs font-semibold text-ink"
              >
                本章核心内容 / 收获（1–3 句，填写即自动同步知识库）
              </label>
              <textarea
                id="book-chapter-summary-input"
                rows={3}
                value={chapterSummary}
                onChange={(e) => setChapterSummary(e.target.value)}
                placeholder="例如：第 3 章 承诺与一致 —— 先给结论再讲理由，一旦人做出公开小承诺，就会自动调整行为保持自我一致…"
                maxLength={500}
                className="input-obsidian w-full resize-none rounded-xl px-3 py-2 text-xs leading-relaxed"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="book-author-input"
                className="mb-1.5 block text-xs font-semibold text-ink"
              >
                作者（选填）
              </label>
              <input
                id="book-author-input"
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="例如：罗伯特·西奥迪尼"
                className="input-obsidian h-10 w-full rounded-xl px-3 text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="book-category-input"
                className="mb-1.5 block text-xs font-semibold text-ink"
              >
                领域分类（选填）
              </label>
              <input
                id="book-category-input"
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="例如：心理学 / 投资学"
                className="input-obsidian h-10 w-full rounded-xl px-3 text-sm"
              />
            </div>
          </div>

          {/* Quick Category Pills */}
          <div className="flex flex-wrap gap-1.5">
            {BOOK_CATEGORY_PRESETS.map((preset) => {
              const active = category.trim() === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCategory(active ? '' : preset)}
                  className={`inline-flex min-h-[40px] items-center rounded-lg border px-3 text-xs font-semibold transition sm:min-h-0 sm:h-7 sm:px-2.5 sm:text-[11px] ${
                    active
                      ? 'border-violet-accent/50 bg-violet-accent/18 text-violet-ink'
                      : 'border-hairline bg-well text-ink-muted hover:border-hairline-strong hover:text-ink'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>

          {/* Shelf Status */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-ink">
              书架状态
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['reading', 'wishlist', 'finished'] as const).map((s) => {
                const active = status === s;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatus(s)}
                    className={`flex min-h-[40px] items-center justify-center rounded-xl border text-xs font-semibold transition sm:min-h-0 sm:h-9 ${
                      active
                        ? STATUS_ACTIVE_STYLES[s]
                        : 'border-hairline bg-well text-ink-muted hover:border-hairline-strong hover:text-ink'
                    }`}
                  >
                    {BOOK_STATUS_META[s].label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Secondary Optional Page Numbers */}
          <div className="tactile-well rounded-xl">
            <button
              type="button"
              onClick={() => setShowOptionalPages((v) => !v)}
              className="flex min-h-[40px] w-full items-center justify-between px-3.5 py-2.5 text-left text-xs font-medium text-ink-2 transition hover:text-ink sm:min-h-0"
            >
              <span>
                页码设置（选填 · 留空默认 100，电子书/听书可不填）
              </span>
              {showOptionalPages ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
              )}
            </button>

            {showOptionalPages && (
              <div className="grid grid-cols-2 gap-3 border-t border-hairline px-3.5 py-3">
                <div>
                  <label
                    htmlFor="book-total-pages-input"
                    className="mb-1.5 block text-xs font-medium text-ink-2"
                  >
                    总页数（选填）
                  </label>
                  <input
                    id="book-total-pages-input"
                    type="number"
                    min={1}
                    max={20000}
                    value={totalPages}
                    onChange={(e) => setTotalPages(e.target.value)}
                    placeholder="默认 100"
                    className="input-obsidian h-10 w-full rounded-xl px-3 text-xs tabular-nums sm:h-9"
                  />
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {TOTAL_PAGE_PRESETS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setTotalPages(String(p))}
                        className="btn-secondary inline-flex min-h-[40px] items-center px-2.5 text-xs tabular-nums text-ink-2 sm:min-h-0 sm:h-6 sm:px-2 sm:text-[10px]"
                      >
                        {p}页
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="book-current-page-input"
                    className="mb-1.5 block text-xs font-medium text-ink-2"
                  >
                    当前已读页数（选填）
                  </label>
                  <input
                    id="book-current-page-input"
                    type="number"
                    min={0}
                    max={20000}
                    value={currentPage}
                    onChange={(e) => setCurrentPage(e.target.value)}
                    placeholder="默认 0"
                    className="input-obsidian h-10 w-full rounded-xl px-3 text-xs tabular-nums sm:h-9"
                  />
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-xl border border-coral-accent/35 bg-coral-accent/12 px-3.5 py-2.5 text-xs text-coral-ink">
              {error}
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {isEdit ? (
              <button
                type="button"
                disabled={deleting || submitting}
                onClick={() => void handleDelete()}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition disabled:opacity-50 ${
                  confirmDelete
                    ? 'btn-primary'
                    : 'btn-secondary text-coral-ink hover:border-coral-accent/40'
                }`}
              >
                {deleting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                <span>{confirmDelete ? '确认删除' : '删除'}</span>
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary inline-flex min-h-[40px] items-center justify-center px-4 text-xs"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting || deleting}
                className="btn-primary inline-flex min-h-[40px] items-center justify-center gap-1.5 px-5 text-xs disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {chapterSummary.trim()
                    ? isEdit
                      ? '保存并同步收获'
                      : '加书并同步收获'
                    : isEdit
                      ? '保存修改'
                      : '加入书架'}
                </span>
              </button>
            </div>
          </div>
        </form>
    </ModalShell>
  );
}
