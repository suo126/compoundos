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
import {
  AlertCircle,
  ArrowUpRight,
  BookOpen,
  Check,
  ClipboardPaste,
  Clock3,
  Copy,
  Download,
  Eye,
  EyeOff,
  Flame,
  FlaskConical,
  KeyRound,
  Loader2,
  Maximize2,
  Minus,
  PackagePlus,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { MoreMenu, type MoreMenuItem } from '@/components/ui/MoreMenu';
import { PageHeroBanner } from '@/components/v12/PageHeroBanner';
import { PillarMetricStrip } from '@/components/v12/PillarMetricStrip';
import {
  PastelBentoGrid,
  V12EmptyStateCard,
  V12IconThumb,
} from '@/components/v12/PastelBentoGrid';
import {
  V12_ASSETS,
  V12_HERO_THEMES,
  V12_PAGE_BENTO_BLUEPRINTS,
  computeEnglishRings,
} from '@/lib/v12-pages';
import {
  buildEnglishLabLaunchUrl,
  buildSentenceMiningWarmupPrompt,
  resolveEnglishLabUrl,
} from '@/lib/english-lab';
import { useRememberedSubTab } from '@/lib/use-subtab';
import { computeEnglishLabBadge } from '@/lib/v10-discoverability';
import {
  clearEnglishLabLocalAuth,
  useEnglishLabLocalAuth,
} from '@/lib/v8-storage';
import { AiLaunchBar } from '@/components/AiLaunchBar';
import { PillarCueStrip } from '@/components/PillarCueStrip';
import { triggerParticleBurst } from '@/components/v13/MotionPrimitives';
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
import { SyncStatusBadges } from '@/components/SyncStatusBadges';
import { VocabDeckEmblemSvg } from '@/components/TactileIcons';
import {
  copyTextToClipboard,
  getTodaySGT,
  isValidHttpUrl,
} from '@/components/ui-meta';
import { MultiDeckPromptBuilder } from '@/components/english/MultiDeckPromptBuilder';
import {
  MASTERED_STAGE_THRESHOLD,
  VOCAB_DECK_META,
  VOCAB_DECK_ORDER,
  computeNextSrsStep,
  getVocabStageLabel,
  type GetVocabDecksResponse,
  type PatchVocabReviewResponse,
  type PostVocabReviewSessionResponse,
  type VocabDeckSummary,
} from '@/components/english/vocab-utils';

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

type EnglishMiningPanel = 'decks' | 'builder' | 'table';
type SrsStageBucketId = 0 | 1 | 2 | 3 | 4;

interface SrsStageBucketMeta {
  id: SrsStageBucketId;
  shortCode: string;
  intervalLabel: string;
  label: string;
  mobileLabel: string;
  segmentClass: string;
  verticalBarClass: string;
  dotClass: string;
  textClass: string;
  chipClass: string;
  activeColumnClass: string;
}

const SRS_STAGE_BUCKETS: readonly SrsStageBucketMeta[] = [
  {
    id: 0,
    shortCode: 'S0',
    intervalLabel: 'D+1',
    label: '新录入 S0',
    mobileLabel: '新词',
    segmentClass: 'bg-sky-accent',
    verticalBarClass: 'bg-gradient-to-t from-[#2a7bd6] to-[#6ec0ff]',
    dotClass: 'bg-sky-accent',
    textClass: 'text-sky-ink',
    chipClass: 'border-sky-accent/40 bg-sky-accent/15 text-sky-ink',
    activeColumnClass:
      'border-sky-accent/60 bg-tint-sky dark:shadow-[inset_0_1px_0_rgba(140,205,255,0.22)]',
  },
  {
    id: 1,
    shortCode: 'S1',
    intervalLabel: 'D+3',
    label: '初识 S1',
    mobileLabel: '初识',
    segmentClass: 'bg-violet-accent',
    verticalBarClass: 'bg-gradient-to-t from-[#7557d9] to-[#c4b0ff]',
    dotClass: 'bg-violet-accent',
    textClass: 'text-violet-ink',
    chipClass: 'border-violet-accent/40 bg-violet-accent/15 text-violet-ink',
    activeColumnClass:
      'border-violet-accent/60 bg-tint-violet dark:shadow-[inset_0_1px_0_rgba(200,182,255,0.22)]',
  },
  {
    id: 2,
    shortCode: 'S2',
    intervalLabel: 'D+7',
    label: '巩固 S2',
    mobileLabel: '巩固',
    segmentClass: 'bg-amber-accent',
    verticalBarClass: 'bg-gradient-to-t from-[#d98e0b] to-[#ffd269]',
    dotClass: 'bg-amber-accent',
    textClass: 'text-amber-ink',
    chipClass: 'border-amber-accent/40 bg-amber-accent/15 text-amber-ink',
    activeColumnClass:
      'border-amber-accent/60 bg-tint-amber dark:shadow-[inset_0_1px_0_rgba(255,220,145,0.22)]',
  },
  {
    id: 3,
    shortCode: 'S3',
    intervalLabel: 'D+14',
    label: '沉淀 S3',
    mobileLabel: '沉淀',
    segmentClass: 'bg-coral-accent',
    verticalBarClass: 'bg-gradient-to-t from-[#d8582a] to-[#ffa17d]',
    dotClass: 'bg-coral-accent',
    textClass: 'text-coral-ink',
    chipClass: 'border-coral-accent/40 bg-coral-accent/15 text-coral-ink',
    activeColumnClass:
      'border-coral-accent/60 bg-tint-coral dark:shadow-[inset_0_1px_0_rgba(255,186,160,0.22)]',
  },
  {
    id: 4,
    shortCode: 'S4+',
    intervalLabel: 'D+30+',
    label: '已掌握 S4+',
    mobileLabel: '掌握',
    segmentClass: 'bg-mint-accent',
    verticalBarClass: 'bg-gradient-to-t from-[#199f7c] to-[#5ef0c8]',
    dotClass: 'bg-mint-accent',
    textClass: 'text-mint-ink',
    chipClass: 'border-mint-accent/40 bg-mint-accent/15 text-mint-ink',
    activeColumnClass:
      'border-mint-accent/60 bg-tint-mint dark:shadow-[inset_0_1px_0_rgba(140,245,215,0.22)]',
  },
] as const;

function getCardStageBucket(stage: number): SrsStageBucketId {
  if (stage >= MASTERED_STAGE_THRESHOLD) return 4;
  if (stage === 3) return 3;
  if (stage === 2) return 2;
  if (stage === 1) return 1;
  return 0;
}

function extractHostname(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

const DECK_SELECTED_BORDER: Record<VocabDeckKey, string> = {
  cet4: 'border-amber-accent/55',
  coding: 'border-sky-accent/55',
  tweet: 'border-coral-accent/55',
  daily: 'border-mint-accent/55',
};

interface StarterVocabPackMeta {
  deck: VocabDeckKey;
  label: string;
  shortLabel: string;
  preview: string;
  btnClass: string;
  accentDot: string;
}

const STARTER_VOCAB_PACK_META: Record<VocabDeckKey, StarterVocabPackMeta> = {
  cet4: {
    deck: 'cet4',
    label: '四级高频 12 词',
    shortLabel: '四级高频',
    preview: 'ubiquitous · inevitable · incentive',
    btnClass: 'btn-mango',
    accentDot: 'bg-amber-accent',
  },
  coding: {
    deck: 'coding',
    label: '程序员技术 12 词',
    shortLabel: '程序员技术',
    preview: 'idempotent · latency · hydration',
    btnClass: 'btn-sky',
    accentDot: 'bg-sky-accent',
  },
  tweet: {
    deck: 'tweet',
    label: '地道表达 12 词',
    shortLabel: '地道表达',
    preview: 'ship fast · skin in the game · rule of thumb',
    btnClass: 'btn-primary',
    accentDot: 'bg-coral-accent',
  },
  daily: {
    deck: 'daily',
    label: '日常高频 12 词',
    shortLabel: '日常高频',
    preview: 'resilient · momentum · straightforward',
    btnClass: 'btn-mint',
    accentDot: 'bg-mint-accent',
  },
};

const FEATURED_STARTER_DECKS: readonly VocabDeckKey[] = [
  'cet4',
  'coding',
  'tweet',
] as const;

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
  const [showLabAuthInput, setShowLabAuthInput] = useState(false);
  const [revealLabAuth, setRevealLabAuth] = useState(false);
  const [copiedLabAuth, setCopiedLabAuth] = useState(false);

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

  // 「不背单词」3-second capsule bar state (reactive to prefs until user edits draft)
  const [bbdcWordsDraft, setBbdcWordsDraft] = useState<string | null>(null);
  const [bbdcMinutesDraft, setBbdcMinutesDraft] = useState<string | null>(null);
  const bbdcWords = bbdcWordsDraft ?? String(prefs.english_quick_words);
  const bbdcMinutes = bbdcMinutesDraft ?? String(prefs.english_quick_minutes);

  const [submittingBbdc, setSubmittingBbdc] = useState<boolean>(false);
  const [bbdcSyncStatus, setBbdcSyncStatus] = useState<SyncStatus | null>(null);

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
    const counts: Record<SrsStageBucketId, number> = {
      0: 0,
      1: 0,
      2: 0,
      3: 0,
      4: 0,
    };
    const dueCounts: Record<SrsStageBucketId, number> = {
      0: 0,
      1: 0,
      2: 0,
      3: 0,
      4: 0,
    };
    let stageWeightSum = 0;

    for (const card of allCards) {
      const bucket = getCardStageBucket(card.stage);
      counts[bucket] += 1;
      if (!card.next_review_date || card.next_review_date <= today) {
        dueCounts[bucket] += 1;
      }
      stageWeightSum += bucket / 4;
    }

    const total = allCards.length;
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
  }, [allCards, today]);

  const activeStageMeta =
    activeStageBucket !== null ? SRS_STAGE_BUCKETS[activeStageBucket] : null;

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const visibleListCards = useMemo(() => {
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
  }, [activeListDeck, activeStageBucket, allCards, deferredSearchQuery, listDueOnly, today]);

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
      onToast('尚未配置四级刷词网址，请在「专注与外链」中填入英语学习网站 URL');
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

  function stepNumericField(
    currentRaw: string,
    delta: number,
    min: number,
    max: number,
    fallback: number,
  ): string {
    const parsed = Number(currentRaw);
    const base = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : fallback;
    const next = Math.max(min, Math.min(max, base + delta));
    return String(next);
  }

  function handleStartFlashcards(deckKey: VocabDeckKey | 'all') {
    const pool =
      deckKey === 'all'
        ? allCards
        : allCards.filter((card) => card.deck === deckKey);

    if (pool.length === 0) {
      if (deckKey !== 'all') {
        openImportModal(deckKey);
        onToast(`「${VOCAB_DECK_META[deckKey].name}」暂无词条，先粘贴导入一批吧`);
      } else {
        openImportModal('cet4');
        onToast('词库尚未录入词汇，先粘贴导入一批吧');
      }
      return;
    }

    const dueCards = pool.filter(
      (card) => !card.next_review_date || card.next_review_date <= today,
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
      const nextCards = prev.cards.map((c) =>
        c.id === updatedCard.id ? updatedCard : c,
      );

      const counters: Record<
        VocabDeckKey,
        { total: number; due: number; mastered: number; learning: number }
      > = {
        cet4: { total: 0, due: 0, mastered: 0, learning: 0 },
        coding: { total: 0, due: 0, mastered: 0, learning: 0 },
        tweet: { total: 0, due: 0, mastered: 0, learning: 0 },
        daily: { total: 0, due: 0, mastered: 0, learning: 0 },
      };

      let globalDue = 0;
      let globalMastered = 0;

      for (const card of nextCards) {
        const stat = counters[card.deck];
        stat.total += 1;
        if (!card.next_review_date || card.next_review_date <= prev.today) {
          stat.due += 1;
          globalDue += 1;
        }
        if (card.stage >= MASTERED_STAGE_THRESHOLD) {
          stat.mastered += 1;
          globalMastered += 1;
        } else if (card.stage > 0) {
          stat.learning += 1;
        }
      }

      const nextDecks = prev.decks.map((d) => {
        const c = counters[d.key];
        return {
          ...d,
          total: c.total,
          due: c.due,
          mastered: c.mastered,
          learning: c.learning,
          mastery_percent:
            c.total > 0 ? Math.round((c.mastered / c.total) * 100) : 0,
        };
      });

      const nextPayload: GetVocabDecksResponse = {
        ...prev,
        decks: nextDecks,
        deck_stats: counters,
        cards: nextCards,
        due_count: globalDue,
        total_count: nextCards.length,
        mastered_count: globalMastered,
        filtered_count: nextCards.length,
      };
      setCachedApiData(API_CACHE_KEYS.vocabDecksAll, nextPayload);
      return nextPayload;
    });
  }, []);

  const handleSessionComplete = useCallback(() => {
    void Promise.all([fetchDecks(true), onRefresh()]);
  }, [fetchDecks, onRefresh]);

  const handleCloseFlashcards = useCallback(
    (hadReviews: boolean) => {
      setFlashcardState((prev) => ({ ...prev, open: false }));
      if (hadReviews) {
        void Promise.all([fetchDecks(true), onRefresh()]);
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
        onToast(errData?.error || '导出 Anki CSV 失败，请稍后重试');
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
      onToast(`已导出「${label}」Anki CSV（UTF-8 BOM），可直接导入 Anki`);
    } catch {
      onToast('网络异常，导出 Anki 失败');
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
        );
        return;
      }

      setConfirmDeleteId(null);
      invalidateApiCache([
        API_CACHE_KEYS.vocabDecksAll,
        API_CACHE_KEYS.dashboard,
        API_CACHE_KEYS.weeklyInsights,
      ]);
      onToast(`已删除误录词条「${card.word}」`);
      await fetchDecks(true, true);
    } catch {
      onToast('网络异常，未能删除词条');
    } finally {
      setDeletingId(null);
    }
  }

  async function handleQuickLogBbdc(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submittingBbdc) return;

    const words = Math.round(Number(bbdcWords));
    const minutes = Math.round(Number(bbdcMinutes));
    if (!Number.isFinite(words) || words < 1 || words > 5000) {
      onToast('请输入有效的背词数量（1 ~ 5000 词）');
      return;
    }
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 300) {
      onToast('请输入有效的学习时长（1 ~ 300 分钟）');
      return;
    }

    setSubmittingBbdc(true);
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
        onToast('访问会话已失效，请重新输入 PIN 解锁');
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
        );
        return;
      }

      setBbdcSyncStatus(data.sync_status);
      triggerParticleBurst(null, { count: 14, tone: 'amber' });
      await Promise.resolve(onRefresh());
      onToast(`已记录「不背单词」${words} 词 · ${minutes}m`, data.xp_earned);
    } catch {
      onToast('网络异常，未能提交「不背单词」快记');
    } finally {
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
        onToast('访问会话已失效，请重新输入 PIN 解锁');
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
        );
      } else {
        onToast(`「${packTitle}」词条已全部在词库中，可直接开刷`);
      }
    } catch {
      onToast('网络异常，未能载入精选词包');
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
        onToast('访问会话已失效，请重新输入 PIN 解锁');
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
        onToast(`${errMsg}，已保留本轮进度可点击重试`);
        return 0;
      }

      sprintStartedAtRef.current = Date.now();
      setSprintUnsettled({ reviewed: 0, know: 0, forgot: 0 });
      setSprintSettleError(null);
      setSprintSessionXp((xp) => xp + data.xp_earned);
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
      onToast('网络异常，冲刺结算未入账，已保留待结算词数');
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
        onToast('访问会话已失效，请重新输入 PIN 解锁');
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
        );
        return;
      }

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
      onToast('网络异常，未能提交翻卡进度');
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
            handleStartFlashcards('all');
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
                onClick={() => handleStartFlashcards('all')}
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
            onClick={() => handleStartFlashcards('all')}
            className="btn-mango hidden min-h-[36px] shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-xs tabular-nums sm:inline-flex"
          >
            <Zap className="h-3.5 w-3.5 fill-current" />
            <span>全屏联刷 ({totalDueCount})</span>
          </button>
        )}
      </div>

      {/* ==================================================================== */}
      {/* TAB 1: 今日热身 ('warmup', Default — Compact 1-Screen Focus)          */}
      {/* ==================================================================== */}
      {subView === 'warmup' ? (
        <div
          role="tabpanel"
          id="english-view-panel-warmup"
          aria-labelledby="english-view-tab-warmup"
          className="min-w-0 space-y-2 wide:space-y-3"
        >
          {/* Warmup Card + Inline 1-Minute Sprint (side-by-side on xl when cards exist) */}
          <div
            className={
              allCards.length > 0
                ? 'grid grid-cols-1 gap-3.5 xl:grid-cols-2 xl:items-start'
                : 'space-y-3.5'
            }
          >
            {/* Sentence Mining + Shadowing 2-Min Warmup Card */}
            <section
              aria-label="今日 2 分钟语境热身"
              className="tactile-hero-card flex min-w-0 flex-col justify-between gap-2.5 rounded-2xl border-amber-accent/32 p-3 sm:p-3.5 wide:gap-3.5 wide:p-5"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 shrink-0 text-amber-ink" />
                    <h2 className="text-sm font-extrabold text-ink">
                      今日 2 分钟语境热身
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => onStartFocus('english', 2)}
                    className="btn-mango inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap px-2.5 text-[11px] font-extrabold sm:min-h-[30px]"
                  >
                    <Play className="h-2.5 w-2.5 fill-current" />
                    <span>2m 破冰</span>
                  </button>
                </div>
                <p className="text-xs text-ink-2">
                  从原句/听力挖 3–5 个高价值表达并开口造句，直接发给 AI 纠偏结账。
                </p>
                {sentenceWarmupCards.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-0.5">
                    {sentenceWarmupCards.map((c) => (
                      <span
                        key={c.id}
                        title={c.example || c.meaning || c.word}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
                          c.example
                            ? 'border-mint-accent/35 bg-mint-accent/12 text-mint-ink'
                            : 'border-hairline bg-well text-ink-2'
                        }`}
                      >
                        <span>{c.word}</span>
                        {c.example && (
                          <span className="text-[9.5px] font-normal text-mint-ink">
                            含原句
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <AiLaunchBar
                prompt={sentenceWarmupPrompt}
                pillar="english"
                label="语境造句拷问提示词"
                compact
                onOpenCheckout={onOpenCheckout}
                onToast={onToast}
                checkoutLabel="粘回 JSON 结账"
              />
            </section>

            {/* Inline 1-Minute Sprint Flashcard Widget (when allCards.length > 0) */}
            {allCards.length > 0 && (
              <section
                aria-label="1 分钟即时翻卡冲刺"
                className="tactile-card space-y-3 rounded-2xl p-3.5 sm:p-4"
              >
                {/* Widget Header: Title + Live Combo Badge + Session XP + Fullscreen Trigger */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <h2 className="text-sm font-extrabold tracking-tight text-ink">
                      1 分钟即时翻卡
                    </h2>
                    <span
                      key={`inline-combo-${sprintCombo}`}
                      className={`inline-flex items-center gap-1 rounded-full border border-amber-accent/40 bg-amber-accent/15 px-2 py-0.5 font-mono text-[11px] font-extrabold tabular-nums text-amber-ink ${
                        sprintCombo > 0 ? 'animate-xp-pop' : ''
                      }`}
                    >
                      <Flame className="h-3 w-3 text-amber-ink" />
                      <span>×{sprintCombo}</span>
                    </span>

                    {sprintSessionXp > 0 && (
                      <span className="rounded-full border border-mint-accent/35 bg-mint-accent/14 px-2 py-0.5 font-mono text-[11px] font-extrabold tabular-nums text-mint-ink">
                        +{sprintSessionXp} XP
                      </span>
                    )}

                    {sprintQueueInfo.remainingCount > 0 && (
                      <span className="font-mono text-[11px] font-semibold tabular-nums text-ink-muted">
                        余 {sprintQueueInfo.remainingCount} 词
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {sprintUnsettled.reviewed > 0 && (
                      <button
                        type="button"
                        disabled={sprintSettling}
                        onClick={() =>
                          void settleInlineSprintBatch(
                            sprintUnsettled,
                            0,
                            sprintCombo,
                          )
                        }
                        className={`${
                          sprintSettleError ? 'btn-mango' : 'btn-mint'
                        } inline-flex min-h-[40px] items-center justify-center gap-1 px-2.5 text-[11px] disabled:opacity-50 sm:min-h-[30px]`}
                      >
                        {sprintSettling ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : sprintSettleError ? (
                          <RotateCcw className="h-3 w-3 stroke-[2.4]" />
                        ) : (
                          <Check className="h-3 w-3 stroke-[2.6]" />
                        )}
                        <span>
                          {sprintSettleError
                            ? `重试 ${sprintUnsettled.reviewed}词`
                            : `结算 ${sprintUnsettled.reviewed}词`}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleStartFlashcards('all')}
                      title="打开全屏闪卡竞技场（Space / 1 / 2 / 3）"
                      className="btn-tertiary inline-flex min-h-[40px] items-center justify-center gap-1 px-2 text-[11px] sm:min-h-[30px]"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      <span>全屏</span>
                    </button>
                  </div>
                </div>

                {sprintSettleError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-amber-accent/40 bg-amber-accent/12 px-3 py-2 text-xs text-amber-ink"
                  >
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-ink" />
                    <span>{sprintSettleError}</span>
                  </div>
                )}

                {currentSprintCard ? (
                  <div className="space-y-2.5">
                    <div
                      key={currentSprintCard.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSprintFlipped((v) => !v)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSprintFlipped((v) => !v);
                        }
                      }}
                      aria-label={
                        sprintFlipped
                          ? '点击翻回单词正面'
                          : '点击翻开查看释义与例句'
                      }
                      className={`animate-card-enter tactile-well group cursor-pointer select-none rounded-xl border p-3.5 transition active:translate-y-[1px] ${
                        sprintFlipped
                          ? 'border-mint-accent/45 bg-tint-sky'
                          : 'border-hairline hover:border-sky-accent/45'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${VOCAB_DECK_META[currentSprintCard.deck].accentBorder} ${VOCAB_DECK_META[currentSprintCard.deck].accentBg} ${VOCAB_DECK_META[currentSprintCard.deck].accentText}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${VOCAB_DECK_META[currentSprintCard.deck].dotColor}`}
                            />
                            <span>
                              {VOCAB_DECK_META[currentSprintCard.deck].name}
                            </span>
                          </span>
                          <span className="rounded-md bg-[var(--surface-tint-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-ink-2">
                            {getVocabStageLabel(currentSprintCard.stage)}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            speakSprintWord(currentSprintCard.word);
                          }}
                          aria-label={`朗读 ${currentSprintCard.word}`}
                          title="朗读发音"
                          className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-sky-ink sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
                        >
                          <Volume2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                        <div className="min-w-0">
                          <div className="break-words text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
                            {currentSprintCard.word}
                          </div>
                          {currentSprintCard.phonetic && (
                            <div className="mt-0.5 font-mono text-xs text-sky-ink">
                              {currentSprintCard.phonetic}
                            </div>
                          )}
                        </div>

                        {!sprintFlipped && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-accent/30 bg-sky-accent/12 px-2 py-0.5 text-[11px] font-bold text-sky-ink">
                            <Eye className="h-3 w-3" />
                            <span>点开释义</span>
                          </span>
                        )}
                      </div>

                      {sprintFlipped && (
                        <div className="mt-2.5 space-y-1.5 border-t border-hairline pt-2.5">
                          <p className="text-sm font-extrabold leading-relaxed text-mint-ink">
                            {currentSprintCard.meaning ||
                              '暂未录入中文释义（可直接造句回忆）'}
                          </p>
                          {currentSprintCard.example ? (
                            <div className="flex items-start justify-between gap-2 rounded-lg border border-sky-accent/28 bg-well px-2.5 py-1.5">
                              <p className="min-w-0 flex-1 text-xs leading-relaxed text-ink">
                                {currentSprintCard.example}
                              </p>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  speakSprintWord(currentSprintCard.example!);
                                }}
                                aria-label="跟读原句发音"
                                className="btn-secondary inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] text-sky-ink"
                              >
                                <Volume2 className="h-3 w-3" />
                                <span>跟读</span>
                              </button>
                            </div>
                          ) : (
                            <p className="text-[11px] text-ink-muted">
                              暂无原句 — 可用左侧语境造句拷问补充真实语境。
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={sprintSubmitting !== null || sprintSettling}
                        onClick={() => void handleInlineSprintRate('forgot')}
                        className="btn-secondary flex min-h-[40px] items-center justify-center gap-1.5 px-3 text-xs text-coral-ink disabled:opacity-50 sm:h-9"
                      >
                        {sprintSubmitting === 'forgot' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="h-3.5 w-3.5 text-coral-ink" />
                        )}
                        <span>再记一次</span>
                      </button>

                      <button
                        type="button"
                        disabled={sprintSubmitting !== null || sprintSettling}
                        onClick={() => void handleInlineSprintRate('know')}
                        className="btn-mint flex min-h-[40px] items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:h-9"
                      >
                        {sprintSubmitting === 'know' ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5 stroke-[2.8]" />
                        )}
                        <span className="truncate">
                          {`记住了 (+${computeNextSrsStep('know', currentSprintCard.stage).intervalDays}天)`}
                        </span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="tactile-well flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-3.5 py-3">
                    <p className="text-xs font-extrabold text-mint-ink">
                      本轮 {sprintSessionReviewed} 词完成 · 最高连击 ×
                      {sprintMaxCombo}
                    </p>
                    <button
                      type="button"
                      onClick={handleRestartInlineSprint}
                      className="btn-mango inline-flex min-h-[36px] shrink-0 items-center gap-1 px-3 text-xs"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>再来一轮</span>
                    </button>
                  </div>
                )}
              </section>
            )}
          </div>

          {/* Compact 「不背单词 · 3秒速记打卡」 Bar */}
          <div className="space-y-2">
            <form
              onSubmit={(e) => void handleQuickLogBbdc(e)}
              aria-label="不背单词今日快记"
              className="tactile-card flex flex-col gap-2.5 rounded-2xl p-3 sm:p-3.5 lg:flex-row lg:items-center lg:justify-between wide:p-4"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  aria-hidden="true"
                  className="inline-grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-amber-accent/30 bg-tint-violet"
                >
                  <Clock3 className="h-4 w-4 text-amber-ink" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-xs font-extrabold text-ink sm:text-sm">
                    不背单词 · 3 秒速记打卡
                  </h2>
                  <p className="truncate text-[11px] text-ink-muted">
                    外部刷词完赛后一键入账英语支柱
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:shrink-0">
                <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
                  {/* Words Stepper */}
                  <div
                    role="group"
                    aria-label="背词数量调整"
                    className="tactile-well inline-flex items-center justify-between gap-0.5 rounded-xl p-1"
                  >
                    <button
                      type="button"
                      aria-label="减少词数"
                      onClick={() =>
                        setBbdcWordsDraft(
                          stepNumericField(
                            bbdcWords,
                            -5,
                            5,
                            5000,
                            prefs.english_quick_words,
                          ),
                        )
                      }
                      className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-hairline bg-surface-raised text-ink sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <label className="inline-flex min-h-[40px] items-center gap-0.5 px-1 sm:min-h-0">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={5000}
                        value={bbdcWords}
                        onChange={(e) => setBbdcWordsDraft(e.target.value)}
                        aria-label="不背单词今日背词数"
                        className="min-h-[40px] w-11 bg-transparent text-center font-mono text-xs font-extrabold tabular-nums text-ink focus:outline-none sm:min-h-0 sm:h-7 sm:w-10"
                      />
                      <span className="text-[11px] font-semibold text-ink-2">
                        词
                      </span>
                    </label>
                    <button
                      type="button"
                      aria-label="增加词数"
                      onClick={() =>
                        setBbdcWordsDraft(
                          stepNumericField(
                            bbdcWords,
                            5,
                            5,
                            5000,
                            prefs.english_quick_words,
                          ),
                        )
                      }
                      className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-hairline bg-surface-raised text-ink sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Minutes Stepper */}
                  <div
                    role="group"
                    aria-label="学习分钟调整"
                    className="tactile-well inline-flex items-center justify-between gap-0.5 rounded-xl p-1"
                  >
                    <button
                      type="button"
                      aria-label="减少分钟"
                      onClick={() =>
                        setBbdcMinutesDraft(
                          stepNumericField(
                            bbdcMinutes,
                            -5,
                            5,
                            300,
                            prefs.english_quick_minutes,
                          ),
                        )
                      }
                      className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-hairline bg-surface-raised text-ink sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <label className="inline-flex min-h-[40px] items-center gap-0.5 px-1 sm:min-h-0">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={300}
                        value={bbdcMinutes}
                        onChange={(e) => setBbdcMinutesDraft(e.target.value)}
                        aria-label="不背单词学习分钟数"
                        className="min-h-[40px] w-10 bg-transparent text-center font-mono text-xs font-extrabold tabular-nums text-ink focus:outline-none sm:min-h-0 sm:h-7 sm:w-9"
                      />
                      <span className="text-[11px] font-semibold text-ink-2">
                        分
                      </span>
                    </label>
                    <button
                      type="button"
                      aria-label="增加分钟"
                      onClick={() =>
                        setBbdcMinutesDraft(
                          stepNumericField(
                            bbdcMinutes,
                            5,
                            5,
                            300,
                            prefs.english_quick_minutes,
                          ),
                        )
                      }
                      className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-hairline bg-surface-raised text-ink sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submittingBbdc}
                  className="btn-primary inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 px-4 text-xs disabled:opacity-50 sm:h-9 sm:min-h-[36px] sm:w-auto"
                >
                  {submittingBbdc ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Zap className="h-3.5 w-3.5 fill-[#ffe17d] text-amber-ink" />
                  )}
                  <span>打卡入账</span>
                </button>
              </div>
            </form>

            {bbdcSyncStatus && (
              <div className="tactile-card flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2">
                <span className="text-[11px] font-semibold text-ink-2">
                  「不背单词」同步回执
                </span>
                <SyncStatusBadges
                  syncStatus={bbdcSyncStatus}
                  variant="compact"
                />
              </div>
            )}
          </div>

          {/* V12 Pastel 3D Bento Matrix (Upgrades flat SubViewQuickDock bar) */}
          <PastelBentoGrid
            ariaLabel="英语工作台其他功能直达"
            columns={4}
            items={[
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.english[0].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.english[0].title,
                subtitle:
                  totalVocabCount > 0
                    ? `掌握 ${totalMasteredCount}/${totalVocabCount} 词 · 5 阶遗忘阶梯`
                    : '一键载入 36 词精选包解锁翻卡',
                badge: totalVocabCount > 0 ? `${totalVocabCount} 词` : '36 词包',
                badgeTone: totalDueCount > 0 ? 'alert' : 'default',
                tone: V12_PAGE_BENTO_BLUEPRINTS.english[0].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.english[0].iconSrc,
                onClick: () => {
                  setMiningPanel('decks');
                  setSubView('mining');
                },
              },
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.english[1].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.english[1].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.english[1].defaultSubtitle,
                badge: labTabBadge.text,
                badgeTone: labTabBadge.tone,
                tone: V12_PAGE_BENTO_BLUEPRINTS.english[1].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.english[1].iconSrc,
                onClick: () => setSubView('lab'),
              },
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.english[2].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.english[2].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.english[2].defaultSubtitle,
                badge: `抽 ${prefs.english_draw_count} 词`,
                badgeTone: 'amber',
                tone: V12_PAGE_BENTO_BLUEPRINTS.english[2].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.english[2].iconSrc,
                onClick: () => {
                  setMiningPanel('builder');
                  setSubView('mining');
                },
              },
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.english[3].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.english[3].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.english[3].defaultSubtitle,
                badge: totalVocabCount > 0 ? `${totalVocabCount} 条` : 'Anki',
                badgeTone: 'mint',
                tone: V12_PAGE_BENTO_BLUEPRINTS.english[3].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.english[3].iconSrc,
                onClick: () => {
                  setMiningPanel('table');
                  setSubView('mining');
                },
              },
            ]}
          />
        </div>
      ) : (
        <div
          role="tabpanel"
          id="english-view-panel-warmup"
          aria-labelledby="english-view-tab-warmup"
          hidden
        />
      )}

      {/* ==================================================================== */}
      {/* TAB 2: 语境挖句 ('mining' — Compact Inner Switcher eliminates 4000px wall) */}
      {/* ==================================================================== */}
      {subView === 'mining' ? (
        <div
          role="tabpanel"
          id="english-view-panel-mining"
          aria-labelledby="english-view-tab-mining"
          className="min-w-0 space-y-3.5"
        >
          {/* Compact 3-Section Inner Switcher (Keeps 375px <= 2.2 screens, 100% features preserved) */}
          <div
            role="group"
            aria-label="语境挖句分区切换"
            className="tactile-well grid grid-cols-3 gap-1 rounded-xl p-1 sm:inline-flex"
          >
            {(
              [
                {
                  id: 'decks' as const,
                  label: '词库与阶梯',
                  shortLabel: '词库',
                  badge: totalDueCount > 0 ? `${totalDueCount}待` : '4库',
                },
                {
                  id: 'builder' as const,
                  label: '跨词库造句',
                  shortLabel: '造句机',
                  badge: `${prefs.english_draw_count}词`,
                },
                {
                  id: 'table' as const,
                  label: '词表管理',
                  shortLabel: '词表',
                  badge: `${totalVocabCount}`,
                },
              ] as const
            ).map((item) => {
              const active = miningPanel === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMiningPanel(item.id)}
                  className={`inline-flex min-h-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11.5px] font-bold transition sm:h-8 sm:min-h-0 sm:px-3 sm:text-xs ${
                    active
                      ? 'border border-amber-accent/40 bg-surface-raised text-ink dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  <span className="sm:hidden">{item.shortLabel}</span>
                  <span className="hidden sm:inline">{item.label}</span>
                  <span className="rounded-full bg-[var(--surface-tint-badge)] px-1.5 py-0.5 font-mono text-[9.5px] font-extrabold leading-none tabular-nums text-ink-2">
                    {item.badge}
                  </span>
                </button>
              );
            })}
          </div>

          {miningPanel === 'decks' && (
          <div className="space-y-3.5">
          {/* Starter Pack One-Tap Loader (when totalVocabCount === 0) */}
          {!loading && totalVocabCount === 0 && (
            <section
              aria-label="精选词包一键载入"
              className="tactile-card space-y-3 rounded-2xl p-3.5 sm:p-4"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold tracking-tight text-ink">
                    1 秒载入精选词包 (36 词)
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-2">
                    内置音标、释义与地道例句，零整理即刻解锁翻卡与跨词库造句
                  </p>
                </div>

                <button
                  type="button"
                  disabled={loadingStarterKey !== null}
                  onClick={() => void handleLoadStarterPack('bundle')}
                  className="btn-primary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-xs disabled:opacity-50 sm:h-9 sm:min-h-0"
                >
                  {loadingStarterKey === 'bundle' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <PackagePlus className="h-3.5 w-3.5" />
                  )}
                  <span>一键全装 (36 词)</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {FEATURED_STARTER_DECKS.map((deckKey) => {
                  const pack = STARTER_VOCAB_PACK_META[deckKey];
                  const isBusy = loadingStarterKey === deckKey;
                  return (
                    <div
                      key={deckKey}
                      className="tactile-well flex min-w-0 flex-col justify-between gap-2.5 rounded-xl p-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className={`h-2 w-2 shrink-0 rounded-full ${pack.accentDot}`}
                          />
                          <h3 className="truncate text-xs font-extrabold text-ink">
                            {pack.label}
                          </h3>
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[10.5px] text-ink-muted">
                          {pack.preview}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={loadingStarterKey !== null}
                        onClick={() => void handleLoadStarterPack(deckKey)}
                        className={`${pack.btnClass} inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:h-8 sm:min-h-0`}
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Zap className="h-3.5 w-3.5" />
                        )}
                        <span>{isBusy ? '正在装入…' : `载入 ${pack.shortLabel}`}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 4 主题卡包词库 (2×2 Tactile Deck Grid) */}
          <section aria-label="4 主题卡包词库" className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <h2 className="text-sm font-extrabold tracking-tight text-ink">
                  4 主题卡包词库
                </h2>
                <span className="font-mono text-xs tabular-nums text-ink-2">
                  总词量{' '}
                  <strong className="font-bold text-ink">
                    {totalVocabCount}
                  </strong>{' '}
                  · 掌握{' '}
                  <strong className="font-bold text-mint-ink">
                    {totalMasteredCount}
                  </strong>
                </span>
              </div>

              {totalDueCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleStartFlashcards('all')}
                  className="btn-mango inline-flex min-h-[38px] items-center justify-center gap-1.5 px-3 text-xs tabular-nums sm:hidden"
                >
                  <Zap className="h-3.5 w-3.5 fill-current" />
                  <span>全库联刷 ({totalDueCount})</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {deckSummaries.map((deck) => {
                const meta = VOCAB_DECK_META[deck.key];
                const isExporting = exportingDeck === deck.key;
                const hasDue = deck.due > 0;
                const isFiltered = activeListDeck === deck.key;
                const learningPct =
                  deck.total > 0
                    ? Math.min(
                        100 - deck.mastery_percent,
                        Math.round((deck.learning / deck.total) * 100),
                      )
                    : 0;

                return (
                  <article
                    key={deck.key}
                    className={`tactile-card flex min-w-0 flex-col justify-between gap-3 rounded-2xl p-3.5 transition-colors sm:p-4 ${
                      isFiltered
                        ? `${DECK_SELECTED_BORDER[deck.key]} bg-surface-raised`
                        : 'hover:border-hairline-strong'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (deck.total > 0) {
                          setActiveListDeck(deck.key);
                          setMiningPanel('table');
                          scrollToWordTable();
                        } else {
                          openImportModal(deck.key);
                        }
                      }}
                      title={
                        deck.total > 0
                          ? `在下方词表筛选「${deck.name}」`
                          : `点击导入词条至「${deck.name}」`
                      }
                      className="group flex min-h-[40px] w-full items-start gap-3 text-left"
                    >
                      <VocabDeckEmblemSvg
                        deckKey={deck.key}
                        className="h-11 w-11 shrink-0"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="truncate text-[13.5px] font-extrabold text-ink group-hover:text-ink">
                            {deck.name}
                          </h3>

                          {hasDue ? (
                            <span className="shrink-0 rounded-full border border-coral-accent/32 bg-coral-accent/16 px-2 py-0.5 font-mono text-[10.5px] font-extrabold tabular-nums text-coral-ink">
                              {deck.due} 待刷
                            </span>
                          ) : deck.total > 0 ? (
                            <span className="shrink-0 rounded-full border border-mint-accent/32 bg-mint-accent/15 px-2 py-0.5 text-[10.5px] font-extrabold text-mint-ink">
                              已清空
                            </span>
                          ) : (
                            <span className="shrink-0 rounded-full border border-hairline bg-well px-2 py-0.5 text-[10.5px] font-semibold text-ink-muted">
                              空卡包
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex items-center justify-between gap-2 text-xs tabular-nums text-ink-2">
                          <span>
                            <strong className="font-extrabold text-ink">
                              {deck.total}
                            </strong>{' '}
                            词 · 掌握 {deck.mastered}
                          </span>
                          <span className="font-mono text-[11px] font-bold text-ink-2">
                            {deck.mastery_percent}%
                          </span>
                        </div>

                        <div
                          role="progressbar"
                          aria-label={`${deck.name}掌握度`}
                          aria-valuenow={deck.mastery_percent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className="tactile-well mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full"
                        >
                          {deck.mastery_percent > 0 && (
                            <div
                              className={`h-full rounded-full transition-[width] duration-500 ${meta.barColor}`}
                              style={{ width: `${deck.mastery_percent}%` }}
                            />
                          )}
                          {learningPct > 0 && (
                            <div
                              className="h-full bg-white/20 transition-[width] duration-500"
                              style={{ width: `${learningPct}%` }}
                            />
                          )}
                        </div>
                      </div>
                    </button>

                    {deck.total === 0 ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={loadingStarterKey !== null}
                          onClick={() => void handleLoadStarterPack(deck.key)}
                          className={`${STARTER_VOCAB_PACK_META[deck.key].btnClass} flex min-h-[38px] flex-1 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:h-8 sm:min-h-0`}
                        >
                          {loadingStarterKey === deck.key ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <PackagePlus className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span className="truncate">
                            {loadingStarterKey === deck.key
                              ? '正在装入…'
                              : '一键载入 12 词'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openImportModal(deck.key)}
                          className="btn-secondary inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1 px-3 text-xs sm:h-8 sm:min-h-0"
                        >
                          <Upload className="h-3.5 w-3.5 text-sky-ink" />
                          <span>导入</span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleStartFlashcards(deck.key)}
                          className={`flex min-h-[38px] flex-1 items-center justify-center gap-1.5 px-3 text-xs sm:h-8 sm:min-h-0 ${
                            hasDue ? 'btn-mint' : 'btn-secondary'
                          }`}
                        >
                          <Zap className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">
                            {hasDue ? '开刷闪卡' : '提前刷卡'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openImportModal(deck.key)}
                          className="btn-secondary inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1 px-3 text-xs sm:h-8 sm:min-h-0"
                        >
                          <Upload className="h-3.5 w-3.5 text-ink-2" />
                          <span>导入</span>
                        </button>

                        <button
                          type="button"
                          disabled={isExporting}
                          onClick={() => void handleExportAnki(deck.key)}
                          title={`导出「${deck.name}」为 Anki CSV`}
                          aria-label={`导出${deck.name}为 Anki CSV`}
                          className="btn-tertiary flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-lg disabled:opacity-40 sm:h-8 sm:w-8 sm:min-h-0 sm:min-w-0"
                        >
                          {isExporting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>

          {/* SRS 5-Stage Memory Ladder Visualization */}
          <section
            aria-label="SRS 5 阶记忆阶梯"
            className="tactile-card space-y-3 rounded-2xl p-3.5 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="text-sm font-extrabold tracking-tight text-ink">
                  SRS 记忆阶梯
                </h2>
                <span className="rounded-full border border-mint-accent/30 bg-mint-accent/14 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-mint-ink">
                  掌握率 {srsTelemetry.masteryPercent}%
                </span>
                <span className="hidden rounded-full border border-hairline bg-well px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-ink-2 sm:inline">
                  留存指数 {srsTelemetry.retentionIndexPercent}%
                </span>
                {totalDueCount > 0 && (
                  <span className="rounded-full border border-coral-accent/32 bg-coral-accent/16 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-coral-ink">
                    {totalDueCount} 待复习
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeStageMeta && (
                  <button
                    type="button"
                    onClick={() => setActiveStageBucket(null)}
                    className="btn-secondary inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs sm:h-7 sm:min-h-0"
                  >
                    <X className="h-3 w-3 text-amber-ink" />
                    <span>清除筛选</span>
                  </button>
                )}
                {totalVocabCount === 0 && (
                  <button
                    type="button"
                    disabled={loadingStarterKey !== null}
                    onClick={() => void handleLoadStarterPack('cet4')}
                    className="btn-mango inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-8"
                  >
                    {loadingStarterKey === 'cet4' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <PackagePlus className="h-3.5 w-3.5" />
                    )}
                    <span>一键装入四级 12 词</span>
                  </button>
                )}
              </div>
            </div>

            {/* Multi-Segment Proportional Stacked Bar */}
            <div
              aria-label="5阶记忆比例分布条"
              className="tactile-well flex h-2.5 w-full overflow-hidden rounded-full p-0.5"
            >
              {totalVocabCount > 0 ? (
                <div className="flex h-full w-full overflow-hidden rounded-full">
                  {SRS_STAGE_BUCKETS.map((bucket) => {
                    const count = srsTelemetry.counts[bucket.id];
                    if (count <= 0) return null;
                    const pct = (count / totalVocabCount) * 100;
                    return (
                      <div
                        key={bucket.id}
                        title={`${bucket.label} (${bucket.intervalLabel}): ${count} 词 (${Math.round(pct)}%)`}
                        className={`h-full transition-[width] duration-500 ${bucket.segmentClass}`}
                        style={{ width: `${pct}%` }}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="grid h-full w-full grid-cols-5 gap-1 overflow-hidden rounded-full">
                  {SRS_STAGE_BUCKETS.map((bucket) => (
                    <div
                      key={bucket.id}
                      className={`h-full rounded-full opacity-25 ${bucket.segmentClass}`}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* 5-Column Interactive Stage Grid */}
            <div
              role="group"
              aria-label="5 阶艾宾浩斯遗忘曲线分布"
              className="grid grid-cols-5 gap-1.5 sm:gap-2"
            >
              {SRS_STAGE_BUCKETS.map((bucket) => {
                const count = srsTelemetry.counts[bucket.id];
                const dueInBucket = srsTelemetry.dueCounts[bucket.id];
                const isSelected = activeStageBucket === bucket.id;
                const hasCards = totalVocabCount > 0;
                const barHeightPct =
                  count > 0
                    ? Math.max(
                        16,
                        Math.round((count / srsTelemetry.maxStageCount) * 100),
                      )
                    : 0;
                const sharePct = hasCards
                  ? Math.round((count / totalVocabCount) * 100)
                  : 0;

                return (
                  <button
                    key={bucket.id}
                    type="button"
                    disabled={!hasCards}
                    aria-pressed={isSelected}
                    onClick={() => handleStageBucketSelect(bucket.id)}
                    title={
                      hasCards
                        ? `${bucket.label}（${bucket.intervalLabel}）：${count} 词${dueInBucket > 0 ? ` · ${dueInBucket} 词待复习` : ''}，点击${isSelected ? '取消筛选' : '跳转词表筛选'}`
                        : `${bucket.label}（${bucket.intervalLabel}）— 载入词包后点亮`
                    }
                    className={`group relative flex min-h-[86px] min-w-[40px] flex-col items-center justify-between rounded-xl border border-b-2 px-1 py-2 text-center transition disabled:cursor-default sm:min-h-[96px] sm:px-2.5 sm:py-2.5 ${
                      hasCards ? 'active:translate-y-[1px]' : 'opacity-85'
                    } ${
                      isSelected
                        ? `${bucket.activeColumnClass} dark:border-b-black/60`
                        : 'border-hairline dark:border-b-black/45 bg-well hover:border-hairline-strong hover:bg-well disabled:hover:border-hairline disabled:hover:bg-well'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span
                        className={`font-mono text-xs font-extrabold tabular-nums sm:text-sm ${
                          count > 0 ? bucket.textClass : 'text-ink-muted'
                        }`}
                      >
                        {count}
                      </span>
                      {dueInBucket > 0 && (
                        <span
                          title={`${dueInBucket} 词今日待复习`}
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-coral-accent"
                        />
                      )}
                    </div>

                    <div className="my-1 flex h-8 w-3 items-end overflow-hidden rounded-full border border-hairline bg-well p-0.5 sm:h-9 sm:w-4">
                      {barHeightPct > 0 ? (
                        <div
                          className={`w-full rounded-full transition-[height] duration-500 ${bucket.verticalBarClass}`}
                          style={{ height: `${barHeightPct}%` }}
                        />
                      ) : (
                        <div className="h-1 w-full rounded-full bg-[var(--surface-tint-soft)]" />
                      )}
                    </div>

                    <div className="w-full min-w-0 space-y-0.5">
                      <div className="truncate text-[10.5px] font-bold text-ink sm:hidden">
                        {bucket.mobileLabel}
                      </div>
                      <div className="hidden truncate text-[11.5px] font-bold text-ink sm:block">
                        {bucket.label}
                      </div>
                      <div className="truncate font-mono text-[10px] font-medium tabular-nums text-ink-muted">
                        {hasCards
                          ? dueInBucket > 0
                            ? `${dueInBucket}待`
                            : `${sharePct}%`
                          : bucket.intervalLabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {totalVocabCount === 0 && (
              <p className="text-center text-[11.5px] text-ink-2 sm:text-left">
                一键载入精选词包或导入词条后自动点亮 5 阶艾宾浩斯遗忘分布，点击任意阶梯可联动筛选词表。
              </p>
            )}
          </section>

          </div>
          )}

          {/* B1. 跨词库抽词造句机 */}
          {miningPanel === 'builder' && (
          <MultiDeckPromptBuilder
            cards={allCards}
            today={today}
            defaultTargetCount={prefs.english_draw_count}
            onOpenCheckout={onOpenCheckout}
            onToast={onToast}
          />
          )}

          {/* B2. Word Explorer Table (`词表管理`) */}
          {miningPanel === 'table' && (
          <section
            ref={wordTableRef}
            aria-label="词库词表明细"
            className="tactile-card rounded-2xl p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[15px] font-extrabold text-ink">
                    词表管理
                  </h2>
                  {totalVocabCount > 0 && (
                    <span className="rounded-full border border-hairline bg-well px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-ink-2">
                      {visibleListCards.length}/{totalVocabCount}
                    </span>
                  )}
                </div>
                {totalVocabCount > 0 && (
                  <p className="mt-0.5 text-xs text-ink-2">
                    按卡包、记忆阶梯或到期状态秒查词条，清理误录词或一键导出 Anki CSV
                  </p>
                )}
              </div>

              {totalVocabCount > 0 && (
                <button
                  type="button"
                  disabled={exportingDeck === 'all'}
                  onClick={() => void handleExportAnki('all')}
                  title="导出全部词库为 Anki CSV (UTF-8 BOM)"
                  className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 px-3 text-xs disabled:cursor-not-allowed sm:min-h-0 sm:min-w-0 sm:h-8"
                >
                  {exportingDeck === 'all' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5 text-sky-ink" />
                  )}
                  <span>导出全库 Anki</span>
                </button>
              )}
            </div>

            {/* Search & Filter Controls */}
            {totalVocabCount > 0 && (
              <div className="mt-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveListDeck('all')}
                    className={`min-h-[40px] min-w-[40px] rounded-full border border-b-[2.5px] px-3 text-xs font-bold tabular-nums transition sm:min-h-0 sm:min-w-0 sm:h-8 ${
                      activeListDeck === 'all'
                        ? 'border-[#ffe6a8]/45 dark:border-b-[#8c5a06] bg-gradient-to-b from-[#ffc247] to-[#eea010] text-[#16120a]'
                        : 'border-hairline dark:border-b-black/45 bg-surface-raised text-ink-2 hover:text-ink'
                    }`}
                  >
                    全部 ({totalVocabCount})
                  </button>
                  {deckSummaries
                    .filter((d) => d.total > 0 || activeListDeck === d.key)
                    .map((d) => {
                      const meta = VOCAB_DECK_META[d.key];
                      const isActive = activeListDeck === d.key;
                      return (
                        <button
                          key={d.key}
                          type="button"
                          onClick={() => setActiveListDeck(d.key)}
                          className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-full border border-b-[2.5px] px-3 text-xs font-bold transition sm:min-h-0 sm:min-w-0 sm:h-8 ${
                            isActive
                              ? `${meta.accentBorder} ${meta.accentBg} ${meta.accentText} dark:border-b-black/50`
                              : 'border-hairline dark:border-b-black/45 bg-surface-raised text-ink-2 hover:text-ink'
                          }`}
                        >
                          <span className={`h-2 w-2 rounded-full ${meta.dotColor}`} />
                          <span>{d.name}</span>
                          <span className="font-mono text-[10px] tabular-nums opacity-80">
                            {d.total}
                          </span>
                        </button>
                      );
                    })}

                  {activeStageMeta && (
                    <button
                      type="button"
                      onClick={() => setActiveStageBucket(null)}
                      title="点击移除记忆阶梯筛选"
                      className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-full border border-b-[2.5px] dark:border-b-black/50 px-3 text-xs font-bold transition sm:min-h-0 sm:min-w-0 sm:h-8 ${activeStageMeta.chipClass}`}
                    >
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${activeStageMeta.dotClass}`}
                      />
                      <span>
                        阶梯: {activeStageMeta.label} (
                        {srsTelemetry.counts[activeStageMeta.id]})
                      </span>
                      <X className="h-3 w-3 shrink-0" />
                    </button>
                  )}
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="搜索单词、释义或例句…"
                      className="input-obsidian min-h-[40px] min-w-[40px] h-10 w-full rounded-full pl-9 pr-3 text-xs sm:min-h-0 sm:h-9"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => setListDueOnly((v) => !v)}
                    className={`inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-[11px] px-3.5 text-xs font-bold transition sm:min-h-0 sm:min-w-0 sm:h-9 ${
                      listDueOnly ? 'btn-mango' : 'btn-secondary text-ink-2'
                    }`}
                  >
                    仅看今日待复习
                  </button>
                </div>
              </div>
            )}

            {/* Word Rows inside Tactile Well */}
            <div className="mt-3.5">
              {loading && !decksData ? (
                <div className="tactile-well flex min-h-[76px] items-center justify-center gap-2 rounded-xl text-xs text-ink-muted">
                  <Loader2 className="h-4 w-4 animate-spin text-amber-ink" />
                  <span>正在加载词库…</span>
                </div>
              ) : visibleListCards.length === 0 ? (
                totalVocabCount === 0 ? (
                  <V12EmptyStateCard
                    compact
                    iconSrc={V12_ASSETS.iconLabFlask}
                    tone="sky"
                    title="词表还是空的"
                    description="粘贴词表 / CSV 或一键载入精选四级 12 词，即可在此检索、管理与导出 Anki。"
                    actions={
                      <>
                        <button
                          type="button"
                          onClick={() => openImportModal('cet4')}
                          className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:h-8 sm:min-h-0"
                        >
                          <Upload className="h-3.5 w-3.5 text-sky-ink" />
                          <span>导入词条</span>
                        </button>
                        <button
                          type="button"
                          disabled={loadingStarterKey !== null}
                          onClick={() => void handleLoadStarterPack('cet4')}
                          className="btn-mango inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs font-extrabold disabled:opacity-50 sm:h-8 sm:min-h-0"
                        >
                          <PackagePlus className="h-3.5 w-3.5" />
                          <span>载入四级 12 词</span>
                        </button>
                      </>
                    }
                  />
                ) : (
                  <div className="tactile-well rounded-xl px-4 py-4 text-xs text-ink-2">
                    当前筛选条件下没有匹配词条，可切换卡包或清除上方记忆阶梯筛选。
                  </div>
                )
              ) : (
                <div className="tactile-well divide-y divide-hairline rounded-xl px-3.5">
                  {visibleListCards.slice(0, vocabListLimit).map((card) => {
                    const meta = VOCAB_DECK_META[card.deck];
                    const isDue =
                      !card.next_review_date || card.next_review_date <= today;
                    const isConfirming = confirmDeleteId === card.id;
                    const isDeleting = deletingId === card.id;

                    return (
                      <div
                        key={card.id}
                        className="flex items-start justify-between gap-3 py-3 transition-colors"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="inline-flex items-center gap-2">
                              <span
                                className={`h-2 w-2 rounded-full ${meta.dotColor}`}
                              />
                              <span className="break-words text-[13.5px] font-extrabold text-ink">
                                {card.word}
                              </span>
                            </span>
                            {card.phonetic && (
                              <span className="font-mono text-[11px] text-sky-ink">
                                {card.phonetic}
                              </span>
                            )}
                            <span className="rounded-md bg-[var(--surface-tint-soft)] px-1.5 py-0.5 text-[10.5px] font-semibold text-ink-2">
                              {getVocabStageLabel(card.stage)}
                            </span>
                            {isDue ? (
                              <span className="rounded-full bg-coral-accent/16 px-2 py-0.5 text-[10.5px] font-bold text-coral-ink">
                                待复习
                              </span>
                            ) : (
                              <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                                {card.next_review_date}
                              </span>
                            )}
                          </div>

                          {card.meaning && (
                            <p className="break-words pl-4 text-xs text-ink-2">
                              {card.meaning}
                            </p>
                          )}
                          {card.example && (
                            <p className="break-words pl-4 text-[11px] text-ink-muted">
                              {card.example}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {isConfirming ? (
                            <>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => void handleDeleteCard(card)}
                                className="btn-primary inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-7 sm:px-2.5 sm:text-[11px]"
                              >
                                {isDeleting ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  '删除'
                                )}
                              </button>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() => setConfirmDeleteId(null)}
                                className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-7 sm:px-2.5 sm:text-[11px]"
                              >
                                取消
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(card.id)}
                              aria-label={`删除 ${card.word}`}
                              title="删除误录词条"
                              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-ink-muted transition hover:bg-coral-accent/15 hover:text-coral-ink sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {visibleListCards.length > vocabListLimit && (
                    <div className="flex flex-wrap items-center justify-center gap-2 py-3 text-center">
                      <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                        已展示 {vocabListLimit} / {visibleListCards.length} 词
                      </span>
                      <button
                        type="button"
                        onClick={() => setVocabListLimit((n) => n + 20)}
                        className="btn-secondary min-h-[38px] rounded-lg px-3 text-[11px] font-semibold sm:min-h-[34px]"
                      >
                        加载更多 +20
                      </button>
                      {visibleListCards.length <= 1000 && (
                        <button
                          type="button"
                          onClick={() => setVocabListLimit(visibleListCards.length)}
                          className="btn-tertiary min-h-[38px] rounded-lg px-2.5 text-[11px] sm:min-h-[34px]"
                        >
                          全部展开
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>
          )}
        </div>
      ) : (
        <div
          role="tabpanel"
          id="english-view-panel-mining"
          aria-labelledby="english-view-tab-mining"
          hidden
        />
      )}

      {/* ==================================================================== */}
      {/* TAB 3: CET-4 Lab ('lab' — 实验精学区直达 + 认证码管理 + 外链设置)     */}
      {/* ==================================================================== */}
      {subView === 'lab' ? (
        <div
          role="tabpanel"
          id="english-view-panel-lab"
          aria-labelledby="english-view-tab-lab"
          className="min-w-0 space-y-3.5"
        >
          <section
            aria-label="实验精学区 CET-4 Lab 直达卡"
            className="flex min-w-0 flex-col justify-between gap-3.5 rounded-[20px] border border-[#5E8BB5]/24 bg-[#EEF4F9] p-4 shadow-[0_4px_20px_rgba(29,62,66,0.05)] dark:border-[#62b3ff]/24 dark:bg-[#192334]"
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-3">
                  <V12IconThumb
                    src={V12_ASSETS.iconLabFlask}
                    tone="sky"
                    size="sm"
                  />
                  <div>
                    <h2 className="text-sm font-extrabold text-ink">
                      实验精学区 · CET-4 Lab
                    </h2>
                    <p className="text-[11px] font-medium text-ink-2">
                      语境听读挖词 · JSON/MD 词卡一键回流本地 SRS
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowLabAuthInput((v) => !v)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-[11px] font-semibold sm:min-h-[32px] ${
                    labLocalAuthCode
                      ? 'border border-mint-accent/40 bg-mint-accent/14 text-mint-ink'
                      : 'btn-secondary text-ink-2'
                  }`}
                >
                  <KeyRound
                    className={`h-3 w-3 shrink-0 ${
                      labLocalAuthCode ? 'text-mint-ink' : 'text-amber-ink'
                    }`}
                  />
                  <span>
                    {labLocalAuthCode
                      ? '本机认证码已存 · 打开自动解锁'
                      : '本机认证码'}
                  </span>
                </button>
              </div>

              <p className="text-xs leading-relaxed text-ink-2">
                {prefs.english_lab_note ||
                  '在实验精学区完成语境听读与挖词后，将导出的 JSON / Markdown 语境词卡一键粘入 CompoundOS 词库与本地 SRS。'}
              </p>

              {labLocalAuthCode && (
                <p className="flex items-center gap-1.5 rounded-xl border border-mint-accent/28 bg-mint-accent/[0.08] px-3 py-1.5 text-[11px] font-medium text-mint-ink">
                  <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-mint-ink" />
                  <span>
                    已开启认证码直达：点击「进入实验精学区」将通过浏览器本地 Hash 自动解锁（不经过服务端）。
                  </span>
                </p>
              )}

              {showLabAuthInput && (
                <div className="tactile-well space-y-2 rounded-xl p-3">
                  <div className="flex items-center gap-1.5">
                    <input
                      type={revealLabAuth ? 'text' : 'password'}
                      autoComplete="off"
                      spellCheck={false}
                      value={labLocalAuthCode}
                      onChange={(e) => setLabLocalAuthCode(e.target.value)}
                      placeholder="仅填你自己的实验区认证码（留空亦可）"
                      aria-label="实验精学区本地认证码"
                      className="input-obsidian min-h-[40px] min-w-0 flex-1 rounded-lg px-2.5 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setRevealLabAuth((v) => !v)}
                      aria-label={revealLabAuth ? '隐藏认证码' : '显示认证码'}
                      className="btn-secondary flex min-h-[40px] min-w-[40px] touch-manipulation items-center justify-center rounded-lg text-ink-2 sm:min-h-[36px] sm:min-w-[36px]"
                    >
                      {revealLabAuth ? (
                        <EyeOff aria-hidden="true" className="h-3.5 w-3.5" />
                      ) : (
                        <Eye aria-hidden="true" className="h-3.5 w-3.5" />
                      )}
                    </button>
                    {labLocalAuthCode && (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextToClipboard(labLocalAuthCode);
                          if (ok) {
                            setCopiedLabAuth(true);
                            window.setTimeout(
                              () => setCopiedLabAuth(false),
                              1800,
                            );
                            onToast('已复制本地认证码');
                          } else {
                            onToast('复制失败，请手动复制');
                          }
                        }}
                        className="btn-secondary inline-flex min-h-[40px] touch-manipulation items-center gap-1 rounded-lg px-2.5 text-[11px] sm:min-h-[36px]"
                      >
                        {copiedLabAuth ? (
                          <Check
                            aria-hidden="true"
                            className="h-3 w-3 text-mint-ink"
                          />
                        ) : (
                          <Copy aria-hidden="true" className="h-3 w-3" />
                        )}
                        <span>{copiedLabAuth ? '已复制' : '复制'}</span>
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[10.5px] leading-snug text-ink-muted">
                      认证码仅存于当前标签页 sessionStorage，PIN 锁定或关闭即清除，绝不上传服务端。
                    </p>
                    {labLocalAuthCode && (
                      <button
                        type="button"
                        onClick={() => {
                          clearEnglishLabLocalAuth();
                          setRevealLabAuth(false);
                          onToast('已清除本机实验区认证码');
                        }}
                        className="btn-tertiary inline-flex min-h-[38px] shrink-0 touch-manipulation items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-coral-ink hover:bg-coral-accent/14 sm:min-h-[30px]"
                      >
                        <Trash2 aria-hidden="true" className="h-3 w-3" />
                        <span>清除本机认证码</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {hasEnglishLabUrl ? (
                <a
                  href={englishLabLaunchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-sky inline-flex min-h-[40px] touch-manipulation items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-extrabold sm:min-h-[36px]"
                >
                  <span>
                    {labLocalAuthCode
                      ? '进入实验精学区 · 自动解锁'
                      : '进入实验精学区'}
                  </span>
                  <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => onOpenSettings?.('focus', true)}
                  className="btn-secondary inline-flex min-h-[40px] touch-manipulation items-center gap-1.5 px-3 text-xs sm:min-h-[36px]"
                >
                  <Settings2
                    aria-hidden="true"
                    className="h-3.5 w-3.5 text-amber-ink"
                  />
                  <span>配置实验区网址</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => openImportModal('cet4')}
                className="btn-secondary inline-flex min-h-[40px] touch-manipulation items-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-[36px]"
              >
                <Upload
                  aria-hidden="true"
                  className="h-3.5 w-3.5 text-mint-ink"
                />
                <span>导入实验区 JSON / MD 词卡</span>
              </button>

              <button
                type="button"
                onClick={handleOpenEnglishSite}
                className="btn-secondary inline-flex min-h-[40px] touch-manipulation items-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-[36px]"
              >
                <span>去四级刷词站</span>
                <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5 text-sky-ink" />
              </button>

              {labLocalAuthCode && !showLabAuthInput && (
                <button
                  type="button"
                  onClick={() => {
                    clearEnglishLabLocalAuth();
                    setRevealLabAuth(false);
                    onToast('已清除本机实验区认证码');
                  }}
                  className="btn-tertiary inline-flex min-h-[40px] touch-manipulation items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-semibold text-coral-ink hover:bg-coral-accent/14 sm:min-h-[36px]"
                >
                  <Trash2 aria-hidden="true" className="h-3 w-3" />
                  <span>清除本机认证码</span>
                </button>
              )}
            </div>
          </section>
        </div>
      ) : (
        <div
          role="tabpanel"
          id="english-view-panel-lab"
          aria-labelledby="english-view-tab-lab"
          hidden
        />
      )}

      {flashcardState.open && (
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
      )}

      {importState.open && (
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
      )}
    </div>
  );
});
