'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock3,
  Link2,
  Pencil,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import {
  analyzeOutput,
  newIdempotencyKey,
  saveCard,
} from '@/lib/v2/client';
import {
  OUTPUT_SOURCES,
  OUTPUT_SOURCE_LABELS,
  buildFallbackCard,
  formatMinutes,
  sourceForTimerPillar,
  timerLabelForPillar,
  type AnalyzeResult,
  type KnowledgeCard,
  type OutputSource,
} from '@/lib/v2/output';
import { useV2 } from './context';
import { Heatmap, StatsRow } from './Progress';
import { Button, Chip, SectionLabel, Tag, cx, relativeDay } from './ui';

type Phase = 'compose' | 'analyzing' | 'feedback' | 'refining' | 'saving' | 'saved' | 'ai_failed';

const DRAFT_KEY = 'compoundos_v2_draft';
const SOURCE_KEY = 'compoundos_v2_last_source';

interface Draft {
  text: string;
  source: OutputSource;
  ref: string;
}

function readDraft(): Partial<Draft> {
  try {
    return JSON.parse(window.localStorage.getItem(DRAFT_KEY) ?? '{}') as Partial<Draft>;
  } catch {
    return {};
  }
}

function guessSourceFromShare(text: string): OutputSource | null {
  if (/x\.com|twitter\.com/i.test(text)) return 'x';
  if (/gemini\.google/i.test(text)) return 'gemini';
  if (/github\.com|stackoverflow/i.test(text)) return 'coding';
  return null;
}

export function OutputView() {
  const { data, loading, refresh, toast, lastSession, clearLastSession, navigate, sharePreset } = useV2();

  const [text, setText] = useState('');
  const [source, setSource] = useState<OutputSource>('gemini');
  const [ref, setRef] = useState('');
  const [refOpen, setRefOpen] = useState(false);
  const [manualMinutes, setManualMinutes] = useState<string>('');
  const [minutesOpen, setMinutesOpen] = useState(false);
  const [sessionDetached, setSessionDetached] = useState(false);

  const [phase, setPhase] = useState<Phase>('compose');
  const [analysis, setAnalysis] = useState<AnalyzeResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [followAnswer, setFollowAnswer] = useState('');
  const [followDone, setFollowDone] = useState<{ question: string; answer?: string } | null>(null);
  const [card, setCard] = useState<AnalyzeResult['card'] | null>(null);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState<KnowledgeCard | null>(null);
  const idemKey = useRef<string>('');
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const alertRef = useRef<HTMLDivElement | null>(null);

  // 恢复草稿 / 分享进来的内容
  useEffect(() => {
    const t = window.setTimeout(() => {
      const d = readDraft();
      const lastSource = window.localStorage.getItem(SOURCE_KEY) as OutputSource | null;
      if (d.text) setText(d.text);
      if (d.ref) {
        setRef(d.ref);
        setRefOpen(true);
      }
      const src = d.source ?? lastSource;
      if (src && (OUTPUT_SOURCES as readonly string[]).includes(src)) setSource(src);
      if (sharePreset) {
        setRef(sharePreset.slice(0, 300));
        setRefOpen(true);
        const guessed = guessSourceFromShare(sharePreset);
        if (guessed) setSource(guessed);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [sharePreset]);

  // 计时会话：自动挂上，并带出对应来源
  const attachedSession = lastSession && !sessionDetached ? lastSession : null;
  useEffect(() => {
    if (!lastSession) return;
    const t = window.setTimeout(() => {
      const d = readDraft();
      if (!d.source) setSource(sourceForTimerPillar(lastSession.pillar));
    }, 0);
    return () => window.clearTimeout(t);
  }, [lastSession]);

  useEffect(() => {
    if (phase !== 'compose') return;
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(DRAFT_KEY, JSON.stringify({ text, source, ref }));
      } catch {
        // ignore
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [text, source, ref, phase]);

  // 进入反馈 / 入库完成时回到顶部，让判断第一眼可见
  useEffect(() => {
    if (phase === 'feedback' || phase === 'saved') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (phase === 'ai_failed') {
      alertRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [phase]);

  // textarea 自适应高度
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(420, Math.max(132, el.scrollHeight))}px`;
  }, [text, phase]);

  const minutes = attachedSession
    ? attachedSession.minutes
    : manualMinutes
      ? Math.max(0, Math.min(600, Math.round(Number(manualMinutes) || 0)))
      : 0;
  const trimmed = text.trim();
  const canSubmit = trimmed.length >= 4;

  const runAnalyze = useCallback(
    async (followup?: { question: string; answer: string }) => {
      setAiError(null);
      setPhase(followup ? 'refining' : 'analyzing');
      const res = await analyzeOutput({
        text: trimmed,
        source,
        ...(ref.trim() ? { ref: ref.trim() } : {}),
        ...(minutes ? { minutes } : {}),
        ...(followup ? { followup } : {}),
      });
      if (!res.ok) {
        if (followup) {
          // 第二轮失败不影响第一轮结果
          setFollowDone(followup);
          setPhase('feedback');
          toast('补答没能让 AI 看到，卡片按第一轮结果保存', 'error');
          return;
        }
        setAiError(res.code === 'AI_NOT_CONFIGURED' ? 'AI 还没配置。' : `AI 暂时用不了（${res.error.replace(/[。.]$/, '')}）。`);
        setPhase('ai_failed');
        return;
      }
      setAnalysis(res.data);
      setCard(res.data.card);
      if (followup) setFollowDone(followup);
      setPhase('feedback');
    },
    [trimmed, source, ref, minutes, toast],
  );

  function submit() {
    if (!canSubmit) {
      textRef.current?.focus();
      return;
    }
    idemKey.current = newIdempotencyKey();
    setFollowDone(null);
    setFollowAnswer('');
    setEditing(false);
    void runAnalyze();
  }

  async function persist(mode: 'ai' | 'raw') {
    const base = mode === 'raw' || !card ? buildFallbackCard(trimmed) : card;
    if (!idemKey.current) idemKey.current = newIdempotencyKey();
    const originalWithFollow =
      followDone?.answer && mode === 'ai' ? `${trimmed}\n\n追问：${followDone.question}\n补答：${followDone.answer}` : trimmed;
    setPhase('saving');
    const res = await saveCard({
      title: base.title,
      core: base.core,
      original: originalWithFollow,
      correction: mode === 'ai' ? base.correction : '',
      review_question: base.review_question,
      tags: base.tags,
      source,
      ...(ref.trim() ? { ref: ref.trim() } : {}),
      ...(minutes ? { minutes, minutes_from_timer: Boolean(attachedSession) } : {}),
      ...(mode === 'ai' && analysis ? { verdict: analysis.verdict } : {}),
      ...(mode === 'ai' && (followDone || analysis?.followup)
        ? { followup: followDone ?? { question: analysis?.followup ?? '' } }
        : {}),
      ai_status: mode === 'ai' ? 'done' : 'pending',
      idempotency_key: idemKey.current,
    });
    if (!res.ok) {
      setPhase(mode === 'ai' ? 'feedback' : aiError ? 'ai_failed' : 'compose');
      toast(`没存上：${res.error}`, 'error');
      return;
    }
    setSaved(res.data);
    setPhase('saved');
    try {
      window.localStorage.removeItem(DRAFT_KEY);
      window.localStorage.setItem(SOURCE_KEY, source);
    } catch {
      // ignore
    }
    if (attachedSession) clearLastSession();
    void refresh();
  }

  function reset() {
    setText('');
    setRef('');
    setRefOpen(false);
    setManualMinutes('');
    setMinutesOpen(false);
    setSessionDetached(false);
    setAnalysis(null);
    setCard(null);
    setSaved(null);
    setAiError(null);
    setFollowDone(null);
    setFollowAnswer('');
    setEditing(false);
    idemKey.current = '';
    setPhase('compose');
    window.setTimeout(() => textRef.current?.focus(), 50);
  }

  const stats = data?.stats ?? null;
  const today = data?.today ?? null;
  const recent = useMemo(() => (data?.cards ?? []).slice(0, 5), [data?.cards]);
  const dueCount = stats?.due_count ?? 0;
  const composing = phase === 'compose' || phase === 'analyzing' || phase === 'ai_failed';

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-12">
      <div className="min-w-0">
        {/* 手机：进度在顶部，轻量 */}
        <section aria-label="学习进度" className={cx('pt-2 lg:hidden', !composing && phase !== 'saved' && 'hidden')}>
          <StatsRow stats={stats} loading={loading} />
          <div className="mt-5">
            <Heatmap stats={stats} today={today} highlightToday={phase === 'saved'} />
          </div>
          {dueCount > 0 && phase !== 'saved' && phase !== 'analyzing' && (
            <button
              type="button"
              onClick={() => navigate('review')}
              className="mt-4 flex h-11 w-full items-center justify-between rounded-[12px] bg-v2-accent-soft px-4 text-[14px] font-medium text-v2-accent-ink"
            >
              <span>今天有 {dueCount} 张卡片到期</span>
              <span className="flex items-center gap-1">
                去复习 <ArrowRight aria-hidden className="h-4 w-4" />
              </span>
            </button>
          )}
        </section>

        <div className={cx('lg:mt-0', composing || phase === 'saved' ? 'mt-8' : 'mt-2')}>
          {composing && (
            <section aria-label="写输出">
              <label htmlFor="v2-output-text" className="block text-[20px] font-semibold tracking-[-0.01em] text-v2-ink">
                刚学了什么？
              </label>
              <p className="mt-1 text-[14px] text-v2-ink-3">用你自己的话说，说错也没关系，AI 会帮你找漏洞。</p>

              <div className="mt-4 rounded-[16px] border border-v2-line-strong bg-v2-surface transition-colors focus-within:border-v2-accent">
                <textarea
                  id="v2-output-text"
                  ref={textRef}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  disabled={phase === 'analyzing'}
                  placeholder="比如：注意力机制就是让每个词去看其它所有词，算出谁跟自己最相关……"
                  className="block w-full resize-none rounded-[16px] bg-transparent px-4 pb-2 pt-4 text-[16px] leading-[1.65] text-v2-ink outline-none placeholder:text-v2-ink-3 disabled:opacity-60"
                  rows={5}
                  maxLength={4000}
                />
                <div className="flex flex-wrap items-center gap-2 px-3 pb-3">
                  {attachedSession ? (
                    <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-v2-accent-soft pl-3 pr-1 text-[13px] font-medium text-v2-accent-ink">
                      <Clock3 aria-hidden className="h-3.5 w-3.5" />
                      {timerLabelForPillar(attachedSession.pillar)} {attachedSession.minutes} 分钟
                      <button
                        type="button"
                        aria-label="不挂这次计时"
                        onClick={() => setSessionDetached(true)}
                        className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-black/5"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ) : minutesOpen ? (
                    <span className="inline-flex h-8 items-center gap-1 rounded-full border border-v2-line bg-v2-well pl-3 pr-2 text-[13px] text-v2-ink-2">
                      <Clock3 aria-hidden className="h-3.5 w-3.5" />
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={600}
                        autoFocus
                        value={manualMinutes}
                        onChange={(e) => setManualMinutes(e.target.value)}
                        aria-label="学习时长（分钟）"
                        className="v2-num h-7 w-12 bg-transparent text-right !text-[16px] text-v2-ink outline-none"
                      />
                      分钟
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setMinutesOpen(true)}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[13px] font-medium text-v2-ink-3 hover:bg-v2-well hover:text-v2-ink-2"
                    >
                      <Plus aria-hidden className="h-3.5 w-3.5" />
                      时长
                    </button>
                  )}
                  {!refOpen && (
                    <button
                      type="button"
                      onClick={() => setRefOpen(true)}
                      className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[13px] font-medium text-v2-ink-3 hover:bg-v2-well hover:text-v2-ink-2"
                    >
                      <Link2 aria-hidden className="h-3.5 w-3.5" />
                      链接或书名
                    </button>
                  )}
                  <span className="v2-num ml-auto pr-1 text-[12px] text-v2-ink-3">{text.length > 0 ? text.length : ''}</span>
                </div>
                {refOpen && (
                  <div className="border-t border-v2-line px-4 py-2">
                    <input
                      value={ref}
                      onChange={(e) => setRef(e.target.value)}
                      placeholder="链接或书名（可选）"
                      aria-label="链接或书名"
                      maxLength={300}
                      className="h-10 w-full bg-transparent text-v2-ink outline-none placeholder:text-v2-ink-3"
                    />
                  </div>
                )}
              </div>

              <div className="mt-4">
                <span className="text-[13px] font-semibold text-v2-ink-3" id="v2-source-label">
                  从哪学的
                </span>
                <div role="group" aria-labelledby="v2-source-label" className="mt-2 flex flex-wrap gap-2">
                  {OUTPUT_SOURCES.map((s) => (
                    <Chip key={s} selected={source === s} onClick={() => setSource(s)}>
                      {OUTPUT_SOURCE_LABELS[s]}
                    </Chip>
                  ))}
                </div>
              </div>

              {phase === 'ai_failed' && (
                <div ref={alertRef} role="alert" className="v2-rise mt-6 scroll-mb-28 rounded-[14px] bg-v2-warn-soft p-4">
                  <p className="flex items-start gap-2 text-[14px] leading-relaxed text-v2-warn">
                    <AlertCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      {aiError} 先把原话存成卡片，之后在知识库里一键补 AI 整理。
                    </span>
                  </p>
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" onClick={() => void persist('raw')}>
                      存原话卡片
                    </Button>
                    <Button size="sm" variant="secondary" icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={submit}>
                      再试一次
                    </Button>
                  </div>
                </div>
              )}

              {phase !== 'ai_failed' && (
                <div className="mt-6 flex flex-col gap-2 sm:flex-row-reverse sm:items-center">
                  <Button size="lg" onClick={submit} loading={phase === 'analyzing'} disabled={!canSubmit} className="sm:min-w-[200px]">
                    {phase === 'analyzing' ? '正在看你的理解…' : '让 AI 看看'}
                  </Button>
                  <Button
                    size="lg"
                    variant="ghost"
                    disabled={!canSubmit || phase === 'analyzing'}
                    onClick={() => void persist('raw')}
                  >
                    直接存原话
                  </Button>
                </div>
              )}

              {phase === 'analyzing' && <AnalyzingSkeleton />}
            </section>
          )}

          {(phase === 'feedback' || phase === 'refining' || phase === 'saving') && analysis && card && (
            <FeedbackPanel
              text={trimmed}
              analysis={analysis}
              card={card}
              onCardChange={setCard}
              editing={editing}
              setEditing={setEditing}
              followDone={followDone}
              followAnswer={followAnswer}
              setFollowAnswer={setFollowAnswer}
              refining={phase === 'refining'}
              saving={phase === 'saving'}
              onFollowSubmit={() => {
                const q = analysis.followup;
                if (!q || !followAnswer.trim()) return;
                void runAnalyze({ question: q, answer: followAnswer.trim() });
              }}
              onFollowSkip={() => setFollowDone({ question: analysis.followup ?? '' })}
              meta={{ source, ref: ref.trim(), minutes }}
              onConfirm={() => void persist('ai')}
              onBack={() => setPhase('compose')}
            />
          )}

          {phase === 'saved' && saved && (
            <SavedPanel card={saved} streak={stats?.streak_days ?? null} onAgain={reset} onLibrary={() => navigate('library', { cardId: saved.id })} />
          )}
        </div>
      </div>

      {/* 桌面右栏：进度 + 最近 */}
      <aside aria-label="学习进度" className="hidden lg:block">
        <div className="sticky top-10 flex flex-col gap-8">
          <section>
            <StatsRow stats={stats} loading={loading} />
            <div className="mt-6">
              <Heatmap stats={stats} today={today} highlightToday={phase === 'saved'} weeks={18} />
            </div>
          </section>
          {dueCount > 0 && (
            <button
              type="button"
              onClick={() => navigate('review')}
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
                  <button type="button" onClick={() => navigate('library')} className="text-[13px] font-medium text-v2-ink-2 hover:text-v2-ink">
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
                      onClick={() => navigate('library', { cardId: c.id })}
                      className="flex w-full items-baseline gap-3 py-3 text-left"
                    >
                      <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-v2-ink hover:underline hover:underline-offset-4">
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
    </div>
  );
}

function AnalyzingSkeleton() {
  return (
    <div aria-hidden className="mt-8 space-y-3">
      <div className="v2-skeleton h-4 w-24" />
      <div className="v2-skeleton h-4 w-full" />
      <div className="v2-skeleton h-4 w-4/5" />
      <div className="v2-skeleton h-4 w-3/5" />
    </div>
  );
}

function FeedbackPanel(props: {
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
  onFollowSubmit: () => void;
  onFollowSkip: () => void;
  meta: { source: OutputSource; ref: string; minutes: number };
  onConfirm: () => void;
  onBack: () => void;
}) {
  const { analysis, card, followDone } = props;
  const [showOriginal, setShowOriginal] = useState(false);
  const showFollow = Boolean(analysis.followup) && !followDone;

  return (
    <section aria-label="AI 反馈" className="v2-rise">
      <button
        type="button"
        onClick={() => setShowOriginal((v) => !v)}
        className="block w-full text-left"
        aria-expanded={showOriginal}
      >
        <span className="text-[13px] font-semibold text-v2-ink-3">你写的</span>
        <p className={cx('mt-1 whitespace-pre-wrap text-[15px] leading-[1.65] text-v2-ink-2', !showOriginal && 'line-clamp-2')}>
          {props.text}
        </p>
      </button>

      <div className="mt-8">
        <SectionLabel>判断</SectionLabel>
        <ul className="mt-3 space-y-3">
          {analysis.verdict.right.map((r, i) => (
            <li key={`r${i}`} className="flex gap-3 text-[15px] leading-[1.6] text-v2-ink">
              <span className="mt-[3px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-v2-accent-soft text-v2-accent-ink">
                <Check aria-label="对" className="h-3.5 w-3.5" strokeWidth={2.5} />
              </span>
              {r}
            </li>
          ))}
          {analysis.verdict.gaps.map((g, i) => (
            <li key={`g${i}`} className="flex gap-3 text-[15px] leading-[1.6] text-v2-ink">
              <span className="mt-[3px] flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-v2-warn-soft text-v2-warn">
                <AlertCircle aria-label="漏洞" className="h-3.5 w-3.5" strokeWidth={2.5} />
              </span>
              {g}
            </li>
          ))}
          {analysis.verdict.right.length + analysis.verdict.gaps.length === 0 && (
            <li className="text-[15px] text-v2-ink-2">没挑出问题。</li>
          )}
        </ul>
      </div>

      {showFollow && (
        <div className="mt-8 rounded-[16px] border border-v2-line bg-v2-surface p-4">
          <SectionLabel>追问一句</SectionLabel>
          <p className="mt-2 text-[16px] font-medium leading-[1.55] text-v2-ink">{analysis.followup}</p>
          <textarea
            value={props.followAnswer}
            onChange={(e) => props.setFollowAnswer(e.target.value)}
            placeholder="一句话补答"
            aria-label="补答"
            rows={2}
            maxLength={1500}
            disabled={props.refining}
            className="mt-3 block w-full resize-none rounded-[12px] border border-v2-line bg-v2-well px-3 py-2.5 leading-[1.6] text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
          />
          <div className="mt-3 flex gap-2">
            <Button size="sm" loading={props.refining} disabled={!props.followAnswer.trim()} onClick={props.onFollowSubmit}>
              补答
            </Button>
            <Button size="sm" variant="ghost" disabled={props.refining} onClick={props.onFollowSkip}>
              跳过
            </Button>
          </div>
        </div>
      )}
      {followDone?.answer && (
        <div className="mt-8">
          <SectionLabel>追问</SectionLabel>
          <p className="mt-2 text-[15px] leading-[1.6] text-v2-ink-2">{followDone.question}</p>
          <p className="mt-1 text-[15px] leading-[1.6] text-v2-ink">→ {followDone.answer}</p>
        </div>
      )}

      <div className="mt-8">
        <SectionLabel
          action={
            <button
              type="button"
              onClick={() => props.setEditing(!props.editing)}
              className="inline-flex h-8 items-center gap-1 rounded-full px-2 text-[13px] font-medium text-v2-ink-2 hover:bg-v2-well"
            >
              <Pencil aria-hidden className="h-3.5 w-3.5" />
              {props.editing ? '完成' : '改一改'}
            </button>
          }
        >
          知识卡片
        </SectionLabel>
        <article className="mt-3 rounded-[16px] border border-v2-line bg-v2-surface p-5">
          {props.editing ? (
            <div className="space-y-3">
              <EditField label="标题" value={card.title} max={40} onChange={(v) => props.onCardChange({ ...card, title: v })} />
              <EditField label="一句话核心" value={card.core} max={160} multiline onChange={(v) => props.onCardChange({ ...card, core: v })} />
              <EditField
                label="复习题"
                value={card.review_question}
                max={200}
                multiline
                onChange={(v) => props.onCardChange({ ...card, review_question: v })}
              />
            </div>
          ) : (
            <>
              <h3 className="text-[18px] font-semibold tracking-[-0.01em] text-v2-ink">{card.title}</h3>
              <p className="mt-2 text-[15px] leading-[1.65] text-v2-ink">{card.core}</p>
            </>
          )}
          {card.correction && (
            <div className="mt-4 border-t border-v2-line pt-4">
              <h4 className="text-[13px] font-semibold text-v2-ink-3">AI 纠正</h4>
              <p className="mt-1 text-[14px] leading-[1.65] text-v2-ink-2">{card.correction}</p>
            </div>
          )}
          {!props.editing && (
            <div className="mt-4 border-t border-v2-line pt-4">
              <h4 className="text-[13px] font-semibold text-v2-ink-3">复习题</h4>
              <p className="mt-1 text-[14px] leading-[1.65] text-v2-ink-2">{card.review_question}</p>
            </div>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <Tag>{OUTPUT_SOURCE_LABELS[props.meta.source]}</Tag>
            {props.meta.minutes > 0 && <Tag>{formatMinutes(props.meta.minutes)}</Tag>}
            {card.tags.map((t) => (
              <Tag key={t} tone="accent">
                {t}
              </Tag>
            ))}
            {props.meta.ref && (
              <span className="min-w-0 max-w-full truncate text-[12px] text-v2-ink-3">{props.meta.ref}</span>
            )}
          </div>
        </article>
      </div>

      <div className="sticky bottom-[calc(72px+env(safe-area-inset-bottom))] z-10 -mx-4 mt-6 bg-v2-bg px-4 pb-2 pt-3 sm:static sm:mx-0 sm:px-0 lg:bottom-0">
        <div className="flex gap-2 sm:flex-row-reverse sm:justify-start">
          <Button size="lg" block className="sm:w-auto sm:min-w-[200px]" loading={props.saving} disabled={props.refining} onClick={props.onConfirm}>
            确认入库
          </Button>
          <Button size="lg" variant="secondary" className="shrink-0" disabled={props.saving || props.refining} onClick={props.onBack}>
            重写
          </Button>
        </div>
      </div>
    </section>
  );
}

function EditField({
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
        <textarea value={value} maxLength={max} rows={3} onChange={(e) => onChange(e.target.value)} className={cx(cls, 'resize-none')} />
      ) : (
        <input value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} className={cx(cls, 'h-10')} />
      )}
    </label>
  );
}

function SavedPanel({
  card,
  streak,
  onAgain,
  onLibrary,
}: {
  card: KnowledgeCard;
  streak: number | null;
  onAgain: () => void;
  onLibrary: () => void;
}) {
  return (
    <section aria-live="polite" className="flex flex-col items-center py-10 text-center">
      <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden className="v2-success-ring">
        <circle cx="32" cy="32" r="30" fill="var(--v2-accent-soft)" />
        <path
          className="v2-success-check"
          d="M22 33 L29 40 L43 25"
          fill="none"
          stroke="var(--v2-accent)"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <h2 className="v2-rise mt-5 text-[22px] font-semibold tracking-[-0.01em] text-v2-ink" style={{ animationDelay: '200ms' }}>
        已入库
      </h2>
      <p className="v2-rise mt-2 max-w-[320px] text-[15px] leading-[1.6] text-v2-ink-2" style={{ animationDelay: '260ms' }}>
        明天提醒你复习「{card.title}」
        {card.ai_status === 'pending' && '，有空在知识库里补 AI 整理'}
      </p>
      {streak !== null && streak > 0 && (
        <p className="v2-rise v2-num mt-4 rounded-full bg-v2-accent-soft px-3 py-1 text-[14px] font-semibold text-v2-accent-ink" style={{ animationDelay: '320ms' }}>
          连续输出 {streak} 天
        </p>
      )}
      <div className="mt-8 flex w-full max-w-[360px] gap-2">
        <Button size="lg" variant="secondary" block onClick={onLibrary}>
          看卡片
        </Button>
        <Button size="lg" block onClick={onAgain}>
          再写一条
        </Button>
      </div>
    </section>
  );
}
