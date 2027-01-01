'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Clock3,
  Link2,
  MessageSquare,
  Mic,
  MicOff,
  Plus,
  Sparkles,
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
import { ClayIcon } from './ClayIcon';
import {
  AnalyzingSkeleton,
  OutputProgressAside,
  useOutputDictation,
} from './OutputParts';
import { FeedbackPanel, SavedPanel } from './OutputResultPanels';
import { CardEchoSection } from './CardEchoSection';
import { TimerBridgeCapsule } from './TimerBridgeCapsule';
import { DraftRestoreChip } from './DraftRestoreChip';
import { SoftCapsule } from './SoftCapsule';
import { useDraftPersist } from './useDraftPersist';
import { Button, Chip, cx } from './ui';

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
  const [toolsOpen, setToolsOpen] = useState(false);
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
    setToolsOpen(false);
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
        <div>
          {composing && (
            <section aria-label="写输出">
              <div className="v2-focus-glow rounded-[28px] bg-v2-surface p-4 shadow-[var(--v2-shadow-card)] transition-shadow sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <ClayIcon name="sunPencil" size={22} eager />
                    <label
                      htmlFor="v2-output-text"
                      className="min-w-0 truncate text-[21px] font-semibold tracking-[-0.02em] text-v2-ink"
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
                <p className="mt-1 text-[12.5px] leading-[1.5] text-v2-ink-3">
                  用你自己的话说，说错也没关系，AI 会帮你找漏洞。
                </p>

                {phase === 'compose' && timerBridge && (
                  <TimerBridgeCapsule
                    bridge={timerBridge}
                    onApply={handleApplyTimerBridge}
                    onDismiss={handleDismissTimerBridge}
                  />
                )}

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
                  className="v2-serif mt-2.5 block w-full resize-none bg-transparent py-1 text-[16px] leading-[1.65] text-v2-ink outline-none placeholder:text-v2-ink-3 disabled:opacity-60"
                  rows={3}
                />

                {(attachedSession || minutesOpen || text.length > 0 || outputRestoredAt !== null) && (
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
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
                      <span className="inline-flex h-11 -my-1 shrink-0 items-center gap-1 rounded-full bg-v2-well pl-3 pr-2.5 text-[13px] text-v2-ink-2">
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
                    ) : null}
                    {outputRestoredAt !== null && (
                      <DraftRestoreChip updatedAt={outputRestoredAt} onClear={handleClearRestored} />
                    )}
                    {text.length > 0 && (
                      <span
                        className={cx(
                          'v2-num ml-auto shrink-0 text-[12px]',
                          overLimit ? 'text-v2-warn' : 'text-v2-ink-3',
                        )}
                      >
                        {text.length} / {OUTPUT_TEXT_MAX}
                      </span>
                    )}
                  </div>
                )}

                {refOpen && (
                  <div className="mt-2 border-t border-v2-line pt-1.5">
                    <input
                      value={ref}
                      onChange={(e) => setRef(e.target.value)}
                      placeholder="链接或书名（可选）"
                      aria-label="链接或书名"
                      maxLength={300}
                      className="h-11 w-full bg-transparent text-[14px] text-v2-ink outline-none placeholder:text-v2-ink-3"
                    />
                  </div>
                )}

                {overLimit && (
                  <p role="status" className="mt-1.5 text-[13px] text-v2-warn">
                    已超出 {trimmed.length - OUTPUT_TEXT_MAX} 字（上限 {OUTPUT_TEXT_MAX}）——内容原样保留在框里，删掉一点就能提交
                  </p>
                )}

                {phase === 'compose' && today && <MoodDotStrip today={today} />}

                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <Button
                    size="lg"
                    onClick={submit}
                    loading={phase === 'analyzing'}
                    disabled={!canSubmit || phase === 'saving'}
                    icon={<Sparkles aria-hidden className="h-4 w-4 shrink-0" />}
                    className={cx(
                      'v2-shimmer h-12 w-full whitespace-nowrap rounded-full bg-v2-accent px-3 text-[15px] font-semibold text-v2-on-accent',
                      phase === 'analyzing' && 'v2-shimmer-active',
                    )}
                  >
                    {phase === 'analyzing' ? 'AI 正在接话…' : '让 AI 递一句'}
                  </Button>
                  <Button
                    size="lg"
                    variant="secondary"
                    loading={phase === 'saving'}
                    disabled={!canSubmit || phase === 'analyzing'}
                    onClick={() => void persist('raw')}
                    aria-label="直接存下来"
                    className="h-12 w-full whitespace-nowrap rounded-full border-0 bg-v2-well px-3 text-[15px] font-medium text-v2-ink hover:brightness-[0.97]"
                  >
                    {phase === 'saving' ? '保存中…' : '存下来'}
                  </Button>
                </div>

                <div className="mt-2.5 border-t border-v2-line pt-1">
                  <div className="flex justify-center">
                    <button
                      type="button"
                      aria-expanded={toolsOpen}
                      onClick={() => setToolsOpen((v) => !v)}
                      className="inline-flex min-h-11 items-center gap-1 rounded-full px-4 text-[13px] font-medium text-v2-ink-3 transition-colors hover:bg-v2-well hover:text-v2-ink-2"
                    >
                      <span>{toolsOpen ? '收起' : '更多'}</span>
                      {!toolsOpen && deepMode && (
                        <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-v2-terra" />
                      )}
                      {toolsOpen ? (
                        <ChevronUp aria-hidden className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown aria-hidden className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  {deepMode && phase === 'compose' && (
                    <p className="pb-1 text-center text-[12px] text-v2-ink-3">
                      已开深度追问：慢一些，想更深。
                    </p>
                  )}

                  {toolsOpen && (
                    <div className="v2-rise space-y-3 pb-1 pt-2">
                      <div className="flex flex-wrap gap-1.5">
                        {!attachedSession && !minutesOpen && (
                          <button
                            type="button"
                            aria-label="时长"
                            title="时长"
                            onClick={() => setMinutesOpen(true)}
                            className="inline-flex min-h-11 items-center gap-1 rounded-full bg-v2-well px-3 text-[13px] font-medium text-v2-ink-2 transition-colors hover:brightness-[0.97]"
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
                            className="inline-flex min-h-11 items-center gap-1 rounded-full bg-v2-well px-3 text-[13px] font-medium text-v2-ink-2 transition-colors hover:brightness-[0.97]"
                          >
                            <Link2 aria-hidden className="h-3.5 w-3.5 shrink-0" />
                            <span>链接或书名</span>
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
                              'inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-[13px] font-medium transition-colors',
                              listening
                                ? 'bg-v2-accent-soft text-v2-accent-ink ring-1 ring-v2-accent'
                                : 'bg-v2-well text-v2-ink-2 hover:brightness-[0.97]',
                            )}
                          >
                            {listening ? (
                              <MicOff aria-hidden className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <Mic aria-hidden className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span>{listening ? '在听…点此停止' : '语音口述'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label="贴 JSON 结账"
                          title="贴 JSON 结账"
                          disabled={phase === 'analyzing'}
                          onClick={() => setPasteJsonOpen(true)}
                          className="inline-flex min-h-11 items-center gap-1 rounded-full bg-v2-well px-3 text-[13px] font-medium text-v2-ink-2 transition-colors hover:brightness-[0.97]"
                        >
                          <ClipboardPaste aria-hidden className="h-3.5 w-3.5 shrink-0" />
                          <span>贴 JSON 结账</span>
                        </button>
                        <button
                          type="button"
                          aria-label="多轮拷问"
                          title="多轮拷问"
                          disabled={phase === 'analyzing'}
                          onClick={() => setInterrogatorOpen(true)}
                          className="inline-flex min-h-11 items-center gap-1 rounded-full bg-v2-well px-3 text-[13px] font-medium text-v2-ink-2 transition-colors hover:brightness-[0.97]"
                        >
                          <MessageSquare aria-hidden className="h-3.5 w-3.5 shrink-0" />
                          <span>多轮拷问</span>
                        </button>
                        <button
                          type="button"
                          aria-pressed={deepMode}
                          disabled={phase === 'analyzing' || phase === 'saving'}
                          onClick={() => setDeepMode((v) => !v)}
                          className={cx(
                            'inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-[13px] font-medium transition-colors',
                            deepMode
                              ? 'bg-v2-terra-soft text-v2-accent-ink ring-1 ring-v2-terra'
                              : 'bg-v2-well text-v2-ink-2 hover:brightness-[0.97]',
                          )}
                        >
                          <span>深度追问</span>
                        </button>
                      </div>

                      <div>
                        <span
                          className="block text-[12px] font-medium leading-4 text-v2-ink-3"
                          id="v2-source-label"
                        >
                          从哪学的
                        </span>
                        <div
                          role="group"
                          aria-labelledby="v2-source-label"
                          className="mt-1.5 flex flex-wrap gap-1.5"
                        >
                          {OUTPUT_SOURCES.map((s) => (
                            <Chip key={s} compact selected={source === s} onClick={() => setSource(s)}>
                              {OUTPUT_SOURCE_LABELS[s]}
                            </Chip>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {aiNotice && phase === 'compose' && (
                <SoftCapsule className="mt-3">{aiNotice}</SoftCapsule>
              )}
              {offlineQueued && phase === 'compose' && (
                <SoftCapsule
                  className="mt-3"
                  actionLabel="重试"
                  actionLoading={retryingSync}
                  onAction={() => void handleRetryOfflineSync()}
                >
                  {OFFLINE_QUEUED_COPY}
                </SoftCapsule>
              )}

              {phase === 'compose' && debouncedQuery.length >= 8 && (
                <CardEchoSection
                  target={{
                    original: `${debouncedQuery} ${ref}`.trim(),
                    source,
                    ref: ref.trim() || null,
                  }}
                />
              )}

              {phase === 'analyzing' && <AnalyzingSkeleton />}

              {/* 手机首屏：仅保留一条 slim 复习提示条 */}
              {dueCount > 0 && phase === 'compose' && (
                <button
                  type="button"
                  onClick={() => navigate('review')}
                  className="v2-tactile-btn mt-3 flex min-h-11 w-full items-center justify-between rounded-full bg-v2-accent-soft px-4 text-[13.5px] font-medium text-v2-accent-ink lg:hidden"
                >
                  <span className="v2-num">今日待复习 {dueCount} 张</span>
                  <ArrowRight aria-hidden className="h-4 w-4 text-v2-terra" />
                </button>
              )}

              {/* 大满贯 / 升级纸质横幅（仅命中时显示，可关闭） */}
              {phase === 'compose' && <MilestoneBanner />}
            </section>
          )}

          {composing && (
            <div className="mt-6">
              <OutputStrip />
            </div>
          )}

          {/* 默认折叠的极薄本周承诺单行入口（不占首屏高度） */}
          {phase === 'compose' && <WeeklyCommitmentsStrip />}
          {phase === 'compose' && <NightlySummaryCard />}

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
              reviewOptInLabel="加入复习排程"
              offlineQueuedCopy={OFFLINE_QUEUED_COPY}
              quillIcon={<AssetIcon src={V24_ASSETS.outputQuill} size={18} />}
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
              onCelebrate={(el) => triggerParticleBurst(el, { count: 8, tone: 'mint' })}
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
