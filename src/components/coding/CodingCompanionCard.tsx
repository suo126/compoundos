'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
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
} from '@/types/compound';
import {
  CODING_MICRO_NOTE_TAGS,
  CODING_STUDY_MODES,
  buildCodingCompanionStartPrompt,
  buildCodingDebriefPrompt,
  getCodingNoteTagLabel,
} from '@/lib/coding-companion';
import { AiLaunchBar } from '@/components/AiLaunchBar';
import { formatTimeHHMM, isValidHttpUrl } from '@/components/ui-meta';

interface CodingCompanionCardProps {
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
  onStartFocus: (pillar: Pillar, minutes?: number) => void;
  onOpenCheckout: (
    pillar: Pillar,
    presetText?: string,
    preferredTab?: 'quick_loot' | 'gemini_json',
  ) => void;
  onToast: (msg: string, xp?: number) => void;
}

export function CodingCompanionCard({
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
  onStartFocus,
  onOpenCheckout,
  onToast,
}: CodingCompanionCardProps) {
  const [noteTag, setNoteTag] = useState<CodingMicroNoteTag>('blocker');
  const [noteDraft, setNoteDraft] = useState('');
  const [showSourceInput, setShowSourceInput] = useState(false);
  const [debriefOpen, setDebriefOpen] = useState(false);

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
    [activeBoss?.phase, activeMode, effectiveSourceUrl, effectiveTopic, hasValidSourceUrl],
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
    const text = noteDraft.trim();
    if (!text) return;
    onAddNote({
      tag: noteTag,
      content: text,
      topic: effectiveTopic,
      mode: activeMode,
    });
    setNoteDraft('');
    onToast(`已记入伴学流「${getCodingNoteTagLabel(noteTag)}」`);
  }

  function handleResetToBoss() {
    if (!activeBoss) return;
    onUpdateCompanion({
      activeTopic: activeBoss.title,
      activeSourceUrl: milestoneSourceUrl ?? '',
    });
    onToast(`已载入当前攻坚课题「${activeBoss.title}」`);
  }

  const recentNotes = [...notes].reverse().slice(0, 8);

  return (
    <section
      aria-label="编程伴学驾驶舱"
      className="tactile-card space-y-4 rounded-2xl border-[#a78bfa]/30 p-4 sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="inline-flex items-center gap-1.5 text-[15px] font-extrabold tracking-tight text-[#f7f8fc]">
              <Compass className="h-4 w-4 text-[#a78bfa]" />
              <span>编程伴学驾驶舱</span>
            </h2>
            <span className="rounded-full border border-[#a78bfa]/35 bg-[#a78bfa]/14 px-2 py-0.5 text-[11px] font-bold text-[#d4c4ff]">
              禁喂完整代码 · L1→L3 提示
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#98a2be]">{modeMeta.hint}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onStartFocus('coding', 2)}
            className="btn-mango inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap px-3 text-xs font-extrabold sm:min-h-[34px]"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>2m 破冰</span>
          </button>

          {activeBoss && activeTopic.trim() !== activeBoss.title && (
            <button
              type="button"
              onClick={handleResetToBoss}
              className="btn-secondary inline-flex min-h-[40px] items-center whitespace-nowrap px-2.5 text-[11px] sm:min-h-[34px]"
            >
              预填 Boss 课题
            </button>
          )}
        </div>
      </div>

      {/* 1. 4-Mode Selector + Topic Input */}
      <div className="space-y-2.5">
        <div
          role="radiogroup"
          aria-label="编程学习来源模式"
          className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap"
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
                className={`min-h-[40px] rounded-xl border border-b-2 px-3 text-xs font-bold transition active:translate-y-[1px] sm:min-h-[34px] ${
                  active
                    ? 'border-[#a78bfa]/60 border-b-[#553da8] bg-[#2a2248] text-[#f7f8fc]'
                    : 'border-white/[0.08] border-b-black/45 bg-[#131621] text-[#98a2be] hover:text-[#f7f8fc]'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="text"
            value={activeTopic}
            onChange={(e) => onUpdateCompanion({ activeTopic: e.target.value })}
            placeholder={
              activeBoss
                ? `默认课题：${activeBoss.title}`
                : modeMeta.placeholder
            }
            aria-label="当前编程课题、视频标题或报错信息"
            className="input-obsidian min-h-[42px] min-w-0 flex-1 rounded-xl px-3.5 text-xs sm:h-10"
          />

          <div className="flex items-center gap-1.5">
            {hasValidSourceUrl && (
              <a
                href={effectiveSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap px-3 text-xs sm:min-h-0 sm:h-10"
              >
                <span>打开来源</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-[#a78bfa]" />
              </a>
            )}
            <button
              type="button"
              onClick={() => setShowSourceInput((v) => !v)}
              aria-expanded={showSourceInput}
              className="btn-secondary inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap px-3 text-xs sm:min-h-0 sm:h-10"
            >
              <Link2 className="h-3.5 w-3.5 text-[#98a2be]" />
              <span>{showSourceInput ? '收起链接' : '来源链接'}</span>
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
      </div>

      {/* Multi-AI Start Companion Bar */}
      <div className="tactile-well space-y-2 rounded-2xl p-3">
        <p className="text-[11.5px] font-semibold text-[#c4cbe0]">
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

      {/* 2. 3-Second In-Focus Micro-Notes Stream */}
      <div className="space-y-2.5 border-t border-white/[0.08] pt-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-2">
              <h3 className="text-xs font-bold text-[#f7f8fc]">
                专注中 3 秒随手微笔记（唯一主记录流）
              </h3>
              <span className="rounded-md border border-white/[0.08] bg-[#131621] px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums text-[#c4cbe0]">
                {notes.length} 条
              </span>
            </div>
            <p className="text-[11px] text-[#98a2be]">
              卡点、报错、新 API 与领悟统一丢在这里；结束时点右侧打包给 AI 拷问并归档踩坑馆 + SRS
            </p>
          </div>

          <div className="flex items-center gap-2">
            {notes.length > 0 && (
              <button
                type="button"
                onClick={() => onClearNotes()}
                className="btn-tertiary min-h-[40px] rounded-lg px-2.5 text-[11px] text-[#98a2be] sm:min-h-[34px] sm:px-2"
              >
                清空草稿
              </button>
            )}
            <button
              type="button"
              onClick={() => setDebriefOpen((v) => !v)}
              className="btn-mint inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap px-3 text-xs font-extrabold sm:min-h-[34px]"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{debriefOpen ? '收起复盘打包' : '生成今日复盘提示词'}</span>
            </button>
          </div>
        </div>

        {/* Inline Single-Line Composer */}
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
                  className={`min-h-[40px] rounded-lg border px-2.5 text-[11px] font-bold transition sm:min-h-[30px] ${
                    active
                      ? t.activeClass
                      : 'border-white/[0.08] bg-[#131621] text-[#98a2be] hover:text-[#f7f8fc]'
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
              placeholder={`丢 1 句${getCodingNoteTagLabel(noteTag)}，回车直挂「${effectiveTopic || '当前课题'}」…`}
              aria-label="伴学微笔记内容"
              maxLength={400}
              className="input-obsidian min-h-[42px] min-w-0 flex-1 rounded-xl px-3 text-xs sm:h-9"
            />
            <button
              type="submit"
              disabled={!noteDraft.trim()}
              className="btn-secondary inline-flex min-h-[42px] shrink-0 items-center gap-1 px-3.5 text-xs font-bold disabled:opacity-45 sm:min-h-0 sm:h-9"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>记 1 句</span>
            </button>
          </div>
        </form>

        {/* Micro-Note Stream List */}
        {recentNotes.length > 0 && (
          <ul className="max-h-44 space-y-1.5 overflow-y-auto pr-0.5">
            {recentNotes.map((n) => {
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
                      <span className="font-mono text-[10px] tabular-nums text-[#98a2be]">
                        {formatTimeHHMM(n.createdAt)}
                      </span>
                      {n.topic && (
                        <span className="max-w-[160px] truncate text-[10.5px] text-[#98a2be]">
                          {n.topic}
                        </span>
                      )}
                    </div>
                    <p className="break-words text-[#e6ebf8]">{n.content}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteNote(n.id)}
                    aria-label="删除微笔记"
                    className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-[#98a2be] hover:bg-[#ff5c5c]/14 hover:text-[#ff9494] sm:min-h-[32px] sm:min-w-[32px]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {/* 3. Deliberate Practice Closing Loop Debrief Box */}
        {debriefOpen && (
          <div className="tactile-well space-y-2.5 rounded-2xl border border-[#2dd4a8]/35 p-3.5">
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-[#3de0b6]">
                刻意练习收尾复盘包（{notes.length} 条微笔记 · 今日 {focusedMinutesToday}m）
              </p>
              <p className="text-[11px] text-[#c4cbe0]">
                发送给 AI 逼自己脱稿讲清根因，回填 JSON 自动归档踩坑图鉴 + 本地 SRS 盲盒
              </p>
            </div>
            <AiLaunchBar
              prompt={debriefPrompt}
              pillar="coding"
              label="刻意练习复盘提示词"
              onOpenCheckout={onOpenCheckout}
              onToast={onToast}
              checkoutLabel="粘回 JSON 归档踩坑馆"
            />
          </div>
        )}
      </div>
    </section>
  );
}
