'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  CheckCircle2,
  ExternalLink,
  HelpCircle,
  Loader2,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Target,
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
  onNotify: (payload: {
    message: string;
    xp?: number;
    tone?: 'success' | 'info' | 'error';
  }) => void;
}

export function ReviewBlindBox({
  refreshSignal,
  onReviewed,
  onUnauthorized,
  onNotify,
}: ReviewBlindBoxProps) {
  const [cards, setCards] = useState<ReviewCard[]>([]);
  const [totalInitial, setTotalInitial] = useState(0);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [warning, setWarning] = useState<string | null>(null);
  const [source, setSource] = useState<GetReviewsResponse['source']>('empty');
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
        | GetReviewsResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        setCards([]);
        setWarning(
          data && !data.ok && data.error
            ? data.error
            : '未能加载复习队列，可稍后刷新重试',
        );
        return;
      }

      const topThree = Array.isArray(data.cards) ? data.cards.slice(0, 3) : [];
      setCards(topThree);
      setTotalInitial(topThree.length);
      setReviewedCount(0);
      setSource(data.source);
      setWarning(data.warning ?? null);
      setFlipped(false);
    } catch {
      setWarning('网络连接异常，暂无法获取盲盒卡片');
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
          | GetReviewsResponse
          | ApiErrorResponse
          | null;

        if (cancelled) return;

        if (!res.ok || !data || !data.ok) {
          setCards([]);
          setWarning(
            data && !data.ok && data.error
              ? data.error
              : '未能加载复习队列，可稍后刷新重试',
          );
          return;
        }

        const topThree = Array.isArray(data.cards) ? data.cards.slice(0, 3) : [];
        setCards(topThree);
        setTotalInitial(topThree.length);
        setReviewedCount(0);
        setSource(data.source);
        setWarning(data.warning ?? null);
        setFlipped(false);
      } catch {
        if (!cancelled) {
          setWarning('网络连接异常，暂无法获取盲盒卡片');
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
      await new Promise((resolve) => window.setTimeout(resolve, 200));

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

  return (
    <section
      aria-label="3 分钟旧知盲盒"
      className="surface-card rounded-2xl border border-zinc-800/90 p-4 sm:p-5"
    >
      {/* Header */}
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-400">
            <Brain className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-zinc-100 sm:text-base">
                3 分钟旧知盲盒
              </h2>
              {cards.length > 0 && (
                <span className="rounded-full border border-amber-500/30 bg-amber-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-amber-300">
                  {currentStep} / {slotTotal}
                </span>
              )}
              {source === 'local' && cards.length > 0 && (
                <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                  LOCAL
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-500">
              主动提取抗遗忘 · 最多 3 张到期复利卡片
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={loading}
          title="刷新今日盲盒"
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900/90 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Loading State */}
      {loading ? (
        <div className="flex min-h-[200px] flex-col items-center justify-center gap-2 rounded-xl border border-zinc-800/70 bg-zinc-950/60 p-6 text-zinc-500">
          <Loader2 className="h-5 w-5 animate-spin text-amber-400" />
          <span className="text-xs">正在抽取今日到期卡片…</span>
        </div>
      ) : !currentCard ? (
        /* Empty / Cleared State */
        <div className="flex min-h-[180px] flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-zinc-950/50 px-5 py-7 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
            {reviewedCount > 0 ? (
              <CheckCircle2 className="h-5 w-5" />
            ) : (
              <Sparkles className="h-5 w-5 text-amber-400" />
            )}
          </div>
          <h3 className="text-sm font-semibold text-zinc-200">
            {reviewedCount > 0
              ? `今日 ${reviewedCount} 张旧知盲盒已全部清仓`
              : '当前暂无到期复习卡片'}
          </h3>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-500">
            {warning
              ? warning
              : reviewedCount > 0
                ? '主动提取已完成，艾宾浩斯间隔已自动推进。明天继续收割复利！'
                : '当你通过「结账打卡」沉淀新卡片（或接入 Notion 数据库）后，系统会在 1/3/7/14/30 天节点自动推送到这里。'}
          </p>
        </div>
      ) : (
        /* Active Blind-Box Card */
        <div
          key={currentCard.id}
          className={`animate-card-enter transition-all duration-200 ${
            slidingOut === 'right'
              ? 'translate-x-8 opacity-0'
              : slidingOut === 'left'
                ? '-translate-x-8 opacity-0'
                : 'translate-x-0 opacity-100'
          }`}
        >
          {(() => {
            const pMeta = PILLAR_META[currentCard.pillar] ?? PILLAR_META.thinking;
            return (
              <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/85 p-4 sm:p-5">
                {/* Card Top Meta */}
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-medium ${pMeta.accentBorder} ${pMeta.accentBgSoft} ${pMeta.accentText}`}
                    >
                      {pMeta.label}
                    </span>
                    <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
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
                      className="inline-flex items-center gap-1 text-[11px] text-zinc-400 transition hover:text-zinc-200"
                    >
                      <span>Notion 原卡</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>

                {/* Title */}
                <h3 className="text-base font-semibold leading-snug text-zinc-100">
                  {currentCard.title}
                </h3>

                {/* Front vs Back Flip Area */}
                {!flipped ? (
                  <button
                    type="button"
                    onClick={() => setFlipped(true)}
                    className="group mt-3.5 block w-full rounded-xl border border-amber-500/20 bg-gradient-to-b from-amber-500/[0.06] to-zinc-900/50 p-4 text-left transition hover:border-amber-400/40 hover:bg-amber-500/[0.09]"
                  >
                    <div className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-amber-400">
                      <HelpCircle className="h-3.5 w-3.5" />
                      <span>主动回忆自测题（先在脑中作答，再点击翻面）</span>
                    </div>
                    <p className="text-sm leading-relaxed text-zinc-100">
                      {currentCard.review_question ||
                        '请用自己的话复述这张卡片最核心的机制、反例边界与适用场景。'}
                    </p>
                    <div className="mt-4 flex items-center justify-end gap-1.5 text-xs font-medium text-amber-300/90 transition group-hover:text-amber-300">
                      <span>点击翻面核对核心结论</span>
                      <RotateCcw className="h-3.5 w-3.5" />
                    </div>
                  </button>
                ) : (
                  <div className="mt-3.5 space-y-3.5">
                    {/* Core Takeaways */}
                    <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-3.5">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold tracking-wide text-emerald-400">
                          核心结论（{currentCard.takeaways.length} 条）
                        </span>
                        <button
                          type="button"
                          onClick={() => setFlipped(false)}
                          className="text-[11px] text-zinc-500 transition hover:text-zinc-300"
                        >
                          翻回题目
                        </button>
                      </div>
                      {currentCard.takeaways.length > 0 ? (
                        <ul className="space-y-2">
                          {currentCard.takeaways.slice(0, 5).map((point, idx) => (
                            <li
                              key={idx}
                              className="flex items-start gap-2 text-xs leading-relaxed text-zinc-200 sm:text-sm"
                            >
                              <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 font-mono text-[10px] font-semibold text-emerald-300">
                                {idx + 1}
                              </span>
                              <span>{point}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-xs text-zinc-400">
                          {currentCard.loot_summary}
                        </p>
                      )}
                    </div>

                    {/* Action Scenario */}
                    {currentCard.action_scenario && (
                      <div className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3">
                        <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-amber-300">
                          <Target className="h-3.5 w-3.5" />
                          <span>适用与迁移场景</span>
                        </div>
                        <p className="text-xs leading-relaxed text-zinc-300">
                          {currentCard.action_scenario}
                        </p>
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        disabled={submittingAction !== null}
                        onClick={() => void handleAction('forgot')}
                        className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-zinc-700/90 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:border-amber-500/40 hover:bg-amber-500/10 hover:text-amber-200 active:scale-[0.98] disabled:opacity-50"
                      >
                        {submittingAction === 'forgot' ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <RotateCcw className="h-3.5 w-3.5 text-amber-400" />
                        )}
                        <span>模糊，明天再见</span>
                      </button>

                      <button
                        type="button"
                        disabled={submittingAction !== null}
                        onClick={() => void handleAction('remembered')}
                        className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 shadow-[0_6px_18px_-4px_rgba(16,185,129,0.45)] transition hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-50"
                      >
                        {submittingAction === 'remembered' ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4" />
                        )}
                        <span>彻底记住</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}
    </section>
  );
}
