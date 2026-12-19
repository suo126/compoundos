'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookMarked,
  CalendarCheck2,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock3,
  ExternalLink,
  History,
  Loader2,
  Pencil,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { CodingMilestone, CodingMilestoneStatus } from '@/types/compound';
import { isValidHttpUrl } from '@/components/ui-meta';
import { formatMilestoneDate } from './coding-utils';

interface RoadmapTimelineProps {
  milestones: CodingMilestone[];
  loading: boolean;
  warning?: string | null;
  busyMilestoneId: string | null;
  onChangeStatus: (
    milestone: CodingMilestone,
    nextStatus: CodingMilestoneStatus,
    isBackfill: boolean,
  ) => Promise<void>;
  onUpdateMilestone: (
    id: string,
    patch: {
      phase: string;
      title: string;
      description: string | null;
      key_takeaway: string | null;
      notion_url: string | null;
      status: CodingMilestoneStatus;
      isBackfill: boolean;
    },
  ) => Promise<boolean>;
  onReorderMilestones: (
    pairs: Array<{ id: string; sort_order: number }>,
  ) => Promise<void>;
  onDeleteMilestone: (id: string) => Promise<void>;
  onOpenHistoryImport: () => void;
  onOpenCreateModal: () => void;
}

interface PhaseGroup {
  key: string;
  phase: string;
  items: Array<{ milestone: CodingMilestone; globalIndex: number }>;
  doneCount: number;
}

interface EditDraft {
  phase: string;
  title: string;
  description: string;
  key_takeaway: string;
  notion_url: string;
  status: CodingMilestoneStatus;
  isBackfill: boolean;
}

function getNextCycleStatus(current: CodingMilestoneStatus): CodingMilestoneStatus {
  if (current === 'todo') return 'in_progress';
  if (current === 'in_progress') return 'done';
  return 'todo';
}

function getStatusLabel(status: CodingMilestoneStatus): string {
  if (status === 'done') return '已通关';
  if (status === 'in_progress') return '进行中';
  return '未开始';
}

export function RoadmapTimeline({
  milestones,
  loading,
  warning,
  busyMilestoneId,
  onChangeStatus,
  onUpdateMilestone,
  onReorderMilestones,
  onDeleteMilestone,
  onOpenHistoryImport,
  onOpenCreateModal,
}: RoadmapTimelineProps) {
  const [backfillMode, setBackfillMode] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const phaseGroups = useMemo<PhaseGroup[]>(() => {
    const groups: PhaseGroup[] = [];
    milestones.forEach((milestone, globalIndex) => {
      const phaseName = milestone.phase?.trim() || '实战进阶';
      const lastGroup = groups[groups.length - 1];
      if (lastGroup && lastGroup.phase === phaseName) {
        lastGroup.items.push({ milestone, globalIndex });
        if (milestone.status === 'done') lastGroup.doneCount += 1;
      } else {
        groups.push({
          key: `${phaseName}-${globalIndex}`,
          phase: phaseName,
          items: [{ milestone, globalIndex }],
          doneCount: milestone.status === 'done' ? 1 : 0,
        });
      }
    });
    return groups;
  }, [milestones]);

  function toggleExpand(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        if (editingId === id) {
          setEditingId(null);
          setEditDraft(null);
          setEditError(null);
        }
      } else {
        next.add(id);
      }
      return next;
    });
    setConfirmDeleteId(null);
  }

  function startEditing(milestone: CodingMilestone) {
    setExpandedIds((prev) => new Set(prev).add(milestone.id));
    setEditingId(milestone.id);
    setEditError(null);
    setConfirmDeleteId(null);
    setEditDraft({
      phase: milestone.phase,
      title: milestone.title,
      description: milestone.description ?? '',
      key_takeaway: milestone.key_takeaway ?? '',
      notion_url: milestone.notion_url ?? '',
      status: milestone.status,
      isBackfill: backfillMode,
    });
  }

  function cancelEditing() {
    setEditingId(null);
    setEditDraft(null);
    setEditError(null);
  }

  async function handleSaveEdit(e: FormEvent<HTMLFormElement>, milestoneId: string) {
    e.preventDefault();
    if (!editDraft || savingEdit) return;

    const cleanPhase = editDraft.phase.trim();
    const cleanTitle = editDraft.title.trim();
    const cleanNotion = editDraft.notion_url.trim();

    if (!cleanPhase || !cleanTitle) {
      setEditError('所属阶段与节点标题不能为空');
      return;
    }
    if (cleanNotion && !isValidHttpUrl(cleanNotion)) {
      setEditError('Notion 链接必须以 http:// 或 https:// 开头');
      return;
    }

    setSavingEdit(true);
    setEditError(null);
    try {
      const ok = await onUpdateMilestone(milestoneId, {
        phase: cleanPhase,
        title: cleanTitle,
        description: editDraft.description.trim() || null,
        key_takeaway: editDraft.key_takeaway.trim() || null,
        notion_url: cleanNotion || null,
        status: editDraft.status,
        isBackfill: editDraft.isBackfill,
      });
      if (ok) {
        setEditingId(null);
        setEditDraft(null);
      }
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleMove(globalIndex: number, direction: -1 | 1) {
    const targetIndex = globalIndex + direction;
    if (targetIndex < 0 || targetIndex >= milestones.length) return;
    const current = milestones[globalIndex];
    const neighbor = milestones[targetIndex];
    if (!current || !neighbor) return;

    // 交换 sort_order（若两者碰巧相等，则以当前索引重新编号）
    const currentOrder =
      current.sort_order === neighbor.sort_order ? globalIndex + 1 : current.sort_order;
    const neighborOrder =
      current.sort_order === neighbor.sort_order ? targetIndex + 1 : neighbor.sort_order;

    await onReorderMilestones([
      { id: current.id, sort_order: neighborOrder },
      { id: neighbor.id, sort_order: currentOrder },
    ]);
  }

  function handleCircleClick(milestone: CodingMilestone) {
    if (busyMilestoneId === milestone.id) return;
    if (backfillMode && milestone.status !== 'done') {
      void onChangeStatus(milestone, 'done', true);
      return;
    }
    const nextStatus = getNextCycleStatus(milestone.status);
    void onChangeStatus(milestone, nextStatus, backfillMode && nextStatus === 'done');
  }

  return (
    <section className="surface-card min-w-0 rounded-2xl border border-zinc-800/90 p-4 sm:p-5">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100 sm:text-base">
            <span className="inline-block h-2 w-2 rounded-full bg-violet-400" />
            <span>可视化通关路线图</span>
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            点左侧圆圈在「未开始 → 进行中 → 已通关」间切换，首次通关奖励 +40 XP
          </p>
        </div>

        {/* Backfill Mode Quick Toggle */}
        <button
          type="button"
          onClick={() => setBackfillMode((prev) => !prev)}
          aria-pressed={backfillMode}
          className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-medium transition ${
            backfillMode
              ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
              : 'border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
          }`}
          title="开启后点击未完成圆圈将直接按历史已学补勾为「已通关」（+40 XP，不刷今日专注时长）"
        >
          <History className="h-3.5 w-3.5" />
          <span>历史补勾模式</span>
          <span
            className={`rounded px-1 py-0.5 font-mono text-[9px] font-bold ${
              backfillMode
                ? 'bg-amber-400/25 text-amber-200'
                : 'bg-zinc-800 text-zinc-500'
            }`}
          >
            {backfillMode ? 'ON' : 'OFF'}
          </span>
        </button>
      </div>

      {/* Friendly Onboarding Tip Banner */}
      <div className="mt-3.5 flex flex-col gap-2.5 rounded-xl border border-violet-500/25 bg-gradient-to-r from-violet-500/[0.09] via-zinc-900/80 to-emerald-500/[0.07] px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-2.5">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
          <p className="text-xs leading-relaxed text-zinc-200">
            之前已经学过几节课？直接点亮对应节点，或点右上角把旧聊天一键导入知识库。
            {backfillMode && (
              <span className="ml-1.5 inline-block text-amber-300">
                （当前已开启补勾模式：点圆圈直接一键通关，不刷爆今日专注分钟）
              </span>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenHistoryImport}
          className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-violet-400/35 bg-violet-500/15 px-3 text-xs font-semibold text-violet-200 transition hover:bg-violet-500/25"
        >
          <Upload className="h-3.5 w-3.5" />
          <span>一键导入旧聊天</span>
        </button>
      </div>

      {/* DB Migration / Config Warning */}
      {warning && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span className="leading-relaxed">{warning}</span>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && milestones.length === 0 ? (
        <div className="mt-4 space-y-2.5">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-16 animate-pulse rounded-xl border border-zinc-800/80 bg-zinc-900/50"
            />
          ))}
        </div>
      ) : milestones.length === 0 ? (
        /* Empty State */
        <div className="mt-4 rounded-xl border border-dashed border-zinc-800 bg-zinc-950/60 px-4 py-8 text-center">
          <p className="text-sm font-medium text-zinc-200">暂无编程路线图节点</p>
          <p className="mt-1 text-xs text-zinc-500">
            可以手动新增当前在学的课程里程碑，或把旧 Gemini 编程对话批量提纯生成路线图。
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onOpenCreateModal}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-violet-500 px-3.5 text-xs font-semibold text-zinc-950 transition hover:bg-violet-400"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>新增里程碑</span>
            </button>
            <button
              type="button"
              onClick={onOpenHistoryImport}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800"
            >
              <Upload className="h-3.5 w-3.5 text-violet-400" />
              <span>批量补录历史课程</span>
            </button>
          </div>
        </div>
      ) : (
        /* Phase Groups Vertical Timeline */
        <div className="mt-5 space-y-6">
          {phaseGroups.map((group) => {
            const phasePct =
              group.items.length > 0
                ? Math.round((group.doneCount / group.items.length) * 100)
                : 0;
            const phaseDone = group.doneCount === group.items.length;

            return (
              <div key={group.key} className="min-w-0">
                {/* Phase Header */}
                <div className="mb-3 flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                        phaseDone
                          ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300'
                          : 'border-violet-500/30 bg-violet-500/10 text-violet-300'
                      }`}
                    >
                      {group.phase}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                      {group.doneCount}/{group.items.length} 已通关
                    </span>
                  </div>
                  <div className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-zinc-800/90 sm:block">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        phaseDone ? 'bg-emerald-400' : 'bg-violet-400'
                      }`}
                      style={{ width: `${phasePct}%` }}
                    />
                  </div>
                </div>

                {/* Vertical Nodes */}
                <div className="relative space-y-2.5 pl-1">
                  {group.items.map(({ milestone, globalIndex }, idxInPhase) => {
                    const isLastInPhase = idxInPhase === group.items.length - 1;
                    const isDone = milestone.status === 'done';
                    const isInProgress = milestone.status === 'in_progress';
                    const isExpanded = expandedIds.has(milestone.id);
                    const isEditing = editingId === milestone.id && editDraft !== null;
                    const isBusy = busyMilestoneId === milestone.id;
                    const completedDateText = formatMilestoneDate(milestone.completed_at);

                    return (
                      <div key={milestone.id} className="relative flex items-stretch gap-3">
                        {/* Timeline Rail & Interactive Status Circle */}
                        <div className="relative flex w-8 shrink-0 flex-col items-center">
                          {!isLastInPhase && (
                            <span
                              aria-hidden="true"
                              className={`absolute top-8 bottom-[-14px] w-[2px] rounded-full transition-colors ${
                                isDone ? 'bg-emerald-500/45' : 'bg-zinc-800'
                              }`}
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => handleCircleClick(milestone)}
                            disabled={isBusy}
                            aria-label={`切换「${milestone.title}」状态（当前：${getStatusLabel(milestone.status)}）`}
                            title={
                              backfillMode && !isDone
                                ? '历史补勾模式：点击直接点亮为已通关（+40 XP）'
                                : `当前：${getStatusLabel(milestone.status)} · 点击切换为「${getStatusLabel(getNextCycleStatus(milestone.status))}」`
                            }
                            className={`relative z-10 mt-2.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 transition-all active:scale-90 disabled:cursor-wait ${
                              isDone
                                ? 'border-emerald-400 bg-emerald-500 text-zinc-950 shadow-[0_0_14px_rgba(16,185,129,0.45)]'
                                : isInProgress
                                  ? 'border-violet-400 bg-violet-500/20 text-violet-300 shadow-[0_0_12px_rgba(139,92,246,0.35)]'
                                  : 'border-zinc-700 bg-zinc-950 text-zinc-600 hover:border-violet-400/70 hover:text-violet-300'
                            }`}
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : isDone ? (
                              <Check className="h-3.5 w-3.5 stroke-[3]" />
                            ) : isInProgress ? (
                              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-violet-400" />
                            ) : (
                              <Circle className="h-2.5 w-2.5" />
                            )}
                          </button>
                        </div>

                        {/* Node Card */}
                        <div
                          className={`min-w-0 flex-1 rounded-xl border transition-colors ${
                            isDone
                              ? 'border-emerald-500/30 bg-emerald-500/[0.045]'
                              : isInProgress
                                ? 'border-violet-500/40 bg-violet-500/[0.06]'
                                : 'border-zinc-800/85 bg-zinc-950/65 hover:border-zinc-700/80'
                          }`}
                        >
                          {/* Clickable Summary Row */}
                          <div
                            role="button"
                            tabIndex={0}
                            onClick={() => toggleExpand(milestone.id)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                toggleExpand(milestone.id);
                              }
                            }}
                            className="flex cursor-pointer items-start justify-between gap-2.5 px-3.5 py-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono text-[10px] font-semibold text-zinc-500">
                                  #{String(globalIndex + 1).padStart(2, '0')}
                                </span>

                                {isDone ? (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                                    <CalendarCheck2 className="h-3 w-3" />
                                    <span>
                                      已通关
                                      {completedDateText ? ` · ${completedDateText}` : ''}
                                    </span>
                                  </span>
                                ) : isInProgress ? (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold text-violet-300">
                                    <Clock3 className="h-3 w-3" />
                                    <span>进行中</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center rounded-full border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-zinc-500">
                                    未开始
                                  </span>
                                )}

                                {milestone.key_takeaway && (
                                  <span className="inline-flex items-center gap-0.5 rounded-md bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-400">
                                    <BookMarked className="h-2.5 w-2.5 text-violet-400" />
                                    <span>笔记</span>
                                  </span>
                                )}

                                {milestone.notion_url && (
                                  <span className="inline-flex items-center gap-0.5 rounded-md bg-zinc-900 px-1.5 py-0.5 text-[10px] text-emerald-400/90">
                                    <ExternalLink className="h-2.5 w-2.5" />
                                    <span>Notion</span>
                                  </span>
                                )}
                              </div>

                              <h3
                                className={`mt-1.5 break-words text-sm font-semibold leading-snug ${
                                  isDone ? 'text-emerald-100' : 'text-zinc-100'
                                }`}
                              >
                                {milestone.title}
                              </h3>

                              {!isExpanded && milestone.description && (
                                <p className="mt-1 line-clamp-1 text-xs text-zinc-400">
                                  {milestone.description}
                                </p>
                              )}
                            </div>

                            <span className="mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-200">
                              {isExpanded ? (
                                <ChevronUp className="h-4 w-4" />
                              ) : (
                                <ChevronDown className="h-4 w-4" />
                              )}
                            </span>
                          </div>

                          {/* Expanded Content or Inline Editor */}
                          {isExpanded && (
                            <div className="border-t border-zinc-800/75 px-3.5 pb-3.5 pt-3">
                              {isEditing ? (
                                <form
                                  onSubmit={(e) => void handleSaveEdit(e, milestone.id)}
                                  className="space-y-3"
                                >
                                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                    <div>
                                      <label className="mb-1 block text-[11px] text-zinc-400">
                                        所属阶段
                                      </label>
                                      <input
                                        type="text"
                                        value={editDraft.phase}
                                        onChange={(e) =>
                                          setEditDraft((prev) =>
                                            prev ? { ...prev, phase: e.target.value } : prev,
                                          )
                                        }
                                        className="h-9 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 text-xs text-zinc-100 focus:border-violet-400/60 focus:outline-none"
                                      />
                                    </div>
                                    <div>
                                      <label className="mb-1 block text-[11px] text-zinc-400">
                                        节点状态
                                      </label>
                                      <select
                                        value={editDraft.status}
                                        onChange={(e) =>
                                          setEditDraft((prev) =>
                                            prev
                                              ? {
                                                  ...prev,
                                                  status: e.target
                                                    .value as CodingMilestoneStatus,
                                                }
                                              : prev,
                                          )
                                        }
                                        className="h-9 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 text-xs text-zinc-100 focus:border-violet-400/60 focus:outline-none"
                                      >
                                        <option value="todo">未开始</option>
                                        <option value="in_progress">进行中</option>
                                        <option value="done">已通关</option>
                                      </select>
                                    </div>
                                  </div>

                                  <div>
                                    <label className="mb-1 block text-[11px] text-zinc-400">
                                      课程 / 里程碑标题
                                    </label>
                                    <input
                                      type="text"
                                      value={editDraft.title}
                                      onChange={(e) =>
                                        setEditDraft((prev) =>
                                          prev ? { ...prev, title: e.target.value } : prev,
                                        )
                                      }
                                      className="h-9 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-100 focus:border-violet-400/60 focus:outline-none"
                                    />
                                  </div>

                                  <div>
                                    <label className="mb-1 block text-[11px] text-zinc-400">
                                      学习目标与说明
                                    </label>
                                    <textarea
                                      rows={2}
                                      value={editDraft.description}
                                      onChange={(e) =>
                                        setEditDraft((prev) =>
                                          prev
                                            ? { ...prev, description: e.target.value }
                                            : prev,
                                        )
                                      }
                                      className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-2 text-xs text-zinc-100 focus:border-violet-400/60 focus:outline-none"
                                    />
                                  </div>

                                  <div>
                                    <label className="mb-1 block text-[11px] text-zinc-400">
                                      本课核心收获 / 踩坑笔记
                                    </label>
                                    <textarea
                                      rows={3}
                                      value={editDraft.key_takeaway}
                                      onChange={(e) =>
                                        setEditDraft((prev) =>
                                          prev
                                            ? { ...prev, key_takeaway: e.target.value }
                                            : prev,
                                        )
                                      }
                                      placeholder="写下你这节课真正打通的底层原理、关键坑点或可复用结论..."
                                      className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-2 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-violet-400/60 focus:outline-none"
                                    />
                                  </div>

                                  <div>
                                    <label className="mb-1 block text-[11px] text-zinc-400">
                                      关联 Notion 卡片链接（选填）
                                    </label>
                                    <input
                                      type="url"
                                      value={editDraft.notion_url}
                                      onChange={(e) =>
                                        setEditDraft((prev) =>
                                          prev
                                            ? { ...prev, notion_url: e.target.value }
                                            : prev,
                                        )
                                      }
                                      placeholder="https://www.notion.so/..."
                                      className="h-9 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-violet-400/60 focus:outline-none"
                                    />
                                  </div>

                                  {milestone.status !== 'done' &&
                                    editDraft.status === 'done' && (
                                      <label className="flex cursor-pointer items-center gap-2 text-xs text-amber-200">
                                        <input
                                          type="checkbox"
                                          checked={editDraft.isBackfill}
                                          onChange={(e) =>
                                            setEditDraft((prev) =>
                                              prev
                                                ? { ...prev, isBackfill: e.target.checked }
                                                : prev,
                                            )
                                          }
                                          className="h-3.5 w-3.5 rounded border-zinc-600 accent-amber-400"
                                        />
                                        <span>
                                          标记为历史已学补勾（记录成就与 +40 XP，不叠加今日专注分钟）
                                        </span>
                                      </label>
                                    )}

                                  {editError && (
                                    <p className="text-xs text-rose-400">{editError}</p>
                                  )}

                                  <div className="flex items-center justify-end gap-2 pt-1">
                                    <button
                                      type="button"
                                      onClick={cancelEditing}
                                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-xs text-zinc-300 transition hover:bg-zinc-800"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                      <span>取消</span>
                                    </button>
                                    <button
                                      type="submit"
                                      disabled={savingEdit}
                                      className="inline-flex h-8 items-center gap-1 rounded-lg bg-violet-500 px-3 text-xs font-semibold text-zinc-950 transition hover:bg-violet-400 disabled:opacity-50"
                                    >
                                      {savingEdit ? (
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                      ) : (
                                        <Save className="h-3.5 w-3.5" />
                                      )}
                                      <span>保存修改</span>
                                    </button>
                                  </div>
                                </form>
                              ) : (
                                <div className="space-y-3">
                                  {milestone.description && (
                                    <p className="break-words text-xs leading-relaxed text-zinc-300">
                                      {milestone.description}
                                    </p>
                                  )}

                                  {/* Core Takeaway Box */}
                                  <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/70 p-3">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[11px] font-semibold text-violet-300">
                                        核心收获与关键笔记
                                      </span>
                                      {!milestone.key_takeaway && (
                                        <button
                                          type="button"
                                          onClick={() => startEditing(milestone)}
                                          className="text-[11px] text-zinc-400 underline-offset-2 hover:text-violet-300 hover:underline"
                                        >
                                          + 补充笔记
                                        </button>
                                      )}
                                    </div>
                                    {milestone.key_takeaway ? (
                                      <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-zinc-200">
                                        {milestone.key_takeaway}
                                      </p>
                                    ) : (
                                      <p className="mt-1 text-xs text-zinc-500">
                                        暂未记录本课核心复盘，点击下方「编辑」随时沉淀要点或绑定 Notion 卡片。
                                      </p>
                                    )}
                                  </div>

                                  {/* Linked Notion URL */}
                                  {milestone.notion_url &&
                                    isValidHttpUrl(milestone.notion_url) && (
                                      <div>
                                        <a
                                          href={milestone.notion_url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20"
                                        >
                                          <ExternalLink className="h-3.5 w-3.5" />
                                          <span>打开关联 Notion 知识卡片</span>
                                        </a>
                                      </div>
                                    )}

                                  {/* Quick Status Buttons & Node Controls */}
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/70 pt-2.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {(
                                        [
                                          { key: 'todo', label: '未开始' },
                                          { key: 'in_progress', label: '进行中' },
                                          { key: 'done', label: '已通关' },
                                        ] as const
                                      ).map((opt) => {
                                        const active = milestone.status === opt.key;
                                        return (
                                          <button
                                            key={opt.key}
                                            type="button"
                                            disabled={isBusy || active}
                                            onClick={() =>
                                              void onChangeStatus(
                                                milestone,
                                                opt.key,
                                                opt.key === 'done' && backfillMode,
                                              )
                                            }
                                            className={`h-7 rounded-lg border px-2 text-[11px] font-medium transition ${
                                              active
                                                ? opt.key === 'done'
                                                  ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-200'
                                                  : opt.key === 'in_progress'
                                                    ? 'border-violet-500/50 bg-violet-500/20 text-violet-200'
                                                    : 'border-zinc-600 bg-zinc-800 text-zinc-100'
                                                : 'border-zinc-800 bg-zinc-900/90 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                                            }`}
                                          >
                                            {opt.label}
                                          </button>
                                        );
                                      })}

                                      {!isDone && (
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() =>
                                            void onChangeStatus(milestone, 'done', true)
                                          }
                                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/12 px-2 text-[11px] font-medium text-amber-200 transition hover:bg-amber-500/20"
                                          title="记录历史已学通关（+40 XP，不增加今日专注时长）"
                                        >
                                          <History className="h-3 w-3" />
                                          <span>历史补勾 +40XP</span>
                                        </button>
                                      )}
                                    </div>

                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={globalIndex === 0 || isBusy}
                                        onClick={() => void handleMove(globalIndex, -1)}
                                        aria-label="上移节点"
                                        title="上移"
                                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-35"
                                      >
                                        <ArrowUp className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={
                                          globalIndex === milestones.length - 1 || isBusy
                                        }
                                        onClick={() => void handleMove(globalIndex, 1)}
                                        aria-label="下移节点"
                                        title="下移"
                                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100 disabled:opacity-35"
                                      >
                                        <ArrowDown className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => startEditing(milestone)}
                                        className="inline-flex h-7 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-[11px] text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
                                      >
                                        <Pencil className="h-3 w-3" />
                                        <span>编辑</span>
                                      </button>

                                      {confirmDeleteId === milestone.id ? (
                                        <div className="flex items-center gap-1">
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() => {
                                              setConfirmDeleteId(null);
                                              void onDeleteMilestone(milestone.id);
                                            }}
                                            className="h-7 rounded-lg bg-rose-500 px-2 text-[11px] font-semibold text-zinc-950 transition hover:bg-rose-400"
                                          >
                                            确认删除
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeleteId(null)}
                                            className="h-7 rounded-lg border border-zinc-800 px-2 text-[11px] text-zinc-400 hover:text-zinc-200"
                                          >
                                            取消
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteId(milestone.id)}
                                          aria-label="删除节点"
                                          title="删除节点"
                                          className="flex h-7 w-7 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-500 transition hover:border-rose-500/40 hover:text-rose-400"
                                        >
                                          <Trash2 className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
