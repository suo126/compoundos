'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  ClipboardPaste,
  Clock3,
  Link2,
  MessageSquare,
  Mic,
  MicOff,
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
  findRelatedCards,
  formatMinutes,
  sourceForTimerPillar,
  timerLabelForPillar,
  type AnalyzeResult,
  type KnowledgeCard,
  type OutputSource,
} from '@/lib/v2/output';
import { useV2 } from './context';
import { OutputStrip } from './OutputStrip';
import { Heatmap, StatsRow } from './Progress';
import { WeeklyCommitmentsStrip } from './WeeklyCommitmentsStrip';
import { PasteJsonCheckoutSheet } from './PasteJsonCheckoutSheet';
import { AiInterrogatorSheet } from './AiInterrogatorSheet';
import { MotivationSheet } from './MotivationSheet';
import { MilestoneBanner } from './MilestoneBanner';
import { DayReplaySheet } from './DayReplaySheet';
import { Button, Chip, SectionLabel, Tag, cx, relativeDay } from './ui';

type Phase = 'compose' | 'analyzing' | 'feedback' | 'refining' | 'saving' | 'saved' | 'ai_failed';

const DRAFT_KEY = 'compoundos_v2_draft';
const SOURCE_KEY = 'compoundos_v2_last_source';

interface Draft { text: string; source: OutputSource; ref: string }

interface SpeechRecognitionLike {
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
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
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
  const {
    data,
    loading,
    refresh,
    dashboard,
    dashboardLoading,
    toast,
    lastSession,
    clearLastSession,
    navigate,
    sharePreset,
    outputPreset,
    setOutputPreset,
  } = useV2();

  const [text, setText] = useState('');
  const [source, setSource] = useState<OutputSource>('gemini');
  const [ref, setRef] = useState('');
  const [refOpen, setRefOpen] = useState(false);
  const [manualMinutes, setManualMinutes] = useState<string>('');
  const [minutesOpen, setMinutesOpen] = useState(false);
  const [sessionDetached, setSessionDetached] = useState(false);
  const [deepMode, setDeepMode] = useState(false);
  const [fsrsOptIn, setFsrsOptIn] = useState(false);
  const [pasteJsonOpen, setPasteJsonOpen] = useState(false);
  const [interrogatorOpen, setInterrogatorOpen] = useState(false);
  const [motivationOpen, setMotivationOpen] = useState(false);
  const [replayDate, setReplayDate] = useState<string | null>(null);

  const [speechSupported, setSpeechSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const [phase, setPhase] = useState<Phase>('compose');
  const [analysis, setAnalysis] = useState<AnalyzeResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [followAnswer, setFollowAnswer] = useState('');
  const [followDone, setFollowDone] = useState<{ question: string; answer?: string } | null>(null);
  const [card, setCard] = useState<AnalyzeResult['card'] | null>(null);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState<KnowledgeCard | null>(null);
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const idemKey = useRef<string>('');
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const alertRef = useRef<HTMLDivElement | null>(null);

  // 客户端探测语音识别能力（避免 hydration 差异）
  useEffect(() => {
    const t = window.setTimeout(() => {
      setSpeechSupported(Boolean(getSpeechRecognitionCtor()));
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  // 组件卸载或离开 compose 时终止语音识别
  useEffect(() => {
    if (phase !== 'compose' && recognitionRef.current) {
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
  }, [phase]);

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

  // 消费跨页预填（书架「问问 AI」/ 编程「让 AI 拆解」）
  useEffect(() => {
    if (!outputPreset) return;
    const t = window.setTimeout(() => {
      setText(outputPreset.text);
      if (outputPreset.source) setSource(outputPreset.source);
      if (outputPreset.ref) {
        setRef(outputPreset.ref);
        setRefOpen(true);
      } else {
        setRef('');
        setRefOpen(false);
      }
      setAnalysis(null);
      setCard(null);
      setSaved(null);
      setAiError(null);
      setFollowDone(null);
      setFollowAnswer('');
      setEditing(false);
      setFsrsOptIn(false);
      setPhase('compose');
      setOutputPreset(null);
      window.setTimeout(() => textRef.current?.focus(), 60);
    }, 0);
    return () => window.clearTimeout(t);
  }, [outputPreset, setOutputPreset]);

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

  // 防抖相关旧卡查询
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedQuery(text.trim());
    }, 300);
    return () => window.clearTimeout(t);
  }, [text]);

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
    el.style.height = `${Math.min(420, Math.max(88, el.scrollHeight))}px`;
  }, [text, phase]);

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
        if (chunk) {
          setText((prev) => {
            const sep = prev.trim().length > 0 ? (prev.endsWith('\n') || prev.endsWith(' ') ? '' : ' ') : '';
            return `${prev}${sep}${chunk}`.slice(0, 4000);
          });
        }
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
        mode: deepMode ? 'reasoning' : 'fast',
        ...(ref.trim() ? { ref: ref.trim() } : {}),
        ...(minutes ? { minutes } : {}),
        ...(followup ? { followup } : {}),
      });
      if (!res.ok) {
        if (followup) {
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
    [trimmed, source, deepMode, ref, minutes, toast],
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
      enqueue_review: fsrsOptIn,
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
    setFsrsOptIn(false);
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

  const allCards = useMemo(() => data?.cards ?? [], [data?.cards]);
  const stats = data?.stats ?? null;
  const today = data?.today ?? null;
  const recent = useMemo(() => allCards.slice(0, 5), [allCards]);
  const dueCount = stats?.due_count ?? 0;
  const composing = phase === 'compose' || phase === 'analyzing' || phase === 'ai_failed';

  const composeRelated = useMemo(() => {
    if (debouncedQuery.length < 8) return [];
    return findRelatedCards({ text: `${debouncedQuery} ${ref}`, source, tags: [] }, allCards, 2);
  }, [debouncedQuery, ref, source, allCards]);

  const feedbackRelated = useMemo(() => {
    if (!card) return [];
    return findRelatedCards(
      { title: card.title, text: `${trimmed}\n${card.core}`, tags: card.tags, source },
      allCards,
      2,
    );
  }, [card, trimmed, source, allCards]);

  const savedRelated = useMemo(() => {
    if (!saved) return [];
    return findRelatedCards(
      { id: saved.id, title: saved.title, text: `${saved.core}\n${saved.original}`, tags: saved.tags, source: saved.source },
      allCards,
      2,
    );
  }, [saved, allCards]);

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-12">
      <div className="min-w-0">
        {composing && <OutputStrip />}

        <div>
          {composing && (
            <section aria-label="写输出">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="v2-output-text"
                  className="min-w-0 text-[20px] font-semibold tracking-[-0.01em] text-v2-ink"
                >
                  刚学了什么？
                </label>
                {dashboard ? (
                  <button
                    type="button"
                    onClick={() => setMotivationOpen(true)}
                    aria-label={`动力与复盘：Lv.${dashboard.stats.level}，${dashboard.stats.total_xp} XP，连续 ${dashboard.stats.current_streak} 天`}
                    className="v2-num inline-flex h-11 shrink-0 items-center whitespace-nowrap rounded-full border border-v2-line bg-v2-surface px-3.5 text-[13px] font-medium text-v2-ink-2 transition-colors hover:bg-v2-well"
                  >
                    Lv.{dashboard.stats.level} · {dashboard.stats.total_xp} XP
                  </button>
                ) : dashboardLoading ? (
                  <span
                    aria-hidden
                    className="v2-num inline-flex h-11 shrink-0 items-center rounded-full border border-v2-line bg-v2-surface px-3.5 text-[13px] text-v2-ink-3"
                  >
                    — XP
                  </span>
                ) : null}
              </div>
              <p className="mt-0.5 text-[14px] text-v2-ink-3">用你自己的话说，说错也没关系，AI 会帮你找漏洞。</p>

              <div className="mt-2.5 rounded-[16px] border border-v2-line-strong bg-v2-surface transition-colors focus-within:border-v2-accent">
                <textarea
                  id="v2-output-text"
                  ref={textRef}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  disabled={phase === 'analyzing'}
                  placeholder="比如：注意力机制就是让每个词去看其它所有词，算出谁跟自己最相关……"
                  className="v2-serif block w-full resize-none rounded-[16px] bg-transparent px-4 pb-1.5 pt-3 text-[16px] text-v2-ink outline-none placeholder:text-v2-ink-3 disabled:opacity-60"
                  rows={3}
                  maxLength={4000}
                />
                <div className="flex flex-wrap items-center gap-0.5 px-1.5 pb-2 sm:gap-1 sm:px-3">
                  {attachedSession ? (
                    <span className="inline-flex h-11 -my-1 shrink-0 items-center gap-1 rounded-full bg-v2-accent-soft pl-3 pr-0.5 text-[13px] font-medium text-v2-accent-ink">
                      <Clock3 aria-hidden className="h-3.5 w-3.5" />
                      {timerLabelForPillar(attachedSession.pillar)} {attachedSession.minutes} 分钟
                      <button
                        type="button"
                        aria-label="不挂这次计时"
                        onClick={() => setSessionDetached(true)}
                        className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-v2-well"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  ) : minutesOpen ? (
                    <span className="inline-flex h-11 -my-1 shrink-0 items-center gap-1 rounded-full border border-v2-line bg-v2-well pl-3 pr-2.5 text-[13px] text-v2-ink-2">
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
                        className="v2-num h-10 w-12 bg-transparent text-right !text-[16px] text-v2-ink outline-none"
                      />
                      分钟
                    </span>
                  ) : (
                    <button
                      type="button"
                      aria-label="时长"
                      title="时长"
                      onClick={() => setMinutesOpen(true)}
                      className="inline-flex h-11 -my-1 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 text-[13px] font-medium text-v2-ink-3 hover:bg-v2-well hover:text-v2-ink-2 sm:gap-1 sm:px-2.5"
                    >
                      <Plus aria-hidden className="h-3.5 w-3.5 shrink-0" />
                      <span>时长</span>
                    </button>
                  )}
                  {!refOpen && (
                    <button
                      type="button"
                      aria-label="链接或书名"
                      title="链接或书名"
                      onClick={() => setRefOpen(true)}
                      className="inline-flex h-11 -my-1 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 text-[13px] font-medium text-v2-ink-3 hover:bg-v2-well hover:text-v2-ink-2 sm:gap-1 sm:px-2.5"
                    >
                      <Link2 aria-hidden className="h-3.5 w-3.5 shrink-0" />
                      <span className="sm:hidden">链接</span>
                      <span className="hidden sm:inline">链接或书名</span>
                    </button>
                  )}
                  {speechSupported && (
                    <button
                      type="button"
                      aria-label={listening ? '在听…点此停止' : '语音口述'}
                      title={listening ? '在听…点此停止' : '语音口述'}
                      aria-pressed={listening}
                      disabled={phase === 'analyzing'}
                      onClick={toggleDictation}
                      className={cx(
                        'inline-flex h-11 -my-1 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 text-[13px] font-medium transition-colors sm:gap-1 sm:px-2.5',
                        listening
                          ? 'bg-v2-accent-soft text-v2-accent-ink'
                          : 'text-v2-ink-3 hover:bg-v2-well hover:text-v2-ink-2',
                      )}
                    >
                      {listening ? <MicOff aria-hidden className="h-3.5 w-3.5 shrink-0" /> : <Mic aria-hidden className="h-3.5 w-3.5 shrink-0" />}
                      <span className="sm:hidden">{listening ? '在听…' : '语音'}</span>
                      <span className="hidden sm:inline">{listening ? '在听…点此停止' : '语音口述'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="贴 JSON 结账"
                    title="贴 JSON 结账"
                    disabled={phase === 'analyzing'}
                    onClick={() => setPasteJsonOpen(true)}
                    className="inline-flex h-11 -my-1 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 text-[13px] font-medium text-v2-ink-3 hover:bg-v2-well hover:text-v2-ink-2 sm:gap-1 sm:px-2.5"
                  >
                    <ClipboardPaste aria-hidden className="h-3.5 w-3.5 shrink-0" />
                    <span className="sm:hidden">贴JSON</span>
                    <span className="hidden sm:inline">贴 JSON 结账</span>
                  </button>
                  <button
                    type="button"
                    aria-label="多轮拷问"
                    title="多轮拷问"
                    disabled={phase === 'analyzing'}
                    onClick={() => setInterrogatorOpen(true)}
                    className="inline-flex h-11 -my-1 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 text-[13px] font-medium text-v2-ink-3 hover:bg-v2-well hover:text-v2-ink-2 sm:gap-1 sm:px-2.5"
                  >
                    <MessageSquare aria-hidden className="h-3.5 w-3.5 shrink-0" />
                    <span className="sm:hidden">拷问</span>
                    <span className="hidden sm:inline">多轮拷问</span>
                  </button>
                  <span className="v2-num ml-auto shrink-0 pr-1 text-[12px] text-v2-ink-3">{text.length > 0 ? text.length : ''}</span>
                </div>
                {refOpen && (
                  <div className="border-t border-v2-line px-4 py-1.5">
                    <input
                      value={ref}
                      onChange={(e) => setRef(e.target.value)}
                      placeholder="链接或书名（可选）"
                      aria-label="链接或书名"
                      maxLength={300}
                      className="h-11 w-full bg-transparent text-v2-ink outline-none placeholder:text-v2-ink-3"
                    />
                  </div>
                )}
              </div>

              <div className="mt-2.5">
                <span className="block text-[12px] font-semibold leading-4 text-v2-ink-3" id="v2-source-label">
                  从哪学的
                </span>
                <div
                  role="group"
                  aria-labelledby="v2-source-label"
                  className="mt-1.5 flex flex-wrap gap-1.5 sm:gap-2"
                >
                  {OUTPUT_SOURCES.map((s) => (
                    <Chip
                      key={s}
                      selected={source === s}
                      onClick={() => setSource(s)}
                      className="min-w-[44px] justify-center px-2.5 text-[13px] sm:px-3.5 sm:text-[14px]"
                    >
                      {OUTPUT_SOURCE_LABELS[s]}
                    </Chip>
                  ))}
                </div>
              </div>

              {phase === 'ai_failed' && (
                <div ref={alertRef} role="alert" className="v2-rise mt-5 scroll-mb-28 rounded-[14px] bg-v2-warn-soft p-4">
                  <p className="flex items-start gap-2 text-[14px] leading-relaxed text-v2-warn">
                    <AlertCircle aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      {aiError} 先把原话存成卡片，之后在知识库里一键补 AI 整理。
                    </span>
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="md" onClick={() => void persist('raw')}>
                      存原话卡片
                    </Button>
                    <Button size="md" variant="secondary" icon={<RotateCcw className="h-4 w-4" />} onClick={submit}>
                      再试一次
                    </Button>
                  </div>
                </div>
              )}

              {phase !== 'ai_failed' && (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row-reverse sm:items-center sm:justify-end">
                  <Button
                    size="lg"
                    onClick={submit}
                    loading={phase === 'analyzing'}
                    disabled={!canSubmit}
                    className="w-full sm:w-auto sm:min-w-[200px]"
                  >
                    {phase === 'analyzing' ? 'AI 正在接话…' : '让 AI 递一句'}
                  </Button>
                  <div className="flex items-center justify-between gap-2 sm:justify-start">
                    <Button
                      size="lg"
                      variant="secondary"
                      disabled={!canSubmit || phase === 'analyzing'}
                      onClick={() => void persist('raw')}
                      className="flex-1 sm:flex-none"
                    >
                      直接存下来
                    </Button>
                    <button
                      type="button"
                      aria-pressed={deepMode}
                      disabled={phase === 'analyzing'}
                      onClick={() => setDeepMode((v) => !v)}
                      className={cx(
                        'inline-flex h-12 shrink-0 items-center gap-1.5 rounded-[14px] border px-3.5 text-[14px] font-medium transition-colors',
                        deepMode
                          ? 'border-v2-accent bg-v2-accent-soft text-v2-accent-ink'
                          : 'border-v2-line bg-v2-surface text-v2-ink-2 hover:border-v2-line-strong hover:text-v2-ink',
                      )}
                    >
                      <span>深度追问</span>
                    </button>
                  </div>
                </div>
              )}
              {deepMode && phase === 'compose' && (
                <p className="mt-2 text-[12px] text-v2-ink-3">已开深度追问：慢一些，想更深。</p>
              )}

              {/* 手机首屏：仅保留一条 slim 复习提示条 */}
              {dueCount > 0 && phase === 'compose' && (
                <button
                  type="button"
                  onClick={() => navigate('review')}
                  className="mt-4 flex h-11 w-full items-center justify-between rounded-[12px] bg-v2-accent-soft px-4 text-[14px] font-medium text-v2-accent-ink lg:hidden"
                >
                  <span className="v2-num">今日待复习 {dueCount} 张</span>
                  <ArrowRight aria-hidden className="h-4 w-4" />
                </button>
              )}

              {/* 大满贯 / 升级纸质横幅（仅命中时显示，可关闭） */}
              {phase === 'compose' && <MilestoneBanner />}

              {/* 默认折叠的极薄本周承诺单行入口（不占首屏高度） */}
              {phase === 'compose' && <WeeklyCommitmentsStrip />}

              {phase === 'compose' && composeRelated.length > 0 && (
                <RelatedCardsList
                  cards={composeRelated}
                  today={today}
                  onOpen={(id) => navigate('library', { cardId: id, section: 'cards' })}
                />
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
              fsrsOptIn={fsrsOptIn}
              setFsrsOptIn={setFsrsOptIn}
              relatedCards={feedbackRelated}
              today={today}
              onOpenRelated={(id) => navigate('library', { cardId: id, section: 'cards' })}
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
            <SavedPanel
              card={saved}
              streak={stats?.streak_days ?? null}
              relatedCards={savedRelated}
              today={today}
              onOpenRelated={(id) => navigate('library', { cardId: id, section: 'cards' })}
              onAgain={reset}
              onLibrary={() => navigate('library', { cardId: saved.id, section: 'cards' })}
            />
          )}
        </div>
      </div>

      {/* 桌面右栏：进度 + 最近 */}
      <aside aria-label="学习进度" className="hidden lg:block">
        <div className="sticky top-10 flex flex-col gap-8">
          <section>
            <StatsRow stats={stats} loading={loading} />
            <div className="mt-6">
              <Heatmap
                stats={stats}
                today={today}
                highlightToday={phase === 'saved'}
                weeks={18}
                onSelectDate={setReplayDate}
                selectedDate={replayDate}
              />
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
                  <button type="button" onClick={() => navigate('library', { section: 'cards' })} className="text-[13px] font-medium text-v2-ink-2 hover:text-v2-ink">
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
                      onClick={() => navigate('library', { cardId: c.id, section: 'cards' })}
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

      <PasteJsonCheckoutSheet open={pasteJsonOpen} onClose={() => setPasteJsonOpen(false)} />
      <AiInterrogatorSheet
        open={interrogatorOpen}
        onClose={() => setInterrogatorOpen(false)}
        seedText={text}
        initialSource={source}
        initialRef={ref.trim() || null}
      />
      <MotivationSheet open={motivationOpen} onClose={() => setMotivationOpen(false)} />
      <DayReplaySheet date={replayDate} onClose={() => setReplayDate(null)} />
    </div>
  );
}

function RelatedCardsList({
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
  fsrsOptIn: boolean;
  setFsrsOptIn: (v: boolean) => void;
  relatedCards: KnowledgeCard[];
  today: string | null;
  onOpenRelated: (id: string) => void;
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
        <p className={cx('v2-serif mt-1 whitespace-pre-wrap text-[15px] text-v2-ink-2', !showOriginal && 'line-clamp-2')}>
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
        <div className="mt-8 border-t border-v2-line pt-6">
          <SectionLabel>追问一句</SectionLabel>
          <p className="v2-serif mt-2 text-[16px] font-medium text-v2-ink">{analysis.followup}</p>
          <textarea
            value={props.followAnswer}
            onChange={(e) => props.setFollowAnswer(e.target.value)}
            placeholder="一句话补答"
            aria-label="补答"
            rows={2}
            maxLength={1500}
            disabled={props.refining}
            className="v2-serif mt-3 block w-full resize-none rounded-[12px] border border-v2-line-strong bg-v2-surface px-3.5 py-2.5 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="md" loading={props.refining} disabled={!props.followAnswer.trim()} onClick={props.onFollowSubmit}>
              补答
            </Button>
            <Button size="md" variant="ghost" disabled={props.refining} onClick={props.onFollowSkip}>
              跳过
            </Button>
          </div>
        </div>
      )}
      {followDone?.answer && (
        <div className="mt-8">
          <SectionLabel>追问</SectionLabel>
          <p className="v2-serif mt-2 text-[15px] text-v2-ink-2">{followDone.question}</p>
          <p className="v2-serif mt-1 text-[15px] text-v2-ink">→ {followDone.answer}</p>
        </div>
      )}

      <div className="mt-8">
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
          {!props.editing && (
            <div className="mt-4 border-t border-v2-line pt-4">
              <h4 className="text-[13px] font-semibold text-v2-ink-3">复习题</h4>
              <p className="v2-serif mt-1 text-[14px] text-v2-ink-2">{card.review_question}</p>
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

        {/* FSRS opt-in 开关 */}
        <label className="mt-4 flex min-h-[44px] cursor-pointer items-start gap-3 py-1">
          <input
            type="checkbox"
            checked={props.fsrsOptIn}
            onChange={(e) => props.setFsrsOptIn(e.target.checked)}
            className="mt-1 h-4 w-4 shrink-0 accent-[var(--v2-accent)]"
          />
          <span className="min-w-0 flex-1">
            <span className="block text-[14px] font-medium text-v2-ink">加入复习排程</span>
            <span className="block text-[12px] text-v2-ink-3">默认只归档到知识库，不占每日复习</span>
          </span>
        </label>
      </div>

      {props.relatedCards.length > 0 && (
        <RelatedCardsList
          cards={props.relatedCards}
          today={props.today}
          onOpen={props.onOpenRelated}
        />
      )}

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
        <textarea value={value} maxLength={max} rows={3} onChange={(e) => onChange(e.target.value)} className={cx(cls, 'v2-serif resize-none')} />
      ) : (
        <input value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} className={cx(cls, 'h-11')} />
      )}
    </label>
  );
}

function SavedPanel({
  card,
  streak,
  relatedCards,
  today,
  onOpenRelated,
  onAgain,
  onLibrary,
}: {
  card: KnowledgeCard;
  streak: number | null;
  relatedCards: KnowledgeCard[];
  today: string | null;
  onOpenRelated: (id: string) => void;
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
      <p className="v2-rise mt-2 max-w-[340px] text-[15px] leading-[1.6] text-v2-ink-2" style={{ animationDelay: '260ms' }}>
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
      {relatedCards.length > 0 && (
        <div className="mt-6 w-full max-w-[420px] text-left">
          <RelatedCardsList cards={relatedCards} today={today} onOpen={onOpenRelated} />
        </div>
      )}
    </section>
  );
}
