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
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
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
        const nextCombo =
          rating === 'know' ? combo + 1 : rating === 'forgot' ? 0 : combo;
        const nextMaxCombo = Math.max(maxCombo, nextCombo);
        const nextCardXp = cardXp + data.xp_earned;
        const remainingQueue = queue.slice(1);

        setSlidingOut(rating === 'know' ? 'right' : 'left');
        await new Promise((resolve) => window.setTimeout(resolve, 175));

        setQueue(remainingQueue);
        setKnowCount(nextKnow);
        setFuzzyCount(nextFuzzy);
        setForgotCount(nextForgot);
        setCombo(nextCombo);
        setMaxCombo(nextMaxCombo);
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
      combo,
      currentCard,
      forgotCount,
      fuzzyCount,
      knowCount,
      maxCombo,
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
      aria-label="SRS 闪卡竞技场"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#090b12]/82 p-0 sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleRequestClose();
        }
      }}
    >
      <div className="surface-elevated flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border-b-[3px] border-b-black/55 sm:rounded-2xl">
        {/* Header with Live Session Mango Combo Badge */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-sm font-extrabold text-[#f7f8fc]">
                {deckHeaderName}
              </h2>
              {totalCount > 0 && (
                <span className="rounded-full border border-white/[0.1] bg-[#131621] px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#c4cbe0]">
                  {Math.min(reviewedCount + (currentCard ? 1 : 0), totalCount)} / {totalCount}
                </span>
              )}
            </div>
            <p className="mt-0.5 truncate text-[11px] text-[#98a2be]">
              {isPracticeAhead ? '今日到期已清空 · 提前巩固' : 'SRS 闪卡记忆冲刺'}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Live Session Mango Combo Badge */}
            <span
              key={`combo-${combo}`}
              className={`inline-flex items-center gap-1 rounded-full border border-[#ffb627]/38 bg-[#ffb627]/15 px-2.5 py-1 text-[11.5px] font-extrabold tabular-nums text-[#ffd06b] ${
                combo > 0 ? 'animate-xp-pop' : ''
              }`}
            >
              <Zap className="h-3 w-3 fill-[#ffb627] text-[#ffb627]" />
              <span>Combo ×{combo}</span>
            </span>

            {cardXp + bonusXp > 0 && (
              <span className="hidden font-mono text-xs font-extrabold tabular-nums text-[#2dd4a8] sm:inline">
                +{cardXp + bonusXp} XP
              </span>
            )}

            <button
              type="button"
              onClick={handleRequestClose}
              aria-label="关闭滑卡弹窗"
              className="btn-secondary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-[#c4cbe0] sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Rounded Progress Track */}
        <div className="h-1 w-full shrink-0 bg-[#131621]">
          <div
            className="h-full bg-gradient-to-r from-[#2dd4a8] to-[#4da6ff] transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {/* Main Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 pb-safe">
          {!currentCard && !isCompleted ? (
            <div className="flex min-h-[240px] flex-col items-center justify-center text-center">
              <h3 className="text-sm font-extrabold text-[#f7f8fc]">
                本词库暂无可复习词卡
              </h3>
              <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#aeb6cc]">
                先粘贴导入一批单词，即可随时开启 SRS 闪卡冲刺。
              </p>
              <button
                type="button"
                onClick={() => onClose(false)}
                className="btn-secondary mt-5 inline-flex min-h-[40px] items-center justify-center rounded-xl px-5 text-xs"
              >
                返回词库
              </button>
            </div>
          ) : isCompleted ? (
            <div className="flex min-h-[280px] flex-col items-center justify-center py-4 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#2dd4a8]/35 bg-[#2dd4a8]/15 text-[#2dd4a8]">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <h3 className="text-base font-extrabold tracking-tight text-[#f7f8fc]">
                本轮 <span className="tabular-nums">{reviewedCount}</span> 词复习完成
              </h3>
              <p className="mt-1 text-xs text-[#aeb6cc]">
                遗忘间隔已自动更新{maxCombo > 1 ? ` · 最高连击 Combo ×${maxCombo}` : ''}
              </p>

              <div className="mt-5 grid w-full max-w-sm grid-cols-3 gap-2.5">
                <div className="tactile-well rounded-xl px-3 py-2.5">
                  <div className="text-lg font-extrabold tabular-nums text-[#2dd4a8]">
                    {knowCount}
                  </div>
                  <div className="text-[11px] font-semibold text-[#aeb6cc]">秒懂</div>
                </div>
                <div className="tactile-well rounded-xl px-3 py-2.5">
                  <div className="text-lg font-extrabold tabular-nums text-[#ffb627]">
                    {fuzzyCount}
                  </div>
                  <div className="text-[11px] font-semibold text-[#aeb6cc]">有点印象</div>
                </div>
                <div className="tactile-well rounded-xl px-3 py-2.5">
                  <div className="text-lg font-extrabold tabular-nums text-[#ff8080]">
                    {forgotCount}
                  </div>
                  <div className="text-[11px] font-semibold text-[#aeb6cc]">重学</div>
                </div>
              </div>

              <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-[#ffb627]/35 bg-[#ffb627]/14 px-3 py-1 text-xs font-extrabold tabular-nums text-[#ffd170]">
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
                className="btn-primary mt-5 inline-flex min-h-[42px] w-full max-w-xs items-center justify-center rounded-xl px-5 text-xs disabled:opacity-50"
              >
                完成并返回
              </button>
            </div>
          ) : currentCard && activeDeckMeta ? (
            <div className="space-y-4">
              {/* Tactile Stacked 3D-Lip SRS Card Stage */}
              <div className="relative pb-3.5">
                {queue.length > 2 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-4 bottom-0 h-6 rounded-2xl border border-white/[0.06] border-b-2 border-b-black/48 bg-[#161926]"
                  />
                )}
                {queue.length > 1 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-2 bottom-1.5 h-6 rounded-2xl border border-white/[0.09] border-b-[2.5px] border-b-black/50 bg-[#1b2030]"
                  />
                )}

                <div
                  key={currentCard.id}
                  className={`animate-card-enter relative z-10 transition-[transform,opacity] duration-180 ${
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
                    className={`group relative flex min-h-[256px] w-full cursor-pointer select-none flex-col justify-between rounded-2xl border border-b-[4px] border-b-black/55 p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_10px_22px_rgba(5,7,15,0.42)] transition active:translate-y-[1px] sm:min-h-[276px] sm:p-6 ${
                      flipped
                        ? 'border-[#2dd4a8]/42 bg-gradient-to-b from-[#223045] to-[#1b2435]'
                        : 'border-white/[0.14] bg-gradient-to-b from-[#272c42] to-[#1e2234] hover:border-[#4da6ff]/42'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${activeDeckMeta.accentBorder} ${activeDeckMeta.accentBg} ${activeDeckMeta.accentText}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${activeDeckMeta.dotColor}`}
                          />
                          {activeDeckMeta.name}
                        </span>
                        <span className="rounded-md bg-white/[0.08] px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#c4cbe0]">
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
                        className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-[#c4cbe0] sm:min-h-0 sm:min-w-0 sm:h-9 sm:w-9"
                      >
                        <Volume2 className="h-4 w-4 text-[#4da6ff]" />
                      </button>
                    </div>

                    {!flipped ? (
                      <div className="my-6 flex flex-col items-center justify-center text-center">
                        <div className="break-words text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                          {currentCard.word}
                        </div>
                        {currentCard.phonetic && (
                          <div className="mt-2 font-mono text-sm text-[#9ec9ff]">
                            {currentCard.phonetic}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="my-4 space-y-3.5 text-left">
                        <div className="border-b border-white/[0.08] pb-2.5">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="text-xl font-extrabold tracking-tight text-white">
                              {currentCard.word}
                            </span>
                            {currentCard.phonetic && (
                              <span className="font-mono text-xs text-[#9ec9ff]">
                                {currentCard.phonetic}
                              </span>
                            )}
                          </div>
                        </div>

                        <div>
                          <div className="mb-1 text-[11px] font-bold text-[#ffb627]">
                            核心释义
                          </div>
                          <p className="text-[15px] font-extrabold leading-relaxed text-[#7df0d0]">
                            {currentCard.meaning ||
                              '暂未录入释义（可尝试直接造句回忆）'}
                          </p>
                        </div>

                        {currentCard.example && (
                          <div className="tactile-well rounded-xl px-3.5 py-2.5">
                            <p className="text-xs leading-relaxed text-[#dbe2f4]">
                              {currentCard.example}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex items-center justify-between border-t border-white/[0.08] pt-2.5 text-[11.5px]">
                      <span className="inline-flex items-center gap-1.5 font-bold text-[#a9cfff]">
                        {flipped ? (
                          <>
                            <RotateCcw className="h-3.5 w-3.5" />
                            <span>点击翻回正面</span>
                          </>
                        ) : (
                          <>
                            <Eye className="h-3.5 w-3.5" />
                            <span>先在脑中回想，点击翻面看释义</span>
                          </>
                        )}
                      </span>
                      <span className="font-mono text-[10.5px] font-semibold text-[#98a2be]">
                        {flipped ? '释义面' : '正面'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {error && (
                <div className="rounded-xl border border-[#ff5c5c]/32 bg-[#ff5c5c]/[0.09] px-3 py-2 text-xs text-[#ff9494]">
                  {error}
                </div>
              )}

              {/* 3 Tactile Rating Keycaps: 重学 (Coral) / 有点印象 (Mango) / 秒懂 (Mint) */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void handleRate('forgot')}
                  className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-[11px] border border-[#ff5c5c]/36 border-b-[3px] border-b-[#1a0c11] bg-gradient-to-b from-[#3c222b] to-[#2e1921] px-2 text-[#ff9c9c] transition hover:brightness-110 active:translate-y-[2px] disabled:opacity-50"
                >
                  <span className="flex items-center gap-1 text-[13px] font-extrabold">
                    {submitting === 'forgot' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" />
                    )}
                    <span>重学</span>
                  </span>
                  <span className="text-[10.5px] font-medium text-[#e0b8be]">
                    明天重置
                  </span>
                </button>

                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void handleRate('fuzzy')}
                  className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-[11px] border border-[#ffb627]/36 border-b-[3px] border-b-[#1b1409] bg-gradient-to-b from-[#3d311c] to-[#2e2414] px-2 text-[#ffd273] transition hover:brightness-110 active:translate-y-[2px] disabled:opacity-50"
                >
                  <span className="flex items-center gap-1 text-[13px] font-extrabold">
                    {submitting === 'fuzzy' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <HelpCircle className="h-3.5 w-3.5" />
                    )}
                    <span>有点印象</span>
                  </span>
                  <span className="text-[10.5px] font-medium text-[#e0cca5]">
                    明天巩固
                  </span>
                </button>

                <button
                  type="button"
                  disabled={submitting !== null}
                  onClick={() => void handleRate('know')}
                  className="btn-mint flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-2 disabled:opacity-50"
                >
                  <span className="flex items-center gap-1 text-[13px] font-extrabold">
                    {submitting === 'know' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5 stroke-[2.8]" />
                    )}
                    <span>秒懂</span>
                  </span>
                  <span className="font-mono text-[10.5px] font-bold tabular-nums text-[#081e18]/75">
                    +{knowNextStep.intervalDays} 天
                  </span>
                </button>
              </div>

              <div className="hidden items-center justify-center gap-4 pt-0.5 font-mono text-[10.5px] text-[#98a2be] sm:flex">
                <span>
                  <kbd className="rounded border border-white/[0.1] bg-[#131621] px-1.5 py-0.5 text-[#c4cbe0]">
                    Space
                  </kbd>{' '}
                  翻面
                </span>
                <span>
                  <kbd className="rounded border border-white/[0.1] bg-[#131621] px-1.5 py-0.5 text-[#c4cbe0]">
                    1
                  </kbd>{' '}
                  重学
                </span>
                <span>
                  <kbd className="rounded border border-white/[0.1] bg-[#131621] px-1.5 py-0.5 text-[#c4cbe0]">
                    2
                  </kbd>{' '}
                  有点印象
                </span>
                <span>
                  <kbd className="rounded border border-white/[0.1] bg-[#131621] px-1.5 py-0.5 text-[#c4cbe0]">
                    3
                  </kbd>{' '}
                  秒懂
                </span>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
