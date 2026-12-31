'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, ArrowRight, Check } from 'lucide-react';
import {
  OUTPUT_SOURCE_LABELS,
  formatMinutes,
  type AnalyzeResult,
  type KnowledgeCard,
  type OutputSource,
  type OutputStats,
} from '@/lib/v2/output';
import type { ToastTone } from './context';
import { Heatmap, StatsRow } from './Progress';
import { SectionLabel, Tag, cx, relativeDay } from './ui';

export interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<{ 0?: { transcript: string } }> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

export type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function useOutputDictation(params: {
  active: boolean;
  onAppend: (chunk: string) => void;
  toast: (message: string, tone?: ToastTone) => void;
}) {
  const { active, onAppend, toast } = params;
  const [speechSupported, setSpeechSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onAppendRef = useRef(onAppend);

  useEffect(() => {
    onAppendRef.current = onAppend;
  }, [onAppend]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setSpeechSupported(Boolean(getSpeechRecognitionCtor()));
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!active && recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
      const t = window.setTimeout(() => setListening(false), 0);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [active]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const toggleDictation = useCallback(() => {
    if (listening && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    try {
      const rec = new Ctor();
      rec.lang = 'zh-CN';
      rec.interimResults = false;
      rec.continuous = false;
      rec.onresult = (event) => {
        const parts: string[] = [];
        for (let i = 0; i < event.results.length; i += 1) {
          const t = event.results[i]?.[0]?.transcript?.trim();
          if (t) parts.push(t);
        }
        const chunk = parts.join(' ').trim();
        if (chunk) onAppendRef.current(chunk);
      };
      rec.onerror = (event) => {
        const code = event.error ?? '';
        if (code !== 'aborted' && code !== 'no-speech') {
          toast('没听清，再试一次', 'error');
        }
      };
      rec.onend = () => {
        recognitionRef.current = null;
        setListening(false);
      };
      recognitionRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      toast('没听清，再试一次', 'error');
    }
  }, [listening, toast]);

  return { speechSupported, listening, toggleDictation };
}

export function AnalyzingSkeleton() {
  return (
    <div aria-hidden className="mt-8 space-y-3">
      <div className="v2-skeleton h-4 w-24" />
      <div className="v2-skeleton h-4 w-full" />
      <div className="v2-skeleton h-4 w-4/5" />
      <div className="v2-skeleton h-4 w-3/5" />
    </div>
  );
}

export function VerdictList({ verdict }: { verdict: AnalyzeResult['verdict'] }) {
  return (
    <div className="mt-8">
      <SectionLabel>判断</SectionLabel>
      <ul className="mt-3 space-y-3">
        {verdict.right.map((r, i) => (
          <li key={`r${i}`} className="flex gap-3 text-[15px] leading-[1.6] text-v2-ink">
            <span className="mt-[3px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-v2-accent-soft text-v2-accent-ink">
              <Check aria-label="对" className="h-3.5 w-3.5" strokeWidth={2.5} />
            </span>
            {r}
          </li>
        ))}
        {verdict.gaps.map((g, i) => (
          <li key={`g${i}`} className="flex gap-3 text-[15px] leading-[1.6] text-v2-ink">
            <span className="mt-[3px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-v2-warn-soft text-v2-warn">
              <AlertCircle aria-label="漏洞" className="h-3.5 w-3.5" strokeWidth={2.5} />
            </span>
            {g}
          </li>
        ))}
        {verdict.right.length + verdict.gaps.length === 0 && (
          <li className="text-[15px] text-v2-ink-2">没挑出问题。</li>
        )}
      </ul>
    </div>
  );
}

export function FeedbackCardArticle({
  card,
  editing,
  onCardChange,
  meta,
}: {
  card: AnalyzeResult['card'];
  editing: boolean;
  onCardChange: (c: AnalyzeResult['card']) => void;
  meta: { source: OutputSource; ref: string; minutes: number };
}) {
  return (
    <article className="mt-3 rounded-[16px] border border-v2-line bg-v2-surface p-5">
      {editing ? (
        <div className="space-y-3">
          <EditField label="标题" value={card.title} max={40} onChange={(v) => onCardChange({ ...card, title: v })} />
          <EditField label="一句话核心" value={card.core} max={160} multiline onChange={(v) => onCardChange({ ...card, core: v })} />
          <EditField
            label="复习题"
            value={card.review_question}
            max={200}
            multiline
            onChange={(v) => onCardChange({ ...card, review_question: v })}
          />
        </div>
      ) : (
        <>
          <h3 className="v2-serif-title text-[18px] text-v2-ink">{card.title}</h3>
          <p className="v2-serif mt-2 text-[15px] text-v2-ink">{card.core}</p>
        </>
      )}
      {card.correction && (
        <div className="mt-4 border-t border-v2-line pt-4">
          <h4 className="text-[13px] font-semibold text-v2-ink-3">AI 纠正</h4>
          <p className="v2-serif mt-1 text-[14px] text-v2-ink-2">{card.correction}</p>
        </div>
      )}
      {!editing && (
        <div className="mt-4 border-t border-v2-line pt-4">
          <h4 className="text-[13px] font-semibold text-v2-ink-3">复习题</h4>
          <p className="v2-serif mt-1 text-[14px] text-v2-ink-2">{card.review_question}</p>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-1.5">
        <Tag>{OUTPUT_SOURCE_LABELS[meta.source]}</Tag>
        {meta.minutes > 0 && <Tag>{formatMinutes(meta.minutes)}</Tag>}
        {card.tags.map((t) => (
          <Tag key={t} tone="accent">
            {t}
          </Tag>
        ))}
        {meta.ref && (
          <span className="min-w-0 max-w-full truncate text-[12px] text-v2-ink-3">{meta.ref}</span>
        )}
      </div>
    </article>
  );
}

export function OutputProgressAside({
  hero,
  stats,
  loading,
  today,
  highlightToday,
  replayDate,
  onSelectDate,
  dueCount,
  recent,
  onOpenReview,
  onOpenCards,
  onOpenCard,
}: {
  hero: ReactNode;
  stats: OutputStats | null;
  loading: boolean;
  today: string | null;
  highlightToday: boolean;
  replayDate: string | null;
  onSelectDate: (d: string | null) => void;
  dueCount: number;
  recent: KnowledgeCard[];
  onOpenReview: () => void;
  onOpenCards: () => void;
  onOpenCard: (id: string) => void;
}) {
  return (
    <aside aria-label="学习进度" className="hidden lg:block">
      <div className="sticky top-10 flex flex-col gap-6">
        {hero}
        <section>
          <StatsRow stats={stats} loading={loading} />
          <div className="mt-6">
            <Heatmap
              stats={stats}
              today={today}
              highlightToday={highlightToday}
              weeks={18}
              onSelectDate={onSelectDate}
              selectedDate={replayDate}
            />
          </div>
        </section>
        {dueCount > 0 && (
          <button
            type="button"
            onClick={onOpenReview}
            className="flex h-12 items-center justify-between rounded-[12px] bg-v2-accent-soft px-4 text-[14px] font-medium text-v2-accent-ink transition-[filter] hover:brightness-[0.98]"
          >
            <span>今天有 {dueCount} 张卡片到期</span>
            <ArrowRight aria-hidden className="h-4 w-4" />
          </button>
        )}
        {recent.length > 0 && today && (
          <section>
            <SectionLabel
              action={
                <button type="button" onClick={onOpenCards} className="text-[13px] font-medium text-v2-ink-2 hover:text-v2-ink">
                  全部
                </button>
              }
            >
              最近
            </SectionLabel>
            <ul className="mt-2 divide-y divide-v2-line">
              {recent.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => onOpenCard(c.id)}
                    className="flex w-full items-baseline gap-3 py-3 text-left"
                  >
                    <span className="v2-serif-title min-w-0 flex-1 truncate text-[14px] text-v2-ink hover:underline hover:underline-offset-4">
                      {c.title}
                    </span>
                    <span className="shrink-0 text-[12px] text-v2-ink-3">{relativeDay(c.date, today)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </aside>
  );
}

export function RelatedCardsList({
  cards,
  today,
  onOpen,
}: {
  cards: KnowledgeCard[];
  today: string | null;
  onOpen: (id: string) => void;
}) {
  if (cards.length === 0) return null;
  return (
    <div className="mt-6 border-t border-v2-line pt-4">
      <h3 className="text-[13px] font-semibold text-v2-ink-3">之前你也记过相关的</h3>
      <ul className="mt-1 divide-y divide-v2-line">
        {cards.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => onOpen(c.id)}
              className="flex h-11 w-full items-center justify-between gap-3 text-left"
            >
              <span className="v2-serif-title min-w-0 flex-1 truncate text-[14px] text-v2-ink hover:text-v2-accent">
                {c.title}
              </span>
              {today && (
                <span className="shrink-0 text-[12px] text-v2-ink-3">{relativeDay(c.date, today)}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function EditField({
  label,
  value,
  onChange,
  max,
  multiline,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  max: number;
  multiline?: boolean;
}) {
  const cls =
    'mt-1 block w-full rounded-[10px] border border-v2-line bg-v2-well px-3 py-2 leading-[1.55] text-v2-ink outline-none focus:border-v2-accent';
  return (
    <label className="block">
      <span className="text-[13px] font-semibold text-v2-ink-3">{label}</span>
      {multiline ? (
        <textarea value={value} maxLength={max} rows={3} onChange={(e) => onChange(e.target.value)} className={cx(cls, 'v2-serif resize-none')} />
      ) : (
        <input value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} className={cx(cls, 'h-11')} />
      )}
    </label>
  );
}
