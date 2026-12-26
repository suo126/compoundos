'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  BookPlus,
  BrainCircuit,
  Check,
  ChevronRight,
  ClipboardPaste,
  Inbox,
  Layers,
  RefreshCw,
  Settings2,
  Sparkles,
  Timer,
} from 'lucide-react';
import {
  API_CACHE_KEYS,
  fetchCachedJson,
  getCachedApiData,
  invalidateApiCache,
} from '@/lib/client-cache';
import { useWorkbenchPreferences } from '@/lib/preferences';
import { buildInterrogationPrompt } from '@/lib/prompts';
import { buildChapterSocraticPrompt, matchChapterByProgress } from '@/lib/book-toc';
import { useBookTocStore } from '@/lib/v8-storage';
import type {
  ApiErrorResponse,
  BookItem,
  CheckoutResponse,
  ReadingInboxItem,
  TabCommonProps,
} from '@/types/compound';
import { AiLaunchBar } from '@/components/AiLaunchBar';
import { PillarEmblemSvg } from '@/components/TactileIcons';
import { copyTextToClipboard, isValidHttpUrl } from '@/components/ui-meta';
import { BookshelfSection } from '@/components/reading/BookshelfSection';
import { InsightInbox } from '@/components/reading/InsightInbox';
import { MentalModelsWall } from '@/components/reading/MentalModelsWall';
import {
  ReadingOutputLaunchCard,
  type ReadingOutputLaunchContext,
} from '@/components/reading/ReadingOutputLaunchCard';

const BookTocModal = dynamic(
  () =>
    import('@/components/reading/BookTocModal').then((m) => m.BookTocModal),
  { ssr: false },
);
import {
  computeBookProgressPercent,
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

const BookFormModal = dynamic(
  () =>
    import('@/components/reading/BookFormModal').then((m) => m.BookFormModal),
  { ssr: false },
);

type ReadingSectionView = 'all' | 'shelf' | 'models';

const GEMINI_APP_URL = 'https://gemini.google.com/app';

function extractHostname(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function extractChapterNumber(chapterLabel: string | undefined): number | null {
  if (!chapterLabel) return null;
  const match = chapterLabel.match(/(\d+)/);
  if (!match?.[1]) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num > 0 ? num : null;
}

export const ReadingTab = memo(function ReadingTab({
  dashboard,
  onRefresh,
  onStartFocus,
  onOpenCheckout,
  onOpenSettings,
  onToast,
}: TabCommonProps) {
  const prefs = useWorkbenchPreferences();
  const { bookTocMap, saveBookToc } = useBookTocStore();
  const initialCached = getCachedApiData<ReadingOverviewResponse>(
    API_CACHE_KEYS.readingOverview,
  );

  const [sectionView, setSectionView] = useState<ReadingSectionView>('shelf');
  const [books, setBooks] = useState<BookItem[]>(() =>
    initialCached ? sortBookshelf(initialCached.books ?? []) : [],
  );
  const [bookChapters, setBookChapters] = useState<
    Record<string, BookChapterSnapshot>
  >(() =>
    initialCached
      ? mergeBookChapterMaps(initialCached.book_chapters, loadLocalBookChapters())
      : {},
  );
  const [inbox, setInbox] = useState<ReadingInboxItem[]>(
    () => initialCached?.inbox ?? [],
  );
  const [processedInboxCount, setProcessedInboxCount] = useState(
    () => initialCached?.processed_inbox_count ?? 0,
  );
  const [models, setModels] = useState<MentalModelCard[]>(
    () => initialCached?.models ?? [],
  );
  const [loading, setLoading] = useState(!initialCached);
  const [refreshing, setRefreshing] = useState(false);
  const [warning, setWarning] = useState<string | null>(
    () => initialCached?.warning ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [bookModalState, setBookModalState] = useState<{
    open: boolean;
    editingBook: BookItem | null;
  }>({ open: false, editingBook: null });
  const [tocModalBook, setTocModalBook] = useState<BookItem | null>(null);
  const [outputLaunchCtx, setOutputLaunchCtx] =
    useState<ReadingOutputLaunchContext | null>(null);
  const [quickThoughts, setQuickThoughts] = useState('');
  const [quickConfusion, setQuickConfusion] = useState('');

  const inboxSectionRef = useRef<HTMLDivElement | null>(null);
  const modelsSectionRef = useRef<HTMLDivElement | null>(null);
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
    async (options?: { silent?: boolean; force?: boolean }) => {
      if (!options?.silent) {
        setRefreshing(true);
      }
      try {
        const res = await fetchCachedJson<
          ReadingOverviewResponse | ApiErrorResponse
        >(API_CACHE_KEYS.readingOverview, {
          staleMs: 45_000,
          force: options?.force ?? true,
        });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }

        const data = res.data;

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

  const prevLootSigRef = useRef(readingThinkingLootSignature);

  // 首次挂载复用共享缓存，外部结账新增 reading/thinking 战利品时强制静默刷新
  useEffect(() => {
    let cancelled = false;
    const lootChanged = prevLootSigRef.current !== readingThinkingLootSignature;
    prevLootSigRef.current = readingThinkingLootSignature;

    async function loadOverview() {
      try {
        const res = await fetchCachedJson<
          ReadingOverviewResponse | ApiErrorResponse
        >(API_CACHE_KEYS.readingOverview, {
          staleMs: 45_000,
          force: lootChanged,
        });
        if (cancelled) return;
        if (res.status === 401) {
          handleUnauthorized();
          setLoading(false);
          return;
        }

        const data = res.data;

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

  // ==========================================================================
  // Real Knowledge Internalization Funnel Telemetry
  // ==========================================================================

  const readingBooks = useMemo(
    () => books.filter((b) => b.status === 'reading'),
    [books],
  );
  const primaryBook = readingBooks[0] ?? null;
  const primaryBookKey = primaryBook ? normalizeBookKey(primaryBook.title) : '';
  const primaryBookChapter = primaryBook
    ? bookChapters[primaryBookKey]?.chapter ?? null
    : null;
  const primaryBookToc = useMemo(
    () => (primaryBookKey ? bookTocMap[primaryBookKey] ?? [] : []),
    [bookTocMap, primaryBookKey],
  );
  const primaryMatchedChapters = useMemo(
    () =>
      primaryBook
        ? matchChapterByProgress(primaryBookToc, {
            startPage: primaryBook.current_page > 0 ? primaryBook.current_page : null,
            chapter: primaryBookChapter,
          })
        : [],
    [primaryBook, primaryBookChapter, primaryBookToc],
  );
  const resumePrompt = useMemo(
    () =>
      primaryBook
        ? buildChapterSocraticPrompt({
            bookTitle: primaryBook.title,
            matchedChapters: primaryMatchedChapters,
            chapterLabel:
              primaryMatchedChapters.length > 0
                ? primaryMatchedChapters
                    .map((m) => `${m.chapter}《${m.title}》`)
                    .join(' / ')
                : primaryBookChapter || '当前在读章节',
            pageRangeLabel:
              primaryBook.current_page > 0
                ? `第 ${primaryBook.current_page}/${primaryBook.total_pages} 页`
                : undefined,
            rawThoughts: quickThoughts,
            confusion: quickConfusion,
          })
        : '',
    [
      primaryBook,
      primaryBookChapter,
      primaryMatchedChapters,
      quickConfusion,
      quickThoughts,
    ],
  );
  const finishedBooksCount = useMemo(
    () => books.filter((b) => b.status === 'finished').length,
    [books],
  );
  const wishlistCount = useMemo(
    () => books.filter((b) => b.status === 'wishlist').length,
    [books],
  );

  const readingProgressStats = useMemo(() => {
    if (readingBooks.length === 0) {
      return { avgPercent: 0, chapterTrackedCount: 0 };
    }
    let sumPct = 0;
    let chapterTrackedCount = 0;

    for (const book of readingBooks) {
      const snapshot = bookChapters[normalizeBookKey(book.title)];
      if (snapshot?.chapter) {
        chapterTrackedCount += 1;
      }
      if (book.current_page > 0 && book.total_pages > 0) {
        sumPct += computeBookProgressPercent(
          book.current_page,
          book.total_pages,
        );
      } else if (snapshot?.chapter) {
        const chNum = extractChapterNumber(snapshot.chapter);
        sumPct += chNum ? Math.min(85, chNum * 10) : 15;
      }
    }

    return {
      avgPercent: Math.max(0, Math.min(99, Math.round(sumPct / readingBooks.length))),
      chapterTrackedCount,
    };
  }, [bookChapters, readingBooks]);

  const distilledModels = useMemo(
    () => models.filter((m) => !isQuickReadingLogCard(m)),
    [models],
  );
  const distilledModelsCount = distilledModels.length;
  const readingModelsCount = useMemo(
    () => distilledModels.filter((m) => m.pillar === 'reading').length,
    [distilledModels],
  );
  const thinkingModelsCount = distilledModelsCount - readingModelsCount;

  const totalCapturedInbox = inbox.length + processedInboxCount;
  const inboxArchivePercent =
    totalCapturedInbox > 0
      ? Math.round((processedInboxCount / totalCapturedInbox) * 100)
      : 0;
  const readingModelRatioPercent =
    distilledModelsCount > 0
      ? Math.round((readingModelsCount / distilledModelsCount) * 100)
      : 0;
  const thinkingModelRatioPercent =
    distilledModelsCount > 0 ? 100 - readingModelRatioPercent : 0;
  const shelfFinishPercent =
    books.length > 0 ? Math.round((finishedBooksCount / books.length) * 100) : 0;

  const readingFocusDefault = prefs.focus_defaults.reading;
  const readingSiteUrl = prefs.reading_site_url.trim();
  const hasReadingSiteUrl = isValidHttpUrl(readingSiteUrl);
  const readingSiteHost = hasReadingSiteUrl
    ? extractHostname(readingSiteUrl)
    : null;

  const progress = dashboard?.pillars.reading;
  const focusedMinutes = progress?.focused_minutes ?? 0;
  const targetMinutes = progress?.target_minutes ?? 60;
  const focusPercent = Math.max(
    0,
    Math.min(100, Math.round(progress?.completion_percent ?? 0)),
  );
  const focusCompleted = Boolean(progress?.completed);

  // ==========================================================================
  // Handlers
  // ==========================================================================

  function handleFunnelJump(target: 'shelf' | 'inbox' | 'models') {
    if (target === 'shelf') {
      setSectionView('shelf');
      return;
    }
    if (target === 'inbox') {
      setSectionView('shelf');
      window.setTimeout(() => {
        inboxSectionRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }, 60);
      return;
    }
    setSectionView('models');
    window.setTimeout(() => {
      modelsSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 60);
  }

  function handleBookUpdated(res: PatchBookExtendedResponse) {
    invalidateApiCache([
      API_CACHE_KEYS.readingOverview,
      API_CACHE_KEYS.weeklyInsights,
    ]);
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
    invalidateApiCache([API_CACHE_KEYS.readingOverview]);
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
      invalidateApiCache([API_CACHE_KEYS.dashboard]);
      void onRefresh();
    }
  }

  function handleChapterLogged(
    snapshot: BookChapterSnapshot,
    res: CheckoutResponse,
  ) {
    invalidateApiCache([
      API_CACHE_KEYS.readingOverview,
      API_CACHE_KEYS.dashboard,
    ]);
    const key = normalizeBookKey(snapshot.book_title);
    if (key) {
      setBookChapters((prev) => ({ ...prev, [key]: snapshot }));
    }
    if (res.xp_earned > 0) {
      void onRefresh();
    }
    void fetchOverview({ silent: true, force: true });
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
          ? `已复制《${book.title}》${chapter ? `· ${chapter} ` : ''}拷问提示词，点「去 Gemini」可直接粘贴`
          : '已复制阅读章节拷问提示词，点「去 Gemini」可直接粘贴',
      );
      window.setTimeout(() => setCopiedPrompt(false), 6000);
    }
  }

  function handleBookModalDeleted(bookId: string) {
    invalidateApiCache([
      API_CACHE_KEYS.readingOverview,
      API_CACHE_KEYS.weeklyInsights,
    ]);
    setBooks((prev) => prev.filter((b) => b.id !== bookId));
    onToast('已从书架移除该书籍');
  }

  function handleInboxCreated(res: CreateReadingInboxExtendedResponse) {
    invalidateApiCache([API_CACHE_KEYS.readingOverview]);
    setInbox((prev) => [res.item, ...prev]);
    void onRefresh();
  }

  function handleInboxArchived(archivedIds: string[]) {
    invalidateApiCache([
      API_CACHE_KEYS.readingOverview,
      API_CACHE_KEYS.weeklyInsights,
    ]);
    const idSet = new Set(archivedIds);
    setInbox((prev) => prev.filter((item) => !idSet.has(item.id)));
    setProcessedInboxCount((c) => c + archivedIds.length);
  }

  async function handleInboxPromoted(promotedIds: string[]) {
    const idSet = new Set(promotedIds);
    setInbox((prev) => prev.filter((item) => !idSet.has(item.id)));
    setProcessedInboxCount((c) => c + promotedIds.length);
    invalidateApiCache([API_CACHE_KEYS.readingOverview, API_CACHE_KEYS.dashboard]);
    await Promise.all([
      fetchOverview({ silent: true, force: true }),
      Promise.resolve(onRefresh()),
    ]);
  }

  function handleInboxDeleted(deletedId: string) {
    invalidateApiCache([
      API_CACHE_KEYS.readingOverview,
      API_CACHE_KEYS.weeklyInsights,
    ]);
    setInbox((prev) => prev.filter((item) => item.id !== deletedId));
  }

  async function handleManualRefresh() {
    await Promise.all([fetchOverview(), Promise.resolve(onRefresh())]);
    onToast('已同步书架、闪记箱与思维模型墙');
  }

  return (
    <div className="min-w-0 space-y-5">
      {/* ================================================================== */}
      {/* 1. Compact Tactile Header (Tactile Dopamine Studio)                */}
      {/* ================================================================== */}
      <header
        aria-label="阅读与思维极速操作区"
        className="space-y-3 border-b border-white/[0.09] pb-4"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Left Identity + Inline Counters */}
          <div className="flex min-w-0 items-center gap-3">
            <PillarEmblemSvg pillar="reading" className="h-10 w-10" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold tracking-tight text-[#f7f8fc] sm:text-2xl">
                  阅读与思维
                </h1>
                {focusCompleted && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#2dd4a8]/35 bg-[#2dd4a8]/14 px-2 py-0.5 text-[11px] font-bold text-[#74edd0]">
                    <Check className="h-3 w-3 stroke-[2.8]" />
                    <span>今日已达标</span>
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs tabular-nums text-[#aeb6cc]">
                <span>
                  今日{' '}
                  <strong className="font-bold text-[#f7f8fc]">
                    {focusedMinutes}
                  </strong>
                  /{targetMinutes}m
                </span>
                <span className="text-white/25" aria-hidden="true">
                  ·
                </span>
                <span>
                  在读{' '}
                  <strong className="font-bold text-[#f7f8fc]">
                    {readingBooks.length}
                  </strong>{' '}
                  本
                </span>
                <span className="text-white/25" aria-hidden="true">
                  ·
                </span>
                <span>
                  闪记{' '}
                  <strong className="font-bold text-[#6eb8ff]">
                    {inbox.length}
                  </strong>{' '}
                  条
                </span>
                <span className="text-white/25" aria-hidden="true">
                  ·
                </span>
                <span>
                  模型{' '}
                  <strong className="font-bold text-[#ffd275]">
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
              className="btn-primary inline-flex min-h-[40px] min-w-[40px] shrink-0 whitespace-nowrap items-center justify-center gap-1.5 px-3.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-9"
            >
              <BookPlus className="h-3.5 w-3.5 shrink-0" />
              <span>添书 / 记进度</span>
            </button>

            {hasReadingSiteUrl && (
              <a
                href={readingSiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 whitespace-nowrap items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-9"
              >
                <span>打开阅读站</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
                {readingSiteHost && (
                  <span className="hidden rounded-md bg-white/[0.08] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#c4cbe0] xl:inline">
                    {readingSiteHost}
                  </span>
                )}
              </a>
            )}

            <button
              type="button"
              onClick={() => onStartFocus('reading', 2)}
              title="2 分钟破冰版：翻开书读 1 页即可起势"
              className="btn-mango inline-flex min-h-[40px] min-w-[40px] shrink-0 whitespace-nowrap items-center justify-center gap-1 px-3 text-xs font-extrabold sm:min-h-0 sm:min-w-0 sm:h-9"
            >
              <Timer className="h-3.5 w-3.5 shrink-0" />
              <span>2m 破冰</span>
            </button>

            <button
              type="button"
              onClick={() => onStartFocus('reading', readingFocusDefault)}
              title={`开启 ${readingFocusDefault} 分钟深度阅读番茄钟（今日已专注 ${focusedMinutes}/${targetMinutes}m）`}
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 whitespace-nowrap items-center justify-center gap-1.5 px-3 text-xs tabular-nums sm:min-h-0 sm:min-w-0 sm:h-9"
            >
              <Timer className="h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
              <span>专注 {readingFocusDefault}m</span>
            </button>

            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleCopyReadingInterrogationPrompt()}
                title="可选辅助：复制本章 Gemini 拷问提示词，粘贴到 Gemini 对话"
                className={`inline-flex min-h-[40px] min-w-[40px] shrink-0 whitespace-nowrap items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-9 ${
                  copiedPrompt ? 'btn-mint' : 'btn-secondary'
                }`}
              >
                {copiedPrompt ? (
                  <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.5]" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
                )}
                <span>{copiedPrompt ? '已复制拷问' : 'Gemini 拷问'}</span>
              </button>
              <a
                href={GEMINI_APP_URL}
                target="_blank"
                rel="noopener noreferrer"
                title="在新标签页打开 Gemini"
                aria-label="打开 Gemini"
                className={`inline-flex min-h-[40px] min-w-[40px] shrink-0 whitespace-nowrap items-center justify-center gap-1 px-2.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-9 ${
                  copiedPrompt ? 'btn-mint' : 'btn-secondary'
                }`}
              >
                {copiedPrompt && <span>去 Gemini</span>}
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              </a>
            </div>

            <button
              type="button"
              onClick={() => onOpenCheckout('reading', undefined, 'gemini_json')}
              title="粘贴 Gemini 结账 JSON 一键入库并同步 Notion · Sheets · Docs"
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 whitespace-nowrap items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-9"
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
              className="btn-tertiary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-2.5 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-9"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
              <span className="hidden sm:inline">刷新</span>
            </button>

            {onOpenSettings && (
              <button
                type="button"
                onClick={() => onOpenSettings('focus')}
                aria-label="阅读与专注偏好设置"
                title="配置阅读站链接与默认专注时长"
                className="btn-tertiary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center whitespace-nowrap px-2 text-xs sm:min-h-0 sm:min-w-0 sm:h-9 sm:w-9"
              >
                <Settings2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Sleek Mango Reading Focus Progress Bar */}
        <div
          role="progressbar"
          aria-label="今日阅读专注进度"
          aria-valuenow={focusPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="tactile-well h-1.5 w-full overflow-hidden rounded-full"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#eb9f0e] to-[#ffd275] transition-[width] duration-500"
            style={{ width: `${focusPercent}%` }}
          />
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
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-7"
            >
              <RefreshCw className="h-3 w-3" />
              <span>重试</span>
            </button>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* 1.5 V8 今日 2 分钟接续卡 (Atomic Habits Obvious + Easy)            */}
      {/* ================================================================== */}
      {primaryBook && (
        <section
          aria-label="今日 2 分钟接续卡"
          className="tactile-card space-y-3 rounded-2xl border-[#ffb627]/30 p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2.5">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-[#ffb627]/35 bg-[#ffb627]/14 px-2 py-0.5 text-[11px] font-bold text-[#ffd275]">
                  今日 2 分钟接续
                </span>
                <h2 className="truncate text-sm font-extrabold text-[#f7f8fc]">
                  《{primaryBook.title}》
                </h2>
                {primaryBookChapter && (
                  <span className="rounded-md border border-white/[0.1] bg-[#131621] px-2 py-0.5 text-[11px] font-semibold text-[#c4cbe0]">
                    {primaryBookChapter}
                  </span>
                )}
              </div>
              <p className="text-xs text-[#98a2be]">
                {primaryMatchedChapters.length > 0
                  ? `目录命中：${primaryMatchedChapters
                      .map((m) => `${m.chapter}《${m.title}》`)
                      .join(' / ')}`
                  : '10 秒补填这章讲了什么或哪个地方反直觉，直接开多 AI 拷问'}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onStartFocus('reading', 2)}
                className="btn-mango inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap px-3 text-xs font-extrabold sm:min-h-[34px]"
              >
                <Timer className="h-3.5 w-3.5" />
                <span>2m 破冰读 1 页</span>
              </button>
              <button
                type="button"
                onClick={() => setTocModalBook(primaryBook)}
                className="btn-secondary inline-flex min-h-[40px] items-center whitespace-nowrap px-3 text-xs sm:min-h-[34px]"
              >
                {primaryBookToc.length > 0
                  ? `目录 ${primaryBookToc.length} 章`
                  : '配置目录'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={quickThoughts}
              onChange={(e) => setQuickThoughts(e.target.value)}
              placeholder="10 秒速填：这章讲了什么 / 哪个观点最抓人…"
              aria-label="这章讲了什么"
              className="input-obsidian min-h-[40px] w-full rounded-xl px-3 text-xs sm:min-h-[36px]"
            />
            <input
              type="text"
              value={quickConfusion}
              onChange={(e) => setQuickConfusion(e.target.value)}
              placeholder="哪个地方反直觉 / 感到困惑（选填）…"
              aria-label="哪个地方反直觉或困惑"
              className="input-obsidian min-h-[40px] w-full rounded-xl px-3 text-xs sm:min-h-[36px]"
            />
          </div>

          <AiLaunchBar
            prompt={resumePrompt}
            pillar="reading"
            label="本章定制拷问提示词"
            compact
            onOpenCheckout={onOpenCheckout}
            onToast={onToast}
            checkoutLabel="粘回结账 JSON"
          />
        </section>
      )}

      {/* Post-Progress 2-Minute Output Launch Card */}
      {outputLaunchCtx && (
        <ReadingOutputLaunchCard
          key={`${outputLaunchCtx.bookTitle}-${outputLaunchCtx.chapterLabel}-${outputLaunchCtx.pageRangeLabel ?? ''}`}
          context={outputLaunchCtx}
          onDismiss={() => setOutputLaunchCtx(null)}
          onOpenCheckout={onOpenCheckout}
          onToast={onToast}
        />
      )}

      {/* ================================================================== */}
      {/* 2. Knowledge Internalization 3-Stage Pipeline Visualization        */}
      {/* ================================================================== */}
      <section
        aria-label="知识内化漏斗"
        className="tactile-card space-y-3 rounded-2xl p-3.5 sm:p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-extrabold tracking-tight text-[#f7f8fc]">
              知识内化漏斗
            </h2>
            <span className="rounded-full border border-white/[0.09] bg-[#131621] px-2.5 py-0.5 text-[11px] font-semibold text-[#aeb6cc]">
              点击任意阶段直达对应模块
            </span>
          </div>
          <span className="font-mono text-[11px] font-semibold tabular-nums text-[#aeb6cc]">
            书架完读 {finishedBooksCount}/{books.length} ({shelfFinishPercent}%)
          </span>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-2 sm:grid-cols-[1fr_auto_1fr_auto_1fr] sm:gap-2.5">
          {/* Stage 1: 在读输入 (Mango #ffb627) */}
          <button
            type="button"
            onClick={() => handleFunnelJump('shelf')}
            className={`group flex min-h-[84px] min-w-[40px] flex-col justify-between gap-2 rounded-xl border border-b-2 p-3 text-left transition active:translate-y-[1px] ${
              sectionView === 'shelf'
                ? 'border-[#ffb627]/55 border-b-black/60 bg-[#2a2315]'
                : 'border-white/[0.08] border-b-black/45 bg-[#151824] hover:border-[#ffb627]/45 hover:bg-[#1b1f2e]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#ffd275]">
                <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
                <span>在读输入</span>
              </span>
              <span className="font-mono text-[10.5px] font-bold tabular-nums text-[#aeb6cc]">
                {readingBooks.length > 0
                  ? `均值 ${readingProgressStats.avgPercent}%`
                  : `共 ${books.length} 本`}
              </span>
            </div>

            <div>
              <div className="font-mono text-sm font-extrabold tabular-nums text-[#f7f8fc] sm:text-base">
                {readingBooks.length} 本在读
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[#98a2be]">
                {readingBooks.length > 0 &&
                readingProgressStats.chapterTrackedCount > 0
                  ? `已记章节 ${readingProgressStats.chapterTrackedCount} 本 · 想读 ${wishlistCount} 本`
                  : `完读 ${finishedBooksCount} 本 · 想读 ${wishlistCount} 本`}
              </div>
            </div>

            <div className="tactile-well h-1.5 w-full overflow-hidden rounded-full">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#eb9f0e] to-[#ffd275] transition-[width] duration-500"
                style={{ width: `${readingProgressStats.avgPercent}%` }}
              />
            </div>
          </button>

          {/* Desktop Pipeline Connector 1 -> 2 */}
          <div
            aria-hidden="true"
            className="hidden items-center justify-center sm:flex"
          >
            <ChevronRight className="h-4 w-4 text-[#98a2be]/70" />
          </div>

          {/* Stage 2: 待挖闪记 (Sky #4da6ff) */}
          <button
            type="button"
            onClick={() => handleFunnelJump('inbox')}
            className="group flex min-h-[84px] min-w-[40px] flex-col justify-between gap-2 rounded-xl border border-b-2 border-white/[0.08] border-b-black/45 bg-[#151824] p-3 text-left transition hover:border-[#4da6ff]/45 hover:bg-[#1b1f2e] active:translate-y-[1px]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#8ec8ff]">
                <Inbox className="h-3.5 w-3.5 shrink-0 text-[#4da6ff]" />
                <span>待挖闪记</span>
              </span>
              <span className="font-mono text-[10.5px] font-bold tabular-nums text-[#aeb6cc]">
                已归档 {inboxArchivePercent}%
              </span>
            </div>

            <div>
              <div className="font-mono text-sm font-extrabold tabular-nums text-[#f7f8fc] sm:text-base">
                {inbox.length} 条待深挖
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[#98a2be]">
                累计归档 {processedInboxCount}/{totalCapturedInbox} 条
              </div>
            </div>

            <div className="tactile-well h-1.5 w-full overflow-hidden rounded-full">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#328be6] to-[#6ec0ff] transition-[width] duration-500"
                style={{ width: `${inboxArchivePercent}%` }}
              />
            </div>
          </button>

          {/* Desktop Pipeline Connector 2 -> 3 */}
          <div
            aria-hidden="true"
            className="hidden items-center justify-center sm:flex"
          >
            <ChevronRight className="h-4 w-4 text-[#98a2be]/70" />
          </div>

          {/* Stage 3: 永久思维模型 (Violet + Mint #a78bfa / #2dd4a8) */}
          <button
            type="button"
            onClick={() => handleFunnelJump('models')}
            className={`group flex min-h-[84px] min-w-[40px] flex-col justify-between gap-2 rounded-xl border border-b-2 p-3 text-left transition active:translate-y-[1px] ${
              sectionView === 'models'
                ? 'border-[#a78bfa]/55 border-b-black/60 bg-[#231f3a]'
                : 'border-white/[0.08] border-b-black/45 bg-[#151824] hover:border-[#a78bfa]/50 hover:bg-[#1b1f2e]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#cbb8ff]">
                <BrainCircuit className="h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />
                <span>永久思维模型</span>
              </span>
              <span className="font-mono text-[10.5px] font-bold tabular-nums text-[#7df0d0]">
                {distilledModelsCount > 0
                  ? `${readingModelsCount}:${thinkingModelsCount}`
                  : '待提纯'}
              </span>
            </div>

            <div>
              <div className="font-mono text-sm font-extrabold tabular-nums text-[#f7f8fc] sm:text-base">
                {distilledModelsCount} 枚模型
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[#98a2be]">
                书籍深读 {readingModelsCount} · 推文/思维 {thinkingModelsCount}
              </div>
            </div>

            <div
              title={`书籍深读 ${readingModelsCount} 枚 · 推文/思维 ${thinkingModelsCount} 枚`}
              className="tactile-well flex h-1.5 w-full overflow-hidden rounded-full"
            >
              {readingModelRatioPercent > 0 && (
                <div
                  className="h-full bg-[#ffb627] transition-[width] duration-500"
                  style={{ width: `${readingModelRatioPercent}%` }}
                />
              )}
              {thinkingModelRatioPercent > 0 && (
                <div
                  className="h-full bg-[#a78bfa] transition-[width] duration-500"
                  style={{ width: `${thinkingModelRatioPercent}%` }}
                />
              )}
            </div>
          </button>
        </div>
      </section>

      {/* ================================================================== */}
      {/* 3. Tactile 3-Mode Secondary IA Switcher                            */}
      {/* ================================================================== */}
      <div className="min-w-0">
        <div
          role="tablist"
          aria-label="阅读与思维视图切换"
          className="tactile-well grid w-full grid-cols-3 items-center gap-1 rounded-xl p-1 sm:inline-flex sm:w-auto sm:rounded-full"
        >
          {(
            [
              {
                key: 'shelf',
                mobileLabel: '书架闪记',
                desktopLabel:
                  readingBooks.length + inbox.length > 0
                    ? `书架与闪记 · ${readingBooks.length}/${inbox.length}`
                    : '书架与闪记',
                icon: BookOpen,
                activeIconClass: 'text-[#ffb627]',
              },
              {
                key: 'models',
                mobileLabel: '思维模型',
                desktopLabel:
                  distilledModelsCount > 0
                    ? `思维模型馆 · ${distilledModelsCount}`
                    : '思维模型馆',
                icon: BrainCircuit,
                activeIconClass: 'text-[#a78bfa]',
              },
              {
                key: 'all',
                mobileLabel: '全景',
                desktopLabel: '全景',
                icon: Layers,
                activeIconClass: 'text-[#2dd4a8]',
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = sectionView === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSectionView(tab.key)}
                className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-[11.5px] font-bold tabular-nums transition sm:min-h-0 sm:min-w-0 sm:h-8 sm:gap-1.5 sm:rounded-full sm:px-3.5 sm:text-xs ${
                  active
                    ? 'border border-white/[0.14] border-b-2 border-b-black/50 bg-gradient-to-b from-[#2e344e] to-[#24293f] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                    : 'border border-transparent text-[#aeb6cc] hover:text-[#f7f8fc]'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    active ? tab.activeIconClass : 'text-[#98a2be]'
                  }`}
                />
                <span className="sm:hidden">{tab.mobileLabel}</span>
                <span className="hidden sm:inline">{tab.desktopLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ================================================================== */}
      {/* 4. 书架与闪记 ('shelf' | 'all')                                     */}
      {/* ================================================================== */}
      {(sectionView === 'shelf' || sectionView === 'all') && (
        <div className="min-w-0 space-y-6">
          <BookshelfSection
            books={books}
            bookChapters={bookChapters}
            bookTocMap={bookTocMap}
            loading={loading}
            onAddBook={() =>
              setBookModalState({ open: true, editingBook: null })
            }
            onEditBook={(book) =>
              setBookModalState({ open: true, editingBook: book })
            }
            onOpenTocModal={(book) => setTocModalBook(book)}
            onTriggerOutputLaunch={(ctx) => setOutputLaunchCtx(ctx)}
            onBookUpdated={handleBookUpdated}
            onChapterLogged={handleChapterLogged}
            onCopyChapterPrompt={(book, chapter) =>
              void handleCopyReadingInterrogationPrompt(book, chapter)
            }
            onUnauthorized={handleUnauthorized}
            onToast={onToast}
          />

          <div ref={inboxSectionRef}>
            <InsightInbox
              items={inbox}
              processedCount={processedInboxCount}
              readingBooks={readingBooks}
              loading={loading}
              composerTextareaRef={composerTextareaRef}
              onItemCreated={handleInboxCreated}
              onItemsArchived={handleInboxArchived}
              onInboxPromoted={handleInboxPromoted}
              onItemDeleted={handleInboxDeleted}
              onUnauthorized={handleUnauthorized}
              onToast={onToast}
            />
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* 5. 思维模型馆 ('models' | 'all')                                    */}
      {/* ================================================================== */}
      {(sectionView === 'models' || sectionView === 'all') && (
        <div ref={modelsSectionRef} className="min-w-0">
          <MentalModelsWall
            models={models}
            loading={loading}
            onOpenCheckout={(pillar) => onOpenCheckout(pillar)}
          />
        </div>
      )}

      {tocModalBook && (
        <BookTocModal
          key={tocModalBook.id}
          open={Boolean(tocModalBook)}
          book={tocModalBook}
          existingChapters={bookTocMap[normalizeBookKey(tocModalBook.title)] ?? []}
          onClose={() => setTocModalBook(null)}
          onSave={(chapters) => saveBookToc(normalizeBookKey(tocModalBook.title), chapters)}
          onToast={onToast}
        />
      )}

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
});
