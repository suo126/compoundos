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
  Play,
  Plus,
  Save,
  Trash2,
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

  return (
    <section className="min-w-0 space-y-4">
      {/* Section Header (Open on Canvas) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#f2f3f5] sm:text-base">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#a78bfa]" />
            <span>通关路线图</span>
          </h2>
          <p className="mt-0.5 text-xs text-[#9aa0ad]">
            直接在右侧点击「开始」或「标记通关」推进课题，首次通关奖励 +40 XP
          </p>
        </div>

        {/* Backfill Mode Quick Toggle — only shown when milestones exist */}
        {milestones.length > 0 && (
          <button
            type="button"
            onClick={() => setBackfillMode((prev) => !prev)}
            aria-pressed={backfillMode}
            className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition sm:h-8 sm:px-2.5 sm:text-[11px] ${
              backfillMode
                ? 'border border-[#d99b43]/40 bg-[#d99b43]/14 text-[#f7dca8]'
                : 'btn-secondary text-[#9aa0ad]'
            }`}
            title="开启后点击「标记通关」将按历史已学补勾入账（+40 XP，不叠加今日专注时长）"
          >
            <History className="h-3.5 w-3.5" />
            <span>历史补勾模式</span>
            <span
              className={`rounded px-1 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                backfillMode
                  ? 'bg-[#d99b43]/30 text-[#f2f3f5]'
                  : 'bg-white/[0.06] text-[#8e95a2]'
              }`}
            >
              {backfillMode ? 'ON' : 'OFF'}
            </span>
          </button>
        )}
      </div>

      {backfillMode && milestones.length > 0 && (
        <div className="rounded-xl border border-[#d99b43]/28 bg-[#d99b43]/10 px-3.5 py-2 text-xs text-[#f7dca8]">
          已开启历史补勾模式：点击任意课题右侧「标记通关」将直接计为历史已学（+40 XP，不叠加今日专注时长）。
        </div>
      )}

      {/* DB Migration / Config Warning */}
      {warning && (
        <div className="flex items-start gap-2 rounded-xl border border-white/[0.09] bg-[#141518] px-3.5 py-2.5 text-xs text-[#bcc2ce]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#e5b15c]" />
          <span className="leading-relaxed">{warning}</span>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && milestones.length === 0 ? (
        <div className="space-y-2.5">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-14 animate-pulse rounded-xl bg-white/[0.04]"
            />
          ))}
        </div>
      ) : milestones.length === 0 ? (
        /* Compact Quiet Empty Row */
        <div className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#141518] px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[#f2f3f5]">暂无编程课题节点</p>
            <p className="mt-0.5 text-xs text-[#9aa0ad]">
              手动新增一个当前在攻克的课题，或点击顶部「导入历史课程」自动生成路线图。
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onOpenCreateModal}
              className="btn-secondary inline-flex h-10 items-center gap-1.5 px-3 text-xs font-medium text-[#f2f3f5] transition sm:h-8"
            >
              <Plus className="h-3.5 w-3.5 text-[#e5b15c]" />
              <span>新增课题</span>
            </button>
            <button
              type="button"
              onClick={onOpenHistoryImport}
              className="btn-tertiary inline-flex h-10 items-center gap-1 px-2.5 text-xs font-medium transition sm:h-8"
            >
              <span>导入历史课程</span>
            </button>
          </div>
        </div>
      ) : (
        /* Phase Groups Vertical Timeline */
        <div className="space-y-6 pt-1">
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
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-medium ${
                        phaseDone
                          ? 'bg-[#34d399]/14 text-[#6ee7b7]'
                          : 'border border-white/[0.08] bg-white/[0.04] text-[#e6e8ec]'
                      }`}
                    >
                      {group.phase}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[#8e95a2]">
                      {group.doneCount}/{group.items.length} 已通关
                    </span>
                  </div>
                  <div className="hidden h-1 w-24 overflow-hidden rounded-full bg-white/[0.07] sm:block">
                    <div
                      className="progress-fill h-full rounded-full transition-all duration-500"
                      style={{ width: `${phasePct}%` }}
                    />
                  </div>
                </div>

                {/* Vertical Nodes */}
                <div className="relative space-y-2.5 pl-0.5">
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
                        {/* Timeline Rail & Status Indicator */}
                        <div className="relative flex w-6 shrink-0 flex-col items-center">
                          {!isLastInPhase && (
                            <span
                              aria-hidden="true"
                              className={`absolute top-8 bottom-[-14px] w-px transition-colors ${
                                isDone ? 'bg-[#34d399]/40' : 'bg-white/[0.08]'
                              }`}
                            />
                          )}
                          <span
                            aria-hidden="true"
                            className={`relative z-10 mt-3.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                              isDone
                                ? 'bg-[#34d399]/20 text-[#34d399] ring-1 ring-[#34d399]/50'
                                : isInProgress
                                  ? 'border border-[#e5b15c] bg-[#d99b43]/16 text-[#e5b15c]'
                                  : 'border border-white/[0.18] bg-[#0f1014] text-[#8e95a2]'
                            }`}
                          >
                            {isBusy ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : isDone ? (
                              <Check className="h-3 w-3 stroke-[2.8]" />
                            ) : isInProgress ? (
                              <span className="h-2 w-2 rounded-full bg-[#e5b15c]" />
                            ) : (
                              <Circle className="h-2 w-2" />
                            )}
                          </span>
                        </div>

                        {/* Node Surface */}
                        <div
                          className={`min-w-0 flex-1 rounded-xl border transition-all ${
                            isInProgress
                              ? 'surface-glass border-[#d99b43]/40'
                              : 'border-white/[0.08] bg-[#141518] hover:border-white/[0.13]'
                          }`}
                        >
                          {/* Clickable Summary Row + Explicit Right Action Buttons */}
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
                            className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0 flex-1 cursor-pointer">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-[11px] font-medium tabular-nums text-[#8e95a2]">
                                  #{String(globalIndex + 1).padStart(2, '0')}
                                </span>

                                {isDone ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6ee7b7]">
                                    <CalendarCheck2 className="h-3 w-3" />
                                    <span>
                                      已通关
                                      {completedDateText ? ` · ${completedDateText}` : ''}
                                    </span>
                                  </span>
                                ) : isInProgress ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#e5b15c]">
                                    <Clock3 className="h-3 w-3" />
                                    <span>进行中</span>
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-[#8e95a2]">
                                    未开始
                                  </span>
                                )}

                                {milestone.key_takeaway && (
                                  <span className="inline-flex items-center gap-1 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-[#bcc2ce]">
                                    <BookMarked className="h-2.5 w-2.5" />
                                    <span>笔记</span>
                                  </span>
                                )}

                                {milestone.notion_url && (
                                  <span className="inline-flex items-center gap-1 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-[#bcc2ce]">
                                    <ExternalLink className="h-2.5 w-2.5" />
                                    <span>Notion</span>
                                  </span>
                                )}
                              </div>

                              <h3
                                className={`mt-1 break-words text-sm font-medium leading-snug ${
                                  isDone ? 'text-[#bcc2ce]' : 'text-[#f2f3f5]'
                                }`}
                              >
                                {milestone.title}
                              </h3>

                              {!isExpanded && milestone.description && (
                                <p className="mt-1 line-clamp-1 text-xs text-[#9aa0ad]">
                                  {milestone.description}
                                </p>
                              )}
                            </div>

                            {/* Explicit Unmistakable Right-Side Status Actions */}
                            <div
                              className="flex shrink-0 items-center justify-end gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {isDone ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void onChangeStatus(milestone, 'todo', false)
                                  }
                                  title="已通关 · 点击可重开为未开始"
                                  className="inline-flex h-10 items-center gap-1 rounded-lg border border-[#34d399]/30 bg-[#34d399]/12 px-3 text-xs font-medium text-[#6ee7b7] transition hover:bg-[#34d399]/20 disabled:opacity-50 sm:h-8 sm:px-2.5"
                                >
                                  <span>已通关 ✓</span>
                                </button>
                              ) : isInProgress ? (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void onChangeStatus(
                                      milestone,
                                      'done',
                                      backfillMode,
                                    )
                                  }
                                  title={
                                    backfillMode
                                      ? '历史补勾标记通关 (+40 XP)'
                                      : '标记本课题通关 (+40 XP)'
                                  }
                                  className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#d99b43]/45 bg-[#d99b43]/16 px-3 text-xs font-medium text-[#f7dca8] transition hover:bg-[#d99b43]/25 disabled:opacity-50 sm:h-8 sm:px-2.5"
                                >
                                  {isBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                                  )}
                                  <span>标记通关</span>
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void onChangeStatus(
                                        milestone,
                                        'in_progress',
                                        false,
                                      )
                                    }
                                    title="将该课题设为进行中"
                                    className="btn-secondary inline-flex h-10 items-center gap-1 px-3 text-xs font-medium transition disabled:opacity-50 sm:h-8 sm:px-2.5"
                                  >
                                    <Play className="h-3 w-3 text-[#e5b15c]" />
                                    <span>开始</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void onChangeStatus(
                                        milestone,
                                        'done',
                                        backfillMode,
                                      )
                                    }
                                    title={
                                      backfillMode
                                        ? '历史补勾标记通关 (+40 XP)'
                                        : '直接标记通关 (+40 XP)'
                                    }
                                    className="btn-tertiary inline-flex h-10 items-center gap-1 px-2.5 text-xs font-medium transition disabled:opacity-50 sm:h-8"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    <span>标记通关</span>
                                  </button>
                                </>
                              )}

                              <button
                                type="button"
                                onClick={() => toggleExpand(milestone.id)}
                                title={isExpanded ? '收起详情与笔记' : '展开详情与笔记'}
                                aria-label={isExpanded ? '收起详情' : '展开详情'}
                                className="btn-tertiary flex h-10 w-10 shrink-0 items-center justify-center rounded-lg sm:h-8 sm:w-8"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="h-4 w-4" />
                                ) : (
                                  <ChevronDown className="h-4 w-4" />
                                )}
                              </button>
                            </div>
                          </div>

                          {/* Expanded Content or Inline Editor */}
                          {isExpanded && (
                            <div className="border-t border-white/[0.06] px-4 pb-4 pt-3">
                              {isEditing ? (
                                <form
                                  onSubmit={(e) => void handleSaveEdit(e, milestone.id)}
                                  className="space-y-3"
                                >
                                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                    <div>
                                      <label className="mb-1 block text-[11px] text-[#8e97aa]">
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
                                        className="input-obsidian h-9 w-full rounded-lg px-2.5 text-xs"
                                      />
                                    </div>
                                    <div>
                                      <label className="mb-1 block text-[11px] text-[#8e97aa]">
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
                                        className="input-obsidian h-9 w-full rounded-lg px-2.5 text-xs"
                                      >
                                        <option value="todo">未开始</option>
                                        <option value="in_progress">进行中</option>
                                        <option value="done">已通关</option>
                                      </select>
                                    </div>
                                  </div>

                                  <div>
                                    <label className="mb-1 block text-[11px] text-[#8e97aa]">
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
                                      className="input-obsidian h-9 w-full rounded-lg px-2.5 text-xs font-medium"
                                    />
                                  </div>

                                  <div>
                                    <label className="mb-1 block text-[11px] text-[#8e97aa]">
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
                                      className="input-obsidian w-full rounded-lg px-2.5 py-2 text-xs"
                                    />
                                  </div>

                                  <div>
                                    <label className="mb-1 block text-[11px] text-[#8e97aa]">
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
                                      className="input-obsidian w-full rounded-lg px-2.5 py-2 text-xs leading-relaxed placeholder:text-[#8e95a2]/75"
                                    />
                                  </div>

                                  <div>
                                    <label className="mb-1 block text-[11px] text-[#8e97aa]">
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
                                      className="input-obsidian h-9 w-full rounded-lg px-2.5 font-mono text-xs placeholder:text-[#8e95a2]/75"
                                    />
                                  </div>

                                  {milestone.status !== 'done' &&
                                    editDraft.status === 'done' && (
                                      <label className="flex cursor-pointer items-center gap-2 text-xs text-[#a5b4fc]">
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
                                          className="h-3.5 w-3.5 rounded accent-[#d99b43]"
                                        />
                                        <span>
                                          标记为历史已学补勾（记录成就与 +40 XP，不叠加今日专注分钟）
                                        </span>
                                      </label>
                                    )}

                                  {editError && (
                                    <p className="text-xs text-[#fca5a5]">{editError}</p>
                                  )}

                                  <div className="flex items-center justify-end gap-2 pt-1">
                                    <button
                                      type="button"
                                      onClick={cancelEditing}
                                      className="btn-secondary inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs transition"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                      <span>取消</span>
                                    </button>
                                    <button
                                      type="submit"
                                      disabled={savingEdit}
                                      className="btn-primary inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold transition disabled:opacity-50"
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
                                    <p className="break-words text-xs leading-relaxed text-[#9aa3b5]">
                                      {milestone.description}
                                    </p>
                                  )}

                                  {/* Core Takeaway Box */}
                                  <div className="rounded-lg border border-white/[0.07] bg-[#0e1014] p-3">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[11px] font-medium text-[#e5b15c]">
                                        核心收获与关键笔记
                                      </span>
                                      {!milestone.key_takeaway && (
                                        <button
                                          type="button"
                                          onClick={() => startEditing(milestone)}
                                          className="text-[11px] text-[#9aa0ad] transition hover:text-[#f2f3f5]"
                                        >
                                          + 补充笔记
                                        </button>
                                      )}
                                    </div>
                                    {milestone.key_takeaway ? (
                                      <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-[#e6e8ec]">
                                        {milestone.key_takeaway}
                                      </p>
                                    ) : (
                                      <p className="mt-1 text-xs text-[#8e95a2]">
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
                                          className="btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition"
                                        >
                                          <ExternalLink className="h-3.5 w-3.5 text-[#e5b15c]" />
                                          <span>打开关联 Notion 知识卡片</span>
                                        </a>
                                      </div>
                                    )}

                                  {/* Quick Status Buttons & Node Controls */}
                                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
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
                                            className={`h-7 rounded-md px-2.5 text-[11px] font-medium transition ${
                                              active
                                                ? 'border border-[#d99b43]/40 bg-[#d99b43]/16 text-[#f7dca8]'
                                                : 'border border-white/[0.06] bg-white/[0.025] text-[#8e97aa] hover:bg-white/[0.06] hover:text-[#f7f8fb]'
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
                                          className="inline-flex h-7 items-center gap-1 rounded-md border border-[#d99b43]/35 bg-[#d99b43]/12 px-2.5 text-[11px] font-medium text-[#f7dca8] transition hover:bg-[#d99b43]/22"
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
                                        className="btn-secondary flex h-7 w-7 items-center justify-center rounded-md transition disabled:opacity-30"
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
                                        className="btn-secondary flex h-7 w-7 items-center justify-center rounded-md transition disabled:opacity-30"
                                      >
                                        <ArrowDown className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => startEditing(milestone)}
                                        className="btn-secondary inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] transition"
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
                                            className="h-7 rounded-md bg-[#ef4444] px-2 text-[11px] font-semibold text-white transition hover:bg-[#f87171]"
                                          >
                                            确认删除
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeleteId(null)}
                                            className="btn-secondary h-7 rounded-md px-2 text-[11px]"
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
                                          className="flex h-7 w-7 items-center justify-center rounded-md border border-white/[0.06] bg-white/[0.025] text-[#8e95a2] transition hover:bg-[#f87171]/15 hover:text-[#fca5a5]"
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
