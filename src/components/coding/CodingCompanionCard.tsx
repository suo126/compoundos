'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Bug,
  Check,
  Compass,
  Link2,
  ListChecks,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  CodingMicroNote,
  CodingMicroNoteTag,
  CodingMilestone,
  CodingStudyMode,
  Pillar,
  ToastTone,
} from '@/types/compound';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import {
  CODING_MICRO_NOTE_TAGS,
  CODING_STUDY_MODES,
  buildCodingCompanionStartPrompt,
  buildCodingDebriefPrompt,
  getCodingNoteTagLabel,
} from '@/lib/coding-companion';
import { AiLaunchBar } from '@/components/AiLaunchBar';
import { formatTimeHHMM, isValidHttpUrl } from '@/lib/ui-meta';
import { triggerParticleBurst } from '@/components/motion/MotionPrimitives';

interface CodingCompanionCardProps {
  /** 'start' = 伴学开工紧凑首屏（4模式 + 课题 + AI 直达 + 1行微笔记 + 1-2条预览）；'notes' = 完整微笔记流 + 复盘打包 */
  view?: 'start' | 'notes';
  activeBoss: CodingMilestone | null;
  focusedMinutesToday: number;
  activeMode: CodingStudyMode;
  activeTopic: string;
  activeSourceUrl: string;
  notes: CodingMicroNote[];
  milestoneSourceUrl?: string;
  assistPanel?: 'breakdown' | 'debug' | null;
  onAssistPanelChange?: (panel: 'breakdown' | 'debug' | null) => void;
  assistFocusSeq?: number;
  onUpdateCompanion: (patch: {
    activeMode?: CodingStudyMode;
    activeTopic?: string;
    activeSourceUrl?: string;
  }) => void;
  onAddNote: (input: {
    tag: CodingMicroNoteTag;
    content: string;
    topic: string;
    mode: CodingStudyMode;
  }) => void;
  onDeleteNote: (noteId: string) => void;
  onClearNotes: (topic?: string) => void;
  onBatchCreateMilestones?: (
    steps: Array<{ title: string; verify: string }>,
  ) => Promise<{ succeededIndices: number[]; failedIndices: number[] }>;
  onViewAllNotes?: () => void;
  onStartFocus: (pillar: Pillar, minutes?: number) => void;
  onOpenCheckout: (
    pillar: Pillar,
    presetText?: string,
    preferredTab?: 'quick_loot' | 'gemini_json',
  ) => void;
  onToast: (msg: string, xp?: number, tone?: ToastTone) => void;
}

export function CodingCompanionCard({
  view = 'start',
  activeBoss,
  focusedMinutesToday,
  activeMode,
  activeTopic,
  activeSourceUrl,
  notes,
  milestoneSourceUrl,
  assistPanel: controlledAssistPanel,
  onAssistPanelChange,
  assistFocusSeq = 0,
  onUpdateCompanion,
  onAddNote,
  onDeleteNote,
  onClearNotes,
  onBatchCreateMilestones,
  onViewAllNotes,
  onStartFocus,
  onOpenCheckout,
  onToast,
}: CodingCompanionCardProps) {
  const [noteTag, setNoteTag] = useState<CodingMicroNoteTag>('blocker');
  const [noteFilterTag, setNoteFilterTag] = useState<CodingMicroNoteTag | 'all'>(
    'all',
  );
  const [noteDraft, setNoteDraft] = useState('');
  const [showSourceInput, setShowSourceInput] = useState(false);
  const [debriefOpen, setDebriefOpen] = useState(view === 'notes');
  const [notesLimit, setNotesLimit] = useState(12);
  const noteSubmitLock = useSubmitLock();
  const noteUnlockTimerRef = useRef<number | null>(null);

  // AI Sprint Assistant (default collapsed to keep 1440×900 / 1280×800 one-screen)
  const [internalAssistPanel, setInternalAssistPanel] = useState<
    'breakdown' | 'debug' | null
  >(null);
  const assistPanel =
    controlledAssistPanel !== undefined
      ? controlledAssistPanel
      : internalAssistPanel;
  const setAssistPanel = (
    next:
      | 'breakdown'
      | 'debug'
      | null
      | ((prev: 'breakdown' | 'debug' | null) => 'breakdown' | 'debug' | null),
  ) => {
    const resolved = typeof next === 'function' ? next(assistPanel) : next;
    if (onAssistPanelChange) {
      onAssistPanelChange(resolved);
    } else {
      setInternalAssistPanel(resolved);
    }
  };
  const assistSectionRef = useRef<HTMLDivElement | null>(null);
  const breakdownInputRef = useRef<HTMLInputElement | null>(null);

  // Breakdown state
  const [breakdownGoal, setBreakdownGoal] = useState('');
  const [breakdownLoading, setBreakdownLoading] = useState(false);
  const [breakdownError, setBreakdownError] = useState<string | null>(null);
  const [breakdownResult, setBreakdownResult] = useState<{
    steps: Array<{ title: string; verify: string }>;
    modelUsed: string | null;
    fallbackFrom: string | null;
  } | null>(null);
  const [selectedStepIndices, setSelectedStepIndices] = useState<number[]>([]);
  const [createdStepIndices, setCreatedStepIndices] = useState<number[]>([]);
  const [creatingMilestones, setCreatingMilestones] = useState(false);
  const breakdownLock = useSubmitLock();
  const batchCreateLock = useSubmitLock();

  // Debug state
  const [debugErrorLog, setDebugErrorLog] = useState('');
  const [debugLoading, setDebugLoading] = useState(false);
  const [debugError, setDebugError] = useState<string | null>(null);
  const [debugResult, setDebugResult] = useState<{
    root_cause: string;
    checks: string[];
    modelUsed: string | null;
    fallbackFrom: string | null;
  } | null>(null);
  const debugLock = useSubmitLock();

  useEffect(() => {
    return () => {
      if (noteUnlockTimerRef.current !== null) {
        window.clearTimeout(noteUnlockTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (view !== 'start' || assistFocusSeq === 0) return;
    const rafId = window.requestAnimationFrame(() => {
      const reduced = window.matchMedia(
        '(prefers-reduced-motion: reduce)',
      ).matches;
      assistSectionRef.current?.scrollIntoView({
        behavior: reduced ? 'auto' : 'smooth',
        block: 'center',
      });
      breakdownInputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [assistFocusSeq, view]);

  const effectiveTopic = activeTopic.trim() || activeBoss?.title || '';
  const effectiveSourceUrl =
    activeSourceUrl.trim() || milestoneSourceUrl?.trim() || '';
  const hasValidSourceUrl = isValidHttpUrl(effectiveSourceUrl);

  const modeMeta =
    CODING_STUDY_MODES.find((m) => m.id === activeMode) ??
    CODING_STUDY_MODES[2]!;

  const startPrompt = useMemo(
    () =>
      buildCodingCompanionStartPrompt({
        mode: activeMode,
        topic: effectiveTopic,
        sourceUrl: hasValidSourceUrl ? effectiveSourceUrl : undefined,
        milestonePhase: activeBoss?.phase,
      }),
    [
      activeBoss?.phase,
      activeMode,
      effectiveSourceUrl,
      effectiveTopic,
      hasValidSourceUrl,
    ],
  );

  const debriefPrompt = useMemo(
    () =>
      buildCodingDebriefPrompt({
        mode: activeMode,
        topic: effectiveTopic,
        sourceUrl: hasValidSourceUrl ? effectiveSourceUrl : undefined,
        notes,
        focusMinutes: focusedMinutesToday,
      }),
    [
      activeMode,
      effectiveSourceUrl,
      effectiveTopic,
      focusedMinutesToday,
      hasValidSourceUrl,
      notes,
    ],
  );

  function handleNoteSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!noteSubmitLock.tryLock()) return;
    const text = noteDraft.trim();
    if (!text) {
      noteSubmitLock.release();
      return;
    }
    try {
      onAddNote({
        tag: noteTag,
        content: text,
        topic: effectiveTopic,
        mode: activeMode,
      });
      setNoteDraft('');
      triggerParticleBurst(e.currentTarget, { count: 10, tone: 'amber' });
      onToast(`已记入伴学流「${getCodingNoteTagLabel(noteTag)}」`, undefined, 'success');
    } finally {
      if (noteUnlockTimerRef.current !== null) {
        window.clearTimeout(noteUnlockTimerRef.current);
      }
      noteUnlockTimerRef.current = window.setTimeout(() => {
        noteSubmitLock.release();
        noteUnlockTimerRef.current = null;
      }, 0);
    }
  }

  function handleResetToBoss() {
    if (!activeBoss) return;
    onUpdateCompanion({
      activeTopic: activeBoss.title,
      activeSourceUrl: milestoneSourceUrl ?? '',
    });
    onToast(`已载入当前攻坚课题「${activeBoss.title}」`);
  }

  async function handleRunBreakdown() {
    if (!breakdownLock.tryLock()) return;
    const goalText = breakdownGoal.trim();
    if (!goalText) {
      breakdownLock.release();
      return;
    }

    setBreakdownLoading(true);
    setBreakdownError(null);
    try {
      const res = await fetch('/api/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'coding_breakdown',
          goal: goalText,
          ...(effectiveTopic ? { context: effectiveTopic.slice(0, 1500) } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | {
            ok: true;
            result: { steps: Array<{ title: string; verify: string }> };
            model_used: string;
            fallback_from: string | null;
          }
        | { ok: false; error?: string }
        | null;

      if (!res.ok || !data || !data.ok || !Array.isArray(data.result?.steps)) {
        setBreakdownError(
          data && !data.ok && data.error
            ? data.error
            : `目标拆解失败（HTTP ${res.status}），请重试`,
        );
        return;
      }

      setBreakdownResult({
        steps: data.result.steps,
        modelUsed: data.model_used ?? null,
        fallbackFrom: data.fallback_from ?? null,
      });
      setSelectedStepIndices(data.result.steps.map((_, i) => i));
      setCreatedStepIndices([]);
    } catch {
      setBreakdownError('网络异常，暂时无法连接 AI 拆解服务');
    } finally {
      breakdownLock.release();
      setBreakdownLoading(false);
    }
  }

  function toggleBreakdownStep(idx: number) {
    if (createdStepIndices.includes(idx)) return;
    setSelectedStepIndices((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx],
    );
  }

  async function handleCommitMilestones() {
    if (!onBatchCreateMilestones || !breakdownResult) return;
    if (!batchCreateLock.tryLock()) return;

    const targetIndices = selectedStepIndices
      .filter((i) => !createdStepIndices.includes(i) && breakdownResult.steps[i])
      .sort((a, b) => a - b);

    if (targetIndices.length === 0) {
      batchCreateLock.release();
      return;
    }

    setCreatingMilestones(true);
    try {
      const payloadSteps = targetIndices.map((i) => breakdownResult.steps[i]!);
      const outcome = await onBatchCreateMilestones(payloadSteps);
      const newlyCreated = outcome.succeededIndices
        .map((localIdx) => targetIndices[localIdx])
        .filter((idx): idx is number => typeof idx === 'number');

      if (newlyCreated.length > 0) {
        setCreatedStepIndices((prev) => Array.from(new Set([...prev, ...newlyCreated])));
        setSelectedStepIndices((prev) => prev.filter((idx) => !newlyCreated.includes(idx)));
      }
    } finally {
      batchCreateLock.release();
      setCreatingMilestones(false);
    }
  }

  async function handleRunDebug() {
    if (!debugLock.tryLock()) return;
    const logText = debugErrorLog.trim();
    if (!logText) {
      debugLock.release();
      return;
    }

    setDebugLoading(true);
    setDebugError(null);
    try {
      const res = await fetch('/api/ai/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'coding_debug',
          error_log: logText,
          ...(effectiveTopic ? { context: effectiveTopic.slice(0, 800) } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | {
            ok: true;
            result: { root_cause: string; checks: string[] };
            model_used: string;
            fallback_from: string | null;
          }
        | { ok: false; error?: string }
        | null;

      if (!res.ok || !data || !data.ok || !data.result) {
        setDebugError(
          data && !data.ok && data.error
            ? data.error
            : `报错速诊失败（HTTP ${res.status}），请重试`,
        );
        return;
      }

      setDebugResult({
        root_cause: data.result.root_cause,
        checks: data.result.checks,
        modelUsed: data.model_used ?? null,
        fallbackFrom: data.fallback_from ?? null,
      });
    } catch {
      setDebugError('网络异常，暂时无法连接报错速诊服务');
    } finally {
      debugLock.release();
      setDebugLoading(false);
    }
  }

  function handleSendDebugToCheckoutDraft() {
    if (!debugResult) return;
    const headline = effectiveTopic
      ? `报错排雷 · ${effectiveTopic}`
      : '报错排雷速诊';
    const checksLines = debugResult.checks
      .map((c, idx) => `${idx + 1}. ${c}`)
      .join('；');
    const combined = `${headline}｜根因方向：${debugResult.root_cause}｜排查动作：${checksLines}`;
    onOpenCheckout('coding', combined.slice(0, 500), 'quick_loot');
  }

  const orderedNotes = useMemo(() => [...notes].reverse(), [notes]);
  const previewNotes = orderedNotes.slice(0, 2);
  const filteredNotes = useMemo(
    () =>
      noteFilterTag === 'all'
        ? orderedNotes
        : orderedNotes.filter((n) => n.tag === noteFilterTag),
    [noteFilterTag, orderedNotes],
  );

  // ==========================================================================
  // VIEW 2: 微笔记流 + 复盘打包 ('notes')
  // ==========================================================================
  if (view === 'notes') {
    return (
      <section
        aria-label="编程微笔记流与复盘打包"
        className="tactile-card space-y-3.5 rounded-2xl border-violet-accent/25 p-3.5 sm:p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-extrabold text-ink">
              专注微笔记流
            </h2>
            <span className="rounded-md border border-hairline bg-well px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-ink-2">
              {notes.length} 条
            </span>
            {effectiveTopic && (
              <span className="max-w-[220px] truncate text-xs text-ink-muted">
                当前：{effectiveTopic}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {notes.length > 0 && (
              <button
                type="button"
                onClick={() => onClearNotes()}
                className="btn-tertiary min-h-[40px] rounded-lg px-2.5 text-[11px] text-ink-muted sm:min-h-[32px]"
              >
                清空草稿
              </button>
            )}
            <button
              type="button"
              onClick={() => setDebriefOpen((v) => !v)}
              className="btn-mint inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap px-3 text-xs font-extrabold sm:min-h-[32px]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>
                {debriefOpen ? '收起复盘打包' : '生成今日复盘提示词'}
              </span>
            </button>
          </div>
        </div>

        {/* Composer */}
        <form onSubmit={handleNoteSubmit} className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            {CODING_MICRO_NOTE_TAGS.map((t) => {
              const active = noteTag === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setNoteTag(t.id)}
                  className={`v13-jelly min-h-[40px] rounded-lg px-2.5 text-[11px] font-bold sm:min-h-[30px] ${
                    active
                      ? `border ${t.activeClass}`
                      : 'v13-tonal-chip'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          <div className="flex gap-2">
            <input
              type="text"
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder={`记 1 句${getCodingNoteTagLabel(noteTag)}，回车直挂「${effectiveTopic || '当前课题'}」…`}
              aria-label="伴学微笔记内容"
              maxLength={400}
              className="input-obsidian min-h-[40px] min-w-0 flex-1 rounded-xl px-3 text-xs sm:h-9"
            />
            <button
              type="submit"
              disabled={!noteDraft.trim()}
              className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center gap-1 px-3.5 text-xs font-bold disabled:opacity-45 sm:min-h-0 sm:h-9"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>记 1 句</span>
            </button>
          </div>
        </form>

        {/* Tag Filter */}
        {notes.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-hairline pt-3">
            <button
              type="button"
              onClick={() => setNoteFilterTag('all')}
              className={`v13-jelly min-h-[40px] rounded-lg px-2.5 text-[11px] font-semibold sm:min-h-[28px] ${
                noteFilterTag === 'all'
                  ? 'bg-amber-accent/18 text-amber-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                  : 'v13-tonal-chip'
              }`}
            >
              全部 ({notes.length})
            </button>
            {CODING_MICRO_NOTE_TAGS.map((t) => {
              const count = notes.filter((n) => n.tag === t.id).length;
              const active = noteFilterTag === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setNoteFilterTag(t.id)}
                  className={`v13-jelly min-h-[40px] rounded-lg px-2.5 text-[11px] font-semibold sm:min-h-[28px] ${
                    active
                      ? `border ${t.activeClass}`
                      : 'v13-tonal-chip'
                  }`}
                >
                  {t.label} ({count})
                </button>
              );
            })}
          </div>
        )}

        {/* Full Micro-Note List */}
        {filteredNotes.length === 0 ? (
          <div className="tactile-well rounded-xl px-3.5 py-4 text-xs text-ink-muted">
            {notes.length === 0
              ? '暂无伴学微笔记 — 敲代码时把卡点、报错、新 API 随手记在这里，收尾时一键打包给 AI 拷问入库。'
              : '当前标签下暂无记录，切换到「全部」查看。'}
          </div>
        ) : (
          <div className="space-y-2">
            <ul className="space-y-1.5">
              {filteredNotes.slice(0, notesLimit).map((n) => {
                const tagMeta =
                  CODING_MICRO_NOTE_TAGS.find((t) => t.id === n.tag) ??
                  CODING_MICRO_NOTE_TAGS[0]!;
                return (
                  <li
                    key={n.id}
                    className="tactile-well flex items-start justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded border px-1.5 py-0 text-[10px] font-bold ${tagMeta.badgeClass}`}
                        >
                          {tagMeta.label}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                          {formatTimeHHMM(n.createdAt)}
                        </span>
                        {n.topic && (
                          <span className="max-w-[180px] truncate text-[10.5px] text-ink-muted">
                            {n.topic}
                          </span>
                        )}
                      </div>
                      <p className="break-words text-ink">{n.content}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteNote(n.id)}
                      aria-label="删除微笔记"
                      className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-lg text-ink-muted hover:bg-coral-accent/14 hover:text-coral-ink sm:min-h-[30px] sm:min-w-[30px]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
            {filteredNotes.length > notesLimit && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => setNotesLimit((n) => n + 15)}
                  className="btn-secondary min-h-[38px] rounded-lg px-3.5 text-[11px] font-bold sm:h-8 sm:min-h-0"
                >
                  展开更多微笔记（{notesLimit}/{filteredNotes.length}）
                </button>
              </div>
            )}
          </div>
        )}

        {/* Deliberate Practice Closing Loop Debrief Box */}
        {debriefOpen && (
          <div
            data-v13-fold="open"
            className="tactile-well v13-spatial-fold space-y-2 rounded-2xl border border-mint-accent/35 p-3"
          >
            <p className="text-xs font-bold text-mint-ink">
              刻意练习复盘打包（{notes.length} 条微笔记 · 今日 {focusedMinutesToday}m）
            </p>
            <AiLaunchBar
              prompt={debriefPrompt}
              pillar="coding"
              label="刻意练习复盘提示词"
              compact
              onOpenCheckout={onOpenCheckout}
              onToast={onToast}
              checkoutLabel="粘回 JSON 归档踩坑馆"
            />
          </div>
        )}
      </section>
    );
  }

  // ==========================================================================
  // VIEW 1: 伴学开工紧凑首屏 ('start')
  // ==========================================================================
  return (
    <div className="space-y-1.5 wide:space-y-2.5">
      <section
        aria-label="编程伴学开工卡"
        className="tactile-hero-card space-y-2 rounded-[20px] p-2.5 wide:space-y-2.5 wide:p-3"
      >
        {/* Top Row: Title + Quiet Guidance Pill + 2m Icebreaker */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold tracking-tight text-ink">
              <Compass className="h-4 w-4 text-violet-ink" />
              <span>今日伴学台</span>
            </h2>
            <span
              title={modeMeta.hint}
              className="rounded-full bg-violet-accent/12 px-2.5 py-0.5 text-[10.5px] font-semibold text-violet-ink"
            >
              启发式引导 · 禁直接给代码
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {activeBoss && activeTopic.trim() !== activeBoss.title && (
              <button
                type="button"
                onClick={handleResetToBoss}
                className="btn-secondary inline-flex min-h-[40px] items-center whitespace-nowrap px-2.5 text-[11px] sm:min-h-[30px]"
              >
                预填 Boss
              </button>
            )}
            <button
              type="button"
              onClick={() => onStartFocus('coding', 2)}
              className="btn-mango inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-[11px] font-extrabold sm:min-h-[30px]"
            >
              <Play className="h-2.5 w-2.5 fill-current" />
              <span>2m 破冰</span>
            </button>
          </div>
        </div>

        {/* 4-Mode Segmented Row + Topic & Source Link */}
        <div className="grid grid-cols-1 gap-2 xl:grid-cols-[auto_minmax(0,1fr)] xl:items-center wide:gap-2.5">
          <div
            role="radiogroup"
            aria-label="编程学习来源模式"
            className="tactile-well grid grid-cols-4 gap-1 rounded-xl p-1 sm:inline-flex"
          >
            {CODING_STUDY_MODES.map((m) => {
              const active = activeMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => onUpdateCompanion({ activeMode: m.id })}
                  className={`v13-jelly min-h-[40px] whitespace-nowrap rounded-lg px-1.5 text-[11.5px] font-bold sm:min-h-[30px] sm:px-2.5 ${
                    active
                      ? 'segmented-pill-active text-ink'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          <div className="flex min-w-0 items-center gap-1.5">
            <input
              type="text"
              value={activeTopic}
              onChange={(e) =>
                onUpdateCompanion({ activeTopic: e.target.value })
              }
              placeholder={
                activeBoss
                  ? `当前课题：${activeBoss.title}`
                  : modeMeta.placeholder
              }
              aria-label="当前编程课题、视频标题或报错信息"
              className="input-obsidian min-h-[40px] min-w-0 flex-1 rounded-xl px-3 text-xs sm:h-8 wide:h-9"
            />

            {hasValidSourceUrl && (
              <a
                href={effectiveSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={effectiveSourceUrl}
                className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center gap-1 whitespace-nowrap px-2.5 text-xs sm:min-h-0 sm:h-8 wide:h-9"
              >
                <span className="hidden sm:inline">来源</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-violet-ink" />
              </a>
            )}

            <button
              type="button"
              onClick={() => setShowSourceInput((v) => !v)}
              aria-expanded={showSourceInput}
              title="填写课程/文档/报错链接"
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs sm:min-h-0 sm:h-8 wide:h-9"
            >
              <Link2 className="h-3.5 w-3.5 text-ink-muted" />
              <span className="hidden sm:inline">链接</span>
            </button>
          </div>
        </div>

        {showSourceInput && (
          <input
            type="url"
            value={activeSourceUrl}
            onChange={(e) =>
              onUpdateCompanion({ activeSourceUrl: e.target.value })
            }
            placeholder="粘贴课程/文档/报错 issue 链接（https://…）"
            aria-label="学习来源链接"
            className="input-obsidian min-h-[40px] w-full rounded-xl px-3 font-mono text-xs"
          />
        )}

        {/* Multi-AI Start Companion Bar (header + preview share 1 row; rounded-lg = 20 - 12 concentric) */}
        <div className="tactile-well rounded-lg p-2 wide:p-2.5">
          <AiLaunchBar
            prompt={startPrompt}
            pillar="coding"
            label="伴学启动提示词"
            headerText={`开练提示词 · ${modeMeta.label} · ${effectiveTopic || '当前课题'}`}
            compact
            onOpenCheckout={onOpenCheckout}
            onToast={onToast}
            checkoutLabel="粘回结账 JSON"
          />
        </div>

        {/* Compact AI Sprint Assistant Segmented Toggle (Collapsed by Default) */}
        <div
          ref={assistSectionRef}
          className="space-y-2 border-t border-hairline pt-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-2">
              <Sparkles className="h-3.5 w-3.5 text-violet-ink" />
              <span>AI 冲刺助手</span>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-expanded={assistPanel === 'breakdown'}
                onClick={() =>
                  setAssistPanel((prev) =>
                    prev === 'breakdown' ? null : 'breakdown',
                  )
                }
                className={`v13-jelly inline-flex min-h-[34px] items-center gap-1 rounded-full px-3 text-[11.5px] font-bold sm:min-h-[28px] ${
                  assistPanel === 'breakdown'
                    ? 'bg-violet-accent/18 text-violet-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                    : 'v13-tonal-chip'
                }`}
              >
                <ListChecks className="h-3.5 w-3.5" />
                <span>目标拆解</span>
              </button>
              <button
                type="button"
                aria-expanded={assistPanel === 'debug'}
                onClick={() =>
                  setAssistPanel((prev) => (prev === 'debug' ? null : 'debug'))
                }
                className={`v13-jelly inline-flex min-h-[34px] items-center gap-1 rounded-full px-3 text-[11.5px] font-bold sm:min-h-[28px] ${
                  assistPanel === 'debug'
                    ? 'bg-coral-accent/16 text-coral-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                    : 'v13-tonal-chip'
                }`}
              >
                <Bug className="h-3.5 w-3.5" />
                <span>报错速诊</span>
              </button>
            </div>
          </div>

          {assistPanel === 'breakdown' && (
            <div
              data-v13-fold="open"
              className="tactile-well v13-spatial-fold space-y-3 rounded-xl p-3"
            >
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  ref={breakdownInputRef}
                  type="text"
                  value={breakdownGoal}
                  onChange={(e) => setBreakdownGoal(e.target.value)}
                  maxLength={500}
                  placeholder="输入 1 句开发目标，例如：给列表页加上虚拟滚动与筛选缓存…"
                  aria-label="开发目标输入"
                  className="input-obsidian min-h-[40px] min-w-0 flex-1 rounded-xl px-3 text-xs sm:h-9"
                />
                <button
                  type="button"
                  disabled={!breakdownGoal.trim() || breakdownLoading}
                  onClick={() => void handleRunBreakdown()}
                  className="btn-mint v13-jelly inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 text-xs font-extrabold disabled:opacity-45 sm:h-9"
                >
                  {breakdownLoading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>拆解中…</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>拆解成 3 步</span>
                    </>
                  )}
                </button>
              </div>

              {breakdownError && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-coral-accent/35 bg-coral-accent/12 px-3 py-2 text-xs text-coral-ink"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-1.5">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="break-words">{breakdownError}</span>
                  </div>
                  <button
                    type="button"
                    disabled={breakdownLoading}
                    onClick={() => void handleRunBreakdown()}
                    className="btn-secondary inline-flex min-h-[32px] shrink-0 items-center gap-1 px-2.5 text-[11px] font-bold sm:min-h-[26px]"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>重试</span>
                  </button>
                </div>
              )}

              {breakdownResult && (
                <div className="space-y-2.5">
                  {breakdownResult.modelUsed && (
                    <p className="text-[11px] text-ink-muted">
                      {breakdownResult.fallbackFrom
                        ? `主力模型繁忙，本次由 ${breakdownResult.modelUsed} 回答`
                        : `由 ${breakdownResult.modelUsed} 拆解`}
                    </p>
                  )}

                  <ul className="space-y-2">
                    {breakdownResult.steps.map((step, idx) => {
                      const alreadyCreated = createdStepIndices.includes(idx);
                      const checked = selectedStepIndices.includes(idx);
                      return (
                        <li
                          key={`${idx}-${step.title.slice(0, 16)}`}
                          className="rounded-xl border border-hairline bg-surface p-2.5"
                        >
                          <label className="flex cursor-pointer items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={alreadyCreated || creatingMilestones}
                              onChange={() => toggleBreakdownStep(idx)}
                              className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[var(--mint-accent)]"
                            />
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[11px] font-bold tabular-nums text-violet-ink">
                                  0{idx + 1}
                                </span>
                                <span className="break-words text-xs font-bold text-ink">
                                  {step.title}
                                </span>
                                {alreadyCreated && (
                                  <span className="inline-flex items-center gap-0.5 rounded-full bg-mint-accent/14 px-2 py-0.5 text-[10px] font-bold text-mint-ink">
                                    <Check className="h-2.5 w-2.5" />
                                    <span>已写入</span>
                                  </span>
                                )}
                              </div>
                              <p className="break-words text-[11.5px] leading-relaxed text-ink-2">
                                验收：{step.verify}
                              </p>
                            </div>
                          </label>
                        </li>
                      );
                    })}
                  </ul>

                  {onBatchCreateMilestones && (
                    <button
                      type="button"
                      disabled={
                        creatingMilestones || selectedStepIndices.length === 0
                      }
                      onClick={() => void handleCommitMilestones()}
                      className="btn-primary inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold tabular-nums disabled:opacity-45 sm:min-h-[34px]"
                    >
                      {creatingMilestones ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>正在写入里程碑…</span>
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" />
                          <span>
                            写入 {selectedStepIndices.length} 个里程碑
                          </span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {assistPanel === 'debug' && (
            <div
              data-v13-fold="open"
              className="tactile-well v13-spatial-fold space-y-3 rounded-xl p-3"
            >
              <textarea
                rows={4}
                maxLength={4000}
                value={debugErrorLog}
                onChange={(e) => setDebugErrorLog(e.target.value)}
                placeholder="粘贴终端报错堆栈、控制台异常或构建错误日志（最多 4000 字）…"
                aria-label="报错日志输入"
                className="input-obsidian w-full resize-y rounded-xl px-3 py-2 font-mono text-xs leading-relaxed"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={!debugErrorLog.trim() || debugLoading}
                  onClick={() => void handleRunDebug()}
                  className="btn-mint v13-jelly inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-extrabold disabled:opacity-45 sm:min-h-[34px]"
                >
                  {debugLoading ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>正在速诊报错…</span>
                    </>
                  ) : (
                    <>
                      <Bug className="h-3.5 w-3.5" />
                      <span>速诊这段报错</span>
                    </>
                  )}
                </button>

                {debugResult?.modelUsed && (
                  <span className="text-[11px] text-ink-muted">
                    {debugResult.fallbackFrom
                      ? `主力模型繁忙，本次由 ${debugResult.modelUsed} 回答`
                      : `由 ${debugResult.modelUsed} 分析`}
                  </span>
                )}
              </div>

              {debugError && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-coral-accent/35 bg-coral-accent/12 px-3 py-2 text-xs text-coral-ink"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-1.5">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="break-words">{debugError}</span>
                  </div>
                  <button
                    type="button"
                    disabled={debugLoading}
                    onClick={() => void handleRunDebug()}
                    className="btn-secondary inline-flex min-h-[32px] shrink-0 items-center gap-1 px-2.5 text-[11px] font-bold sm:min-h-[26px]"
                  >
                    <RefreshCw className="h-3 w-3" />
                    <span>重试</span>
                  </button>
                </div>
              )}

              {debugResult && (
                <div className="space-y-2.5 rounded-xl border border-hairline bg-surface p-3">
                  <div className="space-y-1">
                    <p className="text-[11px] font-bold text-coral-ink">
                      根因方向
                    </p>
                    <p className="break-words text-xs leading-relaxed text-ink">
                      {debugResult.root_cause}
                    </p>
                  </div>

                  <div className="space-y-1.5 border-t border-hairline pt-2">
                    <p className="text-[11px] font-bold text-ink-2">
                      排查动作清单
                    </p>
                    <ul className="space-y-1">
                      {debugResult.checks.map((chk, idx) => (
                        <li
                          key={`${idx}-${chk.slice(0, 14)}`}
                          className="flex items-start gap-2 text-xs leading-relaxed text-ink"
                        >
                          <span className="font-mono text-[11px] font-bold tabular-nums text-amber-ink">
                            {idx + 1}.
                          </span>
                          <span className="min-w-0 break-words">{chk}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={handleSendDebugToCheckoutDraft}
                    className="btn-secondary inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl text-xs font-bold text-ink sm:min-h-[32px]"
                  >
                    <span>填入踩坑博物馆草稿</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Compact 1-Row Quick Micro-Note Composer + 1-2 Recent Preview */}
      <section
        aria-label="快捷微笔记"
        className="tactile-card space-y-1.5 rounded-[20px] p-2.5 wide:space-y-2 wide:p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="text-xs font-bold text-ink">3 秒微笔记</h3>
            {CODING_MICRO_NOTE_TAGS.map((t) => {
              const active = noteTag === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setNoteTag(t.id)}
                  className={`v13-jelly min-h-[40px] rounded-lg px-2 text-[11px] font-bold sm:min-h-[28px] ${
                    active
                      ? `border ${t.activeClass}`
                      : 'v13-tonal-chip'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {onViewAllNotes && (
            <button
              type="button"
              onClick={onViewAllNotes}
              className="btn-tertiary inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-ink-2 hover:text-amber-ink sm:min-h-[28px]"
            >
              <span>查看全部 ({notes.length})</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          )}
        </div>

        <form onSubmit={handleNoteSubmit} className="flex gap-2">
          <input
            type="text"
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder={`随手丢 1 句${getCodingNoteTagLabel(noteTag)}，回车记录，收尾打包交 AI 复盘…`}
            aria-label="快捷微笔记输入"
            maxLength={400}
            className="input-obsidian min-h-[40px] min-w-0 flex-1 rounded-lg px-3 text-xs sm:h-8 wide:h-9"
          />
          <button
            type="submit"
            disabled={!noteDraft.trim()}
            className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg px-3 text-xs font-bold disabled:opacity-45 sm:min-h-0 sm:h-8 wide:h-9"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>记 1 句</span>
          </button>
        </form>

        {previewNotes.length > 0 && (
          <ul className="space-y-1 wide:space-y-1.5">
            {previewNotes.map((n) => {
              const tagMeta =
                CODING_MICRO_NOTE_TAGS.find((t) => t.id === n.tag) ??
                CODING_MICRO_NOTE_TAGS[0]!;
              return (
                <li
                  key={n.id}
                  className="tactile-well flex items-center justify-between gap-2 rounded-xl px-2.5 py-1 text-xs wide:py-1.5"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0 text-[10px] font-bold ${tagMeta.badgeClass}`}
                    >
                      {tagMeta.label}
                    </span>
                    <span className="truncate text-ink">{n.content}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-ink-muted">
                    {formatTimeHHMM(n.createdAt)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
