'use client';

import { useRef, useState, type FormEvent } from 'react';
import {
  BookMarked,
  BookOpenCheck,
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
  Zap,
} from 'lucide-react';
import { API_CACHE_KEYS, invalidateApiCache } from '@/lib/client-cache';
import {
  matchChapterByProgress,
  parseReadingProgressQuery,
} from '@/lib/book-toc';
import { savePersistedSyncStatus } from '@/components/sidebar/useSidebarContext';
import type {
  ApiErrorResponse,
  BookItem,
  BookStatus,
  BookTocChapter,
  CheckoutResponse,
  SyncStatus,
} from '@/types/compound';
import type { ReadingOutputLaunchContext } from './ReadingOutputLaunchCard';
import { SyncStatusBadges } from '@/components/SyncStatusBadges';
import {
  BOOK_FINISHED_BONUS_XP,
  BOOK_PROGRESS_XP,
  BOOK_STATUS_META,
  computeBookProgressPercent,
  formatCompactTimestamp,
  getBookCoverTheme,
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
  bookTocMap?: Record<string, BookTocChapter[]>;
  loading: boolean;
  onAddBook: () => void;
  onEditBook: (book: BookItem) => void;
  onOpenTocModal?: (book: BookItem) => void;
  onTriggerOutputLaunch?: (ctx: ReadingOutputLaunchContext) => void;
  onBookUpdated: (res: PatchBookExtendedResponse) => void;
  onChapterLogged: (
    snapshot: BookChapterSnapshot,
    res?: CheckoutResponse,
  ) => void;
  onCopyChapterPrompt?: (book: BookItem, chapter?: string | null) => void;
  onUnauthorized: () => void;
  onToast: (msg: string, xp?: number) => void;
}

// ============================================================================
// Tactile Physical Book Cover with Realistic Spine Crease
// ============================================================================

function PhysicalBookCover({
  book,
  chapterLabel,
}: {
  book: BookItem;
  chapterLabel?: string | null;
}) {
  const theme = getBookCoverTheme(book.title);
  const isFinished = book.status === 'finished';

  return (
    <div
      aria-hidden="true"
      className="relative flex h-[96px] w-[68px] shrink-0 select-none flex-col justify-between overflow-hidden rounded-l-[4px] rounded-r-[9px] border-b-[3px] border-b-black/55 pl-3 pr-2 py-2 sm:h-[108px] sm:w-[76px] sm:pl-3.5 sm:pr-2.5 sm:py-2.5"
      style={{
        backgroundImage: theme.coverBg,
        borderTop: `1px solid ${theme.borderColor}`,
        borderRight: `1px solid ${theme.borderColor}`,
        borderLeft: '1px solid rgba(0,0,0,0.42)',
        boxShadow:
          'inset 0 1px 0 rgba(255,255,255,0.22), inset -2px 0 0 rgba(255,255,255,0.12), 0 10px 18px -8px rgba(4,6,14,0.78)',
      }}
    >
      {/* Realistic vertical binding spine crease */}
      <span
        className="pointer-events-none absolute inset-y-0 left-[6px] w-[4px] sm:left-[7px]"
        style={{
          background:
            'linear-gradient(90deg, rgba(0,0,0,0.28), rgba(255,255,255,0.22) 52%, rgba(0,0,0,0.14))',
        }}
      />

      {/* Top foil band */}
      <span
        className="relative block h-[2px] w-6 rounded-full"
        style={{ backgroundColor: theme.bandColor }}
      />

      {/* Crisp cover title typography */}
      <div className="relative my-auto py-1">
        <p
          className="line-clamp-3 break-words text-[11px] font-bold leading-[1.25] tracking-tight sm:text-[12px]"
          style={{
            color: theme.inkColor,
            textShadow: '0 1px 2px rgba(0,0,0,0.45)',
          }}
        >
          {book.title}
        </p>
      </div>

      {/* Bottom spine footer (chapter micro-tag or author/category) */}
      <div className="relative flex items-center justify-between gap-1">
        <span
          className="truncate text-[9px] font-medium"
          style={{ color: theme.subInkColor }}
        >
          {chapterLabel
            ? chapterLabel.replace(/^第\s*(\d+)\s*章.*/, 'Ch.$1')
            : book.category || book.author || 'BOOK'}
        </span>
        {isFinished && (
          <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-[#2dd4a8] text-[#081e18] shadow-sm">
            <Check className="h-2.5 w-2.5 stroke-[3]" />
          </span>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// Custom 3-Book Spine SVG Illustration for Empty Bookshelf State
// ============================================================================

function EmptyBookshelfSvg() {
  return (
    <svg
      viewBox="0 0 88 64"
      className="h-14 w-20 shrink-0"
      fill="none"
      aria-hidden="true"
    >
      {/* Shelf plank */}
      <rect
        x="4"
        y="54"
        width="80"
        height="6"
        rx="3"
        fill="#252a3d"
        stroke="rgba(255,255,255,0.12)"
        strokeWidth="1"
      />
      {/* Left Coral book */}
      <rect
        x="14"
        y="14"
        width="16"
        height="40"
        rx="3"
        fill="#c43843"
        stroke="#ff969e"
        strokeOpacity="0.4"
        strokeWidth="1.2"
      />
      <rect x="17" y="20" width="10" height="2.5" rx="1.2" fill="#ffd275" fillOpacity="0.85" />
      <rect x="17" y="45" width="10" height="2" rx="1" fill="#fff3e0" fillOpacity="0.45" />
      {/* Center Mango book */}
      <rect
        x="32"
        y="8"
        width="18"
        height="46"
        rx="3"
        fill="#d98e0b"
        stroke="#ffe19e"
        strokeOpacity="0.45"
        strokeWidth="1.2"
      />
      <rect x="35" y="15" width="12" height="3" rx="1.5" fill="#fff4d4" fillOpacity="0.85" />
      <rect x="35" y="21" width="8" height="2" rx="1" fill="#fff4d4" fillOpacity="0.5" />
      <circle cx="41" cy="43" r="3" fill="#2dd4a8" />
      {/* Right leaning Sky/Mint book */}
      <g transform="rotate(11 54 54)">
        <rect
          x="54"
          y="15"
          width="16"
          height="39"
          rx="3"
          fill="#2567b5"
          stroke="#99d0ff"
          strokeOpacity="0.45"
          strokeWidth="1.2"
        />
        <rect x="57" y="22" width="10" height="2.5" rx="1.2" fill="#62b3ff" />
        <rect x="57" y="44" width="10" height="2" rx="1" fill="#e6f4ff" fillOpacity="0.5" />
      </g>
    </svg>
  );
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
        className="group relative flex h-10 w-full cursor-pointer touch-pan-y select-none items-center focus:outline-none sm:h-9"
      >
        <div className="relative h-2 w-full overflow-hidden rounded-full bg-[#1d202e] shadow-[inset_0_1px_3px_rgba(0,0,0,0.5)]">
          <div
            className={`progress-fill absolute inset-y-0 left-0 rounded-full transition-[width] ${
              dragging ? 'duration-0' : 'duration-150'
            }`}
            style={{ width: `${baseFillWidth}%` }}
          />

          {gainWidth > 0 && (
            <div
              className={`absolute inset-y-0 rounded-r-full bg-[#2dd4a8] transition-[width] ${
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
              className={`surface-elevated absolute -top-9 whitespace-nowrap rounded-lg px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#f7f8fc] ${bubbleAlignClass}`}
            >
              {draftPct}% · {draftPage}页
              {deltaPages > 0 ? ` (+${deltaPages})` : ''}
            </div>
          )}

          <div
            className={`flex h-4 w-4 items-center justify-center rounded-full border-2 shadow-[0_2px_6px_rgba(0,0,0,0.65)] ${
              isComplete
                ? 'border-[#2dd4a8] bg-[#f7f8fc]'
                : 'border-[#ffb627] bg-[#f7f8fc]'
            }`}
          />
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// Single Physical-Cover Book Card (Chapter & Key Takeaway First, Pages Optional)
// ============================================================================

interface BookRowCardProps {
  book: BookItem;
  chapterInfo: BookChapterSnapshot | null;
  tocChapters: BookTocChapter[];
  onEdit: (book: BookItem) => void;
  onOpenToc?: (book: BookItem) => void;
  onTriggerOutputLaunch?: (ctx: ReadingOutputLaunchContext) => void;
  onUpdated: (res: PatchBookExtendedResponse) => void;
  onChapterLogged: (
    snapshot: BookChapterSnapshot,
    res?: CheckoutResponse,
  ) => void;
  onCopyChapterPrompt?: (book: BookItem, chapter?: string | null) => void;
  onUnauthorized: () => void;
  onToast: (msg: string, xp?: number) => void;
}

function BookRowCard({
  book,
  chapterInfo,
  tocChapters,
  onEdit,
  onOpenToc,
  onTriggerOutputLaunch,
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
  const [quickPushingChapter, setQuickPushingChapter] = useState(false);
  const [quickPushingPages, setQuickPushingPages] = useState(false);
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

  const matchedTocChapters =
    tocChapters.length > 0
      ? matchChapterByProgress(
          tocChapters,
          optionalPageInput.trim()
            ? optionalPageInput.trim()
            : chapterInput.trim() || chapterInfo?.chapter || String(book.current_page || ''),
        )
      : [];

  async function handleInstantNextChapter() {
    if (quickPushingChapter || submittingChapter) return;
    const nextLabel = suggestNextChapterLabel(chapterInfo?.chapter);
    const checkoutTitle = `《${book.title}》${nextLabel}`;
    const lootSummary = `速推完成 ${nextLabel}`;
    const tags = [
      '阅读进度',
      `book:${book.title}`,
      `chapter:${nextLabel}`,
      ...(book.category ? [book.category] : []),
    ];

    setQuickPushingChapter(true);
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'quick_loot',
          pillar: 'reading',
          title: checkoutTitle,
          loot_summary: lootSummary,
          tags,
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
            : '速推章节失败，请稍后重试',
        );
        return;
      }

      const snapshot: BookChapterSnapshot = {
        book_title: book.title,
        chapter: nextLabel,
        summary: lootSummary,
        updated_at: data.log.created_at || new Date().toISOString(),
        log_id: data.log.id,
      };
      saveLocalBookChapter(snapshot);
      if (data.sync_status) {
        savePersistedSyncStatus(data.sync_status);
      }
      invalidateApiCache([
        API_CACHE_KEYS.readingOverview,
        API_CACHE_KEYS.dashboard,
        API_CACHE_KEYS.reviews,
        API_CACHE_KEYS.weeklyInsights,
        '/api/vault',
      ]);
      setLastSyncStatus(data.sync_status);
      onChapterLogged(snapshot, data);
      const nextMatched = matchChapterByProgress(tocChapters, nextLabel);
      onTriggerOutputLaunch?.({
        bookTitle: book.title,
        matchedChapters: nextMatched,
        chapterLabel:
          nextMatched.length > 0
            ? nextMatched.map((m) => `${m.chapter}《${m.title}》`).join(' / ')
            : nextLabel,
      });
      onToast(`速推《${book.title}》${nextLabel}！`, data.xp_earned);
    } catch {
      onToast('网络异常，未能速推下一章');
    } finally {
      setQuickPushingChapter(false);
    }
  }

  async function handleInstantPlusTenPages() {
    if (quickPushingPages || savingPage) return;
    const targetPage = Math.min(safeTotal, book.current_page + 10);
    if (targetPage <= book.current_page) return;

    setQuickPushingPages(true);
    try {
      const res = await fetch('/api/reading/books', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: book.id,
          current_page: targetPage,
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
            : '速推页码失败，请稍后重试',
        );
        return;
      }

      invalidateApiCache([
        API_CACHE_KEYS.readingOverview,
        ...(data.xp_earned && data.xp_earned > 0
          ? [API_CACHE_KEYS.dashboard]
          : []),
      ]);
      setDraftPage(data.book.current_page);
      setTrackedSavedPage(data.book.current_page);
      onUpdated(data);

      if (data.delta_pages > 0) {
        const rangeStart = Math.max(1, book.current_page + 1);
        const rangeEnd = data.book.current_page;
        const pageRangeLabel = `p.${rangeStart}–${rangeEnd}`;
        const matched = matchChapterByProgress(tocChapters, {
          startPage: rangeStart,
          endPage: rangeEnd,
          chapter: chapterInfo?.chapter,
        });
        onTriggerOutputLaunch?.({
          bookTitle: book.title,
          matchedChapters: matched,
          chapterLabel:
            matched.length > 0
              ? matched.map((m) => `${m.chapter}《${m.title}》`).join(' / ')
              : chapterInfo?.chapter || `第 ${rangeEnd} 页`,
          pageRangeLabel,
        });
      }

      if (data.just_finished) {
        onToast(
          `恭喜完读《${data.book.title}》！解锁完读成就并归入已读书架`,
          data.xp_earned ?? BOOK_PROGRESS_XP + BOOK_FINISHED_BONUS_XP,
        );
      } else {
        onToast(
          `速推《${data.book.title}》+${data.delta_pages} 页 (${data.progress_percent}%)`,
          data.xp_earned ?? BOOK_PROGRESS_XP,
        );
      }
    } catch {
      onToast('网络异常，未能速推页码');
    } finally {
      setQuickPushingPages(false);
    }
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

    const pageQuery = parseReadingProgressQuery(
      optionalPageInput.trim() || chapterInput.trim(),
    );
    const parsedEndPage = pageQuery.endPage ?? pageQuery.startPage;
    const validOptPage =
      typeof parsedEndPage === 'number' &&
      Number.isFinite(parsedEndPage) &&
      parsedEndPage >= 0
        ? Math.min(safeTotal, parsedEndPage)
        : undefined;
    const parsedPageRangeLabel =
      pageQuery.startPage !== null
        ? pageQuery.endPage !== null && pageQuery.endPage !== pageQuery.startPage
          ? `p.${pageQuery.startPage}–${pageQuery.endPage}`
          : `p.${pageQuery.startPage}`
        : undefined;

    const matched = matchChapterByProgress(
      tocChapters,
      pageQuery.startPage !== null
        ? {
            startPage: pageQuery.startPage,
            endPage: pageQuery.endPage ?? pageQuery.startPage,
            chapter: cleanChapter || chapterInfo?.chapter,
          }
        : cleanChapter || chapterInfo?.chapter || '',
    );
    const matchedChapterTitle =
      matched.length > 0
        ? matched.map((m) => `${m.chapter}《${m.title}》`).join(' / ')
        : '';

    const resolvedChapter =
      matchedChapterTitle || cleanChapter || chapterInfo?.chapter || '阅读进度';
    const checkoutTitle = `《${book.title}》${resolvedChapter}`;
    const lootSummary = cleanTakeaway || `推进至 ${resolvedChapter}`;
    const tags = [
      '阅读进度',
      `book:${book.title}`,
      `chapter:${resolvedChapter}`,
      ...(book.category ? [book.category] : []),
    ];
    const extraNotes =
      parsedPageRangeLabel
        ? `页码进度：${parsedPageRangeLabel}（共 ${safeTotal} 页）`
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

      if (res.status === 503 && data && !data.ok && data.code === 'SUPABASE_NOT_CONFIGURED') {
        const localSnapshot: BookChapterSnapshot = {
          book_title: book.title,
          chapter: resolvedChapter,
          summary: lootSummary,
          updated_at: new Date().toISOString(),
          log_id: `local-${Date.now()}`,
        };
        saveLocalBookChapter(localSnapshot);
        onChapterLogged(localSnapshot);
        onTriggerOutputLaunch?.({
          bookTitle: book.title,
          matchedChapters: matched,
          chapterLabel: resolvedChapter,
          pageRangeLabel: parsedPageRangeLabel,
          initialThoughts: cleanTakeaway,
        });
        setTakeawayInput('');
        setOptionalMinutesInput('');
        setOptionalPageInput('');
        setComposerOpen(false);
        onToast(`本地模式已记录《${book.title}》${resolvedChapter}并启动 2 分钟输出卡`);
        return;
      }

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error
            ? data.error
            : '保存本章收获失败，请稍后重试',
        );
        return;
      }

      if (data.sync_status) {
        savePersistedSyncStatus(data.sync_status);
      }
      invalidateApiCache([
        API_CACHE_KEYS.readingOverview,
        API_CACHE_KEYS.dashboard,
        API_CACHE_KEYS.reviews,
        API_CACHE_KEYS.weeklyInsights,
        '/api/vault',
      ]);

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
        if (patchRes.status === 401) {
          onUnauthorized();
          return;
        }
        if (patchRes.ok) {
          const patchData = (await patchRes.json().catch(() => null)) as
            | PatchBookExtendedResponse
            | null;
          if (patchData?.ok) {
            setDraftPage(patchData.book.current_page);
            setTrackedSavedPage(patchData.book.current_page);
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
      onTriggerOutputLaunch?.({
        bookTitle: book.title,
        matchedChapters: matched,
        chapterLabel: resolvedChapter,
        pageRangeLabel: parsedPageRangeLabel,
        initialThoughts: cleanTakeaway,
      });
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

      invalidateApiCache([
        API_CACHE_KEYS.readingOverview,
        ...(data.xp_earned && data.xp_earned > 0
          ? [API_CACHE_KEYS.dashboard]
          : []),
      ]);
      setDraftPage(data.book.current_page);
      setTrackedSavedPage(data.book.current_page);
      onUpdated(data);

      if (data.delta_pages > 0) {
        const rangeStart = Math.max(1, book.current_page + 1);
        const rangeEnd = data.book.current_page;
        const pageRangeLabel = `p.${rangeStart}–${rangeEnd}`;
        const matched = matchChapterByProgress(tocChapters, {
          startPage: rangeStart,
          endPage: rangeEnd,
          chapter: chapterInfo?.chapter,
        });
        onTriggerOutputLaunch?.({
          bookTitle: book.title,
          matchedChapters: matched,
          chapterLabel:
            matched.length > 0
              ? matched.map((m) => `${m.chapter}《${m.title}》`).join(' / ')
              : chapterInfo?.chapter || `第 ${rangeEnd} 页`,
          pageRangeLabel,
        });
      }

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
      invalidateApiCache([API_CACHE_KEYS.readingOverview]);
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
  const showProgressBar =
    hasRealPageProgress || hasPageChanges || book.status === 'finished';
  const visualBarPct = book.status === 'finished' ? 100 : draftPct;

  return (
    <article
      className={`tactile-card rounded-2xl p-4 transition sm:p-5 ${
        hasPageChanges || composerOpen
          ? 'border-[#ffb627]/50 ring-1 ring-[#ffb627]/20'
          : ''
      }`}
    >
      {/* Top Row: Physical Book Cover + Identity + Chapter Badge + Edit */}
      <div className="flex items-start gap-3.5 sm:gap-4">
        <PhysicalBookCover
          book={book}
          chapterLabel={chapterInfo?.chapter}
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <h3 className="truncate text-[15px] font-bold tracking-tight text-[#f7f8fc] sm:text-base">
                  《{book.title}》
                </h3>
                {book.category && (
                  <span className="inline-flex shrink-0 items-center rounded-md border border-[#a78bfa]/25 bg-[#a78bfa]/12 px-2 py-0.5 text-[11px] font-medium text-[#c8b8ff]">
                    {book.category}
                  </span>
                )}
                {book.status !== 'reading' && (
                  <span
                    className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[10px] font-semibold ${statusMeta.badgeClass}`}
                  >
                    {statusMeta.label}
                  </span>
                )}
              </div>

              {/* Primary Chapter Readout (Backward-compatible with page-only books like 《影响力》 120/452) */}
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                {chapterInfo?.chapter ? (
                  <span className="inline-flex items-center rounded-md border border-[#ffb627]/40 bg-[#ffb627]/16 px-2 py-0.5 font-semibold text-[#ffd275]">
                    {chapterInfo.chapter}
                  </span>
                ) : hasRealPageProgress ? (
                  <span className="inline-flex items-center rounded-md border border-white/[0.1] bg-[#131621] px-2 py-0.5 font-mono tabular-nums text-[#c4cbe0]">
                    未记章节 · {book.current_page}/{safeTotal} 页
                  </span>
                ) : (
                  <span className="text-[#98a2be]">未记章节 · 页码选填</span>
                )}

                {book.author && (
                  <span className="truncate text-[#98a2be]">{book.author}</span>
                )}

                {chapterInfo?.chapter && hasRealPageProgress && (
                  <>
                    <span className="text-white/25" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[#98a2be]">
                      {book.current_page}/{safeTotal} 页 ({draftPct}%)
                    </span>
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onEdit(book)}
              aria-label={`编辑《${book.title}》`}
              title="编辑书籍信息"
              className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-[#c4cbe0] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Latest Chapter Core Takeaway Preview */}
          {chapterInfo?.summary && (
            <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#c4cbe0]">
              {chapterInfo.summary}
            </p>
          )}

          {/* Smooth Rounded Progress Bar (for page-tracked or completed books) */}
          {showProgressBar && (
            <div className="mt-2.5 flex items-center gap-2.5">
              <div className="tactile-well h-2 flex-1 overflow-hidden rounded-full">
                <div
                  className={`h-full rounded-full transition-[width] duration-200 ${
                    book.status === 'finished' || draftPct >= 100
                      ? 'bg-gradient-to-r from-[#1eb88f] to-[#3de0b6]'
                      : 'progress-fill'
                  }`}
                  style={{ width: `${visualBarPct}%` }}
                />
              </div>
              <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-[#c4cbe0]">
                {visualBarPct}%
              </span>
            </div>
          )}

          {/* Primary Chapter-First Action Strip */}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {book.status === 'reading' ? (
              <>
                <button
                  type="button"
                  disabled={quickPushingChapter || submittingChapter}
                  onClick={() => void handleInstantNextChapter()}
                  title={`1 键速推至「${suggestNextChapterLabel(chapterInfo?.chapter)}」并立即获得 +30 XP`}
                  className="btn-mango inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-8 sm:px-2.5"
                >
                  {quickPushingChapter ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Zap className="h-3.5 w-3.5 fill-current" />
                  )}
                  <span>+1 章速推</span>
                </button>

                {book.current_page < safeTotal && (
                  <button
                    type="button"
                    disabled={quickPushingPages || savingPage}
                    onClick={() => void handleInstantPlusTenPages()}
                    title={`1 键速推 +10 页并立即获得 +${BOOK_PROGRESS_XP} XP`}
                    className="btn-mint inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 px-3 text-xs tabular-nums disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-8 sm:px-2.5"
                  >
                    {quickPushingPages ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5 stroke-[2.6]" />
                    )}
                    <span>+10 页</span>
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={handleQuickNextChapter}
                title="章节号 +1 并记录本章核心收获"
                className="btn-mango inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-8 sm:px-2.5"
              >
                <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                <span>+1 章</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleTakeawayComposer}
              aria-expanded={composerOpen}
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-8"
            >
              <NotebookPen className="h-3.5 w-3.5 text-[#2dd4a8]" />
              <span>{composerOpen ? '收起记录' : '记本章收获'}</span>
            </button>

            {onOpenToc && (
              <button
                type="button"
                onClick={() => onOpenToc(book)}
                title="配置书籍章节目录地图，支持页码/章节自动命中核心概念"
                className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 px-2.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-8 ${
                  tocChapters.length > 0 ? 'btn-secondary text-[#ffd275]' : 'btn-tertiary'
                }`}
              >
                <BookOpenCheck className="h-3.5 w-3.5 text-[#ffb627]" />
                <span>{tocChapters.length > 0 ? `目录 ${tocChapters.length} 章` : '目录地图'}</span>
              </button>
            )}

            {onCopyChapterPrompt && (
              <button
                type="button"
                onClick={() => onCopyChapterPrompt(book, chapterInfo?.chapter)}
                title="可选辅助：复制本章 Gemini 苏格拉底拷问提示词"
                className="btn-tertiary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 px-2.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-8"
              >
                <Copy className="h-3.5 w-3.5 text-[#4da6ff]" />
                <span>拷问本章</span>
              </button>
            )}

            {book.status === 'wishlist' && (
              <button
                type="button"
                disabled={savingPage}
                onClick={() => void handleStartReadingWishlist()}
                className="btn-mint ml-auto inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-8"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>移入在读</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Inline Chapter + Key Takeaway Composer */}
      {composerOpen && (
        <form
          onSubmit={(e) => void handleSaveChapterLog(e)}
          className="tactile-well mt-3.5 space-y-2.5 rounded-xl p-3.5"
        >
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div>
              <label
                htmlFor={`book-chapter-${book.id}`}
                className="mb-1 block text-[11px] font-medium text-[#c4cbe0]"
              >
                当前章节 / 小节
              </label>
              <input
                id={`book-chapter-${book.id}`}
                type="text"
                value={chapterInput}
                onChange={(e) => setChapterInput(e.target.value)}
                placeholder="例如：第 3 章 承诺与一致"
                maxLength={80}
                className="input-obsidian h-10 w-full rounded-xl px-3 text-xs sm:h-9"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-end sm:gap-1.5">
              <div className="sm:w-24">
                <label
                  htmlFor={`book-mins-${book.id}`}
                  className="mb-1 block text-[11px] text-[#98a2be]"
                >
                  专注(分·选填)
                </label>
                <input
                  id={`book-mins-${book.id}`}
                  type="number"
                  min={1}
                  max={600}
                  value={optionalMinutesInput}
                  onChange={(e) => setOptionalMinutesInput(e.target.value)}
                  placeholder="如 25"
                  className="input-obsidian h-10 w-full rounded-xl px-2.5 text-xs tabular-nums sm:h-9"
                />
              </div>
              <div className="sm:w-36">
                <label
                  htmlFor={`book-pages-${book.id}`}
                  className="mb-1 block text-[11px] text-[#98a2be]"
                >
                  页码/区间(选填)
                </label>
                <input
                  id={`book-pages-${book.id}`}
                  type="text"
                  value={optionalPageInput}
                  onChange={(e) => setOptionalPageInput(e.target.value)}
                  placeholder="如 80 到 120 页"
                  aria-label="页码或页码区间"
                  maxLength={40}
                  className="input-obsidian h-10 w-full rounded-xl px-2.5 text-xs tabular-nums sm:h-9"
                />
              </div>
            </div>
          </div>

          {matchedTocChapters.length > 0 && (
            <div className="rounded-xl border border-[#ffb627]/30 bg-[#ffb627]/10 px-3 py-2 text-[11px] text-[#ffe0a3]">
              <span className="font-bold">自动命中章节：</span>
              {matchedTocChapters
                .map((m) => `${m.chapter}《${m.title}》`)
                .join(' / ')}
              {matchedTocChapters.some((m) => m.keywords.length > 0) && (
                <span className="ml-1.5 text-[#ffd275]">
                  ·{' '}
                  {Array.from(
                    new Set(matchedTocChapters.flatMap((m) => m.keywords)),
                  )
                    .slice(0, 5)
                    .join('、')}
                </span>
              )}
            </div>
          )}

          <div>
            <label
              htmlFor={`book-takeaway-${book.id}`}
              className="mb-1 block text-[11px] font-medium text-[#c4cbe0]"
            >
              本章核心内容 / 收获（1–3 句）
            </label>
            <textarea
              id={`book-takeaway-${book.id}`}
              ref={takeawayRef}
              rows={3}
              value={takeawayInput}
              onChange={(e) => setTakeawayInput(e.target.value)}
              placeholder="例如：第 3 章 承诺与一致 —— 先给结论再讲理由，一旦人做出公开小承诺就会自动维持一致…"
              maxLength={500}
              className="input-obsidian w-full resize-none rounded-xl px-3 py-2 text-xs leading-relaxed"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <span className="text-[11px] text-[#98a2be]">
              自动同步 Supabase · Notion · Sheets · Docs
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="btn-tertiary min-h-[40px] px-3 text-xs sm:min-h-0 sm:h-8"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submittingChapter}
                className="btn-primary inline-flex min-h-[40px] items-center gap-1.5 px-4 text-xs disabled:opacity-50 sm:min-h-0 sm:h-8"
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
        <div className="tactile-well mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2">
          <span className="text-[11px] font-medium text-[#c4cbe0]">同步回执</span>
          <SyncStatusBadges syncStatus={lastSyncStatus} variant="compact" />
        </div>
      )}

      {/* Secondary Optional Page Progress Footer (+10页 / +25页 preserved + expandable slider) */}
      <div className="mt-3.5 border-t border-white/[0.08] pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowPageSlider((v) => !v)}
              className="btn-tertiary inline-flex min-h-[40px] min-w-[40px] items-center gap-1 rounded-lg px-2 text-xs tabular-nums sm:min-h-0 sm:min-w-0 sm:h-7 sm:text-[11px]"
            >
              <span>
                页码(选填):{' '}
                {hasPageChanges ? (
                  <span className="font-semibold text-[#ffd275]">
                    {book.current_page}→{draftPage}/{safeTotal}
                  </span>
                ) : (
                  <span className="text-[#c4cbe0]">
                    {book.current_page}/{safeTotal} ({draftPct}%)
                  </span>
                )}
              </span>
              {showPageSlider ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>

            {book.status !== 'finished' && draftPage < safeTotal && (
              <div className="flex items-center gap-1.5">
                {(unitMode === 'percent'
                  ? [5, 10]
                  : book.status === 'reading'
                    ? [25]
                    : [10, 25]
                ).map((step) => (
                  <button
                    key={step}
                    type="button"
                    disabled={savingPage}
                    onClick={() => bumpProgress(step)}
                    className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center px-2.5 text-xs font-semibold tabular-nums disabled:opacity-40 sm:min-h-0 sm:min-w-0 sm:h-7 sm:px-2 sm:text-[11px]"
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
                  className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-2.5 text-xs text-[#c4cbe0] disabled:opacity-40 sm:min-h-0 sm:h-7 sm:text-[11px]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>撤销</span>
                </button>
                <button
                  type="button"
                  disabled={savingPage}
                  onClick={() => void handleSaveProgress()}
                  className={`inline-flex min-h-[40px] items-center gap-1 px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:h-7 sm:px-2.5 sm:text-[11px] ${
                    willFinish
                      ? 'btn-mint'
                      : deltaPages > 0
                        ? 'btn-mango'
                        : 'btn-secondary'
                  }`}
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
              <span className="text-[11px] tabular-nums text-[#98a2be]">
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
          <div className="tactile-well mt-2.5 space-y-2 rounded-xl px-3 py-2.5">
            <BookProgressSlider
              totalPages={safeTotal}
              savedPage={book.current_page}
              draftPage={draftPage}
              unitMode={unitMode}
              disabled={savingPage}
              onChangePage={setDraftPage}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center rounded-xl border border-white/[0.08] bg-[#1d202e] p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setUnitMode('page')}
                  className={`min-h-[40px] rounded-lg px-3 font-semibold transition sm:min-h-0 sm:h-7 sm:px-2.5 sm:text-[11px] ${
                    unitMode === 'page'
                      ? 'bg-[#2b3148] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                      : 'text-[#98a2be] hover:text-[#f7f8fc]'
                  }`}
                >
                  页数
                </button>
                <button
                  type="button"
                  onClick={() => setUnitMode('percent')}
                  className={`min-h-[40px] rounded-lg px-3 font-semibold transition sm:min-h-0 sm:h-7 sm:px-2.5 sm:text-[11px] ${
                    unitMode === 'percent'
                      ? 'bg-[#2b3148] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                      : 'text-[#98a2be] hover:text-[#f7f8fc]'
                  }`}
                >
                  %
                </button>
              </div>

              <div className="input-obsidian inline-flex h-10 items-center rounded-xl px-2.5 sm:h-8">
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
                  className="w-14 bg-transparent text-right text-xs font-semibold tabular-nums text-[#f7f8fc] focus:outline-none"
                />
                <span className="ml-1 font-mono text-[11px] tabular-nums text-[#98a2be]">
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
  bookTocMap = {},
  loading,
  onAddBook,
  onEditBook,
  onOpenTocModal,
  onTriggerOutputLaunch,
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
    <section aria-label="在读书架" className="space-y-3.5">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-0.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <BookMarked className="h-4 w-4 shrink-0 text-[#ffb627]" />
            <h2 className="text-[15px] font-bold tracking-tight text-[#f7f8fc]">
              在读书架
            </h2>
            {books.length > 0 && (
              <span className="font-mono text-xs tabular-nums text-[#98a2be]">
                在读 {readingCount} · 完读 {finishedCount}
              </span>
            )}
          </div>
          {books.length > 0 && (
            <p className="mt-0.5 text-xs text-[#98a2be]">
              以章节 + 1–3 句核心收获为主，同步写入 Notion / Sheets / Docs · 页码完全选填
            </p>
          )}
        </div>

        {/* Filter Pills */}
        {showStatusFilters && (
          <div className="tactile-well flex flex-wrap items-center gap-1 rounded-xl p-1">
            {filterTabs
              .filter((tab) => tab.id === 'all' || tab.count > 0)
              .map((tab) => {
                const active = effectiveFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition sm:min-h-0 sm:h-7 sm:px-2.5 ${
                      active
                        ? 'bg-[#252a3d] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_2px_6px_rgba(0,0,0,0.35)]'
                        : 'text-[#98a2be] hover:text-[#f7f8fc]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono text-[11px] tabular-nums opacity-80">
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
        <div className="h-28 animate-pulse rounded-2xl bg-white/[0.04]" />
      ) : visibleBooks.length === 0 ? (
        <div className="tactile-card flex flex-col gap-4 rounded-2xl p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex min-w-0 items-center gap-4">
            <EmptyBookshelfSvg />
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#f7f8fc]">
                {books.length === 0
                  ? '书架正等着第一本在读书'
                  : '当前筛选下暂无书籍'}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#98a2be]">
                {books.length === 0
                  ? '添一本书开始记录章节推进与 1–3 句核心收获，页码完全选填。'
                  : '可切换上方状态筛选或添加一本新书。'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onAddBook}
            className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-4 text-xs sm:min-h-0 sm:h-9"
          >
            <BookPlus className="h-3.5 w-3.5 text-[#ffb627]" />
            <span>+ 添加第一本在读书</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3.5">
          {visibleBooks.map((book) => (
            <BookRowCard
              key={book.id}
              book={book}
              chapterInfo={bookChapters[normalizeBookKey(book.title)] ?? null}
              tocChapters={bookTocMap[normalizeBookKey(book.title)] ?? []}
              onEdit={onEditBook}
              onOpenToc={onOpenTocModal}
              onTriggerOutputLaunch={onTriggerOutputLaunch}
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
