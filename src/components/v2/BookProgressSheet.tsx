'use client';

import { useState, type FormEvent } from 'react';
import type { BookItem } from '@/types/compound';
import { updateBook } from '@/lib/v2/client';
import { clampBookPage } from '@/lib/v2/output';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { Button, Sheet } from './ui';

export function BookProgressSheet({
  book,
  onClose,
  onSaved,
  onError,
}: {
  book: BookItem | null;
  onClose: () => void;
  onSaved: (book: BookItem, page: number) => void;
  onError: (msg: string) => void;
}) {
  if (!book) return null;
  return (
    <BookProgressSheetInner
      key={`${book.id}:${book.current_page}`}
      book={book}
      onClose={onClose}
      onSaved={onSaved}
      onError={onError}
    />
  );
}

function BookProgressSheetInner({
  book,
  onClose,
  onSaved,
  onError,
}: {
  book: BookItem;
  onClose: () => void;
  onSaved: (book: BookItem, page: number) => void;
  onError: (msg: string) => void;
}) {
  const [pageInput, setPageInput] = useState(String(book.current_page));
  const [busy, setBusy] = useState(false);
  const submitLock = useSubmitLock();

  async function submitPage(nextPage: number) {
    if (busy || !submitLock.tryLock()) return;
    const clamped = clampBookPage(nextPage, book.total_pages);
    setBusy(true);
    try {
      const res = await updateBook({ id: book.id, current_page: clamped });
      if (!res.ok) {
        onError(`更新进度失败：${res.error}`);
        return;
      }
      onSaved(res.data.book, res.data.book.current_page);
      onClose();
    } finally {
      setBusy(false);
      submitLock.release();
    }
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = Number(pageInput);
    if (!Number.isFinite(parsed)) return;
    void submitPage(parsed);
  }

  return (
    <Sheet open onClose={onClose} title="更新阅读进度">
      <form onSubmit={handleFormSubmit} className="space-y-5 pt-2">
        <div>
          <p className="v2-serif-title text-[17px] text-v2-ink">《{book.title}》</p>
          <p className="v2-num mt-1 text-[13px] text-v2-ink-3">
            当前第 {book.current_page} / {book.total_pages} 页
          </p>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {([1, 5, 10] as const).map((delta) => (
            <Button
              key={delta}
              variant="secondary"
              disabled={busy}
              onClick={() => void submitPage(book.current_page + delta)}
              className="v2-num"
            >
              +{delta} 页
            </Button>
          ))}
        </div>

        <label className="block">
          <span className="text-[13px] font-semibold text-v2-ink-3">直接输入页码</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={book.total_pages}
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            aria-label="当前页码"
            className="v2-num mt-2 h-11 w-full rounded-[12px] border border-v2-line-strong bg-v2-well px-3.5 text-v2-ink outline-none focus:border-v2-accent"
          />
        </label>

        <Button type="submit" size="lg" block loading={busy}>
          保存
        </Button>
      </form>
    </Sheet>
  );
}
