'use client';

import { useRef, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  BookPlus,
  Check,
  Loader2,
  Pencil,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type { ApiErrorResponse, BookItem, BookStatus } from '@/types/compound';
import {
  BOOK_FINISHED_BONUS_XP,
  BOOK_PROGRESS_XP,
  BOOK_STATUS_META,
  computeBookProgressPercent,
  formatCompactTimestamp,
  type PatchBookExtendedResponse,
} from './types';

type InputUnitMode = 'page' | 'percent';
type ShelfFilter = 'reading' | 'wishlist' | 'finished' | 'all';

interface BookshelfSectionProps {
  books: BookItem[];
  loading: boolean;
  onAddBook: () => void;
  onEditBook: (book: BookItem) => void;
  onBookUpdated: (res: PatchBookExtendedResponse) => void;
  onUnauthorized: () => void;
  onToast: (msg: string, xp?: number) => void;
}

// ============================================================================
// Touch-Friendly Directional-Lock Progress Slider (Never Fights Mobile Scroll)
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
      return Math.max(1, Math.min(safeTotal - 1, Math.round((snappedPct / 100) * safeTotal)));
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
        // 判定为竖向页面滚动，让浏览器原生 pan-y 接管，不抢滚动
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

  function finishPointer(e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;

    // 移动端轻点进度条（未滑动也没有竖滚）：直接跳至点击位置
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

  return (
    <div className="relative py-1">
      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label="拖拽更新阅读进度"
        aria-valuemin={0}
        aria-valuemax={safeTotal}
        aria-valuenow={draftPage}
        aria-valuetext={`${draftPct}%（第 ${draftPage} / ${safeTotal} 页）`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => finishPointer(e, false)}
        onPointerCancel={(e) => finishPointer(e, true)}
        onKeyDown={handleKeyDown}
        className="group relative flex h-10 w-full cursor-pointer touch-pan-y select-none items-center focus:outline-none"
      >
        {/* Background Rail */}
        <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-zinc-800/95 ring-1 ring-inset ring-white/[0.04]">
          {/* Base Saved Fill */}
          <div
            className={`absolute inset-y-0 left-0 rounded-full transition-[width] ${
              dragging ? 'duration-0' : 'duration-150'
            } ${
              isComplete
                ? 'bg-gradient-to-r from-emerald-500 to-emerald-400'
                : 'bg-gradient-to-r from-amber-600/90 to-amber-400/90'
            }`}
            style={{ width: `${baseFillWidth}%` }}
          />

          {/* Newly Advanced Gain Segment */}
          {gainWidth > 0 && (
            <div
              className={`absolute inset-y-0 rounded-r-full transition-[width] ${
                dragging ? 'duration-0' : 'duration-150'
              } ${
                isComplete
                  ? 'bg-emerald-300 shadow-[0_0_12px_rgba(52,211,153,0.65)]'
                  : 'bg-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.65)]'
              }`}
              style={{
                left: `${gainLeft}%`,
                width: `${gainWidth}%`,
              }}
            />
          )}
        </div>

        {/* Thumb Handle */}
        <div
          className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 transition-transform ${
            dragging ? 'scale-115 duration-0' : 'duration-150 group-hover:scale-105'
          }`}
          style={{ left: `${draftPct}%` }}
        >
          {/* Floating Dragging Bubble */}
          {dragging && (
            <div className="absolute -top-9 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-lg border border-amber-400/40 bg-zinc-950/95 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-amber-200 shadow-lg">
              {draftPct}% · {draftPage}页
              {deltaPages > 0 ? ` (+${deltaPages})` : ''}
            </div>
          )}

          <div
            className={`flex h-5 w-5 items-center justify-center rounded-full border-2 border-zinc-950 shadow-md ${
              isComplete
                ? 'bg-emerald-300 ring-4 ring-emerald-400/20'
                : 'bg-amber-300 ring-4 ring-amber-400/18'
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-zinc-950/80" />
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// Single Horizontal Book Card
// ============================================================================

interface BookRowCardProps {
  book: BookItem;
  onEdit: (book: BookItem) => void;
  onUpdated: (res: PatchBookExtendedResponse) => void;
  onUnauthorized: () => void;
  onToast: (msg: string, xp?: number) => void;
}

function BookRowCard({
  book,
  onEdit,
  onUpdated,
  onUnauthorized,
  onToast,
}: BookRowCardProps) {
  const [draftPage, setDraftPage] = useState<number>(book.current_page);
  const [unitMode, setUnitMode] = useState<InputUnitMode>('page');
  const [saving, setSaving] = useState(false);

  // Sync draft when server value changes externally (e.g., edit modal saved)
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
  const hasChanges = draftPage !== book.current_page;
  const willFinish =
    deltaPages > 0 && draftPage >= safeTotal && book.status !== 'finished';
  const expectedXp =
    deltaPages > 0
      ? BOOK_PROGRESS_XP + (willFinish ? BOOK_FINISHED_BONUS_XP : 0)
      : 0;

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
          Math.max(1, Math.min(safeTotal - 1, Math.round((clampedPct / 100) * safeTotal))),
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
          Math.max(0, Math.min(safeTotal - 1, Math.round((nextPct / 100) * safeTotal))),
        );
      }
    } else {
      setDraftPage(Math.max(0, Math.min(safeTotal, draftPage + amount)));
    }
  }

  async function handleSaveProgress() {
    if (!hasChanges || saving) return;
    setSaving(true);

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
      setSaving(false);
    }
  }

  async function handleStartReadingWishlist() {
    if (saving) return;
    setSaving(true);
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
        onToast(
          data && !data.ok && data.error ? data.error : '切换状态失败',
        );
        return;
      }
      onUpdated(data);
      onToast(`《${data.book.title}》已移入在读书架`);
    } catch {
      onToast('网络异常，操作未完成');
    } finally {
      setSaving(false);
    }
  }

  const statusMeta = BOOK_STATUS_META[book.status];
  const isFinishedVisual = draftPct >= 100 || book.status === 'finished';

  return (
    <article
      className={`surface-card rounded-2xl border p-4 transition-colors sm:p-5 ${
        hasChanges
          ? willFinish
            ? 'border-emerald-400/45 shadow-[0_0_24px_-12px_rgba(16,185,129,0.45)]'
            : 'border-amber-400/45 shadow-[0_0_24px_-12px_rgba(245,158,11,0.4)]'
          : book.status === 'finished'
            ? 'border-emerald-500/20'
            : 'border-zinc-800/90 hover:border-zinc-700/90'
      }`}
    >
      {/* Top Row: Book Info + Large Percentage Readout */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-[15px] font-semibold tracking-tight text-zinc-100 sm:text-base">
              《{book.title}》
            </h3>
            {book.category && (
              <span className="inline-flex shrink-0 items-center rounded-md border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                {book.category}
              </span>
            )}
            {book.status !== 'reading' && (
              <span
                className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-[10px] font-medium ${statusMeta.badgeClass}`}
              >
                {statusMeta.label}
              </span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-400">
            {book.author ? (
              <span className="truncate">{book.author}</span>
            ) : (
              <span className="text-zinc-500">未填写作者</span>
            )}
            <span className="text-zinc-700">·</span>
            <span className="font-mono text-[11px] tabular-nums text-zinc-400">
              {hasChanges ? (
                <>
                  <span className="text-zinc-500">{book.current_page}</span>
                  <span className="mx-1 text-zinc-600">→</span>
                  <span className="font-semibold text-amber-300">
                    {draftPage}
                  </span>
                  <span className="text-zinc-500"> / {safeTotal} 页</span>
                </>
              ) : (
                <>
                  第 {book.current_page} / {safeTotal} 页
                </>
              )}
            </span>
            {deltaPages > 0 && (
              <span
                className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                  willFinish
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-amber-500/15 text-amber-300'
                }`}
              >
                +{deltaPages}页
              </span>
            )}
          </div>
        </div>

        {/* Big Percentage + Edit Icon */}
        <div className="flex shrink-0 items-center gap-2">
          <div className="text-right">
            <div
              className={`font-mono text-2xl font-bold leading-none tracking-tight tabular-nums sm:text-[28px] ${
                isFinishedVisual
                  ? 'text-emerald-400'
                  : hasChanges
                    ? 'text-amber-300'
                    : 'text-zinc-100'
              }`}
            >
              {draftPct}
              <span className="ml-0.5 text-sm font-medium text-zinc-500">%</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onEdit(book)}
            aria-label={`编辑《${book.title}》`}
            title="编辑书籍信息"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800/90 bg-zinc-900/80 text-zinc-500 transition hover:border-zinc-700 hover:text-zinc-200"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Middle Row: Smooth Touch-Friendly Progress Slider */}
      <div className="mt-2.5">
        <BookProgressSlider
          totalPages={safeTotal}
          savedPage={book.current_page}
          draftPage={draftPage}
          unitMode={unitMode}
          disabled={saving}
          onChangePage={setDraftPage}
        />
      </div>

      {/* Bottom Row: Unit Toggle + Quick Step Controls (Left) & Contextual Save CTA (Right) */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2.5">
        {/* Left: Page / Percent Mode + Quick Micro-Bumps */}
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Segmented unit switch */}
          <div className="inline-flex items-center rounded-lg border border-zinc-800 bg-zinc-950/90 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setUnitMode('page')}
              className={`rounded-md px-2 py-0.5 font-medium transition ${
                unitMode === 'page'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              页数
            </button>
            <button
              type="button"
              onClick={() => setUnitMode('percent')}
              className={`rounded-md px-2 py-0.5 font-medium transition ${
                unitMode === 'percent'
                  ? 'bg-zinc-800 text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              %
            </button>
          </div>

          {/* Direct numeric input */}
          <div className="inline-flex h-7 items-center rounded-lg border border-zinc-800 bg-zinc-950/90 px-2">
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
              className="w-11 bg-transparent text-right font-mono text-xs tabular-nums text-zinc-100 focus:outline-none"
            />
            <span className="ml-1 font-mono text-[10px] text-zinc-500">
              {unitMode === 'percent' ? '%' : `/${safeTotal}`}
            </span>
          </div>

          {/* Quick Bump Buttons */}
          {book.status !== 'finished' && draftPage < safeTotal && (
            <div className="flex items-center gap-1">
              {(unitMode === 'percent' ? [5, 10] : [10, 25]).map((step) => (
                <button
                  key={step}
                  type="button"
                  disabled={saving}
                  onClick={() => bumpProgress(step)}
                  className="inline-flex h-7 items-center rounded-lg border border-zinc-800/90 bg-zinc-900/75 px-2 font-mono text-[11px] font-medium text-zinc-300 transition hover:border-amber-500/35 hover:bg-amber-500/10 hover:text-amber-200 active:scale-95 disabled:opacity-40"
                >
                  +{step}
                  {unitMode === 'percent' ? '%' : '页'}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Bottom-Right Floating Save Button or Quiet Status */}
        <div className="ml-auto flex items-center gap-2">
          {hasChanges ? (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => setDraftPage(book.current_page)}
                aria-label="撤销进度拖动"
                className="inline-flex h-9 items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-400 transition hover:text-zinc-200 disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>撤销</span>
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveProgress()}
                className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition active:scale-[0.98] disabled:opacity-50 ${
                  willFinish
                    ? 'bg-gradient-to-r from-emerald-400 to-amber-300 text-zinc-950 shadow-[0_6px_20px_-4px_rgba(16,185,129,0.55)] hover:brightness-105'
                    : deltaPages > 0
                      ? 'bg-amber-500 text-zinc-950 shadow-[0_6px_18px_-4px_rgba(245,158,11,0.5)] hover:bg-amber-400'
                      : 'border border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
                }`}
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : willFinish ? (
                  <Trophy className="h-3.5 w-3.5" />
                ) : deltaPages > 0 ? (
                  <Sparkles className="h-3.5 w-3.5" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                <span>
                  {willFinish
                    ? `完读打卡 +${expectedXp} XP`
                    : deltaPages > 0
                      ? `保存进度 +${expectedXp} XP`
                      : '保存修正'}
                </span>
              </button>
            </>
          ) : book.status === 'wishlist' ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleStartReadingWishlist()}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 text-[11px] font-semibold text-amber-300 transition hover:bg-amber-500/20"
            >
              <Play className="h-3 w-3 fill-amber-300" />
              <span>移入在读</span>
            </button>
          ) : (
            <span className="font-mono text-[11px] text-zinc-500">
              {book.status === 'finished'
                ? `已完读 · ${formatCompactTimestamp(book.updated_at)}`
                : `更新于 ${formatCompactTimestamp(book.updated_at)}`}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}

// ============================================================================
// Bookshelf Section Container
// ============================================================================

export function BookshelfSection({
  books,
  loading,
  onAddBook,
  onEditBook,
  onBookUpdated,
  onUnauthorized,
  onToast,
}: BookshelfSectionProps) {
  const [filter, setFilter] = useState<ShelfFilter>('reading');

  const readingCount = books.filter((b) => b.status === 'reading').length;
  const wishlistCount = books.filter((b) => b.status === 'wishlist').length;
  const finishedCount = books.filter((b) => b.status === 'finished').length;

  // 若用户在「在读」筛选下没有在读书籍，但书架有其他书，则平滑展示全部避免空白困惑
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

  return (
    <section aria-label="在读书架" className="space-y-3">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-0.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-400">
            <BookMarked className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-zinc-100 sm:text-base">
                在读书架
              </h2>
              <span className="rounded-full border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-zinc-400">
                在读 {readingCount} · 完读 {finishedCount}
              </span>
            </div>
            <p className="text-[11px] text-zinc-500">
              拖动进度条 2 秒打卡 +20 XP · 完读 100% 额外奖励 +50 XP
            </p>
          </div>
        </div>

        {/* Filter Pills */}
        {books.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-1">
            {filterTabs.map((tab) => {
              const active = effectiveFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono text-[10px] tabular-nums opacity-75">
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
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="h-36 animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50"
            />
          ))}
        </div>
      ) : visibleBooks.length === 0 ? (
        /* Empty State */
        <div className="surface-card flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 px-5 py-8 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-amber-500/25 bg-amber-500/10 text-amber-400">
            <BookOpen className="h-5 w-5" />
          </div>
          <h3 className="text-sm font-semibold text-zinc-200">
            {books.length === 0
              ? '书架还是空的，放上你正在读的第一本书'
              : `当前「${
                  filterTabs.find((t) => t.id === effectiveFilter)?.label ?? ''
                }」分类下暂无书籍`}
          </h3>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-500">
            不再干挂计时器——每次合上书或退出微信读书，进来拖一下进度条，2 秒记录真实推进并获得 +20 XP 正反馈。
          </p>
          <button
            type="button"
            onClick={onAddBook}
            className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
          >
            <BookPlus className="h-3.5 w-3.5" />
            <span>添加第一本在读书</span>
          </button>
        </div>
      ) : (
        /* Book Cards List */
        <div className="space-y-3">
          {visibleBooks.map((book) => (
            <BookRowCard
              key={book.id}
              book={book}
              onEdit={onEditBook}
              onUpdated={onBookUpdated}
              onUnauthorized={onUnauthorized}
              onToast={onToast}
            />
          ))}
        </div>
      )}
    </section>
  );
}
