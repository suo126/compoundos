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
  onReviewed: (xpEarned: number, action: ReviewAction) => Promise<void>;
  onUnauthorized: () => void;
  onOpenSettings?: () => void;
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
  onReviewed,
  onUnauthorized,
  onOpenSettings,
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
        setCards([]);
        setWarning(
          data && !data.ok && data.error
            ? data.error
            : '未能加载复习队列',
        );
        return;
      }

      const topThree = Array.isArray(data.cards) ? data.cards.slice(0, 3) : [];
      setCards(topThree);
      setTotalInitial(topThree.length);
      setReviewedCount(0);
      setConfigured(data.configured !== false);
      setWarning(data.warning ?? null);
      setFlipped(false);
    } catch {
      setWarning('网络异常，暂无法获取盲盒');
    } finally {
      setLoading(false);
    }
  }, [onUnauthorized]);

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
          setCards([]);
          setWarning(
            data && !data.ok && data.error
              ? data.error
              : '未能加载复习队列',
          );
          return;
        }

        const topThree = Array.isArray(data.cards) ? data.cards.slice(0, 3) : [];
        setCards(topThree);
        setTotalInitial(topThree.length);
        setReviewedCount(0);
        setConfigured(data.configured !== false);
        setWarning(data.warning ?? null);
        setFlipped(false);
      } catch {
        if (!cancelled) {
          setWarning('网络异常，暂无法获取盲盒');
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
  }, [onUnauthorized, refreshSignal]);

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

      setCards((prev) => prev.slice(1));
      setReviewedCount((c) => c + 1);
      setFlipped(false);
      setSlidingOut(null);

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
  // Collapsed 1-Line Lightweight Bar when Loading, Unconfigured, or Empty
  // ==========================================================================
  if (loading) {
    return (
      <section
        aria-label="3 分钟旧知盲盒"
        className="surface-card flex items-center justify-between gap-3 rounded-xl px-4 py-3"
      >
        <div className="flex items-center gap-2.5 text-xs text-[#6c727f]">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#8a8f98]" />
          <span>正在检查到期旧知卡片…</span>
        </div>
      </section>
    );
  }

  if (!currentCard) {
    return (
      <section
        aria-label="3 分钟旧知盲盒"
        className="surface-card flex items-center justify-between gap-3 rounded-xl px-4 py-3"
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <Brain className="h-4 w-4 shrink-0 text-[#6c727f]" />
          <span className="shrink-0 text-xs font-medium text-[#d4d7de]">
            旧知盲盒
          </span>
          <span className="truncate text-xs text-[#6c727f]">
            {reviewedCount > 0 ? (
              <span className="text-[#d99b43]">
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
              className="rounded-md bg-[#1c1e22] px-2.5 py-1 text-[11px] font-medium text-[#a1a6b0] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
            >
              配置指引
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleRefresh()}
            title="刷新盲盒"
            aria-label="刷新旧知盲盒"
            className="flex h-7 w-7 items-center justify-center rounded-md text-[#6c727f] transition hover:bg-[#1c1e22] hover:text-[#d4d7de]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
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
      aria-label="3 分钟旧知盲盒"
      className="surface-card rounded-xl p-4 sm:p-5"
    >
      {/* Header */}
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Brain className="h-4 w-4 text-[#d99b43]" />
          <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5]">
            3 分钟旧知盲盒
          </h2>
          <span className="rounded-md bg-[#1c1e22] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[#a1a6b0]">
            {currentStep} / {slotTotal}
          </span>
        </div>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={loading}
          title="刷新今日盲盒"
          aria-label="刷新今日盲盒"
          className="flex h-7 w-7 items-center justify-center rounded-md text-[#6c727f] transition hover:bg-[#1c1e22] hover:text-[#d4d7de]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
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
        <div className="rounded-xl bg-[#0c0d0f]/75 p-4">
          {/* Top Meta */}
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 text-[#a1a6b0]">
                <span className={`h-1.5 w-1.5 rounded-full ${pMeta.dotColor}`} />
                {pMeta.shortLabel}
              </span>
              <span className="text-[#5c616b]">·</span>
              <span className="text-[#6c727f]">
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
                  className="inline-flex items-center gap-1 text-[11px] text-[#8a8f98] transition hover:text-[#f2f3f5]"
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
              className="group mt-3 block w-full rounded-lg bg-[#141518] p-3.5 text-left transition hover:bg-[#1c1e22]"
            >
              <p className="text-[11px] font-medium text-[#d99b43]">
                主动回忆自测题
              </p>
              <p className="mt-1.5 text-[13px] leading-relaxed text-[#f2f3f5]">
                {currentCard.review_question ||
                  '请用自己的话复述这张卡片最核心的机制、反例边界与适用场景。'}
              </p>
              <div className="mt-3 flex items-center justify-end gap-1.5 text-xs text-[#8a8f98] transition group-hover:text-[#f2f3f5]">
                <span>点击翻面核对答案</span>
                <RotateCcw className="h-3 w-3" />
              </div>
            </button>
          ) : (
            <div className="mt-3 space-y-3">
              {/* Takeaways */}
              <div className="rounded-lg bg-[#141518] p-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#d99b43]">
                    核心结论（{currentCard.takeaways.length} 条）
                  </span>
                  <button
                    type="button"
                    onClick={() => setFlipped(false)}
                    className="text-[11px] text-[#6c727f] transition hover:text-[#d4d7de]"
                  >
                    翻回题目
                  </button>
                </div>
                {currentCard.takeaways.length > 0 ? (
                  <ul className="space-y-1.5">
                    {currentCard.takeaways.slice(0, 5).map((point, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 text-[13px] leading-relaxed text-[#d4d7de]"
                      >
                        <span className="mt-0.5 text-xs font-medium tabular-nums text-[#6c727f]">
                          {idx + 1}.
                        </span>
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-[#8a8f98]">
                    {currentCard.loot_summary}
                  </p>
                )}
              </div>

              {/* Action Scenario */}
              {currentCard.action_scenario && (
                <div className="rounded-lg bg-[#141518] p-3">
                  <p className="text-[11px] font-medium text-[#8a8f98]">
                    迁移场景
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-[#d4d7de]">
                    {currentCard.action_scenario}
                  </p>
                </div>
              )}

              {/* Actions */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  disabled={submittingAction !== null}
                  onClick={() => void handleAction('forgot')}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#1c1e22] px-3 text-xs font-medium text-[#d4d7de] transition hover:bg-[#252830] hover:text-[#f2f3f5] active:scale-[0.98] disabled:opacity-50"
                >
                  {submittingAction === 'forgot' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5 text-[#8a8f98]" />
                  )}
                  <span>模糊，明天再见</span>
                </button>

                <button
                  type="button"
                  disabled={submittingAction !== null}
                  onClick={() => void handleAction('remembered')}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#f2f3f5] px-3 text-xs font-semibold text-[#0c0d0f] transition hover:bg-white active:scale-[0.98] disabled:opacity-50"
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
