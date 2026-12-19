'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  BookPlus,
  ReceiptText,
  RefreshCw,
  Timer,
  Zap,
} from 'lucide-react';
import type {
  ApiErrorResponse,
  BookItem,
  ReadingInboxItem,
  TabCommonProps,
} from '@/types/compound';
import { BookFormModal } from '@/components/reading/BookFormModal';
import { BookshelfSection } from '@/components/reading/BookshelfSection';
import { InsightInbox } from '@/components/reading/InsightInbox';
import { MentalModelsWall } from '@/components/reading/MentalModelsWall';
import {
  sortBookshelf,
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
  const [inbox, setInbox] = useState<ReadingInboxItem[]>([]);
  const [processedInboxCount, setProcessedInboxCount] = useState(0);
  const [models, setModels] = useState<MentalModelCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      {/* 1. 顶部极速操作区：主角按钮（闪记 / 添书 / 结账） + 轻量化专注计时入口 */}
      {/* ================================================================== */}
      <section
        aria-label="阅读与思维极速操作区"
        className="surface-card rounded-2xl border border-zinc-800/85 p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          {/* Left Identity */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/12 text-amber-400">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-zinc-100 sm:text-lg">
                阅读与思维资产库
              </h1>
              <p className="text-xs text-zinc-400">
                2 秒推进书架进度 · 10 秒捕获金句推文 · 沉淀可复用思维模型
              </p>
            </div>
          </div>

          {/* Right Lightweight Optional Focus Timer & Refresh (Does NOT Steal Visual Focus) */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onStartFocus('reading', 25)}
              title="可选：开启 25 分钟深度阅读计时器"
              className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-zinc-800/90 bg-zinc-950/80 px-2.5 text-[11px] font-medium text-zinc-400 transition hover:border-amber-500/30 hover:text-amber-300"
            >
              <Timer className="h-3.5 w-3.5 text-amber-400/80" />
              <span>专注阅读计时</span>
              <span className="hidden font-mono text-[10px] tabular-nums text-zinc-500 sm:inline">
                · {focusedMinutes}/{targetMinutes}m
              </span>
            </button>

            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleManualRefresh()}
              aria-label="刷新阅读与思维数据"
              title="刷新数据"
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-800/90 bg-zinc-950/80 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        </div>

        {/* Hero Action Buttons (Single Primary Focal CTA + Clean Monochrome Secondaries) */}
        <div className="mt-4 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
          <button
            type="button"
            onClick={handleJumpToQuickInbox}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.98] sm:h-10"
          >
            <Zap className="h-3.5 w-3.5 fill-zinc-950" />
            <span>+ 10 秒闪记</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setBookModalState({ open: true, editingBook: null })
            }
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-4 text-xs font-semibold text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800 active:scale-[0.98] sm:h-10"
          >
            <BookPlus className="h-3.5 w-3.5 text-amber-400" />
            <span>+ 添加在读书</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenCheckout('reading')}
            className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-4 text-xs font-semibold text-zinc-200 transition hover:border-zinc-700 hover:bg-zinc-800 active:scale-[0.98] sm:h-10"
          >
            <ReceiptText className="h-3.5 w-3.5 text-emerald-400" />
            <span>阅读/推文结账</span>
          </button>

          {/* Subtle Inline Asset Summary on Desktop */}
          <div className="mt-1 flex items-center justify-between gap-3 border-t border-zinc-800/70 pt-2.5 text-[11px] text-zinc-500 sm:ml-auto sm:mt-0 sm:border-t-0 sm:pt-0">
            <span className="font-mono tabular-nums">
              在读 <strong className="text-zinc-200">{readingBooks.length}</strong> 本
            </span>
            <span className="text-zinc-800">·</span>
            <span className="font-mono tabular-nums">
              待挖闪记 <strong className="text-zinc-200">{inbox.length}</strong> 条
            </span>
            <span className="text-zinc-800">·</span>
            <span className="font-mono tabular-nums">
              思维模型 <strong className="text-emerald-300">{models.length}</strong> 枚
            </span>
          </div>
        </div>
      </section>

      {/* Warning / Error Banner */}
      {(warning || error) && (
        <div
          className={`flex items-start gap-2.5 rounded-2xl border px-4 py-3 text-xs leading-relaxed ${
            error
              ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
          }`}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <p>{error ?? warning}</p>
          </div>
          {error && (
            <button
              type="button"
              onClick={() => void fetchOverview()}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/25"
            >
              <RefreshCw className="h-3 w-3" />
              <span>重试</span>
            </button>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* 2. 在读书架（2 秒拖动打卡 +20 XP / 完读 +50 XP）                      */}
      {/* ================================================================== */}
      <BookshelfSection
        books={books}
        loading={loading}
        onAddBook={() => setBookModalState({ open: true, editingBook: null })}
        onEditBook={(book) =>
          setBookModalState({ open: true, editingBook: book })
        }
        onBookUpdated={handleBookUpdated}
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
          onClose={() =>
            setBookModalState({ open: false, editingBook: null })
          }
          onSaved={handleBookModalSaved}
          onDeleted={handleBookModalDeleted}
          onUnauthorized={handleUnauthorized}
        />
      )}
    </div>
  );
}
