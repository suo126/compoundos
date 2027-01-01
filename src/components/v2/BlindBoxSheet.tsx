'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { rateCard, type ReviewRating } from '@/lib/v2/client';
import { OUTPUT_SOURCE_LABELS, type KnowledgeCard } from '@/lib/v2/output';
import { pickBlindBoxCard } from '@/lib/v2/v23';
import { V24_ASSETS } from '@/lib/v2/v24';
import { triggerParticleBurst } from '@/components/motion/MotionPrimitives';
import { useV2 } from './context';
import { AssetIcon } from './V2Media';
import { Button, Sheet, Spinner, Tag, cx } from './ui';

const RATINGS: ReadonlyArray<{ id: ReviewRating; label: string; hint: string }> = [
  { id: 'forgot', label: '忘了', hint: '明天再来' },
  { id: 'hard', label: '模糊', hint: '过几天' },
  { id: 'remembered', label: '记得', hint: '拉长间隔' },
];

export function BlindBoxSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;
  return <BlindBoxSheetInner onClose={onClose} />;
}

function BlindBoxSheetInner({ onClose }: { onClose: () => void }) {
  const { data, refresh, toast } = useV2();

  const allCards = useMemo(() => data?.cards ?? [], [data?.cards]);
  const dueCards = useMemo(() => allCards.filter((c) => c.srs.is_due), [allCards]);
  const isDueMode = dueCards.length > 0;
  const pool = isDueMode ? dueCards : allCards;

  const [currentId, setCurrentId] = useState<string | null>(() => {
    const first = pickBlindBoxCard(pool, []);
    return first?.id ?? null;
  });
  const [seenIds, setSeenIds] = useState<string[]>(() => (currentId ? [currentId] : []));
  const [drawnCount, setDrawnCount] = useState<number>(() => (currentId ? 1 : 0));
  const [revealed, setRevealed] = useState(false);
  const [ratingBusy, setRatingBusy] = useState<ReviewRating | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);

  const currentCard: KnowledgeCard | null = useMemo(() => {
    if (!currentId) return null;
    return allCards.find((c) => c.id === currentId) ?? null;
  }, [allCards, currentId]);

  const drawNext = useCallback(
    (sourcePool: readonly KnowledgeCard[], prevSeen: readonly string[], prevId: string | null) => {
      if (sourcePool.length === 0) {
        setCurrentId(null);
        setRevealed(false);
        return;
      }
      let next = pickBlindBoxCard(sourcePool, prevSeen);
      let nextSeen = [...prevSeen];
      if (!next) {
        // 本轮全部抽完，重置排除集；池大于 1 时尽量避免连续抽到同一张
        const resetExclude = sourcePool.length > 1 && prevId ? [prevId] : [];
        next = pickBlindBoxCard(sourcePool, resetExclude);
        nextSeen = [];
      }
      if (!next) return;
      setCurrentId(next.id);
      setSeenIds([...nextSeen, next.id]);
      setDrawnCount((c) => c + 1);
      setRevealed(false);
    },
    [],
  );

  // 若初始打开时数据刚加载完成，自动补抽第一张
  useEffect(() => {
    if (currentId || pool.length === 0) return;
    const t = window.setTimeout(() => {
      drawNext(pool, [], null);
    }, 0);
    return () => window.clearTimeout(t);
  }, [currentId, pool, drawNext]);

  async function handleRate(rating: ReviewRating, label: string) {
    if (!currentCard || ratingBusy) return;
    setRatingBusy(rating);
    const res = await rateCard(currentCard.id, rating);
    setRatingBusy(null);
    if (!res.ok) {
      toast(`打分没存上：${res.error}`, 'error');
      return;
    }
    toast(`已记录：${label}，下一张见`, 'success');
    const remainingDue = dueCards.filter((c) => c.id !== currentCard.id);
    const nextPool = remainingDue.length > 0 ? remainingDue : allCards;
    drawNext(nextPool, seenIds, currentCard.id);
    void refresh();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="复习盲盒"
      icon={<AssetIcon src={V24_ASSETS.reviewDice} size={28} />}
      wide
    >
      {allCards.length === 0 ? (
        <div className="py-8 text-center">
          <p className="text-[15px] text-v2-ink-2">知识库还没有卡片，先去写一条输出</p>
          <Button variant="secondary" className="mt-5" onClick={onClose}>
            关闭
          </Button>
        </div>
      ) : !currentCard ? (
        <div className="py-8 text-center">
          <p className="text-[15px] text-v2-ink-2">暂时没有可抽的卡片</p>
          <Button variant="secondary" className="mt-5" onClick={onClose}>
            关闭
          </Button>
        </div>
      ) : (
        <div className="space-y-5 pt-1">
          {!isDueMode && (
            <p className="rounded-[16px] bg-v2-well px-4 py-2.5 text-[13px] text-v2-ink-2">
              今天没有到期卡片 · 从知识库随机温习一张
            </p>
          )}

          {/* 纸质卡面（带轻量后卡纸边层叠） */}
          <div ref={cardRef} className="v2-card-stack">
            <span aria-hidden className="v2-card-stack-back-2" />
            <span aria-hidden className="v2-card-stack-back-1" />
            <article className="relative z-10 rounded-[24px] border border-v2-line bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Tag>{OUTPUT_SOURCE_LABELS[currentCard.source]}</Tag>
                  {currentCard.tags.slice(0, 2).map((t) => (
                    <Tag key={t} tone="accent">
                      {t}
                    </Tag>
                  ))}
                </div>
                <span className="v2-num text-[12px] text-v2-ink-3">
                  盲盒 · 第 {drawnCount} 张 / 池中 {pool.length} 张
                </span>
              </div>

              <h3 className="v2-serif-title mt-4 text-[20px] text-v2-ink">
                {currentCard.review_question}
              </h3>

              {currentCard.ref && (
                <p className="mt-2 text-[13px] text-v2-ink-3">来自「{currentCard.ref}」</p>
              )}

              {revealed && (
                <div
                  key={`rev-${currentCard.id}-${drawnCount}`}
                  className="v2-blind-reveal v2-flip-spring mt-5 border-t border-v2-line pt-4"
                >
                  <h4 className="v2-serif-title text-[17px] text-v2-ink">{currentCard.title}</h4>
                  <p className="v2-serif mt-2 text-[15px] text-v2-ink">{currentCard.core}</p>
                  {currentCard.correction && (
                    <div className="mt-4 border-t border-v2-line pt-3">
                      <span className="text-[12px] font-semibold text-v2-ink-3">纠正</span>
                      <p className="v2-serif mt-1 text-[14px] text-v2-ink-2">
                        {currentCard.correction}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </article>
          </div>

          {/* 底部交互区 */}
          {!revealed ? (
            <div className="flex flex-col gap-2 sm:flex-row-reverse sm:items-center sm:justify-start">
              <Button
                size="lg"
                onClick={() => {
                  setRevealed(true);
                  triggerParticleBurst(cardRef.current, { count: 8, tone: 'celebration' });
                }}
                className="sm:min-w-[180px]"
              >
                揭晓答案
              </Button>
              {pool.length > 1 && (
                <Button
                  size="lg"
                  variant="ghost"
                  icon={<RefreshCw className="h-4 w-4" />}
                  onClick={() => drawNext(pool, seenIds, currentCard.id)}
                >
                  换一张
                </Button>
              )}
            </div>
          ) : isDueMode ? (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2">
                {RATINGS.map((r) => {
                  const isRemembered = r.id === 'remembered';
                  return (
                    <button
                      key={r.id}
                      type="button"
                      disabled={ratingBusy !== null}
                      onClick={() => void handleRate(r.id, r.label)}
                      className={cx(
                        'v2-tactile-btn flex h-[56px] flex-col items-center justify-center rounded-[16px] text-center hover:brightness-[0.97] disabled:cursor-wait disabled:opacity-50',
                        isRemembered
                          ? 'bg-v2-forest-soft text-v2-forest'
                          : 'bg-v2-well text-v2-ink',
                      )}
                    >
                      <span className="text-[15px] font-semibold">
                        {ratingBusy === r.id ? <Spinner className="mx-auto" /> : r.label}
                      </span>
                      <span className={cx('text-[11px]', isRemembered ? 'opacity-80' : 'text-v2-ink-3')}>{r.hint}</span>
                    </button>
                  );
                })}
              </div>
              {pool.length > 1 && (
                <div className="flex justify-end">
                  <Button
                    size="md"
                    variant="ghost"
                    disabled={ratingBusy !== null}
                    onClick={() => drawNext(pool, seenIds, currentCard.id)}
                  >
                    下一张
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <Button
              size="lg"
              block
              onClick={() => drawNext(pool, seenIds, currentCard.id)}
            >
              下一张
            </Button>
          )}
        </div>
      )}
    </Sheet>
  );
}
