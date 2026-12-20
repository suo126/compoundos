'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookPlus,
  Check,
  ClipboardPaste,
  RefreshCw,
  Sparkles,
  Timer,
} from 'lucide-react';
import { buildInterrogationPrompt } from '@/lib/prompts';
import type {
  ApiErrorResponse,
  BookItem,
  CheckoutResponse,
  ReadingInboxItem,
  TabCommonProps,
} from '@/types/compound';
import { PillarEmblemSvg } from '@/components/TactileIcons';
import { copyTextToClipboard } from '@/components/ui-meta';
import { BookFormModal } from '@/components/reading/BookFormModal';
import { BookshelfSection } from '@/components/reading/BookshelfSection';
import { InsightInbox } from '@/components/reading/InsightInbox';
import { MentalModelsWall } from '@/components/reading/MentalModelsWall';
import {
  isQuickReadingLogCard,
  loadLocalBookChapters,
  mergeBookChapterMaps,
  normalizeBookKey,
  sortBookshelf,
  type BookChapterSnapshot,
  type CreateReadingInboxExtendedResponse,
  type MentalModelCard,
  type PatchBookExtendedResponse,
  type ReadingOverviewResponse,
} from '@/components/reading/types';

export function ReadingTab({
  dashboard,
  onRefresh,
  onStartFocus,
  onOpenCheckout,
  onToast,
}: TabCommonProps) {
  const [books, setBooks] = useState<BookItem[]>([]);
  const [bookChapters, setBookChapters] = useState<
    Record<string, BookChapterSnapshot>
  >({});
  const [inbox, setInbox] = useState<ReadingInboxItem[]>([]);
  const [processedInboxCount, setProcessedInboxCount] = useState(0);
  const [models, setModels] = useState<MentalModelCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [bookModalState, setBookModalState] = useState<{
    open: boolean;
    editingBook: BookItem | null;
  }>({ open: false, editingBook: null });

  const inboxSectionRef = useRef<HTMLDivElement | null>(null);
  const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const handleUnauthorized = useCallback(() => {
    void onRefresh();
  }, [onRefresh]);

  const applyOverviewPayload = useCallback((data: ReadingOverviewResponse) => {
    setBooks(sortBookshelf(data.books ?? []));
    setBookChapters(
      mergeBookChapterMaps(data.book_chapters, loadLocalBookChapters()),
    );
    setInbox(data.inbox ?? []);
    setProcessedInboxCount(data.processed_inbox_count ?? 0);
    setModels(data.models ?? []);
    setWarning(data.warning ?? null);
    setError(null);
  }, []);

  const fetchOverview = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!options?.silent) {
        setRefreshing(true);
      }
      try {
        const res = await fetch('/api/reading/overview', { cache: 'no-store' });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }

        const data = (await res.json().catch(() => null)) as
          | ReadingOverviewResponse
          | ApiErrorResponse
          | null;

        if (!res.ok || !data || !data.ok) {
          setError(
            data && !data.ok && data.error
              ? data.error
              : `阅读与思维数据加载失败（HTTP ${res.status}）`,
          );
          return;
        }

        applyOverviewPayload(data);
      } catch {
        setError('无法连接到阅读与思维服务，请检查网络后重试');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [applyOverviewPayload, handleUnauthorized],
  );

  // 当外部（例如结账弹窗）新增了 reading/thinking 战利品时，自动静默刷新陈列墙
  const readingThinkingLootSignature = useMemo(() => {
    if (!dashboard?.today_loot) return '';
    return dashboard.today_loot
      .filter((item) => item.pillar === 'reading' || item.pillar === 'thinking')
      .map((item) => item.id)
      .join(',');
  }, [dashboard]);

  // 首次挂载 & 外部结账新增 reading/thinking 战利品时异步拉取 overview
  useEffect(() => {
    let cancelled = false;

    async function loadOverview() {
      try {
        const res = await fetch('/api/reading/overview', { cache: 'no-store' });
        if (cancelled) return;
        if (res.status === 401) {
          handleUnauthorized();
          setLoading(false);
          return;
        }

        const data = (await res.json().catch(() => null)) as
          | ReadingOverviewResponse
          | ApiErrorResponse
          | null;

        if (cancelled) return;

        if (!res.ok || !data || !data.ok) {
          setError(
            data && !data.ok && data.error
              ? data.error
              : `阅读与思维数据加载失败（HTTP ${res.status}）`,
          );
          return;
        }

        applyOverviewPayload(data);
      } catch {
        if (!cancelled) {
          setError('无法连接到阅读与思维服务，请检查网络后重试');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void loadOverview();
    return () => {
      cancelled = true;
    };
  }, [applyOverviewPayload, handleUnauthorized, readingThinkingLootSignature]);

  const readingBooks = useMemo(
    () => books.filter((b) => b.status === 'reading'),
    [books],
  );
  const distilledModelsCount = useMemo(
    () => models.filter((m) => !isQuickReadingLogCard(m)).length,
    [models],
  );

  const progress = dashboard?.pillars.reading;
  const focusedMinutes = progress?.focused_minutes ?? 0;
  const targetMinutes = progress?.target_minutes ?? 60;

  function handleBookUpdated(res: PatchBookExtendedResponse) {
    setBooks((prev) =>
      sortBookshelf(
        prev.map((item) => (item.id === res.book.id ? res.book : item)),
      ),
    );
    if (res.xp_earned && res.xp_earned > 0) {
      void onRefresh();
    }
  }

  function handleBookModalSaved(
    savedBook: BookItem,
    mode: 'create' | 'edit',
    xpEarned?: number,
    justFinished?: boolean,
  ) {
    setBooks((prev) => {
      const exists = prev.some((b) => b.id === savedBook.id);
      const next = exists
        ? prev.map((b) => (b.id === savedBook.id ? savedBook : b))
        : [savedBook, ...prev];
      return sortBookshelf(next);
    });

    if (mode === 'create') {
      onToast(`已将《${savedBook.title}》加入书架`);
    } else if (justFinished) {
      onToast(`恭喜完读《${savedBook.title}》！已归入已读书架`, xpEarned);
    } else if (xpEarned && xpEarned > 0) {
      onToast(`已更新《${savedBook.title}》进度`, xpEarned);
    } else {
      onToast(`已更新《${savedBook.title}》书籍信息`);
    }

    if (xpEarned && xpEarned > 0) {
      void onRefresh();
    }
  }

  function handleChapterLogged(
    snapshot: BookChapterSnapshot,
    res: CheckoutResponse,
  ) {
    const key = normalizeBookKey(snapshot.book_title);
    if (key) {
      setBookChapters((prev) => ({ ...prev, [key]: snapshot }));
    }
    if (res.xp_earned > 0) {
      void onRefresh();
    }
    void fetchOverview({ silent: true });
  }

  async function handleCopyReadingInterrogationPrompt(
    targetBook?: BookItem | null,
    targetChapter?: string | null,
  ) {
    const book = targetBook ?? readingBooks[0] ?? null;
    const chapter =
      targetChapter ??
      (book ? bookChapters[normalizeBookKey(book.title)]?.chapter : null);
    const prompt = buildInterrogationPrompt('reading', {
      sourceName: book?.title,
      chapter,
    });
    const ok = await copyTextToClipboard(prompt);
    if (ok) {
      setCopiedPrompt(true);
      onToast(
        book
          ? `已复制《${book.title}》${chapter ? `· ${chapter} ` : ''}Gemini 拷问提示词，拷问后发送「结账」粘贴入库`
          : '已复制「阅读章节拷问」Gemini 提示词，拷问后发送「结账」粘贴入库',
      );
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    }
  }

  function handleBookModalDeleted(bookId: string) {
    setBooks((prev) => prev.filter((b) => b.id !== bookId));
    onToast('已从书架移除该书籍');
  }

  function handleInboxCreated(res: CreateReadingInboxExtendedResponse) {
    setInbox((prev) => [res.item, ...prev]);
    void onRefresh();
  }

  function handleInboxArchived(archivedIds: string[]) {
    const idSet = new Set(archivedIds);
    setInbox((prev) => prev.filter((item) => !idSet.has(item.id)));
    setProcessedInboxCount((c) => c + archivedIds.length);
  }

  function handleInboxDeleted(deletedId: string) {
    setInbox((prev) => prev.filter((item) => item.id !== deletedId));
  }

  async function handleManualRefresh() {
    await Promise.all([fetchOverview(), Promise.resolve(onRefresh())]);
    onToast('已同步书架、闪记箱与思维模型墙');
  }

  return (
    <div className="min-w-0 space-y-6">
      {/* ================================================================== */}
      {/* 1. Compact Tactile Header (Tactile Dopamine Studio)                */}
      {/* ================================================================== */}
      <header
        aria-label="阅读与思维极速操作区"
        className="flex flex-col gap-4 border-b border-white/[0.09] pb-5 lg:flex-row lg:items-center lg:justify-between"
      >
        {/* Left Identity + Inline Counters */}
        <div className="flex min-w-0 items-center gap-3">
          <PillarEmblemSvg pillar="reading" className="h-11 w-11" />
          <div className="min-w-0">
            <h1 className="text-xl font-bold tracking-tight text-[#f7f8fc] sm:text-2xl">
              阅读与思维
            </h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#98a2be]">
              <span className="tabular-nums">
                在读{' '}
                <strong className="font-semibold text-[#f7f8fc]">
                  {readingBooks.length}
                </strong>{' '}
                本
              </span>
              <span className="text-white/25" aria-hidden="true">
                ·
              </span>
              <span className="tabular-nums">
                待挖闪记{' '}
                <strong className="font-semibold text-[#6eb8ff]">
                  {inbox.length}
                </strong>{' '}
                条
              </span>
              <span className="text-white/25" aria-hidden="true">
                ·
              </span>
              <span className="tabular-nums">
                思维模型{' '}
                <strong className="font-semibold text-[#ffd275]">
                  {distilledModelsCount}
                </strong>{' '}
                枚
              </span>
            </div>
          </div>
        </div>

        {/* Right Tactile Keycap Action Strip */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setBookModalState({ open: true, editingBook: null })
            }
            className="btn-primary inline-flex min-h-[40px] shrink-0 whitespace-nowrap items-center justify-center gap-1.5 px-3.5 text-xs sm:min-h-0 sm:h-9"
          >
            <BookPlus className="h-3.5 w-3.5 shrink-0" />
            <span>+ 添书 / 记进度</span>
          </button>

          <button
            type="button"
            onClick={() => onStartFocus('reading', 25)}
            title={`开启 25 分钟深度阅读番茄钟（今日已专注 ${focusedMinutes}/${targetMinutes}m）`}
            className="btn-secondary inline-flex min-h-[40px] shrink-0 whitespace-nowrap items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-9"
          >
            <Timer className="h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
            <span>专注 25m</span>
            <span className="hidden font-mono text-[11px] font-medium tabular-nums text-[#98a2be] xl:inline">
              · {focusedMinutes}/{targetMinutes}m
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyReadingInterrogationPrompt()}
            title="复制本章 Gemini 拷问提示词，拷问后发送「结账」粘贴入库"
            className={`inline-flex min-h-[40px] shrink-0 whitespace-nowrap items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-9 ${
              copiedPrompt ? 'btn-mint' : 'btn-secondary'
            }`}
          >
            {copiedPrompt ? (
              <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.5]" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
            )}
            <span>{copiedPrompt ? '已复制拷问' : '复制 Gemini 拷问'}</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenCheckout('reading')}
            title="粘贴 Gemini 结账 JSON 一键入库并同步 Notion · Sheets · Docs"
            className="btn-secondary inline-flex min-h-[40px] shrink-0 whitespace-nowrap items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-9"
          >
            <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-[#4da6ff]" />
            <span>粘贴 JSON</span>
          </button>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleManualRefresh()}
            aria-label="刷新阅读与思维数据"
            title="刷新书架、闪记箱与思维模型"
            className="btn-tertiary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 px-2.5 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-9"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
            />
            <span className="hidden sm:inline">刷新</span>
          </button>
        </div>
      </header>

      {/* Warning / Error Banner */}
      {(warning || error) && (
        <div
          className={`tactile-card flex items-start gap-2.5 rounded-2xl px-4 py-3 text-xs leading-relaxed ${
            error
              ? 'border-[#ff5c5c]/40 bg-[#2c171d] text-[#ffc2c2]'
              : 'border-[#ffb627]/30 text-[#c4cbe0]'
          }`}
        >
          <AlertTriangle
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              error ? 'text-[#ff5c5c]' : 'text-[#ffb627]'
            }`}
          />
          <div className="min-w-0 flex-1">
            <p>{error ?? warning}</p>
          </div>
          {error && (
            <button
              type="button"
              onClick={() => void fetchOverview()}
              className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-7"
            >
              <RefreshCw className="h-3 w-3" />
              <span>重试</span>
            </button>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* 2. 在读书架（章节与核心收获优先，页码选填）                              */}
      {/* ================================================================== */}
      <BookshelfSection
        books={books}
        bookChapters={bookChapters}
        loading={loading}
        onAddBook={() => setBookModalState({ open: true, editingBook: null })}
        onEditBook={(book) =>
          setBookModalState({ open: true, editingBook: book })
        }
        onBookUpdated={handleBookUpdated}
        onChapterLogged={handleChapterLogged}
        onCopyChapterPrompt={(book, chapter) =>
          void handleCopyReadingInterrogationPrompt(book, chapter)
        }
        onUnauthorized={handleUnauthorized}
        onToast={onToast}
      />

      {/* ================================================================== */}
      {/* 3. 10 秒金句与推文闪记箱（常驻输入框 + 多选打包发给 Gemini）           */}
      {/* ================================================================== */}
      <div ref={inboxSectionRef}>
        <InsightInbox
          items={inbox}
          processedCount={processedInboxCount}
          readingBooks={readingBooks}
          loading={loading}
          composerTextareaRef={composerTextareaRef}
          onItemCreated={handleInboxCreated}
          onItemsArchived={handleInboxArchived}
          onItemDeleted={handleInboxDeleted}
          onUnauthorized={handleUnauthorized}
          onToast={onToast}
        />
      </div>

      {/* ================================================================== */}
      {/* 4. 思维模型陈列墙（双列/三列高质感知识资产卡片墙）                      */}
      {/* ================================================================== */}
      <MentalModelsWall
        models={models}
        loading={loading}
        onOpenCheckout={(pillar) => onOpenCheckout(pillar)}
      />

      {/* Create / Edit Book Modal */}
      {bookModalState.open && (
        <BookFormModal
          key={bookModalState.editingBook?.id ?? 'new-book'}
          open={bookModalState.open}
          editingBook={bookModalState.editingBook}
          initialChapter={
            bookModalState.editingBook
              ? bookChapters[normalizeBookKey(bookModalState.editingBook.title)]
                  ?.chapter
              : null
          }
          onClose={() =>
            setBookModalState({ open: false, editingBook: null })
          }
          onSaved={handleBookModalSaved}
          onChapterLogged={handleChapterLogged}
          onDeleted={handleBookModalDeleted}
          onUnauthorized={handleUnauthorized}
        />
      )}
    </div>
  );
}
