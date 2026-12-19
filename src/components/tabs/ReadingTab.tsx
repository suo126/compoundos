'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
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
        className="surface-card rounded-xl p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          {/* Left Identity */}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: '#d99b43' }}
                aria-hidden="true"
              />
              <h1 className="text-lg font-semibold tracking-tight text-[#f2f3f5]">
                阅读与思维
              </h1>
            </div>
            <p className="mt-1 text-xs text-[#8a8f98]">
              2 秒推进书架进度 · 10 秒捕获金句推文 · 沉淀可复用思维模型
            </p>
          </div>

          {/* Right Lightweight Optional Focus Timer & Refresh */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onStartFocus('reading', 25)}
              title="可选：开启 25 分钟深度阅读计时器"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1c1e22] px-2.5 text-xs font-medium text-[#a1a6b0] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
            >
              <Timer className="h-3.5 w-3.5 text-[#8a8f98]" />
              <span>专注计时</span>
              <span className="hidden text-[11px] tabular-nums text-[#6c727f] sm:inline">
                · {focusedMinutes}/{targetMinutes}m
              </span>
            </button>

            <button
              type="button"
              disabled={refreshing}
              onClick={() => void handleManualRefresh()}
              aria-label="刷新阅读与思维数据"
              title="刷新数据"
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1c1e22] text-[#8a8f98] transition hover:bg-[#252830] hover:text-[#f2f3f5] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        </div>

        {/* Hero Action Buttons */}
        <div className="mt-5 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-2.5">
          <button
            type="button"
            onClick={handleJumpToQuickInbox}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#f2f3f5] px-4 text-xs font-semibold text-[#0c0d0f] transition hover:bg-white active:scale-[0.98]"
          >
            <Zap className="h-3.5 w-3.5 fill-[#0c0d0f]" />
            <span>+ 10 秒闪记</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setBookModalState({ open: true, editingBook: null })
            }
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#1c1e22] px-3.5 text-xs font-medium text-[#d1d5db] transition hover:bg-[#252830] hover:text-[#f2f3f5] active:scale-[0.98]"
          >
            <BookPlus className="h-3.5 w-3.5 text-[#8a8f98]" />
            <span>+ 添加在读书</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenCheckout('reading')}
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#1c1e22] px-3.5 text-xs font-medium text-[#d1d5db] transition hover:bg-[#252830] hover:text-[#f2f3f5] active:scale-[0.98]"
          >
            <ReceiptText className="h-3.5 w-3.5 text-[#8a8f98]" />
            <span>阅读 / 推文结账</span>
          </button>

          {/* Subtle Inline Asset Summary */}
          <div className="mt-1 flex items-center justify-between gap-3 border-t border-white/[0.06] pt-2.5 text-xs text-[#6c727f] sm:ml-auto sm:mt-0 sm:border-t-0 sm:pt-0">
            <span className="tabular-nums">
              在读 <strong className="font-semibold text-[#f2f3f5]">{readingBooks.length}</strong> 本
            </span>
            <span className="text-white/15">·</span>
            <span className="tabular-nums">
              待挖闪记 <strong className="font-semibold text-[#f2f3f5]">{inbox.length}</strong> 条
            </span>
            <span className="text-white/15">·</span>
            <span className="tabular-nums">
              思维模型 <strong className="font-semibold text-[#d99b43]">{models.length}</strong> 枚
            </span>
          </div>
        </div>
      </section>

      {/* Warning / Error Banner */}
      {(warning || error) && (
        <div
          className={`flex items-start gap-2.5 rounded-xl px-4 py-3 text-xs leading-relaxed ${
            error
              ? 'bg-[#d97777]/12 text-[#e29797]'
              : 'bg-[#d99b43]/12 text-[#d99b43]'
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
              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[#d97777]/20 px-2.5 py-1 text-[11px] font-medium text-[#f2f3f5] transition hover:bg-[#d97777]/30"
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
