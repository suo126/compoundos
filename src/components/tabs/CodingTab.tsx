'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardPaste,
  Code2,
  Crown,
  History,
  Layers,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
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
import { PillarEmblemSvg } from '@/components/TactileIcons';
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

  async function handleCycleStatus(
    milestone: CodingMilestone,
    isBackfill: boolean,
  ) {
    const nextStatus: CodingMilestoneStatus =
      milestone.status === 'done'
        ? 'todo'
        : milestone.status === 'in_progress'
          ? 'done'
          : isBackfill
            ? 'done'
            : 'in_progress';
    await handleChangeStatus(
      milestone,
      nextStatus,
      nextStatus === 'done' && isBackfill,
    );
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

  const focusedMinutes = progress?.focused_minutes ?? 0;
  const targetMinutes = progress?.target_minutes ?? 60;
  const isAllCleared = summary.total > 0 && summary.done === summary.total;

  return (
    <section className="min-w-0 space-y-5">
      {/* ================================================================== */}
      {/* 1. STUDIO DELTA JOYFUL COMMAND HEADER                              */}
      {/* ================================================================== */}
      <header className="space-y-3 border-b border-white/[0.08] pb-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Left: Emblem + Title + Mint Progress Pill */}
          <div className="flex min-w-0 flex-wrap items-center gap-2.5 sm:gap-3">
            <PillarEmblemSvg pillar="coding" className="h-10 w-10" />
            <h1 className="text-xl font-extrabold tracking-[-0.025em] text-[#f7f8fc] sm:text-2xl">
              硬核编程
            </h1>

            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2dd4a8]/30 bg-[#2dd4a8]/12 px-2.5 py-1 text-xs font-bold tabular-nums text-[#82f0d0]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#2dd4a8]" />
              <span>
                {summary.total > 0 ? (
                  <>
                    <strong className="font-extrabold text-white">
                      {summary.done}/{summary.total}
                    </strong>{' '}
                    通关 · 今日 {focusedMinutes}/{targetMinutes}m
                  </>
                ) : (
                  <>
                    今日{' '}
                    <strong className="font-extrabold text-white">
                      {focusedMinutes}
                    </strong>
                    /{targetMinutes}m
                  </>
                )}
              </span>
            </span>

            {isAllCleared && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#ffb627]/35 bg-[#ffb627]/15 px-2.5 py-1 text-[11px] font-extrabold text-[#ffd170]">
                <Crown className="h-3 w-3" />
                <span>全部通关</span>
              </span>
            )}
          </div>

          {/* Right: Tactile Action Keycaps */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onStartFocus('coding', 45)}
              className="btn-primary inline-flex min-h-[40px] items-center justify-center gap-1.5 px-3.5 text-xs tabular-nums sm:min-h-0 sm:h-9"
            >
              <Play className="h-3 w-3 shrink-0 fill-current" />
              <span>45m 冲刺</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyStrictMentorPrompt()}
              title="复制编程强制输出拷问提示词（脱稿复述 + 踩坑 + 架构追问）粘贴到 Gemini"
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-9 ${
                copiedMentorPrompt ? 'btn-mint' : 'btn-secondary'
              }`}
            >
              {copiedMentorPrompt ? (
                <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.8]" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#4da6ff]" />
              )}
              <span>{copiedMentorPrompt ? '已复制拷问词' : 'Gemini 拷问'}</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenCheckout('coding')}
              title="粘贴 Gemini 结账 JSON，一键同步 Notion · Sheets · Docs"
              className="btn-secondary inline-flex min-h-[40px] items-center justify-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-9"
            >
              <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
              <span>粘贴入库</span>
            </button>

            <button
              type="button"
              onClick={() => setCreateModalOpen(true)}
              className="btn-secondary inline-flex min-h-[40px] items-center justify-center gap-1 px-3 text-xs sm:min-h-0 sm:h-9"
            >
              <Plus className="h-3.5 w-3.5 shrink-0 text-[#2dd4a8]" />
              <span>新增课题</span>
            </button>

            <button
              type="button"
              onClick={() => setImportModalOpen(true)}
              title="将过往 Gemini 编程聊天批量提取并同步到知识库与路线图"
              className="btn-secondary inline-flex min-h-[40px] items-center justify-center gap-1.5 px-2.5 text-xs sm:min-h-0 sm:h-9"
            >
              <History className="h-3.5 w-3.5 shrink-0 text-[#aeb6cc]" />
              <span>导入历史</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void Promise.all([fetchRoadmapData(), onRefresh()]);
                onToast('已刷新编程工作台数据');
              }}
              aria-label="刷新编程工作台"
              title="刷新编程工作台数据"
              className="btn-tertiary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 px-2.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-9"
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
      </header>

      {/* Fetch Error Banner */}
      {fetchError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#ff5c5c]/32 bg-[#ff5c5c]/10 px-4 py-3 text-xs text-[#ff9494]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchRoadmapData()}
            className="btn-secondary min-h-[40px] px-3 text-xs sm:min-h-0 sm:h-8"
          >
            重试加载
          </button>
        </div>
      )}

      {/* Clean Tactile Segmented View Switcher (Equal 3-col on mobile, zero 375px clipping) */}
      <div className="min-w-0">
        <div
          role="tablist"
          aria-label="编程工作台视图切换"
          className="tactile-well grid w-full grid-cols-3 items-center gap-1 rounded-xl p-1 sm:inline-flex sm:w-auto sm:rounded-full"
        >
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
                mobileLabel: '通关路线图',
                desktopLabel:
                  summary.total > 0
                    ? `通关路线图 · ${summary.done}/${summary.total}`
                    : '通关路线图',
                icon: Code2,
              },
              {
                key: 'museum',
                mobileLabel: '踩坑图鉴',
                desktopLabel:
                  totalCardsCount > 0
                    ? `踩坑图鉴 · ${totalCardsCount}`
                    : '踩坑图鉴',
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
                role="tab"
                aria-selected={active}
                onClick={() => setSectionView(item.key)}
                className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-1.5 text-[11.5px] font-bold tabular-nums transition sm:min-h-0 sm:h-8 sm:rounded-full sm:px-3.5 sm:text-xs ${
                  active
                    ? 'border border-white/[0.14] border-b-2 border-b-black/50 bg-gradient-to-b from-[#2e344e] to-[#24293f] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                    : 'border border-transparent text-[#aeb6cc] hover:text-[#f7f8fc]'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    active ? 'text-[#2dd4a8]' : 'text-[#98a2be]'
                  }`}
                />
                <span className="sm:hidden">{item.mobileLabel}</span>
                <span className="hidden sm:inline">{item.desktopLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ================================================================== */}
      {/* 2. BESPOKE SERPENTINE RPG QUEST PATH + STAGE LIST                  */}
      {/* ================================================================== */}
      {(sectionView === 'all' || sectionView === 'roadmap') && (
        <RoadmapTimeline
          milestones={milestones}
          loading={initialLoading}
          warning={warning}
          busyMilestoneId={busyMilestoneId}
          onCycleStatus={handleCycleStatus}
          onChangeStatus={handleChangeStatus}
          onUpdateMilestone={handleUpdateMilestone}
          onReorderMilestones={handleReorderMilestones}
          onDeleteMilestone={handleDeleteMilestone}
          onOpenHistoryImport={() => setImportModalOpen(true)}
          onOpenCreateModal={() => setCreateModalOpen(true)}
        />
      )}

      {/* ================================================================== */}
      {/* 3. BUG COLLECTOR GALLERY (踩坑图鉴)                                 */}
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
