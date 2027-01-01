'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { BookItem, BookStatus, BookTocChapter } from '@/types/compound';
import { getBookIdStorageKey } from '@/lib/book-toc';
import { normalizeBookKey, resolveBookTocChapters } from '@/lib/reading-domain';
import { createBook, deleteBook, fetchBooks, updateBook } from '@/lib/v2/client';
import { clampBookPage } from '@/lib/v2/output';
import { V24_ASSETS } from '@/lib/v2/v24';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { useV2 } from '../context';
import { BookProgressSheet } from '../BookProgressSheet';
import { ClayIcon } from '../ClayIcon';
import { AssetIcon, HeroBanner } from '../V2Media';
import { Button, Chip, Sheet, Tag, cx } from '../ui';
import { BookTocSheet } from './BookTocSheet';
import { ReadingInboxSection } from './ReadingInboxSection';
import { MentalModelsSection } from './MentalModelsSection';
import { useV2BookTocStore } from './useV2BookTocStore';

type BooksSubTab = 'books' | 'inbox' | 'models';

const BOOKS_SUB_TABS: ReadonlyArray<{ id: BooksSubTab; label: string }> = [
  { id: 'books', label: '书单' },
  { id: 'inbox', label: '灵感箱' },
  { id: 'models', label: '模型墙' },
];

const STATUS_LABELS: Record<BookStatus, string> = {
  reading: '在读',
  wishlist: '想读',
  finished: '已读完',
};

const STATUS_ORDER: readonly BookStatus[] = ['reading', 'wishlist', 'finished'];

export function BooksSection() {
  const { navigate, setOutputPreset, toast } = useV2();
  const { bookTocMap, saveBookToc } = useV2BookTocStore();
  const [subTab, setSubTab] = useState<BooksSubTab>('books');
  const [books, setBooks] = useState<BookItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<BookStatus | 'all'>('all');
  const [progressBook, setProgressBook] = useState<BookItem | null>(null);
  const [tocBook, setTocBook] = useState<BookItem | null>(null);
  const [editingBook, setEditingBook] = useState<BookItem | 'new' | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetchBooks();
    if (res.ok) {
      setBooks(res.data.books);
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

  const counts = useMemo(() => {
    const m: Record<BookStatus, number> = { reading: 0, wishlist: 0, finished: 0 };
    for (const b of books) m[b.status] += 1;
    return m;
  }, [books]);

  const filtered = useMemo(
    () => (filter === 'all' ? books : books.filter((b) => b.status === filter)),
    [books, filter],
  );

  function askAi(b: BookItem) {
    const pct = Math.round(
      (clampBookPage(b.current_page, b.total_pages) / Math.max(1, b.total_pages)) * 100,
    );
    setOutputPreset({
      text: `《${b.title}》读到第 ${b.current_page}/${b.total_pages} 页（约 ${pct}%）。我用自己的话说说这段在讲什么：`,
      source: 'book',
      ref: b.title,
    });
    navigate('output');
  }

  function handleSaveToc(book: BookItem, chapters: BookTocChapter[]) {
    try {
      saveBookToc(
        getBookIdStorageKey(book.id),
        chapters,
        normalizeBookKey(book.title),
      );
    } catch {
      // 演示模式或本地存储异常时静默
    }
  }

  return (
    <div>
      {/* 书架子切换：书单 | 灵感箱 | 模型墙 */}
      <div
        role="tablist"
        aria-label="书架子分区"
        className="v2-scroll-x -mx-4 mb-5 flex items-center gap-2 px-4 after:block after:w-2 after:shrink-0 after:content-[''] sm:mx-0 sm:px-0 sm:after:hidden"
      >
        <ClayIcon name="book" size={20} className="shrink-0" />
        {BOOKS_SUB_TABS.map((t) => {
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSubTab(t.id)}
              className={cx(
                'v2-tactile-btn inline-flex h-11 shrink-0 items-center rounded-full px-4 text-[14px] font-medium',
                active
                  ? 'bg-v2-accent text-v2-on-accent shadow-[var(--v2-shadow-subtle)]'
                  : 'bg-v2-well text-v2-ink-2 hover:text-v2-ink',
              )}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <div key={subTab} className="v2-spring-in">
      {subTab === 'inbox' && <ReadingInboxSection />}
      {subTab === 'models' && <MentalModelsSection />}

      {subTab === 'books' &&
        (loading && books.length === 0 ? (
          <div aria-hidden className="space-y-3">
            <HeroBanner src={V24_ASSETS.heroReading} className="mb-5" />
            <div className="v2-skeleton h-10 w-48" />
            <div className="v2-skeleton h-16 w-full" />
            <div className="v2-skeleton h-16 w-full" />
          </div>
        ) : (
          <div>
            <HeroBanner src={V24_ASSETS.heroReading} className="mb-5" />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="v2-scroll-x flex min-w-0 max-w-full items-center gap-2 pr-4 sm:pr-0">
                {books.length > 0 && <AssetIcon src={V24_ASSETS.readShelf} size={24} />}
                <Chip selected={filter === 'all'} onClick={() => setFilter('all')}>
                  全部 <span className="v2-num text-[12px] opacity-70">{books.length}</span>
                </Chip>
                {STATUS_ORDER.map((st) => (
                  <Chip key={st} selected={filter === st} onClick={() => setFilter(filter === st ? 'all' : st)}>
                    {STATUS_LABELS[st]}
                    <span className="v2-num text-[12px] opacity-70">{counts[st]}</span>
                  </Chip>
                ))}
                <span aria-hidden="true" className="w-2 shrink-0 sm:hidden" />
              </div>
              <Button size="md" icon={<Plus className="h-4 w-4" />} onClick={() => setEditingBook('new')}>
                添加书
              </Button>
            </div>

            {error && (
              <div role="alert" className="mt-4 flex items-center justify-between rounded-[12px] bg-v2-warn-soft px-4 py-3 text-[14px] text-v2-warn">
                <span>书架加载失败：{error}</span>
                <button type="button" onClick={() => void load()} className="font-semibold underline underline-offset-4">
                  重试
                </button>
              </div>
            )}

            {books.length === 0 && !error ? (
              <div className="pt-12">
                <AssetIcon src={V24_ASSETS.readShelf} size={48} className="mb-3 rounded-[12px]" />
                <h2 className="text-[18px] font-semibold text-v2-ink">书架还是空的</h2>
                <p className="mt-2 text-[15px] text-v2-ink-2">记下正在读的书，进度和输出会连在一起。</p>
                <Button className="mt-6" icon={<Plus className="h-4 w-4" />} onClick={() => setEditingBook('new')}>
                  添加第一本书
                </Button>
              </div>
            ) : filtered.length === 0 ? (
              <p className="pt-10 text-[15px] text-v2-ink-2">这个分类下还没有书。</p>
            ) : (
              <ul className="mt-5 divide-y divide-v2-line border-t border-v2-line">
                {filtered.map((b) => {
                  const pct = Math.round(
                    (clampBookPage(b.current_page, b.total_pages) / Math.max(1, b.total_pages)) * 100,
                  );
                  const tocCount = resolveBookTocChapters(bookTocMap, b).length;
                  return (
                    <li key={b.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:gap-4">
                      <button
                        type="button"
                        onClick={() => setEditingBook(b)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <h3 className="v2-serif-title truncate text-[16px] text-v2-ink">{b.title}</h3>
                          {b.author && <span className="truncate text-[13px] text-v2-ink-3">{b.author}</span>}
                          {b.status === 'finished' && <Tag tone="forest">已读完</Tag>}
                          {b.status === 'wishlist' && <Tag>想读</Tag>}
                        </div>
                        <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-v2-well" aria-hidden>
                          <div
                            className={cx(
                              'v2-bar-elastic h-full rounded-full',
                              b.status === 'finished' ? 'bg-v2-forest' : 'bg-v2-terra',
                            )}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <p className="v2-num mt-1.5 text-[13px] text-v2-ink-3">
                          {b.current_page}/{b.total_pages} 页 · {pct}%
                          {b.category ? ` · ${b.category}` : ''}
                        </p>
                      </button>
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button
                          size="md"
                          variant="secondary"
                          className="px-4"
                          onClick={() => setProgressBook(b)}
                        >
                          +页
                        </Button>
                        <Button
                          size="md"
                          variant="secondary"
                          className="px-3.5"
                          onClick={() => setTocBook(b)}
                        >
                          目录
                          {tocCount > 0 && (
                            <span className="v2-num text-[12px] font-normal text-v2-ink-3">
                              {tocCount} 章
                            </span>
                          )}
                        </Button>
                        {b.status !== 'finished' && (
                          <Button
                            size="md"
                            variant="ghost"
                            className="px-3.5 text-v2-accent-ink"
                            onClick={() => askAi(b)}
                          >
                            问问 AI
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <BookProgressSheet
              book={progressBook}
              onClose={() => setProgressBook(null)}
              onSaved={(_updated, page) => {
                toast(`已更新到第 ${page} 页`, 'success');
                void load();
              }}
              onError={(msg) => toast(msg, 'error')}
            />

            <BookTocSheet
              book={tocBook}
              existingChapters={tocBook ? resolveBookTocChapters(bookTocMap, tocBook) : []}
              onClose={() => setTocBook(null)}
              onSave={handleSaveToc}
            />

            <BookEditSheet
              target={editingBook}
              onClose={() => setEditingBook(null)}
              onChanged={(msg) => {
                toast(msg, 'success');
                void load();
              }}
              onError={(msg) => toast(msg, 'error')}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

function BookEditSheet({
  target,
  onClose,
  onChanged,
  onError,
}: {
  target: BookItem | 'new' | null;
  onClose: () => void;
  onChanged: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  if (!target) return null;
  return (
    <BookEditSheetInner
      key={target === 'new' ? 'new' : `${target.id}:${target.updated_at}`}
      target={target}
      onClose={onClose}
      onChanged={onChanged}
      onError={onError}
    />
  );
}

function BookEditSheetInner({
  target,
  onClose,
  onChanged,
  onError,
}: {
  target: BookItem | 'new';
  onClose: () => void;
  onChanged: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const isNew = target === 'new';
  const existing = target !== 'new' ? target : null;

  const [title, setTitle] = useState(existing?.title ?? '');
  const [author, setAuthor] = useState(existing?.author ?? '');
  const [category, setCategory] = useState(existing?.category ?? '');
  const [totalPages, setTotalPages] = useState(String(existing?.total_pages ?? 300));
  const [currentPage, setCurrentPage] = useState(String(existing?.current_page ?? 0));
  const [status, setStatus] = useState<BookStatus>(existing?.status ?? 'reading');
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const submitLock = useSubmitLock();

  async function submit(e: FormEvent) {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle || busy || !submitLock.tryLock()) return;
    const total = Math.max(1, Math.round(Number(totalPages) || 100));
    const current = clampBookPage(Number(currentPage) || 0, total);
    setBusy('save');
    try {
      if (isNew) {
        const res = await createBook({
          title: cleanTitle,
          author: author.trim() || null,
          category: category.trim() || null,
          total_pages: total,
          current_page: current,
          status,
        });
        if (!res.ok) {
          onError(`添加失败：${res.error}`);
          return;
        }
        onClose();
        onChanged(`已添加《${res.data.book.title}》`);
        return;
      }
      if (!existing) return;
      const res = await updateBook({
        id: existing.id,
        title: cleanTitle,
        author: author.trim() || null,
        category: category.trim() || null,
        total_pages: total,
        current_page: current,
        status,
      });
      if (!res.ok) {
        onError(`保存失败：${res.error}`);
        return;
      }
      onClose();
      onChanged('书籍信息已保存');
    } finally {
      setBusy(null);
      submitLock.release();
    }
  }

  async function remove() {
    if (!existing || busy || !submitLock.tryLock()) return;
    setBusy('delete');
    try {
      const res = await deleteBook(existing.id);
      if (!res.ok) {
        onError(`删除失败：${res.error}`);
        return;
      }
      onClose();
      onChanged('已从书架移除');
    } finally {
      setBusy(null);
      submitLock.release();
    }
  }

  const inputCls =
    'mt-1.5 h-11 w-full rounded-[14px] border border-v2-line bg-v2-well px-3.5 text-v2-ink outline-none focus:border-v2-terra';

  return (
    <Sheet
      open
      onClose={onClose}
      title={isNew ? '添加书' : '编辑书籍'}
      footer={
        <div className="flex items-center gap-2">
          {!isNew &&
            (confirmDelete ? (
              <>
                <Button variant="danger" loading={busy === 'delete'} onClick={() => void remove()}>
                  确认删除
                </Button>
                <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                  算了
                </Button>
              </>
            ) : (
              <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)}>
                删除
              </Button>
            ))}
          <Button
            type="submit"
            form="v2-book-form"
            loading={busy === 'save'}
            disabled={!title.trim()}
            className="ml-auto min-w-[120px]"
          >
            保存
          </Button>
        </div>
      }
    >
      <form id="v2-book-form" onSubmit={(e) => void submit(e)} className="space-y-4 pt-1">
        <label className="block">
          <span className="text-[13px] font-semibold text-v2-ink-3">书名 *</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required className={inputCls} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-[13px] font-semibold text-v2-ink-3">作者</span>
            <input value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={120} className={inputCls} />
          </label>
          <label className="block">
            <span className="text-[13px] font-semibold text-v2-ink-3">分类</span>
            <input value={category} onChange={(e) => setCategory(e.target.value)} maxLength={60} className={inputCls} />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-[13px] font-semibold text-v2-ink-3">当前页</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={20000}
              value={currentPage}
              onChange={(e) => setCurrentPage(e.target.value)}
              className={`${inputCls} v2-num`}
            />
          </label>
          <label className="block">
            <span className="text-[13px] font-semibold text-v2-ink-3">总页数</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={20000}
              value={totalPages}
              onChange={(e) => setTotalPages(e.target.value)}
              className={`${inputCls} v2-num`}
            />
          </label>
        </div>
        <div>
          <span className="text-[13px] font-semibold text-v2-ink-3">状态</span>
          <div className="mt-2 flex flex-wrap gap-2">
            {STATUS_ORDER.map((st) => (
              <Chip key={st} selected={status === st} onClick={() => setStatus(st)}>
                {STATUS_LABELS[st]}
              </Chip>
            ))}
          </div>
        </div>
      </form>
    </Sheet>
  );
}
