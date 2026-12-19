'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookPlus,
  Check,
  ClipboardPaste,
  Layers,
  RefreshCw,
  Sparkles,
  Timer,
  Zap,
} from 'lucide-react';
import { buildInterrogationPrompt } from '@/lib/prompts';
import type {
  ApiErrorResponse,
  BookItem,
  CheckoutResponse,
  ReadingInboxItem,
  TabCommonProps,
} from '@/types/compound';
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

  function handleJumpToQuickInbox() {
    inboxSectionRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
    window.setTimeout(() => {
      composerTextareaRef.current?.focus();
    }, 220);
  }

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
      {/* 1. Open Editorial Header: Reading Progress First (Readwise × Booko)*/}
      {/* ================================================================== */}
      <header
        aria-label="阅读与思维极速操作区"
        className="border-b border-white/[0.08] pb-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          {/* Left Identity */}
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-[#38bdf8]"
                aria-hidden="true"
              />
              <h1 className="text-2xl font-semibold tracking-tight text-[#f2f3f5] sm:text-[26px]">
                阅读与思维
              </h1>
            </div>
            <p className="mt-1 text-xs text-[#9aa0ad]">
              章节与核心收获优先 · 随手闪记金句 · Gemini 拷问沉淀思维模型
            </p>
          </div>

          {/* Right Explicit 25m Timer & Refresh */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onStartFocus('reading', 25)}
              title="开启 25 分钟深度阅读番茄钟"
              className="btn-secondary inline-flex h-10 items-center gap-1.5 px-3 text-xs font-medium transition sm:h-8 sm:px-2.5"
            >
              <Timer className="h-3.5 w-3.5 text-[#e5b15c]" />
              <span>专注 25m</span>
              <span className="hidden font-mono text-[11px] tabular-nums text-[#8e95a2] sm:inline">
                · {focusedMinutes}/{targetMinutes}m
              </span>
            </button>

            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleManualRefresh()}
              aria-label="刷新阅读与思维数据"
              title="刷新书架、闪记箱与思维模型"
              className="btn-tertiary inline-flex h-10 items-center justify-center gap-1.5 px-2.5 text-xs font-medium transition disabled:opacity-50 sm:h-8"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">刷新</span>
            </button>
          </div>
        </div>

        {/* Strict 3-Tier Action Hierarchy: Primary -> Secondary -> Tertiary */}
        <div className="mt-4 flex flex-col gap-2 sm:mt-5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2.5">
          <button
            type="button"
            onClick={() =>
              setBookModalState({ open: true, editingBook: null })
            }
            className="btn-primary inline-flex h-10 w-full items-center justify-center gap-1.5 px-4 text-xs font-semibold transition active:scale-[0.98] sm:h-9 sm:w-auto"
          >
            <BookPlus className="h-3.5 w-3.5 shrink-0" />
            <span>+ 添书 / 记进度</span>
          </button>

          <div className="flex items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={handleJumpToQuickInbox}
              className="btn-secondary inline-flex h-10 flex-1 items-center justify-center gap-1.5 px-3.5 text-xs font-medium transition active:scale-[0.98] sm:h-9 sm:flex-none"
            >
              <Zap className="h-3.5 w-3.5 shrink-0 text-[#e5b15c]" />
              <span>闪记金句</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenCheckout('thinking')}
              title="粘贴 Gemini 拆解 JSON，将阅读或推文洞察沉淀为思维模型卡片"
              className="btn-tertiary inline-flex h-10 flex-1 items-center justify-center gap-1.5 px-3 text-xs font-medium transition active:scale-[0.98] sm:h-9 sm:flex-none"
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span>沉淀思维模型</span>
            </button>
          </div>

          {/* Subtle Inline Asset Summary */}
          <div className="mt-1 flex items-center justify-between gap-3 border-t border-white/[0.07] pt-2.5 text-xs text-[#8e95a2] sm:ml-auto sm:mt-0 sm:border-t-0 sm:pt-0">
            <span className="tabular-nums">
              在读 <strong className="font-semibold text-[#f2f3f5]">{readingBooks.length}</strong> 本
            </span>
            <span className="text-white/20">·</span>
            <span className="tabular-nums">
              待挖闪记 <strong className="font-semibold text-[#f2f3f5]">{inbox.length}</strong> 条
            </span>
            <span className="text-white/20">·</span>
            <span className="tabular-nums">
              思维模型 <strong className="font-semibold text-[#e5b15c]">{distilledModelsCount}</strong> 枚
            </span>
          </div>
        </div>

        {/* Forced-Output Loop Ribbon: Copy Gemini Interrogation Prompt -> Paste JSON & Sync */}
        <div className="mt-4 flex flex-col gap-2.5 rounded-xl border border-white/[0.08] bg-[#141518] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#f2f3f5]">
              强制输出闭环 · 读完一章就找 Gemini 拷问
            </p>
            <p className="mt-0.5 text-[11px] text-[#8e95a2]">
              章节机制拷问 + 反例边界 + 7 天应用 → 粘贴 JSON 一键同步 Notion · Sheets · Docs
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyReadingInterrogationPrompt()}
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition active:scale-[0.98] sm:h-8 ${
                copiedPrompt
                  ? 'border border-[#34d399]/40 bg-[#34d399]/14 text-[#6ee7b7]'
                  : 'border border-[#d99b43]/40 bg-[#d99b43]/14 text-[#f7dca8] hover:bg-[#d99b43]/22'
              }`}
            >
              {copiedPrompt ? (
                <Check className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#e5b15c]" />
              )}
              <span>
                {copiedPrompt ? '已复制拷问提示词' : '复制 Gemini 拷问提示词'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenCheckout('reading')}
              className="btn-secondary inline-flex h-9 items-center justify-center gap-1.5 px-3 text-xs font-medium transition active:scale-[0.98] sm:h-8"
            >
              <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-[#9aa0ad]" />
              <span>粘贴 JSON 入库并同步</span>
            </button>
          </div>
        </div>
      </header>

      {/* Warning / Error Banner */}
      {(warning || error) && (
        <div
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-relaxed ${
            error
              ? 'border-[#f87171]/25 bg-[#f87171]/[0.08] text-[#fca5a5]'
              : 'border-white/[0.09] bg-[#141518] text-[#bcc2ce]'
          }`}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e5b15c]" />
          <div className="min-w-0 flex-1">
            <p>{error ?? warning}</p>
          </div>
          {error && (
            <button
              type="button"
              onClick={() => void fetchOverview()}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#f87171]/25 bg-[#f87171]/15 px-2.5 py-1 text-[11px] font-medium text-[#f2f3f5] transition hover:bg-[#f87171]/25"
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
