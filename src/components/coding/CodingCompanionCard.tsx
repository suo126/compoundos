'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Compass,
  Link2,
  Play,
  Plus,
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
  onUpdateCompanion,
  onAddNote,
  onDeleteNote,
  onClearNotes,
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

  useEffect(() => {
    return () => {
      if (noteUnlockTimerRef.current !== null) {
        window.clearTimeout(noteUnlockTimerRef.current);
      }
    };
  }, []);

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
    <div className="space-y-1.5 wide:space-y-2">
      <section
        aria-label="编程伴学开工卡"
        className="tactile-hero-card space-y-1.5 rounded-2xl border-violet-accent/34 p-2.5 sm:p-3 wide:space-y-2 wide:p-3.5"
      >
        {/* Top Row: Title + 4-Mode Segmented + 2m Icebreaker */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-extrabold tracking-tight text-ink">
              <Compass className="h-4 w-4 text-violet-ink" />
              <span>伴学开工</span>
            </h2>
            <span
              title={modeMeta.hint}
              className="rounded-full border border-violet-accent/30 bg-violet-accent/12 px-2 py-0.5 text-[10.5px] font-bold text-violet-ink"
            >
              禁喂完整代码 · L1→L3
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
              className="btn-mango inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap px-2.5 text-[11px] font-extrabold sm:min-h-[30px]"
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

        {/* Multi-AI Start Companion Bar */}
        <div className="tactile-well space-y-1 rounded-xl p-2 wide:p-2.5">
          <p className="truncate text-[11px] font-semibold text-ink-2">
            开练提示词：{modeMeta.label} · {effectiveTopic || '未命名课题'}
          </p>
          <AiLaunchBar
            prompt={startPrompt}
            pillar="coding"
            label="伴学启动提示词"
            compact
            onOpenCheckout={onOpenCheckout}
            onToast={onToast}
            checkoutLabel="粘回结账 JSON"
          />
        </div>
      </section>

      {/* Compact 1-Row Quick Micro-Note Composer + 1-2 Recent Preview */}
      <section
        aria-label="快捷微笔记"
        className="tactile-card space-y-1.5 rounded-2xl p-2.5 sm:p-3 wide:space-y-2 wide:p-3.5"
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
            className="input-obsidian min-h-[40px] min-w-0 flex-1 rounded-xl px-3 text-xs sm:h-8 wide:h-9"
          />
          <button
            type="submit"
            disabled={!noteDraft.trim()}
            className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center gap-1 px-3 text-xs font-bold disabled:opacity-45 sm:min-h-0 sm:h-8 wide:h-9"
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
