'use client';

import { useMemo, useState } from 'react';
import type { VocabCard } from '@/types/compound';
import {
  MASTERED_STAGE_THRESHOLD,
  type GetVocabDecksResponse,
  type VocabReviewRating,
} from '@/lib/vocab-utils';
import { reviewVocab } from '@/lib/v2/client';
import { useV2 } from '../context';
import { Button, Tag } from '../ui';

const DECK_LABELS: Record<string, string> = {
  cet4: '四级',
  coding: '编程',
  tweet: '推文',
  daily: '日常',
};

export function EnglishWarmupSection({
  decksData,
  onReload,
  onOpenMultiDeck,
}: {
  decksData: GetVocabDecksResponse | null;
  onReload: () => void;
  onOpenMultiDeck: () => void;
}) {
  const { toast } = useV2();
  const [roundSeed, setRoundSeed] = useState(0);
  const [sessionQueue, setSessionQueue] = useState<VocabCard[] | null>(null);
  const [usingFallbackPool, setUsingFallbackPool] = useState(false);
  const [idx, setIdx] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tally, setTally] = useState({ know: 0, fuzzy: 0, forgot: 0 });

  const today = decksData?.today ?? '';
  const allCards = useMemo(() => decksData?.cards ?? [], [decksData?.cards]);
  const totalCount = decksData?.total_count ?? allCards.length;
  const masteredCount = decksData?.mastered_count ?? 0;
  const dueCount = decksData?.due_count ?? 0;
  const masteryPct = totalCount > 0 ? Math.round((masteredCount / totalCount) * 100) : 0;

  const { initialQueue, isFallback } = useMemo(() => {
    void roundSeed;
    const due = allCards
      .filter((c) => !c.next_review_date || c.next_review_date <= today)
      .sort((a, b) => a.next_review_date.localeCompare(b.next_review_date));
    if (due.length > 0) {
      return { initialQueue: due.slice(0, 15), isFallback: false };
    }
    const unmastered = allCards
      .filter((c) => c.stage < MASTERED_STAGE_THRESHOLD)
      .sort((a, b) => a.stage - b.stage);
    const pool = unmastered.length > 0 ? unmastered : allCards;
    return { initialQueue: pool.slice(0, 15), isFallback: true };
  }, [allCards, today, roundSeed]);

  const activeQueue = sessionQueue ?? initialQueue;
  const showFallbackNotice = sessionQueue ? usingFallbackPool : isFallback;
  const done = activeQueue.length > 0 && idx >= activeQueue.length;
  const current = !done ? activeQueue[idx] ?? null : null;

  function restartRound() {
    setRoundSeed((s) => s + 1);
    setSessionQueue(initialQueue);
    setUsingFallbackPool(isFallback);
    setIdx(0);
    setRevealed(false);
    setTally({ know: 0, fuzzy: 0, forgot: 0 });
  }

  async function handleRate(rating: VocabReviewRating) {
    if (!current || busy) return;
    setBusy(true);
    const res = await reviewVocab(current.id, rating);
    setBusy(false);
    if (!res.ok) {
      toast(`保存复习结果失败：${res.error}`, 'error');
      return;
    }
    if (!sessionQueue) {
      setSessionQueue(initialQueue);
      setUsingFallbackPool(isFallback);
    }
    setTally((prev) => ({ ...prev, [rating]: prev[rating] + 1 }));
    setRevealed(false);
    setIdx((i) => i + 1);
    onReload();
  }

  return (
    <div className="space-y-6">
      {/* 顶部安静统计 */}
      <section aria-label="热身统计" className="border-b border-v2-line pb-4">
        <p className="v2-num text-[14px] text-v2-ink-2">
          总词数 <span className="font-semibold text-v2-ink">{totalCount}</span>
          <span aria-hidden="true" className="mx-2 text-v2-ink-3">·</span>
          已掌握 <span className="font-semibold text-v2-ink">{masteredCount}</span>
          <span aria-hidden="true" className="mx-2 text-v2-ink-3">·</span>
          今日到期 <span className="font-semibold text-v2-ink">{dueCount}</span>
        </p>
        <div className="mt-2.5 h-[3px] w-full overflow-hidden rounded-full bg-v2-well" aria-hidden>
          <div
            className="h-full rounded-full bg-v2-forest transition-[width] duration-300"
            style={{ width: `${masteryPct}%` }}
          />
        </div>
      </section>

      {activeQueue.length === 0 ? (
        <div className="pt-4">
          <h2 className="text-[18px] font-semibold text-v2-ink">词库还是空的</h2>
          <p className="mt-2 text-[15px] text-v2-ink-2">
            先去「采矿」导入单词或一键载入预置词包，再来做闪卡热身。
          </p>
        </div>
      ) : done ? (
        <section aria-live="polite" className="rounded-[22px] bg-v2-surface p-6 text-center shadow-[var(--v2-shadow-card)]">
          <p className="v2-num text-[17px] font-semibold text-v2-ink">
            这轮热身完了 · 记得 {tally.know} · 模糊 {tally.fuzzy} · 忘了 {tally.forgot}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button size="md" onClick={restartRound}>
              再来一轮
            </Button>
            <Button size="md" variant="secondary" onClick={onOpenMultiDeck}>
              用这些词造句
            </Button>
          </div>
        </section>
      ) : current ? (
        <section aria-label="闪卡速热身" className="space-y-3">
          {showFallbackNotice && (
            <p className="text-[13px] text-v2-ink-3">
              今天没有到期词，已自动切到未掌握词做巩固热身。
            </p>
          )}
          <div className="rounded-[22px] bg-v2-surface p-6 shadow-[var(--v2-shadow-card)]">
            <div className="flex items-center justify-between gap-2">
              <Tag>{DECK_LABELS[current.deck] ?? current.deck}</Tag>
              <span className="v2-num text-[13px] text-v2-ink-3">
                第 {idx + 1} / {activeQueue.length} 张
              </span>
            </div>

            <div className="mt-5">
              <h2 className="v2-serif-title text-[26px] text-v2-ink">{current.word}</h2>
              {current.phonetic && (
                <p className="mt-1 text-[14px] text-v2-ink-3">{current.phonetic}</p>
              )}
            </div>

            {!revealed ? (
              <Button size="lg" block className="mt-6" onClick={() => setRevealed(true)}>
                显示释义
              </Button>
            ) : (
              <div className="v2-rise mt-5 border-t border-v2-line pt-4">
                <p className="v2-serif text-[16px] text-v2-ink">{current.meaning ?? '暂无释义'}</p>
                {current.example && (
                  <p className="v2-serif mt-2 text-[14px] text-v2-ink-2">{current.example}</p>
                )}
                <div className="mt-6 grid grid-cols-3 gap-2">
                  <Button
                    size="md"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void handleRate('forgot')}
                  >
                    忘了
                  </Button>
                  <Button
                    size="md"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void handleRate('fuzzy')}
                  >
                    模糊
                  </Button>
                  <Button
                    size="md"
                    disabled={busy}
                    onClick={() => void handleRate('know')}
                  >
                    记得
                  </Button>
                </div>
              </div>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
