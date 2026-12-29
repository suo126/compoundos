'use client';

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import dynamic from 'next/dynamic';
import {
  AlertTriangle,
  ArrowUpRight,
  BookMarked,
  BookOpen,
  BookOpenCheck,
  BookPlus,
  BrainCircuit,
  Check,
  ChevronRight,
  ClipboardPaste,
  Inbox,
  Loader2,
  RefreshCw,
  Settings2,
  Sparkles,
  Timer,
  Trash2,
} from 'lucide-react';
import {
  API_CACHE_KEYS,
  fetchCachedJson,
  getCachedApiData,
  invalidateApiCache,
} from '@/lib/client-cache';
import { useWorkbenchPreferences } from '@/lib/preferences';
import { buildInterrogationPrompt } from '@/lib/prompts';
import {
  BOOK_TOC_DRAFT_KEY,
  buildBookTocWarmupPrompt,
  buildChapterSocraticPrompt,
  extractChapterNumberFromLabel,
  getBookIdStorageKey,
  matchChapterByProgress,
  parseBookTocInput,
  parseReadingProgressQuery,
} from '@/lib/book-toc';
import { useBookTocStore } from '@/lib/learning-loop-storage';
import type {
  ApiErrorResponse,
  BookItem,
  BookTocChapter,
  CheckoutResponse,
  ReadingInboxItem,
  TabCommonProps,
} from '@/types/compound';
import { AiLaunchBar } from '@/components/AiLaunchBar';
import { PillarCueStrip } from '@/components/PillarCueStrip';
import { emitMilestoneFeedback } from '@/lib/milestone-feedback';
import { triggerParticleBurst } from '@/components/motion/MotionPrimitives';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { MoreMenu, type MoreMenuItem } from '@/components/ui/MoreMenu';
import { ModalErrorBoundary } from '@/components/ModalErrorBoundary';
import { PageHeroBanner } from '@/components/page-chrome/PageHeroBanner';
import { PillarMetricStrip } from '@/components/page-chrome/PillarMetricStrip';
import { PastelBentoGrid } from '@/components/page-chrome/PastelBentoGrid';
import {
  V12_HERO_THEMES,
  V12_PAGE_BENTO_BLUEPRINTS,
  computeReadingRings,
} from '@/lib/page-registry';
import { useRememberedSubTab } from '@/lib/use-subtab';
import {
  computeReadingShelfBadge,
  computeReadingTodayBadge,
} from '@/lib/pillar-badges';
import { copyTextToClipboard, isValidHttpUrl } from '@/lib/ui-meta';
import { BookshelfSection } from '@/components/reading/BookshelfSection';
import { InsightInbox } from '@/components/reading/InsightInbox';
import { MentalModelsWall } from '@/components/reading/MentalModelsWall';
import {
  ReadingOutputLaunchCard,
  type ReadingOutputLaunchContext,
} from '@/components/reading/ReadingOutputLaunchCard';
import {
  computeBookProgressPercent,
  isQuickReadingLogCard,
  loadLocalBookChapters,
  mergeBookChapterMaps,
  migrateBookChapterOnRename,
  normalizeBookKey,
  resolveBookChapterSnapshot,
  resolveBookTocChapters,
  saveLocalBookChapter,
  saveLocalBookChaptersMap,
  sortBookshelf,
  type BookChapterSnapshot,
  type CreateReadingInboxExtendedResponse,
  type MentalModelCard,
  type PatchBookExtendedResponse,
  type ReadingOverviewResponse,
} from '@/lib/reading-domain';

const BookTocModal = dynamic(
  () =>
    import('@/components/reading/BookTocModal').then((m) => m.BookTocModal),
  { ssr: false },
);

const BookFormModal = dynamic(
  () =>
    import('@/components/reading/BookFormModal').then((m) => m.BookFormModal),
  { ssr: false },
);

type ReadingShelfPanel = 'books' | 'inbox' | 'models';

function extractHostname(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

function serializeChaptersToText(chapters: readonly BookTocChapter[]): string {
  return chapters
    .map((ch) => {
      const pagePart =
        ch.startPage !== null
          ? ch.endPage !== null && ch.endPage !== ch.startPage
            ? ` p.${ch.startPage}-${ch.endPage}`
            : ` p.${ch.startPage}`
          : '';
      const kwPart =
        ch.keywords.length > 0 ? ` | ${ch.keywords.join('、')}` : '';
      return `${ch.chapter} ${ch.title}${pagePart}${kwPart}`;
    })
    .join('\n');
}

export const ReadingTab = memo(function ReadingTab({
  dashboard,
  onRefresh,
  onStartFocus,
  onOpenCheckout,
  onOpenAiQuickDrawer,
  onOpenSettings,
  onToast,
}: TabCommonProps) {
  const prefs = useWorkbenchPreferences();
  const { bookTocMap, saveBookToc, migrateBookTocKey } = useBookTocStore();
  const initialCached = getCachedApiData<ReadingOverviewResponse>(
    API_CACHE_KEYS.readingOverview,
  );

  const [sectionView, setSectionView] = useRememberedSubTab('reading');
  const [shelfPanel, setShelfPanel] = useState<ReadingShelfPanel>('books');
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

  const [bookModalState, setBookModalState] = useState<{
    open: boolean;
    editingBook: BookItem | null;
  }>({ open: false, editingBook: null });
  const [tocModalBook, setTocModalBook] = useState<BookItem | null>(null);
  const [outputLaunchCtx, setOutputLaunchCtx] =
    useState<ReadingOutputLaunchContext | null>(null);

  // V9 Inline Quick Progress & TOC State
  const [selectedBookId, setSelectedBookId] = useState<string>('');
  const [customBookTitle, setCustomBookTitle] = useState<string>('');
  const [progressInput, setProgressInput] = useState<string>('');
  const [quickThoughts, setQuickThoughts] = useState<string>('');
  const [savingQuickProgress, setSavingQuickProgress] = useState(false);

  // TOC Tab inline editor draft (keyed by active book key)
  const [tocDraftByKey, setTocDraftByKey] = useState<Record<string, string>>(
    {},
  );
  const [tocPreviewExpanded, setTocPreviewExpanded] = useState(false);

  const outputLaunchRef = useRef<HTMLDivElement | null>(null);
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

  const readingThinkingLootSignature = useMemo(() => {
    if (!dashboard?.today_loot) return '';
    return dashboard.today_loot
      .filter((item) => item.pillar === 'reading' || item.pillar === 'thinking')
      .map((item) => item.id)
      .join(',');
  }, [dashboard]);

  const prevLootSigRef = useRef(readingThinkingLootSignature);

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
  // Derived Telemetry & Active Book / TOC Matching
  // ==========================================================================

  const readingBooks = useMemo(
    () => books.filter((b) => b.status === 'reading'),
    [books],
  );
  const activeBook = useMemo(() => {
    if (selectedBookId) {
      const found = books.find((b) => b.id === selectedBookId);
      if (found) return found;
    }
    return readingBooks[0] ?? books[0] ?? null;
  }, [books, readingBooks, selectedBookId]);

  const activeBookTitle = activeBook?.title ?? customBookTitle.trim();
  const activeBookStorageKey = activeBook
    ? getBookIdStorageKey(activeBook.id)
    : activeBookTitle
      ? normalizeBookKey(activeBookTitle)
      : '';
  const activeBookChapter = useMemo(
    () =>
      resolveBookChapterSnapshot(bookChapters, activeBook ?? activeBookTitle)
        ?.chapter ?? null,
    [activeBook, activeBookTitle, bookChapters],
  );
  const activeBookToc = useMemo(
    () => resolveBookTocChapters(bookTocMap, activeBook ?? activeBookTitle),
    [activeBook, activeBookTitle, bookTocMap],
  );

  const hasProgressInput = progressInput.trim().length > 0;
  const parsedProgress = useMemo(
    () => parseReadingProgressQuery(progressInput),
    [progressInput],
  );

  const matchedChapters = useMemo(() => {
    if (activeBookToc.length === 0) return [];
    const matchOptions = { totalPages: activeBook?.total_pages ?? null };
    if (hasProgressInput) {
      // 用户显式输入页码/章节时严格按该输入匹配；未命中返回空数组，绝不静默回退旧章节
      return matchChapterByProgress(activeBookToc, parsedProgress, matchOptions);
    }
    if (activeBookChapter) {
      const byChapter = matchChapterByProgress(
        activeBookToc,
        { chapter: activeBookChapter },
        matchOptions,
      );
      if (byChapter.length > 0) return byChapter;
    }
    if (activeBook && activeBook.current_page > 0) {
      return matchChapterByProgress(
        activeBookToc,
        {
          startPage: activeBook.current_page,
          chapter: activeBookChapter,
        },
        matchOptions,
      );
    }
    return [];
  }, [
    activeBook,
    activeBookChapter,
    activeBookToc,
    hasProgressInput,
    parsedProgress,
  ]);

  const progressInputMissedToc =
    hasProgressInput && activeBookToc.length > 0 && matchedChapters.length === 0;

  const activeKeywords = useMemo(
    () => Array.from(new Set(matchedChapters.flatMap((c) => c.keywords))),
    [matchedChapters],
  );

  const resolvedPageRangeLabel = useMemo(() => {
    if (parsedProgress.startPage !== null) {
      return parsedProgress.endPage !== null &&
        parsedProgress.endPage !== parsedProgress.startPage
        ? `第 ${parsedProgress.startPage}–${parsedProgress.endPage} 页`
        : `第 ${parsedProgress.startPage} 页`;
    }
    if (!hasProgressInput && activeBook && activeBook.current_page > 0) {
      return `第 ${activeBook.current_page}/${activeBook.total_pages} 页`;
    }
    return undefined;
  }, [
    activeBook,
    hasProgressInput,
    parsedProgress.endPage,
    parsedProgress.startPage,
  ]);

  const resolvedChapterLabel = useMemo(() => {
    if (matchedChapters.length > 0) {
      return matchedChapters
        .map((m) => `${m.chapter}《${m.title}》`)
        .join(' / ');
    }
    if (parsedProgress.chapterNumber !== null) {
      return `第 ${parsedProgress.chapterNumber} 章`;
    }
    if (hasProgressInput) {
      return resolvedPageRangeLabel || progressInput.trim();
    }
    if (activeBookChapter) return activeBookChapter;
    return '当前在读章节';
  }, [
    activeBookChapter,
    hasProgressInput,
    matchedChapters,
    parsedProgress.chapterNumber,
    progressInput,
    resolvedPageRangeLabel,
  ]);

  const activeChapterPrompt = useMemo(
    () =>
      buildChapterSocraticPrompt({
        bookTitle: activeBookTitle || '当前在读书籍',
        matchedChapters,
        chapterLabel: resolvedChapterLabel,
        pageRangeLabel: resolvedPageRangeLabel,
        keywords: activeKeywords,
        rawThoughts: quickThoughts,
      }),
    [
      activeBookTitle,
      activeKeywords,
      matchedChapters,
      quickThoughts,
      resolvedChapterLabel,
      resolvedPageRangeLabel,
    ],
  );

  const activeTocWarmupPrompt = useMemo(
    () =>
      buildBookTocWarmupPrompt(
        activeBookTitle || '你想读的书名',
        activeBook?.author ?? null,
      ),
    [activeBook?.author, activeBookTitle],
  );

  const tocDraftSlotKey = activeBookStorageKey || BOOK_TOC_DRAFT_KEY;

  const tocEditorText = useMemo(() => {
    if (tocDraftSlotKey in tocDraftByKey) {
      return tocDraftByKey[tocDraftSlotKey] ?? '';
    }
    if (
      tocDraftSlotKey !== BOOK_TOC_DRAFT_KEY &&
      BOOK_TOC_DRAFT_KEY in tocDraftByKey &&
      activeBookToc.length === 0
    ) {
      return tocDraftByKey[BOOK_TOC_DRAFT_KEY] ?? '';
    }
    return activeBookToc.length > 0
      ? serializeChaptersToText(activeBookToc)
      : '';
  }, [activeBookToc, tocDraftByKey, tocDraftSlotKey]);

  const parsedInlineToc = useMemo(
    () => parseBookTocInput(tocEditorText),
    [tocEditorText],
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
      const snapshot = resolveBookChapterSnapshot(bookChapters, book);
      if (snapshot?.chapter) {
        chapterTrackedCount += 1;
      }
      if (book.current_page > 0 && book.total_pages > 0) {
        sumPct += computeBookProgressPercent(
          book.current_page,
          book.total_pages,
        );
      } else if (snapshot?.chapter) {
        const chNum = extractChapterNumberFromLabel(snapshot.chapter);
        sumPct += chNum ? Math.min(85, chNum * 10) : 15;
      }
    }

    return {
      avgPercent: Math.max(
        0,
        Math.min(99, Math.round(sumPct / readingBooks.length)),
      ),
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

  function handleOpenFeynmanQuickDrawer() {
    const title = activeBookTitle.trim();
    const note = quickThoughts.trim() || undefined;

    if (hasProgressInput) {
      if (matchedChapters.length > 0 || parsedProgress.chapterNumber !== null) {
        onOpenAiQuickDrawer?.('reading_prompts', {
          bookTitle: title,
          progressMode: 'chapter',
          chapterLabel: resolvedChapterLabel,
          readingNote: note,
        });
        return;
      }
      if (parsedProgress.startPage !== null) {
        onOpenAiQuickDrawer?.('reading_prompts', {
          bookTitle: title,
          progressMode: 'page',
          fromPage: String(parsedProgress.startPage),
          toPage:
            parsedProgress.endPage !== null
              ? String(parsedProgress.endPage)
              : '',
          readingNote: note,
        });
        return;
      }
      onOpenAiQuickDrawer?.('reading_prompts', {
        bookTitle: title,
        progressMode: 'chapter',
        chapterLabel: progressInput.trim(),
        readingNote: note,
      });
      return;
    }

    if (activeBookChapter) {
      onOpenAiQuickDrawer?.('reading_prompts', {
        bookTitle: title,
        progressMode: 'chapter',
        chapterLabel: activeBookChapter,
        readingNote: note,
      });
      return;
    }

    onOpenAiQuickDrawer?.('reading_prompts', {
      bookTitle: title,
      progressMode: 'page',
      fromPage:
        activeBook && activeBook.current_page > 0
          ? String(activeBook.current_page)
          : '1',
      toPage: '',
      readingNote: note,
    });
  }

  async function handleQuickProgressSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (savingQuickProgress) return;

    const title = activeBookTitle.trim();
    const rawProgress = progressInput.trim();
    if (!title) {
      onToast('请先选择书籍或输入书名，再保存进度', undefined, 'error');
      return;
    }
    if (!rawProgress && !quickThoughts.trim()) {
      onToast('请输入页码（如 80-120）或章节（如 第 3 章）', undefined, 'info');
      return;
    }

    const chapterText =
      matchedChapters.length > 0
        ? matchedChapters.map((c) => `${c.chapter} ${c.title}`).join(' / ')
        : parsedProgress.chapterNumber !== null
          ? `第 ${parsedProgress.chapterNumber} 章`
          : resolvedPageRangeLabel || rawProgress || '阅读推进';

    const targetEndPage =
      parsedProgress.endPage ?? parsedProgress.startPage ?? null;

    setSavingQuickProgress(true);
    try {
      let updatedBookPage = false;
      if (activeBook && targetEndPage !== null && targetEndPage > 0) {
        const res = await fetch('/api/reading/books', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: activeBook.id,
            current_page: Math.min(
              Math.max(activeBook.total_pages, targetEndPage),
              targetEndPage,
            ),
          }),
        });
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        const data = (await res.json().catch(() => null)) as
          | PatchBookExtendedResponse
          | ApiErrorResponse
          | null;
        if (res.ok && data && data.ok) {
          updatedBookPage = true;
          handleBookUpdated(data);
        }
      }

      const snapshot: BookChapterSnapshot = {
        book_title: title,
        chapter: chapterText,
        summary: quickThoughts.trim() || `阅读推进：${chapterText}`,
        updated_at: new Date().toISOString(),
      };
      saveLocalBookChapter(snapshot, activeBook?.id);
      handleChapterLogged(snapshot, undefined, activeBook?.id);

      const structuredProgress =
        matchedChapters.length > 0 || parsedProgress.chapterNumber !== null
          ? { mode: 'chapter' as const, chapter_label: resolvedChapterLabel }
          : parsedProgress.startPage !== null
            ? {
                mode: 'page' as const,
                from_page: parsedProgress.startPage,
                ...(parsedProgress.endPage !== null &&
                parsedProgress.endPage >= parsedProgress.startPage
                  ? { to_page: parsedProgress.endPage }
                  : {}),
              }
            : !hasProgressInput && activeBook && activeBook.current_page > 0 && !activeBookChapter
              ? { mode: 'page' as const, from_page: activeBook.current_page }
              : { mode: 'chapter' as const, chapter_label: resolvedChapterLabel };

      setOutputLaunchCtx({
        bookTitle: title,
        matchedChapters,
        chapterLabel: resolvedChapterLabel,
        pageRangeLabel: resolvedPageRangeLabel,
        progress: structuredProgress,
        initialThoughts: quickThoughts.trim() || undefined,
      });

      setProgressInput('');
      triggerParticleBurst(null, { count: 12, tone: 'amber' });
      onToast(
        updatedBookPage
          ? `已保存《${title}》至 ${chapterText}，可直接开 AI 拷问`
          : `已记录《${title}》· ${chapterText}，可直接开 AI 拷问`,
      );
    } finally {
      setSavingQuickProgress(false);
    }
  }

  function handleSaveInlineToc() {
    if (!activeBookStorageKey) {
      onToast(
        '请先选择书籍或输入书名，再保存目录地图（已保留下方草稿内容）',
        undefined,
        'error',
      );
      return;
    }
    if (tocEditorText.trim() && parsedInlineToc.length === 0) {
      onToast(
        '未能解析出章节，请检查每行格式或直接粘贴 AI 返回的 JSON',
        undefined,
        'error',
      );
      return;
    }
    saveBookToc(
      activeBookStorageKey,
      parsedInlineToc,
      activeBook ? normalizeBookKey(activeBook.title) : null,
    );
    setTocDraftByKey((prev) => {
      const next = { ...prev };
      delete next[activeBookStorageKey];
      delete next[BOOK_TOC_DRAFT_KEY];
      return next;
    });
    onToast(
      parsedInlineToc.length > 0
        ? `已保存《${activeBookTitle}》目录地图（${parsedInlineToc.length} 章）`
        : `已清空《${activeBookTitle}》目录地图`,
    );
  }

  function handleBookUpdated(res: PatchBookExtendedResponse) {
    emitMilestoneFeedback(res);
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
    const previousBook = books.find((b) => b.id === savedBook.id) ?? null;
    const idKey = getBookIdStorageKey(savedBook.id);

    if (mode === 'edit' && previousBook) {
      const oldTitle = previousBook.title;
      const newTitle = savedBook.title;
      // 原子迁移目录地图与章节快照，改书名后仍按 book.id 延续而不孤儿化
      migrateBookTocKey({ bookId: savedBook.id, oldTitle, newTitle });

      setBookChapters((prev) => {
        const res = migrateBookChapterOnRename(prev, {
          bookId: savedBook.id,
          oldTitle,
          newTitle,
        });
        if (res.migrated) {
          saveLocalBookChaptersMap(res.chapters);
        }
        return res.chapters;
      });

      const oldTitleKey = normalizeBookKey(oldTitle);
      setTocDraftByKey((prev) => {
        if (!oldTitleKey || !(oldTitleKey in prev) || oldTitleKey === idKey) {
          return prev;
        }
        const next = { ...prev };
        if (!(idKey in next)) {
          next[idKey] = next[oldTitleKey] ?? '';
        }
        delete next[oldTitleKey];
        return next;
      });
    } else if (mode === 'create' && idKey) {
      // 若空书架时在草稿箱粘贴过目录，添书后自动衔接给新书
      setTocDraftByKey((prev) => {
        if (!(BOOK_TOC_DRAFT_KEY in prev) || idKey in prev) return prev;
        const next = { ...prev, [idKey]: prev[BOOK_TOC_DRAFT_KEY] ?? '' };
        delete next[BOOK_TOC_DRAFT_KEY];
        return next;
      });
    }

    setBooks((prev) => {
      const exists = prev.some((b) => b.id === savedBook.id);
      const next = exists
        ? prev.map((b) => (b.id === savedBook.id ? savedBook : b))
        : [savedBook, ...prev];
      return sortBookshelf(next);
    });
    setSelectedBookId(savedBook.id);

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
      triggerParticleBurst(null, { count: 14, tone: 'celebration' });
      invalidateApiCache([API_CACHE_KEYS.dashboard]);
      void onRefresh();
    }
  }

  function handleChapterLogged(
    snapshot: BookChapterSnapshot,
    res?: CheckoutResponse,
    bookId?: string,
  ) {
    const idKey = bookId ? getBookIdStorageKey(bookId) : '';
    const titleKey = normalizeBookKey(snapshot.book_title);
    const primaryKey = idKey || titleKey;
    if (primaryKey) {
      setBookChapters((prev) => {
        const next = { ...prev, [primaryKey]: snapshot };
        if (idKey && titleKey && titleKey !== idKey && titleKey in next) {
          delete next[titleKey];
        }
        return next;
      });
    }
    if (!res) return;
    emitMilestoneFeedback(res);
    invalidateApiCache([
      API_CACHE_KEYS.readingOverview,
      API_CACHE_KEYS.dashboard,
    ]);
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
      (book ? resolveBookChapterSnapshot(bookChapters, book)?.chapter : null);
    const prompt = buildInterrogationPrompt('reading', {
      sourceName: book?.title,
      chapter,
    });
    const ok = await copyTextToClipboard(prompt);
    if (ok) {
      onToast(
        book
          ? `已复制《${book.title}》${chapter ? `· ${chapter} ` : ''}拷问提示词，可直接粘贴到任意 AI`
          : '已复制阅读章节拷问提示词，可直接粘贴到任意 AI',
      );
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
    invalidateApiCache([
      API_CACHE_KEYS.readingOverview,
      API_CACHE_KEYS.dashboard,
    ]);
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

  const activeBookPercent =
    activeBook && activeBook.total_pages > 0
      ? computeBookProgressPercent(
          activeBook.current_page,
          activeBook.total_pages,
        )
      : 0;
  const readingTodayBadge = computeReadingTodayBadge({
    activeBookPercent,
    hasActiveBook: Boolean(activeBook),
    focusCompleted,
  });
  const readingShelfBadge = computeReadingShelfBadge({
    booksCount: books.length,
    inboxCount: inbox.length,
    modelsCount: distilledModelsCount,
  });

  const readingMoreItems: MoreMenuItem[] = [
    {
      id: 'focus-reading',
      label: `专注阅读 ${readingFocusDefault}m`,
      badge: `${readingFocusDefault}m`,
      badgeTone: 'amber',
      icon: <Timer className="h-3.5 w-3.5 text-amber-ink" />,
      onClick: () => onStartFocus('reading', readingFocusDefault),
    },
    {
      id: 'toc-map',
      label: '目录地图与提示词',
      badge: activeBookToc.length > 0 ? `${activeBookToc.length}章` : '导入',
      icon: <BookOpenCheck className="h-3.5 w-3.5 text-amber-ink" />,
      onClick: () => setSectionView('toc'),
    },
    {
      id: 'shelf-manage',
      label: '书架管理',
      badge: books.length > 0 ? `${books.length}本` : null,
      icon: <BookMarked className="h-3.5 w-3.5 text-sky-ink" />,
      onClick: () => {
        setShelfPanel('books');
        setSectionView('shelf');
      },
    },
    {
      id: 'checkout',
      label: '粘贴 AI 结账 JSON',
      badge: 'AI',
      badgeTone: 'amber',
      icon: <ClipboardPaste className="h-3.5 w-3.5 text-sky-ink" />,
      onClick: () => onOpenCheckout('reading', undefined, 'gemini_json'),
    },
    ...(hasReadingSiteUrl
      ? [
          {
            id: 'site',
            label: readingSiteHost
              ? `打开阅读站 (${readingSiteHost})`
              : '打开阅读站',
            badge: '外链',
            icon: <ArrowUpRight className="h-3.5 w-3.5 text-amber-ink" />,
            href: readingSiteUrl,
          },
        ]
      : []),
    {
      id: 'refresh',
      label: '刷新阅读数据',
      icon: (
        <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
      ),
      disabled: refreshing,
      onClick: () => void handleManualRefresh(),
    },
    ...(onOpenSettings
      ? [
          {
            id: 'settings',
            label: '阅读站与专注偏好',
            icon: <Settings2 className="h-3.5 w-3.5 text-ink-2" />,
            onClick: () => onOpenSettings('focus'),
          },
        ]
      : []),
  ];

  const readingRings = useMemo(() => {
    const base = computeReadingRings({
      focusedMinutes,
      targetMinutes,
      focusCompleted,
      activeBookPercent,
      readingBooksCount: readingBooks.length,
      inboxCount: inbox.length,
      modelsCount: distilledModelsCount,
    });
    return [
      {
        ...base[0],
        active: sectionView === 'today',
        onClick: () => setSectionView('today'),
      },
      {
        ...base[1],
        active: sectionView === 'toc',
        onClick: () => setSectionView('toc'),
      },
      {
        ...base[2],
        active: sectionView === 'shelf' && shelfPanel === 'inbox',
        onClick: () => {
          setShelfPanel('inbox');
          setSectionView('shelf');
        },
      },
      {
        ...base[3],
        active: sectionView === 'shelf' && shelfPanel === 'models',
        onClick: () => {
          setShelfPanel('models');
          setSectionView('shelf');
        },
      },
    ];
  }, [
    activeBookPercent,
    distilledModelsCount,
    focusCompleted,
    focusedMinutes,
    inbox.length,
    readingBooks.length,
    sectionView,
    setSectionView,
    shelfPanel,
    targetMinutes,
  ]);

  return (
    <div className="min-w-0 space-y-2 wide:space-y-3">
      {/* ================================================================== */}
      {/* 1. V12 EDITORIAL HERO BANNER (hero-reading.webp)                   */}
      {/* ================================================================== */}
      <PageHeroBanner
        theme={V12_HERO_THEMES.reading}
        ariaLabel="阅读实战主视觉总览"
        title="阅读实战"
        badge={
          focusCompleted
            ? '今日达标'
            : activeBook
              ? `进度 ${activeBookPercent}%`
              : `目标 ${targetMinutes}m`
        }
        heroMetric={`${focusedMinutes}/${targetMinutes}m`}
        heroMetricLabel="今日阅读专注"
        extraBadges={
          focusCompleted ? (
            <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#4B8B73]/30 px-2 py-0.5 text-[11px] font-semibold leading-tight text-[#D4F7E8]">
              <Check className="h-3 w-3 stroke-[2.8]" aria-hidden="true" />
              <span>已完成</span>
            </span>
          ) : null
        }
        summary={
          <>
            {activeBook ? (
              <>
                <span className="max-w-[200px] truncate font-semibold text-white sm:max-w-[260px]">
                  《{activeBook.title}》
                </span>
                <span className="font-mono tabular-nums text-white/85">
                  p.{activeBook.current_page}/{activeBook.total_pages}（{activeBookPercent}%）
                </span>
                <span aria-hidden="true" className="text-white/40">·</span>
              </>
            ) : null}
            <span>
              闪记 <strong className="font-bold text-white">{inbox.length}</strong> 条
            </span>
            <span aria-hidden="true" className="text-white/40">·</span>
            <span>
              思维模型 <strong className="font-bold text-white">{distilledModelsCount}</strong> 枚
            </span>
          </>
        }
        progressPercent={focusPercent}
        warningText={!error && warning ? warning : null}
        warningScope="reading"
        actions={
          <>
            <button
              type="button"
              onClick={() =>
                setBookModalState({ open: true, editingBook: null })
              }
              className="btn-mango v13-shimmer-border v13-jelly inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-bold sm:h-9 sm:min-h-[36px]"
            >
              <BookPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>添书</span>
            </button>

            <button
              type="button"
              onClick={() => onStartFocus('reading', 2)}
              title="开启 2 分钟接续阅读倒计时"
              className="v13-jelly inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-white/15 px-3 text-xs font-semibold tabular-nums text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_4px_12px_-6px_rgba(0,0,0,0.3)] sm:h-9 sm:min-h-[36px] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/24"
            >
              <Timer className="h-3.5 w-3.5 shrink-0 text-[#FCE1A6]" aria-hidden="true" />
              <span>2 分钟接续</span>
            </button>

            <MoreMenu
              variant="hero"
              items={readingMoreItems}
              ariaLabel="阅读工作台更多操作"
            />
          </>
        }
      />

      {/* ================================================================== */}
      {/* 2. V12 FOUR-RING METRIC RHYTHM STRIP                               */}
      {/* ================================================================== */}
      <PillarMetricStrip
        ariaLabel="阅读实战四维节奏圆环"
        tone="cream"
        items={readingRings}
      />

      {/* V8 Atomic Habits If-Then Trigger Cue */}
      <PillarCueStrip
        pillar="reading"
        onStartFocus={onStartFocus}
        onOpenSettings={onOpenSettings}
      />

      {/* Error Banner */}
      {error && (
        <div className="tactile-card flex items-start gap-2 rounded-xl border-coral-accent/40 bg-tint-coral px-3.5 py-2.5 text-xs leading-relaxed text-coral-ink">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-coral-ink" />
          <div className="min-w-0 flex-1">
            <p>{error}</p>
          </div>
          <button
            type="button"
            onClick={() => void fetchOverview()}
            className="btn-secondary inline-flex min-h-[36px] shrink-0 items-center gap-1 px-2.5 text-xs sm:h-7 sm:min-h-0"
          >
            <RefreshCw className="h-3 w-3" />
            <span>重试</span>
          </button>
        </div>
      )}

      {/* ================================================================== */}
      {/* 2. V9 SEGMENTED TABS: 今日推进（默认）｜ 目录与提示词 ｜ 书架管理     */}
      {/* ================================================================== */}
      <SegmentedTabs
        idPrefix="reading-view"
        ariaLabel="阅读与思维视图切换"
        value={sectionView}
        onChange={setSectionView}
        fullWidthOnMobile
        items={[
          {
            id: 'today',
            label: '今日推进',
            icon: <Sparkles className="h-3.5 w-3.5" />,
            badge: readingTodayBadge.text,
            badgeTone: readingTodayBadge.tone,
          },
          {
            id: 'toc',
            label: '目录与提示词',
            shortLabel: '目录/提示词',
            icon: <BookOpenCheck className="h-3.5 w-3.5" />,
            badge:
              activeBookToc.length > 0 ? `${activeBookToc.length}章` : '待导',
            badgeTone: activeBookToc.length > 0 ? 'amber' : 'muted',
          },
          {
            id: 'shelf',
            label: '书架管理',
            icon: <BookMarked className="h-3.5 w-3.5" />,
            badge: readingShelfBadge.text,
            badgeTone: readingShelfBadge.tone,
          },
        ]}
      />

      {/* ================================================================== */}
      {/* TAB 1: 今日推进 ('today', Default — Compact 1-Screen Focus)         */}
      {/* ================================================================== */}
      {sectionView === 'today' ? (
        <div
          role="tabpanel"
          id="reading-view-panel-today"
          aria-labelledby="reading-view-tab-today"
          className="min-w-0 space-y-2 wide:space-y-3"
        >
          {/* 今日进度推进卡 + 行内快速更新进度 + 命中结果 + AI 伴读直达 */}
          <section
            aria-label="今日 2 分钟接续与进度推进"
            className="tactile-hero-card space-y-2 rounded-[20px] p-3 wide:space-y-2.5 wide:p-3.5"
          >
            {/* Top Row: Active Book + Chapter/Page + TOC shortcut */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {activeBook ? (
                  <>
                    <h2 className="truncate text-sm font-bold text-ink">
                      《{activeBook.title}》
                    </h2>
                    <span className="rounded-lg bg-[var(--v13-tonal-bg)] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-ink-2">
                      {activeBookChapter
                        ? activeBookChapter
                        : activeBook.current_page > 0
                          ? `第 ${activeBook.current_page}/${activeBook.total_pages} 页`
                          : '待记起始进度'}
                    </span>
                  </>
                ) : (
                  <h2 className="text-sm font-bold text-ink">
                    输入书名与进度，开启本章 AI 伴读
                  </h2>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {onOpenAiQuickDrawer && (
                  <button
                    type="button"
                    onClick={handleOpenFeynmanQuickDrawer}
                    className="btn-mint v13-jelly inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11px] font-bold sm:min-h-[30px] sm:px-2.5"
                  >
                    <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>费曼追问</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onStartFocus('reading', 2)}
                  className="btn-mango inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11px] font-bold sm:min-h-[30px] sm:px-2.5"
                >
                  <Timer className="h-3 w-3" />
                  <span>2m 破冰读 1 页</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSectionView('toc')}
                  className="btn-secondary inline-flex min-h-[40px] items-center whitespace-nowrap rounded-lg px-2 text-[11px] sm:min-h-[30px] sm:px-2.5"
                >
                  {activeBookToc.length > 0
                    ? `目录 ${activeBookToc.length} 章`
                    : '导入目录'}
                </button>
              </div>
            </div>

            {/* Inline Quick Progress Update Form (Mobile: Book full-row, Progress+Thoughts+Save row 2; Desktop: 1 crisp row) */}
            <form
              onSubmit={(e) => void handleQuickProgressSubmit(e)}
              className="grid grid-cols-12 gap-2 sm:items-center"
            >
              <div className="col-span-12 sm:col-span-3">
                {books.length > 0 ? (
                  <select
                    value={activeBook?.id ?? ''}
                    onChange={(e) => setSelectedBookId(e.target.value)}
                    aria-label="选择在读书籍"
                    className="input-obsidian min-h-[40px] w-full rounded-xl px-2.5 text-xs font-semibold sm:h-9"
                  >
                    {books.map((b) => (
                      <option key={b.id} value={b.id}>
                        《{b.title}》
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={customBookTitle}
                    onChange={(e) => setCustomBookTitle(e.target.value)}
                    placeholder="书名，如：影响力…"
                    aria-label="在读书名"
                    className="input-obsidian min-h-[40px] w-full rounded-xl px-2.5 text-xs sm:h-9"
                  />
                )}
              </div>

              <div className="col-span-5 sm:col-span-3">
                <input
                  type="text"
                  value={progressInput}
                  onChange={(e) => setProgressInput(e.target.value)}
                  placeholder="页码/章节…"
                  aria-label="起止页或章节"
                  className="input-obsidian min-h-[40px] w-full rounded-xl px-2.5 text-xs sm:h-9"
                />
              </div>

              <div className="col-span-7 flex min-w-0 gap-1.5 sm:col-span-6 sm:gap-2">
                <input
                  type="text"
                  value={quickThoughts}
                  onChange={(e) => setQuickThoughts(e.target.value)}
                  placeholder="1句想法…"
                  aria-label="本章想法或困惑"
                  className="input-obsidian min-h-[40px] min-w-0 flex-1 rounded-xl px-2.5 text-xs sm:h-9"
                />
                <button
                  type="submit"
                  disabled={savingQuickProgress}
                  className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs font-bold text-ink sm:h-9 sm:px-3"
                >
                  {savingQuickProgress ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5 text-mint-ink" />
                  )}
                  <span>保存</span>
                </button>
              </div>
            </form>

            {/* Matched TOC Result Strip (concentric rounded-lg inside 20px card with 12-14px pad) */}
            <div
              className={`tactile-well flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-xs ${
                progressInputMissedToc
                  ? 'border border-amber-accent/45 bg-amber-accent/10'
                  : ''
              }`}
            >
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                {progressInputMissedToc ? (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-ink" />
                ) : (
                  <BookOpenCheck className="h-3.5 w-3.5 shrink-0 text-amber-ink" />
                )}
                {matchedChapters.length > 0 ? (
                  <>
                    <span className="font-bold text-amber-ink">
                      目录命中：{resolvedChapterLabel}
                    </span>
                    {activeKeywords.slice(0, 3).map((kw) => (
                      <span
                        key={kw}
                        className="rounded-md border border-amber-accent/25 bg-amber-accent/10 px-1.5 py-0 text-[10.5px] text-amber-ink"
                      >
                        {kw}
                      </span>
                    ))}
                  </>
                ) : progressInputMissedToc ? (
                  <span className="font-semibold text-amber-ink" role="status">
                    未在目录中命中「{progressInput.trim()}」（共 {activeBookToc.length} 章）— 将按你的输入「{resolvedChapterLabel}」记录，不会回退旧章节
                  </span>
                ) : (
                  <span className="truncate text-ink-muted">
                    {activeBookToc.length > 0
                      ? `已载入 ${activeBookToc.length} 章目录 — 输入页码或章节号自动命中核心概念`
                      : '暂未导入本书目录 — 可点「目录与提示词」让 AI 10 秒梳理全书目录'}
                  </span>
                )}
              </div>
              {resolvedPageRangeLabel && (
                <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-ink-2">
                  {resolvedPageRangeLabel}
                </span>
              )}
            </div>

            {/* Prominent Chapter AI Companion Launch Bar */}
            <AiLaunchBar
              prompt={activeChapterPrompt}
              pillar="reading"
              label="本章定制拷问提示词"
              headerText="本章 AI 苏格拉底伴读（自动带入书名、命中章节与关键词）"
              compact
              onOpenCheckout={onOpenCheckout}
              onToast={onToast}
              checkoutLabel="粘回 JSON 结账"
            />
          </section>

          {/* Post-Progress 2-Minute Output Launch Card (when triggered) */}
          <div ref={outputLaunchRef}>
            {outputLaunchCtx && (
              <ReadingOutputLaunchCard
                key={`${outputLaunchCtx.bookTitle}-${outputLaunchCtx.chapterLabel}-${outputLaunchCtx.pageRangeLabel ?? ''}`}
                context={outputLaunchCtx}
                onDismiss={() => setOutputLaunchCtx(null)}
                onOpenCheckout={onOpenCheckout}
                onToast={onToast}
              />
            )}
          </div>

          {/* V12 Pastel 3D Bento Matrix (Direct jump to TOC / Books / Inbox / Models) */}
          <PastelBentoGrid
            ariaLabel="阅读工作台其他视图直达"
            columns={4}
            items={[
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.reading[0].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.reading[0].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.reading[0].defaultSubtitle,
                badge:
                  activeBookToc.length > 0
                    ? `${activeBookToc.length} 章`
                    : '去导入',
                badgeTone: activeBookToc.length > 0 ? 'amber' : 'muted',
                tone: V12_PAGE_BENTO_BLUEPRINTS.reading[0].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.reading[0].iconSrc,
                onClick: () => setSectionView('toc'),
              },
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.reading[1].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.reading[1].title,
                subtitle: `完读 ${finishedBooksCount} 本 · 想读 ${wishlistCount} 本`,
                badge: `${readingBooks.length} 在读`,
                badgeTone: readingBooks.length > 0 ? 'default' : 'muted',
                tone: V12_PAGE_BENTO_BLUEPRINTS.reading[1].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.reading[1].iconSrc,
                onClick: () => {
                  setShelfPanel('books');
                  setSectionView('shelf');
                },
              },
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.reading[2].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.reading[2].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.reading[2].defaultSubtitle,
                badge: inbox.length > 0 ? `${inbox.length} 待挖` : '0 条',
                badgeTone: inbox.length > 0 ? 'amber' : 'muted',
                tone: V12_PAGE_BENTO_BLUEPRINTS.reading[2].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.reading[2].iconSrc,
                onClick: () => {
                  setShelfPanel('inbox');
                  setSectionView('shelf');
                },
              },
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.reading[3].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.reading[3].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.reading[3].defaultSubtitle,
                badge: `${distilledModelsCount} 枚`,
                badgeTone: distilledModelsCount > 0 ? 'mint' : 'muted',
                tone: V12_PAGE_BENTO_BLUEPRINTS.reading[3].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.reading[3].iconSrc,
                onClick: () => {
                  setShelfPanel('models');
                  setSectionView('shelf');
                },
              },
            ]}
          />
        </div>
      ) : (
        <div
          role="tabpanel"
          id="reading-view-panel-today"
          aria-labelledby="reading-view-tab-today"
          hidden
        />
      )}

      {/* ================================================================== */}
      {/* TAB 2: 目录与提示词 ('toc' — TOC Editor + AI Warmup + Full Prompt)  */}
      {/* ================================================================== */}
      {sectionView === 'toc' ? (
        <div
          role="tabpanel"
          id="reading-view-panel-toc"
          aria-labelledby="reading-view-tab-toc"
          className="grid grid-cols-1 gap-4 xl:grid-cols-2 xl:items-start"
        >
          {/* Left: Book Selector + AI Directory Warmup + Paste TOC Editor */}
          <section
            aria-label="章节目录地图编辑"
            className="tactile-card space-y-3 rounded-2xl p-3.5 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpenCheck className="h-4 w-4 text-amber-ink" />
                <h2 className="text-sm font-extrabold text-ink">
                  章节目录地图
                </h2>
                <span className="rounded-md border border-hairline bg-well px-2 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-amber-ink">
                  {parsedInlineToc.length} 章
                </span>
              </div>

              <div className="w-full sm:w-48">
                {books.length > 0 ? (
                  <select
                    value={activeBook?.id ?? ''}
                    onChange={(e) => setSelectedBookId(e.target.value)}
                    aria-label="选择要编辑目录的书籍"
                    className="input-obsidian min-h-[38px] w-full rounded-xl px-2.5 text-xs font-semibold sm:h-8"
                  >
                    {books.map((b) => (
                      <option key={b.id} value={b.id}>
                        《{b.title}》
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={customBookTitle}
                    onChange={(e) => setCustomBookTitle(e.target.value)}
                    placeholder="输入书名（如：影响力）…"
                    aria-label="目录所属书名"
                    className="input-obsidian min-h-[38px] w-full rounded-xl px-2.5 text-xs sm:h-8"
                  />
                )}
              </div>
            </div>

            {/* 1-Click AI Directory Warmup */}
            <div className="tactile-well space-y-2 rounded-xl p-3">
              <p className="text-xs font-bold text-ink">
                1. 让 AI 帮我梳理《{activeBookTitle || '这本书'}》目录
              </p>
              <AiLaunchBar
                prompt={activeTocWarmupPrompt}
                pillar="reading"
                label="目录梳理预热提示词"
                compact
                onToast={onToast}
              />
            </div>

            {/* Paste TOC Textarea */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="inline-book-toc-input"
                  className="text-xs font-bold text-ink"
                >
                  2. 粘贴目录 JSON 或章节文本
                </label>
                {tocEditorText && (
                  <button
                    type="button"
                    onClick={() =>
                      setTocDraftByKey((prev) => ({
                        ...prev,
                        [tocDraftSlotKey]: '',
                        ...(tocDraftSlotKey !== BOOK_TOC_DRAFT_KEY
                          ? { [BOOK_TOC_DRAFT_KEY]: '' }
                          : {}),
                      }))
                    }
                    className="btn-tertiary inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2 text-[11px] text-ink-muted sm:min-h-[28px]"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>清空</span>
                  </button>
                )}
              </div>

              <textarea
                id="inline-book-toc-input"
                rows={5}
                value={tocEditorText}
                onChange={(e) => {
                  setTocDraftByKey((prev) => ({
                    ...prev,
                    [tocDraftSlotKey]: e.target.value,
                  }));
                }}
                placeholder={[
                  '第 1 章 复利的惊人力量 p.1-34 | 1% 改进、潜在势能平台期',
                  '第 2 章 习惯塑造身份 p.35-62 | 身份投票、行为改变三层模型',
                ].join('\n')}
                className="input-obsidian w-full resize-y rounded-xl px-3 py-2 font-mono text-xs leading-relaxed"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-ink-muted">
                  支持 JSON 数组或「章节名 p.起-止 | 关键词」
                </span>
                <button
                  type="button"
                  onClick={handleSaveInlineToc}
                  className="btn-mango inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-extrabold sm:h-8 sm:min-h-0"
                >
                  <Check className="h-3.5 w-3.5 stroke-[2.6]" />
                  <span>保存目录 ({parsedInlineToc.length} 章)</span>
                </button>
              </div>
            </div>

            {parsedInlineToc.length > 0 && (
              <div className="tactile-well space-y-1.5 rounded-xl p-2.5">
                <ul className="space-y-1.5">
                  {(tocPreviewExpanded
                    ? parsedInlineToc
                    : parsedInlineToc.slice(0, 5)
                  ).map((ch, idx) => (
                    <li
                      key={`${ch.chapter}-${idx}`}
                      className="rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-bold text-ink">
                          <span className="mr-1.5 text-amber-ink">
                            {ch.chapter}
                          </span>
                          {ch.title}
                        </span>
                        {ch.startPage !== null && (
                          <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-ink-muted">
                            p.{ch.startPage}
                            {ch.endPage !== null && ch.endPage !== ch.startPage
                              ? `–${ch.endPage}`
                              : ''}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                {parsedInlineToc.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setTocPreviewExpanded((v) => !v)}
                    className="btn-tertiary flex min-h-[40px] w-full items-center justify-center rounded-lg text-[11px] font-semibold text-ink-2 sm:min-h-[28px]"
                  >
                    {tocPreviewExpanded
                      ? '收起章节目录'
                      : `展开全部 ${parsedInlineToc.length} 章目录`}
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Right: Current Chapter Keywords + Full Prompt Preview */}
          <section
            aria-label="本章关键词与完整提示词预览"
            className="tactile-card space-y-3 rounded-2xl p-3.5 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-ink">
                本章关键词 &amp; 提示词完整预览
              </h2>
              <span className="rounded-md border border-hairline bg-well px-2 py-0.5 text-[11px] font-semibold text-ink-2">
                {resolvedChapterLabel}
              </span>
            </div>

            {activeKeywords.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {activeKeywords.map((kw) => (
                  <span
                    key={kw}
                    className="rounded-md border border-amber-accent/30 bg-amber-accent/12 px-2 py-0.5 text-[11px] font-semibold text-amber-ink"
                  >
                    {kw}
                  </span>
                ))}
              </div>
            )}

            <AiLaunchBar
              prompt={activeChapterPrompt}
              pillar="reading"
              label="本章完整苏格拉底提示词"
              defaultPreviewOpen
              onOpenCheckout={onOpenCheckout}
              onToast={onToast}
              checkoutLabel="粘回 JSON 结账"
            />
          </section>
        </div>
      ) : (
        <div
          role="tabpanel"
          id="reading-view-panel-toc"
          aria-labelledby="reading-view-tab-toc"
          hidden
        />
      )}

      {/* ================================================================== */}
      {/* TAB 3: 书架管理 ('shelf' — Funnel + Bookshelf + Inbox + Models)     */}
      {/* ================================================================== */}
      {sectionView === 'shelf' ? (
        <div
          role="tabpanel"
          id="reading-view-panel-shelf"
          aria-labelledby="reading-view-tab-shelf"
          className="min-w-0 space-y-4"
        >
          {/* Interactive 3-Stage Knowledge Internalization Funnel (Click stage to switch panel — kills 4800px wall) */}
          <section
            aria-label="知识内化漏斗与书架分区"
            className="tactile-card rounded-2xl p-2.5 sm:p-3.5"
          >
            <div className="grid grid-cols-3 items-stretch gap-1.5 sm:grid-cols-[1fr_auto_1fr_auto_1fr] sm:gap-2">
              <button
                type="button"
                aria-pressed={shelfPanel === 'books'}
                onClick={() => setShelfPanel('books')}
                className={`tactile-well flex min-h-[68px] flex-col justify-between gap-1.5 rounded-xl p-2 text-left transition sm:p-2.5 ${
                  shelfPanel === 'books'
                    ? 'border-amber-accent/55 bg-surface-raised ring-1 ring-amber-accent/35'
                    : 'hover:border-amber-accent/35'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-xs">
                  <span className="inline-flex min-w-0 items-center gap-1 font-bold text-amber-ink">
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-amber-ink" />
                    <span className="truncate">在读书架</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums text-ink">
                    {readingBooks.length}
                    <span className="hidden sm:inline"> 本 · 完读 {finishedBooksCount}</span>
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-tint-soft)]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#eb9f0e] to-[#ffd275]"
                    style={{ width: `${readingProgressStats.avgPercent}%` }}
                  />
                </div>
                <span className="truncate text-[10px] text-ink-muted sm:text-[10.5px]">
                  <span className="sm:hidden">共 {books.length} 本 · {readingProgressStats.avgPercent}%</span>
                  <span className="hidden sm:inline">
                    想读 {wishlistCount} 本 · 进度均值 {readingProgressStats.avgPercent}%
                  </span>
                </span>
              </button>

              <div
                aria-hidden="true"
                className="hidden items-center justify-center sm:flex"
              >
                <ChevronRight className="h-4 w-4 text-ink-muted/60" />
              </div>

              <button
                type="button"
                aria-pressed={shelfPanel === 'inbox'}
                onClick={() => setShelfPanel('inbox')}
                className={`tactile-well flex min-h-[68px] flex-col justify-between gap-1.5 rounded-xl p-2 text-left transition sm:p-2.5 ${
                  shelfPanel === 'inbox'
                    ? 'border-sky-accent/55 bg-tint-sky ring-1 ring-sky-accent/35'
                    : 'hover:border-sky-accent/35'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-xs">
                  <span className="inline-flex min-w-0 items-center gap-1 font-bold text-sky-ink">
                    <Inbox className="h-3.5 w-3.5 shrink-0 text-sky-ink" />
                    <span className="truncate">闪记箱</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums text-ink">
                    {inbox.length}
                    <span className="hidden sm:inline"> 条待挖</span>
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-tint-soft)]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#328be6] to-[#6ec0ff]"
                    style={{ width: `${inboxArchivePercent}%` }}
                  />
                </div>
                <span className="truncate text-[10px] text-ink-muted sm:text-[10.5px]">
                  <span className="sm:hidden">归档 {inboxArchivePercent}%</span>
                  <span className="hidden sm:inline">
                    累计归档 {processedInboxCount}/{totalCapturedInbox} ({inboxArchivePercent}%)
                  </span>
                </span>
              </button>

              <div
                aria-hidden="true"
                className="hidden items-center justify-center sm:flex"
              >
                <ChevronRight className="h-4 w-4 text-ink-muted/60" />
              </div>

              <button
                type="button"
                aria-pressed={shelfPanel === 'models'}
                onClick={() => setShelfPanel('models')}
                className={`tactile-well flex min-h-[68px] flex-col justify-between gap-1.5 rounded-xl p-2 text-left transition sm:p-2.5 ${
                  shelfPanel === 'models'
                    ? 'border-violet-accent/55 bg-tint-violet ring-1 ring-violet-accent/35'
                    : 'hover:border-violet-accent/35'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-xs">
                  <span className="inline-flex min-w-0 items-center gap-1 font-bold text-violet-ink">
                    <BrainCircuit className="h-3.5 w-3.5 shrink-0 text-violet-ink" />
                    <span className="truncate">思维模型</span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums text-ink">
                    {distilledModelsCount}
                    <span className="hidden sm:inline"> 枚</span>
                  </span>
                </div>
                <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-tint-soft)]">
                  {readingModelRatioPercent > 0 && (
                    <div
                      className="h-full bg-amber-accent"
                      style={{ width: `${readingModelRatioPercent}%` }}
                    />
                  )}
                  {thinkingModelRatioPercent > 0 && (
                    <div
                      className="h-full bg-violet-accent"
                      style={{ width: `${thinkingModelRatioPercent}%` }}
                    />
                  )}
                </div>
                <span className="truncate text-[10px] text-ink-muted sm:text-[10.5px]">
                  <span className="sm:hidden">书 {readingModelsCount} · 思 {thinkingModelsCount}</span>
                  <span className="hidden sm:inline">
                    书籍深读 {readingModelsCount} · 推文/思维 {thinkingModelsCount}
                  </span>
                </span>
              </button>
            </div>
          </section>

          {shelfPanel === 'books' && (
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
            onTriggerOutputLaunch={(ctx) => {
              setOutputLaunchCtx(ctx);
              setSectionView('today');
              if (typeof window !== 'undefined' && window.scrollY > 120) {
                window.scrollTo({ top: 0, behavior: 'instant' });
              }
            }}
            onBookUpdated={handleBookUpdated}
            onChapterLogged={handleChapterLogged}
            onCopyChapterPrompt={(book, chapter) =>
              void handleCopyReadingInterrogationPrompt(book, chapter)
            }
            onUnauthorized={handleUnauthorized}
            onToast={onToast}
          />
          )}

          {shelfPanel === 'inbox' && (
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
          )}

          {shelfPanel === 'models' && (
          <div ref={modelsSectionRef} className="min-w-0">
            <MentalModelsWall
              models={models}
              loading={loading}
              onOpenCheckout={(pillar) => onOpenCheckout(pillar)}
            />
          </div>
          )}
        </div>
      ) : (
        <div
          role="tabpanel"
          id="reading-view-panel-shelf"
          aria-labelledby="reading-view-tab-shelf"
          hidden
        />
      )}

      {tocModalBook && (
        <ModalErrorBoundary
          modalName="书籍目录地图"
          open={Boolean(tocModalBook)}
          onClose={() => setTocModalBook(null)}
        >
          <BookTocModal
            key={tocModalBook.id}
            open={Boolean(tocModalBook)}
            book={tocModalBook}
            existingChapters={resolveBookTocChapters(bookTocMap, tocModalBook)}
            onClose={() => setTocModalBook(null)}
            onSave={(chapters) =>
              saveBookToc(
                getBookIdStorageKey(tocModalBook.id),
                chapters,
                normalizeBookKey(tocModalBook.title),
              )
            }
            onToast={onToast}
          />
        </ModalErrorBoundary>
      )}

      {bookModalState.open && (
        <ModalErrorBoundary
          modalName="书籍信息编辑"
          open={bookModalState.open}
          onClose={() =>
            setBookModalState({ open: false, editingBook: null })
          }
        >
          <BookFormModal
            key={bookModalState.editingBook?.id ?? 'new-book'}
            open={bookModalState.open}
            editingBook={bookModalState.editingBook}
            initialChapter={
              bookModalState.editingBook
                ? resolveBookChapterSnapshot(
                    bookChapters,
                    bookModalState.editingBook,
                  )?.chapter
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
        </ModalErrorBoundary>
      )}
    </div>
  );
});
