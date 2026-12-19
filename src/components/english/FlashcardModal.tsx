'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Eye,
  HelpCircle,
  Loader2,
  RotateCcw,
  Volume2,
  X,
} from 'lucide-react';
import type { ApiErrorResponse, VocabCard, VocabDeckKey } from '@/types/compound';
import {
  VOCAB_DECK_META,
  computeNextSrsStep,
  getVocabStageLabel,
  type PatchVocabReviewResponse,
  type PostVocabReviewSessionResponse,
  type VocabReviewRating,
} from './vocab-utils';

export interface FlashcardSessionSummary {
  deck: VocabDeckKey | 'all';
  reviewedCount: number;
  knowCount: number;
  fuzzyCount: number;
  forgotCount: number;
  cardXp: number;
  bonusXp: number;
}

interface FlashcardModalProps {
  open: boolean;
  deckKey: VocabDeckKey | 'all';
  initialCards: VocabCard[];
  isPracticeAhead?: boolean;
  onClose: (hadReviews: boolean) => void;
  onCardReviewed: (
    updatedCard: VocabCard,
    rating: VocabReviewRating,
    xpEarned: number,
  ) => void;
  onSessionComplete: (summary: FlashcardSessionSummary) => void;
  onToast: (msg: string, xp?: number) => void;
}

export function FlashcardModal({
  open,
  deckKey,
  initialCards,
  isPracticeAhead = false,
  onClose,
  onCardReviewed,
  onSessionComplete,
  onToast,
}: FlashcardModalProps) {
  const [queue, setQueue] = useState<VocabCard[]>(initialCards);
  const totalCount = initialCards.length;
  const [flipped, setFlipped] = useState(false);
  const [submitting, setSubmitting] = useState<VocabReviewRating | null>(null);
  const [slidingOut, setSlidingOut] = useState<'left' | 'right' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [knowCount, setKnowCount] = useState(0);
  const [fuzzyCount, setFuzzyCount] = useState(0);
  const [forgotCount, setForgotCount] = useState(0);
  const [cardXp, setCardXp] = useState(0);
  const [bonusXp, setBonusXp] = useState(0);
  const [settlingSession, setSettlingSession] = useState(false);

  const startedAtRef = useRef<number | null>(null);
  const sessionSettledRef = useRef<boolean>(false);

  useEffect(() => {
    if (!open) return;
    startedAtRef.current = Date.now();
    sessionSettledRef.current = false;
  }, [open]);

  const reviewedCount = knowCount + fuzzyCount + forgotCount;
  const currentCard = queue[0] ?? null;
  const isCompleted = open && totalCount > 0 && queue.length === 0;

  const speakWord = useCallback((word: string) => {
    try {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(word);
      utterance.lang = 'en-US';
      utterance.rate = 0.94;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Gracefully ignore speech synthesis errors on restricted browsers
    }
  }, []);

  const settleCompletedSession = useCallback(
    async (
      stats: {
        reviewed: number;
        know: number;
        fuzzy: number;
        forgot: number;
        earnedCardXp: number;
      },
      options?: { silent?: boolean },
    ) => {
      if (sessionSettledRef.current || stats.reviewed <= 0) return;
      sessionSettledRef.current = true;

      let awardedBonus = 0;
      setSettlingSession(true);
      try {
        const startedAt = startedAtRef.current ?? Date.now();
        const durationSeconds = Math.max(
          1,
          Math.round((Date.now() - startedAt) / 1000),
        );
        const res = await fetch('/api/vocab/review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deck: deckKey,
            reviewed_count: stats.reviewed,
            know_count: stats.know,
            fuzzy_count: stats.fuzzy,
            forgot_count: stats.forgot,
            duration_seconds: durationSeconds,
          }),
        });
        const data = (await res.json().catch(() => null)) as
          | PostVocabReviewSessionResponse
          | ApiErrorResponse
          | null;
        if (res.ok && data && data.ok) {
          awardedBonus = data.xp_earned;
          setBonusXp(awardedBonus);
        }
      } catch {
        // Non-blocking: per-card XP has already been persisted
      } finally {
        setSettlingSession(false);
      }

      if (!options?.silent && stats.reviewed > 0) {
        onToast(
          `滑卡完成：${stats.reviewed} 词已更新遗忘间隔`,
          stats.earnedCardXp + awardedBonus,
        );
      }

      onSessionComplete({
        deck: deckKey,
        reviewedCount: stats.reviewed,
        knowCount: stats.know,
        fuzzyCount: stats.fuzzy,
        forgotCount: stats.forgot,
        cardXp: stats.earnedCardXp,
        bonusXp: awardedBonus,
      });
    },
    [deckKey, onSessionComplete, onToast],
  );

  const handleRequestClose = useCallback(() => {
    const hadReviews = reviewedCount > 0;
    if (hadReviews && !sessionSettledRef.current) {
      void settleCompletedSession(
        {
          reviewed: reviewedCount,
          know: knowCount,
          fuzzy: fuzzyCount,
          forgot: forgotCount,
          earnedCardXp: cardXp,
        },
        { silent: false },
      );
    }
    onClose(hadReviews);
  }, [
    cardXp,
    forgotCount,
    fuzzyCount,
    knowCount,
    onClose,
    reviewedCount,
    settleCompletedSession,
  ]);

  const handleRate = useCallback(
    async (rating: VocabReviewRating) => {
      if (!currentCard || submitting) return;

      setSubmitting(rating);
      setError(null);

      try {
        const res = await fetch('/api/vocab/review', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: currentCard.id,
            rating,
          }),
        });

        const data = (await res.json().catch(() => null)) as
          | PatchVocabReviewResponse
          | ApiErrorResponse
          | null;

        if (!res.ok || !data || !data.ok) {
          setError(
            data && !data.ok && data.error
              ? data.error
              : '提交复习评分失败，请稍后重试',
          );
          return;
        }

        const nextKnow = knowCount + (rating === 'know' ? 1 : 0);
        const nextFuzzy = fuzzyCount + (rating === 'fuzzy' ? 1 : 0);
        const nextForgot = forgotCount + (rating === 'forgot' ? 1 : 0);
        const nextCardXp = cardXp + data.xp_earned;
        const remainingQueue = queue.slice(1);

        setSlidingOut(rating === 'know' ? 'right' : 'left');
        await new Promise((resolve) => window.setTimeout(resolve, 175));

        setQueue(remainingQueue);
        setKnowCount(nextKnow);
        setFuzzyCount(nextFuzzy);
        setForgotCount(nextForgot);
        setCardXp(nextCardXp);
        setFlipped(false);
        setSlidingOut(null);

        onCardReviewed(data.card, rating, data.xp_earned);

        if (remainingQueue.length === 0) {
          void settleCompletedSession({
            reviewed: nextKnow + nextFuzzy + nextForgot,
            know: nextKnow,
            fuzzy: nextFuzzy,
            forgot: nextForgot,
            earnedCardXp: nextCardXp,
          });
        }
      } catch {
        setError('网络异常，本次评分未提交');
      } finally {
        setSubmitting(null);
      }
    },
    [
      cardXp,
      currentCard,
      forgotCount,
      fuzzyCount,
      knowCount,
      onCardReviewed,
      queue,
      settleCompletedSession,
      submitting,
    ],
  );

  // Keyboard shortcuts: Space to flip, 1/2/3 to rate, Escape to close
  useEffect(() => {
    if (!open) return;

    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        handleRequestClose();
        return;
      }

      if (!currentCard || submitting) return;

      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        setFlipped((prev) => !prev);
      } else if (e.key === '1') {
        e.preventDefault();
        void handleRate('forgot');
      } else if (e.key === '2') {
        e.preventDefault();
        void handleRate('fuzzy');
      } else if (e.key === '3') {
        e.preventDefault();
        void handleRate('know');
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentCard, handleRate, handleRequestClose, open, submitting]);

  if (!open) return null;

  const deckHeaderName =
    deckKey === 'all' ? '全词库联刷' : VOCAB_DECK_META[deckKey].name;
  const progressPercent =
    totalCount > 0 ? Math.min(100, Math.round((reviewedCount / totalCount) * 100)) : 0;

  const activeDeckMeta = currentCard ? VOCAB_DECK_META[currentCard.deck] : null;
  const knowNextStep = currentCard
    ? computeNextSrsStep('know', currentCard.stage)
    : { newStage: 1, intervalDays: 3 };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="1 分钟滑卡复习"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleRequestClose();
        }
      }}
    >
      <div className="surface-elevated flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-sm font-semibold text-[#f7f8fb]">
                {deckHeaderName}
              </h2>
              {totalCount > 0 && (
                <span className="shrink-0 text-xs font-medium tabular-nums text-[#9aa3b5]">
                  {Math.min(reviewedCount + (currentCard ? 1 : 0), totalCount)} / {totalCount}
                </span>
              )}
            </div>
            <p className="truncate text-[11px] text-[#8e95a2]">
              {isPracticeAhead ? '今日到期已清空 · 提前巩固' : '1 分钟 Anki 滑卡复习'}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {cardXp + bonusXp > 0 && (
              <span className="text-xs font-semibold tabular-nums text-[#e5b15c]">
                +{cardXp + bonusXp} XP
              </span>
            )}
            <button
              type="button"
              onClick={handleRequestClose}
              aria-label="关闭滑卡弹窗"
              className="btn-secondary flex h-8 w-8 items-center justify-center rounded-lg text-[#9aa3b5] transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Slim Progress Track */}
        <div className="h-[2.5px] w-full shrink-0 bg-white/[0.06]">
          <div
            className="progress-fill h-full transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {/* Main Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 pb-safe">
          {!currentCard && !isCompleted ? (
            <div className="flex min-h-[240px] flex-col items-center justify-center text-center">
              <h3 className="text-sm font-semibold text-[#f7f8fb]">
                本词库暂无可复习词卡
              </h3>
              <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#9aa3b5]">
                先粘贴导入一批单词，即可随时开启 1 分钟滑卡冲刺。
              </p>
              <button
                type="button"
                onClick={() => onClose(false)}
                className="btn-secondary mt-5 inline-flex h-10 items-center justify-center rounded-xl px-5 text-xs font-medium text-[#f7f8fb] transition"
              >
                返回词库
              </button>
            </div>
          ) : isCompleted ? (
            <div className="flex min-h-[280px] flex-col items-center justify-center py-4 text-center">
              <CheckCircle2 className="mb-3 h-8 w-8 text-[#e5b15c]" />
              <h3 className="text-base font-semibold tracking-tight text-[#f7f8fb]">
                本轮 {reviewedCount} 词复习完成
              </h3>
              <p className="mt-1 text-xs text-[#9aa3b5]">
                遗忘间隔已自动更新
              </p>

              <div className="mt-5 grid w-full max-w-sm grid-cols-3 gap-2">
                <div className="rounded-xl border border-white/[0.06] bg-[#080a0f]/75 px-3 py-2.5">
                  <div className="text-lg font-semibold tabular-nums text-[#f7f8fb]">
                    {knowCount}
                  </div>
                  <div className="text-[11px] text-[#9aa3b5]">秒认</div>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-[#080a0f]/75 px-3 py-2.5">
                  <div className="text-lg font-semibold tabular-nums text-[#7dd3fc]">
                    {fuzzyCount}
                  </div>
                  <div className="text-[11px] text-[#9aa3b5]">模糊</div>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-[#080a0f]/75 px-3 py-2.5">
                  <div className="text-lg font-semibold tabular-nums text-[#fca5a5]">
                    {forgotCount}
                  </div>
                  <div className="text-[11px] text-[#9aa3b5]">忘记</div>
                </div>
              </div>

              <div className="mt-4 inline-flex items-center gap-2 text-xs font-semibold tabular-nums text-[#e5b15c]">
                {settlingSession ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>结算中…</span>
                  </>
                ) : (
                  <span>
                    +{cardXp + bonusXp} XP
                    {bonusXp > 0 ? `（含完赛 +${bonusXp} XP）` : ''}
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={settlingSession}
                onClick={() => onClose(true)}
                className="btn-primary mt-5 inline-flex h-10 w-full max-w-xs items-center justify-center rounded-xl px-5 text-xs font-medium transition active:scale-[0.98] disabled:opacity-50"
              >
                完成并返回
              </button>
            </div>
          ) : currentCard && activeDeckMeta ? (
            <div className="space-y-4">
              <div
                key={currentCard.id}
                className={`animate-card-enter transition-all duration-180 ${
                  slidingOut === 'right'
                    ? 'translate-x-8 opacity-0'
                    : slidingOut === 'left'
                      ? '-translate-x-8 opacity-0'
                      : 'translate-x-0 opacity-100'
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setFlipped((prev) => !prev)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      setFlipped((prev) => !prev);
                    }
                  }}
                  aria-label={flipped ? '点击翻回单词正面' : '点击翻转查看释义与例句'}
                  className="surface-glass group relative flex min-h-[256px] w-full cursor-pointer flex-col justify-between rounded-2xl p-5 transition hover:border-white/[0.14] select-none sm:min-h-[276px] sm:p-6"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[11px] text-[#9aa3b5]">
                      <span className="inline-flex items-center gap-1.5">
                        <span className={`h-1.5 w-1.5 rounded-full ${activeDeckMeta.dotColor}`} />
                        {activeDeckMeta.name}
                      </span>
                      <span className="text-white/15">·</span>
                      <span className="text-[#8e95a2]">
                        {getVocabStageLabel(currentCard.stage)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        speakWord(currentCard.word);
                      }}
                      title="朗读发音"
                      aria-label="朗读单词发音"
                      className="btn-secondary flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#9aa3b5] transition active:scale-95"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                  </div>

                  {!flipped ? (
                    <div className="my-6 flex flex-col items-center justify-center text-center">
                      <div className="break-words text-3xl font-semibold tracking-tight text-[#f7f8fb] sm:text-4xl">
                        {currentCard.word}
                      </div>
                      {currentCard.phonetic && (
                        <div className="mt-2 font-mono text-sm text-[#9aa3b5]">
                          {currentCard.phonetic}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="my-4 space-y-3.5 text-left">
                      <div className="border-b border-white/[0.06] pb-2.5">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="text-xl font-semibold tracking-tight text-[#f7f8fb]">
                            {currentCard.word}
                          </span>
                          {currentCard.phonetic && (
                            <span className="font-mono text-xs text-[#9aa3b5]">
                              {currentCard.phonetic}
                            </span>
                          )}
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 text-[11px] font-medium text-[#e5b15c]">
                          核心释义
                        </div>
                        <p className="text-[15px] leading-relaxed font-medium text-[#f7f8fb]">
                          {currentCard.meaning ||
                            '暂未录入释义（可尝试直接造句回忆）'}
                        </p>
                      </div>

                      {currentCard.example && (
                        <div className="rounded-xl border border-white/[0.05] bg-[#080a0f]/75 px-3.5 py-2.5">
                          <p className="text-xs leading-relaxed text-[#9aa3b5]">
                            {currentCard.example}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 text-[11px] text-[#8e95a2]">
                    <span className="inline-flex items-center gap-1.5">
                      {flipped ? (
                        <>
                          <RotateCcw className="h-3 w-3" />
                          <span>点击翻回正面</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3 w-3" />
                          <span>先在脑中回想释义，再点击翻面</span>
                        </>
                      )}
                    </span>
                    <span className="hidden font-mono text-[10px] text-[#8e95a2] sm:inline">
                      Space
                    </span>
                  </div>
                </div>
              </div>

              {error && (
                <div className="rounded-xl border border-[#f87171]/25 bg-[#f87171]/[0.08] px-3 py-2 text-xs text-[#fca5a5]">
                  {error}
                </div>
              )}

              {/* 3 Rating Buttons */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void handleRate('forgot')}
                  className="btn-secondary flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[#fca5a5] transition active:scale-[0.98] disabled:opacity-50"
                >
                  <span className="flex items-center gap-1 text-[13px] font-semibold">
                    {submitting === 'forgot' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" />
                    )}
                    <span>忘记</span>
                  </span>
                  <span className="text-[10px] text-[#9aa3b5]">明天重置</span>
                </button>

                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void handleRate('fuzzy')}
                  className="btn-secondary flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl px-2 text-[#7dd3fc] transition active:scale-[0.98] disabled:opacity-50"
                >
                  <span className="flex items-center gap-1 text-[13px] font-semibold">
                    {submitting === 'fuzzy' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <HelpCircle className="h-3.5 w-3.5" />
                    )}
                    <span>模糊</span>
                  </span>
                  <span className="text-[10px] text-[#9aa3b5]">明天巩固</span>
                </button>

                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void handleRate('know')}
                  className="btn-primary flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl px-2 transition active:scale-[0.98] disabled:opacity-50"
                >
                  <span className="flex items-center gap-1 text-[13px] font-semibold">
                    {submitting === 'know' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                    )}
                    <span>秒认</span>
                  </span>
                  <span className="text-[10px] text-[#0d0e11]/70">
                    +{knowNextStep.intervalDays} 天
                  </span>
                </button>
              </div>

              <div className="hidden items-center justify-center gap-4 pt-0.5 font-mono text-[10px] text-[#8e95a2] sm:flex">
                <span>
                  <kbd className="rounded border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[#9aa3b5]">
                    Space
                  </kbd>{' '}
                  翻面
                </span>
                <span>
                  <kbd className="rounded border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[#9aa3b5]">
                    1
                  </kbd>{' '}
                  忘记
                </span>
                <span>
                  <kbd className="rounded border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[#9aa3b5]">
                    2
                  </kbd>{' '}
                  模糊
                </span>
                <span>
                  <kbd className="rounded border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[#9aa3b5]">
                    3
                  </kbd>{' '}
                  秒认
                </span>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
