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
  Layers,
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
import {
  buildSentenceMiningWarmupPrompt,
  resolveEnglishLabUrl,
} from '@/lib/english-lab';
import { useEnglishLabLocalAuth } from '@/lib/v8-storage';
import { AiLaunchBar } from '@/components/AiLaunchBar';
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
import { buildInterrogationPrompt } from '@/lib/prompts';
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
import { PillarEmblemSvg, VocabDeckEmblemSvg } from '@/components/TactileIcons';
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

type EnglishSubView = 'all' | 'decks' | 'builder';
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
    segmentClass: 'bg-[#4da6ff]',
    verticalBarClass: 'bg-gradient-to-t from-[#2a7bd6] to-[#6ec0ff]',
    dotClass: 'bg-[#4da6ff]',
    textClass: 'text-[#8ac6ff]',
    chipClass: 'border-[#4da6ff]/40 bg-[#4da6ff]/15 text-[#9bd0ff]',
    activeColumnClass:
      'border-[#4da6ff]/60 bg-[#19263c] shadow-[inset_0_1px_0_rgba(140,205,255,0.22)]',
  },
  {
    id: 1,
    shortCode: 'S1',
    intervalLabel: 'D+3',
    label: '初识 S1',
    mobileLabel: '初识',
    segmentClass: 'bg-[#a78bfa]',
    verticalBarClass: 'bg-gradient-to-t from-[#7557d9] to-[#c4b0ff]',
    dotClass: 'bg-[#a78bfa]',
    textClass: 'text-[#cbbaff]',
    chipClass: 'border-[#a78bfa]/40 bg-[#a78bfa]/15 text-[#d4c6ff]',
    activeColumnClass:
      'border-[#a78bfa]/60 bg-[#231e3d] shadow-[inset_0_1px_0_rgba(200,182,255,0.22)]',
  },
  {
    id: 2,
    shortCode: 'S2',
    intervalLabel: 'D+7',
    label: '巩固 S2',
    mobileLabel: '巩固',
    segmentClass: 'bg-[#ffb627]',
    verticalBarClass: 'bg-gradient-to-t from-[#d98e0b] to-[#ffd269]',
    dotClass: 'bg-[#ffb627]',
    textClass: 'text-[#ffd479]',
    chipClass: 'border-[#ffb627]/40 bg-[#ffb627]/15 text-[#ffe09e]',
    activeColumnClass:
      'border-[#ffb627]/60 bg-[#2f2515] shadow-[inset_0_1px_0_rgba(255,220,145,0.22)]',
  },
  {
    id: 3,
    shortCode: 'S3',
    intervalLabel: 'D+14',
    label: '沉淀 S3',
    mobileLabel: '沉淀',
    segmentClass: 'bg-[#ff7c4d]',
    verticalBarClass: 'bg-gradient-to-t from-[#d8582a] to-[#ffa17d]',
    dotClass: 'bg-[#ff7c4d]',
    textClass: 'text-[#ffb196]',
    chipClass: 'border-[#ff7c4d]/40 bg-[#ff7c4d]/15 text-[#ffc1ab]',
    activeColumnClass:
      'border-[#ff7c4d]/60 bg-[#321f1b] shadow-[inset_0_1px_0_rgba(255,186,160,0.22)]',
  },
  {
    id: 4,
    shortCode: 'S4+',
    intervalLabel: 'D+30+',
    label: '已掌握 S4+',
    mobileLabel: '掌握',
    segmentClass: 'bg-[#2dd4a8]',
    verticalBarClass: 'bg-gradient-to-t from-[#199f7c] to-[#5ef0c8]',
    dotClass: 'bg-[#2dd4a8]',
    textClass: 'text-[#7df0d0]',
    chipClass: 'border-[#2dd4a8]/40 bg-[#2dd4a8]/15 text-[#8cf4d7]',
    activeColumnClass:
      'border-[#2dd4a8]/60 bg-[#152e29] shadow-[inset_0_1px_0_rgba(140,245,215,0.22)]',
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
  cet4: 'border-[#ffb627]/55',
  coding: 'border-[#4da6ff]/55',
  tweet: 'border-[#ff5c5c]/55',
  daily: 'border-[#2dd4a8]/55',
};

const GEMINI_APP_URL = 'https://gemini.google.com/app';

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
    accentDot: 'bg-[#ffb627]',
  },
  coding: {
    deck: 'coding',
    label: '程序员技术 12 词',
    shortLabel: '程序员技术',
    preview: 'idempotent · latency · hydration',
    btnClass: 'btn-sky',
    accentDot: 'bg-[#4da6ff]',
  },
  tweet: {
    deck: 'tweet',
    label: '地道表达 12 词',
    shortLabel: '地道表达',
    preview: 'ship fast · skin in the game · rule of thumb',
    btnClass: 'btn-primary',
    accentDot: 'bg-[#ff5c5c]',
  },
  daily: {
    deck: 'daily',
    label: '日常高频 12 词',
    shortLabel: '日常高频',
    preview: 'resilient · momentum · straightforward',
    btnClass: 'btn-mint',
    accentDot: 'bg-[#2dd4a8]',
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

  const [subView, setSubView] = useState<EnglishSubView>('decks');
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
  const [vocabListLimit, setVocabListLimit] = useState<number>(120);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // 「不背单词」3-second capsule bar state (reactive to prefs until user edits draft)
  const [bbdcWordsDraft, setBbdcWordsDraft] = useState<string | null>(null);
  const [bbdcMinutesDraft, setBbdcMinutesDraft] = useState<string | null>(null);
  const bbdcWords = bbdcWordsDraft ?? String(prefs.english_quick_words);
  const bbdcMinutes = bbdcMinutesDraft ?? String(prefs.english_quick_minutes);

  const [submittingBbdc, setSubmittingBbdc] = useState<boolean>(false);
  const [bbdcSyncStatus, setBbdcSyncStatus] = useState<SyncStatus | null>(null);
  const [copiedInterrogationPrompt, setCopiedInterrogationPrompt] =
    useState<boolean>(false);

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
    if (next !== null && subView === 'decks') {
      setSubView('builder');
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
      await Promise.resolve(onRefresh());
      onToast(`已记录「不背单词」${words} 词 · ${minutes}m`, data.xp_earned);
    } catch {
      onToast('网络异常，未能提交「不背单词」快记');
    } finally {
      setSubmittingBbdc(false);
    }
  }

  async function handleCopyEnglishInterrogationPrompt() {
    const dueWords = allCards
      .filter((c) => !c.next_review_date || c.next_review_date <= today)
      .slice(0, 8)
      .map((c) => c.word);
    const fallbackWords =
      dueWords.length > 0 ? dueWords : allCards.slice(0, 8).map((c) => c.word);

    const prompt = buildInterrogationPrompt('english', {
      sourceName: '不背单词',
      vocabWords: fallbackWords,
    });
    const ok = await copyTextToClipboard(prompt);
    if (ok) {
      setCopiedInterrogationPrompt(true);
      onToast(
        fallbackWords.length > 0
          ? `已复制拷问提示词（含 ${fallbackWords.length} 词），点击「去 Gemini」可直接打开粘贴`
          : '已复制英语拷问提示词，点击「去 Gemini」可直接打开粘贴',
      );
      window.setTimeout(() => setCopiedInterrogationPrompt(false), 6000);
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

  // ==========================================================================
  // Render
  // ==========================================================================

  return (
    <div className="min-w-0 space-y-5">
      {/* ==================================================================== */}
      {/* 1. COMPACT TACTILE COMMAND HEADER                                    */}
      {/* ==================================================================== */}
      <header
        aria-label="英语实战指挥条"
        className="space-y-3 border-b border-white/[0.08] pb-4"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Left: Emblem + Title + Live Stats Pill */}
          <div className="flex min-w-0 flex-wrap items-center gap-2.5 sm:gap-3">
            <PillarEmblemSvg pillar="english" className="h-10 w-10" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-extrabold tracking-[-0.025em] text-[#f7f8fc] sm:text-2xl">
                  英语实战
                </h1>
                {focusCompleted && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#2dd4a8]/35 bg-[#2dd4a8]/14 px-2 py-0.5 text-[11px] font-bold text-[#74edd0]">
                    <Check className="h-3 w-3 stroke-[2.8]" />
                    <span>今日已达标</span>
                  </span>
                )}
              </div>
              <p className="mt-0.5 font-mono text-xs font-medium tabular-nums text-[#aeb6cc]">
                今日{' '}
                <strong className="font-bold text-[#f7f8fc]">
                  {focusedMinutes}
                </strong>
                /{targetMinutes}m · 共{' '}
                <strong className="font-bold text-[#f7f8fc]">
                  {totalVocabCount}
                </strong>{' '}
                词 · 待复习{' '}
                <strong
                  className={`font-bold ${
                    totalDueCount > 0 ? 'text-[#ff9494]' : 'text-[#2dd4a8]'
                  }`}
                >
                  {totalDueCount}
                </strong>{' '}
                词
              </p>
            </div>
          </div>

          {/* Right: Tactile Action Keycaps */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleOpenEnglishSite}
              className="btn-sky inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-9"
            >
              <span>去四级网站刷词</span>
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              {englishSiteHost && (
                <span className="hidden rounded-md bg-black/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#081626] xl:inline">
                  {englishSiteHost}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onStartFocus('english', englishFocusDefault)}
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs tabular-nums sm:min-h-0 sm:min-w-0 sm:h-9"
            >
              <Play className="h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
              <span>{englishFocusDefault}m 专注</span>
            </button>

            <button
              type="button"
              onClick={() =>
                openImportModal(activeListDeck === 'all' ? 'cet4' : activeListDeck)
              }
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-9"
            >
              <Upload className="h-3.5 w-3.5 shrink-0 text-[#4da6ff]" />
              <span>导入词条</span>
            </button>

            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleCopyEnglishInterrogationPrompt()}
                title="可选辅助：复制用法/搭配拷问提示词，粘贴到 Gemini 对话"
                className={`inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-9 ${
                  copiedInterrogationPrompt ? 'btn-mint' : 'btn-secondary'
                }`}
              >
                {copiedInterrogationPrompt ? (
                  <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.8]" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
                )}
                <span>
                  {copiedInterrogationPrompt ? '已复制拷问词' : 'Gemini 拷问'}
                </span>
              </button>
              <a
                href={GEMINI_APP_URL}
                target="_blank"
                rel="noopener noreferrer"
                title="在新标签页打开 Gemini"
                aria-label="打开 Gemini"
                className={`inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-9 ${
                  copiedInterrogationPrompt ? 'btn-mint' : 'btn-secondary'
                }`}
              >
                {copiedInterrogationPrompt && <span>去 Gemini</span>}
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              </a>
            </div>

            <button
              type="button"
              onClick={() => onOpenCheckout('english', undefined, 'gemini_json')}
              title="粘贴 Gemini 结账 JSON，一键同步 Notion · Sheets · Docs"
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-9"
            >
              <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-[#2dd4a8]" />
              <span>粘贴 JSON</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void Promise.all([fetchDecks(), onRefresh()]);
                onToast('已刷新英语词库与专注数据');
              }}
              disabled={loading}
              aria-label="刷新英语工作台"
              title="刷新英语词库与专注数据"
              className="btn-tertiary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-9"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Sleek Sky Focus Progress Bar */}
        <div
          role="progressbar"
          aria-label="今日英语专注进度"
          aria-valuenow={focusPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="tactile-well h-1.5 w-full overflow-hidden rounded-full"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#328be6] to-[#6ec0ff] transition-[width] duration-500"
            style={{ width: `${focusPercent}%` }}
          />
        </div>

        {!hasEnglishUrl && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ffb627]/28 bg-[#ffb627]/[0.08] px-3 py-2 text-[11.5px] text-[#ffe09e]">
            <div className="flex min-w-0 items-center gap-2">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
              <span>尚未配置四级刷词网站链接，可在设置中一键绑定常用网址。</span>
            </div>
            <button
              type="button"
              onClick={() => {
                if (onOpenSettings) {
                  onOpenSettings('focus', true);
                } else {
                  onToast('请点击顶部或侧栏「设置」打开专注与外链面板');
                }
              }}
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-2.5 text-[11px] font-bold text-[#ffe09e] sm:min-h-0 sm:min-w-0 sm:h-7"
            >
              <Settings2 className="h-3 w-3 shrink-0 text-[#ffb627]" />
              <span>去设置外链</span>
            </button>
          </div>
        )}
      </header>

      {(loadError || decksData?.warning) && (
        <div className="flex items-start gap-2.5 rounded-xl border border-[#ffb627]/28 bg-[#ffb627]/[0.08] px-4 py-3 text-xs text-[#ffe09e]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ffb627]" />
          <p className="leading-relaxed">{loadError || decksData?.warning}</p>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 1.5 V8 实验精学区（CET-4 Lab）直达卡 + 科学语境热身                  */}
      {/* ==================================================================== */}
      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2">
        {/* CET-4 Lab Direct Card (Zero Hardcoded Auth Code) */}
        <section
          aria-label="实验精学区 CET-4 Lab 直达卡"
          className="tactile-card flex min-w-0 flex-col justify-between gap-3 rounded-2xl border-[#4da6ff]/30 p-4"
        >
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FlaskConical className="h-4 w-4 shrink-0 text-[#4da6ff]" />
                <h2 className="text-sm font-extrabold text-[#f7f8fc]">
                  实验精学区 · CET-4 Lab
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowLabAuthInput((v) => !v)}
                className="btn-tertiary inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 text-[11px] text-[#98a2be]"
              >
                <KeyRound className="h-3 w-3 text-[#ffb627]" />
                <span>{labLocalAuthCode ? '本地认证码已存' : '本机认证码'}</span>
              </button>
            </div>

            <p className="text-xs leading-relaxed text-[#c4cbe0]">
              {prefs.english_lab_note ||
                '在实验精学区完成语境听读与挖词后，将导出的 JSON / Markdown 语境词卡一键粘入 CompoundOS 词库与本地 SRS。'}
            </p>

            {showLabAuthInput && (
              <div className="tactile-well space-y-1.5 rounded-xl p-2.5">
                <div className="flex items-center gap-1.5">
                  <input
                    type={revealLabAuth ? 'text' : 'password'}
                    autoComplete="off"
                    spellCheck={false}
                    value={labLocalAuthCode}
                    onChange={(e) => setLabLocalAuthCode(e.target.value)}
                    placeholder="仅填你自己的实验区认证码（留空亦可）"
                    aria-label="实验精学区本地认证码"
                    className="input-obsidian min-h-[38px] min-w-0 flex-1 rounded-lg px-2.5 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setRevealLabAuth((v) => !v)}
                    aria-label={revealLabAuth ? '隐藏认证码' : '显示认证码'}
                    className="btn-secondary flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-[#c4cbe0]"
                  >
                    {revealLabAuth ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {labLocalAuthCode && (
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyTextToClipboard(labLocalAuthCode);
                        if (ok) {
                          setCopiedLabAuth(true);
                          window.setTimeout(() => setCopiedLabAuth(false), 1800);
                          onToast('已复制本地认证码');
                        }
                      }}
                      className="btn-secondary inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 text-[11px]"
                    >
                      {copiedLabAuth ? (
                        <Check className="h-3 w-3 text-[#3de0b6]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedLabAuth ? '已复制' : '复制'}</span>
                    </button>
                  )}
                </div>
                <p className="text-[10.5px] text-[#98a2be]">
                  安全承诺：认证码仅存于当前浏览器 localStorage，绝不上传服务端、绝不写入代码库。
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasEnglishLabUrl ? (
              <a
                href={englishLabUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-sky inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-extrabold sm:min-h-[36px]"
              >
                <span>进入实验精学区</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            ) : (
              <button
                type="button"
                onClick={() => onOpenSettings?.('focus', true)}
                className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:min-h-[36px]"
              >
                <Settings2 className="h-3.5 w-3.5 text-[#ffb627]" />
                <span>配置实验区网址</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => openImportModal('cet4')}
              className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-[36px]"
            >
              <Upload className="h-3.5 w-3.5 text-[#2dd4a8]" />
              <span>导入实验区 JSON / MD 词卡</span>
            </button>
          </div>
        </section>

        {/* Sentence Mining + Shadowing 2-Min Warmup Card */}
        <section
          aria-label="今日 2 分钟语境热身"
          className="tactile-card flex min-w-0 flex-col justify-between gap-3 rounded-2xl border-[#ffb627]/30 p-4"
        >
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 shrink-0 text-[#ffb627]" />
                <h2 className="text-sm font-extrabold text-[#f7f8fc]">
                  今日 2 分钟语境热身
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onStartFocus('english', 2)}
                className="btn-mango inline-flex min-h-[36px] items-center gap-1 whitespace-nowrap px-2.5 text-[11px] font-extrabold sm:min-h-[30px]"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>2m 破冰</span>
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[#c4cbe0]">
              少背孤立词表，多从原句/听力里挖 3–5 个高价值表达并开口造句。
            </p>
            {sentenceWarmupCards.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {sentenceWarmupCards.map((c) => (
                  <span
                    key={c.id}
                    title={c.example || c.meaning || c.word}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-bold ${
                      c.example
                        ? 'border-[#2dd4a8]/35 bg-[#2dd4a8]/12 text-[#8df5d8]'
                        : 'border-white/[0.1] bg-[#131621] text-[#c4cbe0]'
                    }`}
                  >
                    <span>{c.word}</span>
                    {c.example && (
                      <span className="text-[9.5px] font-normal text-[#3de0b6]">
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
      </div>

      {/* ==================================================================== */}
      {/* 2. 3-MODE TACTILE SECONDARY IA SWITCHER                              */}
      {/* ==================================================================== */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="tablist"
          aria-label="英语工作台子视图切换"
          className="tactile-well grid w-full grid-cols-3 items-center gap-1 rounded-xl p-1 sm:inline-flex sm:w-auto sm:rounded-full"
        >
          {(
            [
              {
                key: 'decks',
                mobileLabel: '今日实战',
                desktopLabel: '今日实战',
                icon: Zap,
                activeIconClass: 'text-[#ffb627]',
                badge: totalDueCount > 0 ? String(totalDueCount) : null,
                badgeClass: 'bg-[#ff5c5c]/20 text-[#ff9999]',
              },
              {
                key: 'builder',
                mobileLabel: '记忆词库',
                desktopLabel: '词库与记忆曲线',
                icon: BookOpen,
                activeIconClass: 'text-[#4da6ff]',
                badge: totalVocabCount > 0 ? String(totalVocabCount) : null,
                badgeClass: 'bg-white/[0.08] text-[#c4cbe0]',
              },
              {
                key: 'all',
                mobileLabel: '全景',
                desktopLabel: '全景工作台',
                icon: Layers,
                activeIconClass: 'text-[#2dd4a8]',
                badge: null as string | null,
                badgeClass: '',
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subView === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSubView(tab.key)}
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
                {tab.badge && (
                  <span
                    className={`hidden rounded-full px-1.5 py-0.5 font-mono text-[10.5px] font-extrabold sm:inline ${tab.badgeClass}`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {totalDueCount > 0 && (
          <button
            type="button"
            onClick={() => handleStartFlashcards('all')}
            className="btn-mango hidden min-h-[40px] min-w-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-xs tabular-nums sm:inline-flex sm:min-h-0 sm:min-w-0 sm:h-8"
          >
            <Zap className="h-3.5 w-3.5 fill-current" />
            <span>全屏联刷 ({totalDueCount})</span>
          </button>
        )}
      </div>

      {/* ==================================================================== */}
      {/* MODULE A: 今日实战 — 即时翻卡 / 新手精选词包 + 不背单词 + 4 主题卡包   */}
      {/* ==================================================================== */}
      {(subView === 'decks' || subView === 'all') && (
        <div className="min-w-0 space-y-5">
          {/* A0-EMPTY. Starter Pack One-Tap Loader (when totalVocabCount === 0) */}
          {!loading && totalVocabCount === 0 && (
            <section
              aria-label="精选词包一键载入"
              className="tactile-card space-y-3.5 rounded-2xl p-4 sm:p-5"
            >
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h2 className="text-[15px] font-extrabold tracking-tight text-[#f7f8fc]">
                    1 秒载入精选词包，直接开刷翻卡
                  </h2>
                  <p className="mt-0.5 text-xs text-[#aeb6cc]">
                    内置音标、中文释义与地道例句，零手动整理 CSV，点一下立刻解锁翻卡冲刺
                  </p>
                </div>

                <button
                  type="button"
                  disabled={loadingStarterKey !== null}
                  onClick={() => void handleLoadStarterPack('bundle')}
                  className="btn-primary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-9"
                >
                  {loadingStarterKey === 'bundle' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <PackagePlus className="h-3.5 w-3.5" />
                  )}
                  <span>一键全装 (36 词)</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {FEATURED_STARTER_DECKS.map((deckKey) => {
                  const pack = STARTER_VOCAB_PACK_META[deckKey];
                  const isBusy = loadingStarterKey === deckKey;
                  return (
                    <div
                      key={deckKey}
                      className="tactile-well flex min-w-0 flex-col justify-between gap-3 rounded-xl p-3.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className={`h-2 w-2 shrink-0 rounded-full ${pack.accentDot}`}
                          />
                          <h3 className="truncate text-sm font-extrabold text-[#f7f8fc]">
                            {pack.label}
                          </h3>
                        </div>
                        <p className="mt-1 truncate font-mono text-[11px] text-[#98a2be]">
                          {pack.preview}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={loadingStarterKey !== null}
                        onClick={() => void handleLoadStarterPack(deckKey)}
                        className={`${pack.btnClass} inline-flex min-h-[40px] min-w-[40px] w-full items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-9`}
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

          {/* A0-ACTIVE. Inline 1-Minute Sprint Flashcard Widget (when allCards.length > 0) */}
          {allCards.length > 0 && (
            <section
              aria-label="1 分钟即时翻卡冲刺"
              className="tactile-card space-y-3.5 rounded-2xl p-4 sm:p-5"
            >
              {/* Widget Header: Title + Live Combo Badge + Session XP + Fullscreen Trigger */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <h2 className="text-[15px] font-extrabold tracking-tight text-[#f7f8fc]">
                    1 分钟即时翻卡
                  </h2>
                  <span
                    key={`inline-combo-${sprintCombo}`}
                    className={`inline-flex items-center gap-1 rounded-full border border-[#ffb627]/40 bg-[#ffb627]/15 px-2.5 py-0.5 font-mono text-xs font-extrabold tabular-nums text-[#ffd06b] ${
                      sprintCombo > 0 ? 'animate-xp-pop' : ''
                    }`}
                  >
                    <Flame className="h-3 w-3 text-[#ffb627]" />
                    <span>连击 ×{sprintCombo}</span>
                  </span>

                  {sprintSessionXp > 0 && (
                    <span className="rounded-full border border-[#2dd4a8]/35 bg-[#2dd4a8]/14 px-2 py-0.5 font-mono text-[11px] font-extrabold tabular-nums text-[#7df0d0]">
                      +{sprintSessionXp} XP
                    </span>
                  )}

                  {sprintQueueInfo.remainingCount > 0 && (
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-[#98a2be]">
                      {sprintQueueInfo.isPracticeAhead
                        ? `提前巩固 · 余 ${sprintQueueInfo.remainingCount} 词`
                        : `今日待刷 ${sprintQueueInfo.remainingCount} 词`}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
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
                      } inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 px-2.5 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-8`}
                    >
                      {sprintSettling ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : sprintSettleError ? (
                        <RotateCcw className="h-3.5 w-3.5 stroke-[2.4]" />
                      ) : (
                        <Check className="h-3.5 w-3.5 stroke-[2.6]" />
                      )}
                      <span>
                        {sprintSettleError
                          ? `重试结算 ${sprintUnsettled.reviewed} 词`
                          : `结算 ${sprintUnsettled.reviewed} 词`}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleStartFlashcards('all')}
                    title="打开全屏闪卡竞技场（支持键盘快捷键 Space / 1 / 2 / 3）"
                    className="btn-tertiary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 px-2.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-8"
                  >
                    <Maximize2 className="h-3.5 w-3.5" />
                    <span>全屏模式</span>
                  </button>
                </div>
              </div>

              {sprintSettleError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#ffb627]/40 bg-[#ffb627]/12 px-3 py-2 text-xs text-[#ffd275]"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
                  <span>{sprintSettleError}</span>
                </div>
              )}

              {currentSprintCard ? (
                <div className="space-y-3">
                  {/* Interactive Tactile Flashcard Stage */}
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
                    className={`animate-card-enter tactile-well group cursor-pointer select-none rounded-xl border p-4 transition active:translate-y-[1px] sm:p-5 ${
                      sprintFlipped
                        ? 'border-[#2dd4a8]/45 bg-[#172334]'
                        : 'border-white/[0.1] hover:border-[#4da6ff]/45'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-bold ${VOCAB_DECK_META[currentSprintCard.deck].accentBorder} ${VOCAB_DECK_META[currentSprintCard.deck].accentBg} ${VOCAB_DECK_META[currentSprintCard.deck].accentText}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${VOCAB_DECK_META[currentSprintCard.deck].dotColor}`}
                          />
                          <span>{VOCAB_DECK_META[currentSprintCard.deck].name}</span>
                        </span>
                        <span className="rounded-md bg-white/[0.07] px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-[#c4cbe0]">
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
                        className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-[#4da6ff] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
                      >
                        <Volume2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-baseline sm:justify-between">
                      <div className="min-w-0">
                        <div className="break-words text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
                          {currentSprintCard.word}
                        </div>
                        {currentSprintCard.phonetic && (
                          <div className="mt-1 font-mono text-xs text-[#8ac6ff] sm:text-sm">
                            {currentSprintCard.phonetic}
                          </div>
                        )}
                      </div>

                      {!sprintFlipped && (
                        <span className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-[#4da6ff]/30 bg-[#4da6ff]/12 px-2.5 py-1 text-[11px] font-bold text-[#9bd0ff] sm:self-center">
                          <Eye className="h-3.5 w-3.5" />
                          <span>点击查看释义与例句</span>
                        </span>
                      )}
                    </div>

                    {sprintFlipped && (
                      <div className="mt-3.5 space-y-2 border-t border-white/[0.08] pt-3">
                        <p className="text-sm font-extrabold leading-relaxed text-[#7df0d0] sm:text-[15px]">
                          {currentSprintCard.meaning ||
                            '暂未录入中文释义（可直接造句回忆）'}
                        </p>
                        {currentSprintCard.example ? (
                          <div className="flex items-start justify-between gap-2 rounded-lg border border-[#4da6ff]/28 bg-[#101624] px-3 py-2">
                            <div className="min-w-0 flex-1">
                              <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-[#8ac6ff]">
                                原句上下文 · Sentence Mining
                              </span>
                              <p className="text-xs leading-relaxed text-[#e6eeff]">
                                {currentSprintCard.example}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                speakSprintWord(currentSprintCard.example!);
                              }}
                              aria-label="跟读原句发音"
                              title="跟读原句 (Shadowing)"
                              className="btn-secondary inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] text-[#8ac6ff]"
                            >
                              <Volume2 className="h-3.5 w-3.5" />
                              <span>跟读</span>
                            </button>
                          </div>
                        ) : (
                          <p className="rounded-lg border border-dashed border-white/[0.12] bg-[#10131e] px-3 py-1.5 text-[11px] text-[#98a2be]">
                            暂无原句上下文 — 建议点上方「语境造句拷问」为它补 1 句真实造句，告别孤立死记。
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Direct 1-Tap Rating Keycaps */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={sprintSubmitting !== null || sprintSettling}
                      onClick={() => void handleInlineSprintRate('forgot')}
                      className="btn-secondary flex min-h-[44px] min-w-[40px] items-center justify-center gap-1.5 px-3 text-xs text-[#ffb0b0] disabled:opacity-50 sm:h-10"
                    >
                      {sprintSubmitting === 'forgot' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5 text-[#ff8080]" />
                      )}
                      <span>再记一次</span>
                    </button>

                    <button
                      type="button"
                      disabled={sprintSubmitting !== null || sprintSettling}
                      onClick={() => void handleInlineSprintRate('know')}
                      className="btn-mint flex min-h-[44px] min-w-[40px] items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:h-10"
                    >
                      {sprintSubmitting === 'know' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5 stroke-[2.8]" />
                      )}
                      <span>
                        记住了 (+5 XP · +
                        {
                          computeNextSrsStep('know', currentSprintCard.stage)
                            .intervalDays
                        }
                        天)
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="tactile-well flex flex-col items-start justify-between gap-3 rounded-xl px-4 py-3.5 sm:flex-row sm:items-center">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-[#7df0d0]">
                      本轮 {sprintSessionReviewed} 词全部刷完！最高连击 ×
                      {sprintMaxCombo}
                    </p>
                    <p className="mt-0.5 text-xs text-[#aeb6cc]">
                      累计获得 +{sprintSessionXp} XP · 随时开启新一轮巩固记忆曲线
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleRestartInlineSprint}
                    className="btn-mango inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 px-3.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-9"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>再来一轮</span>
                  </button>
                </div>
              )}
            </section>
          )}
          {/* A1. 3-Second 「不背单词」 Tactile Capsule Bar */}
          <div className="space-y-2.5">
            <form
              onSubmit={(e) => void handleQuickLogBbdc(e)}
              aria-label="不背单词今日快记"
              className="tactile-card flex flex-col gap-3 rounded-2xl p-3.5 sm:p-4 lg:flex-row lg:items-center lg:justify-between"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden="true"
                  className="inline-grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-[#ffb627]/30 border-b-[2.5px] border-b-black/55 bg-gradient-to-b from-[#332744] to-[#231a30]"
                >
                  <Clock3 className="h-4 w-4 text-[#ffb627]" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold text-[#f7f8fc]">
                    不背单词 · 3秒速记打卡
                  </h2>
                  <p className="mt-0.5 truncate text-xs text-[#aeb6cc]">
                    外部刷词 App 完赛后直接记入英语支柱并同步知识库
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center lg:shrink-0">
                <div className="flex flex-col gap-2 min-[420px]:grid min-[420px]:grid-cols-2 sm:flex sm:flex-row sm:items-center">
                  {/* Words Stepper Capsule */}
                  <div
                    role="group"
                    aria-label="背词数量调整"
                    className="tactile-well inline-flex items-center justify-between gap-0.5 rounded-xl p-1 sm:gap-1"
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
                      className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-white/[0.11] border-b-2 border-b-black/50 bg-[#282e44] text-[#f7f8fc] transition hover:bg-[#333b57] active:translate-y-[1px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <label className="inline-flex items-center gap-0.5 px-0.5">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={5000}
                        value={bbdcWords}
                        onChange={(e) => setBbdcWordsDraft(e.target.value)}
                        aria-label="不背单词今日背词数"
                        className="min-h-[40px] w-10 min-w-[40px] bg-transparent text-center font-mono text-xs font-extrabold tabular-nums text-[#f7f8fc] focus:outline-none sm:min-h-0 sm:h-7 sm:min-w-0"
                      />
                      <span className="shrink-0 text-[11px] font-semibold text-[#aeb6cc]">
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
                      className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-white/[0.11] border-b-2 border-b-black/50 bg-[#282e44] text-[#f7f8fc] transition hover:bg-[#333b57] active:translate-y-[1px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Minutes Stepper Capsule */}
                  <div
                    role="group"
                    aria-label="学习分钟调整"
                    className="tactile-well inline-flex items-center justify-between gap-0.5 rounded-xl p-1 sm:gap-1"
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
                      className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-white/[0.11] border-b-2 border-b-black/50 bg-[#282e44] text-[#f7f8fc] transition hover:bg-[#333b57] active:translate-y-[1px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <label className="inline-flex items-center gap-0.5 px-0.5">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={300}
                        value={bbdcMinutes}
                        onChange={(e) => setBbdcMinutesDraft(e.target.value)}
                        aria-label="不背单词学习分钟数"
                        className="min-h-[40px] w-10 min-w-[40px] bg-transparent text-center font-mono text-xs font-extrabold tabular-nums text-[#f7f8fc] focus:outline-none sm:min-h-0 sm:h-7 sm:min-w-0 sm:w-9"
                      />
                      <span className="shrink-0 text-[11px] font-semibold text-[#aeb6cc]">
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
                      className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-white/[0.11] border-b-2 border-b-black/50 bg-[#282e44] text-[#f7f8fc] transition hover:bg-[#333b57] active:translate-y-[1px] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Juicy Coral Primary Keycap CTA */}
                <button
                  type="submit"
                  disabled={submittingBbdc}
                  className="btn-primary inline-flex min-h-[42px] min-w-[40px] w-full items-center justify-center gap-1.5 px-4 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-9 sm:w-auto"
                >
                  {submittingBbdc ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Zap className="h-3.5 w-3.5 fill-[#ffe17d] text-[#ffe17d]" />
                  )}
                  <span>打卡入账</span>
                </button>
              </div>
            </form>

            {/* Preserved SyncStatusBadges Receipt */}
            {bbdcSyncStatus && (
              <div className="tactile-card flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5">
                <span className="text-[11.5px] font-semibold text-[#aeb6cc]">
                  「不背单词」同步回执
                </span>
                <SyncStatusBadges syncStatus={bbdcSyncStatus} variant="compact" />
              </div>
            )}
          </div>

          {/* A2. 4 主题卡包词库 (2×2 Tactile Deck Grid) */}
          <section aria-label="4 主题卡包词库" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <h2 className="text-[15px] font-extrabold tracking-tight text-[#f7f8fc]">
                  4 主题卡包词库
                </h2>
                <span className="font-mono text-xs tabular-nums text-[#aeb6cc]">
                  总词量{' '}
                  <strong className="font-bold text-[#f7f8fc]">
                    {totalVocabCount}
                  </strong>{' '}
                  · 掌握{' '}
                  <strong className="font-bold text-[#2dd4a8]">
                    {totalMasteredCount}
                  </strong>
                </span>
              </div>

              {totalDueCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleStartFlashcards('all')}
                  className="btn-mango inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 px-3 text-xs tabular-nums sm:hidden"
                >
                  <Zap className="h-3.5 w-3.5 fill-current" />
                  <span>全库联刷 ({totalDueCount})</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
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
                    className={`tactile-card flex min-w-0 flex-col justify-between gap-3.5 rounded-2xl p-4 transition-colors ${
                      isFiltered && subView !== 'decks'
                        ? `${DECK_SELECTED_BORDER[deck.key]} bg-[#222638]`
                        : 'hover:border-white/[0.16]'
                    }`}
                  >
                    {/* Deck Identity + Stats + Smooth Colorful Mastery Track */}
                    <button
                      type="button"
                      onClick={() => {
                        if (deck.total > 0) {
                          setActiveListDeck(deck.key);
                          if (subView === 'decks') {
                            setSubView('builder');
                          }
                          scrollToWordTable();
                        } else {
                          openImportModal(deck.key);
                        }
                      }}
                      title={
                        deck.total > 0
                          ? `进入「造句与词表」筛选查看「${deck.name}」`
                          : `点击导入词条至「${deck.name}」`
                      }
                      className="group flex min-h-[40px] min-w-[40px] w-full items-start gap-3 text-left"
                    >
                      <VocabDeckEmblemSvg deckKey={deck.key} className="h-12 w-12" />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="truncate text-[14px] font-extrabold text-[#f7f8fc] group-hover:text-white">
                            {deck.name}
                          </h3>

                          {hasDue ? (
                            <span className="shrink-0 rounded-full border border-[#ff5c5c]/32 bg-[#ff5c5c]/16 px-2 py-0.5 font-mono text-[11px] font-extrabold tabular-nums text-[#ff9999]">
                              {deck.due} 待刷
                            </span>
                          ) : deck.total > 0 ? (
                            <span className="shrink-0 rounded-full border border-[#2dd4a8]/32 bg-[#2dd4a8]/15 px-2 py-0.5 text-[11px] font-extrabold text-[#7df0d0]">
                              已清空
                            </span>
                          ) : (
                            <span className="shrink-0 rounded-full border border-white/[0.09] bg-[#131621] px-2 py-0.5 text-[10.5px] font-semibold text-[#98a2be]">
                              空卡包
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex items-center justify-between gap-2 text-xs tabular-nums text-[#aeb6cc]">
                          <span>
                            <strong className="font-extrabold text-[#f7f8fc]">
                              {deck.total}
                            </strong>{' '}
                            词 · 掌握 {deck.mastered}
                          </span>
                          <span className="font-mono text-[11.5px] font-bold text-[#c4cbe0]">
                            {deck.mastery_percent}%
                          </span>
                        </div>

                        {/* Smooth Rounded Mastery Track */}
                        <div
                          role="progressbar"
                          aria-label={`${deck.name}掌握度`}
                          aria-valuenow={deck.mastery_percent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          title={`已掌握 ${deck.mastered} 词 · 巩固中 ${deck.learning} 词 · 总计 ${deck.total} 词`}
                          className="tactile-well mt-2 flex h-2 w-full overflow-hidden rounded-full"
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

                    {/* Clean Non-Duplicated Deck Actions */}
                    {deck.total === 0 ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={loadingStarterKey !== null}
                          onClick={() => void handleLoadStarterPack(deck.key)}
                          className={`${STARTER_VOCAB_PACK_META[deck.key].btnClass} flex min-h-[40px] min-w-[40px] flex-1 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-9`}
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
                          className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-9"
                        >
                          <Upload className="h-3.5 w-3.5 text-[#4da6ff]" />
                          <span>导入</span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleStartFlashcards(deck.key)}
                          className={`flex min-h-[40px] min-w-[40px] flex-1 items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-9 ${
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
                          className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-9"
                        >
                          <Upload className="h-3.5 w-3.5 text-[#aeb6cc]" />
                          <span>导入</span>
                        </button>

                        <button
                          type="button"
                          disabled={isExporting}
                          onClick={() => void handleExportAnki(deck.key)}
                          title={`导出「${deck.name}」为 Anki CSV`}
                          aria-label={`导出${deck.name}为 Anki CSV`}
                          className="btn-tertiary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg disabled:opacity-40 sm:min-h-0 sm:min-w-0 sm:h-9 sm:w-9"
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
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODULE B: SRS 记忆曲线 + 跨词库抽词造句机 + 词表管理 ('builder'|'all') */}
      {/* ==================================================================== */}
      {(subView === 'builder' || subView === 'all') && (
        <div className="min-w-0 space-y-5">
          {/* B0. SRS 5-Stage Memory Ladder Visualization */}
          <section
            aria-label="SRS 5 阶记忆阶梯"
            className="tactile-card space-y-3.5 rounded-2xl p-3.5 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-extrabold tracking-tight text-[#f7f8fc]">
                  SRS 记忆阶梯
                </h2>
                <span className="rounded-full border border-[#2dd4a8]/30 bg-[#2dd4a8]/14 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#7df0d0]">
                  掌握率 {srsTelemetry.masteryPercent}%
                </span>
                <span className="hidden rounded-full border border-white/[0.1] bg-[#131621] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#aeb6cc] sm:inline">
                  留存指数 {srsTelemetry.retentionIndexPercent}%
                </span>
                {totalDueCount > 0 && (
                  <span className="rounded-full border border-[#ff5c5c]/32 bg-[#ff5c5c]/16 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#ff9999]">
                    {totalDueCount} 待复习
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeStageMeta && (
                  <button
                    type="button"
                    onClick={() => setActiveStageBucket(null)}
                    className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-7"
                  >
                    <X className="h-3 w-3 text-[#ffb627]" />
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
                        ? `${bucket.activeColumnClass} border-b-black/60`
                        : 'border-white/[0.08] border-b-black/45 bg-[#151824] hover:border-white/[0.16] hover:bg-[#1a1e2d] disabled:hover:border-white/[0.08] disabled:hover:bg-[#151824]'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span
                        className={`font-mono text-xs font-extrabold tabular-nums sm:text-sm ${
                          count > 0 ? bucket.textClass : 'text-[#98a2be]'
                        }`}
                      >
                        {count}
                      </span>
                      {dueInBucket > 0 && (
                        <span
                          title={`${dueInBucket} 词今日待复习`}
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#ff5c5c]"
                        />
                      )}
                    </div>

                    <div className="my-1 flex h-8 w-3 items-end overflow-hidden rounded-full border border-white/[0.07] bg-[#0e1018] p-0.5 sm:h-9 sm:w-4">
                      {barHeightPct > 0 ? (
                        <div
                          className={`w-full rounded-full transition-[height] duration-500 ${bucket.verticalBarClass}`}
                          style={{ height: `${barHeightPct}%` }}
                        />
                      ) : (
                        <div className="h-1 w-full rounded-full bg-white/[0.06]" />
                      )}
                    </div>

                    <div className="w-full min-w-0 space-y-0.5">
                      <div className="truncate text-[10.5px] font-bold text-[#f7f8fc] sm:hidden">
                        {bucket.mobileLabel}
                      </div>
                      <div className="hidden truncate text-[11.5px] font-bold text-[#f7f8fc] sm:block">
                        {bucket.label}
                      </div>
                      <div className="truncate font-mono text-[10px] font-medium tabular-nums text-[#98a2be]">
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
              <p className="text-center text-[11.5px] text-[#aeb6cc] sm:text-left">
                一键载入精选词包或导入词条后自动点亮 5 阶艾宾浩斯遗忘分布，点击任意阶梯可联动筛选词表。
              </p>
            )}
          </section>

          {/* B1. 跨词库抽词造句机 */}
          <MultiDeckPromptBuilder
            cards={allCards}
            today={today}
            defaultTargetCount={prefs.english_draw_count}
            onOpenCheckout={onOpenCheckout}
            onToast={onToast}
          />

          {/* B2. Word Explorer Table (`词表管理`) */}
          <section
            ref={wordTableRef}
            aria-label="词库词表明细"
            className="tactile-card rounded-2xl p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[15px] font-extrabold text-[#f7f8fc]">
                    词表管理
                  </h2>
                  {totalVocabCount > 0 && (
                    <span className="rounded-full border border-white/[0.1] bg-[#131621] px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#aeb6cc]">
                      {visibleListCards.length}/{totalVocabCount}
                    </span>
                  )}
                </div>
                {totalVocabCount > 0 && (
                  <p className="mt-0.5 text-xs text-[#aeb6cc]">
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
                    <Download className="h-3.5 w-3.5 text-[#4da6ff]" />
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
                        ? 'border-[#ffe6a8]/45 border-b-[#8c5a06] bg-gradient-to-b from-[#ffc247] to-[#eea010] text-[#16120a]'
                        : 'border-white/[0.1] border-b-black/45 bg-[#212536] text-[#aeb6cc] hover:text-[#f7f8fc]'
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
                              ? `${meta.accentBorder} ${meta.accentBg} ${meta.accentText} border-b-black/50`
                              : 'border-white/[0.1] border-b-black/45 bg-[#212536] text-[#aeb6cc] hover:text-[#f7f8fc]'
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
                      className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-full border border-b-[2.5px] border-b-black/50 px-3 text-xs font-bold transition sm:min-h-0 sm:min-w-0 sm:h-8 ${activeStageMeta.chipClass}`}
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
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#98a2be]" />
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
                      listDueOnly ? 'btn-mango' : 'btn-secondary text-[#c4cbe0]'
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
                <div className="tactile-well flex min-h-[76px] items-center justify-center gap-2 rounded-xl text-xs text-[#98a2be]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#ffb627]" />
                  <span>正在加载词库…</span>
                </div>
              ) : visibleListCards.length === 0 ? (
                <div className="tactile-well rounded-xl px-4 py-4 text-xs text-[#aeb6cc]">
                  {totalVocabCount === 0
                    ? '词表为空 — 点击顶部「导入词条」粘贴词表 / CSV 后，即可在此检索、管理与导出 Anki。'
                    : '当前筛选条件下没有匹配词条，可切换卡包或清除上方记忆阶梯筛选。'}
                </div>
              ) : (
                <div className="tactile-well max-h-[440px] divide-y divide-white/[0.06] overflow-y-auto rounded-xl px-3.5">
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
                              <span className="break-words text-[13.5px] font-extrabold text-[#f7f8fc]">
                                {card.word}
                              </span>
                            </span>
                            {card.phonetic && (
                              <span className="font-mono text-[11px] text-[#8ac6ff]">
                                {card.phonetic}
                              </span>
                            )}
                            <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#aeb6cc]">
                              {getVocabStageLabel(card.stage)}
                            </span>
                            {isDue ? (
                              <span className="rounded-full bg-[#ff5c5c]/16 px-2 py-0.5 text-[10.5px] font-bold text-[#ff9999]">
                                待复习
                              </span>
                            ) : (
                              <span className="font-mono text-[11px] tabular-nums text-[#98a2be]">
                                {card.next_review_date}
                              </span>
                            )}
                          </div>

                          {card.meaning && (
                            <p className="break-words pl-4 text-xs text-[#c4cbe0]">
                              {card.meaning}
                            </p>
                          )}
                          {card.example && (
                            <p className="break-words pl-4 text-[11px] text-[#98a2be]">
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
                              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#98a2be] transition hover:bg-[#ff5c5c]/15 hover:text-[#ff9494] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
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
                      <span className="font-mono text-[11px] tabular-nums text-[#98a2be]">
                        已展示 {vocabListLimit} / {visibleListCards.length} 词
                      </span>
                      <button
                        type="button"
                        onClick={() => setVocabListLimit((n) => n + 120)}
                        className="btn-secondary min-h-[34px] rounded-lg px-3 text-[11px] font-semibold"
                      >
                        加载更多 +120
                      </button>
                      {visibleListCards.length <= 1000 && (
                        <button
                          type="button"
                          onClick={() => setVocabListLimit(visibleListCards.length)}
                          className="btn-tertiary min-h-[34px] rounded-lg px-2.5 text-[11px]"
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
        </div>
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
