'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Code2,
  Crown,
  History,
  Layers,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  TerminalSquare,
} from 'lucide-react';
import { buildInterrogationPrompt } from '@/lib/prompts';
import type {
  ApiErrorResponse,
  CodingMilestone,
  CodingMilestoneStatus,
  CodingMilestonesSummary,
  CreateCodingMilestoneResponse,
  DeleteCodingMilestoneResponse,
  TabCommonProps,
} from '@/types/compound';
import { copyTextToClipboard } from '@/components/ui-meta';
import { HistoryImportModal } from '@/components/coding/HistoryImportModal';
import { MilestoneFormModal } from '@/components/coding/MilestoneFormModal';
import { PitfallMuseum } from '@/components/coding/PitfallMuseum';
import { RoadmapTimeline } from '@/components/coding/RoadmapTimeline';
import {
  computeRoadmapSummary,
  type CodingKnowledgeCard,
  type GetCodingRoadmapResponse,
  type HistoricalImportResponse,
  type PatchCodingRoadmapResponse,
  type TagCountItem,
} from '@/components/coding/coding-utils';

type CodingSectionView = 'all' | 'roadmap' | 'museum';

const EMPTY_SUMMARY: CodingMilestonesSummary = {
  total: 0,
  done: 0,
  in_progress: 0,
  todo: 0,
  completion_percent: 0,
};

export function CodingTab({
  dashboard,
  onRefresh,
  onStartFocus,
  onOpenCheckout,
  onToast,
}: TabCommonProps) {
  const progress = dashboard?.pillars.coding;

  const [milestones, setMilestones] = useState<CodingMilestone[]>([]);
  const [summary, setSummary] = useState<CodingMilestonesSummary>(EMPTY_SUMMARY);
  const [knowledgeCards, setKnowledgeCards] = useState<CodingKnowledgeCard[]>([]);
  const [totalCardsCount, setTotalCardsCount] = useState(0);
  const [availableTags, setAvailableTags] = useState<TagCountItem[]>([]);
  const [warning, setWarning] = useState<string | null>(null);

  const [initialLoading, setInitialLoading] = useState(true);
  const [museumLoading, setMuseumLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [busyMilestoneId, setBusyMilestoneId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [sectionView, setSectionView] = useState<CodingSectionView>('all');

  const [copiedMentorPrompt, setCopiedMentorPrompt] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);

  const hasLoadedOnceRef = useRef(false);

  // Debounce keyword search for smooth backend querying (?q= & ?tag=)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const handleUnauthorized = useCallback(() => {
    onToast('访问会话已失效，请重新输入 PIN 码解锁');
    void onRefresh();
  }, [onRefresh, onToast]);

  const fetchRoadmapData = useCallback(
    async (opts?: {
      q?: string;
      tag?: string;
      signal?: AbortSignal;
      silentStart?: boolean;
    }) => {
      const qVal = opts?.q ?? debouncedQuery;
      const tagVal = opts?.tag ?? selectedTag;

      const params = new URLSearchParams();
      if (qVal) params.set('q', qVal);
      if (tagVal) params.set('tag', tagVal);
      const url = params.toString()
        ? `/api/coding/roadmap?${params.toString()}`
        : '/api/coding/roadmap';

      if (!opts?.silentStart) {
        if (hasLoadedOnceRef.current) {
          setMuseumLoading(true);
        } else {
          setInitialLoading(true);
        }
      }

      try {
        const res = await fetch(url, {
          cache: 'no-store',
          signal: opts?.signal,
        });

        if (res.status === 401) {
          handleUnauthorized();
          return;
        }

        const data = (await res.json().catch(() => null)) as
          | GetCodingRoadmapResponse
          | ApiErrorResponse
          | null;

        if (!res.ok || !data || !data.ok) {
          setFetchError(
            data && !data.ok && data.error
              ? data.error
              : `编程工作台加载失败（HTTP ${res.status}）`,
          );
          return;
        }

        setMilestones(data.milestones);
        setSummary(data.summary);
        setKnowledgeCards(data.knowledge_cards);
        setTotalCardsCount(data.total_cards_count);
        setAvailableTags(data.available_tags);
        setWarning(data.warning ?? null);
        setFetchError(null);
        hasLoadedOnceRef.current = true;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        setFetchError('无法连接到编程路线图服务，请稍后重试');
      } finally {
        setInitialLoading(false);
        setMuseumLoading(false);
      }
    },
    [debouncedQuery, selectedTag, handleUnauthorized],
  );

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    async function syncRoadmap() {
      const params = new URLSearchParams();
      if (debouncedQuery) params.set('q', debouncedQuery);
      if (selectedTag) params.set('tag', selectedTag);
      const url = params.toString()
        ? `/api/coding/roadmap?${params.toString()}`
        : '/api/coding/roadmap';

      try {
        const res = await fetch(url, {
          cache: 'no-store',
          signal: controller.signal,
        });

        if (cancelled) return;

        if (res.status === 401) {
          handleUnauthorized();
          setInitialLoading(false);
          setMuseumLoading(false);
          return;
        }

        const data = (await res.json().catch(() => null)) as
          | GetCodingRoadmapResponse
          | ApiErrorResponse
          | null;

        if (cancelled) return;

        if (!res.ok || !data || !data.ok) {
          setFetchError(
            data && !data.ok && data.error
              ? data.error
              : `编程工作台加载失败（HTTP ${res.status}）`,
          );
          setInitialLoading(false);
          setMuseumLoading(false);
          return;
        }

        setMilestones(data.milestones);
        setSummary(data.summary);
        setKnowledgeCards(data.knowledge_cards);
        setTotalCardsCount(data.total_cards_count);
        setAvailableTags(data.available_tags);
        setWarning(data.warning ?? null);
        setFetchError(null);
        hasLoadedOnceRef.current = true;
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        setFetchError('无法连接到编程路线图服务，请稍后重试');
      } finally {
        if (!cancelled) {
          setInitialLoading(false);
          setMuseumLoading(false);
        }
      }
    }

    void syncRoadmap();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [debouncedQuery, selectedTag, handleUnauthorized]);

  const existingPhases = useMemo(
    () => Array.from(new Set(milestones.map((m) => m.phase).filter(Boolean))),
    [milestones],
  );

  async function handleCopyStrictMentorPrompt() {
    const currentTopic =
      milestones.find((m) => m.status === 'in_progress')?.title ??
      milestones.find((m) => m.status === 'todo')?.title;
    const ok = await copyTextToClipboard(
      buildInterrogationPrompt('coding', { topic: currentTopic }),
    );
    if (ok) {
      setCopiedMentorPrompt(true);
      onToast(
        currentTopic
          ? `已复制「${currentTopic}」Gemini 拷问提示词，拷问完发送「结账」即可粘贴入库`
          : '已复制「编程复述与踩坑拷问」Gemini 提示词，拷问完发送「结账」粘贴入库',
      );
      window.setTimeout(() => setCopiedMentorPrompt(false), 1800);
    }
  }

  async function handleCreateMilestone(input: {
    phase: string;
    title: string;
    description: string | null;
    status: CodingMilestoneStatus;
    key_takeaway: string | null;
    notion_url: string | null;
    isBackfill: boolean;
  }): Promise<boolean> {
    try {
      const res = await fetch('/api/coding/roadmap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });

      if (res.status === 401) {
        handleUnauthorized();
        return false;
      }

      const data = (await res.json().catch(() => null)) as
        | (CreateCodingMilestoneResponse & {
            xp_earned?: number;
            grand_slam_triggered?: boolean;
          })
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error ? data.error : '新增里程碑失败，请重试',
        );
        return false;
      }

      const nextList = [...milestones, data.milestone].sort(
        (a, b) => a.sort_order - b.sort_order,
      );
      setMilestones(nextList);
      setSummary(computeRoadmapSummary(nextList));

      if (data.xp_earned && data.xp_earned > 0) {
        onToast(
          data.grand_slam_triggered
            ? `已新增通关节点「${data.milestone.title}」并触发今日全满贯！`
            : `已新增通关节点「${data.milestone.title}」`,
          data.xp_earned,
        );
        void onRefresh();
        void fetchRoadmapData();
      } else {
        onToast(`已新增里程碑「${data.milestone.title}」`);
      }

      return true;
    } catch {
      onToast('网络异常，新增里程碑失败');
      return false;
    }
  }

  async function handleChangeStatus(
    milestone: CodingMilestone,
    nextStatus: CodingMilestoneStatus,
    isBackfill: boolean,
  ) {
    setBusyMilestoneId(milestone.id);
    try {
      const res = await fetch('/api/coding/roadmap', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: milestone.id,
          status: nextStatus,
          isBackfill,
        }),
      });

      if (res.status === 401) {
        handleUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | PatchCodingRoadmapResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error ? data.error : '更新节点状态失败',
        );
        return;
      }

      const nextList = milestones.map((item) =>
        item.id === data.milestone.id ? data.milestone : item,
      );
      setMilestones(nextList);
      setSummary(computeRoadmapSummary(nextList));

      if (nextStatus === 'done') {
        if (data.xp_earned && data.xp_earned > 0) {
          const prefix = data.is_backfill ? '历史补勾通关' : '恭喜通关';
          onToast(
            data.grand_slam_triggered
              ? `${prefix}「${data.milestone.title}」并触发今日全满贯！`
              : `${prefix}「${data.milestone.title}」`,
            data.xp_earned,
          );
          void onRefresh();
          if (data.milestone.key_takeaway) {
            void fetchRoadmapData();
          }
        } else {
          onToast(`已重新点亮「${data.milestone.title}」（该节点已领过首次通关 XP）`);
        }
      } else if (nextStatus === 'in_progress') {
        onToast(`已将「${data.milestone.title}」标记为进行中`);
      } else {
        onToast(`已将「${data.milestone.title}」重置为未开始`);
      }
    } catch {
      onToast('网络异常，未能更新里程碑状态');
    } finally {
      setBusyMilestoneId(null);
    }
  }

  async function handleUpdateMilestone(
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
  ): Promise<boolean> {
    setBusyMilestoneId(id);
    try {
      const res = await fetch('/api/coding/roadmap', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...patch }),
      });

      if (res.status === 401) {
        handleUnauthorized();
        return false;
      }

      const data = (await res.json().catch(() => null)) as
        | PatchCodingRoadmapResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error ? data.error : '保存里程碑修改失败',
        );
        return false;
      }

      const nextList = milestones.map((item) =>
        item.id === data.milestone.id ? data.milestone : item,
      );
      setMilestones(nextList);
      setSummary(computeRoadmapSummary(nextList));

      if (data.xp_earned && data.xp_earned > 0) {
        onToast(`已保存并点亮「${data.milestone.title}」`, data.xp_earned);
        void onRefresh();
        void fetchRoadmapData();
      } else {
        onToast(`已保存节点「${data.milestone.title}」`);
      }

      return true;
    } catch {
      onToast('网络异常，未能保存修改');
      return false;
    } finally {
      setBusyMilestoneId(null);
    }
  }

  async function handleReorderMilestones(
    pairs: Array<{ id: string; sort_order: number }>,
  ) {
    const firstId = pairs[0]?.id ?? null;
    setBusyMilestoneId(firstId);
    try {
      const res = await fetch('/api/coding/roadmap', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reorder: pairs }),
      });

      if (res.status === 401) {
        handleUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | { ok: true; milestones: CodingMilestone[] }
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error ? data.error : '调整顺序失败',
        );
        return;
      }

      setMilestones(data.milestones);
      setSummary(computeRoadmapSummary(data.milestones));
      onToast('已更新路线图节点顺序');
    } catch {
      onToast('网络异常，调整顺序失败');
    } finally {
      setBusyMilestoneId(null);
    }
  }

  async function handleDeleteMilestone(id: string) {
    setBusyMilestoneId(id);
    try {
      const res = await fetch(`/api/coding/roadmap?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });

      if (res.status === 401) {
        handleUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | DeleteCodingMilestoneResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error ? data.error : '删除里程碑失败',
        );
        return;
      }

      const nextList = milestones.filter((item) => item.id !== id);
      setMilestones(nextList);
      setSummary(computeRoadmapSummary(nextList));
      onToast('已删除里程碑节点');
    } catch {
      onToast('网络异常，删除节点失败');
    } finally {
      setBusyMilestoneId(null);
    }
  }

  async function handleImportComplete(res: HistoricalImportResponse) {
    if (res.importedCount > 0) {
      const roadmapHint =
        res.roadmap_synced_count > 0
          ? `，并同步点亮 ${res.roadmap_synced_count} 个路线图节点`
          : '';
      onToast(
        `成功补录 ${res.importedCount} 条历史编程课程${roadmapHint}`,
        res.xp_earned > 0 ? res.xp_earned : undefined,
      );
    } else if (res.failedCount > 0) {
      onToast(`本次同步未成功入库（失败 ${res.failedCount} 条），请查看详情`);
    }

    await Promise.all([fetchRoadmapData(), onRefresh()]);
  }

  const clampedPct = Math.max(0, Math.min(100, summary.completion_percent));
  const isAllCleared = summary.total > 0 && summary.done === summary.total;

  const activeMilestone = useMemo(
    () => milestones.find((m) => m.status === 'in_progress') ?? null,
    [milestones],
  );
  const nextTodoMilestone = useMemo(
    () => milestones.find((m) => m.status === 'todo') ?? null,
    [milestones],
  );

  return (
    <section className="min-w-0 space-y-6">
      {/* ================================================================== */}
      {/* 1. OPEN EDITORIAL HEADER + LINEAR 3-STEP WORKFLOW BAR              */}
      {/* ================================================================== */}
      <div className="border-b border-white/[0.08] pb-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-[#a78bfa]"
                aria-hidden="true"
              />
              <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[#f2f3f5]">
                硬核编程
              </h1>
              {isAllCleared && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#34d399]/14 px-2 py-0.5 text-[11px] font-medium text-[#6ee7b7]">
                  <Crown className="h-3 w-3" />
                  全部通关
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[#9aa0ad]">
              按三步闭环推进实战课题：选课题、深专注、通关沉淀进踩坑库
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5 font-mono text-xs font-medium tabular-nums text-[#9aa0ad]">
              今日{' '}
              <span className="font-semibold text-[#f2f3f5]">
                {progress?.focused_minutes ?? 0}
              </span>
              /{progress?.target_minutes ?? 60}m
            </span>

            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              title="将过往 Gemini 编程聊天批量提取并同步到知识库与路线图"
              className="btn-tertiary inline-flex h-10 items-center gap-1.5 px-2.5 text-xs font-medium transition sm:h-8"
            >
              <History className="h-3.5 w-3.5" />
              <span>导入历史课程</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void Promise.all([fetchRoadmapData(), onRefresh()]);
                onToast('已刷新编程工作台数据');
              }}
              aria-label="刷新编程工作台"
              title="刷新编程工作台数据"
              className="btn-tertiary inline-flex h-10 items-center gap-1.5 px-2.5 text-xs font-medium transition sm:h-8"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  initialLoading || museumLoading ? 'animate-spin' : ''
                }`}
              />
              <span className="hidden sm:inline">刷新</span>
            </button>
          </div>
        </div>

        {/* Roadmap Progress Readout (Only shown when milestones exist — no repeated 0/0 noise) */}
        {summary.total > 0 && (
          <div className="mt-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <span className="text-xl font-semibold tracking-tight tabular-nums text-[#f2f3f5]">
                  {summary.done}
                  <span className="text-xs font-normal text-[#8e95a2]">
                    {' '}
                    / {summary.total} 课已通关
                  </span>
                </span>
                <span className="font-mono text-xs font-semibold tabular-nums text-[#e5b15c]">
                  {clampedPct}%
                </span>
                {summary.in_progress > 0 && (
                  <span className="text-xs text-[#9aa0ad]">
                    · {summary.in_progress} 课进行中
                  </span>
                )}
              </div>

              {totalCardsCount > 0 && (
                <span className="font-mono text-xs tabular-nums text-[#8e95a2]">
                  踩坑库 {totalCardsCount} 张
                </span>
              )}
            </div>

            <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-white/[0.07]">
              <div
                className="progress-fill h-full rounded-full transition-all duration-500 ease-out"
                style={{ width: `${clampedPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Linear-Style Horizontal 3-Step Workflow Bar */}
        <div
          aria-label="编程三步实战流程"
          className="surface-glass mt-5 grid grid-cols-1 divide-y divide-white/[0.07] overflow-hidden rounded-2xl lg:grid-cols-3 lg:divide-x lg:divide-y-0"
        >
          {/* Step 1: 选课题 */}
          <div className="flex flex-col justify-between gap-3 p-4">
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#f2f3f5]">
                  <span className="flex h-5 w-5 items-center justify-center rounded-md bg-white/[0.08] font-mono text-[11px] font-semibold text-[#e5b15c]">
                    1
                  </span>
                  <span>选课题</span>
                </span>
                <ArrowRight className="hidden h-3.5 w-3.5 text-[#8e95a2] lg:block" />
              </div>
              <p className="mt-2 truncate text-xs text-[#9aa0ad]">
                {activeMilestone ? (
                  <>
                    当前进行：
                    <span className="font-medium text-[#f2f3f5]">
                      {activeMilestone.title}
                    </span>
                  </>
                ) : nextTodoMilestone ? (
                  <>
                    下一课题：
                    <span className="font-medium text-[#e6e8ec]">
                      {nextTodoMilestone.title}
                    </span>
                  </>
                ) : (
                  '先添加一个实战课题，或从路线图挑选目标'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!activeMilestone && nextTodoMilestone && (
                <button
                  type="button"
                  disabled={busyMilestoneId === nextTodoMilestone.id}
                  onClick={() =>
                    void handleChangeStatus(nextTodoMilestone, 'in_progress', false)
                  }
                  className="btn-secondary inline-flex h-10 items-center gap-1.5 px-3 text-xs font-medium transition active:scale-[0.98] sm:h-8"
                >
                  <Play className="h-3 w-3 text-[#e5b15c]" />
                  <span>开始下一课</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setCreateModalOpen(true)}
                className="btn-secondary inline-flex h-10 items-center gap-1.5 px-3 text-xs font-medium transition active:scale-[0.98] sm:h-8"
              >
                <Plus className="h-3.5 w-3.5 text-[#9aa0ad]" />
                <span>新增课题</span>
              </button>
            </div>
          </div>

          {/* Step 2: 开始专注 / 导师提示词 (Contains THE ONE Primary CTA in Viewport Header) */}
          <div className="flex flex-col justify-between gap-3 p-4">
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#f2f3f5]">
                  <span className="flex h-5 w-5 items-center justify-center rounded-md bg-white/[0.08] font-mono text-[11px] font-semibold text-[#e5b15c]">
                    2
                  </span>
                  <span>开始专注 / 导师提示词</span>
                </span>
                <ArrowRight className="hidden h-3.5 w-3.5 text-[#8e95a2] lg:block" />
              </div>
              <p className="mt-2 truncate text-xs text-[#9aa0ad]">
                45 分钟无打扰实战，搭配严厉导师提示词防偷懒
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onStartFocus('coding', 45)}
                className="btn-primary inline-flex h-10 items-center justify-center gap-1.5 px-3.5 text-xs font-semibold transition active:scale-[0.98] sm:h-8"
              >
                <Play className="h-3 w-3 shrink-0 fill-current" />
                <span>开始 45m 专注</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyStrictMentorPrompt()}
                title="复制编程强制输出拷问提示词（脱稿复述 + 踩坑 + 架构追问）粘贴到 Gemini"
                className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition active:scale-[0.98] sm:h-8 ${
                  copiedMentorPrompt
                    ? 'border border-[#34d399]/40 bg-[#34d399]/14 text-[#6ee7b7]'
                    : 'border border-[#d99b43]/40 bg-[#d99b43]/14 text-[#f7dca8] hover:bg-[#d99b43]/22'
                }`}
              >
                {copiedMentorPrompt ? (
                  <Check className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#e5b15c]" />
                )}
                <span>
                  {copiedMentorPrompt
                    ? '已复制拷问提示词'
                    : '复制 Gemini 拷问提示词'}
                </span>
              </button>
            </div>
          </div>

          {/* Step 3: 标记通关 & 结账入库 */}
          <div className="flex flex-col justify-between gap-3 p-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#f2f3f5]">
                <span className="flex h-5 w-5 items-center justify-center rounded-md bg-white/[0.08] font-mono text-[11px] font-semibold text-[#e5b15c]">
                  3
                </span>
                <span>标记通关 &amp; 结账入库</span>
              </div>
              <p className="mt-2 truncate text-xs text-[#9aa0ad]">
                点亮课题拿 +40 XP，并将踩坑复盘结账沉淀进知识库
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeMilestone && (
                <button
                  type="button"
                  disabled={busyMilestoneId === activeMilestone.id}
                  onClick={() =>
                    void handleChangeStatus(activeMilestone, 'done', false)
                  }
                  className="btn-secondary inline-flex h-10 items-center gap-1.5 border-[#d99b43]/35 bg-[#d99b43]/12 px-3 text-xs font-medium text-[#f7dca8] transition hover:bg-[#d99b43]/20 active:scale-[0.98] sm:h-8"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#e5b15c]" />
                  <span>标记通关</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenCheckout('coding')}
                title="粘贴 Gemini 结账 JSON，一键同步 Notion · Sheets · Docs"
                className="btn-secondary inline-flex h-10 items-center justify-center gap-1.5 px-3 text-xs font-medium transition active:scale-[0.98] sm:h-8"
              >
                <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-[#9aa0ad]" />
                <span>粘贴 JSON 入库并同步</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Fetch Error Banner */}
      {fetchError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#f87171]/25 bg-[#f87171]/10 px-4 py-3 text-xs text-[#fca5a5]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchRoadmapData()}
            className="rounded-lg bg-[#f87171]/20 px-2.5 py-1 text-[11px] font-medium text-white transition hover:bg-[#f87171]/30"
          >
            重试加载
          </button>
        </div>
      )}

      {/* Compact Section View Filter Pills — Only shows counts when > 0 */}
      {(summary.total > 0 || totalCardsCount > 0) && (
        <div className="min-w-0">
          <div className="grid w-full grid-cols-3 items-center gap-1 rounded-lg border border-white/[0.08] bg-[#141518] p-1 sm:inline-flex sm:w-auto">
            {(
              [
                {
                  key: 'all',
                  mobileLabel: '全景',
                  desktopLabel: '全景视图',
                  icon: Layers,
                },
                {
                  key: 'roadmap',
                  mobileLabel:
                    summary.total > 0
                      ? `路线图 ${summary.done}/${summary.total}`
                      : '路线图',
                  desktopLabel:
                    summary.total > 0
                      ? `通关路线图 · ${summary.done}/${summary.total}`
                      : '通关路线图',
                  icon: Code2,
                },
                {
                  key: 'museum',
                  mobileLabel:
                    totalCardsCount > 0 ? `踩坑 ${totalCardsCount}` : '踩坑库',
                  desktopLabel:
                    totalCardsCount > 0
                      ? `踩坑博物馆 · ${totalCardsCount}`
                      : '踩坑博物馆',
                  icon: TerminalSquare,
                },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = sectionView === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setSectionView(item.key)}
                  className={`inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2 text-xs font-medium tabular-nums transition sm:h-8 sm:px-3 ${
                    active
                      ? 'bg-white/[0.09] text-[#f2f3f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                      : 'text-[#9aa0ad] hover:text-[#f2f3f5]'
                  }`}
                >
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      active ? 'text-[#e5b15c]' : 'text-[#8e95a2]'
                    }`}
                  />
                  <span className="truncate sm:hidden">{item.mobileLabel}</span>
                  <span className="hidden sm:inline">{item.desktopLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* 2. 可视化通关路线图                                                  */}
      {/* ================================================================== */}
      {(sectionView === 'all' || sectionView === 'roadmap') && (
        <RoadmapTimeline
          milestones={milestones}
          loading={initialLoading}
          warning={warning}
          busyMilestoneId={busyMilestoneId}
          onChangeStatus={handleChangeStatus}
          onUpdateMilestone={handleUpdateMilestone}
          onReorderMilestones={handleReorderMilestones}
          onDeleteMilestone={handleDeleteMilestone}
          onOpenHistoryImport={() => setImportModalOpen(true)}
          onOpenCreateModal={() => setCreateModalOpen(true)}
        />
      )}

      {/* ================================================================== */}
      {/* 3. 我的代码踩坑博物馆                                                */}
      {/* ================================================================== */}
      {(sectionView === 'all' || sectionView === 'museum') && (
        <PitfallMuseum
          cards={knowledgeCards}
          totalCardsCount={totalCardsCount}
          availableTags={availableTags}
          searchQuery={searchQuery}
          selectedTag={selectedTag}
          loading={initialLoading || museumLoading}
          onSearchQueryChange={(val) => {
            setSearchQuery(val);
            if (hasLoadedOnceRef.current && val.trim() !== debouncedQuery) {
              setMuseumLoading(true);
            }
          }}
          onSelectTag={(tag) => {
            setSelectedTag(tag);
            if (hasLoadedOnceRef.current && tag !== selectedTag) {
              setMuseumLoading(true);
            }
          }}
          onOpenHistoryImport={() => setImportModalOpen(true)}
          onOpenCheckout={() => onOpenCheckout('coding')}
          onToast={(msg) => onToast(msg)}
        />
      )}

      {/* ================================================================== */}
      {/* 4. Modals                                                          */}
      {/* ================================================================== */}
      {importModalOpen && (
        <HistoryImportModal
          open={importModalOpen}
          onClose={() => setImportModalOpen(false)}
          onImportComplete={handleImportComplete}
          onUnauthorized={handleUnauthorized}
          onToast={onToast}
        />
      )}

      {createModalOpen && (
        <MilestoneFormModal
          open={createModalOpen}
          existingPhases={existingPhases}
          onClose={() => setCreateModalOpen(false)}
          onCreate={handleCreateMilestone}
        />
      )}
    </section>
  );
}
