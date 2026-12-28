'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Calendar,
  ChevronDown,
  ChevronRight,
  Clock,
  Library,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  ALL_PILLARS,
  type ApiErrorResponse,
  type FocusSessionRecord,
  type GetVaultResponse,
  type PatchReviewResponse,
  type Pillar,
  type ReviewAction,
  type TabCommonProps,
  type VaultItem,
  type VaultTagCount,
} from '@/types/compound';
import {
  API_CACHE_KEYS,
  fetchCachedJson,
  invalidateApiCache,
} from '@/lib/client-cache';
import { PILLAR_META, getReviewStageLabel } from '@/lib/ui-meta';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { MoreMenu, type MoreMenuItem } from '@/components/ui/MoreMenu';
import { PageHeroBanner } from '@/components/page-chrome/PageHeroBanner';
import { PillarMetricStrip } from '@/components/page-chrome/PillarMetricStrip';
import {
  PastelBentoGrid,
  V12EmptyStateCard,
} from '@/components/page-chrome/PastelBentoGrid';
import {
  V12_ASSETS,
  V12_HERO_THEMES,
  V12_PAGE_BENTO_BLUEPRINTS,
  computeVaultRings,
  vaultHeroAsset,
} from '@/lib/page-registry';
import { VaultCardModal } from '@/components/vault/VaultCardModal';
import { WeeklyReviewView } from '@/components/vault/WeeklyReviewView';
import { StackedCardDeck } from '@/components/motion/StackedCardDeck';
import { triggerParticleBurst } from '@/components/motion/MotionPrimitives';
import { useRememberedSubTab } from '@/lib/use-subtab';
import type { VaultSubTab } from '@/lib/subtab-memory';
import { computeVaultWeeklyBadge } from '@/lib/pillar-badges';

type VaultViewMode = VaultSubTab;
type VaultRange = '7d' | '30d' | '90d' | 'all';

interface VaultTabProps extends TabCommonProps {
  initialView?: VaultSubTab | null;
  initialDate?: string | null;
  searchFocusSeq?: number;
  onClearInitialDate?: () => void;
  onViewChange?: (view: VaultSubTab) => void;
  onReviewsMutated?: () => void;
  onOpenFitnessTab?: () => void;
  onUnauthorized?: () => void;
}

const RANGE_OPTIONS: ReadonlyArray<{ id: VaultRange; label: string }> = [
  { id: '7d', label: '7天' },
  { id: '30d', label: '30天' },
  { id: '90d', label: '90天' },
  { id: 'all', label: '全部' },
];

const PAGE_SIZE = 40;

export function VaultTab({
  dashboard,
  onRefresh,
  onStartFocus,
  onOpenCheckout,
  onToast,
  initialView = null,
  initialDate = null,
  searchFocusSeq = 0,
  onClearInitialDate,
  onViewChange,
  onReviewsMutated,
  onOpenFitnessTab,
  onUnauthorized,
}: VaultTabProps) {
  const explicitOverride: VaultViewMode | null =
    initialView ?? (initialDate || searchFocusSeq > 0 ? 'archive' : null);
  const [viewMode, setViewMode] = useRememberedSubTab('vault', {
    override: explicitOverride,
    fallback: 'due',
  });
  const [selectedDate, setSelectedDate] = useState<string | null>(initialDate);
  const [range, setRange] = useState<VaultRange>('90d');
  const [pillarFilter, setPillarFilter] = useState<'all' | Pillar>('all');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [includeMicro, setIncludeMicro] = useState<boolean>(Boolean(initialDate));
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [tagsExpanded, setTagsExpanded] = useState(false);

  const [items, setItems] = useState<VaultItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [dueCount, setDueCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [pillarCounts, setPillarCounts] = useState<Record<Pillar, number>>({
    english: 0,
    coding: 0,
    reading: 0,
    fitness: 0,
    thinking: 0,
  });
  const [topTags, setTopTags] = useState<VaultTagCount[]>([]);
  const [daySessions, setDaySessions] = useState<FocusSessionRecord[]>([]);
  const [configured, setConfigured] = useState(true);
  const [warning, setWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [activeItem, setActiveItem] = useState<VaultItem | null>(null);
  const [weeklyRefreshSignal, setWeeklyRefreshSignal] = useState(0);
  const [dueDeckOffset, setDueDeckOffset] = useState(0);
  const [dueDeckFlipped, setDueDeckFlipped] = useState(false);
  const [dueDeckSliding, setDueDeckSliding] = useState<'left' | 'right' | null>(
    null,
  );
  const [dueListExpanded, setDueListExpanded] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const requestSeqRef = useRef(0);

  // Focus search bar when opened via ⌘J or /
  useEffect(() => {
    if (searchFocusSeq === 0) return;
    const id = window.setTimeout(() => {
      setViewMode('archive');
      window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 40);
    }, 30);
    return () => window.clearTimeout(id);
  }, [searchFocusSeq, setViewMode]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const buildVaultUrl = useCallback(
    (offset = 0) => {
      const params = new URLSearchParams();
      params.set('limit', String(PAGE_SIZE));
      if (offset > 0) params.set('offset', String(offset));
      if (viewMode === 'due') {
        params.set('range', 'all');
        params.set('include_micro', 'false');
        params.set('due_only', 'true');
        return `/api/vault?${params.toString()}`;
      }
      if (selectedDate) {
        params.set('date', selectedDate);
      } else {
        params.set('range', range);
      }
      if (pillarFilter !== 'all') params.set('pillar', pillarFilter);
      if (selectedTag) params.set('tag', selectedTag);
      if (debouncedQuery) params.set('q', debouncedQuery);
      params.set('include_micro', includeMicro ? 'true' : 'false');
      return `/api/vault?${params.toString()}`;
    },
    [
      debouncedQuery,
      includeMicro,
      pillarFilter,
      range,
      selectedDate,
      selectedTag,
      viewMode,
    ],
  );

  const fetchVault = useCallback(
    async (options?: { append?: boolean; force?: boolean }) => {
      const append = options?.append ?? false;
      const force = options?.force ?? false;
      const offset = append ? items.length : 0;
      const reqId = ++requestSeqRef.current;

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }

      const url = buildVaultUrl(offset);
      const res = await fetchCachedJson<GetVaultResponse | ApiErrorResponse>(
        url,
        {
          staleMs: 25_000,
          force: force || append,
        },
      );

      if (reqId !== requestSeqRef.current) return;

      if (res.status === 401) {
        onUnauthorized?.();
        setLoading(false);
        setLoadingMore(false);
        return;
      }

      if (!res.ok || !res.data || !res.data.ok) {
        setErrorMsg(
          res.data && !res.data.ok && res.data.error
            ? res.data.error
            : '复利档案库加载失败，请稍后重试',
        );
        setLoading(false);
        setLoadingMore(false);
        return;
      }

      const data = res.data;
      setItems((prev) => {
        if (!append) return data.items;
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...data.items.filter((it) => !seen.has(it.id))];
      });
      setTotalCount(data.total_count);
      setDueCount(
        typeof data.due_count === 'number'
          ? data.due_count
          : data.items.filter((it) => it.srs.is_due).length,
      );
      setHasMore(data.has_more);
      setPillarCounts(data.pillar_counts);
      setTopTags(data.top_tags);
      setDaySessions(data.day_sessions ?? []);
      setConfigured(data.configured !== false);
      setWarning(data.warning ?? null);
      setErrorMsg(null);
      setLoading(false);
      setLoadingMore(false);
    },
    [buildVaultUrl, items.length, onUnauthorized],
  );

  useEffect(() => {
    if (viewMode === 'weekly') return;
    let cancelled = false;
    const reqId = ++requestSeqRef.current;
    const url = buildVaultUrl(0);

    async function run() {
      const res = await fetchCachedJson<GetVaultResponse | ApiErrorResponse>(
        url,
        {
          staleMs: 25_000,
          force: false,
        },
      );
      if (cancelled || reqId !== requestSeqRef.current) return;

      if (res.status === 401) {
        onUnauthorized?.();
        setLoading(false);
        return;
      }

      if (!res.ok || !res.data || !res.data.ok) {
        setErrorMsg(
          res.data && !res.data.ok && res.data.error
            ? res.data.error
            : '复利档案库加载失败，请稍后重试',
        );
        setLoading(false);
        return;
      }

      const data = res.data;
      setItems(data.items);
      setTotalCount(data.total_count);
      setDueCount(
        typeof data.due_count === 'number'
          ? data.due_count
          : data.items.filter((it) => it.srs.is_due).length,
      );
      setHasMore(data.has_more);
      setPillarCounts(data.pillar_counts);
      setTopTags(data.top_tags);
      setDaySessions(data.day_sessions ?? []);
      setConfigured(data.configured !== false);
      setWarning(data.warning ?? null);
      setErrorMsg(null);
      setLoading(false);
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [buildVaultUrl, onUnauthorized, viewMode]);

  const handleManualRefresh = () => {
    invalidateApiCache(['/api/vault', API_CACHE_KEYS.weeklyInsights]);
    if (viewMode === 'weekly') {
      setWeeklyRefreshSignal((n) => n + 1);
    } else {
      void fetchVault({ append: false, force: true });
    }
  };

  const handleClearDateFilter = () => {
    setSelectedDate(null);
    setIncludeMicro(false);
    onClearInitialDate?.();
  };

  const handleItemUpdated = (updated: VaultItem) => {
    setActiveItem(updated);
    triggerParticleBurst(null, { count: 12, tone: 'mint' });
    invalidateApiCache([
      '/api/vault',
      API_CACHE_KEYS.reviews,
      API_CACHE_KEYS.dashboard,
      API_CACHE_KEYS.weeklyInsights,
    ]);
    void fetchVault({ append: false, force: true });
    onReviewsMutated?.();
    void onRefresh();
  };

  const handleItemDeleted = () => {
    setActiveItem(null);
    invalidateApiCache([
      '/api/vault',
      API_CACHE_KEYS.reviews,
      API_CACHE_KEYS.dashboard,
      API_CACHE_KEYS.weeklyInsights,
    ]);
    void fetchVault({ append: false, force: true });
    onReviewsMutated?.();
    void onRefresh();
  };

  const handleItemEnqueued = (itemId: string, nextReviewDate: string) => {
    const wasAlreadyDue = items.some((it) => it.id === itemId && it.srs.is_due);
    const patch = (it: VaultItem): VaultItem =>
      it.id === itemId
        ? {
            ...it,
            srs: {
              ...it.srs,
              next_review_date: nextReviewDate,
              eligible: true,
              is_due: true,
            },
          }
        : it;
    setItems((prev) => prev.map(patch));
    setActiveItem((prev) => (prev ? patch(prev) : null));
    if (!wasAlreadyDue) {
      setDueCount((c) => c + 1);
    }
    invalidateApiCache(['/api/vault', API_CACHE_KEYS.reviews]);
    onReviewsMutated?.();
  };

  const [ratingDueState, setRatingDueState] = useState<{
    id: string;
    action: ReviewAction;
  } | null>(null);

  const handleItemRated = (itemId: string, res: PatchReviewResponse) => {
    const wasDue = items.some((it) => it.id === itemId && it.srs.is_due);
    const patch = (it: VaultItem): VaultItem =>
      it.id === itemId
        ? {
            ...it,
            srs: {
              ...it.srs,
              stage: res.new_stage,
              next_review_date: res.next_review_date,
              last_reviewed_at: new Date().toISOString(),
              review_count: it.srs.review_count + 1,
              is_due: false,
            },
          }
        : it;
    setItems((prev) => prev.map(patch));
    setActiveItem((prev) => (prev ? patch(prev) : null));
    if (wasDue) {
      setDueCount((c) => Math.max(0, c - 1));
    }
    setDueDeckFlipped(false);
    invalidateApiCache([
      '/api/vault',
      API_CACHE_KEYS.reviews,
      API_CACHE_KEYS.dashboard,
      API_CACHE_KEYS.weeklyInsights,
    ]);
    if (res.action === 'remembered') {
      triggerParticleBurst(null, { count: 12, tone: 'mint' });
    }
    onReviewsMutated?.();
    void onRefresh();
  };

  async function handleRateDeckItem(item: VaultItem, action: ReviewAction) {
    if (!configured || ratingDueState || dueDeckSliding) return;
    setRatingDueState({ id: item.id, action });
    try {
      const res = await fetch('/api/reviews', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          card_id: item.id,
          action,
          source: 'local',
          current_stage: item.srs.stage,
        }),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = (await res.json().catch(() => null)) as
        | PatchReviewResponse
        | ApiErrorResponse
        | null;
      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error
            ? data.error
            : '提交 FSRS 复习评分失败，请重试',
          undefined,
          'error',
        );
        return;
      }

      setDueDeckSliding(action === 'remembered' ? 'right' : 'left');
      await new Promise((resolve) => window.setTimeout(resolve, 180));
      setDueDeckSliding(null);
      handleItemRated(item.id, data);
      const label =
        action === 'remembered'
          ? '记住'
          : action === 'hard'
            ? '模糊'
            : '忘了';
      onToast(
        `已评为「${label}」· 下次复习 ${data.next_review_date}`,
        data.xp_earned,
      );
    } catch {
      onToast('网络异常，未能提交 FSRS 复习评分', undefined, 'error');
    } finally {
      setRatingDueState(null);
    }
  }

  const dueItems = useMemo(
    () => items.filter((item) => item.srs.is_due),
    [items],
  );
  const orderedDueDeck = useMemo(() => {
    if (dueItems.length <= 1) return dueItems;
    const shift = dueDeckOffset % dueItems.length;
    if (shift === 0) return dueItems;
    return [...dueItems.slice(shift), ...dueItems.slice(0, shift)];
  }, [dueDeckOffset, dueItems]);
  const displayDueCount = Math.max(dueCount, dueItems.length);

  const dueDeckTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (dueDeckTimerRef.current !== null) {
        window.clearTimeout(dueDeckTimerRef.current);
      }
    };
  }, []);

  function handleAdvanceDueDeck(direction: 'left' | 'right' = 'right') {
    if (dueItems.length <= 1 || dueDeckSliding) return;
    setDueDeckSliding(direction);
    if (dueDeckTimerRef.current !== null) {
      window.clearTimeout(dueDeckTimerRef.current);
    }
    dueDeckTimerRef.current = window.setTimeout(() => {
      dueDeckTimerRef.current = null;
      setDueDeckOffset((n) => (n + 1) % dueItems.length);
      setDueDeckFlipped(false);
      setDueDeckSliding(null);
    }, 190);
  }

  const allPillarCount = ALL_PILLARS.reduce(
    (sum, p) => sum + (pillarCounts?.[p] ?? 0),
    0,
  );
  const weeklyFocusMinutes = useMemo(() => {
    if (!dashboard?.weekly_pillar_totals) return 0;
    return ALL_PILLARS.reduce(
      (sum, p) => sum + (Number(dashboard.weekly_pillar_totals[p]) || 0),
      0,
    );
  }, [dashboard]);
  const weeklyTabBadge = useMemo(
    () => computeVaultWeeklyBadge({ weeklyMinutes: weeklyFocusMinutes }),
    [weeklyFocusMinutes],
  );
  const archiveTotalCount =
    viewMode === 'due' ? Math.max(allPillarCount, totalCount) : totalCount;
  const weeklyAddedCount = useMemo(() => {
    const heat7 = (dashboard?.heatmap_90d ?? []).slice(-7);
    const activeDaysOrLogs = heat7.reduce(
      (sum, d) => sum + (Number(d.xp_earned) > 0 ? 1 : 0),
      0,
    );
    const todayLootLen = dashboard?.today_loot?.length ?? 0;
    return Math.max(activeDaysOrLogs, todayLootLen);
  }, [dashboard]);
  const activeVaultHeroSrc = vaultHeroAsset(viewMode);
  const isWeeklyMode = viewMode === 'weekly';
  const totalDaySessionMinutes = daySessions.reduce(
    (sum, s) => sum + (Number(s.duration_minutes) || 0),
    0,
  );

  function handleSwitchView(next: VaultViewMode) {
    setViewMode(next);
    onViewChange?.(next);
    if (typeof window !== 'undefined' && window.scrollY > 120) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }

  const vaultMoreItems: MoreMenuItem[] = [
    {
      id: 'vault-ai-checkout',
      label: '粘贴 AI 结账 JSON 入库',
      badge: 'AI',
      badgeTone: 'amber',
      icon: <Sparkles className="h-3.5 w-3.5 text-amber-ink" />,
      onClick: () => onOpenCheckout('thinking', undefined, 'gemini_json'),
    },
    {
      id: 'vault-jump-archive',
      label: '全部档案检索 (⌘J)',
      badge: archiveTotalCount > 0 ? `${archiveTotalCount}条` : null,
      icon: <Search className="h-3.5 w-3.5 text-sky-ink" />,
      onClick: () => handleSwitchView('archive'),
    },
    {
      id: 'vault-jump-weekly',
      label: '14 日周复盘透视',
      badge: weeklyTabBadge.text,
      badgeTone: weeklyTabBadge.tone === 'muted' ? 'default' : weeklyTabBadge.tone,
      icon: <TrendingUp className="h-3.5 w-3.5 text-mint-ink" />,
      onClick: () => handleSwitchView('weekly'),
    },
    {
      id: 'vault-refresh',
      label: '刷新档案与周复盘',
      icon: <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />,
      onClick: handleManualRefresh,
    },
  ];

  const vaultRings = useMemo(() => {
    const base = computeVaultRings({
      dueCount: displayDueCount,
      archiveTotal: archiveTotalCount,
      weeklyAddedCount,
      weeklyFocusMinutes,
    });
    return [
      {
        ...base[0],
        active: viewMode === 'due',
        onClick: () => handleSwitchView('due'),
      },
      {
        ...base[1],
        active: viewMode === 'archive',
        onClick: () => handleSwitchView('archive'),
      },
      {
        ...base[2],
        onClick: () => handleSwitchView('archive'),
      },
      {
        ...base[3],
        active: viewMode === 'weekly',
        onClick: () => handleSwitchView('weekly'),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    archiveTotalCount,
    displayDueCount,
    viewMode,
    weeklyAddedCount,
    weeklyFocusMinutes,
  ]);

  function renderSummaryCard(item: VaultItem, compactCard = false) {
    const pMeta = PILLAR_META[item.pillar] ?? PILLAR_META.thinking;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setActiveItem(item)}
        className={`tactile-card group flex min-w-0 flex-col justify-between text-left transition hover:border-hairline-strong ${
          compactCard
            ? 'gap-1 rounded-2xl px-3 py-2'
            : 'gap-2 rounded-2xl p-3.5'
        }`}
      >
        <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 sm:flex-nowrap">
          <span
            className={`order-1 inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${pMeta.accentBgSoft} ${pMeta.accentText}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${pMeta.dotColor}`} />
            {pMeta.shortLabel}
          </span>

          <h3 className="order-3 line-clamp-2 w-full break-words text-[13px] font-bold leading-snug text-ink group-hover:text-amber-ink sm:order-2 sm:w-auto sm:min-w-0 sm:flex-1 sm:truncate sm:leading-normal">
            {item.title}
          </h3>

          <div className="order-2 flex shrink-0 items-center gap-1.5 sm:order-3">
            <span className="font-mono text-[10.5px] tabular-nums text-ink-muted">
              {item.log_date}
            </span>
            {item.srs.is_due ? (
              <span className="rounded-full bg-coral-accent/14 px-2 py-0.5 text-[10px] font-bold text-coral-ink">
                到期
              </span>
            ) : item.srs.eligible ? (
              <span className="rounded-full bg-mint-accent/12 px-2 py-0.5 text-[10px] font-semibold text-mint-ink">
                {getReviewStageLabel(item.srs.stage)}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex w-full min-w-0 items-center justify-between gap-2">
          <p className="line-clamp-1 min-w-0 flex-1 text-xs text-ink-2">
            {item.loot_summary}
          </p>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-muted transition group-hover:translate-x-0.5 group-hover:text-ink" />
        </div>
      </button>
    );
  }

  const hasDueItems = viewMode === 'due' && dueItems.length > 0;
  const visibleDueSummaryItems = dueListExpanded
    ? dueItems
    : dueItems.slice(0, 4);
  const hasHiddenDueItems = dueItems.length > visibleDueSummaryItems.length;

  return (
    <div className={`space-y-1.5 ${hasDueItems ? 'wide:space-y-2' : 'wide:space-y-3'}`} data-vault-hero-asset={activeVaultHeroSrc}>
      {/* ================================================================== */}
      {/* 1. V12 EDITORIAL HERO BANNER (hero-vault <-> alt-hero-vault-sage)  */}
      {/* ================================================================== */}
      <PageHeroBanner
        compact={hasDueItems}
        theme={V12_HERO_THEMES.vault}
        alternateTheme={V12_HERO_THEMES['vault-sage']}
        useAlternate={isWeeklyMode}
        ariaLabel="复利档案库主视觉总览"
        title="复利档案库"
        badge={
          isWeeklyMode
            ? '周复盘 · 14 日透视'
            : !configured
              ? '本地演示'
              : displayDueCount > 0
                ? `${displayDueCount} 张待复习`
                : '今日已清空'
        }
        heroMetric={isWeeklyMode ? `${weeklyFocusMinutes}m` : `${displayDueCount} 张`}
        heroMetricLabel={isWeeklyMode ? '本周累计专注' : '今日待复习'}
        summary={
          <>
            <span>
              档案总数 <strong className="font-bold text-white">{archiveTotalCount}</strong>
            </span>
            <span aria-hidden="true" className="text-white/40">·</span>
            <span>
              本周活跃 <strong className="font-bold text-white">{weeklyAddedCount}</strong> 天
            </span>
          </>
        }
        warningText={warning && viewMode !== 'weekly' ? warning : null}
        warningScope="vault"
        actions={
          <>
            <button
              type="button"
              onClick={() => onOpenCheckout('thinking', undefined, 'quick_loot')}
              className="btn-mango v13-shimmer-border v13-jelly inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-bold sm:h-9 sm:min-h-[36px]"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.5]" aria-hidden="true" />
              <span>记一条卡片</span>
            </button>

            <button
              type="button"
              onClick={handleManualRefresh}
              aria-label="刷新复利档案库"
              title="刷新数据"
              className="v13-jelly inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-white/15 px-3 text-xs font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_4px_12px_-6px_rgba(0,0,0,0.3)] sm:h-9 sm:min-h-[36px] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/24"
            >
              <RefreshCw
                aria-hidden="true"
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
              />
              <span>刷新</span>
            </button>

            <MoreMenu
              variant="hero"
              items={vaultMoreItems}
              ariaLabel="复利档案库更多操作"
            />
          </>
        }
      />

      {/* ================================================================== */}
      {/* 2. V12 FOUR-RING METRIC RHYTHM STRIP                               */}
      {/* ================================================================== */}
      <PillarMetricStrip
        compact={hasDueItems}
        ariaLabel="复利档案库四维节奏圆环"
        tone="indigo"
        items={vaultRings}
      />

      {/* V9 3-Tab Segmented Switcher: 待复习（默认）｜ 全部档案 ｜ 周复盘 */}
      <SegmentedTabs
        idPrefix="vault-view"
        ariaLabel="复利库视图切换"
        value={viewMode}
        onChange={handleSwitchView}
        fullWidthOnMobile
        items={[
          {
            id: 'due',
            label: '待复习',
            icon: <Brain className="h-3.5 w-3.5" />,
            badge: displayDueCount > 0 ? displayDueCount : null,
            badgeTone: 'alert',
          },
          {
            id: 'archive',
            label: '全部档案',
            icon: <Library className="h-3.5 w-3.5" />,
            badge: archiveTotalCount > 0 ? archiveTotalCount : null,
            badgeTone: 'default',
          },
          {
            id: 'weekly',
            label: '周复盘',
            icon: <TrendingUp className="h-3.5 w-3.5" />,
            badge: weeklyTabBadge.text,
            badgeTone: weeklyTabBadge.tone,
          },
        ]}
      />

      {errorMsg && viewMode !== 'weekly' && (
        <div
          role="alert"
          className="rounded-xl border border-coral-accent/35 bg-coral-accent/12 px-3.5 py-2 text-xs text-coral-ink"
        >
          {errorMsg}
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 1: 待复习 ('due', Default — Summary-Only Due List)              */}
      {/* ================================================================== */}
      {viewMode === 'due' ? (
        <div
          role="tabpanel"
          id="vault-view-panel-due"
          aria-labelledby="vault-view-tab-due"
          className={hasDueItems ? 'space-y-2 wide:space-y-2.5' : 'space-y-2.5 wide:space-y-3.5'}
        >
          {loading ? (
            <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="tactile-card h-20 animate-pulse rounded-2xl"
                />
              ))}
            </div>
          ) : dueItems.length === 0 ? (
            <V12EmptyStateCard
              spacious
              iconSrc={V12_ASSETS.iconVaultBox}
              tone="indigo"
              title={
                !configured
                  ? '云端档案库暂未连接'
                  : '今日暂无到期复习卡片'
              }
              description={
                !configured
                  ? '连接云端数据服务后，结账与随手记将按遗忘曲线自动推送复习卡片。'
                  : '所有到期卡片均已清空，可打开周复盘审视 14 日趋势，或新记一条复利知识卡片。'
              }
              actions={
                <>
                  <button
                    type="button"
                    onClick={() => handleSwitchView('weekly')}
                    className="btn-secondary min-h-[40px] px-3.5 text-xs font-semibold sm:h-9 sm:min-h-0"
                  >
                    打开周复盘
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCheckout('thinking', undefined, 'quick_loot')
                    }
                    className="btn-mango inline-flex min-h-[40px] items-center gap-1.5 px-4 text-xs font-extrabold sm:h-9 sm:min-h-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>记一条卡片</span>
                  </button>
                </>
              }
              footer={
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-2">
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <span className="font-bold text-ink">复利复习节律</span>
                    <span className="rounded-md border border-[#4B5E82]/22 bg-white/75 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#324568] dark:border-white/[0.12] dark:bg-white/[0.06] dark:text-[#BDD0F7]">
                      D+1 → D+3 → D+7 → D+14 → D+30
                    </span>
                    <span className="hidden sm:inline text-ink-muted">
                      结账卡片自动入队，按逾期优先推送翻卡自测
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSwitchView('archive')}
                    className="font-bold text-[#324568] underline-offset-2 hover:underline dark:text-[#BDD0F7]"
                  >
                    查看全部档案 (⌘J)
                  </button>
                </div>
              }
            />
          ) : (
            <>
              {/* V13 Stacked Card Deck for Due Review Queue (2–3 depth layers when >=2 cards) */}
              <StackedCardDeck
                items={orderedDueDeck}
                getKey={(it) => it.id}
                slidingOut={dueDeckSliding}
                ariaLabel="今日待复习叠卡队列"
                renderBackPreview={(backItem) => {
                  const backMeta = PILLAR_META[backItem.pillar] ?? PILLAR_META.thinking;
                  return (
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-1.5 w-1.5 rounded-full opacity-75 ${backMeta.dotColor}`}
                        />
                        <span className="h-1.5 w-24 rounded-full bg-[var(--surface-tint-badge)]" />
                      </div>
                      <span className="h-1.5 w-10 rounded-full bg-[var(--surface-tint-soft)]" />
                    </div>
                  );
                }}
                renderFront={(topItem) => {
                  const topMeta = PILLAR_META[topItem.pillar] ?? PILLAR_META.thinking;
                  const activePos =
                    dueItems.length > 0
                      ? (dueDeckOffset % dueItems.length) + 1
                      : 1;
                  return (
                    <div className="tactile-hero-card space-y-1.5 rounded-[20px] p-3 wide:space-y-2 wide:p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-coral-accent/14 text-coral-ink">
                            <Brain className="h-3.5 w-3.5" />
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold ${topMeta.accentBgSoft} ${topMeta.accentText}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${topMeta.dotColor}`} />
                            {topMeta.shortLabel}
                          </span>
                          <span className="font-mono text-[11px] font-bold tabular-nums text-amber-ink">
                            {activePos} / {displayDueCount}
                          </span>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDueDeckFlipped((v) => !v)}
                            className="v13-tonal-btn v13-jelly inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold sm:h-7 sm:min-h-0"
                          >
                            <span>{dueDeckFlipped ? '看自测题' : '翻面预览'}</span>
                          </button>
                          {dueItems.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleAdvanceDueDeck('right')}
                              className="v13-tonal-btn v13-jelly inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 text-xs font-semibold sm:h-7 sm:min-h-0"
                            >
                              <span>下一张</span>
                              <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setActiveItem(topItem)}
                            className="btn-mango v13-jelly inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-extrabold sm:h-7 sm:min-h-0"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>自测详情</span>
                          </button>
                        </div>
                      </div>

                      <div className="space-y-0.5">
                        <h3 className="text-sm font-extrabold text-ink">
                          {topItem.title}
                        </h3>
                        <p className="line-clamp-1 text-xs leading-snug text-ink-2 wide:line-clamp-2">
                          {dueDeckFlipped
                            ? topItem.takeaways[0] || topItem.loot_summary
                            : topItem.review_question || topItem.loot_summary}
                        </p>
                      </div>

                      {/* P0-12: Direct FSRS rating controls right on the Vault Due Deck */}
                      {configured && (
                        <div className="grid grid-cols-3 gap-2 border-t border-hairline pt-2">
                          <button
                            type="button"
                            disabled={Boolean(ratingDueState)}
                            onClick={() => void handleRateDeckItem(topItem, 'forgot')}
                            className="btn-secondary v13-jelly flex min-h-[38px] items-center justify-center gap-1 rounded-lg border-coral-accent/35 text-xs font-bold text-coral-ink hover:bg-coral-accent/12 disabled:opacity-50 sm:h-8 sm:min-h-0"
                          >
                            {ratingDueState?.id === topItem.id &&
                              ratingDueState.action === 'forgot' && (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              )}
                            <span>忘了</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(ratingDueState)}
                            onClick={() => void handleRateDeckItem(topItem, 'hard')}
                            className="btn-secondary v13-jelly flex min-h-[38px] items-center justify-center gap-1 rounded-lg border-amber-accent/40 text-xs font-bold text-amber-ink hover:bg-amber-accent/12 disabled:opacity-50 sm:h-8 sm:min-h-0"
                          >
                            {ratingDueState?.id === topItem.id &&
                              ratingDueState.action === 'hard' && (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              )}
                            <span>模糊</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(ratingDueState)}
                            onClick={() =>
                              void handleRateDeckItem(topItem, 'remembered')
                            }
                            className="btn-mint v13-jelly flex min-h-[38px] items-center justify-center gap-1 rounded-lg text-xs font-extrabold disabled:opacity-50 sm:h-8 sm:min-h-0"
                          >
                            {ratingDueState?.id === topItem.id &&
                              ratingDueState.action === 'remembered' && (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              )}
                            <span>记住</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                }}
              />

              <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
                {visibleDueSummaryItems.map((item) => renderSummaryCard(item, true))}
              </div>

              {(hasHiddenDueItems || hasMore) && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => {
                      if (hasHiddenDueItems) {
                        setDueListExpanded(true);
                      } else {
                        void fetchVault({ append: true, force: true });
                      }
                    }}
                    className="btn-secondary inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-4 text-[11.5px] font-bold sm:h-7 sm:min-h-0"
                  >
                    {loadingMore && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    <span>
                      加载更多待复习（{visibleDueSummaryItems.length}/{displayDueCount}）
                    </span>
                  </button>
                </div>
              )}
            </>
          )}

          {/* V12 Pastel 3D Bento Matrix (2×2 spacious when empty for 1440 balance; compact 3-col when due cards exist) */}
          <PastelBentoGrid
            ariaLabel="复利库其他视图直达"
            sectionLabel={dueItems.length === 0 ? '本栏还有' : null}
            columns={dueItems.length === 0 ? '2x2' : 3}
            compact={dueItems.length > 0}
            spacious={dueItems.length === 0}
            items={[
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.vault[0].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.vault[0].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.vault[0].defaultSubtitle,
                badge: archiveTotalCount > 0 ? `${archiveTotalCount} 条` : '检索',
                badgeTone: archiveTotalCount > 0 ? 'default' : 'muted',
                tone: V12_PAGE_BENTO_BLUEPRINTS.vault[0].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.vault[0].iconSrc,
                onClick: () => handleSwitchView('archive'),
              },
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.vault[1].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.vault[1].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.vault[1].defaultSubtitle,
                badge: weeklyTabBadge.text,
                badgeTone: weeklyTabBadge.tone,
                tone: V12_PAGE_BENTO_BLUEPRINTS.vault[1].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.vault[1].iconSrc,
                onClick: () => handleSwitchView('weekly'),
              },
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.vault[2].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.vault[2].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.vault[2].defaultSubtitle,
                badge: '+XP',
                badgeTone: 'amber',
                tone: V12_PAGE_BENTO_BLUEPRINTS.vault[2].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.vault[2].iconSrc,
                actionLabel: '新建',
                onClick: () =>
                  onOpenCheckout('thinking', undefined, 'quick_loot'),
              },
            ]}
          />
        </div>
      ) : (
        <div
          role="tabpanel"
          id="vault-view-panel-due"
          aria-labelledby="vault-view-tab-due"
          hidden
        />
      )}

      {/* ================================================================== */}
      {/* TAB 2: 全部档案 ('archive' — Search + Filters + Summary Cards)      */}
      {/* ================================================================== */}
      {viewMode === 'archive' ? (
        <div
          role="tabpanel"
          id="vault-view-panel-archive"
          aria-labelledby="vault-view-tab-archive"
          className="space-y-3"
        >
          {/* Date Drill-Down Banner */}
          {selectedDate && (
            <section className="tactile-card rounded-2xl border-amber-accent/35 px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Calendar className="h-4 w-4 text-amber-ink" />
                  <span className="font-mono text-sm font-bold tabular-nums text-ink">
                    正在回放 {selectedDate}
                  </span>
                  {totalDaySessionMinutes > 0 && (
                    <span className="rounded-lg bg-mint-accent/14 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-mint-ink">
                      专注 {totalDaySessionMinutes}m
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleClearDateFilter}
                  className="btn-secondary inline-flex min-h-[38px] items-center gap-1 px-3 text-xs font-semibold sm:h-8 sm:min-h-0"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>查看全部日期</span>
                </button>
              </div>

              {daySessions.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5 border-t border-hairline pt-2">
                  {daySessions.map((s) => {
                    const pMeta = PILLAR_META[s.pillar] ?? PILLAR_META.thinking;
                    return (
                      <span
                        key={s.id}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-mono text-[11px] ${pMeta.accentBgSoft} ${pMeta.accentBorder} ${pMeta.accentText}`}
                      >
                        <Clock className="h-3 w-3" />
                        <span>{pMeta.shortLabel}</span>
                        <span className="font-bold tabular-nums">{s.duration_minutes}m</span>
                      </span>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* Compact Filter & Search Bar */}
          <section className="tactile-card space-y-2.5 rounded-2xl p-3 sm:p-3.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchInput}
                  maxLength={120}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="搜索标题、结论、标签或书名… (⌘J)"
                  aria-label="搜索复利档案"
                  className="input-obsidian min-h-[40px] w-full rounded-xl pl-9 pr-9 text-sm sm:h-9 sm:text-xs"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => setSearchInput('')}
                    aria-label="清空搜索词"
                    className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-ink-muted hover:bg-[var(--surface-tint-hover)] hover:text-ink"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {!selectedDate && (
                  <div className="tactile-well flex items-center gap-0.5 rounded-xl p-1">
                    {RANGE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setRange(opt.id)}
                        className={`v13-jelly min-h-[40px] rounded-lg px-2 text-[11px] font-semibold sm:h-7 sm:min-h-0 ${
                          range === opt.id
                            ? 'segmented-pill-active text-ink'
                            : 'text-ink-muted hover:text-ink'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  aria-pressed={includeMicro}
                  onClick={() => setIncludeMicro((v) => !v)}
                  className={`v13-jelly inline-flex min-h-[40px] items-center whitespace-nowrap rounded-xl px-2.5 text-[11px] font-semibold sm:h-9 sm:min-h-0 ${
                    includeMicro
                      ? 'bg-amber-accent/18 text-amber-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                      : 'v13-tonal-chip'
                  }`}
                >
                  含微打卡
                </button>

                {topTags.length > 0 && (
                  <button
                    type="button"
                    aria-expanded={tagsExpanded}
                    onClick={() => setTagsExpanded((v) => !v)}
                    className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-2.5 text-[11px] sm:h-9 sm:min-h-0"
                  >
                    <Tag className="h-3 w-3 text-amber-ink" />
                    <span>标签</span>
                    <ChevronDown
                      className={`h-3 w-3 transition-transform ${
                        tagsExpanded ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                )}
              </div>
            </div>

            {/* Flex-Wrap Pillar Chips (zero right-edge clipping on 375px) */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPillarFilter('all')}
                className={`v13-jelly inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl px-2.5 text-[11.5px] font-semibold sm:h-8 sm:min-h-0 ${
                  pillarFilter === 'all'
                    ? 'bg-amber-accent/18 text-amber-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                    : 'v13-tonal-chip'
                }`}
              >
                <span>全部</span>
                <span className="font-mono text-[10px] tabular-nums opacity-80">
                  {allPillarCount}
                </span>
              </button>

              {ALL_PILLARS.map((p) => {
                const pMeta = PILLAR_META[p];
                const active = pillarFilter === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPillarFilter(p)}
                    className={`v13-jelly inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl px-2.5 text-[11.5px] font-semibold sm:h-8 sm:min-h-0 ${
                      active
                        ? `${pMeta.accentBgSoft} text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.45)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]`
                        : 'v13-tonal-chip'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${pMeta.dotColor}`} />
                    <span>{pMeta.shortLabel}</span>
                    <span className="font-mono text-[10px] tabular-nums opacity-80">
                      {pillarCounts[p] ?? 0}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Collapsible Top Tags Strip */}
            {tagsExpanded && topTags.length > 0 && (
              <div
                data-v13-fold="open"
                className="v13-spatial-fold flex flex-wrap items-center gap-1.5 border-t border-hairline pt-2"
              >
                {topTags.map((t) => {
                  const active =
                    selectedTag.toLowerCase() === t.tag.toLowerCase();
                  return (
                    <button
                      key={t.tag}
                      type="button"
                      onClick={() => setSelectedTag(active ? '' : t.tag)}
                      className={`v13-jelly inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2 text-[11px] font-medium sm:h-7 sm:min-h-0 ${
                        active
                          ? 'bg-mint-accent/18 text-mint-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                          : 'v13-tonal-chip'
                      }`}
                    >
                      <span>#{t.tag}</span>
                      <span className="font-mono text-[10px] tabular-nums opacity-75">
                        {t.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Results Summary Grid */}
          {loading ? (
            <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="tactile-card h-20 animate-pulse rounded-2xl"
                />
              ))}
            </div>
          ) : items.length === 0 ? (
            <V12EmptyStateCard
              iconSrc={V12_ASSETS.iconVaultBox}
              tone="indigo"
              title={
                !configured
                  ? '云端档案库暂未连接'
                  : debouncedQuery ||
                      pillarFilter !== 'all' ||
                      selectedTag ||
                      selectedDate
                    ? '当前筛选条件下暂无匹配卡片'
                    : '复利档案库还是空的'
              }
              description={
                !configured
                  ? '连接云端数据服务后，所有结账卡片与随手记将自动沉淀于此。'
                  : debouncedQuery ||
                      pillarFilter !== 'all' ||
                      selectedTag ||
                      selectedDate
                    ? '尝试清空搜索词、放宽时间范围，或开启「含微打卡」。'
                    : '完成一次 3 秒直记或 AI 深度结账，知识资产即刻沉淀入库。'
              }
              actions={
                <>
                  {(debouncedQuery ||
                    pillarFilter !== 'all' ||
                    selectedTag ||
                    selectedDate) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput('');
                        setDebouncedQuery('');
                        setPillarFilter('all');
                        setSelectedTag('');
                        handleClearDateFilter();
                      }}
                      className="btn-secondary min-h-[40px] px-4 text-xs font-semibold sm:h-9 sm:min-h-0"
                    >
                      重置全部筛选
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onOpenCheckout('thinking', undefined, 'quick_loot')
                    }
                    className="btn-mango inline-flex min-h-[40px] items-center gap-1.5 px-4 text-xs font-extrabold sm:h-9 sm:min-h-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>立即记第一条</span>
                  </button>
                </>
              }
            />
          ) : (
            <>
              <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                {items.map((item) => renderSummaryCard(item))}
              </div>

              {hasMore && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() =>
                      void fetchVault({ append: true, force: true })
                    }
                    className="btn-secondary inline-flex min-h-[40px] items-center gap-2 px-5 text-xs font-bold sm:h-9 sm:min-h-0"
                  >
                    {loadingMore && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    <span>
                      加载更多（{items.length}/{totalCount}）
                    </span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        <div
          role="tabpanel"
          id="vault-view-panel-archive"
          aria-labelledby="vault-view-tab-archive"
          hidden
        />
      )}

      {/* ================================================================== */}
      {/* TAB 3: 周复盘 ('weekly' — WeeklyReviewView Preserved)               */}
      {/* ================================================================== */}
      {viewMode === 'weekly' ? (
        <div
          role="tabpanel"
          id="vault-view-panel-weekly"
          aria-labelledby="vault-view-tab-weekly"
        >
          <WeeklyReviewView
            refreshSignal={weeklyRefreshSignal}
            onStartFocus={onStartFocus}
            onOpenCheckout={onOpenCheckout}
            onUnauthorized={onUnauthorized}
            onToast={onToast}
          />
        </div>
      ) : (
        <div
          role="tabpanel"
          id="vault-view-panel-weekly"
          aria-labelledby="vault-view-tab-weekly"
          hidden
        />
      )}

      {/* Card Detail / Edit / Delete Modal */}
      <VaultCardModal
        item={activeItem}
        configured={configured}
        onClose={() => setActiveItem(null)}
        onUpdated={handleItemUpdated}
        onDeleted={handleItemDeleted}
        onEnqueued={handleItemEnqueued}
        onRated={handleItemRated}
        onOpenFitnessTab={onOpenFitnessTab}
        onUnauthorized={() => onUnauthorized?.()}
        onToast={onToast}
      />
    </div>
  );
}
