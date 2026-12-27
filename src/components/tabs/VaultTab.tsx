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
  type Pillar,
  type TabCommonProps,
  type VaultItem,
  type VaultTagCount,
} from '@/types/compound';
import {
  API_CACHE_KEYS,
  fetchCachedJson,
  invalidateApiCache,
} from '@/lib/client-cache';
import { PILLAR_META, getReviewStageLabel } from '@/components/ui-meta';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { SubViewQuickDock } from '@/components/ui/SubViewQuickDock';
import { VaultCardModal } from '@/components/vault/VaultCardModal';
import { WeeklyReviewView } from '@/components/vault/WeeklyReviewView';
import { useRememberedSubTab } from '@/lib/use-subtab';
import type { VaultSubTab } from '@/lib/subtab-memory';
import { computeVaultWeeklyBadge } from '@/lib/v10-discoverability';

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

  const dueItems = useMemo(
    () => items.filter((item) => item.srs.is_due),
    [items],
  );
  const displayDueCount = Math.max(dueCount, dueItems.length);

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

  function renderSummaryCard(item: VaultItem) {
    const pMeta = PILLAR_META[item.pillar] ?? PILLAR_META.thinking;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setActiveItem(item)}
        className="tactile-card group flex min-w-0 flex-col justify-between gap-2 rounded-2xl p-3.5 text-left transition hover:border-white/[0.18]"
      >
        <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 sm:flex-nowrap">
          <span
            className={`order-1 inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${pMeta.accentBgSoft} ${pMeta.accentBorder} ${pMeta.accentText}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${pMeta.dotColor}`} />
            {pMeta.shortLabel}
          </span>

          <h3 className="order-3 line-clamp-2 w-full break-words text-[13.5px] font-bold leading-snug text-[#f7f8fc] group-hover:text-[#ffd275] sm:order-2 sm:w-auto sm:min-w-0 sm:flex-1 sm:truncate sm:leading-normal">
            {item.title}
          </h3>

          <div className="order-2 flex shrink-0 items-center gap-1.5 sm:order-3">
            <span className="font-mono text-[10.5px] tabular-nums text-[#98a2be]">
              {item.log_date}
            </span>
            {item.srs.is_due ? (
              <span className="rounded-md border border-[#ff5c5c]/35 bg-[#ff5c5c]/14 px-1.5 py-0.5 text-[10px] font-bold text-[#ff9999]">
                到期
              </span>
            ) : item.srs.eligible ? (
              <span className="rounded-md border border-[#2dd4a8]/25 bg-[#2dd4a8]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#3de0b6]">
                {getReviewStageLabel(item.srs.stage)}
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex w-full min-w-0 items-center justify-between gap-2">
          <p className="line-clamp-1 min-w-0 flex-1 text-xs text-[#aeb6cc]">
            {item.loot_summary}
          </p>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#98a2be] transition group-hover:translate-x-0.5 group-hover:text-[#f7f8fc]" />
        </div>
      </button>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* V9 1-Line Compact Header */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#ffb627]/35 bg-[#ffb627]/14 text-[#ffb627] lg:flex">
            <Library className="h-4 w-4" />
          </span>
          <h1 className="sr-only text-lg font-extrabold tracking-[-0.025em] text-[#f7f8fc] lg:not-sr-only">
            复利资产库
          </h1>
          <span className="rounded-lg border border-white/[0.08] bg-[#1d202e] px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-[#c4cbe0]">
            {viewMode === 'due' ? `${allPillarCount || totalCount} 条` : `${totalCount} 条`}
          </span>
          {displayDueCount > 0 && (
            <span className="rounded-lg border border-[#ff5c5c]/32 bg-[#ff5c5c]/14 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#ff9999]">
              {displayDueCount} 待复习
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenCheckout('thinking', undefined, 'quick_loot')}
            className="btn-primary inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-extrabold text-white sm:h-9 sm:min-h-[36px]"
          >
            <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
            <span>记一条卡片</span>
          </button>

          <button
            type="button"
            onClick={handleManualRefresh}
            aria-label="刷新复利资产库"
            title="刷新数据"
            className="btn-secondary inline-flex min-h-[40px] w-10 shrink-0 items-center justify-center rounded-xl text-[#c4cbe0] hover:text-[#f7f8fc] sm:h-9 sm:min-h-[36px] sm:w-9"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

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
            badge:
              (viewMode === 'due' ? allPillarCount : totalCount) > 0
                ? viewMode === 'due'
                  ? allPillarCount
                  : totalCount
                : null,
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

      {warning && viewMode !== 'weekly' && (
        <div className="rounded-xl border border-[#ffb627]/30 bg-[#ffb627]/10 px-3.5 py-2 text-xs text-[#ffd275]">
          {warning}
        </div>
      )}

      {errorMsg && viewMode !== 'weekly' && (
        <div
          role="alert"
          className="rounded-xl border border-[#ff5c5c]/35 bg-[#ff5c5c]/12 px-3.5 py-2 text-xs text-[#ffb0b0]"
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
          className="space-y-3"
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
            <div className="tactile-card flex flex-col items-center justify-center rounded-2xl px-5 py-8 text-center">
              <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl border border-[#ffb627]/28 bg-[#ffb627]/12 text-[#ffb627]">
                <Sparkles className="h-5 w-5" />
              </div>
              <h2 className="text-sm font-bold text-[#f7f8fc]">
                {!configured
                  ? '尚未接入云端数据库'
                  : '今日暂无到期复习卡片'}
              </h2>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-[#98a2be]">
                {!configured
                  ? '配置 Supabase 后，结账与随手记将按本地 SRS 遗忘曲线自动推送复习卡片。'
                  : '所有到期卡片均已清空，可浏览全部档案回看旧知或新记一条知识卡片。'}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSwitchView('archive')}
                  className="btn-secondary min-h-[40px] px-4 text-xs font-semibold sm:h-9 sm:min-h-0"
                >
                  去全部档案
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
              </div>
            </div>
          ) : (
            <>
              <div className="tactile-hero-card flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 sm:px-4">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#ff5c5c]/32 bg-[#ff5c5c]/14 text-[#ff9494]">
                    <Brain className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-[#f7f8fc]">
                      今日 {displayDueCount} 张旧知到期 · 点卡片立刻自测翻面
                    </p>
                    <p className="truncate text-[11px] text-[#9fa9c6]">
                      按遗忘曲线逾期优先排序，巩固后自动推进 D+1 → D+3 → D+7 → D+14 → D+30
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveItem(dueItems[0] ?? null)}
                  className="btn-mango inline-flex min-h-[40px] shrink-0 items-center gap-1.5 px-3 text-xs font-extrabold sm:h-8 sm:min-h-0"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>开刷第 1 张</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                {dueItems.map((item) => renderSummaryCard(item))}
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
                      加载更多待复习（{dueItems.length}/{displayDueCount}）
                    </span>
                  </button>
                </div>
              )}
            </>
          )}

          {/* Compact 「本栏还有」 Quick-Jump Dock */}
          <SubViewQuickDock
            ariaLabel="复利库其他视图直达"
            items={[
              {
                id: 'vault-dock-archive',
                label: '全部档案检索',
                detail: '按支柱 / 标签 / 日期回放 (⌘J)',
                badge: allPillarCount > 0 ? `${allPillarCount}条` : '检索',
                badgeTone: allPillarCount > 0 ? 'default' : 'muted',
                icon: <Search className="h-3.5 w-3.5 text-[#4da6ff]" />,
                onClick: () => handleSwitchView('archive'),
              },
              {
                id: 'vault-dock-weekly',
                label: '14日周复盘透视',
                detail: '四支柱环比诊断与 AI 周复盘',
                badge: weeklyTabBadge.text,
                badgeTone: weeklyTabBadge.tone,
                icon: <TrendingUp className="h-3.5 w-3.5 text-[#2dd4a8]" />,
                onClick: () => handleSwitchView('weekly'),
              },
              {
                id: 'vault-dock-new',
                label: '记一条知识卡片',
                detail: '快速记账或粘贴 AI 结账 JSON',
                badge: '+XP',
                badgeTone: 'amber',
                icon: <Plus className="h-3.5 w-3.5 text-[#ffb627]" />,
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
            <section className="tactile-card rounded-2xl border-[#ffb627]/35 px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Calendar className="h-4 w-4 text-[#ffb627]" />
                  <span className="font-mono text-sm font-bold text-[#f7f8fc]">
                    正在回放 {selectedDate}
                  </span>
                  {totalDaySessionMinutes > 0 && (
                    <span className="rounded-md border border-[#2dd4a8]/30 bg-[#2dd4a8]/14 px-2 py-0.5 font-mono text-[11px] font-bold text-[#3de0b6]">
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
                <div className="mt-2 flex flex-wrap gap-1.5 border-t border-white/[0.07] pt-2">
                  {daySessions.map((s) => {
                    const pMeta = PILLAR_META[s.pillar] ?? PILLAR_META.thinking;
                    return (
                      <span
                        key={s.id}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 font-mono text-[11px] ${pMeta.accentBgSoft} ${pMeta.accentBorder} ${pMeta.accentText}`}
                      >
                        <Clock className="h-3 w-3" />
                        <span>{pMeta.shortLabel}</span>
                        <span className="font-bold">{s.duration_minutes}m</span>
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
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#98a2be]" />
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
                    className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-[#98a2be] hover:bg-white/[0.06] hover:text-[#f7f8fc]"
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
                        className={`min-h-[40px] rounded-lg px-2 text-[11px] font-semibold transition sm:h-7 sm:min-h-0 ${
                          range === opt.id
                            ? 'bg-[#252a3d] text-[#f7f8fc]'
                            : 'text-[#98a2be] hover:text-[#f7f8fc]'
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
                  className={`inline-flex min-h-[40px] items-center whitespace-nowrap rounded-xl border px-2.5 text-[11px] font-semibold transition sm:h-9 sm:min-h-0 ${
                    includeMicro
                      ? 'border-[#ffb627]/40 bg-[#ffb627]/15 text-[#ffd275]'
                      : 'border-white/[0.08] bg-[#131621] text-[#98a2be] hover:text-[#f7f8fc]'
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
                    <Tag className="h-3 w-3 text-[#ffb627]" />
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
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border px-2.5 text-[11.5px] font-semibold transition sm:h-8 sm:min-h-0 ${
                  pillarFilter === 'all'
                    ? 'border-[#ffb627]/45 bg-[#ffb627]/16 text-[#ffd275]'
                    : 'border-white/[0.08] bg-[#131621] text-[#c4cbe0] hover:border-white/[0.15]'
                }`}
              >
                <span>全部</span>
                <span className="font-mono text-[10px] opacity-80">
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
                    className={`inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border px-2.5 text-[11.5px] font-semibold transition sm:h-8 sm:min-h-0 ${
                      active
                        ? `${pMeta.accentBorder} ${pMeta.accentBgSoft} text-[#f7f8fc]`
                        : 'border-white/[0.08] bg-[#131621] text-[#c4cbe0] hover:border-white/[0.15]'
                    }`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${pMeta.dotColor}`} />
                    <span>{pMeta.shortLabel}</span>
                    <span className="font-mono text-[10px] opacity-80">
                      {pillarCounts[p] ?? 0}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Collapsible Top Tags Strip */}
            {tagsExpanded && topTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2">
                {topTags.map((t) => {
                  const active =
                    selectedTag.toLowerCase() === t.tag.toLowerCase();
                  return (
                    <button
                      key={t.tag}
                      type="button"
                      onClick={() => setSelectedTag(active ? '' : t.tag)}
                      className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition sm:h-7 sm:min-h-0 ${
                        active
                          ? 'border-[#2dd4a8]/45 bg-[#2dd4a8]/16 text-[#3de0b6]'
                          : 'border-white/[0.07] bg-[#131621] text-[#c4cbe0] hover:border-white/[0.15]'
                      }`}
                    >
                      <span>#{t.tag}</span>
                      <span className="font-mono text-[10px] opacity-75">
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
            <div className="tactile-card flex flex-col items-center justify-center rounded-2xl px-5 py-8 text-center">
              <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl border border-[#ffb627]/28 bg-[#ffb627]/12 text-[#ffb627]">
                <Sparkles className="h-5 w-5" />
              </div>
              <h2 className="text-sm font-bold text-[#f7f8fc]">
                {!configured
                  ? '尚未接入云端数据库'
                  : debouncedQuery ||
                      pillarFilter !== 'all' ||
                      selectedTag ||
                      selectedDate
                    ? '当前筛选条件下暂无匹配卡片'
                    : '复利档案库还是空的'}
              </h2>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-[#98a2be]">
                {!configured
                  ? '配置 Supabase 后，所有结账卡片与随手记将自动沉淀于此。'
                  : debouncedQuery ||
                      pillarFilter !== 'all' ||
                      selectedTag ||
                      selectedDate
                    ? '尝试清空搜索词、放宽时间范围，或开启「含微打卡」。'
                    : '完成一次 3 秒直记或 AI 深度结账，知识资产即刻沉淀入库。'}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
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
                  className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-4 text-xs font-semibold sm:h-9 sm:min-h-0"
                >
                  <Plus className="h-3.5 w-3.5 text-[#ffb627]" />
                  <span>立即记第一条</span>
                </button>
              </div>
            </div>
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
        onOpenFitnessTab={onOpenFitnessTab}
        onUnauthorized={() => onUnauthorized?.()}
        onToast={onToast}
      />
    </div>
  );
}
