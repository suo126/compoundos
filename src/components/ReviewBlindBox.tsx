'use client';

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Library,
  Loader2,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import {
  API_CACHE_KEYS,
  fetchCachedJson,
  getCachedApiData,
  invalidateApiCache,
} from '@/lib/client-cache';
import type {
  ApiErrorResponse,
  GetReviewsResponse,
  PatchReviewRequest,
  PatchReviewResponse,
  ReviewAction,
  ReviewCard,
} from '@/types/compound';
import { PILLAR_META, getReviewStageLabel, isValidHttpUrl } from '@/lib/ui-meta';
import { StackedCardDeck } from './motion/StackedCardDeck';

interface ReviewBlindBoxProps {
  refreshSignal: number;
  sectionId?: string;
  highlighted?: boolean;
  /** V9 首页默认折叠为 1 行细条，点「展开」打开完整盲盒 */
  defaultCollapsed?: boolean;
  /** 当外部触发定位盲盒（如侧栏/深链）时递增，自动展开 */
  forceExpandSignal?: number;
  onReviewed: (xpEarned: number, action: ReviewAction) => Promise<void>;
  onUnauthorized: () => void;
  onOpenSettings?: () => void;
  onOpenVault?: () => void;
  onSummaryChange?: (summary: {
    dueCount: number;
    configured: boolean | null;
    notionConfigured?: boolean | null;
    notionWarning?: string | null;
    warning: string | null;
  }) => void;
  onNotify: (payload: {
    message: string;
    xp?: number;
    tone?: 'success' | 'info' | 'error';
  }) => void;
}

type ExtendedReviewsResponse = GetReviewsResponse & {
  configured?: boolean;
};

export const ReviewBlindBox = memo(function ReviewBlindBox({
  refreshSignal,
  sectionId,
  highlighted = false,
  defaultCollapsed = false,
  forceExpandSignal = 0,
  onReviewed,
  onUnauthorized,
  onOpenSettings,
  onOpenVault,
  onSummaryChange,
  onNotify,
}: ReviewBlindBoxProps) {
  const initialCached = getCachedApiData<ExtendedReviewsResponse>(
    API_CACHE_KEYS.reviews,
  );
  const initialTopCards =
    initialCached && initialCached.ok && Array.isArray(initialCached.cards)
      ? initialCached.cards.slice(0, 5)
      : [];

  const [cards, setCards] = useState<ReviewCard[]>(initialTopCards);
  const [totalInitial, setTotalInitial] = useState(initialTopCards.length);
  const [totalDueCount, setTotalDueCount] = useState<number>(
    initialCached && initialCached.ok
      ? typeof initialCached.total_due_count === 'number'
        ? initialCached.total_due_count
        : typeof initialCached.due_count === 'number'
          ? initialCached.due_count
          : initialTopCards.length
      : initialTopCards.length,
  );
  const [reviewedCount, setReviewedCount] = useState(0);
  const [loading, setLoading] = useState(!initialCached);
  const [configured, setConfigured] = useState<boolean>(
    initialCached ? initialCached.configured !== false : true,
  );
  const [notionConfigured, setNotionConfigured] = useState<boolean>(
    initialCached
      ? typeof initialCached.notion_configured === 'boolean'
        ? initialCached.notion_configured
        : initialCached.configured !== false
      : false,
  );
  const [notionWarning, setNotionWarning] = useState<string | null>(
    initialCached?.notion_warning ?? null,
  );
  const [localPoolCount, setLocalPoolCount] = useState<number>(
    initialCached?.local_pool_count ?? 0,
  );
  const [upcoming3dCount, setUpcoming3dCount] = useState<number>(
    initialCached?.upcoming_3d_count ?? 0,
  );
  const [warning, setWarning] = useState<string | null>(
    initialCached?.warning ?? null,
  );
  const [flipped, setFlipped] = useState(false);
  const [expandedOverride, setExpandedOverride] = useState<{
    open: boolean;
    forSignal: number;
  } | null>(null);
  const [submittingAction, setSubmittingAction] = useState<ReviewAction | null>(
    null,
  );
  const [slidingOut, setSlidingOut] = useState<'left' | 'right' | null>(null);
  const lastSignalRef = useRef(refreshSignal);
  const mountedRef = useRef(true);

  const expanded =
    expandedOverride && expandedOverride.forSignal === forceExpandSignal
      ? expandedOverride.open
      : forceExpandSignal > 0
        ? true
        : !defaultCollapsed;

  const setExpanded = useCallback(
    (open: boolean) => {
      setExpandedOverride({ open, forSignal: forceExpandSignal });
    },
    [forceExpandSignal],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchReviewsData = useCallback(
    async (force = false) => {
      try {
        const res = await fetchCachedJson<
          ExtendedReviewsResponse | ApiErrorResponse
        >(API_CACHE_KEYS.reviews, { staleMs: 120_000, force });
        if (res.status === 401) {
          onUnauthorized();
          return;
        }
        const data = res.data;

        if (!res.ok || !data || !data.ok) {
          const errMsg =
            data && !data.ok && data.error
              ? data.error
              : '未能加载复习队列';
          setCards([]);
          setWarning(errMsg);
          onSummaryChange?.({
            dueCount: 0,
            configured: null,
            warning: errMsg,
          });
          return;
        }

        const topCards = Array.isArray(data.cards) ? data.cards.slice(0, 5) : [];
        const resolvedDueCount =
          typeof data.total_due_count === 'number'
            ? data.total_due_count
            : typeof data.due_count === 'number'
              ? data.due_count
              : topCards.length;
        const nextConfigured = data.configured !== false;
        const nextNotionConfigured =
          typeof data.notion_configured === 'boolean'
            ? data.notion_configured
            : nextConfigured;
        const nextNotionWarning = data.notion_warning ?? null;
        const nextWarning = data.warning ?? null;
        setCards(topCards);
        setTotalInitial(topCards.length);
        setTotalDueCount(resolvedDueCount);
        setReviewedCount(0);
        setConfigured(nextConfigured);
        setNotionConfigured(nextNotionConfigured);
        setNotionWarning(nextNotionWarning);
        setLocalPoolCount(data.local_pool_count ?? 0);
        setUpcoming3dCount(data.upcoming_3d_count ?? 0);
        setWarning(nextWarning);
        setFlipped(false);
        onSummaryChange?.({
          dueCount: resolvedDueCount,
          configured: nextConfigured,
          notionConfigured: nextNotionConfigured,
          notionWarning: nextNotionWarning,
          warning: nextWarning,
        });
      } catch {
        const errMsg = '网络异常，暂无法获取盲盒';
        setWarning(errMsg);
        onSummaryChange?.({
          dueCount: 0,
          configured: null,
          warning: errMsg,
        });
      } finally {
        setLoading(false);
      }
    },
    [onSummaryChange, onUnauthorized],
  );

  const handleRefresh = useCallback(async () => {
    setLoading(true);
    await fetchReviewsData(true);
  }, [fetchReviewsData]);

  useEffect(() => {
    let cancelled = false;
    const force = refreshSignal !== lastSignalRef.current;
    lastSignalRef.current = refreshSignal;

    async function run() {
      try {
        const res = await fetchCachedJson<
          ExtendedReviewsResponse | ApiErrorResponse
        >(API_CACHE_KEYS.reviews, { staleMs: 120_000, force });
        if (cancelled) return;
        if (res.status === 401) {
          onUnauthorized();
          setLoading(false);
          return;
        }
        const data = res.data;

        if (!res.ok || !data || !data.ok) {
          const errMsg =
            data && !data.ok && data.error
              ? data.error
              : '未能加载复习队列';
          setCards([]);
          setWarning(errMsg);
          onSummaryChange?.({
            dueCount: 0,
            configured: null,
            warning: errMsg,
          });
          return;
        }

        const topCards = Array.isArray(data.cards) ? data.cards.slice(0, 5) : [];
        const resolvedDueCount =
          typeof data.total_due_count === 'number'
            ? data.total_due_count
            : typeof data.due_count === 'number'
              ? data.due_count
              : topCards.length;
        const nextConfigured = data.configured !== false;
        const nextNotionConfigured =
          typeof data.notion_configured === 'boolean'
            ? data.notion_configured
            : nextConfigured;
        const nextNotionWarning = data.notion_warning ?? null;
        const nextWarning = data.warning ?? null;
        setCards(topCards);
        setTotalInitial(topCards.length);
        setTotalDueCount(resolvedDueCount);
        setReviewedCount(0);
        setConfigured(nextConfigured);
        setNotionConfigured(nextNotionConfigured);
        setNotionWarning(nextNotionWarning);
        setLocalPoolCount(data.local_pool_count ?? 0);
        setUpcoming3dCount(data.upcoming_3d_count ?? 0);
        setWarning(nextWarning);
        setFlipped(false);
        onSummaryChange?.({
          dueCount: resolvedDueCount,
          configured: nextConfigured,
          notionConfigured: nextNotionConfigured,
          notionWarning: nextNotionWarning,
          warning: nextWarning,
        });
      } catch {
        if (!cancelled) {
          const errMsg = '网络异常，暂无法获取盲盒';
          setWarning(errMsg);
          onSummaryChange?.({
            dueCount: 0,
            configured: null,
            warning: errMsg,
          });
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
  }, [onSummaryChange, onUnauthorized, refreshSignal]);

  const currentCard = cards[0] ?? null;

  async function handleAction(action: ReviewAction) {
    if (!currentCard || submittingAction) return;
    setSubmittingAction(action);

    try {
      const body: PatchReviewRequest = {
        card_id: currentCard.id,
        action,
        source: currentCard.source,
        current_stage: currentCard.review_stage,
      };

      const res = await fetch('/api/reviews', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (res.status === 401) {
        onUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | PatchReviewResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onNotify({
          message:
            data && !data.ok && data.error
              ? data.error
              : '复习状态回写失败，请重试',
          tone: 'error',
        });
        return;
      }

      setSlidingOut(action === 'remembered' ? 'right' : 'left');
      await new Promise((resolve) => window.setTimeout(resolve, 180));
      if (!mountedRef.current) return;

      const remainingCount = Math.max(0, totalDueCount - 1);
      invalidateApiCache([
        API_CACHE_KEYS.reviews,
        API_CACHE_KEYS.dashboard,
        API_CACHE_KEYS.weeklyInsights,
        '/api/vault',
      ]);
      setCards((prev) => prev.slice(1));
      setTotalDueCount(remainingCount);
      setReviewedCount((c) => c + 1);
      setFlipped(false);
      setSlidingOut(null);
      onSummaryChange?.({
        dueCount: remainingCount,
        configured,
        notionConfigured,
        notionWarning,
        warning,
      });

      await onReviewed(data.xp_earned, action);
    } catch {
      onNotify({ message: '网络异常，复习结果未提交', tone: 'error' });
    } finally {
      setSubmittingAction(null);
    }
  }

  const handleActionRef = useRef(handleAction);
  handleActionRef.current = handleAction;

  // Desktop keyboard shortcuts: Space flip, 1 forgot, 2 remembered
  useEffect(() => {
    if (!expanded || !currentCard || loading || submittingAction !== null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target.isContentEditable ||
          target.closest('[role="dialog"]')
        ) {
          return;
        }
      }
      if (document.querySelector('[role="dialog"]')) return;

      if (e.code === 'Space' && !flipped) {
        if (
          target &&
          target.closest('button, a, [role="button"], [role="link"]')
        ) {
          return;
        }
        e.preventDefault();
        setFlipped(true);
      } else if (flipped && e.key === '1') {
        e.preventDefault();
        void handleActionRef.current('forgot');
      } else if (flipped && e.key === '2') {
        e.preventDefault();
        void handleActionRef.current('remembered');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentCard, expanded, flipped, loading, submittingAction]);

  const slotTotal = Math.max(totalInitial, reviewedCount + cards.length);
  const currentStep = Math.min(reviewedCount + 1, Math.max(1, slotTotal));
  const isUnconfiguredBoth = !configured;

  // ==========================================================================
  // Collapsed 1-Line Tactile Ribbon when Loading, Unconfigured, or Empty
  // ==========================================================================
  if (loading) {
    return (
      <section
        id={sectionId}
        aria-label="3 分钟旧知盲盒"
        className={`tactile-card scroll-mt-6 flex items-center justify-between gap-3 rounded-2xl px-4 py-3 transition-shadow ${
          highlighted ? 'ring-2 ring-amber-accent/55' : ''
        }`}
      >
        <div className="flex items-center gap-2.5 text-xs text-ink-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-ink" />
          <span>正在检查到期旧知卡片…</span>
        </div>
      </section>
    );
  }

  if (!currentCard) {
    return (
      <section
        id={sectionId}
        aria-label="3 分钟旧知盲盒"
        className={`tactile-card scroll-mt-6 flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2 transition-shadow sm:gap-3 sm:px-4 ${
          highlighted ? 'ring-2 ring-amber-accent/55' : ''
        }`}
      >
        <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-accent/25 bg-amber-accent/12 text-amber-ink">
            <Brain className="h-3.5 w-3.5" />
          </span>
          <span className="shrink-0 text-xs font-semibold text-ink">
            旧知盲盒
          </span>
          <span className="truncate text-xs text-ink-muted">
            {reviewedCount > 0 ? (
              <span className="font-medium tabular-nums text-mint-ink">
                今日已完成 {reviewedCount} 张旧知复习
              </span>
            ) : isUnconfiguredBoth ? (
              <span className="hidden sm:inline">
                接入 Supabase 或 Notion 后自动按遗忘曲线推送回忆卡
              </span>
            ) : localPoolCount > 0 ? (
              `已排期 ${localPoolCount} 张 · ${
                upcoming3dCount > 0
                  ? `3 日内到期 ${upcoming3dCount} 张`
                  : '今日暂无到期'
              }`
            ) : warning ? (
              warning
            ) : (
              '今日暂无到期复习卡片'
            )}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {onOpenVault && (
            <button
              type="button"
              onClick={onOpenVault}
              className="btn-secondary inline-flex min-h-[40px] h-10 items-center gap-1 rounded-[10px] px-2.5 text-xs font-semibold sm:min-h-0 sm:h-8 sm:text-[11px]"
            >
              <Library className="h-3.5 w-3.5 text-amber-ink" />
              <span>复利库</span>
            </button>
          )}
          {isUnconfiguredBoth && onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-secondary inline-flex min-h-[40px] h-10 items-center rounded-[10px] px-2.5 text-xs font-semibold sm:min-h-0 sm:h-8 sm:px-2.5 sm:text-[11px]"
            >
              <span className="sm:hidden">配置</span>
              <span className="hidden sm:inline">配置指引</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleRefresh()}
            title="刷新旧知盲盒"
            aria-label="刷新旧知盲盒"
            className="btn-tertiary inline-flex min-h-[40px] min-w-[40px] h-10 items-center justify-center gap-1 rounded-[10px] px-2 text-xs sm:min-h-0 sm:min-w-0 sm:h-8 sm:px-2 sm:text-[11px]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">刷新</span>
          </button>
        </div>
      </section>
    );
  }

  // ==========================================================================
  // Collapsed 1-Line Strip when defaultCollapsed && !expanded (Even with Due Cards)
  // ==========================================================================
  if (!expanded && currentCard) {
    return (
      <section
        id={sectionId}
        aria-label="3 分钟旧知盲盒"
        className={`tactile-card scroll-mt-6 flex items-center justify-between gap-2.5 rounded-2xl px-3.5 py-2 transition-shadow ${
          highlighted ? 'ring-2 ring-amber-accent/55' : ''
        }`}
      >
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-accent/30 bg-amber-accent/14 text-amber-ink">
            <Brain className="h-3.5 w-3.5" />
          </span>
          <span className="shrink-0 text-xs font-bold text-ink">
            旧知盲盒
          </span>
          <span className="truncate font-mono text-xs font-semibold tabular-nums text-amber-ink">
            <span className="sm:hidden">{totalDueCount} 待复习</span>
            <span className="hidden sm:inline">今日 {totalDueCount} 张待复习</span>
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-expanded={false}
            className="btn-mango inline-flex min-h-[40px] items-center gap-1 rounded-[10px] px-3 text-xs font-extrabold sm:min-h-0 sm:h-8 sm:px-2.5 sm:text-[11px]"
          >
            <span>展开</span>
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
          {onOpenVault && (
            <button
              type="button"
              onClick={onOpenVault}
              className="btn-secondary inline-flex min-h-[40px] items-center gap-1 rounded-[10px] px-2.5 text-xs font-semibold sm:min-h-0 sm:h-8 sm:text-[11px]"
            >
              <Library className="h-3.5 w-3.5 text-amber-ink" />
              <span>复利库</span>
            </button>
          )}
        </div>
      </section>
    );
  }

  // ==========================================================================
  // Expanded Active Review Card (Only when Due Cards Exist)
  // ==========================================================================
  const pMeta = PILLAR_META[currentCard.pillar] ?? PILLAR_META.thinking;

  return (
    <section
      id={sectionId}
      aria-label="3 分钟旧知盲盒"
      data-v13-fold={defaultCollapsed ? 'open' : undefined}
      className={`tactile-card scroll-mt-6 rounded-2xl p-3.5 transition-shadow sm:p-4 ${
        defaultCollapsed ? 'v13-spatial-fold' : ''
      } ${highlighted ? 'ring-2 ring-amber-accent/55' : ''}`}
    >
      {/* Header */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-accent/30 bg-amber-accent/14 text-amber-ink">
            <Brain className="h-4 w-4" />
          </span>
          <h2 className="text-sm font-bold tracking-tight text-ink">
            3 分钟旧知盲盒
          </h2>
          <span className="rounded-lg border border-amber-accent/28 bg-amber-accent/14 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-amber-ink">
            {currentStep} / {slotTotal}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {defaultCollapsed && (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-expanded={true}
              className="btn-tertiary inline-flex min-h-[40px] items-center gap-1 rounded-[10px] px-2 text-xs sm:min-h-0 sm:h-8 sm:text-[11px]"
            >
              <span>收起</span>
              <ChevronUp className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={loading}
            title="刷新今日盲盒"
            aria-label="刷新今日盲盒"
            className="btn-tertiary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 rounded-[10px] px-2 text-xs sm:min-h-0 sm:min-w-0 sm:h-8 sm:text-[11px]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">刷新</span>
          </button>
        </div>
      </div>

      {/* Active Stacked Card Deck (2–3 depth layers when >=2 due cards) */}
      <StackedCardDeck
        items={cards}
        getKey={(c) => c.id}
        slidingOut={slidingOut}
        ariaLabel="旧知盲盒叠卡队列"
        renderBackPreview={(backCard) => {
          const backMeta = PILLAR_META[backCard.pillar] ?? pMeta;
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
        renderFront={(activeCard) => {
          const cardMeta = PILLAR_META[activeCard.pillar] ?? pMeta;
          return (
            <div className="tactile-well rounded-2xl p-4 shadow-[0_6px_18px_-10px_rgba(29,62,66,0.16)] dark:shadow-[0_12px_26px_-12px_rgba(0,0,0,0.62)]">
              {/* Card Title First (No Eyebrow Kicker Above Heading) */}
              <h3 className="text-[15px] font-bold leading-snug text-ink">
                {activeCard.title}
              </h3>

              {/* Meta Row Beneath Title */}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[11px]">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-medium ${cardMeta.accentBgSoft} ${cardMeta.accentBorder} ${cardMeta.accentText}`}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${cardMeta.dotColor}`} />
                    {cardMeta.shortLabel}
                  </span>
                  <span className="text-ink-muted">
                    {getReviewStageLabel(activeCard.review_stage)}
                  </span>
                  <span
                    className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                      activeCard.source === 'notion'
                        ? 'border-hairline bg-[var(--surface-tint-soft)] text-ink-2'
                        : 'border-mint-accent/30 bg-mint-accent/12 text-mint-ink'
                    }`}
                  >
                    {activeCard.source === 'notion' ? 'Notion' : '本地记忆'}
                  </span>
                </div>

                {activeCard.notion_url &&
                  isValidHttpUrl(activeCard.notion_url) &&
                  flipped && (
                    <a
                      href={activeCard.notion_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[40px] items-center gap-1 text-xs font-medium text-sky-ink transition hover:text-sky-ink sm:min-h-0 sm:text-[11px]"
                    >
                      <span>Notion 原卡</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
              </div>

              {/* Front vs Back */}
              {!flipped ? (
                <button
                  type="button"
                  onClick={() => setFlipped(true)}
                  className="v13-jelly group mt-3.5 block min-h-[44px] w-full rounded-xl bg-surface p-3.5 text-left shadow-[0_2px_10px_-4px_rgba(29,62,66,0.12),inset_0_1px_0_rgba(255,255,255,0.65)] hover:bg-surface-raised dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_8px_20px_-10px_rgba(0,0,0,0.55)]"
                >
                  <p className="text-[11px] font-semibold text-amber-ink">
                    主动回忆自测题
                  </p>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-ink">
                    {activeCard.review_question ||
                      '请用自己的话复述这张卡片最核心的机制、反例边界与适用场景。'}
                  </p>
                  <div className="mt-3 flex items-center justify-end gap-1.5 text-xs font-medium text-ink-2 transition group-hover:text-amber-ink">
                    <kbd className="hidden rounded bg-[var(--v13-tonal-bg)] px-1.5 py-0.5 font-mono text-[10px] text-ink-muted sm:inline">
                      Space
                    </kbd>
                    <span>点击翻面核对答案</span>
                    <RotateCcw className="h-3.5 w-3.5" />
                  </div>
                </button>
              ) : (
                <div className="mt-3.5 space-y-3">
                  {/* Takeaways */}
                  <div className="rounded-xl bg-surface p-3.5 shadow-[0_2px_10px_-4px_rgba(29,62,66,0.1)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold tabular-nums text-amber-ink">
                        核心结论（{activeCard.takeaways.length} 条）
                      </span>
                      <button
                        type="button"
                        onClick={() => setFlipped(false)}
                        className="inline-flex min-h-[40px] items-center rounded-lg px-2 text-xs font-medium text-ink-2 transition hover:text-ink sm:min-h-0 sm:px-1.5 sm:text-[11px]"
                      >
                        翻回题目
                      </button>
                    </div>
                    {activeCard.takeaways.length > 0 ? (
                      <ul className="space-y-1.5">
                        {activeCard.takeaways.slice(0, 5).map((point, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2 text-[13px] leading-relaxed text-ink"
                          >
                            <span className="mt-0.5 font-mono text-xs font-semibold tabular-nums text-ink-muted">
                              {idx + 1}.
                            </span>
                            <span>{point}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs text-ink-2">
                        {activeCard.loot_summary}
                      </p>
                    )}
                  </div>

                  {/* Action Scenario */}
                  {activeCard.action_scenario && (
                    <div className="rounded-xl bg-surface p-3 shadow-[0_2px_10px_-4px_rgba(29,62,66,0.08)]">
                      <p className="text-[11px] font-semibold text-ink-muted">
                        迁移场景
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-ink">
                        {activeCard.action_scenario}
                      </p>
                    </div>
                  )}

                  {/* Actions */}
                  <div className="grid grid-cols-2 gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={submittingAction !== null}
                      onClick={() => void handleAction('forgot')}
                      className="btn-secondary v13-jelly flex min-h-[44px] h-11 items-center justify-center gap-1.5 rounded-[11px] px-3 text-xs font-semibold disabled:opacity-50 sm:h-10"
                    >
                      {submittingAction === 'forgot' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5 text-ink-2" />
                      )}
                      <span>模糊，明天再见</span>
                      <kbd className="hidden rounded bg-[var(--v13-tonal-bg)] px-1 py-0.5 font-mono text-[10px] text-ink-muted sm:inline">
                        1
                      </kbd>
                    </button>

                    <button
                      type="button"
                      disabled={submittingAction !== null}
                      onClick={() => void handleAction('remembered')}
                      className="btn-mint v13-jelly flex min-h-[44px] h-11 items-center justify-center gap-1.5 rounded-[11px] px-3 text-xs font-bold disabled:opacity-50 sm:h-10"
                    >
                      {submittingAction === 'remembered' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5 stroke-[2.6]" />
                      )}
                      <span>彻底记住</span>
                      <kbd className="hidden rounded border border-black/20 bg-black/15 px-1 py-0.5 font-mono text-[10px] text-[var(--ink-dark)] sm:inline">
                        2
                      </kbd>
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        }}
      />
    </section>
  );
});
