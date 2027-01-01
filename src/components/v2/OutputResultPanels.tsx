'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pencil } from 'lucide-react';
import type { AnalyzeResult, KnowledgeCard, OutputSource } from '@/lib/v2/output';
import { CardEchoSection } from './CardEchoSection';
import { DraftRestoreChip } from './DraftRestoreChip';
import { FeedbackCardArticle, VerdictList } from './OutputParts';
import { SoftCapsule } from './SoftCapsule';
import { Button, SectionLabel, cx } from './ui';

export interface FeedbackPanelProps {
  text: string;
  analysis: AnalyzeResult;
  card: AnalyzeResult['card'];
  onCardChange: (c: AnalyzeResult['card']) => void;
  editing: boolean;
  setEditing: (v: boolean) => void;
  followDone: { question: string; answer?: string } | null;
  followAnswer: string;
  setFollowAnswer: (v: string) => void;
  refining: boolean;
  saving: boolean;
  fsrsOptIn: boolean;
  setFsrsOptIn: (v: boolean) => void;
  reviewOptInLabel: string;
  offlineQueuedCopy: string;
  quillIcon?: ReactNode;
  onFollowSubmit: () => void;
  onFollowSkip: () => void;
  meta: { source: OutputSource; ref: string; minutes: number };
  restoredAt: number | null;
  onClearRestored: () => void;
  aiNotice: string | null;
  offlineQueued: boolean;
  retryingSync: boolean;
  onRetrySync: () => void;
  onConfirm: () => void;
  onBack: () => void;
}

export function FeedbackPanel(props: FeedbackPanelProps) {
  const { analysis, card, followDone } = props;
  const [showOriginal, setShowOriginal] = useState(false);
  const showFollow = Boolean(analysis.followup) && !followDone;

  return (
    <section aria-label="AI 反馈" className="v2-rise space-y-5">
      {props.restoredAt !== null && (
        <div className="flex justify-end">
          <DraftRestoreChip updatedAt={props.restoredAt} onClear={props.onClearRestored} />
        </div>
      )}
      {props.aiNotice && <SoftCapsule>{props.aiNotice}</SoftCapsule>}
      {props.offlineQueued && (
        <SoftCapsule
          actionLabel="重试"
          actionLoading={props.retryingSync}
          onAction={props.onRetrySync}
        >
          {props.offlineQueuedCopy}
        </SoftCapsule>
      )}

      <div className="rounded-[24px] bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]">
        <button
          type="button"
          onClick={() => setShowOriginal((v) => !v)}
          className="block w-full text-left"
          aria-expanded={showOriginal}
        >
          <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-v2-ink-3">
            {props.quillIcon}
            <span>你写的</span>
          </span>
          <p
            className={cx(
              'v2-serif mt-1.5 whitespace-pre-wrap text-[15px] leading-[1.65] text-v2-ink-2',
              !showOriginal && 'line-clamp-2',
            )}
          >
            {props.text}
          </p>
        </button>

        <div className="mt-5 border-t border-v2-line pt-5">
          <VerdictList verdict={analysis.verdict} compact />
        </div>

        {showFollow && (
          <div className="mt-5 border-t border-v2-line pt-5">
            <SectionLabel>追问一句</SectionLabel>
            <p className="v2-serif mt-2 text-[16px] font-medium text-v2-ink">
              {analysis.followup}
            </p>
            <textarea
              value={props.followAnswer}
              onChange={(e) => props.setFollowAnswer(e.target.value)}
              placeholder="一句话补答"
              aria-label="补答"
              rows={2}
              maxLength={1500}
              disabled={props.refining}
              className="v2-serif mt-3 block w-full resize-none rounded-[16px] border border-v2-line bg-v2-well px-3.5 py-2.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
            />
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                size="md"
                loading={props.refining}
                disabled={!props.followAnswer.trim()}
                onClick={props.onFollowSubmit}
                className="rounded-full bg-v2-accent text-v2-on-accent"
              >
                补答
              </Button>
              <Button
                size="md"
                variant="ghost"
                disabled={props.refining}
                onClick={props.onFollowSkip}
                className="rounded-full"
              >
                跳过
              </Button>
            </div>
          </div>
        )}

        {followDone?.answer && (
          <div className="mt-5 border-t border-v2-line pt-5">
            <SectionLabel>追问</SectionLabel>
            <p className="v2-serif mt-2 text-[15px] text-v2-ink-2">{followDone.question}</p>
            <p className="v2-serif mt-1 text-[15px] text-v2-ink">→ {followDone.answer}</p>
          </div>
        )}
      </div>

      <div>
        <SectionLabel
          action={
            <button
              type="button"
              onClick={() => props.setEditing(!props.editing)}
              className="inline-flex h-11 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-v2-ink-2 hover:bg-v2-well"
            >
              <Pencil aria-hidden className="h-3.5 w-3.5" />
              {props.editing ? '完成' : '改一改'}
            </button>
          }
        >
          知识卡片
        </SectionLabel>
        <FeedbackCardArticle
          card={card}
          editing={props.editing}
          onCardChange={props.onCardChange}
          meta={props.meta}
        />

        {/* FSRS opt-in 开关 */}
        <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 rounded-[18px] bg-v2-well/70 px-4 py-2.5">
          <input
            type="checkbox"
            checked={props.fsrsOptIn}
            onChange={(e) => props.setFsrsOptIn(e.target.checked)}
            className="mt-1 h-4 w-4 shrink-0 accent-[var(--v2-terra)]"
          />
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-medium text-v2-ink">
              {props.reviewOptInLabel}
            </span>
            <span className="block text-[12px] text-v2-ink-3">
              默认只归档到知识库，不占每日复习
            </span>
          </span>
        </label>
      </div>

      <CardEchoSection
        target={{
          ...card,
          original: props.text,
          source: props.meta.source,
          ref: props.meta.ref || null,
        }}
      />

      <div className="sticky bottom-[calc(88px+env(safe-area-inset-bottom))] z-10 -mx-4 bg-v2-bg/95 px-4 pb-2 pt-3 backdrop-blur-sm sm:static sm:mx-0 sm:bg-transparent sm:px-0 sm:backdrop-blur-none lg:bottom-0">
        <div className="flex gap-2.5 sm:flex-row-reverse sm:justify-start">
          <Button
            size="lg"
            block
            className="h-12 rounded-full bg-v2-accent text-v2-on-accent sm:w-auto sm:min-w-[200px]"
            loading={props.saving}
            disabled={props.refining}
            onClick={props.onConfirm}
          >
            确认入库
          </Button>
          <Button
            size="lg"
            variant="secondary"
            className="h-12 shrink-0 rounded-full border-0 bg-v2-well text-v2-ink hover:brightness-[0.97]"
            disabled={props.saving || props.refining}
            onClick={props.onBack}
          >
            重写
          </Button>
        </div>
      </div>
    </section>
  );
}

export function SavedPanel({
  card,
  streak,
  onAgain,
  onLibrary,
  onCelebrate,
}: {
  card: KnowledgeCard;
  streak: number | null;
  onAgain: () => void;
  onLibrary: () => void;
  onCelebrate: (target: HTMLDivElement | null) => void;
}) {
  const ringWrapRef = useRef<HTMLDivElement | null>(null);
  const celebrateRef = useRef(onCelebrate);

  useEffect(() => {
    celebrateRef.current = onCelebrate;
  }, [onCelebrate]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      celebrateRef.current(ringWrapRef.current);
    }, 180);
    return () => window.clearTimeout(t);
  }, [card.id]);

  return (
    <section
      aria-live="polite"
      className="flex flex-col items-center rounded-[28px] bg-v2-surface px-5 py-9 text-center shadow-[var(--v2-shadow-card)]"
    >
      <div ref={ringWrapRef} className="inline-flex">
        <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden className="v2-success-ring">
          <circle cx="32" cy="32" r="30" fill="var(--v2-forest-soft)" />
          <path
            className="v2-success-check"
            d="M22 33 L29 40 L43 25"
            fill="none"
            stroke="var(--v2-forest)"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <h2
        className="v2-rise mt-5 text-[22px] font-semibold tracking-[-0.02em] text-v2-ink"
        style={{ animationDelay: '200ms' }}
      >
        已入库
      </h2>
      <p
        className="v2-rise mt-2 max-w-[340px] text-[15px] leading-[1.6] text-v2-ink-2"
        style={{ animationDelay: '260ms' }}
      >
        {card.srs.enrolled ? (
          <>
            明天提醒你复习「<span className="v2-serif-title text-v2-ink">{card.title}</span>」
          </>
        ) : (
          <>
            「<span className="v2-serif-title text-v2-ink">{card.title}</span>」已归档到知识库；想背它可在卡片里加入复习排程
          </>
        )}
        {card.ai_status === 'pending' && '，有空在知识库里补 AI 整理'}
      </p>
      {streak !== null && streak > 0 && (
        <p
          className="v2-rise v2-num mt-4 rounded-full bg-v2-accent-soft px-3.5 py-1 text-[13.5px] font-semibold text-v2-accent-ink"
          style={{ animationDelay: '320ms' }}
        >
          连续输出 {streak} 天
        </p>
      )}
      <div className="mt-8 grid w-full max-w-[360px] grid-cols-2 gap-2.5">
        <Button
          size="lg"
          variant="secondary"
          block
          onClick={onLibrary}
          className="h-12 rounded-full border-0 bg-v2-well text-v2-ink hover:brightness-[0.97]"
        >
          看卡片
        </Button>
        <Button
          size="lg"
          block
          onClick={onAgain}
          className="h-12 rounded-full bg-v2-accent text-v2-on-accent"
        >
          再写一条
        </Button>
      </div>
      <div className="mt-6 w-full max-w-[420px] text-left">
        <CardEchoSection target={card} />
      </div>
    </section>
  );
}
