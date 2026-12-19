'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  Check,
  ExternalLink,
  Loader2,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import type {
  ApiErrorResponse,
  GetReviewsResponse,
  PatchReviewRequest,
  PatchReviewResponse,
  ReviewAction,
  ReviewCard,
} from '@/types/compound';
import { PILLAR_META, getReviewStageLabel, isValidHttpUrl } from './ui-meta';

interface ReviewBlindBoxProps {
  refreshSignal: number;
  sectionId?: string;
  highlighted?: boolean;
  onReviewed: (xpEarned: number, action: ReviewAction) => Promise<void>;
  onUnauthorized: () => void;
  onOpenSettings?: () => void;
  onSummaryChange?: (summary: {
    dueCount: number;
    configured: boolean | null;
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

export function ReviewBlindBox({
  refreshSignal,
  sectionId,
  highlighted = false,
  onReviewed,
  onUnauthorized,
  onOpenSettings,
  onSummaryChange,
  onNotify,
}: ReviewBlindBoxProps) {
  const [cards, setCards] = useState<ReviewCard[]>([]);
  const [totalInitial, setTotalInitial] = useState(0);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState<boolean>(true);
  const [warning, setWarning] = useState<string | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [submittingAction, setSubmittingAction] = useState<ReviewAction | null>(
    null,
  );
  const [slidingOut, setSlidingOut] = useState<'left' | 'right' | null>(null);

  const fetchReviewsData = useCallback(async () => {
    try {
      const res = await fetch('/api/reviews', { cache: 'no-store' });
      if (res.status === 401) {
        onUnauthorized();
        return;
      }
      const data = (await res.json().catch(() => null)) as
        | ExtendedReviewsResponse
        | ApiErrorResponse
        | null;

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

      const topThree = Array.isArray(data.cards) ? data.cards.slice(0, 3) : [];
      const nextConfigured = data.configured !== false;
      const nextWarning = data.warning ?? null;
      setCards(topThree);
      setTotalInitial(topThree.length);
      setReviewedCount(0);
      setConfigured(nextConfigured);
      setWarning(nextWarning);
      setFlipped(false);
      onSummaryChange?.({
        dueCount:
          typeof data.due_count === 'number' ? data.due_count : topThree.length,
        configured: nextConfigured,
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
  }, [onSummaryChange, onUnauthorized]);

  const handleRefresh = useCallback(async () => {
    setLoading(true);
    await fetchReviewsData();
  }, [fetchReviewsData]);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      try {
        const res = await fetch('/api/reviews', { cache: 'no-store' });
        if (cancelled) return;
        if (res.status === 401) {
          onUnauthorized();
          setLoading(false);
          return;
        }
        const data = (await res.json().catch(() => null)) as
          | ExtendedReviewsResponse
          | ApiErrorResponse
          | null;

        if (cancelled) return;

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

        const topThree = Array.isArray(data.cards) ? data.cards.slice(0, 3) : [];
        const nextConfigured = data.configured !== false;
        const nextWarning = data.warning ?? null;
        setCards(topThree);
        setTotalInitial(topThree.length);
        setReviewedCount(0);
        setConfigured(nextConfigured);
        setWarning(nextWarning);
        setFlipped(false);
        onSummaryChange?.({
          dueCount:
            typeof data.due_count === 'number'
              ? data.due_count
              : topThree.length,
          configured: nextConfigured,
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

      const remainingCount = Math.max(0, cards.length - 1);
      setCards((prev) => prev.slice(1));
      setReviewedCount((c) => c + 1);
      setFlipped(false);
      setSlidingOut(null);
      onSummaryChange?.({
        dueCount: remainingCount,
        configured,
        warning,
      });

      await onReviewed(data.xp_earned, action);
    } catch {
      onNotify({ message: '网络异常，复习结果未提交', tone: 'error' });
    } finally {
      setSubmittingAction(null);
    }
  }

  const slotTotal = Math.max(totalInitial, reviewedCount + cards.length);
  const currentStep = Math.min(reviewedCount + 1, Math.max(1, slotTotal));
  const isNotionMissing =
    !configured || Boolean(warning && /notion/i.test(warning));

  // ==========================================================================
  // Collapsed 1-Line Lightweight Ribbon when Loading, Unconfigured, or Empty
  // ==========================================================================
  if (loading) {
    return (
      <section
        id={sectionId}
        aria-label="3 分钟旧知盲盒"
        className={`scroll-mt-6 flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#141518] px-4 py-2.5 transition-shadow ${
          highlighted ? 'ring-1 ring-[#e5b15c]/50' : ''
        }`}
      >
        <div className="flex items-center gap-2.5 text-xs text-[#9aa0ad]">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#e5b15c]" />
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
        className={`scroll-mt-6 flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#141518] px-4 py-2.5 transition-shadow ${
          highlighted ? 'ring-1 ring-[#e5b15c]/50' : ''
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <Brain className="h-3.5 w-3.5 shrink-0 text-[#9aa0ad]" />
          <span className="shrink-0 text-xs font-medium text-[#e6e8ec]">
            旧知盲盒
          </span>
          <span className="truncate text-xs text-[#8e95a2]">
            {reviewedCount > 0 ? (
              <span className="text-[#34d399]">
                今日 {reviewedCount} 张已复习完成
              </span>
            ) : isNotionMissing ? (
              '未接入 Notion 知识库，接入后将按遗忘曲线推送回忆卡片'
            ) : warning ? (
              warning
            ) : (
              '今日暂无到期复习卡片'
            )}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {isNotionMissing && onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-secondary inline-flex h-10 items-center rounded-lg px-3 text-xs font-medium transition sm:h-7 sm:rounded-md sm:px-2.5 sm:text-[11px]"
            >
              配置指引
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleRefresh()}
            title="刷新旧知盲盒"
            aria-label="刷新旧知盲盒"
            className="btn-tertiary inline-flex h-10 items-center justify-center gap-1 rounded-lg px-2.5 text-xs sm:h-7 sm:px-2 sm:text-[11px]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">刷新</span>
          </button>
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
      className={`surface-glass scroll-mt-6 rounded-2xl p-5 transition-shadow ${
        highlighted ? 'ring-1 ring-[#e5b15c]/50' : ''
      }`}
    >
      {/* Header */}
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Brain className="h-4 w-4 text-[#e5b15c]" />
          <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5]">
            3 分钟旧知盲盒
          </h2>
          <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[#e5b15c]">
            {currentStep} / {slotTotal}
          </span>
        </div>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={loading}
          title="刷新今日盲盒"
          aria-label="刷新今日盲盒"
          className="btn-tertiary inline-flex h-7 items-center gap-1 px-2 text-[11px]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>刷新</span>
        </button>
      </div>

      {/* Active Card */}
      <div
        key={currentCard.id}
        className={`animate-card-enter transition-all duration-200 ${
          slidingOut === 'right'
            ? 'translate-x-6 opacity-0'
            : slidingOut === 'left'
              ? '-translate-x-6 opacity-0'
              : 'translate-x-0 opacity-100'
        }`}
      >
        <div className="rounded-xl border border-white/[0.07] bg-[#0f1014] p-4">
          {/* Top Meta */}
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-[#bcc2ce]">
                <span className={`h-1.5 w-1.5 rounded-full ${pMeta.dotColor}`} />
                {pMeta.shortLabel}
              </span>
              <span className="text-white/20">·</span>
              <span className="text-[#8e95a2]">
                {getReviewStageLabel(currentCard.review_stage)}
              </span>
            </div>

            {currentCard.notion_url &&
              isValidHttpUrl(currentCard.notion_url) &&
              flipped && (
                <a
                  href={currentCard.notion_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-[#e5b15c] transition hover:text-[#f7dca8]"
                >
                  <span>Notion 原卡</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
          </div>

          {/* Card Title */}
          <h3 className="text-[15px] font-semibold leading-snug text-[#f2f3f5]">
            {currentCard.title}
          </h3>

          {/* Front vs Back */}
          {!flipped ? (
            <button
              type="button"
              onClick={() => setFlipped(true)}
              className="group mt-3 block w-full rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5 text-left transition hover:border-[#d99b43]/40 hover:bg-white/[0.05]"
            >
              <p className="text-[11px] font-medium text-[#e5b15c]">
                主动回忆自测题
              </p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[#f2f3f5]">
                {currentCard.review_question ||
                  '请用自己的话复述这张卡片最核心的机制、反例边界与适用场景。'}
              </p>
              <div className="mt-3 flex items-center justify-end gap-1.5 text-xs text-[#9aa0ad] transition group-hover:text-[#f2f3f5]">
                <span>点击翻面核对答案</span>
                <RotateCcw className="h-3 w-3" />
              </div>
            </button>
          ) : (
            <div className="mt-3 space-y-3">
              {/* Takeaways */}
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#e5b15c]">
                    核心结论（{currentCard.takeaways.length} 条）
                  </span>
                  <button
                    type="button"
                    onClick={() => setFlipped(false)}
                    className="text-[11px] text-[#8e95a2] transition hover:text-[#f2f3f5]"
                  >
                    翻回题目
                  </button>
                </div>
                {currentCard.takeaways.length > 0 ? (
                  <ul className="space-y-1.5">
                    {currentCard.takeaways.slice(0, 5).map((point, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 text-[13px] leading-relaxed text-[#e6e8ec]"
                      >
                        <span className="mt-0.5 font-mono text-xs font-medium tabular-nums text-[#8e95a2]">
                          {idx + 1}.
                        </span>
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-[#9aa0ad]">
                    {currentCard.loot_summary}
                  </p>
                )}
              </div>

              {/* Action Scenario */}
              {currentCard.action_scenario && (
                <div className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3">
                  <p className="text-[11px] font-medium text-[#9aa0ad]">
                    迁移场景
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#e6e8ec]">
                    {currentCard.action_scenario}
                  </p>
                </div>
              )}

              {/* Actions */}
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={submittingAction !== null}
                  onClick={() => void handleAction('forgot')}
                  className="btn-secondary flex h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition active:scale-[0.98] disabled:opacity-50"
                >
                  {submittingAction === 'forgot' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5 text-[#9aa0ad]" />
                  )}
                  <span>模糊，明天再见</span>
                </button>

                <button
                  type="button"
                  disabled={submittingAction !== null}
                  onClick={() => void handleAction('remembered')}
                  className="btn-primary flex h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition active:scale-[0.98] disabled:opacity-50"
                >
                  {submittingAction === 'remembered' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5 stroke-[2.4]" />
                  )}
                  <span>彻底记住</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
