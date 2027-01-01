'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ClipboardPaste,
  Clock3,
  Link2,
  MessageSquare,
  Mic,
  MicOff,
  Pencil,
  Plus,
  X,
} from 'lucide-react';
import {
  DEMO_MODE,
  analyzeOutput,
  newIdempotencyKey,
  saveCard,
  type ApiResult,
} from '@/lib/v2/client';
import {
  DRAFT_KEY_AI_SESSION,
  DRAFT_KEY_OUTPUT,
  clearDraft,
  guessSourceFromShareText,
  hasCompleteAiSessionAnalysis,
  isAiSessionDraft,
  normalizeOutputDraft,
  readDraft,
  type AiSessionDraft,
  type OutputDraft,
} from '@/lib/v2/draft-store';
import {
  OUTPUT_SOURCES,
  OUTPUT_SOURCE_LABELS,
  buildFallbackCard,
  sourceForTimerPillar,
  timerLabelForPillar,
  type AnalyzeResult,
  type CreateCardInput,
  type KnowledgeCard,
  type OutputSource,
} from '@/lib/v2/output';
import {
  clearTimerBridge,
  readTimerBridge,
  type TimerBridgeContext,
} from '@/lib/v2/timer-bridge';
import { OUTPUT_TEXT_MAX, mergePresetWithDraft } from '@/lib/v2/preset';
import { resolveOutputSubmitKey } from '@/lib/v2/shortcuts';
import { V24_ASSETS } from '@/lib/v2/v24';
import { enqueueOfflineWrite, flushOfflineOutbox } from '@/lib/offline-outbox';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { triggerParticleBurst } from '@/components/motion/MotionPrimitives';
import { useV2 } from './context';
import { OutputStrip } from './OutputStrip';
import { WeeklyCommitmentsStrip } from './WeeklyCommitmentsStrip';
import { MoodDotStrip } from './MoodDotStrip';
import { NightlySummaryCard } from './NightlySummaryCard';
import { PasteJsonCheckoutSheet } from './PasteJsonCheckoutSheet';
import { AiInterrogatorSheet } from './AiInterrogatorSheet';
import { MotivationSheet } from './MotivationSheet';
import { MotivationPill } from './MotivationPill';
import { MilestoneBanner } from './MilestoneBanner';
import { DayReplaySheet } from './DayReplaySheet';
import { AssetIcon, HeroBanner } from './V2Media';
import {
  AnalyzingSkeleton,
  FeedbackCardArticle,
  OutputProgressAside,
  VerdictList,
  useOutputDictation,
} from './OutputParts';
import { CardEchoSection } from './CardEchoSection';
import { TimerBridgeCapsule } from './TimerBridgeCapsule';
import { DraftRestoreChip } from './DraftRestoreChip';
import { SoftCapsule } from './SoftCapsule';
import { useDraftPersist } from './useDraftPersist';
import { Button, Chip, SectionLabel, cx } from './ui';

type Phase = 'compose' | 'analyzing' | 'feedback' | 'refining' | 'saving' | 'saved';

const SOURCE_KEY = 'compoundos_v2_last_source';
const FAST_ANALYZE_TIMEOUT_MS = 5_000;
const DEEP_ANALYZE_TIMEOUT_MS = 30_000;
const AI_BUSY_COPY = 'AI 暂时忙，内容已先存好 · 稍后可补一句追问';
const OFFLINE_QUEUED_COPY = '已存本机，联网后自动同步';

function validateAiSessionDraft(data: unknown): AiSessionDraft | null {
  return isAiSessionDraft(data) ? data : null;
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
    clearSharePreset,
    outputPreset,
    setOutputPreset,
    setAiBusy,
  } = useV2();

  const [text, setText] = useState('');
  const [source, setSource] = useState<OutputSource>('gemini');
  const [ref, setRef] = useState('');
  const [refOpen, setRefOpen] = useState(false);
  const [manualMinutes, setManualMinutes] = useState<string>('');
  const [minutesOpen, setMinutesOpen] = useState(false);
  const [sessionDetached, setSessionDetached] = useState(false);
  const [timerBridge, setTimerBridge] = useState<TimerBridgeContext | null>(null);
  const [appliedBridge, setAppliedBridge] = useState<TimerBridgeContext | null>(null);
  const [deepMode, setDeepMode] = useState(false);
  const [fsrsOptIn, setFsrsOptIn] = useState(false);
  const [pasteJsonOpen, setPasteJsonOpen] = useState(false);
  const [interrogatorOpen, setInterrogatorOpen] = useState(false);
  const [motivationOpen, setMotivationOpen] = useState(false);
  const [replayDate, setReplayDate] = useState<string | null>(null);

  const [phase, setPhase] = useState<Phase>('compose');
  const [analysis, setAnalysis] = useState<AnalyzeResult | null>(null);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [offlineQueued, setOfflineQueued] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);
  const [followAnswer, setFollowAnswer] = useState('');
  const [followDone, setFollowDone] = useState<{ question: string; answer?: string } | null>(null);
  const [card, setCard] = useState<AnalyzeResult['card'] | null>(null);
  const [sessionUpdatedAt, setSessionUpdatedAt] = useState<number>(0);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState<KnowledgeCard | null>(null);
  const [debouncedQuery, setDebouncedQuery] = useState('');

  const idemKey = useRef<string>('');
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const lastSessionRef = useRef(lastSession);
  const submitLock = useSubmitLock();
  const retryLock = useSubmitLock();

  useEffect(() => {
    lastSessionRef.current = lastSession;
  }, [lastSession]);

  const appendDictation = useCallback((chunk: string) => {
    setText((prev) => {
      const sep = prev.trim().length > 0 ? (prev.endsWith('\n') || prev.endsWith(' ') ? '' : ' ') : '';
      return `${prev}${sep}${chunk}`.slice(0, 4000);
    });
  }, []);

  const { speechSupported, listening, toggleDictation } = useOutputDictation({
    active: phase === 'compose',
    onAppend: appendDictation,
    toast,
  });

  const bridgePending = timerBridge !== null;
  const attachedSession =
    !sessionDetached && !bridgePending ? (appliedBridge ?? lastSession) : null;
  const minutes = attachedSession
    ? attachedSession.minutes
    : manualMinutes
      ? Math.max(0, Math.min(600, Math.round(Number(manualMinutes) || 0)))
      : 0;
  const trimmed = text.trim();
  const overLimit = trimmed.length > OUTPUT_TEXT_MAX;
  const canSubmit = trimmed.length >= 4 && !overLimit;

  // 主输出草稿保护（300ms 防抖 + visibilitychange / pagehide 同步落盘）
  const outputDraftValue = useMemo<OutputDraft>(() => ({ text, source, ref }), [text, source, ref]);
  const handleOutputRestored = useCallback((draft: OutputDraft) => {
    setText((prev) => (prev ? prev : draft.text));
    if (draft.ref) {
      setRef((prev) => (prev ? prev : draft.ref));
      setRefOpen(true);
    }
    setSource(draft.source);
  }, []);
  const {
    restoredAt: outputRestoredAt,
    clear: clearOutputDraft,
    dismissRestored: dismissOutputRestored,
  } = useDraftPersist<OutputDraft>({
    key: DRAFT_KEY_OUTPUT,
    value: outputDraftValue,
    enabled: phase === 'compose',
    validate: normalizeOutputDraft,
    onRestored: handleOutputRestored,
  });

  // 多轮 AI 拷问完整会话态保护
  const aiSessionValue = useMemo<AiSessionDraft>(
    () => ({
      rawInput: trimmed,
      aiQuestion: analysis?.followup ?? null,
      userReply: followDone?.answer ?? '',
      linkedTimerContext: attachedSession
        ? { pillar: attachedSession.pillar, minutes: attachedSession.minutes }
        : null,
      updatedAt: sessionUpdatedAt,
      source,
      ref,
      minutes,
      deepMode,
      analysis,
      card,
      followDone,
      followAnswer,
    }),
    [
      trimmed,
      analysis,
      followDone,
      attachedSession,
      sessionUpdatedAt,
      source,
      ref,
      minutes,
      deepMode,
      card,
      followAnswer,
    ],
  );
  const handleAiSessionRestored = useCallback(
    (draft: AiSessionDraft) => {
      if (!hasCompleteAiSessionAnalysis(draft)) {
        setText((prev) => (prev ? prev : draft.rawInput));
        if (typeof window !== 'undefined') {
          clearDraft(window.localStorage, DRAFT_KEY_AI_SESSION);
        }
        return;
      }
      setText(draft.rawInput);
      setSource(draft.source);
      setRef(draft.ref);
      setRefOpen(Boolean(draft.ref));
      setDeepMode(draft.deepMode);
      setAnalysis(draft.analysis);
      setCard(draft.card);
      setFollowDone(draft.followDone);
      setFollowAnswer(draft.followAnswer);
      setSessionUpdatedAt(draft.updatedAt);
      if (draft.linkedTimerContext === null) {
        if (lastSessionRef.current) setSessionDetached(true);
        if (draft.minutes > 0) setManualMinutes(String(draft.minutes));
      }
      setPhase('feedback');
      dismissOutputRestored();
    },
    [dismissOutputRestored],
  );
  const {
    restoredAt: aiSessionRestoredAt,
    clear: clearAiSessionDraft,
    dismissRestored: dismissAiSessionRestored,
  } = useDraftPersist<AiSessionDraft>({
    key: DRAFT_KEY_AI_SESSION,
    value: aiSessionValue,
    enabled: phase === 'feedback' || phase === 'refining',
    validate: validateAiSessionDraft,
    onRestored: handleAiSessionRestored,
  });

  // 无草稿时恢复上次使用的来源
  useEffect(() => {
    const t = window.setTimeout(() => {
      const savedDraft = readDraft<unknown>(window.localStorage, DRAFT_KEY_OUTPUT);
      const hasDraft = savedDraft.ok && normalizeOutputDraft(savedDraft.data) !== null;
      if (!hasDraft) {
        const lastSource = window.localStorage.getItem(SOURCE_KEY) as OutputSource | null;
        if (lastSource && (OUTPUT_SOURCES as readonly string[]).includes(lastSource)) {
          setSource(lastSource);
        }
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  // 消费 PWA 分享参数（只填 ref/source，不覆盖已有正文草稿，不显示恢复 chip，消费后即清）
  useEffect(() => {
    if (!sharePreset) return;
    const t = window.setTimeout(() => {
      setRef(sharePreset.slice(0, 300));
      setRefOpen(true);
      const guessed = guessSourceFromShareText(sharePreset);
      if (guessed) setSource(guessed);
      clearSharePreset();
    }, 0);
    return () => window.clearTimeout(t);
  }, [sharePreset, clearSharePreset]);

  // 消费跨页预填（书架「问问 AI」/ 编程「让 AI 拆解」/ 英语「造句」等；已有草稿时不静默覆盖）
  useEffect(() => {
    if (!outputPreset) return;
    const t = window.setTimeout(() => {
      const liveText = textRef.current?.value ?? '';
      let existingText = liveText;
      if (!existingText.trim()) {
        const stored = readDraft<unknown>(window.localStorage, DRAFT_KEY_OUTPUT);
        const storedDraft = stored.ok ? normalizeOutputDraft(stored.data) : null;
        existingText = storedDraft?.text ?? '';
      }
      const merged = mergePresetWithDraft(outputPreset.text, existingText);
      setText(merged.text);
      if (merged.preserved) {
        toast('已带入；原来的草稿接在下方', 'success');
      }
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
      setAiNotice(null);
      setOfflineQueued(false);
      setFollowDone(null);
      setFollowAnswer('');
      setEditing(false);
      setFsrsOptIn(false);
      dismissOutputRestored();
      clearAiSessionDraft();
      setPhase('compose');
      setOutputPreset(null);
      window.setTimeout(() => textRef.current?.focus(), 60);
    }, 0);
    return () => window.clearTimeout(t);
  }, [outputPreset, setOutputPreset, dismissOutputRestored, clearAiSessionDraft, toast]);

  // 计时会话与静音计时衔接胶囊（2h TTL；挂起期间不重复自动挂载旧 chip）
  useEffect(() => {
    const t = window.setTimeout(() => {
      const bridge = readTimerBridge();
      setTimerBridge(bridge);
      if (!bridge && lastSession) {
        const savedDraft = readDraft<unknown>(window.localStorage, DRAFT_KEY_OUTPUT);
        const normalized = savedDraft.ok ? normalizeOutputDraft(savedDraft.data) : null;
        if (!normalized) setSource(sourceForTimerPillar(lastSession.pillar));
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [lastSession]);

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
    }
  }, [phase]);

  // textarea 自适应高度
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(420, Math.max(88, el.scrollHeight))}px`;
  }, [text, phase]);

  const runAnalyze = useCallback(
    async (followup?: { question: string; answer: string }) => {
      if (!submitLock.tryLock()) return;
      setAiNotice(null);
      setOfflineQueued(false);
      setPhase(followup ? 'refining' : 'analyzing');
      setAiBusy(true);
      const controller = new AbortController();
      const timeoutMs = deepMode ? DEEP_ANALYZE_TIMEOUT_MS : FAST_ANALYZE_TIMEOUT_MS;
      let timerId: number | null = null;
      const timeoutPromise = new Promise<ApiResult<AnalyzeResult>>((resolve) => {
        timerId = window.setTimeout(() => {
          controller.abort();
          resolve({ ok: false, error: '请求超时，请重试', code: 'TIMEOUT', status: 408 });
        }, timeoutMs);
      });
      try {
        const res = await Promise.race([
          analyzeOutput(
            {
              text: trimmed,
              source,
              mode: deepMode ? 'reasoning' : 'fast',
              ...(ref.trim() ? { ref: ref.trim() } : {}),
              ...(minutes ? { minutes } : {}),
              ...(followup ? { followup } : {}),
            },
            controller.signal,
          ),
          timeoutPromise,
        ]);
        if (timerId !== null) window.clearTimeout(timerId);
        if (!res.ok) {
          if (followup) {
            setFollowDone(followup);
            setSessionUpdatedAt(Date.now());
            setAiNotice(AI_BUSY_COPY);
            setPhase('feedback');
            return;
          }
          setAiNotice(AI_BUSY_COPY);
          setPhase('compose');
          return;
        }
        setAnalysis(res.data);
        setCard(res.data.card);
        setSessionUpdatedAt(Date.now());
        if (followup) setFollowDone(followup);
        dismissAiSessionRestored();
        setPhase('feedback');
      } finally {
        if (timerId !== null) window.clearTimeout(timerId);
        setAiBusy(false);
        submitLock.release();
      }
    },
    [trimmed, source, deepMode, ref, minutes, setAiBusy, submitLock, dismissAiSessionRestored],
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
    if (!submitLock.tryLock()) return;
    const base = mode === 'raw' || !card ? buildFallbackCard(trimmed) : card;
    if (!idemKey.current) idemKey.current = newIdempotencyKey();
    const originalWithFollow = (followDone?.answer && mode === 'ai'
      ? `${trimmed}\n\n追问：${followDone.question}\n补答：${followDone.answer}` : trimmed).slice(0, OUTPUT_TEXT_MAX);
    const cardInput: CreateCardInput = {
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
    };
    setPhase('saving');
    try {
      const res = await saveCard(cardInput);
      if (!res.ok) {
        if (res.code === 'NETWORK' || res.status === 0) {
          await enqueueOfflineWrite({
            url: '/api/output/cards',
            method: 'POST',
            body: cardInput as unknown as Record<string, unknown>,
            idempotencyKey: idemKey.current,
            label: `存卡：${base.title.slice(0, 40)}`,
          });
          setOfflineQueued(true);
          setAiNotice(null);
          setPhase(mode === 'ai' ? 'feedback' : 'compose');
          return;
        }
        setPhase(mode === 'ai' ? 'feedback' : 'compose');
        toast(`没存上：${res.error}`, 'error');
        return;
      }
      setSaved(res.data);
      setOfflineQueued(false);
      setAiNotice(null);
      setPhase('saved');
      clearOutputDraft();
      clearAiSessionDraft();
      try {
        window.localStorage.setItem(SOURCE_KEY, source);
      } catch {
        // ignore
      }
      if (attachedSession) {
        clearLastSession();
        clearTimerBridge();
        setAppliedBridge(null);
      }
      void refresh();
    } finally {
      submitLock.release();
    }
  }

  function reset() {
    setText('');
    setRef('');
    setRefOpen(false);
    setManualMinutes('');
    setMinutesOpen(false);
    setSessionDetached(false);
    setAppliedBridge(null);
    setFsrsOptIn(false);
    setAnalysis(null);
    setCard(null);
    setSaved(null);
    setAiNotice(null);
    setOfflineQueued(false);
    setFollowDone(null);
    setFollowAnswer('');
    setEditing(false);
    idemKey.current = '';
    clearAiSessionDraft();
    setPhase('compose');
    window.setTimeout(() => textRef.current?.focus(), 50);
  }

  function handleClearRestored() {
    setText('');
    setRef('');
    setRefOpen(false);
    clearOutputDraft();
  }

  function handleClearAiSession() {
    clearAiSessionDraft();
    setAnalysis(null);
    setCard(null);
    setFollowDone(null);
    setFollowAnswer('');
    setEditing(false);
    setAiNotice(null);
    setOfflineQueued(false);
    setPhase('compose');
  }

  async function handleRetryOfflineSync() {
    if (DEMO_MODE) return;
    if (!retryLock.tryLock()) return;
    setRetryingSync(true);
    try {
      const summary = await flushOfflineOutbox();
      if (summary.replayed > 0) {
        setOfflineQueued(false);
        clearOutputDraft();
        clearAiSessionDraft();
        reset();
        toast('已同步到云端', 'success');
        void refresh();
      }
    } finally {
      setRetryingSync(false);
      retryLock.release();
    }
  }

  function handleApplyTimerBridge(bridge: TimerBridgeContext) {
    clearTimerBridge();
    setTimerBridge(null);
    setAppliedBridge(bridge);
    setSessionDetached(false);
    setSource(sourceForTimerPillar(bridge.pillar));
    if (!lastSession) {
      setManualMinutes(String(bridge.minutes));
    }
  }

  function handleDismissTimerBridge() {
    clearTimerBridge();
    setTimerBridge(null);
    setAppliedBridge(null);
    setSessionDetached(true);
  }

  const allCards = useMemo(() => data?.cards ?? [], [data?.cards]);
  const stats = data?.stats ?? null;
  const today = data?.today ?? null;
  const recent = useMemo(() => allCards.slice(0, 5), [allCards]);
  const dueCount = stats?.due_count ?? 0;
  const composing = phase === 'compose' || phase === 'analyzing' || (phase === 'saving' && !analysis);

  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-12">
      <div className="min-w-0">
        {composing && <OutputStrip />}

        <div>
          {composing && (
            <section aria-label="写输出">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <AssetIcon src={V24_ASSETS.outputQuill} size={22} eager />
                  <label
                    htmlFor="v2-output-text"
                    className="min-w-0 truncate text-[20px] font-semibold tracking-[-0.01em] text-v2-ink"
                  >
                    刚学了什么？
                  </label>
                </div>
                {/* 动力胶囊：Lv.X · XP */}
                <MotivationPill
                  dashboard={dashboard}
                  loading={dashboardLoading}
                  onOpen={() => setMotivationOpen(true)}
                />
              </div>
              <p className="mt-0.5 text-[14px] text-v2-ink-3">用你自己的话说，说错也没关系，AI 会帮你找漏洞。</p>

              {phase === 'compose' && timerBridge && (
                <TimerBridgeCapsule
                  bridge={timerBridge}
                  onApply={handleApplyTimerBridge}
                  onDismiss={handleDismissTimerBridge}
                />
              )}

              <div className="v2-focus-glow mt-1.5 rounded-[16px] border border-v2-line-strong bg-v2-surface transition-colors focus-within:border-v2-accent">
                <textarea
                  id="v2-output-text"
                  ref={textRef}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      resolveOutputSubmitKey({
                        key: e.key,
                        ctrlOrMeta: e.ctrlKey || e.metaKey,
                        isComposing: e.nativeEvent.isComposing || e.keyCode === 229,
                      })
                    ) {
                      e.preventDefault();
                      submit();
                    }
                  }}
                  disabled={phase === 'analyzing'}
                  placeholder="比如：注意力机制就是让每个词去看其它所有词，算出谁跟自己最相关……"
                  className="v2-serif block w-full resize-none rounded-[16px] bg-transparent px-4 pb-1.5 pt-3 text-[16px] text-v2-ink outline-none placeholder:text-v2-ink-3 disabled:opacity-60"
                  rows={3}
                />
                <div className="flex flex-wrap items-center gap-0.5 px-1.5 pb-2 sm:gap-1 sm:px-3">
                  {attachedSession ? (
                    <span className="inline-flex h-11 -my-1 shrink-0 items-center gap-1 rounded-full bg-v2-accent-soft pl-3 pr-0.5 text-[13px] font-medium text-v2-accent-ink">
                      <Clock3 aria-hidden className="h-3.5 w-3.5" />
                      {timerLabelForPillar(attachedSession.pillar)} {attachedSession.minutes} 分钟
                      <button
                        type="button"
                        aria-label="不挂这次计时"
                        onClick={() => {
                          setSessionDetached(true);
                          setAppliedBridge(null);
                        }}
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
                  <span className={cx('v2-num ml-auto shrink-0 pr-1 text-[12px]', overLimit ? 'text-v2-warn' : 'text-v2-ink-3')}>
                    {text.length > 0 ? `${text.length} / ${OUTPUT_TEXT_MAX}` : ''}
                  </span>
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
                {outputRestoredAt !== null && (
                  <div className="flex justify-end px-2 pb-1 -mt-1.5">
                    <DraftRestoreChip updatedAt={outputRestoredAt} onClear={handleClearRestored} />
                  </div>
                )}
              </div>
              {overLimit && (
                <p role="status" className="mt-1.5 text-[13px] text-v2-warn">
                  已超出 {trimmed.length - OUTPUT_TEXT_MAX} 字（上限 {OUTPUT_TEXT_MAX}）——内容原样保留在框里，删掉一点就能提交
                </p>
              )}

              <div className="mt-1.5">
                <span className="block text-[12px] font-semibold leading-4 text-v2-ink-3" id="v2-source-label">
                  从哪学的
                </span>
                <div
                  role="group"
                  aria-labelledby="v2-source-label"
                  className="mt-1 flex flex-wrap gap-1 sm:gap-2"
                >
                  {OUTPUT_SOURCES.map((s) => (
                    <Chip key={s} compact selected={source === s} onClick={() => setSource(s)}>
                      {OUTPUT_SOURCE_LABELS[s]}
                    </Chip>
                  ))}
                </div>
              </div>
              {phase === 'compose' && today && <MoodDotStrip today={today} />}

              <div className="mt-1.5 flex flex-col gap-2 sm:flex-row-reverse sm:items-center sm:justify-end">
                <Button
                  size="lg"
                  onClick={submit}
                  loading={phase === 'analyzing'}
                  disabled={!canSubmit || phase === 'saving'}
                  className={cx(
                    'v2-shimmer w-full sm:w-auto sm:min-w-[200px]',
                    phase === 'analyzing' && 'v2-shimmer-active',
                  )}
                >
                  {phase === 'analyzing' ? 'AI 正在接话…' : '让 AI 递一句'}
                </Button>
                <div className="flex items-center justify-between gap-2 sm:justify-start">
                  <Button
                    size="lg"
                    variant="secondary"
                    loading={phase === 'saving'}
                    disabled={!canSubmit || phase === 'analyzing'}
                    onClick={() => void persist('raw')}
                    className="flex-1 sm:flex-none"
                  >
                    直接存下来
                  </Button>
                  <button
                    type="button"
                    aria-pressed={deepMode}
                    disabled={phase === 'analyzing' || phase === 'saving'}
                    onClick={() => setDeepMode((v) => !v)}
                    className={cx(
                      'v2-tactile-btn inline-flex h-12 shrink-0 items-center gap-1.5 rounded-[14px] border px-3.5 text-[14px] font-medium',
                      deepMode
                        ? 'border-v2-accent bg-v2-accent-soft text-v2-accent-ink'
                        : 'border-v2-line bg-v2-surface text-v2-ink-2 hover:border-v2-line-strong hover:text-v2-ink',
                    )}
                  >
                    <span>深度追问</span>
                  </button>
                </div>
              </div>

              {aiNotice && phase === 'compose' && (
                <SoftCapsule className="mt-2.5">{aiNotice}</SoftCapsule>
              )}
              {offlineQueued && phase === 'compose' && (
                <SoftCapsule
                  className="mt-2.5"
                  actionLabel="重试"
                  actionLoading={retryingSync}
                  onAction={() => void handleRetryOfflineSync()}
                >
                  {OFFLINE_QUEUED_COPY}
                </SoftCapsule>
              )}
              {deepMode && phase === 'compose' && (
                <p className="mt-2 text-[12px] text-v2-ink-3">已开深度追问：慢一些，想更深。</p>
              )}

              {/* 手机首屏：仅保留一条 slim 复习提示条 */}
              {dueCount > 0 && phase === 'compose' && (
                <button
                  type="button"
                  onClick={() => navigate('review')}
                  className="v2-tactile-btn mt-2 flex h-11 w-full items-center justify-between rounded-[12px] bg-v2-accent-soft px-4 text-[14px] font-medium text-v2-accent-ink lg:hidden"
                >
                  <span className="v2-num">今日待复习 {dueCount} 张</span>
                  <ArrowRight aria-hidden className="h-4 w-4" />
                </button>
              )}

              {/* 大满贯 / 升级纸质横幅（仅命中时显示，可关闭） */}
              {phase === 'compose' && <MilestoneBanner />}

              {/* 默认折叠的极薄本周承诺单行入口（不占首屏高度） */}
              {phase === 'compose' && <WeeklyCommitmentsStrip />}
              {phase === 'compose' && <NightlySummaryCard />}

              {phase === 'compose' && debouncedQuery.length >= 8 && (
                <CardEchoSection target={{ original: `${debouncedQuery} ${ref}`.trim(), source, ref: ref.trim() || null }} />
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
              onFollowSubmit={() => {
                const q = analysis.followup;
                if (!q || !followAnswer.trim()) return;
                void runAnalyze({ question: q, answer: followAnswer.trim() });
              }}
              onFollowSkip={() => {
                setFollowDone({ question: analysis.followup ?? '' });
                setSessionUpdatedAt(Date.now());
              }}
              meta={{ source, ref: ref.trim(), minutes }}
              restoredAt={aiSessionRestoredAt}
              onClearRestored={handleClearAiSession}
              aiNotice={aiNotice}
              offlineQueued={offlineQueued}
              retryingSync={retryingSync}
              onRetrySync={() => void handleRetryOfflineSync()}
              onConfirm={() => void persist('ai')}
              onBack={() => {
                clearAiSessionDraft();
                setAiNotice(null);
                setOfflineQueued(false);
                setPhase('compose');
              }}
            />
          )}

          {phase === 'saved' && saved && (
            <SavedPanel
              card={saved}
              streak={stats?.streak_days ?? null}
              onAgain={reset}
              onLibrary={() => navigate('library', { cardId: saved.id, section: 'cards' })}
            />
          )}
        </div>
      </div>

      {/* 桌面右栏：进度 + 最近 */}
      <OutputProgressAside
        hero={<HeroBanner src={V24_ASSETS.outputVaultHero} eager />}
        stats={stats}
        loading={loading}
        today={today}
        highlightToday={phase === 'saved'}
        replayDate={replayDate}
        onSelectDate={setReplayDate}
        dueCount={dueCount}
        recent={recent}
        onOpenReview={() => navigate('review')}
        onOpenCards={() => navigate('library', { section: 'cards' })}
        onOpenCard={(id) => navigate('library', { cardId: id, section: 'cards' })}
      />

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
}) {
  const { analysis, card, followDone } = props;
  const [showOriginal, setShowOriginal] = useState(false);
  const showFollow = Boolean(analysis.followup) && !followDone;

  return (
    <section aria-label="AI 反馈" className="v2-rise">
      {props.restoredAt !== null && (
        <div className="mb-2 flex justify-end">
          <DraftRestoreChip updatedAt={props.restoredAt} onClear={props.onClearRestored} />
        </div>
      )}
      {props.aiNotice && <SoftCapsule className="mb-4">{props.aiNotice}</SoftCapsule>}
      {props.offlineQueued && (
        <SoftCapsule
          className="mb-4"
          actionLabel="重试"
          actionLoading={props.retryingSync}
          onAction={props.onRetrySync}
        >
          {OFFLINE_QUEUED_COPY}
        </SoftCapsule>
      )}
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

      <VerdictList verdict={analysis.verdict} />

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
        <FeedbackCardArticle
          card={card}
          editing={props.editing}
          onCardChange={props.onCardChange}
          meta={props.meta}
        />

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

      <CardEchoSection
        target={{ ...card, original: props.text, source: props.meta.source, ref: props.meta.ref || null }}
      />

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
  const ringWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      triggerParticleBurst(ringWrapRef.current, { count: 8, tone: 'mint' });
    }, 180);
    return () => window.clearTimeout(t);
  }, [card.id]);

  return (
    <section aria-live="polite" className="flex flex-col items-center py-10 text-center">
      <div ref={ringWrapRef} className="inline-flex">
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
      </div>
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
      <div className="mt-6 w-full max-w-[420px] text-left">
        <CardEchoSection target={card} />
      </div>
    </section>
  );
}
