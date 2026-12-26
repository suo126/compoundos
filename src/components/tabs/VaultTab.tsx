'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Brain,
  Calendar,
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
import { VaultCardModal } from '@/components/vault/VaultCardModal';
import { WeeklyReviewView } from '@/components/vault/WeeklyReviewView';

type VaultViewMode = 'archive' | 'weekly';
type VaultRange = '7d' | '30d' | '90d' | 'all';

interface VaultTabProps extends TabCommonProps {
  initialView?: VaultViewMode;
  initialDate?: string | null;
  searchFocusSeq?: number;
  onClearInitialDate?: () => void;
  onViewChange?: (view: 'archive' | 'weekly') => void;
  onReviewsMutated?: () => void;
  onOpenFitnessTab?: () => void;
  onUnauthorized?: () => void;
}

const RANGE_OPTIONS: ReadonlyArray<{ id: VaultRange; label: string }> = [
  { id: '7d', label: '近 7 天' },
  { id: '30d', label: '近 30 天' },
  { id: '90d', label: '近 90 天' },
  { id: 'all', label: '全部' },
];

const PAGE_SIZE = 40;

export function VaultTab({
  onRefresh,
  onStartFocus,
  onOpenCheckout,
  onToast,
  initialView = 'archive',
  initialDate = null,
  searchFocusSeq = 0,
  onClearInitialDate,
  onViewChange,
  onReviewsMutated,
  onOpenFitnessTab,
  onUnauthorized,
}: VaultTabProps) {
  const [viewMode, setViewMode] = useState<VaultViewMode>(initialView);
  const [selectedDate, setSelectedDate] = useState<string | null>(initialDate);
  const [range, setRange] = useState<VaultRange>('90d');
  const [pillarFilter, setPillarFilter] = useState<'all' | Pillar>('all');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [includeMicro, setIncludeMicro] = useState<boolean>(Boolean(initialDate));
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [showAllTags, setShowAllTags] = useState(false);

  const [items, setItems] = useState<VaultItem[]>([]);
  const [totalCount, setTotalCount] = useState(0);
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

  // Focus search bar when opened via ⌘J (component is keyed by AppShell navSeq)
  useEffect(() => {
    if (searchFocusSeq === 0) return;
    const id = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(id);
  }, [searchFocusSeq]);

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
    [debouncedQuery, includeMicro, pillarFilter, range, selectedDate, selectedTag],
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
      const res = await fetchCachedJson<GetVaultResponse | ApiErrorResponse>(url, {
        staleMs: 25_000,
        force: force || append,
      });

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
    if (viewMode !== 'archive') return;
    let cancelled = false;
    const reqId = ++requestSeqRef.current;
    const url = buildVaultUrl(0);

    async function run() {
      const res = await fetchCachedJson<GetVaultResponse | ApiErrorResponse>(url, {
        staleMs: 25_000,
        force: false,
      });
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
    if (viewMode === 'archive') {
      void fetchVault({ append: false, force: true });
    } else {
      setWeeklyRefreshSignal((n) => n + 1);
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
    // Refetch page 0 so pillarCounts, topTags, and active pillar filter stay accurate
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
    invalidateApiCache(['/api/vault', API_CACHE_KEYS.reviews]);
    onReviewsMutated?.();
  };

  const visibleTags = showAllTags ? topTags : topTags.slice(0, 8);
  const allPillarCount = ALL_PILLARS.reduce(
    (sum, p) => sum + (pillarCounts?.[p] ?? 0),
    0,
  );
  const totalDaySessionMinutes = daySessions.reduce(
    (sum, s) => sum + (Number(s.duration_minutes) || 0),
    0,
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[22px] font-bold leading-tight tracking-[-0.025em] text-[#f7f8fc] sm:text-[26px]">
              复利资产库 & 周复盘
            </h1>
            {viewMode === 'archive' && (
              <span className="rounded-lg border border-white/[0.08] bg-[#1d202e] px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#c4cbe0]">
                {totalCount} 条
              </span>
            )}
          </div>
          <p className="mt-1 text-balance text-xs text-[#98a2be]">
            跨支柱全文检索 · 热力图回放 · 本地 SRS · 周度环比
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenCheckout('thinking', undefined, 'quick_loot')}
            className="btn-primary inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 px-3.5 text-xs font-extrabold text-white sm:flex-none sm:min-h-0 sm:h-9"
          >
            <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
            <span>记一条卡片</span>
          </button>

          <button
            type="button"
            onClick={handleManualRefresh}
            aria-label="刷新复利资产库"
            title="刷新数据"
            className="btn-secondary inline-flex min-h-[40px] w-10 shrink-0 items-center justify-center rounded-xl text-[#c4cbe0] hover:text-[#f7f8fc] sm:min-h-0 sm:h-9 sm:w-9"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* 2-View Segmented Toggle */}
      <div
        role="tablist"
        aria-label="复利库视图切换"
        className="tactile-well grid w-full grid-cols-2 gap-1 rounded-xl p-1 sm:inline-grid sm:w-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'archive'}
          onClick={() => {
            setViewMode('archive');
            onViewChange?.('archive');
          }}
          className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-bold transition sm:min-h-0 sm:h-8 ${
            viewMode === 'archive'
              ? 'border border-white/[0.1] bg-[#252a3d] text-[#f7f8fc] shadow-sm'
              : 'text-[#98a2be] hover:text-[#f7f8fc]'
          }`}
        >
          <Library className="h-3.5 w-3.5 text-[#ffb627]" />
          <span>复利档案库</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'weekly'}
          onClick={() => {
            setViewMode('weekly');
            onViewChange?.('weekly');
          }}
          className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-bold transition sm:min-h-0 sm:h-8 ${
            viewMode === 'weekly'
              ? 'border border-white/[0.1] bg-[#252a3d] text-[#f7f8fc] shadow-sm'
              : 'text-[#98a2be] hover:text-[#f7f8fc]'
          }`}
        >
          <TrendingUp className="h-3.5 w-3.5 text-[#2dd4a8]" />
          <span>周复盘透视</span>
        </button>
      </div>

      {viewMode === 'weekly' ? (
        <WeeklyReviewView
          refreshSignal={weeklyRefreshSignal}
          onStartFocus={onStartFocus}
          onOpenCheckout={onOpenCheckout}
          onUnauthorized={onUnauthorized}
          onToast={onToast}
        />
      ) : (
        <div className="space-y-4">
          {/* Date Drill-Down Banner */}
          {selectedDate && (
            <section className="tactile-card rounded-2xl border-[#ffb627]/35 px-4 py-3.5">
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
                  className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-3 text-xs font-semibold sm:min-h-0 sm:h-8"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>查看全部日期</span>
                </button>
              </div>

              {daySessions.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-white/[0.07] pt-2.5">
                  {daySessions.map((s) => {
                    const pMeta = PILLAR_META[s.pillar] ?? PILLAR_META.thinking;
                    return (
                      <span
                        key={s.id}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 font-mono text-[11px] ${pMeta.accentBgSoft} ${pMeta.accentBorder} ${pMeta.accentText}`}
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

          {/* Filter & Search Bar */}
          <section className="tactile-card space-y-3 rounded-2xl p-3.5 sm:p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98a2be]" />
                  <input
                    ref={searchInputRef}
                    type="search"
                    value={searchInput}
                    maxLength={120}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="搜索标题、结论、笔记、标签或书名… (⌘J)"
                    aria-label="搜索复利档案"
                    className="input-obsidian min-h-[44px] w-full rounded-xl pl-9 pr-9 text-sm sm:min-h-[40px] sm:text-xs"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => setSearchInput('')}
                      aria-label="清空搜索词"
                      className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[#98a2be] hover:bg-white/[0.06] hover:text-[#f7f8fc] sm:h-7 sm:w-7"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {selectedDate && (
                  <button
                    type="button"
                    aria-pressed={includeMicro}
                    onClick={() => setIncludeMicro((v) => !v)}
                    className={`inline-flex min-h-[44px] shrink-0 items-center whitespace-nowrap rounded-xl border px-3 text-[11px] font-semibold transition sm:min-h-0 sm:h-10 ${
                      includeMicro
                        ? 'border-[#ffb627]/40 bg-[#ffb627]/15 text-[#ffd275]'
                        : 'border-white/[0.08] bg-[#131621] text-[#98a2be] hover:text-[#f7f8fc]'
                    }`}
                  >
                    含微打卡
                  </button>
                )}
              </div>

              {!selectedDate && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="tactile-well flex items-center gap-0.5 rounded-xl p-1">
                    {RANGE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setRange(opt.id)}
                        className={`min-h-[40px] rounded-lg px-2.5 text-[11px] font-semibold transition sm:min-h-0 sm:h-7 sm:px-2 ${
                          range === opt.id
                            ? 'bg-[#252a3d] text-[#f7f8fc]'
                            : 'text-[#98a2be] hover:text-[#f7f8fc]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    aria-pressed={includeMicro}
                    onClick={() => setIncludeMicro((v) => !v)}
                    className={`inline-flex min-h-[40px] items-center rounded-xl border px-3 text-[11px] font-semibold transition sm:min-h-0 sm:h-9 ${
                      includeMicro
                        ? 'border-[#ffb627]/40 bg-[#ffb627]/15 text-[#ffd275]'
                        : 'border-white/[0.08] bg-[#131621] text-[#98a2be] hover:text-[#f7f8fc]'
                    }`}
                  >
                    含微打卡
                  </button>
                </div>
              )}
            </div>

            {/* Pillar Filter Chips (flex-wrap so zero horizontal clip at 375px) */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setPillarFilter('all')}
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition sm:min-h-0 sm:h-8 sm:px-2.5 sm:text-[11.5px] ${
                  pillarFilter === 'all'
                    ? 'border-[#ffb627]/45 bg-[#ffb627]/16 text-[#ffd275]'
                    : 'border-white/[0.08] bg-[#131621] text-[#c4cbe0] hover:border-white/[0.15]'
                }`}
              >
                <span>全部</span>
                <span className="font-mono text-[10.5px] opacity-80">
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
                    className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition sm:min-h-0 sm:h-8 sm:px-2.5 sm:text-[11.5px] ${
                      active
                        ? `${pMeta.accentBorder} ${pMeta.accentBgSoft} text-[#f7f8fc]`
                        : 'border-white/[0.08] bg-[#131621] text-[#c4cbe0] hover:border-white/[0.15]'
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${pMeta.dotColor}`} />
                    <span>{pMeta.shortLabel}</span>
                    <span className="font-mono text-[10.5px] opacity-80">
                      {pillarCounts[p] ?? 0}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Top Tags Strip */}
            {topTags.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2.5">
                <Tag className="mr-0.5 h-3.5 w-3.5 shrink-0 text-[#98a2be]" />
                {visibleTags.map((t) => {
                  const active = selectedTag.toLowerCase() === t.tag.toLowerCase();
                  return (
                    <button
                      key={t.tag}
                      type="button"
                      onClick={() => setSelectedTag(active ? '' : t.tag)}
                      className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium transition sm:min-h-0 sm:h-7 ${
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
                {topTags.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setShowAllTags((v) => !v)}
                    className="btn-tertiary min-h-[40px] px-2 text-[11px] sm:min-h-0 sm:h-7"
                  >
                    {showAllTags ? '收起标签' : `+${topTags.length - 8} 更多`}
                  </button>
                )}
              </div>
            )}
          </section>

          {warning && (
            <div className="rounded-xl border border-[#ffb627]/30 bg-[#ffb627]/10 px-3.5 py-2.5 text-xs text-[#ffd275]">
              {warning}
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-[#ff5c5c]/35 bg-[#ff5c5c]/12 px-3.5 py-2.5 text-xs text-[#ffb0b0]"
            >
              {errorMsg}
            </div>
          )}

          {/* Results Grid */}
          {loading ? (
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="tactile-card h-32 animate-pulse rounded-2xl" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <div className="tactile-card flex flex-col items-center justify-center rounded-2xl px-5 py-10 text-center">
              <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[#ffb627]/28 bg-[#ffb627]/12 text-[#ffb627]">
                <Sparkles className="h-5 w-5" />
              </div>
              <h2 className="text-sm font-bold text-[#f7f8fc]">
                {!configured
                  ? '尚未接入云端数据库'
                  : debouncedQuery || pillarFilter !== 'all' || selectedTag || selectedDate
                    ? '当前筛选条件下暂无匹配卡片'
                    : '复利档案库还是空的'}
              </h2>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#98a2be]">
                {!configured
                  ? '配置 Supabase 环境变量后，所有结账卡片与随手记将自动沉淀于此，并默认次日进入本地 SRS 盲盒抽检。'
                  : debouncedQuery || pillarFilter !== 'all' || selectedTag || selectedDate
                    ? '尝试清空搜索词、放宽时间范围，或开启「含微打卡」查看全部记录。'
                    : '完成一次 3 秒直记或 Gemini 深度结账，你的知识资产就会自动按遗忘曲线排期。'}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {(debouncedQuery || pillarFilter !== 'all' || selectedTag || selectedDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setDebouncedQuery('');
                      setPillarFilter('all');
                      setSelectedTag('');
                      handleClearDateFilter();
                    }}
                    className="btn-secondary min-h-[40px] px-4 text-xs font-semibold sm:min-h-0 sm:h-9"
                  >
                    重置全部筛选
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenCheckout('thinking', undefined, 'quick_loot')}
                  className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-4 text-xs font-semibold sm:min-h-0 sm:h-9"
                >
                  <Plus className="h-3.5 w-3.5 text-[#ffb627]" />
                  <span>立即记第一条</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
                {items.map((item) => {
                  const pMeta = PILLAR_META[item.pillar] ?? PILLAR_META.thinking;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveItem(item)}
                      className="tactile-card group flex min-w-0 flex-col justify-between rounded-2xl p-4 text-left transition hover:border-white/[0.18]"
                    >
                      <div className="w-full min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="line-clamp-1 min-w-0 flex-1 text-[14px] font-bold text-[#f7f8fc] group-hover:text-[#ffd275]">
                            {item.title}
                          </h3>
                          <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums text-[#ffc44d]">
                            +{item.xp_earned}
                          </span>
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-semibold ${pMeta.accentBgSoft} ${pMeta.accentBorder} ${pMeta.accentText}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${pMeta.dotColor}`} />
                            {pMeta.shortLabel}
                          </span>
                          <span className="font-mono text-[#98a2be]">
                            {item.log_date}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-semibold ${
                              item.srs.is_due
                                ? 'border-[#ff5c5c]/35 bg-[#ff5c5c]/14 text-[#ff9999]'
                                : item.srs.eligible
                                  ? 'border-[#2dd4a8]/25 bg-[#2dd4a8]/10 text-[#3de0b6]'
                                  : 'border-white/[0.08] bg-[#131621] text-[#98a2be]'
                            }`}
                          >
                            <Brain className="h-2.5 w-2.5" />
                            {item.srs.is_due
                              ? '待复习'
                              : item.srs.eligible
                                ? getReviewStageLabel(item.srs.stage)
                                : '微打卡'}
                          </span>
                        </div>

                        <p className="mt-2.5 line-clamp-2 break-words text-xs leading-relaxed text-[#c4cbe0]">
                          {item.loot_summary}
                        </p>
                      </div>

                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                        <div className="flex min-w-0 flex-wrap gap-1">
                          {item.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="max-w-[110px] truncate rounded bg-[#131621] px-1.5 py-0.5 text-[10.5px] text-[#98a2be]"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                        <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-[#98a2be] group-hover:text-[#f7f8fc]">
                          <span>详情</span>
                          <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {hasMore && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void fetchVault({ append: true, force: true })}
                    className="btn-secondary inline-flex min-h-[44px] items-center gap-2 px-5 text-xs font-bold sm:min-h-0 sm:h-9"
                  >
                    {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>加载更多（{items.length}/{totalCount}）</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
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
