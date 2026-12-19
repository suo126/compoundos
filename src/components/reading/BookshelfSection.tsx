'use client';

import { useRef, useState, type FormEvent } from 'react';
import {
  BookMarked,
  BookOpen,
  BookPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Loader2,
  NotebookPen,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type {
  ApiErrorResponse,
  BookItem,
  BookStatus,
  CheckoutResponse,
  SyncStatus,
} from '@/types/compound';
import { SyncStatusBadges } from '@/components/SyncStatusBadges';
import {
  BOOK_FINISHED_BONUS_XP,
  BOOK_PROGRESS_XP,
  BOOK_STATUS_META,
  computeBookProgressPercent,
  formatCompactTimestamp,
  normalizeBookKey,
  saveLocalBookChapter,
  suggestNextChapterLabel,
  type BookChapterSnapshot,
  type PatchBookExtendedResponse,
} from './types';

type InputUnitMode = 'page' | 'percent';
type ShelfFilter = 'reading' | 'wishlist' | 'finished' | 'all';

interface BookshelfSectionProps {
  books: BookItem[];
  bookChapters: Record<string, BookChapterSnapshot>;
  loading: boolean;
  onAddBook: () => void;
  onEditBook: (book: BookItem) => void;
  onBookUpdated: (res: PatchBookExtendedResponse) => void;
  onChapterLogged: (
    snapshot: BookChapterSnapshot,
    res: CheckoutResponse,
  ) => void;
  onCopyChapterPrompt?: (book: BookItem, chapter?: string | null) => void;
  onUnauthorized: () => void;
  onToast: (msg: string, xp?: number) => void;
}

// ============================================================================
// Touch-Friendly Directional-Lock Progress Slider (Optional Page Track)
// ============================================================================

interface BookProgressSliderProps {
  totalPages: number;
  savedPage: number;
  draftPage: number;
  unitMode: InputUnitMode;
  disabled?: boolean;
  onChangePage: (nextPage: number) => void;
}

function BookProgressSlider({
  totalPages,
  savedPage,
  draftPage,
  unitMode,
  disabled = false,
  onChangePage,
}: BookProgressSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const gestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    mode: 'pending' | 'scrubbing' | 'scrolling';
    moved: boolean;
  } | null>(null);

  const safeTotal = Math.max(1, totalPages);
  const savedPct = computeBookProgressPercent(savedPage, safeTotal);
  const draftPct = computeBookProgressPercent(draftPage, safeTotal);
  const deltaPages = draftPage - savedPage;
  const isComplete = draftPage >= safeTotal;

  function pageFromClientX(clientX: number): number {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return draftPage;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    if (unitMode === 'percent') {
      const snappedPct = Math.round(ratio * 100);
      if (snappedPct >= 100) return safeTotal;
      if (snappedPct <= 0) return 0;
      return Math.max(
        1,
        Math.min(safeTotal - 1, Math.round((snappedPct / 100) * safeTotal)),
      );
    }
    return Math.round(ratio * safeTotal);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const isTouch = e.pointerType === 'touch';
    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      mode: isTouch ? 'pending' : 'scrubbing',
      moved: false,
    };

    if (!isTouch) {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events
      }
      setDragging(true);
      onChangePage(pageFromClientX(e.clientX));
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId || disabled) return;

    const dx = Math.abs(e.clientX - g.startX);
    const dy = Math.abs(e.clientY - g.startY);

    if (g.mode === 'scrolling') return;

    if (g.mode === 'pending') {
      if (dy > 8 && dy > dx * 1.1) {
        g.mode = 'scrolling';
        g.moved = true;
        return;
      }
      if (dx > 6 && dx >= dy) {
        g.mode = 'scrubbing';
        g.moved = true;
        setDragging(true);
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        onChangePage(pageFromClientX(e.clientX));
      }
      return;
    }

    if (g.mode === 'scrubbing') {
      g.moved = true;
      onChangePage(pageFromClientX(e.clientX));
    }
  }

  function finishPointer(
    e: React.PointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;

    if (!cancelled && g.mode === 'pending' && !g.moved && !disabled) {
      onChangePage(pageFromClientX(e.clientX));
    }

    if (g.mode === 'scrubbing') {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
    }

    gestureRef.current = null;
    setDragging(false);
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (disabled) return;
    const step =
      unitMode === 'percent' ? Math.max(1, Math.round(safeTotal / 100)) : 1;
    const bigStep =
      unitMode === 'percent' ? Math.max(1, Math.round(safeTotal / 10)) : 10;

    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChangePage(Math.min(safeTotal, draftPage + step));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChangePage(Math.max(0, draftPage - step));
    } else if (e.key === 'PageUp') {
      e.preventDefault();
      onChangePage(Math.min(safeTotal, draftPage + bigStep));
    } else if (e.key === 'PageDown') {
      e.preventDefault();
      onChangePage(Math.max(0, draftPage - bigStep));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChangePage(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChangePage(safeTotal);
    }
  }

  const baseFillWidth = deltaPages > 0 ? savedPct : draftPct;
  const gainLeft = savedPct;
  const gainWidth = deltaPages > 0 ? Math.max(0, draftPct - savedPct) : 0;

  const bubbleAlignClass =
    draftPct <= 14
      ? 'left-0 translate-x-0'
      : draftPct >= 86
        ? 'right-0 left-auto translate-x-0'
        : 'left-1/2 -translate-x-1/2';

  return (
    <div className="relative px-2 py-0.5">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label="拖拽更新选填页码进度"
        aria-valuemin={0}
        aria-valuemax={safeTotal}
        aria-valuenow={draftPage}
        aria-valuetext={`${draftPct}%（第 ${draftPage} / ${safeTotal} 页）`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishPointer(e, false)}
        onPointerCancel={(e) => finishPointer(e, true)}
        onKeyDown={handleKeyDown}
        className="group relative flex h-9 w-full cursor-pointer touch-pan-y select-none items-center focus:outline-none"
      >
        <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
          <div
            className={`progress-fill absolute inset-y-0 left-0 rounded-full transition-[width] ${
              dragging ? 'duration-0' : 'duration-150'
            }`}
            style={{ width: `${baseFillWidth}%` }}
          />

          {gainWidth > 0 && (
            <div
              className={`absolute inset-y-0 rounded-r-full bg-[#f7dca8] transition-[width] ${
                dragging ? 'duration-0' : 'duration-150'
              }`}
              style={{
                left: `${gainLeft}%`,
                width: `${gainWidth}%`,
              }}
            />
          )}
        </div>

        <div
          className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 transition-transform ${
            dragging ? 'scale-110 duration-0' : 'duration-150 group-hover:scale-105'
          }`}
          style={{ left: `${draftPct}%` }}
        >
          {dragging && (
            <div
              className={`surface-elevated absolute -top-9 whitespace-nowrap rounded-lg px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#f2f3f5] ${bubbleAlignClass}`}
            >
              {draftPct}% · {draftPage}页
              {deltaPages > 0 ? ` (+${deltaPages})` : ''}
            </div>
          )}

          <div
            className={`flex h-4 w-4 items-center justify-center rounded-full border-2 shadow-[0_1px_4px_rgba(0,0,0,0.6)] ${
              isComplete
                ? 'border-[#34d399] bg-[#f2f3f5]'
                : 'border-[#e5b15c] bg-[#f2f3f5]'
            }`}
          />
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// Single Horizontal Book Card (Chapter & Key Takeaway First, Pages Optional)
// ============================================================================

interface BookRowCardProps {
  book: BookItem;
  chapterInfo: BookChapterSnapshot | null;
  onEdit: (book: BookItem) => void;
  onUpdated: (res: PatchBookExtendedResponse) => void;
  onChapterLogged: (
    snapshot: BookChapterSnapshot,
    res: CheckoutResponse,
  ) => void;
  onCopyChapterPrompt?: (book: BookItem, chapter?: string | null) => void;
  onUnauthorized: () => void;
  onToast: (msg: string, xp?: number) => void;
}

function BookRowCard({
  book,
  chapterInfo,
  onEdit,
  onUpdated,
  onChapterLogged,
  onCopyChapterPrompt,
  onUnauthorized,
  onToast,
}: BookRowCardProps) {
  // Primary: Chapter + Takeaway inline logger
  const [composerOpen, setComposerOpen] = useState(false);
  const [chapterInput, setChapterInput] = useState('');
  const [takeawayInput, setTakeawayInput] = useState('');
  const [optionalMinutesInput, setOptionalMinutesInput] = useState('');
  const [optionalPageInput, setOptionalPageInput] = useState('');
  const [submittingChapter, setSubmittingChapter] = useState(false);
  const [lastSyncStatus, setLastSyncStatus] = useState<SyncStatus | null>(null);
  const takeawayRef = useRef<HTMLTextAreaElement | null>(null);

  // Secondary: Optional Page Progress Controls
  const [showPageSlider, setShowPageSlider] = useState(false);
  const [draftPage, setDraftPage] = useState<number>(book.current_page);
  const [unitMode, setUnitMode] = useState<InputUnitMode>('page');
  const [savingPage, setSavingPage] = useState(false);

  const [trackedSavedPage, setTrackedSavedPage] = useState(book.current_page);
  const [trackedTotalPages, setTrackedTotalPages] = useState(book.total_pages);
  if (
    book.current_page !== trackedSavedPage ||
    book.total_pages !== trackedTotalPages
  ) {
    setTrackedSavedPage(book.current_page);
    setTrackedTotalPages(book.total_pages);
    setDraftPage(Math.min(book.total_pages, book.current_page));
  }

  const safeTotal = Math.max(1, book.total_pages);
  const draftPct = computeBookProgressPercent(draftPage, safeTotal);
  const deltaPages = draftPage - book.current_page;
  const hasPageChanges = draftPage !== book.current_page;
  const willFinish =
    deltaPages > 0 && draftPage >= safeTotal && book.status !== 'finished';
  const expectedPageXp =
    deltaPages > 0
      ? BOOK_PROGRESS_XP + (willFinish ? BOOK_FINISHED_BONUS_XP : 0)
      : 0;

  function openChapterComposer(prefillChapter: string) {
    setChapterInput(prefillChapter);
    setOptionalPageInput('');
    setComposerOpen(true);
    setLastSyncStatus(null);
    window.setTimeout(() => {
      takeawayRef.current?.focus();
    }, 60);
  }

  function handleQuickNextChapter() {
    const nextLabel = suggestNextChapterLabel(chapterInfo?.chapter);
    openChapterComposer(nextLabel);
  }

  function handleToggleTakeawayComposer() {
    if (composerOpen) {
      setComposerOpen(false);
      return;
    }
    const defaultChapter = chapterInfo?.chapter || '第 1 章';
    openChapterComposer(defaultChapter);
  }

  async function handleSaveChapterLog(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submittingChapter) return;

    const cleanChapter = chapterInput.trim();
    const cleanTakeaway = takeawayInput.trim();

    if (!cleanChapter && !cleanTakeaway) {
      onToast('请至少填写当前章节或 1–3 句核心收获');
      return;
    }

    const parsedMins = optionalMinutesInput.trim()
      ? Math.round(Number(optionalMinutesInput.trim()))
      : undefined;
    const validMinutes =
      typeof parsedMins === 'number' &&
      Number.isFinite(parsedMins) &&
      parsedMins > 0
        ? Math.min(600, parsedMins)
        : undefined;

    const parsedOptPage = optionalPageInput.trim()
      ? Math.round(Number(optionalPageInput.trim()))
      : undefined;
    const validOptPage =
      typeof parsedOptPage === 'number' &&
      Number.isFinite(parsedOptPage) &&
      parsedOptPage >= 0
        ? Math.min(safeTotal, parsedOptPage)
        : undefined;

    const resolvedChapter = cleanChapter || chapterInfo?.chapter || '阅读进度';
    const checkoutTitle = `《${book.title}》${resolvedChapter}`;
    const lootSummary = cleanTakeaway || `推进至 ${resolvedChapter}`;
    const tags = [
      '阅读进度',
      `book:${book.title}`,
      `chapter:${resolvedChapter}`,
      ...(book.category ? [book.category] : []),
    ];
    const extraNotes =
      validOptPage !== undefined
        ? `可选页码更新：第 ${validOptPage}/${safeTotal} 页`
        : book.current_page > 0
          ? `参考页码：第 ${book.current_page}/${safeTotal} 页`
          : undefined;

    setSubmittingChapter(true);
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'quick_loot',
          pillar: 'reading',
          title: checkoutTitle,
          loot_summary: lootSummary,
          duration_minutes: validMinutes,
          tags,
          notes: extraNotes,
        }),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | CheckoutResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error
            ? data.error
            : '保存本章收获失败，请稍后重试',
        );
        return;
      }

      // 若同时填了选填页码，静默更新 books.current_page（skip_activity_log 避免重复记账）
      if (validOptPage !== undefined && validOptPage !== book.current_page) {
        const patchRes = await fetch('/api/reading/books', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: book.id,
            current_page: validOptPage,
            skip_activity_log: true,
          }),
        });
        if (patchRes.ok) {
          const patchData = (await patchRes.json().catch(() => null)) as
            | PatchBookExtendedResponse
            | null;
          if (patchData?.ok) {
            onUpdated(patchData);
          }
        }
      }

      const snapshot: BookChapterSnapshot = {
        book_title: book.title,
        chapter: resolvedChapter,
        summary: lootSummary,
        updated_at: data.log.created_at || new Date().toISOString(),
        log_id: data.log.id,
      };
      saveLocalBookChapter(snapshot);
      setLastSyncStatus(data.sync_status);
      setTakeawayInput('');
      setOptionalMinutesInput('');
      setOptionalPageInput('');
      setComposerOpen(false);
      onChapterLogged(snapshot, data);
      onToast(`已记录《${book.title}》${resolvedChapter}`, data.xp_earned);
    } catch {
      onToast('网络异常，未能保存本章收获');
    } finally {
      setSubmittingChapter(false);
    }
  }

  function handleDirectValueChange(raw: string) {
    const trimmed = raw.trim();
    if (trimmed === '') {
      setDraftPage(0);
      return;
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num)) return;

    if (unitMode === 'percent') {
      const clampedPct = Math.max(0, Math.min(100, Math.round(num)));
      if (clampedPct >= 100) {
        setDraftPage(safeTotal);
      } else if (clampedPct <= 0) {
        setDraftPage(0);
      } else {
        setDraftPage(
          Math.max(
            1,
            Math.min(safeTotal - 1, Math.round((clampedPct / 100) * safeTotal)),
          ),
        );
      }
    } else {
      setDraftPage(Math.max(0, Math.min(safeTotal, Math.round(num))));
    }
  }

  function bumpProgress(amount: number) {
    if (unitMode === 'percent') {
      const nextPct = Math.max(0, Math.min(100, draftPct + amount));
      if (nextPct >= 100) {
        setDraftPage(safeTotal);
      } else {
        setDraftPage(
          Math.max(
            0,
            Math.min(safeTotal - 1, Math.round((nextPct / 100) * safeTotal)),
          ),
        );
      }
    } else {
      setDraftPage(Math.max(0, Math.min(safeTotal, draftPage + amount)));
    }
  }

  async function handleSaveProgress() {
    if (!hasPageChanges || savingPage) return;
    setSavingPage(true);

    try {
      const res = await fetch('/api/reading/books', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: book.id,
          current_page: draftPage,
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
        onToast(
          data && !data.ok && data.error
            ? data.error
            : '保存阅读进度失败，请稍后重试',
        );
        return;
      }

      setDraftPage(data.book.current_page);
      setTrackedSavedPage(data.book.current_page);
      onUpdated(data);

      if (data.just_finished) {
        onToast(
          `恭喜完读《${data.book.title}》！解锁完读成就并归入已读书架`,
          data.xp_earned ?? BOOK_PROGRESS_XP + BOOK_FINISHED_BONUS_XP,
        );
      } else if (data.delta_pages > 0) {
        onToast(
          `推进《${data.book.title}》至 ${data.progress_percent}% (+${data.delta_pages}页)`,
          data.xp_earned ?? BOOK_PROGRESS_XP,
        );
      } else {
        onToast(`已更新《${data.book.title}》页码至第 ${data.book.current_page} 页`);
      }
    } catch {
      onToast('网络异常，未能保存阅读进度');
    } finally {
      setSavingPage(false);
    }
  }

  async function handleStartReadingWishlist() {
    if (savingPage) return;
    setSavingPage(true);
    try {
      const res = await fetch('/api/reading/books', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: book.id,
          status: 'reading' satisfies BookStatus,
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
        onToast(data && !data.ok && data.error ? data.error : '切换状态失败');
        return;
      }
      onUpdated(data);
      onToast(`《${data.book.title}》已移入在读书架`);
    } catch {
      onToast('网络异常，操作未完成');
    } finally {
      setSavingPage(false);
    }
  }

  const statusMeta = BOOK_STATUS_META[book.status];
  const hasRealPageProgress = book.current_page > 0 || book.total_pages !== 100;

  return (
    <article
      className={`surface-glass rounded-2xl p-4 transition sm:p-5 ${
        hasPageChanges || composerOpen
          ? 'border-[#d99b43]/50 ring-1 ring-[#d99b43]/25'
          : ''
      }`}
    >
      {/* Top Row: Book Identity + Chapter First Status + Edit */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-[15px] font-semibold tracking-tight text-[#f2f3f5] sm:text-base">
              《{book.title}》
            </h3>
            {book.category && (
              <span className="inline-flex shrink-0 items-center rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-[#bcc2ce]">
                {book.category}
              </span>
            )}
            {book.status !== 'reading' && (
              <span
                className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[10px] font-medium ${statusMeta.badgeClass}`}
              >
                {statusMeta.label}
              </span>
            )}
          </div>

          {/* Primary Chapter Readout (Backward-compatible with page-only books like 《影响力》 120/452) */}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            {chapterInfo?.chapter ? (
              <span className="inline-flex items-center rounded-md border border-[#d99b43]/35 bg-[#d99b43]/14 px-2 py-0.5 font-medium text-[#f7dca8]">
                {chapterInfo.chapter}
              </span>
            ) : hasRealPageProgress ? (
              <span className="inline-flex items-center rounded-md border border-white/[0.09] bg-white/[0.04] px-2 py-0.5 tabular-nums text-[#bcc2ce]">
                未记章节 · {book.current_page}/{safeTotal} 页
              </span>
            ) : (
              <span className="text-[#8e95a2]">未记章节 · 页码选填</span>
            )}

            {book.author && (
              <span className="truncate text-[#9aa0ad]">{book.author}</span>
            )}

            {chapterInfo?.chapter && hasRealPageProgress && (
              <>
                <span className="text-white/20">·</span>
                <span className="font-mono text-[11px] tabular-nums text-[#8e95a2]">
                  {book.current_page}/{safeTotal} 页 ({draftPct}%)
                </span>
              </>
            )}
          </div>

          {/* Latest Chapter Core Takeaway Preview */}
          {chapterInfo?.summary && (
            <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#bcc2ce]">
              {chapterInfo.summary}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => onEdit(book)}
          aria-label={`编辑《${book.title}》`}
          title="编辑书籍信息"
          className="btn-secondary flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#9aa0ad] transition sm:h-8 sm:w-8"
        >
          <Pencil className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Primary Chapter-First Action Strip */}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleQuickNextChapter}
          title="章节号 +1 并记录本章核心收获"
          className="btn-secondary inline-flex h-10 items-center gap-1 rounded-lg border-[#d99b43]/35 bg-[#d99b43]/12 px-3 text-xs font-semibold text-[#f7dca8] transition hover:bg-[#d99b43]/20 active:scale-[0.98] sm:h-8 sm:px-2.5"
        >
          <Plus className="h-3.5 w-3.5 text-[#e5b15c]" />
          <span>+1 章</span>
        </button>

        <button
          type="button"
          onClick={handleToggleTakeawayComposer}
          aria-expanded={composerOpen}
          className="btn-secondary inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-[#f2f3f5] transition active:scale-[0.98] sm:h-8"
        >
          <NotebookPen className="h-3.5 w-3.5 text-[#e5b15c]" />
          <span>{composerOpen ? '收起记录' : '记本章收获'}</span>
        </button>

        {onCopyChapterPrompt && (
          <button
            type="button"
            onClick={() => onCopyChapterPrompt(book, chapterInfo?.chapter)}
            title="复制本章 Gemini 苏格拉底拷问提示词（含反例与应用追问）"
            className="btn-tertiary inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition sm:h-8"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>拷问本章</span>
          </button>
        )}

        {book.status === 'wishlist' && (
          <button
            type="button"
            disabled={savingPage}
            onClick={() => void handleStartReadingWishlist()}
            className="btn-tertiary ml-auto inline-flex h-10 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#e5b15c] transition sm:h-8"
          >
            <Play className="h-3 w-3 fill-[#e5b15c]" />
            <span>移入在读</span>
          </button>
        )}
      </div>

      {/* Inline Chapter + Key Takeaway Composer */}
      {composerOpen && (
        <form
          onSubmit={(e) => void handleSaveChapterLog(e)}
          className="mt-3 space-y-2.5 rounded-xl border border-white/[0.08] bg-[#0e1014] p-3.5"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-[#9aa0ad]">
                当前章节 / 小节
              </label>
              <input
                type="text"
                value={chapterInput}
                onChange={(e) => setChapterInput(e.target.value)}
                placeholder="例如：第 3 章 承诺与一致"
                maxLength={80}
                className="input-obsidian h-9 w-full rounded-lg px-3 text-xs placeholder:text-[#8e95a2]/75"
              />
            </div>

            <div className="flex items-end gap-1.5">
              <div className="w-24">
                <label className="mb-1 block text-[11px] text-[#8e95a2]">
                  专注(分·选填)
                </label>
                <input
                  type="number"
                  min={1}
                  max={600}
                  value={optionalMinutesInput}
                  onChange={(e) => setOptionalMinutesInput(e.target.value)}
                  placeholder="如 25"
                  className="input-obsidian h-9 w-full rounded-lg px-2.5 text-xs tabular-nums placeholder:text-[#8e95a2]/75"
                />
              </div>
              <div className="w-24">
                <label className="mb-1 block text-[11px] text-[#8e95a2]">
                  页码(选填)
                </label>
                <input
                  type="number"
                  min={0}
                  max={safeTotal}
                  value={optionalPageInput}
                  onChange={(e) => setOptionalPageInput(e.target.value)}
                  placeholder={book.current_page > 0 ? `${book.current_page}` : '选填'}
                  className="input-obsidian h-9 w-full rounded-lg px-2.5 text-xs tabular-nums placeholder:text-[#8e95a2]/75"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-[#9aa0ad]">
              本章核心内容 / 收获（1–3 句）
            </label>
            <textarea
              ref={takeawayRef}
              rows={3}
              value={takeawayInput}
              onChange={(e) => setTakeawayInput(e.target.value)}
              placeholder="例如：第 3 章 承诺与一致 —— 先给结论再讲理由，一旦人做出公开小承诺就会自动维持一致…"
              maxLength={500}
              className="input-obsidian w-full resize-none rounded-lg px-3 py-2 text-xs leading-relaxed placeholder:text-[#8e95a2]/75"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span className="text-[11px] text-[#8e95a2]">
              自动同步 Supabase · Notion · Sheets · Docs
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="btn-tertiary h-9 px-2.5 text-xs sm:h-8"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submittingChapter}
                className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition active:scale-[0.98] disabled:opacity-50 sm:h-8"
              >
                {submittingChapter ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                )}
                <span>保存收获并同步</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Sync Badges feedback right after logging chapter takeaway */}
      {lastSyncStatus && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#0e1014] px-3 py-2">
          <span className="text-[11px] text-[#9aa0ad]">同步回执</span>
          <SyncStatusBadges syncStatus={lastSyncStatus} variant="compact" />
        </div>
      )}

      {/* Secondary Optional Page Progress Footer (+10页 / +25页 preserved + expandable slider) */}
      <div className="mt-3.5 border-t border-white/[0.06] pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowPageSlider((v) => !v)}
              className="btn-tertiary inline-flex h-8 items-center gap-1 rounded-md px-1.5 text-[11px] tabular-nums sm:h-7"
            >
              <span>
                页码(选填):{' '}
                {hasPageChanges ? (
                  <span className="font-semibold text-[#e5b15c]">
                    {book.current_page}→{draftPage}/{safeTotal}
                  </span>
                ) : (
                  <span>
                    {book.current_page}/{safeTotal} ({draftPct}%)
                  </span>
                )}
              </span>
              {showPageSlider ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>

            {book.status !== 'finished' && draftPage < safeTotal && (
              <div className="flex items-center gap-1">
                {(unitMode === 'percent' ? [5, 10] : [10, 25]).map((step) => (
                  <button
                    key={step}
                    type="button"
                    disabled={savingPage}
                    onClick={() => bumpProgress(step)}
                    className="btn-secondary inline-flex h-8 items-center rounded-md px-2 text-[11px] font-medium tabular-nums transition active:scale-95 disabled:opacity-40 sm:h-7"
                  >
                    +{step}
                    {unitMode === 'percent' ? '%' : '页'}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            {hasPageChanges ? (
              <>
                <button
                  type="button"
                  disabled={savingPage}
                  onClick={() => setDraftPage(book.current_page)}
                  aria-label="撤销页码修改"
                  className="btn-secondary inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] text-[#9aa0ad] transition disabled:opacity-40 sm:h-7"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>撤销</span>
                </button>
                <button
                  type="button"
                  disabled={savingPage}
                  onClick={() => void handleSaveProgress()}
                  className="btn-secondary inline-flex h-8 items-center gap-1 rounded-lg border-[#d99b43]/40 bg-[#d99b43]/16 px-2.5 text-[11px] font-semibold text-[#f7dca8] transition active:scale-[0.98] disabled:opacity-50 sm:h-7"
                >
                  {savingPage ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : willFinish ? (
                    <Trophy className="h-3 w-3" />
                  ) : deltaPages > 0 ? (
                    <Sparkles className="h-3 w-3" />
                  ) : (
                    <Check className="h-3 w-3" />
                  )}
                  <span>
                    {willFinish
                      ? `完读 +${expectedPageXp} XP`
                      : deltaPages > 0
                        ? `存页码 +${expectedPageXp} XP`
                        : '存修正'}
                  </span>
                </button>
              </>
            ) : (
              <span className="text-[11px] tabular-nums text-[#8e95a2]">
                {book.status === 'finished'
                  ? `已完读 · ${formatCompactTimestamp(book.updated_at)}`
                  : chapterInfo?.updated_at
                    ? `最近记于 ${formatCompactTimestamp(chapterInfo.updated_at)}`
                    : `更新于 ${formatCompactTimestamp(book.updated_at)}`}
              </span>
            )}
          </div>
        </div>

        {/* Expandable Optional Page Slider & Exact Number Input */}
        {showPageSlider && (
          <div className="mt-2 space-y-2 rounded-lg border border-white/[0.06] bg-[#0e1014]/70 px-3 py-2">
            <BookProgressSlider
              totalPages={safeTotal}
              savedPage={book.current_page}
              draftPage={draftPage}
              unitMode={unitMode}
              disabled={savingPage}
              onChangePage={setDraftPage}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center rounded-lg border border-white/[0.06] bg-[#0b0c0e] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setUnitMode('page')}
                  className={`rounded-md px-2 py-0.5 font-medium transition ${
                    unitMode === 'page'
                      ? 'bg-white/[0.1] text-[#f2f3f5]'
                      : 'text-[#8e95a2] hover:text-[#f2f3f5]'
                  }`}
                >
                  页数
                </button>
                <button
                  type="button"
                  onClick={() => setUnitMode('percent')}
                  className={`rounded-md px-2 py-0.5 font-medium transition ${
                    unitMode === 'percent'
                      ? 'bg-white/[0.1] text-[#f2f3f5]'
                      : 'text-[#8e95a2] hover:text-[#f2f3f5]'
                  }`}
                >
                  %
                </button>
              </div>

              <div className="input-obsidian inline-flex h-7 items-center rounded-lg px-2">
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={unitMode === 'percent' ? 100 : safeTotal}
                  value={unitMode === 'percent' ? draftPct : draftPage}
                  onChange={(e) => handleDirectValueChange(e.target.value)}
                  aria-label={
                    unitMode === 'percent' ? '输入阅读百分比' : '输入当前页数'
                  }
                  className="w-12 bg-transparent text-right text-xs font-medium tabular-nums text-[#f2f3f5] focus:outline-none"
                />
                <span className="ml-1 text-[10px] tabular-nums text-[#8e95a2]">
                  {unitMode === 'percent' ? '%' : `/${safeTotal}`}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

// ============================================================================
// Bookshelf Section Container
// ============================================================================

export function BookshelfSection({
  books,
  bookChapters,
  loading,
  onAddBook,
  onEditBook,
  onBookUpdated,
  onChapterLogged,
  onCopyChapterPrompt,
  onUnauthorized,
  onToast,
}: BookshelfSectionProps) {
  const [filter, setFilter] = useState<ShelfFilter>('reading');

  const readingCount = books.filter((b) => b.status === 'reading').length;
  const wishlistCount = books.filter((b) => b.status === 'wishlist').length;
  const finishedCount = books.filter((b) => b.status === 'finished').length;

  const effectiveFilter: ShelfFilter =
    filter === 'reading' && readingCount === 0 && books.length > 0
      ? 'all'
      : filter;

  const visibleBooks =
    effectiveFilter === 'all'
      ? books
      : books.filter((b) => b.status === effectiveFilter);

  const filterTabs: Array<{ id: ShelfFilter; label: string; count: number }> = [
    { id: 'reading', label: '在读', count: readingCount },
    { id: 'wishlist', label: '想读', count: wishlistCount },
    { id: 'finished', label: '已完读', count: finishedCount },
    { id: 'all', label: '全部', count: books.length },
  ];

  const nonZeroStatusCount = [readingCount, wishlistCount, finishedCount].filter(
    (c) => c > 0,
  ).length;
  const showStatusFilters = books.length >= 2 && nonZeroStatusCount >= 2;

  return (
    <section aria-label="在读书架" className="space-y-3">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-0.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BookMarked className="h-4 w-4 shrink-0 text-[#9aa0ad]" />
            <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5] sm:text-[15px]">
              在读书架
            </h2>
            {books.length > 0 && (
              <span className="font-mono text-xs tabular-nums text-[#8e95a2]">
                在读 {readingCount} · 完读 {finishedCount}
              </span>
            )}
          </div>
          {books.length > 0 && (
            <p className="mt-0.5 text-xs text-[#8e95a2]">
              以章节 + 1–3 句核心收获为主，同步写入 Notion / Sheets / Docs · 页码完全选填
            </p>
          )}
        </div>

        {/* Filter Pills */}
        {showStatusFilters && (
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-[#141518] p-1">
            {filterTabs
              .filter((tab) => tab.id === 'all' || tab.count > 0)
              .map((tab) => {
                const active = effectiveFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition sm:h-7 ${
                      active
                        ? 'bg-white/[0.1] text-[#f2f3f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                        : 'text-[#9aa0ad] hover:text-[#f2f3f5]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono text-[11px] tabular-nums opacity-75">
                      {tab.count}
                    </span>
                  </button>
                );
              })}
          </div>
        )}
      </div>

      {/* Loading Skeleton */}
      {loading ? (
        <div className="h-16 animate-pulse rounded-xl bg-white/[0.04]" />
      ) : visibleBooks.length === 0 ? (
        <div className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#141518] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-[#9aa0ad]">
              <BookOpen className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#f2f3f5]">
                {books.length === 0
                  ? '书架还没有在读书'
                  : '当前筛选下暂无书籍'}
              </p>
              <p className="mt-0.5 text-xs text-[#8e95a2]">
                {books.length === 0
                  ? '添一本书开始记录章节与核心收获，页码完全选填。'
                  : '可切换筛选或点击右侧添加新书。'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onAddBook}
            className="btn-secondary inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition active:scale-[0.98] sm:h-8"
          >
            <BookPlus className="h-3.5 w-3.5 text-[#e5b15c]" />
            <span>+ 添加第一本书</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {visibleBooks.map((book) => (
            <BookRowCard
              key={book.id}
              book={book}
              chapterInfo={bookChapters[normalizeBookKey(book.title)] ?? null}
              onEdit={onEditBook}
              onUpdated={onBookUpdated}
              onChapterLogged={onChapterLogged}
              onCopyChapterPrompt={onCopyChapterPrompt}
              onUnauthorized={onUnauthorized}
              onToast={onToast}
            />
          ))}
        </div>
      )}
    </section>
  );
}
