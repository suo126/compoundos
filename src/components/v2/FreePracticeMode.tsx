'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, RotateCcw, Shuffle } from 'lucide-react';
import {
  DEFAULT_FREE_PRACTICE_COUNT,
  advanceFreePractice,
  createFreePracticeSession,
  getCurrentFreePracticeCard,
  resolveFreePracticeKey,
  type FreePracticeAction,
  type FreePracticeSession,
} from '@/lib/v2/free-practice';
import { OUTPUT_SOURCE_LABELS, type KnowledgeCard } from '@/lib/v2/output';
import { V24_ASSETS } from '@/lib/v2/v24';
import { ClayIcon } from './ClayIcon';
import { AssetIcon } from './V2Media';
import { Button, SectionLabel, Tag, cx } from './ui';

interface FreePracticeModeProps {
  cards: readonly KnowledgeCard[];
  onExit: () => void;
  onGoOutput?: () => void;
}

/**
 * 碎片时间「自由抽练」模式：
 * 完全在本地组件状态内运行，只读知识卡片，不触碰任何远端写接口或正式排程。
 */
export function FreePracticeMode({ cards, onExit, onGoOutput }: FreePracticeModeProps) {
  const [session, setSession] = useState<FreePracticeSession<KnowledgeCard>>(() =>
    createFreePracticeSession(cards, DEFAULT_FREE_PRACTICE_COUNT),
  );
  const [revealed, setRevealed] = useState(false);
  const [justRequeuedSingle, setJustRequeuedSingle] = useState(false);

  const current = getCurrentFreePracticeCard(session);

  const startFreshRound = useCallback(() => {
    setSession(createFreePracticeSession(cards, DEFAULT_FREE_PRACTICE_COUNT));
    setRevealed(false);
    setJustRequeuedSingle(false);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [cards]);

  const handleReveal = useCallback(() => {
    setRevealed(true);
    setJustRequeuedSingle(false);
  }, []);

  const handleAction = useCallback(
    (action: FreePracticeAction) => {
      if (!current) return;
      const isSingleAgain = action === 'again' && session.queue.length === 1;
      setSession((prev) => advanceFreePractice(prev, action));
      setRevealed(false);
      setJustRequeuedSingle(isSingleAgain);
    },
    [current, session.queue.length],
  );

  useEffect(() => {
    if (!current || session.finished) return;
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

      const action = resolveFreePracticeKey({
        key: e.key,
        revealed,
        editable,
        onControl,
        dialogOpen,
        ctrlOrMeta: e.ctrlKey || e.metaKey,
        alt: e.altKey,
      });
      if (!action) return;
      e.preventDefault();
      if (action === 'reveal') {
        handleReveal();
        return;
      }
      handleAction(action);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [current, handleAction, handleReveal, revealed, session.finished]);

  // 卡片库为空：温和提示并返回
  if (cards.length === 0 || session.total === 0) {
    return (
      <div className="max-w-[640px] pt-2">
        <PracticeHeader />
        <PracticeBanner />
        <div className="mt-5 rounded-[24px] bg-v2-surface p-6 shadow-[var(--v2-shadow-card)]">
          <AssetIcon src={V24_ASSETS.reviewCards} size={52} className="mb-3 rounded-[14px]" />
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-v2-ink">还没有卡片，先去写一条输出</h2>
          <p className="mt-2 text-[15px] leading-[1.6] text-v2-ink-2">
            写下你的思考并存入知识库后，随时都可以来自由抽几张温习。
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button
              size="md"
              variant="secondary"
              icon={<ArrowLeft aria-hidden className="h-4 w-4" />}
              onClick={onExit}
              className="min-w-11"
            >
              回到复习
            </Button>
            {onGoOutput && (
              <Button size="md" onClick={onGoOutput} className="min-w-11">
                去写输出
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 本轮自由练习完成态
  if (session.finished || !current) {
    return (
      <div className="max-w-[640px] pt-2">
        <PracticeHeader />
        <PracticeBanner />
        <div className="mt-5 rounded-[24px] bg-v2-surface p-6 shadow-[var(--v2-shadow-card)]">
          <AssetIcon src={V24_ASSETS.reviewCards} size={52} className="mb-3 rounded-[14px]" />
          <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-v2-ink">
            这一轮自由练习过完了 · <span className="v2-num">{session.total}</span> 张 · 正式排程没动
          </h2>
          <p className="mt-2 text-[15px] leading-[1.6] text-v2-ink-2">
            {session.requeuedCount > 0 ? (
              <>
                本轮有 <span className="v2-num">{session.requeuedCount}</span> 次重看，现在都顺利过了一遍。
              </>
            ) : (
              '碎片时间轻翻一遍，正式复习节奏保持原样。'
            )}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button
              size="md"
              icon={<Shuffle aria-hidden className="h-4 w-4" />}
              onClick={startFreshRound}
              className="min-w-11"
            >
              再来一轮
            </Button>
            <Button
              size="md"
              variant="secondary"
              icon={<ArrowLeft aria-hidden className="h-4 w-4" />}
              onClick={onExit}
              className="min-w-11"
            >
              回到复习
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const trimmedOriginal = current.original.trim();
  const trimmedCore = current.core.trim();
  const showOriginal = Boolean(trimmedOriginal && trimmedOriginal !== trimmedCore);
  const trimmedCorrection = current.correction.trim();

  return (
    <div className="max-w-[640px] pt-2">
      <PracticeHeader />
      <PracticeBanner />

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <AssetIcon src={V24_ASSETS.reviewCards} size={22} />
          <p className="v2-num shrink-0 text-[14px] text-v2-ink-3">
            已过 {session.completed} / 本轮 {session.total} 张
          </p>
          <div aria-hidden className="flex shrink-0 gap-1">
            {Array.from({ length: session.total }, (_, idx) => (
              <span
                key={idx}
                className={cx(
                  'h-1.5 w-3.5 rounded-full sm:w-5',
                  idx < session.completed
                    ? 'bg-v2-forest'
                    : idx === session.completed
                      ? 'bg-v2-terra'
                      : 'bg-v2-well',
                )}
              />
            ))}
          </div>
        </div>

        <Button
          size="md"
          variant="secondary"
          icon={<ArrowLeft aria-hidden className="h-4 w-4" />}
          onClick={onExit}
          className="min-w-11"
        >
          结束自由练习
        </Button>
      </div>

      <div key={`${current.id}-${session.step}`} className="mt-6">
        <div className="flex flex-wrap items-center gap-1.5">
          <Tag>{OUTPUT_SOURCE_LABELS[current.source]}</Tag>
          {current.tags.slice(0, 2).map((t) => (
            <Tag key={t} tone="accent">
              {t}
            </Tag>
          ))}
        </div>

        <h2 className="v2-serif-title mt-3 text-[22px] text-v2-ink">{current.review_question}</h2>

        {current.ref && (
          <p className="mt-1.5 text-[13px] text-v2-ink-3">来自「{current.ref}」</p>
        )}

        <p className="mt-2 hidden text-[12px] text-v2-ink-3 md:block">
          快捷键：<span className="hidden md:inline">Space 翻面 · 1 再看看 · 2 记住了</span>
        </p>

        {!revealed ? (
          <div className="mt-5">
            <div className="rounded-[24px] bg-v2-surface px-5 py-6 shadow-[var(--v2-shadow-card)]">
              <p className="v2-serif text-[15px] text-v2-ink-2">
                {justRequeuedSingle
                  ? '本轮只剩这一张，先在心里重新理一遍，再翻面核对。'
                  : '先别翻面，在心里用自己的话答一遍。'}
              </p>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button size="lg" onClick={handleReveal} className="min-w-[160px]">
                翻面看答案
              </Button>
              <Button
                size="lg"
                variant="ghost"
                onClick={onExit}
                className="min-w-11"
              >
                回到正式复习
              </Button>
            </div>
          </div>
        ) : (
          <div className="v2-rise mt-6">
            <div className="v2-card-stack">
              <span aria-hidden className="v2-card-stack-back-2" />
              <span aria-hidden className="v2-card-stack-back-1" />
              <article className="v2-flip-spring relative z-10 rounded-[24px] border border-v2-line bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]">
                <h3 className="v2-serif-title text-[17px] text-v2-ink">{current.title}</h3>
                <p className="v2-serif mt-2 text-[15px] text-v2-ink">{current.core}</p>

                {showOriginal && (
                  <div className="mt-4 border-t border-v2-line pt-4">
                    <h4 className="text-[13px] font-semibold text-v2-ink-3">当时原话</h4>
                    <p className="v2-serif mt-1 whitespace-pre-wrap text-[14px] text-v2-ink-2">
                      {trimmedOriginal}
                    </p>
                  </div>
                )}

                {trimmedCorrection && (
                  <div className="mt-4 border-t border-v2-line pt-4">
                    <h4 className="text-[13px] font-semibold text-v2-ink-3">纠正</h4>
                    <p className="v2-serif mt-1 text-[14px] text-v2-ink-2">{trimmedCorrection}</p>
                  </div>
                )}
              </article>
            </div>

            <div className="mt-7">
              <SectionLabel>这张感觉如何？（仅本轮本地排练）</SectionLabel>
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleAction('again')}
                  className="v2-tactile-btn flex min-h-[64px] min-w-11 flex-col items-center justify-center rounded-[18px] bg-v2-well px-4 py-3 text-center text-v2-ink hover:brightness-[0.97] active:brightness-95"
                >
                  <span className="inline-flex items-center gap-1.5 text-[16px] font-semibold">
                    <RotateCcw aria-hidden className="h-4 w-4 text-v2-ink-2" />
                    再看看
                  </span>
                  <span className="mt-0.5 text-[12px] text-v2-ink-3">
                    {session.queue.length === 1 ? '留在本轮再过' : '放回本轮队尾'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => handleAction('remembered')}
                  className="v2-tactile-btn flex min-h-[64px] min-w-11 flex-col items-center justify-center rounded-[18px] bg-v2-forest-soft px-4 py-3 text-center text-v2-forest hover:brightness-[0.97] active:brightness-95"
                >
                  <span className="text-[16px] font-semibold">记住了</span>
                  <span className="mt-0.5 text-[12px] opacity-85">
                    {session.queue.length === 1 ? '完成本轮练习' : '过下一张'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function PracticeHeader() {
  return (
    <div className="mb-3 flex items-center gap-2">
      <ClayIcon name="book" size={22} />
      <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-v2-ink">自由练习</h2>
    </div>
  );
}

function PracticeBanner() {
  return (
    <div
      role="status"
      className="inline-flex min-h-11 items-center gap-2 rounded-full bg-v2-terra-soft px-4 py-2 text-[13px] font-medium text-v2-accent-ink"
    >
      <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-v2-terra" />
      <span>自由练习 · 不改动 FSRS 正式排程</span>
    </div>
  );
}
