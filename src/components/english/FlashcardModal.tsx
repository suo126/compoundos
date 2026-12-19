'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  HelpCircle,
  Loader2,
  RotateCcw,
  Sparkles,
  Volume2,
  X,
  Zap,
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
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/82 p-0 backdrop-blur-md sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleRequestClose();
        }
      }}
    >
      <div className="surface-elevated flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-zinc-800/90 sm:rounded-2xl">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 px-4 py-3.5 sm:px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-400">
              <Zap className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-sm font-semibold text-zinc-100">
                  {deckHeaderName}
                </h2>
                {totalCount > 0 && (
                  <span className="shrink-0 rounded-full bg-zinc-800/90 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-zinc-300">
                    {Math.min(reviewedCount + (currentCard ? 1 : 0), totalCount)} / {totalCount}
                  </span>
                )}
              </div>
              <p className="truncate text-[11px] text-zinc-500">
                {isPracticeAhead
                  ? '今日到期已清空 · 提前巩固词库'
                  : '1 分钟 Anki 滑卡 · 主动提取抗遗忘'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {cardXp + bonusXp > 0 && (
              <span className="rounded-full bg-amber-500/15 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-amber-300">
                +{cardXp + bonusXp} XP
              </span>
            )}
            <button
              type="button"
              onClick={handleRequestClose}
              aria-label="关闭滑卡弹窗"
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-900 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 active:scale-95"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Slim Progress Track */}
        <div className="h-1 w-full shrink-0 bg-zinc-900">
          <div
            className="h-full bg-gradient-to-r from-sky-500 via-sky-400 to-emerald-400 transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {/* Main Body */}
        <div className="flex-1 overflow-y-auto px-4 py-5 pb-safe sm:px-6 sm:py-6">
          {!currentCard && !isCompleted ? (
            <div className="flex min-h-[260px] flex-col items-center justify-center text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-900 text-zinc-400">
                <Sparkles className="h-5 w-5" />
              </div>
              <h3 className="text-base font-semibold text-zinc-100">
                本词库暂无可复习词卡
              </h3>
              <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-zinc-400">
                先粘贴导入一批单词，即可随时开启 1 分钟滑卡冲刺。
              </p>
              <button
                type="button"
                onClick={() => onClose(false)}
                className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-xl bg-zinc-800 px-5 text-xs font-semibold text-zinc-100 transition hover:bg-zinc-700"
              >
                返回词库
              </button>
            </div>
          ) : isCompleted ? (
            /* Session Completion Summary */
            <div className="flex min-h-[300px] flex-col items-center justify-center py-4 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/14 text-emerald-400">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <h3 className="text-lg font-semibold tracking-tight text-zinc-50">
                本轮 {reviewedCount} 词滑卡清仓完成
              </h3>
              <p className="mt-1.5 text-xs text-zinc-400">
                遗忘曲线已自动更新，下次复习日期精准落库
              </p>

              {/* Breakdown Row */}
              <div className="mt-5 grid w-full max-w-sm grid-cols-3 gap-2">
                <div className="rounded-xl bg-emerald-500/10 px-3 py-2.5">
                  <div className="font-mono text-lg font-bold tabular-nums text-emerald-300">
                    {knowCount}
                  </div>
                  <div className="text-[11px] text-emerald-400/80">秒认</div>
                </div>
                <div className="rounded-xl bg-amber-500/10 px-3 py-2.5">
                  <div className="font-mono text-lg font-bold tabular-nums text-amber-300">
                    {fuzzyCount}
                  </div>
                  <div className="text-[11px] text-amber-400/80">模糊</div>
                </div>
                <div className="rounded-xl bg-rose-500/10 px-3 py-2.5">
                  <div className="font-mono text-lg font-bold tabular-nums text-rose-300">
                    {forgotCount}
                  </div>
                  <div className="text-[11px] text-rose-400/80">忘记</div>
                </div>
              </div>

              {/* XP Summary */}
              <div className="mt-4 inline-flex items-center gap-2 rounded-full bg-amber-500/12 px-4 py-1.5 font-mono text-xs font-semibold text-amber-300">
                {settlingSession ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>正在结算完赛战利品…</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>
                      本次共获 +{cardXp + bonusXp} XP
                      {bonusXp > 0 ? `（含完赛 +${bonusXp} XP）` : ''}
                    </span>
                  </>
                )}
              </div>

              <button
                type="button"
                disabled={settlingSession}
                onClick={() => onClose(true)}
                className="mt-6 inline-flex min-h-[46px] w-full max-w-xs items-center justify-center rounded-xl bg-sky-500 px-5 text-sm font-semibold text-zinc-950 transition hover:bg-sky-400 active:scale-[0.98] disabled:opacity-50"
              >
                完成并返回
              </button>
            </div>
          ) : currentCard && activeDeckMeta ? (
            /* Active Single Immersive Flashcard */
            <div className="space-y-4">
              <div
                key={currentCard.id}
                className={`animate-card-enter transition-all duration-180 ${
                  slidingOut === 'right'
                    ? 'translate-x-10 opacity-0'
                    : slidingOut === 'left'
                      ? '-translate-x-10 opacity-0'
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
                  className={`group relative flex min-h-[264px] w-full cursor-pointer flex-col justify-between rounded-2xl border p-5 transition-colors select-none sm:min-h-[288px] sm:p-6 ${
                    flipped
                      ? 'border-sky-500/35 bg-zinc-950/90'
                      : 'border-zinc-800/90 bg-zinc-950/75 hover:border-zinc-700'
                  }`}
                >
                  {/* Top Row: Source Deck Badge + Stage + Audio */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold ${activeDeckMeta.accentBg} ${activeDeckMeta.accentText}`}
                      >
                        {activeDeckMeta.name}
                      </span>
                      <span className="rounded-md bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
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
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-zinc-400 transition hover:bg-zinc-800 hover:text-sky-300 active:scale-95"
                    >
                      <Volume2 className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Center Content: Front vs Back */}
                  {!flipped ? (
                    <div className="my-6 flex flex-col items-center justify-center text-center">
                      <div className="break-words text-3xl font-bold tracking-tight text-zinc-50 sm:text-4xl">
                        {currentCard.word}
                      </div>
                      {currentCard.phonetic && (
                        <div className="mt-2 font-mono text-sm text-zinc-400">
                          {currentCard.phonetic}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="my-4 space-y-4 text-left">
                      <div className="border-b border-zinc-800/80 pb-3">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="text-xl font-bold tracking-tight text-zinc-100 sm:text-2xl">
                            {currentCard.word}
                          </span>
                          {currentCard.phonetic && (
                            <span className="font-mono text-xs text-zinc-400">
                              {currentCard.phonetic}
                            </span>
                          )}
                        </div>
                      </div>

                      <div>
                        <div className="mb-1 text-[11px] font-medium text-sky-400">
                          核心释义
                        </div>
                        <p className="text-base leading-relaxed font-medium text-zinc-100 sm:text-lg">
                          {currentCard.meaning ||
                            '暂未录入释义（可尝试用该词直接造句回忆）'}
                        </p>
                      </div>

                      {currentCard.example && (
                        <div className="rounded-xl border-l-2 border-sky-400/60 bg-zinc-900/70 px-3.5 py-2.5">
                          <div className="mb-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                            Example
                          </div>
                          <p className="text-xs leading-relaxed text-zinc-300 sm:text-sm">
                            {currentCard.example}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Bottom Hint */}
                  <div className="flex items-center justify-between pt-2 text-[11px] text-zinc-500">
                    <span className="inline-flex items-center gap-1.5">
                      {flipped ? (
                        <>
                          <RotateCcw className="h-3.5 w-3.5 text-zinc-500" />
                          <span>点击翻回正面</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5 text-sky-400" />
                          <span className="text-zinc-400 group-hover:text-zinc-200">
                            先在脑中回想释义，再点击翻面
                          </span>
                        </>
                      )}
                    </span>
                    <span className="hidden font-mono text-[10px] text-zinc-600 sm:inline">
                      Space
                    </span>
                  </div>
                </div>
              </div>

              {error && (
                <div className="rounded-xl bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-300">
                  {error}
                </div>
              )}

              {/* 3 Large Touch-Target Rating Buttons */}
              <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void handleRate('forgot')}
                  className="flex min-h-[58px] flex-col items-center justify-center gap-0.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-2 py-2 text-rose-200 transition hover:bg-rose-500/18 active:scale-[0.97] disabled:opacity-50"
                >
                  <span className="flex items-center gap-1 text-sm font-semibold">
                    {submitting === 'forgot' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5 text-rose-400" />
                    )}
                    <span>忘记</span>
                  </span>
                  <span className="font-mono text-[10px] text-rose-300/75">
                    重置 · 明天
                  </span>
                </button>

                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void handleRate('fuzzy')}
                  className="flex min-h-[58px] flex-col items-center justify-center gap-0.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-2 py-2 text-amber-200 transition hover:bg-amber-500/18 active:scale-[0.97] disabled:opacity-50"
                >
                  <span className="flex items-center gap-1 text-sm font-semibold">
                    {submitting === 'fuzzy' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <HelpCircle className="h-3.5 w-3.5 text-amber-400" />
                    )}
                    <span>模糊</span>
                  </span>
                  <span className="font-mono text-[10px] text-amber-300/75">
                    保持 · 明天
                  </span>
                </button>

                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void handleRate('know')}
                  className="flex min-h-[58px] flex-col items-center justify-center gap-0.5 rounded-xl bg-emerald-500 px-2 py-2 text-zinc-950 shadow-[0_8px_20px_-8px_rgba(16,185,129,0.55)] transition hover:bg-emerald-400 active:scale-[0.97] disabled:opacity-50"
                >
                  <span className="flex items-center gap-1 text-sm font-bold">
                    {submitting === 'know' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    <span>秒认</span>
                  </span>
                  <span className="font-mono text-[10px] font-semibold text-zinc-900/80">
                    进阶 · +{knowNextStep.intervalDays}天
                  </span>
                </button>
              </div>

              {/* Desktop Keyboard Shortcuts Bar */}
              <div className="hidden items-center justify-center gap-4 pt-0.5 font-mono text-[10px] text-zinc-500 sm:flex">
                <span>
                  <kbd className="rounded bg-zinc-900 px-1.5 py-0.5 text-zinc-300">
                    Space
                  </kbd>{' '}
                  翻面
                </span>
                <span>
                  <kbd className="rounded bg-zinc-900 px-1.5 py-0.5 text-zinc-300">
                    1
                  </kbd>{' '}
                  忘记
                </span>
                <span>
                  <kbd className="rounded bg-zinc-900 px-1.5 py-0.5 text-zinc-300">
                    2
                  </kbd>{' '}
                  模糊
                </span>
                <span>
                  <kbd className="rounded bg-zinc-900 px-1.5 py-0.5 text-zinc-300">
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
