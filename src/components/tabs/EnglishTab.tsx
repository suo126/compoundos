'use client';

import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import dynamic from 'next/dynamic';
import { createIdempotencyKey } from '@/lib/idempotency';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { emitMilestoneFeedback } from '@/lib/milestone-feedback';
import {
  ArrowUpRight,
  BookOpen,
  Check,
  ClipboardPaste,
  FlaskConical,
  Play,
  RefreshCw,
  Settings2,
  Sparkles,
  Upload,
  Zap,
} from 'lucide-react';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { MoreMenu, type MoreMenuItem } from '@/components/ui/MoreMenu';
import { ModalErrorBoundary } from '@/components/ModalErrorBoundary';
import { PageHeroBanner } from '@/components/page-chrome/PageHeroBanner';
import { PillarMetricStrip } from '@/components/page-chrome/PillarMetricStrip';
import {
  V12_HERO_THEMES,
  computeEnglishRings,
} from '@/lib/page-registry';
import {
  buildEnglishLabLaunchUrl,
  buildSentenceMiningWarmupPrompt,
  resolveEnglishLabUrl,
} from '@/lib/english-lab';
import { useRememberedSubTab } from '@/lib/use-subtab';
import { computeEnglishLabBadge } from '@/lib/pillar-badges';
import { useEnglishLabLocalAuth } from '@/lib/learning-loop-storage';
import { PillarCueStrip } from '@/components/PillarCueStrip';
import { triggerParticleBurst } from '@/components/motion/MotionPrimitives';
import {
  API_CACHE_KEYS,
  fetchCachedJson,
  getCachedApiData,
  invalidateApiCache,
  setCachedApiData,
} from '@/lib/client-cache';
import {
  useLocalCoreSettingsOverride,
  useWorkbenchPreferences,
} from '@/lib/preferences';
import type {
  ApiErrorResponse,
  CheckoutResponse,
  CreateVocabCardInput,
  CreateVocabCardsResponse,
  DeleteVocabCardResponse,
  SyncStatus,
  TabCommonProps,
  VocabCard,
  VocabDeckKey,
} from '@/types/compound';
import { getTodaySGT, isValidHttpUrl } from '@/lib/ui-meta';
import {
  VOCAB_DECK_META,
  VOCAB_DECK_ORDER,
  applyReviewedCardToDecksResponse,
  type GetVocabDecksResponse,
  type PatchVocabReviewResponse,
  type PostVocabReviewSessionResponse,
  type VocabDeckSummary,
} from '@/lib/vocab-utils';
import {
  FEATURED_STARTER_DECKS,
  SRS_STAGE_BUCKETS,
  STARTER_VOCAB_PACK_META,
  extractHostname,
  getCardStageBucket,
  type EnglishMiningPanel,
  type SrsStageBucketId,
} from '@/components/english/english-constants';
import { EnglishWarmupView } from '@/components/english/EnglishWarmupView';
import { EnglishMiningView } from '@/components/english/EnglishMiningView';
import { EnglishLabView } from '@/components/english/EnglishLabView';

const FlashcardModal = dynamic(
  () =>
    import('@/components/english/FlashcardModal').then(
      (m) => m.FlashcardModal,
    ),
  { ssr: false },
);

const VocabImportModal = dynamic(
  () =>
    import('@/components/english/VocabImportModal').then(
      (m) => m.VocabImportModal,
    ),
  { ssr: false },
);

export const EnglishTab = memo(function EnglishTab({
  dashboard,
  onRefresh,
  onStartFocus,
  onOpenCheckout,
  onOpenSettings,
  onToast,
}: TabCommonProps) {
  const prefs = useWorkbenchPreferences();
  const localCoreOverride = useLocalCoreSettingsOverride();
  const [labLocalAuthCode, setLabLocalAuthCode] = useEnglishLabLocalAuth();

  const [subView, setSubView] = useRememberedSubTab('english');
  const [miningPanel, setMiningPanel] = useState<EnglishMiningPanel>('decks');
  const wordTableRef = useRef<HTMLElement | null>(null);
  const [decksData, setDecksData] = useState<GetVocabDecksResponse | null>(() =>
    getCachedApiData<GetVocabDecksResponse>(API_CACHE_KEYS.vocabDecksAll),
  );
  const [loading, setLoading] = useState<boolean>(
    () => !getCachedApiData<GetVocabDecksResponse>(API_CACHE_KEYS.vocabDecksAll),
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exportingDeck, setExportingDeck] = useState<VocabDeckKey | 'all' | null>(null);

  // Flashcard review modal state
  const [flashcardState, setFlashcardState] = useState<{
    open: boolean;
    sessionId: number;
    deckKey: VocabDeckKey | 'all';
    cards: VocabCard[];
    isPracticeAhead: boolean;
  }>({
    open: false,
    sessionId: 0,
    deckKey: 'cet4',
    cards: [],
    isPracticeAhead: false,
  });

  // Bulk import drawer/modal state
  const [importState, setImportState] = useState<{
    open: boolean;
    sessionId: number;
    deck: VocabDeckKey;
  }>({
    open: false,
    sessionId: 0,
    deck: 'cet4',
  });

  // Word table explorer & SRS stage filter state
  const [activeListDeck, setActiveListDeck] = useState<VocabDeckKey | 'all'>('all');
  const [activeStageBucket, setActiveStageBucket] = useState<SrsStageBucketId | null>(
    null,
  );
  const [listDueOnly, setListDueOnly] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [vocabListLimit, setVocabListLimit] = useState<number>(12);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const loadingFlashcardDeckRef = useRef(false);
  const [remoteTableState, setRemoteTableState] = useState<{
    key: string;
    cards: VocabCard[];
  } | null>(null);
  const [decksRefreshNonce, setDecksRefreshNonce] = useState<number>(0);

  // 「不背单词」3-second capsule bar state (reactive to prefs until user edits draft)
  const [bbdcWordsDraft, setBbdcWordsDraft] = useState<string | null>(null);
  const [bbdcMinutesDraft, setBbdcMinutesDraft] = useState<string | null>(null);
  const bbdcWords = bbdcWordsDraft ?? String(prefs.english_quick_words);
  const bbdcMinutes = bbdcMinutesDraft ?? String(prefs.english_quick_minutes);

  const [submittingBbdc, setSubmittingBbdc] = useState<boolean>(false);
  const [bbdcSyncStatus, setBbdcSyncStatus] = useState<SyncStatus | null>(null);
  const bbdcSubmitLock = useSubmitLock();
  const bbdcIdempRef = useRef<{ fingerprint: string; key: string } | null>(null);

  // One-Tap Starter Pack Loader state
  const [loadingStarterKey, setLoadingStarterKey] = useState<
    VocabDeckKey | 'bundle' | null
  >(null);

  // Inline 1-Minute Sprint Flashcard state
  const [sprintFlipped, setSprintFlipped] = useState<boolean>(false);
  const [sprintSubmitting, setSprintSubmitting] = useState<
    'know' | 'forgot' | null
  >(null);
  const [sprintSettling, setSprintSettling] = useState<boolean>(false);
  const [sprintSettleError, setSprintSettleError] = useState<string | null>(null);
  const [sprintReviewedIds, setSprintReviewedIds] = useState<string[]>([]);
  const [sprintCombo, setSprintCombo] = useState<number>(0);
  const [sprintMaxCombo, setSprintMaxCombo] = useState<number>(0);
  const [sprintSessionReviewed, setSprintSessionReviewed] = useState<number>(0);
  const [sprintSessionXp, setSprintSessionXp] = useState<number>(0);
  const [sprintUnsettled, setSprintUnsettled] = useState<{
    reviewed: number;
    know: number;
    forgot: number;
  }>({ reviewed: 0, know: 0, forgot: 0 });
  const sprintStartedAtRef = useRef<number | null>(null);

  // ==========================================================================
  // Fetch Decks & Cards
  // ==========================================================================

  const fetchDecks = useCallback(async (silent = false, force = true) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetchCachedJson<GetVocabDecksResponse | ApiErrorResponse>(
        API_CACHE_KEYS.vocabDecksAll,
        { staleMs: 45_000, force },
      );
      const data = res.data;

      if (!res.ok || !data || !data.ok) {
        setLoadError(
          data && !data.ok && data.error
            ? data.error
            : `词库加载失败（HTTP ${res.status}）`,
        );
        return;
      }

      setDecksData(data);
      setDecksRefreshNonce((n) => n + 1);
      setLoadError(null);
    } catch {
      setLoadError('网络连接异常，暂无法读取英语分池词库');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function initLoad() {
      try {
        const res = await fetchCachedJson<
          GetVocabDecksResponse | ApiErrorResponse
        >(API_CACHE_KEYS.vocabDecksAll, { staleMs: 45_000, force: false });
        if (cancelled) return;
        const data = res.data;

        if (!res.ok || !data || !data.ok) {
          setLoadError(
            data && !data.ok && data.error
              ? data.error
              : `词库加载失败（HTTP ${res.status}）`,
          );
          return;
        }

        setDecksData(data);
        setLoadError(null);
      } catch {
        if (!cancelled) {
          setLoadError('网络连接异常，暂无法读取英语分池词库');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void initLoad();
    return () => {
      cancelled = true;
    };
  }, []);

  // ==========================================================================
  // Derived Telemetry & 5-Stage SRS Ebbinghaus Distribution
  // ==========================================================================

  const englishFocusDefault = prefs.focus_defaults.english;
  const progress = dashboard?.pillars.english;
  const focusedMinutes = progress?.focused_minutes ?? 0;
  const targetMinutes = progress?.target_minutes ?? 60;
  const focusPercent = Math.max(
    0,
    Math.min(100, Math.round(progress?.completion_percent ?? 0)),
  );
  const focusCompleted = Boolean(progress?.completed);

  const englishSiteUrl =
    localCoreOverride?.english_site_url?.trim() ||
    dashboard?.english_site_url?.trim() ||
    '';
  const hasEnglishUrl = isValidHttpUrl(englishSiteUrl);
  const englishSiteHost = hasEnglishUrl ? extractHostname(englishSiteUrl) : null;
  const englishLabUrl = useMemo(
    () => resolveEnglishLabUrl(englishSiteUrl, prefs.english_lab_url),
    [englishSiteUrl, prefs.english_lab_url],
  );
  const englishLabLaunchUrl = useMemo(
    () => buildEnglishLabLaunchUrl(englishLabUrl, labLocalAuthCode),
    [englishLabUrl, labLocalAuthCode],
  );
  const hasEnglishLabUrl = isValidHttpUrl(englishLabUrl);

  const today = decksData?.today ?? dashboard?.date ?? getTodaySGT();
  const allCards = useMemo(() => decksData?.cards ?? [], [decksData]);

  const sentenceWarmupCards = useMemo(() => {
    const due = allCards.filter(
      (c) => !c.next_review_date || c.next_review_date <= today,
    );
    const pool = due.length > 0 ? due : allCards;
    const withExample = pool.filter((c) => Boolean(c.example?.trim()));
    const withoutExample = pool.filter((c) => !c.example?.trim());
    return [...withExample, ...withoutExample].slice(0, 5);
  }, [allCards, today]);

  const sentenceWarmupPrompt = useMemo(
    () => buildSentenceMiningWarmupPrompt(sentenceWarmupCards),
    [sentenceWarmupCards],
  );

  const deckSummaries: VocabDeckSummary[] = useMemo(() => {
    if (decksData?.decks) return decksData.decks;
    return VOCAB_DECK_ORDER.map((key) => {
      const meta = VOCAB_DECK_META[key];
      return {
        key,
        name: meta.name,
        full_name: meta.fullName,
        badge: meta.badge,
        description: meta.description,
        total: 0,
        due: 0,
        mastered: 0,
        learning: 0,
        mastery_percent: 0,
      };
    });
  }, [decksData]);

  const totalVocabCount = decksData?.total_count ?? 0;
  const totalDueCount = decksData?.due_count ?? 0;
  const totalMasteredCount = decksData?.mastered_count ?? 0;

  const srsTelemetry = useMemo(() => {
    const serverCounts = decksData?.stage_counts;
    const serverDueCounts = decksData?.stage_due_counts;
    const counts: Record<SrsStageBucketId, number> = serverCounts
      ? {
          0: serverCounts[0] ?? 0,
          1: serverCounts[1] ?? 0,
          2: serverCounts[2] ?? 0,
          3: serverCounts[3] ?? 0,
          4: serverCounts[4] ?? 0,
        }
      : { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
    const dueCounts: Record<SrsStageBucketId, number> = serverDueCounts
      ? {
          0: serverDueCounts[0] ?? 0,
          1: serverDueCounts[1] ?? 0,
          2: serverDueCounts[2] ?? 0,
          3: serverDueCounts[3] ?? 0,
          4: serverDueCounts[4] ?? 0,
        }
      : { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };

    if (!serverCounts) {
      for (const card of allCards) {
        const bucket = getCardStageBucket(card.stage);
        counts[bucket] += 1;
        if (!card.next_review_date || card.next_review_date <= today) {
          dueCounts[bucket] += 1;
        }
      }
    }

    const total = serverCounts
      ? counts[0] + counts[1] + counts[2] + counts[3] + counts[4]
      : allCards.length;
    const stageWeightSum =
      counts[1] * 0.25 + counts[2] * 0.5 + counts[3] * 0.75 + counts[4];
    const maxStageCount = Math.max(
      1,
      counts[0],
      counts[1],
      counts[2],
      counts[3],
      counts[4],
    );
    const masteryPercent =
      total > 0 ? Math.round((counts[4] / total) * 100) : 0;
    const retentionIndexPercent =
      total > 0 ? Math.round((stageWeightSum / total) * 100) : 0;
    const activeConsolidatingCount = counts[1] + counts[2] + counts[3];

    return {
      counts,
      dueCounts,
      maxStageCount,
      masteryPercent,
      retentionIndexPercent,
      activeConsolidatingCount,
    };
  }, [allCards, decksData?.stage_counts, decksData?.stage_due_counts, today]);

  const activeStageMeta =
    activeStageBucket !== null ? SRS_STAGE_BUCKETS[activeStageBucket] : null;

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const remoteTableQueryKey = useMemo(() => {
    const trimmedQ = deferredSearchQuery.trim();
    const needsRemoteTable =
      Boolean(decksData?.cards_truncated) &&
      (activeListDeck !== 'all' ||
        activeStageBucket !== null ||
        listDueOnly ||
        trimmedQ.length > 0 ||
        vocabListLimit > allCards.length);
    if (!needsRemoteTable) return null;

    const params = new URLSearchParams();
    params.set('deck', activeListDeck);
    if (activeStageBucket !== null) {
      params.set('stage', String(activeStageBucket));
    }
    if (listDueOnly) {
      params.set('dueOnly', 'true');
    }
    if (trimmedQ) {
      params.set('q', trimmedQ);
    }
    const fetchLimit = Math.min(2000, Math.max(500, vocabListLimit + 50));
    params.set('limit', String(fetchLimit));
    return `/api/vocab/decks?${params.toString()}`;
  }, [
    activeListDeck,
    activeStageBucket,
    allCards.length,
    decksData?.cards_truncated,
    deferredSearchQuery,
    listDueOnly,
    vocabListLimit,
  ]);

  useEffect(() => {
    if (!remoteTableQueryKey) return;
    let cancelled = false;

    async function loadFilteredTable() {
      const res = await fetchCachedJson<
        GetVocabDecksResponse | ApiErrorResponse
      >(remoteTableQueryKey!, { staleMs: 30_000, force: false });
      if (cancelled) return;
      if (res.ok && res.data && res.data.ok) {
        setRemoteTableState({
          key: remoteTableQueryKey!,
          cards: res.data.cards,
        });
      }
    }

    void loadFilteredTable();
    return () => {
      cancelled = true;
    };
  }, [decksRefreshNonce, remoteTableQueryKey]);

  const visibleListCards = useMemo(() => {
    if (remoteTableQueryKey && remoteTableState?.key === remoteTableQueryKey) {
      return remoteTableState.cards;
    }
    const q = deferredSearchQuery.trim().toLowerCase();
    return allCards.filter((card) => {
      if (activeListDeck !== 'all' && card.deck !== activeListDeck) {
        return false;
      }
      if (
        activeStageBucket !== null &&
        getCardStageBucket(card.stage) !== activeStageBucket
      ) {
        return false;
      }
      if (listDueOnly && card.next_review_date && card.next_review_date > today) {
        return false;
      }
      if (q) {
        const hay = `${card.word} ${card.phonetic ?? ''} ${card.meaning ?? ''} ${card.example ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    activeListDeck,
    activeStageBucket,
    allCards,
    deferredSearchQuery,
    listDueOnly,
    remoteTableQueryKey,
    remoteTableState,
    today,
  ]);

  // Inline 1-Minute Sprint Flashcard queue (due cards first, fallback to lowest-stage practice)
  const sprintQueueInfo = useMemo(() => {
    if (allCards.length === 0) {
      return {
        currentCard: null as VocabCard | null,
        remainingCount: 0,
        isPracticeAhead: false,
      };
    }

    const doneSet = new Set(sprintReviewedIds);
    const dueCandidates = allCards.filter(
      (c) =>
        (!c.next_review_date || c.next_review_date <= today) &&
        !doneSet.has(c.id),
    );
    if (dueCandidates.length > 0) {
      return {
        currentCard: dueCandidates[0] ?? null,
        remainingCount: dueCandidates.length,
        isPracticeAhead: false,
      };
    }

    const practiceCandidates = allCards
      .filter((c) => !doneSet.has(c.id))
      .sort((a, b) => a.stage - b.stage);
    return {
      currentCard: practiceCandidates[0] ?? null,
      remainingCount: practiceCandidates.length,
      isPracticeAhead: true,
    };
  }, [allCards, sprintReviewedIds, today]);

  const currentSprintCard = sprintQueueInfo.currentCard;

  // ==========================================================================
  // Handlers
  // ==========================================================================

  function scrollToWordTable() {
    window.setTimeout(() => {
      wordTableRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 60);
  }

  function handleStageBucketSelect(bucketId: SrsStageBucketId) {
    const next = activeStageBucket === bucketId ? null : bucketId;
    setActiveStageBucket(next);
    if (next !== null) {
      if (subView !== 'mining') {
        setSubView('mining');
      }
      setMiningPanel('table');
      scrollToWordTable();
    }
  }

  function handleOpenEnglishSite() {
    if (!hasEnglishUrl) {
      if (onOpenSettings) {
        onOpenSettings('focus', true);
      }
      onToast(
        '尚未配置四级刷词网址，请在「专注与外链」中填入英语学习网站 URL',
        undefined,
        'error',
      );
      return;
    }
    window.open(englishSiteUrl, '_blank', 'noopener,noreferrer');
  }

  function openImportModal(deck: VocabDeckKey) {
    setImportState((prev) => ({
      open: true,
      sessionId: prev.sessionId + 1,
      deck,
    }));
  }

  async function handleStartFlashcards(deckKey: VocabDeckKey | 'all') {
    if (loadingFlashcardDeckRef.current) return;

    const targetSummary =
      deckKey === 'all'
        ? null
        : (deckSummaries.find((d) => d.key === deckKey) ?? null);
    const serverDeckTotal =
      deckKey === 'all' ? totalVocabCount : (targetSummary?.total ?? 0);
    const serverDeckDue =
      deckKey === 'all' ? totalDueCount : (targetSummary?.due ?? 0);

    if (decksData && serverDeckTotal === 0) {
      if (deckKey !== 'all') {
        openImportModal(deckKey);
        onToast(
          `「${VOCAB_DECK_META[deckKey].name}」暂无词条，先粘贴导入一批吧`,
          undefined,
          'info',
        );
      } else {
        openImportModal('cet4');
        onToast('词库尚未录入词汇，先粘贴导入一批吧', undefined, 'info');
      }
      return;
    }

    let pool =
      deckKey === 'all'
        ? allCards
        : allCards.filter((card) => card.deck === deckKey);
    let effectiveToday = today;

    const needsOnDemandDeckFetch =
      pool.length === 0 ||
      (deckKey !== 'all' &&
        (Boolean(decksData?.cards_truncated) || pool.length < serverDeckTotal)) ||
      (deckKey === 'all' && Boolean(decksData?.cards_truncated));

    if (needsOnDemandDeckFetch) {
      loadingFlashcardDeckRef.current = true;
      try {
        const primaryParams = new URLSearchParams({
          deck: deckKey,
          limit: '500',
        });
        if (serverDeckDue > 0) {
          primaryParams.set('dueOnly', 'true');
        }
        const primaryUrl = `/api/vocab/decks?${primaryParams.toString()}`;
        let res = await fetchCachedJson<
          GetVocabDecksResponse | ApiErrorResponse
        >(primaryUrl, { staleMs: 20_000, force: false });

        if (res.status === 401) {
          onToast('访问会话已失效，请重新输入 PIN 解锁', undefined, 'error');
          void onRefresh();
          return;
        }

        // 若因缓存过期导致 dueOnly 返回空列表但该词书仍有词条，则回退拉全池做提前巩固队列
        if (
          res.ok &&
          res.data &&
          res.data.ok &&
          res.data.cards.length === 0 &&
          serverDeckDue > 0
        ) {
          const fallbackUrl = `/api/vocab/decks?deck=${encodeURIComponent(deckKey)}&limit=500`;
          res = await fetchCachedJson<
            GetVocabDecksResponse | ApiErrorResponse
          >(fallbackUrl, { staleMs: 20_000, force: false });
        }

        const data = res.data;
        if (!res.ok || !data || !data.ok) {
          if (pool.length === 0) {
            onToast(
              data && !data.ok && data.error
                ? data.error
                : '加载刷卡队列失败，请稍后重试',
              undefined,
              'error',
            );
            return;
          }
        } else {
          pool = data.cards;
          effectiveToday = data.today || today;
        }
      } catch {
        if (pool.length === 0) {
          onToast('网络异常，暂无法加载该词书刷卡队列', undefined, 'error');
          return;
        }
      } finally {
        loadingFlashcardDeckRef.current = false;
      }
    }

    if (pool.length === 0) {
      if (deckKey !== 'all') {
        openImportModal(deckKey);
        onToast(
          `「${VOCAB_DECK_META[deckKey].name}」暂无词条，先粘贴导入一批吧`,
          undefined,
          'info',
        );
      } else {
        openImportModal('cet4');
        onToast('词库尚未录入词汇，先粘贴导入一批吧', undefined, 'info');
      }
      return;
    }

    const dueCards = pool.filter(
      (card) => !card.next_review_date || card.next_review_date <= effectiveToday,
    );

    if (dueCards.length > 0) {
      setFlashcardState((prev) => ({
        open: true,
        sessionId: prev.sessionId + 1,
        deckKey,
        cards: dueCards,
        isPracticeAhead: false,
      }));
    } else {
      const practiceCards = [...pool]
        .sort((a, b) => a.stage - b.stage)
        .slice(0, 15);
      setFlashcardState((prev) => ({
        open: true,
        sessionId: prev.sessionId + 1,
        deckKey,
        cards: practiceCards,
        isPracticeAhead: true,
      }));
    }
  }

  const handleCardReviewed = useCallback((updatedCard: VocabCard) => {
    setDecksData((prev) => {
      if (!prev) return prev;
      const nextPayload = applyReviewedCardToDecksResponse(prev, updatedCard);
      setCachedApiData(API_CACHE_KEYS.vocabDecksAll, nextPayload);
      return nextPayload;
    });
    setRemoteTableState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        cards: prev.cards.map((c) =>
          c.id === updatedCard.id ? updatedCard : c,
        ),
      };
    });
  }, []);

  const handleSessionComplete = useCallback(() => {
    invalidateApiCache([API_CACHE_KEYS.vocabDecksAll]);
    void Promise.all([fetchDecks(true, true), onRefresh()]);
  }, [fetchDecks, onRefresh]);

  const handleCloseFlashcards = useCallback(
    (hadReviews: boolean) => {
      setFlashcardState((prev) => ({ ...prev, open: false }));
      if (hadReviews) {
        invalidateApiCache([API_CACHE_KEYS.vocabDecksAll]);
        void Promise.all([fetchDecks(true, true), onRefresh()]);
      }
    },
    [fetchDecks, onRefresh],
  );

  async function handleExportAnki(deckKey: VocabDeckKey | 'all') {
    if (exportingDeck) return;
    setExportingDeck(deckKey);

    try {
      const res = await fetch(`/api/vocab/export?deck=${encodeURIComponent(deckKey)}`, {
        cache: 'no-store',
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as
          | ApiErrorResponse
          | null;
        onToast(
          errData?.error || '导出 Anki CSV 失败，请稍后重试',
          undefined,
          'error',
        );
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const filenameMatch = disposition.match(/filename="?([^"]+)"?/i);
      const filename =
        filenameMatch?.[1] ?? `compoundos-anki-${deckKey}-${today}.csv`;

      const downloadUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = downloadUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(downloadUrl);

      const label =
        deckKey === 'all' ? '全部词库' : VOCAB_DECK_META[deckKey].name;
      onToast(
        `已导出「${label}」Anki CSV（UTF-8 BOM），可直接导入 Anki`,
        undefined,
        'success',
      );
    } catch {
      onToast('网络异常，导出 Anki 失败', undefined, 'error');
    } finally {
      setExportingDeck(null);
    }
  }

  async function handleDeleteCard(card: VocabCard) {
    if (deletingId) return;
    setDeletingId(card.id);
    try {
      const res = await fetch(
        `/api/vocab/cards?id=${encodeURIComponent(card.id)}`,
        { method: 'DELETE' },
      );
      const data = (await res.json().catch(() => null)) as
        | DeleteVocabCardResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error
            ? data.error
            : '删除词条失败，请稍后重试',
          undefined,
          'error',
        );
        return;
      }

      setConfirmDeleteId(null);
      invalidateApiCache([
        API_CACHE_KEYS.vocabDecksAll,
        API_CACHE_KEYS.dashboard,
        API_CACHE_KEYS.weeklyInsights,
      ]);
      onToast(`已删除误录词条「${card.word}」`, undefined, 'success');
      await fetchDecks(true, true);
    } catch {
      onToast('网络异常，未能删除词条', undefined, 'error');
    } finally {
      setDeletingId(null);
    }
  }

  async function handleQuickLogBbdc(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submittingBbdc || !bbdcSubmitLock.tryLock()) return;

    const words = Math.round(Number(bbdcWords));
    const minutes = Math.round(Number(bbdcMinutes));
    if (!Number.isFinite(words) || words < 1 || words > 5000) {
      bbdcSubmitLock.release();
      onToast('请输入有效的背词数量（1 ~ 5000 词）', undefined, 'error');
      return;
    }
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 300) {
      bbdcSubmitLock.release();
      onToast('请输入有效的学习时长（1 ~ 300 分钟）', undefined, 'error');
      return;
    }

    const attemptFingerprint = `${words}:${minutes}`;
    if (bbdcIdempRef.current?.fingerprint !== attemptFingerprint) {
      bbdcIdempRef.current = {
        fingerprint: attemptFingerprint,
        key: createIdempotencyKey('bbdc'),
      };
    }
    const idempotencyKey = bbdcIdempRef.current.key;

    setSubmittingBbdc(true);
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': idempotencyKey,
        },
        body: JSON.stringify({
          mode: 'quick_loot',
          pillar: 'english',
          title: `不背单词 ${words} 词`,
          loot_summary: `「不背单词」完成 ${words} 词复习，专注 ${minutes} 分钟`,
          duration_minutes: minutes,
          tags: ['不背单词', '背单词'],
        }),
      });

      if (res.status === 401) {
        onToast('访问会话已失效，请重新输入 PIN 解锁', undefined, 'error');
        void onRefresh();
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
            : '快记打卡失败，请稍后重试',
          undefined,
          'error',
        );
        return;
      }

      bbdcIdempRef.current = null;
      setBbdcSyncStatus(data.sync_status);
      emitMilestoneFeedback(data);
      triggerParticleBurst(null, { count: 14, tone: 'amber' });
      await Promise.resolve(onRefresh());
      onToast(`已记录「不背单词」${words} 词 · ${minutes}m`, data.xp_earned);
    } catch {
      onToast('网络异常，未能提交「不背单词」快记', undefined, 'error');
    } finally {
      bbdcSubmitLock.release();
      setSubmittingBbdc(false);
    }
  }

  function speakSprintWord(word: string) {
    try {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(word);
      utterance.lang = 'en-US';
      utterance.rate = 0.94;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Gracefully ignore restricted speech synthesis environments
    }
  }

  async function handleLoadStarterPack(target: VocabDeckKey | 'bundle') {
    if (loadingStarterKey) return;
    setLoadingStarterKey(target);

    const isBundle = target === 'bundle';
    const deckKey: VocabDeckKey = isBundle ? 'cet4' : target;
    const packTitle = isBundle
      ? '全部精选 36 词'
      : STARTER_VOCAB_PACK_META[target].label;

    try {
      const { STARTER_VOCAB_PACK_CARDS } = await import(
        '@/components/english/starter-vocab-packs'
      );
      const cardsToLoad: CreateVocabCardInput[] = isBundle
        ? FEATURED_STARTER_DECKS.flatMap((k) => STARTER_VOCAB_PACK_CARDS[k])
        : STARTER_VOCAB_PACK_CARDS[target];

      const res = await fetch('/api/vocab/cards', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deck: deckKey,
          cards: cardsToLoad,
        }),
      });

      if (res.status === 401) {
        onToast('访问会话已失效，请重新输入 PIN 解锁', undefined, 'error');
        void onRefresh();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | CreateVocabCardsResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error
            ? data.error
            : `载入「${packTitle}」失败，请稍后重试`,
          undefined,
          'error',
        );
        return;
      }

      invalidateApiCache([
        API_CACHE_KEYS.vocabDecksAll,
        API_CACHE_KEYS.dashboard,
        API_CACHE_KEYS.weeklyInsights,
      ]);
      await fetchDecks(true, true);
      setSprintFlipped(false);

      if (data.inserted_count > 0) {
        onToast(
          `已一键载入「${packTitle}」（新增 ${data.inserted_count} 词），直接开刷翻卡！`,
          undefined,
          'success',
        );
      } else {
        onToast(
          `「${packTitle}」词条已全部在词库中，可直接开刷`,
          undefined,
          'info',
        );
      }
    } catch {
      onToast('网络异常，未能载入精选词包', undefined, 'error');
    } finally {
      setLoadingStarterKey(null);
    }
  }

  async function settleInlineSprintBatch(
    batch: { reviewed: number; know: number; forgot: number },
    extraCardXp = 0,
    comboSnapshot = sprintCombo,
  ): Promise<number> {
    if (batch.reviewed <= 0 || sprintSettling) return 0;
    setSprintSettling(true);
    setSprintSettleError(null);
    try {
      const startedAt = sprintStartedAtRef.current ?? Date.now();
      const durationSeconds = Math.max(
        1,
        Math.round((Date.now() - startedAt) / 1000),
      );
      const res = await fetch('/api/vocab/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          deck: 'all',
          reviewed_count: batch.reviewed,
          know_count: batch.know,
          fuzzy_count: 0,
          forgot_count: batch.forgot,
          duration_seconds: durationSeconds,
        }),
      });

      if (res.status === 401) {
        setSprintSettleError('会话已失效，解锁 PIN 后点「重试结算」入账');
        onToast('访问会话已失效，请重新输入 PIN 解锁', undefined, 'error');
        void onRefresh();
        return 0;
      }

      const data = (await res.json().catch(() => null)) as
        | PostVocabReviewSessionResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        const errMsg =
          data && !data.ok && data.error
            ? data.error
            : `冲刺结算入账失败（HTTP ${res.status}）`;
        setSprintSettleError(errMsg);
        onToast(`${errMsg}，已保留本轮进度可点击重试`, undefined, 'error');
        return 0;
      }

      sprintStartedAtRef.current = Date.now();
      setSprintUnsettled({ reviewed: 0, know: 0, forgot: 0 });
      setSprintSettleError(null);
      setSprintSessionXp((xp) => xp + data.xp_earned);
      emitMilestoneFeedback(data);
      triggerParticleBurst(null, { count: 14, tone: 'mint' });
      invalidateApiCache([API_CACHE_KEYS.dashboard]);
      void onRefresh();

      const totalAward = extraCardXp + data.xp_earned;
      onToast(
        data.grand_slam_triggered
          ? `1 分钟翻卡冲刺完成（${batch.reviewed} 词 · 连击 ×${comboSnapshot}）并触发全满贯！`
          : `本轮 ${batch.reviewed} 词冲刺入账！连击 ×${comboSnapshot}，今日英语支柱已点亮`,
        totalAward,
      );
      return data.xp_earned;
    } catch {
      setSprintSettleError('网络异常，本轮翻卡结算未入账，请稍后重试');
      onToast('网络异常，冲刺结算未入账，已保留待结算词数', undefined, 'error');
      return 0;
    } finally {
      setSprintSettling(false);
    }
  }

  async function handleInlineSprintRate(rating: 'know' | 'forgot') {
    if (!currentSprintCard || sprintSubmitting || sprintSettling) return;
    if (sprintStartedAtRef.current === null) {
      sprintStartedAtRef.current = Date.now();
    }

    const card = currentSprintCard;
    const isLastInQueue = sprintQueueInfo.remainingCount <= 1;
    setSprintSubmitting(rating);

    try {
      const res = await fetch('/api/vocab/review', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: card.id,
          rating,
        }),
      });

      if (res.status === 401) {
        onToast('访问会话已失效，请重新输入 PIN 解锁', undefined, 'error');
        void onRefresh();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | PatchVocabReviewResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error
            ? data.error
            : '提交翻卡结果失败，请稍后重试',
          undefined,
          'error',
        );
        return;
      }

      emitMilestoneFeedback(data);
      handleCardReviewed(data.card);
      setSprintFlipped(false);
      setSprintReviewedIds((prev) => [...prev, card.id]);

      const nextCombo = rating === 'know' ? sprintCombo + 1 : 0;
      const nextMaxCombo = Math.max(sprintMaxCombo, nextCombo);
      const nextUnsettled = {
        reviewed: sprintUnsettled.reviewed + 1,
        know: sprintUnsettled.know + (rating === 'know' ? 1 : 0),
        forgot: sprintUnsettled.forgot + (rating === 'forgot' ? 1 : 0),
      };

      setSprintCombo(nextCombo);
      setSprintMaxCombo(nextMaxCombo);
      setSprintSessionReviewed((n) => n + 1);
      setSprintSessionXp((xp) => xp + data.xp_earned);
      setSprintUnsettled(nextUnsettled);

      const shouldAutoSettle = nextUnsettled.reviewed >= 3 || isLastInQueue;
      if (shouldAutoSettle) {
        await settleInlineSprintBatch(nextUnsettled, data.xp_earned, nextCombo);
      } else {
        onToast(
          rating === 'know'
            ? `「${card.word}」记住了 · 连击 ×${nextCombo}（+${data.interval_days}天）`
            : `「${card.word}」已标为再记一次 · 明天巩固`,
          data.xp_earned,
        );
      }
    } catch {
      onToast('网络异常，未能提交翻卡进度', undefined, 'error');
    } finally {
      setSprintSubmitting(null);
    }
  }

  function handleRestartInlineSprint() {
    setSprintReviewedIds([]);
    setSprintFlipped(false);
    sprintStartedAtRef.current = Date.now();
  }

  const labTabBadge = computeEnglishLabBadge({
    hasLabUrl: hasEnglishLabUrl,
    hasLocalAuth: Boolean(labLocalAuthCode),
  });

  const englishMoreItems: MoreMenuItem[] = [
    {
      id: 'site',
      label: englishSiteHost
        ? `去四级刷词 (${englishSiteHost})`
        : '去四级网站刷词',
      badge: hasEnglishUrl ? '外链' : '待配',
      badgeTone: hasEnglishUrl ? 'default' : 'amber',
      icon: <ArrowUpRight className="h-3.5 w-3.5 text-sky-ink" />,
      onClick: handleOpenEnglishSite,
    },
    {
      id: 'import',
      label: '导入词条 / 词表',
      badge: totalVocabCount > 0 ? `${totalVocabCount}词` : '导入',
      badgeTone: 'default',
      icon: <Upload className="h-3.5 w-3.5 text-sky-ink" />,
      onClick: () =>
        openImportModal(activeListDeck === 'all' ? 'cet4' : activeListDeck),
    },
    {
      id: 'checkout',
      label: '粘贴 AI 结账 JSON',
      badge: 'AI',
      badgeTone: 'mint',
      icon: <ClipboardPaste className="h-3.5 w-3.5 text-mint-ink" />,
      onClick: () => onOpenCheckout('english', undefined, 'gemini_json'),
    },
    ...(!hasEnglishUrl && onOpenSettings
      ? [
          {
            id: 'settings-url',
            label: '配置四级网站外链',
            icon: <Settings2 className="h-3.5 w-3.5 text-amber-ink" />,
            tone: 'amber' as const,
            onClick: () => onOpenSettings('focus', true),
          },
        ]
      : []),
    {
      id: 'refresh',
      label: '刷新词库与专注',
      icon: (
        <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
      ),
      disabled: loading,
      onClick: () => {
        void Promise.all([fetchDecks(), onRefresh()]);
        onToast('已刷新英语词库与专注数据');
      },
    },
  ];

  const englishRings = useMemo(() => {
    const base = computeEnglishRings({
      focusedMinutes,
      targetMinutes,
      focusCompleted,
      dueCount: totalDueCount,
      totalVocabCount,
      masteredCount: totalMasteredCount,
      hasLabUrl: hasEnglishLabUrl,
      hasLocalAuth: Boolean(labLocalAuthCode),
    });
    return [
      {
        ...base[0],
        active: subView === 'warmup',
        onClick: () => onStartFocus('english', englishFocusDefault),
      },
      {
        ...base[1],
        onClick: () => {
          if (totalVocabCount > 0) {
            void handleStartFlashcards('all');
          } else {
            setMiningPanel('decks');
            setSubView('mining');
          }
        },
      },
      {
        ...base[2],
        active: subView === 'mining',
        onClick: () => {
          setMiningPanel('decks');
          setSubView('mining');
        },
      },
      {
        ...base[3],
        active: subView === 'lab',
        onClick: () => setSubView('lab'),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    englishFocusDefault,
    focusCompleted,
    focusedMinutes,
    hasEnglishLabUrl,
    labLocalAuthCode,
    onStartFocus,
    subView,
    targetMinutes,
    totalDueCount,
    totalMasteredCount,
    totalVocabCount,
  ]);

  // ==========================================================================
  // Render
  // ==========================================================================

  return (
    <div className="min-w-0 space-y-2 wide:space-y-3">
      {/* ==================================================================== */}
      {/* 1. V12 EDITORIAL HERO BANNER (hero-english.webp)                     */}
      {/* ==================================================================== */}
      <PageHeroBanner
        theme={V12_HERO_THEMES.english}
        ariaLabel="英语实战主视觉总览"
        title="英语实战"
        badge={focusCompleted ? '今日达标' : `目标 ${targetMinutes}m`}
        extraBadges={
          <>
            {totalDueCount > 0 && (
              <span className="inline-flex shrink-0 items-center rounded-full border border-[#E6A94D]/45 bg-[#E6A94D]/20 px-2 py-0.5 font-mono text-[11px] font-bold leading-tight tabular-nums text-[#FCE1A6]">
                {totalDueCount} 词待刷
              </span>
            )}
            {focusCompleted && (
              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-[#74D8B3]/40 bg-[#4B8B73]/30 px-2 py-0.5 text-[11px] font-bold leading-tight text-[#D4F7E8]">
                <Check className="h-3 w-3 stroke-[2.8]" aria-hidden="true" />
                <span>已完成</span>
              </span>
            )}
          </>
        }
        summary={
          <>
            <span>
              今日专注 <strong className="font-extrabold text-white">{focusedMinutes}</strong>/{targetMinutes}m
            </span>
            <span aria-hidden="true" className="text-white/45">·</span>
            <span>
              待复习 <strong className="font-extrabold text-white">{totalDueCount}</strong> 词
            </span>
            <span aria-hidden="true" className="text-white/45">·</span>
            <span>
              词库总数 <strong className="font-extrabold text-white">{totalVocabCount}</strong>
            </span>
          </>
        }
        progressPercent={focusPercent}
        progressLabel={`${focusedMinutes}/${targetMinutes}m`}
        warningText={loadError || decksData?.warning || null}
        actions={
          <>
            <button
              type="button"
              onClick={() => onStartFocus('english', englishFocusDefault)}
              className="btn-mango v13-shimmer-border v13-jelly inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-extrabold tabular-nums sm:h-9 sm:min-h-[36px]"
            >
              <Play className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
              <span>{englishFocusDefault}m 专注</span>
            </button>

            {totalDueCount > 0 ? (
              <button
                type="button"
                onClick={() => void handleStartFlashcards('all')}
                className="v13-jelly inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-white/15 px-3 text-xs font-bold tabular-nums text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_4px_12px_-6px_rgba(0,0,0,0.32)] sm:h-9 sm:min-h-[36px] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/24"
              >
                <Zap className="h-3.5 w-3.5 shrink-0 text-[#FCE1A6]" aria-hidden="true" />
                <span>联刷 {totalDueCount} 词</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setSubView('lab')}
                className="v13-jelly inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-white/15 px-3 text-xs font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_4px_12px_-6px_rgba(0,0,0,0.32)] sm:h-9 sm:min-h-[36px] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/24"
              >
                <FlaskConical className="h-3.5 w-3.5 shrink-0 text-[#DCEEFF]" aria-hidden="true" />
                <span>CET-4 Lab</span>
              </button>
            )}

            <MoreMenu
              variant="hero"
              items={englishMoreItems}
              ariaLabel="英语工作台更多操作"
            />
          </>
        }
      />

      {/* ==================================================================== */}
      {/* 2. V12 FOUR-RING METRIC RHYTHM STRIP                                 */}
      {/* ==================================================================== */}
      <PillarMetricStrip
        ariaLabel="英语实战四维节奏圆环"
        tone="sky"
        items={englishRings}
      />

      {/* V8 Atomic Habits If-Then Trigger Cue */}
      <PillarCueStrip
        pillar="english"
        onStartFocus={onStartFocus}
        onOpenSettings={onOpenSettings}
      />

      {/* ==================================================================== */}
      {/* 2. V9 SEGMENTED TABS: 今日热身（默认）｜ 语境挖句 ｜ CET-4 Lab        */}
      {/* ==================================================================== */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedTabs
          idPrefix="english-view"
          ariaLabel="英语工作台子视图切换"
          value={subView}
          onChange={setSubView}
          fullWidthOnMobile
          items={[
            {
              id: 'warmup',
              label: '今日热身',
              icon: <Sparkles className="h-3.5 w-3.5" />,
              badge:
                totalDueCount > 0
                  ? totalDueCount
                  : totalVocabCount > 0
                    ? '已清'
                    : null,
              badgeTone: totalDueCount > 0 ? 'alert' : 'mint',
            },
            {
              id: 'mining',
              label: '语境挖句',
              icon: <BookOpen className="h-3.5 w-3.5" />,
              badge: totalVocabCount > 0 ? totalVocabCount : 0,
              showZeroBadge: true,
              badgeTone: 'default',
            },
            {
              id: 'lab',
              label: 'CET-4 Lab',
              shortLabel: 'Lab',
              icon: <FlaskConical className="h-3.5 w-3.5" />,
              badge: labTabBadge.text,
              badgeTone: labTabBadge.tone,
            },
          ]}
        />

        {totalDueCount > 0 && (
          <button
            type="button"
            onClick={() => void handleStartFlashcards('all')}
            className="btn-mango hidden min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-xs tabular-nums sm:inline-flex"
          >
            <Zap className="h-3.5 w-3.5 fill-current" />
            <span>全屏联刷 ({totalDueCount})</span>
          </button>
        )}
      </div>

      {/* TAB 1: 今日热身 ('warmup') */}
      {subView === 'warmup' ? (
        <EnglishWarmupView
          allCardsCount={allCards.length}
          sentenceWarmupCards={sentenceWarmupCards}
          sentenceWarmupPrompt={sentenceWarmupPrompt}
          currentSprintCard={currentSprintCard}
          sprintRemainingCount={sprintQueueInfo.remainingCount}
          sprintFlipped={sprintFlipped}
          setSprintFlipped={setSprintFlipped}
          sprintSubmitting={sprintSubmitting}
          sprintSettling={sprintSettling}
          sprintSettleError={sprintSettleError}
          sprintCombo={sprintCombo}
          sprintMaxCombo={sprintMaxCombo}
          sprintSessionReviewed={sprintSessionReviewed}
          sprintSessionXp={sprintSessionXp}
          sprintUnsettled={sprintUnsettled}
          onSettleInlineSprint={settleInlineSprintBatch}
          onStartFlashcards={(dk) => {
            void handleStartFlashcards(dk);
          }}
          onSpeakWord={speakSprintWord}
          onRateInlineSprint={handleInlineSprintRate}
          onRestartInlineSprint={handleRestartInlineSprint}
          bbdcWords={bbdcWords}
          setBbdcWordsDraft={setBbdcWordsDraft}
          bbdcMinutes={bbdcMinutes}
          setBbdcMinutesDraft={setBbdcMinutesDraft}
          defaultQuickWords={prefs.english_quick_words}
          defaultQuickMinutes={prefs.english_quick_minutes}
          defaultDrawCount={prefs.english_draw_count}
          submittingBbdc={submittingBbdc}
          bbdcSyncStatus={bbdcSyncStatus}
          onQuickLogBbdc={handleQuickLogBbdc}
          totalVocabCount={totalVocabCount}
          totalMasteredCount={totalMasteredCount}
          totalDueCount={totalDueCount}
          labTabBadge={labTabBadge}
          onSelectMiningPanel={setMiningPanel}
          onSelectSubView={setSubView}
          onStartFocus={onStartFocus}
          onOpenCheckout={onOpenCheckout}
          onToast={onToast}
        />
      ) : (
        <div
          role="tabpanel"
          id="english-view-panel-warmup"
          aria-labelledby="english-view-tab-warmup"
          hidden
        />
      )}

      {/* TAB 2: 语境挖句 ('mining') */}
      {subView === 'mining' ? (
        <EnglishMiningView
          miningPanel={miningPanel}
          setMiningPanel={setMiningPanel}
          loading={loading}
          hasDecksData={Boolean(decksData)}
          today={today}
          allCards={allCards}
          deckSummaries={deckSummaries}
          totalVocabCount={totalVocabCount}
          totalMasteredCount={totalMasteredCount}
          totalDueCount={totalDueCount}
          defaultDrawCount={prefs.english_draw_count}
          loadingStarterKey={loadingStarterKey}
          onLoadStarterPack={handleLoadStarterPack}
          exportingDeck={exportingDeck}
          onExportAnki={handleExportAnki}
          onStartFlashcards={(dk) => {
            void handleStartFlashcards(dk);
          }}
          onOpenImportModal={openImportModal}
          srsTelemetry={srsTelemetry}
          activeStageBucket={activeStageBucket}
          setActiveStageBucket={setActiveStageBucket}
          activeStageMeta={activeStageMeta}
          onStageBucketSelect={handleStageBucketSelect}
          wordTableRef={wordTableRef}
          onScrollToWordTable={scrollToWordTable}
          activeListDeck={activeListDeck}
          setActiveListDeck={setActiveListDeck}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          listDueOnly={listDueOnly}
          setListDueOnly={setListDueOnly}
          visibleListCards={visibleListCards}
          vocabListLimit={vocabListLimit}
          setVocabListLimit={setVocabListLimit}
          confirmDeleteId={confirmDeleteId}
          setConfirmDeleteId={setConfirmDeleteId}
          deletingId={deletingId}
          onDeleteCard={handleDeleteCard}
          onOpenCheckout={onOpenCheckout}
          onToast={onToast}
        />
      ) : (
        <div
          role="tabpanel"
          id="english-view-panel-mining"
          aria-labelledby="english-view-tab-mining"
          hidden
        />
      )}

      {/* TAB 3: CET-4 Lab ('lab') */}
      {subView === 'lab' ? (
        <EnglishLabView
          hasEnglishLabUrl={hasEnglishLabUrl}
          englishLabLaunchUrl={englishLabLaunchUrl}
          englishLabNote={prefs.english_lab_note}
          labLocalAuthCode={labLocalAuthCode}
          setLabLocalAuthCode={setLabLocalAuthCode}
          onOpenSettings={onOpenSettings}
          onOpenImportModal={openImportModal}
          onOpenEnglishSite={handleOpenEnglishSite}
          onToast={onToast}
        />
      ) : (
        <div
          role="tabpanel"
          id="english-view-panel-lab"
          aria-labelledby="english-view-tab-lab"
          hidden
        />
      )}

      {flashcardState.open && (
        <ModalErrorBoundary
          modalName="英语闪卡复习"
          open={flashcardState.open}
          onClose={() => handleCloseFlashcards(false)}
        >
          <FlashcardModal
            key={flashcardState.sessionId}
            open={flashcardState.open}
            deckKey={flashcardState.deckKey}
            initialCards={flashcardState.cards}
            isPracticeAhead={flashcardState.isPracticeAhead}
            onClose={handleCloseFlashcards}
            onCardReviewed={handleCardReviewed}
            onSessionComplete={handleSessionComplete}
            onToast={onToast}
          />
        </ModalErrorBoundary>
      )}

      {importState.open && (
        <ModalErrorBoundary
          modalName="批量导入英语词汇"
          open={importState.open}
          onClose={() => setImportState((prev) => ({ ...prev, open: false }))}
        >
          <VocabImportModal
            key={importState.sessionId}
            open={importState.open}
            initialDeck={importState.deck}
            onClose={() => setImportState((prev) => ({ ...prev, open: false }))}
            onImported={async () => {
              invalidateApiCache([
                API_CACHE_KEYS.vocabDecksAll,
                API_CACHE_KEYS.dashboard,
                API_CACHE_KEYS.weeklyInsights,
              ]);
              await fetchDecks(true, true);
            }}
            onToast={onToast}
          />
        </ModalErrorBoundary>
      )}
    </div>
  );
});
