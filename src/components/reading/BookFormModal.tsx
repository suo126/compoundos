'use client';

import { useState, type FormEvent } from 'react';
import { BookPlus, Loader2, Trash2, X } from 'lucide-react';
import type {
  ApiErrorResponse,
  BookItem,
  BookStatus,
  CreateBookResponse,
  DeleteBookResponse,
} from '@/types/compound';
import {
  BOOK_CATEGORY_PRESETS,
  BOOK_STATUS_META,
  type PatchBookExtendedResponse,
} from './types';

interface BookFormModalProps {
  open: boolean;
  editingBook: BookItem | null;
  onClose: () => void;
  onSaved: (book: BookItem, mode: 'create' | 'edit', xpEarned?: number, justFinished?: boolean) => void;
  onDeleted: (bookId: string) => void;
  onUnauthorized: () => void;
}

const TOTAL_PAGE_PRESETS = [200, 300, 400, 500] as const;

export function BookFormModal({
  open,
  editingBook,
  onClose,
  onSaved,
  onDeleted,
  onUnauthorized,
}: BookFormModalProps) {
  const [title, setTitle] = useState(editingBook?.title ?? '');
  const [author, setAuthor] = useState(editingBook?.author ?? '');
  const [category, setCategory] = useState(editingBook?.category ?? '');
  const [totalPages, setTotalPages] = useState(
    String(editingBook?.total_pages ?? 300),
  );
  const [currentPage, setCurrentPage] = useState(
    String(editingBook?.current_page ?? 0),
  );
  const [status, setStatus] = useState<BookStatus>(
    editingBook?.status ?? 'reading',
  );
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const isEdit = Boolean(editingBook);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting || deleting) return;

    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('请填写书名');
      return;
    }

    const parsedTotal = Math.round(Number(totalPages));
    if (!Number.isFinite(parsedTotal) || parsedTotal < 1 || parsedTotal > 20000) {
      setError('总页数需为 1 ~ 20000 之间的整数');
      return;
    }

    const parsedCurrentRaw = currentPage.trim() === '' ? 0 : Math.round(Number(currentPage));
    if (!Number.isFinite(parsedCurrentRaw) || parsedCurrentRaw < 0) {
      setError('当前页数不能为负数');
      return;
    }
    const clampedCurrent = Math.min(parsedTotal, parsedCurrentRaw);

    setSubmitting(true);
    setError(null);

    try {
      if (isEdit && editingBook) {
        const res = await fetch('/api/reading/books', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: editingBook.id,
            title: cleanTitle,
            author: author.trim() || null,
            category: category.trim() || null,
            total_pages: parsedTotal,
            current_page: clampedCurrent,
            status,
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

        onSaved(data.book, 'edit', data.xp_earned, data.just_finished);
        onClose();
      } else {
        const res = await fetch('/api/reading/books', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: cleanTitle,
            author: author.trim() || null,
            category: category.trim() || null,
            total_pages: parsedTotal,
            current_page: clampedCurrent,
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

        onSaved(data.book, 'create');
        onClose();
      }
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
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEdit ? '编辑书籍信息' : '添加在读书籍'}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="surface-elevated flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl ring-1 ring-white/[0.08] sm:rounded-xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1c1e22] text-[#a1a6b0]">
              <BookPlus className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#f2f3f5] sm:text-base">
                {isEdit ? '编辑书籍信息' : '添加在读书'}
              </h2>
              <p className="text-[11px] text-[#8a8f98]">
                {isEdit
                  ? '调整书名、总页数或书架状态'
                  : '加入书架后，随时拖动进度条 2 秒打卡'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1c1e22] text-[#8a8f98] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          className="flex-1 space-y-4 overflow-y-auto px-5 py-4 pb-safe"
        >
          <div>
            <label
              htmlFor="book-title-input"
              className="mb-1.5 block text-xs font-medium text-[#d1d5db]"
            >
              书名 <span className="text-[#d99b43]">*</span>
            </label>
            <input
              id="book-title-input"
              type="text"
              autoFocus
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：穷查理宝典 / 思考，快与慢"
              className="h-10 w-full rounded-lg bg-[#0c0d0f] px-3 text-sm text-[#f2f3f5] placeholder:text-[#6c727f] ring-1 ring-white/[0.06] focus:ring-[#d99b43]/50 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="book-author-input"
                className="mb-1.5 block text-xs font-medium text-[#d1d5db]"
              >
                作者（选填）
              </label>
              <input
                id="book-author-input"
                type="text"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="例如：查理·芒格"
                className="h-10 w-full rounded-lg bg-[#0c0d0f] px-3 text-sm text-[#f2f3f5] placeholder:text-[#6c727f] ring-1 ring-white/[0.06] focus:ring-[#d99b43]/50 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="book-category-input"
                className="mb-1.5 block text-xs font-medium text-[#d1d5db]"
              >
                领域分类（选填）
              </label>
              <input
                id="book-category-input"
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="例如：心理学 / 投资学"
                className="h-10 w-full rounded-lg bg-[#0c0d0f] px-3 text-sm text-[#f2f3f5] placeholder:text-[#6c727f] ring-1 ring-white/[0.06] focus:ring-[#d99b43]/50 focus:outline-none"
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
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'bg-[#f2f3f5] text-[#0c0d0f]'
                      : 'bg-[#1c1e22] text-[#8a8f98] hover:bg-[#252830] hover:text-[#f2f3f5]'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>

          {/* Total Pages & Current Page */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="book-total-pages-input"
                  className="text-xs font-medium text-[#d1d5db]"
                >
                  总页数
                </label>
                <span className="text-[10px] text-[#6c727f]">
                  电子书可填 100
                </span>
              </div>
              <input
                id="book-total-pages-input"
                type="number"
                min={1}
                max={20000}
                value={totalPages}
                onChange={(e) => setTotalPages(e.target.value)}
                className="h-10 w-full rounded-lg bg-[#0c0d0f] px-3 text-sm tabular-nums text-[#f2f3f5] ring-1 ring-white/[0.06] focus:ring-[#d99b43]/50 focus:outline-none"
              />
              <div className="mt-1.5 flex flex-wrap gap-1">
                {TOTAL_PAGE_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setTotalPages(String(p))}
                    className="rounded bg-[#1c1e22] px-1.5 py-0.5 text-[10px] tabular-nums text-[#8a8f98] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
                  >
                    {p}页
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="book-current-page-input"
                className="mb-1.5 block text-xs font-medium text-[#d1d5db]"
              >
                当前已读页数
              </label>
              <input
                id="book-current-page-input"
                type="number"
                min={0}
                max={20000}
                value={currentPage}
                onChange={(e) => setCurrentPage(e.target.value)}
                className="h-10 w-full rounded-lg bg-[#0c0d0f] px-3 text-sm tabular-nums text-[#f2f3f5] ring-1 ring-white/[0.06] focus:ring-[#d99b43]/50 focus:outline-none"
              />
            </div>
          </div>

          {/* Shelf Status */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#d1d5db]">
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
                    className={`flex h-9 items-center justify-center rounded-lg text-xs font-medium transition ${
                      active
                        ? 'bg-[#f2f3f5] text-[#0c0d0f]'
                        : 'bg-[#0c0d0f] text-[#8a8f98] hover:bg-[#1c1e22] hover:text-[#f2f3f5]'
                    }`}
                  >
                    {BOOK_STATUS_META[s].label}
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <div className="rounded-lg bg-[#d97777]/12 px-3 py-2 text-xs text-[#e29797]">
              {error}
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-between gap-2 pt-2">
            {isEdit ? (
              <button
                type="button"
                disabled={deleting || submitting}
                onClick={() => void handleDelete()}
                className={`inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition disabled:opacity-50 ${
                  confirmDelete
                    ? 'bg-[#d97777] text-[#0c0d0f]'
                    : 'bg-[#1c1e22] text-[#8a8f98] hover:bg-[#d97777]/15 hover:text-[#e29797]'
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
                className="inline-flex h-10 items-center justify-center rounded-lg bg-[#1c1e22] px-4 text-xs font-medium text-[#d1d5db] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting || deleting}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#f2f3f5] px-5 text-xs font-semibold text-[#0c0d0f] transition hover:bg-white active:scale-[0.98] disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{isEdit ? '保存修改' : '加入书架'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
