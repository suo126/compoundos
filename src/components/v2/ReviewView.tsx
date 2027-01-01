'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Shuffle, Sparkles } from 'lucide-react';
import { rateCard, recallFeedback, type ReviewRating } from '@/lib/v2/client';
import {
  CALM_REVIEW_ROUND_SIZE,
  calmRoundHeadline,
  pickCalmRoundIds,
  summarizeRound,
} from '@/lib/v2/calm-review';
import { OUTPUT_SOURCE_LABELS, type KnowledgeCard, type RecallResult } from '@/lib/v2/output';
import { incrementReviewsDone } from '@/lib/v2/review-log';
import { resolveReviewKey } from '@/lib/v2/shortcuts';
import { V24_ASSETS } from '@/lib/v2/v24';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { useV2 } from './context';
import { BlindBoxSheet } from './BlindBoxSheet';
import { FreePracticeMode } from './FreePracticeMode';
import { AssetIcon } from './V2Media';
import { Button, SectionLabel, Spinner, Tag, cx, relativeDay } from './ui';

const RATINGS: Array<{ id: ReviewRating; label: string; hint: string }> = [
  { id: 'forgot', label: '忘了', hint: '明天再来' },
  { id: 'hard', label: '模糊', hint: '过几天' },
  { id: 'remembered', label: '记得', hint: '拉长间隔' },
];

interface RoundSnapshot {
  ids: string[];
  totalDue: number;
}

export function ReviewView() {
  const { data, loading, loadError, refresh, navigate, toast } = useV2();
  // 进入本轮时锁定本轮队列（>8 张时展示「今日先看前 8 张」减压分组），绝不修改未复习卡片的 FSRS 排程
  const [roundSnapshot, setRoundSnapshot] = useState<RoundSnapshot | null>(null);
  const [done, setDone] = useState<Record<string, ReviewRating>>({});
  const [sessionDoneIds, setSessionDoneIds] = useState<string[]>([]);
  const [blindBoxOpen, setBlindBoxOpen] = useState(false);
  const [freePracticeOpen, setFreePracticeOpen] = useState(false);

  const dueCards = useMemo(
    () => (data?.cards ?? []).filter((c) => c.srs.is_due).sort((a, b) => a.srs.next_review_date.localeCompare(b.srs.next_review_date)),
    [data?.cards],
  );
  const dueIds = useMemo(() => dueCards.map((c) => c.id), [dueCards]);

  const sessionDoneSet = useMemo(() => {
    const set = new Set(sessionDoneIds);
    for (const id of Object.keys(done)) set.add(id);
    return set;
  }, [sessionDoneIds, done]);

  const activeRoundIds = useMemo(
    () => roundSnapshot?.ids ?? pickCalmRoundIds(dueIds, sessionDoneSet, CALM_REVIEW_ROUND_SIZE),
    [roundSnapshot, dueIds, sessionDoneSet],
  );
  const roundTotalDue = roundSnapshot?.totalDue ?? dueIds.filter((id) => !sessionDoneSet.has(id)).length;
  const calmHeadline = calmRoundHeadline(roundTotalDue);

  const queue = useMemo(() => {
    const byId = new Map((data?.cards ?? []).map((c) => [c.id, c]));
    return activeRoundIds.map((id) => byId.get(id)).filter((c): c is KnowledgeCard => Boolean(c));
  }, [activeRoundIds, data?.cards]);

  const current = queue.find((c) => !done[c.id]) ?? null;
  const doneCount = queue.filter((c) => Boolean(done[c.id])).length;
  const remainingDueIds = useMemo(
    () => dueIds.filter((id) => !sessionDoneSet.has(id)),
    [dueIds, sessionDoneSet],
  );
  const roundStatus = summarizeRound(queue.length, doneCount, remainingDueIds.length);

  function startNextRound() {
    const nextDueIds = dueIds.filter((id) => !sessionDoneSet.has(id));
    const nextIds = pickCalmRoundIds(nextDueIds, sessionDoneSet, CALM_REVIEW_ROUND_SIZE);
    setRoundSnapshot({ ids: nextIds, totalDue: nextDueIds.length });
    setDone({});
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (loading && !data) {
    return (
      <div aria-hidden className="max-w-[640px] space-y-3 pt-4">
        <div className="v2-skeleton h-5 w-32" />
        <div className="v2-skeleton h-24 w-full" />
      </div>
    );
  }

  if (!loading && !data && loadError) {
    return (
      <div className="max-w-[640px] pt-6">
        <p className="text-[15px] text-v2-ink-2">卡片没加载出来：{loadError}</p>
        <Button variant="secondary" className="mt-4" onClick={() => void refresh()}>
          重试
        </Button>
      </div>
    );
  }

  if (freePracticeOpen) {
    return (
      <FreePracticeMode
        cards={data?.cards ?? []}
        onExit={() => setFreePracticeOpen(false)}
        onGoOutput={() => {
          setFreePracticeOpen(false);
          navigate('output');
        }}
      />
    );
  }

  if (!current) {
    if (roundStatus === 'calm-round-done') {
      return (
        <div className="max-w-[640px] pt-2">
          <div className="rounded-[24px] bg-v2-surface p-6 shadow-[var(--v2-shadow-card)]">
            <AssetIcon src={V24_ASSETS.reviewCards} size={52} className="mb-3 rounded-[14px]" />
            <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-v2-ink">这一小轮清完了</h2>
            <p className="mt-2 text-[15px] leading-[1.6] text-v2-ink-2">
              先休息一下，或者继续下一组
            </p>
            {doneCount > 0 && (
              <ul className="mt-5 divide-y divide-v2-line border-y border-v2-line">
                {queue.map((c) => {
                  const rId = done[c.id];
                  return (
                    <li key={c.id} className="flex items-center justify-between gap-3 py-3 text-[14px]">
                      <span className="min-w-0 truncate text-v2-ink">{c.title}</span>
                      <span
                        className={cx(
                          'shrink-0 font-medium',
                          rId === 'remembered' ? 'text-v2-forest' : 'text-v2-ink-3',
                        )}
                      >
                        {RATINGS.find((r) => r.id === rId)?.label}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <Button size="md" onClick={startNextRound}>
                再来一组
              </Button>
              <Button variant="secondary" onClick={() => navigate('output')}>
                去写输出
              </Button>
              <Button
                size="md"
                variant="secondary"
                icon={<Shuffle aria-hidden className="h-4 w-4 text-v2-ink-2" />}
                onClick={() => setFreePracticeOpen(true)}
              >
                自由练几张
              </Button>
              <Button
                size="md"
                variant="secondary"
                icon={<AssetIcon src={V24_ASSETS.reviewDice} size={18} />}
                onClick={() => setBlindBoxOpen(true)}
              >
                抽一张盲盒
              </Button>
            </div>
          </div>
          <BlindBoxSheet open={blindBoxOpen} onClose={() => setBlindBoxOpen(false)} />
        </div>
      );
    }

    const upcoming = (data?.cards ?? [])
      .filter((c) => !c.srs.is_due)
      .sort((a, b) => a.srs.next_review_date.localeCompare(b.srs.next_review_date))[0];
    return (
      <div className="max-w-[640px] pt-2">
        <div className="rounded-[24px] bg-v2-surface p-6 shadow-[var(--v2-shadow-card)]">
          <AssetIcon src={V24_ASSETS.reviewCards} size={52} className="mb-3 rounded-[14px]" />
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-v2-ink">{doneCount > 0 ? `今天复习完了，${doneCount} 张` : '今天没有到期的卡片'}</h2>
          <p className="mt-2 text-[15px] leading-[1.6] text-v2-ink-2">
            {upcoming && data
              ? `下一张「${upcoming.title}」${relativeDay(upcoming.srs.next_review_date, data.today)}到期。`
              : '先去写几条输出，卡片会按遗忘曲线自动排进来。'}
          </p>
          {doneCount > 0 && (
            <ul className="mt-5 divide-y divide-v2-line border-y border-v2-line">
              {queue.map((c) => {
                const rId = done[c.id];
                return (
                  <li key={c.id} className="flex items-center justify-between gap-3 py-3 text-[14px]">
                    <span className="min-w-0 truncate text-v2-ink">{c.title}</span>
                    <span
                      className={cx(
                        'shrink-0 font-medium',
                        rId === 'remembered' ? 'text-v2-forest' : 'text-v2-ink-3',
                      )}
                    >
                      {RATINGS.find((r) => r.id === rId)?.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => navigate('output')}>
              去写输出
            </Button>
            <Button
              size="md"
              variant="secondary"
              icon={<Shuffle aria-hidden className="h-4 w-4 text-v2-ink-2" />}
              onClick={() => setFreePracticeOpen(true)}
            >
              自由练几张
            </Button>
            <Button
              size="md"
              variant="secondary"
              icon={<AssetIcon src={V24_ASSETS.reviewDice} size={18} />}
              onClick={() => setBlindBoxOpen(true)}
            >
              抽一张盲盒
            </Button>
          </div>
        </div>
        <BlindBoxSheet open={blindBoxOpen} onClose={() => setBlindBoxOpen(false)} />
      </div>
    );
  }

  const position = queue.findIndex((c) => c.id === current.id) + 1;

  return (
    <div className="max-w-[640px] pt-2">
      {calmHeadline && (
        <p className="v2-num mb-3 text-[13px] text-v2-ink-2">{calmHeadline}</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <AssetIcon src={V24_ASSETS.reviewCards} size={22} />
          <p className="v2-num shrink-0 text-[14px] text-v2-ink-3">
            {calmHeadline
              ? `第 ${position} 张 / 本轮 ${queue.length} 张`
              : `第 ${position} 张 / 共 ${queue.length} 张`}
          </p>
          <div aria-hidden className="flex shrink-0 gap-1">
            {queue.map((c) => (
              <span
                key={c.id}
                className={cx(
                  'h-1.5 w-3.5 rounded-full sm:w-5',
                  done[c.id] ? 'bg-v2-forest' : c.id === current.id ? 'bg-v2-terra' : 'bg-v2-well',
                )}
              />
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="md"
            variant="secondary"
            icon={<Shuffle aria-hidden className="h-4 w-4 text-v2-ink-2" />}
            onClick={() => setFreePracticeOpen(true)}
          >
            自由练几张
          </Button>
          <Button
            size="md"
            variant="secondary"
            icon={<AssetIcon src={V24_ASSETS.reviewDice} size={18} />}
            onClick={() => setBlindBoxOpen(true)}
          >
            抽一张盲盒
          </Button>
        </div>
      </div>
      <ReviewCardFlow
        key={current.id}
        card={current}
        onRated={async (rating) => {
          const snapshot: RoundSnapshot = roundSnapshot ?? {
            ids: queue.map((c) => c.id),
            totalDue: roundTotalDue,
          };
          const res = await rateCard(current.id, rating);
          if (!res.ok) {
            toast(`打分没存上：${res.error}`, 'error');
            return false;
          }
          if (data?.today) incrementReviewsDone(data.today);
          if (!roundSnapshot) setRoundSnapshot(snapshot);
          setDone((d) => ({ ...d, [current.id]: rating }));
          setSessionDoneIds((prev) => (prev.includes(current.id) ? prev : [...prev, current.id]));
          void refresh();
          return true;
        }}
      />
      <BlindBoxSheet open={blindBoxOpen} onClose={() => setBlindBoxOpen(false)} />
    </div>
  );
}

function ReviewCardFlow({
  card,
  onRated,
}: {
  card: KnowledgeCard;
  onRated: (rating: ReviewRating) => Promise<boolean>;
}) {
  const [answer, setAnswer] = useState('');
  const [revealed, setRevealed] = useState(false);
  const [feedback, setFeedback] = useState<RecallResult | null>(null);
  const [feedbackState, setFeedbackState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [rating, setRating] = useState<ReviewRating | null>(null);
  const rateLock = useSubmitLock();

  const reveal = useCallback(
    async (skipAnswer = false) => {
      setRevealed(true);
      if (skipAnswer || !answer.trim()) {
        setFeedback(null);
        return;
      }
      setFeedbackState('loading');
      const res = await recallFeedback({
        question: card.review_question,
        core: card.core,
        ...(card.correction ? { correction: card.correction } : {}),
        answer: answer.trim(),
      });
      if (res.ok) {
        setFeedback(res.data);
        setFeedbackState('idle');
      } else {
        setFeedbackState('error');
      }
    },
    [answer, card.core, card.correction, card.review_question],
  );

  const submitRating = useCallback(
    async (id: ReviewRating) => {
      if (rating !== null || !rateLock.tryLock()) return;
      setRating(id);
      try {
        const ok = await onRated(id);
        if (!ok) setRating(null);
      } finally {
        rateLock.release();
      }
    },
    [onRated, rateLock, rating],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const target = e.target instanceof HTMLElement ? e.target : null;
      const editable =
        target !== null &&
        (target instanceof HTMLTextAreaElement ||
          target instanceof HTMLInputElement ||
          target instanceof HTMLSelectElement ||
          target.isContentEditable);
      const onControl =
        target !== null &&
        target.closest('button, a[href], [role="button"], [role="tab"], [role="switch"]') !== null;
      const dialogOpen = document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
      const action = resolveReviewKey({
        key: e.key,
        revealed,
        hasAnswer: Boolean(answer.trim()),
        editable,
        onControl,
        dialogOpen,
        ctrlOrMeta: e.ctrlKey || e.metaKey,
        alt: e.altKey,
      });
      if (!action) return;
      if (action === 'reveal' || action === 'reveal-skip') {
        if (rating !== null) return;
        e.preventDefault();
        void reveal(action === 'reveal-skip');
        return;
      }
      e.preventDefault();
      void submitRating(action);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [answer, rating, reveal, revealed, submitRating]);

  const suggested: ReviewRating | null = feedback?.suggested ?? (revealed && !answer.trim() ? 'forgot' : null);

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center gap-1.5">
        <Tag>{OUTPUT_SOURCE_LABELS[card.source]}</Tag>
        {card.tags.slice(0, 2).map((t) => (
          <Tag key={t} tone="accent">
            {t}
          </Tag>
        ))}
      </div>
      <h2 className="v2-serif-title mt-3 text-[22px] text-v2-ink">{card.review_question}</h2>
      <p className="mt-2 hidden text-[12px] text-v2-ink-3 md:block">
        快捷键：<span className="hidden md:inline">Space 翻面 · 1–3 评分</span>
      </p>

      {!revealed ? (
        <div className="mt-5 rounded-[24px] bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]">
          <textarea
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder="先别看答案，用你自己的话答"
            aria-label="你的回答"
            rows={5}
            maxLength={1500}
            className="v2-serif block w-full resize-none rounded-[16px] border border-v2-line bg-v2-well px-4 py-3.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-terra"
          />
          <div className="mt-4 flex flex-col gap-2 sm:flex-row-reverse sm:justify-start">
            <Button size="lg" disabled={!answer.trim()} onClick={() => void reveal()} className="sm:min-w-[180px]">
              对照答案
            </Button>
            <Button size="lg" variant="ghost" onClick={() => void reveal(true)}>
              想不起来
            </Button>
          </div>
        </div>
      ) : (
        <div className="v2-rise mt-6">
          {answer.trim() && (
            <div>
              <SectionLabel>你的回答</SectionLabel>
              <p className="v2-serif mt-1 whitespace-pre-wrap text-[15px] text-v2-ink-2">{answer.trim()}</p>
            </div>
          )}

          <div className={cx('v2-card-stack', answer.trim() && 'mt-6')}>
            <span aria-hidden className="v2-card-stack-back-2" />
            <span aria-hidden className="v2-card-stack-back-1" />
            <article className="v2-flip-spring relative z-10 rounded-[24px] border border-v2-line bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]">
              <h3 className="v2-serif-title text-[17px] text-v2-ink">{card.title}</h3>
              <p className="v2-serif mt-2 text-[15px] text-v2-ink">{card.core}</p>
              {card.correction && (
                <div className="mt-4 border-t border-v2-line pt-4">
                  <h4 className="text-[13px] font-semibold text-v2-ink-3">纠正</h4>
                  <p className="v2-serif mt-1 text-[14px] text-v2-ink-2">{card.correction}</p>
                </div>
              )}
            </article>
          </div>

          {answer.trim() && (
            <div className="mt-4 flex min-h-11 items-start gap-2.5 rounded-[16px] bg-v2-well px-4 py-3 text-[14px] leading-[1.6]">
              <Sparkles aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-v2-terra" />
              {feedbackState === 'loading' && (
                <span className="flex items-center gap-2 text-v2-ink-3">
                  <Spinner /> AI 在对照…
                </span>
              )}
              {feedbackState === 'error' && <span className="text-v2-ink-3">AI 这次没回应，自己对照着打分吧。</span>}
              {feedbackState === 'idle' && feedback && <span className="text-v2-ink">{feedback.comment}</span>}
            </div>
          )}

          <div className="mt-7">
            <SectionLabel>掌握得怎么样？</SectionLabel>
            <div className="mt-3 grid grid-cols-3 gap-2.5">
              {RATINGS.map((r) => {
                const isSuggested = suggested === r.id;
                const isRemembered = r.id === 'remembered';
                return (
                  <button
                    key={r.id}
                    type="button"
                    disabled={rating !== null}
                    onClick={() => void submitRating(r.id)}
                    className={cx(
                      'v2-tactile-btn relative flex h-[68px] flex-col items-center justify-center rounded-[18px] text-center disabled:cursor-wait',
                      isSuggested
                        ? 'border border-v2-terra bg-v2-terra-soft text-v2-accent-ink'
                        : isRemembered
                          ? 'bg-v2-forest-soft text-v2-forest hover:brightness-[0.97]'
                          : 'bg-v2-surface text-v2-ink shadow-[var(--v2-shadow-subtle)] hover:bg-v2-well',
                      rating === r.id && 'opacity-70',
                    )}
                  >
                    <span className="text-[16px] font-semibold">{rating === r.id ? <Spinner className="mx-auto" /> : r.label}</span>
                    <span className={cx('mt-0.5 text-[12px]', isSuggested || isRemembered ? 'opacity-85' : 'text-v2-ink-3')}>
                      {isSuggested ? 'AI 建议' : r.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
