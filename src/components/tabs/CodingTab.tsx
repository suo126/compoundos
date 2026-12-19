'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Crown,
  History,
  Layers,
  Play,
  Plus,
  ReceiptText,
  RefreshCw,
  TerminalSquare,
} from 'lucide-react';
import { buildPrompt } from '@/lib/prompts';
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
    const ok = await copyTextToClipboard(buildPrompt('coding'));
    if (ok) {
      setCopiedMentorPrompt(true);
      onToast('已复制「严厉编程导师」提示词，直接粘贴到 Gemini 开练！');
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

  return (
    <section className="min-w-0 space-y-4 lg:space-y-5">
      {/* ================================================================== */}
      {/* 1. 顶部通关状态栏（总进度条 + 快捷作战按钮）                         */}
      {/* ================================================================== */}
      <div className="surface-card min-w-0 rounded-2xl border border-violet-500/25 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-500/35 bg-violet-500/15 text-violet-300">
              <Code2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-semibold text-zinc-100 sm:text-lg">
                  硬核编程工作台
                </h1>
                {isAllCleared && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    <Crown className="h-3 w-3" />
                    全部通关
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                可视化通关路线图 + 历史旧聊天一键补录 + 代码踩坑博物馆随时秒查
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-violet-300">
              今日 {progress?.focused_minutes ?? 0} / {progress?.target_minutes ?? 60}m
            </span>
            <button
              type="button"
              onClick={() => {
                void Promise.all([fetchRoadmapData(), onRefresh()]);
                onToast('已刷新编程工作台数据');
              }}
              aria-label="刷新编程工作台"
              title="刷新数据"
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-950 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  initialLoading || museumLoading ? 'animate-spin' : ''
                }`}
              />
            </button>
          </div>
        </div>

        {/* Prominent Overall Roadmap Progress Bar */}
        <div className="mt-4 rounded-xl border border-zinc-800/85 bg-zinc-950/75 p-3.5 sm:p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold tabular-nums text-zinc-100 sm:text-base">
                已通关 {summary.done} / {summary.total} 课 · {clampedPct}%
              </span>
              {summary.in_progress > 0 && (
                <span className="rounded-full border border-violet-500/30 bg-violet-500/12 px-2 py-0.5 font-mono text-[10px] font-medium text-violet-300">
                  {summary.in_progress} 课进行中
                </span>
              )}
            </div>

            <span className="font-mono text-[11px] tabular-nums text-zinc-400">
              踩坑知识库 {totalCardsCount} 张
            </span>
          </div>

          <div
            className={`relative mt-2.5 h-3 w-full overflow-hidden rounded-full border bg-zinc-900 ${
              isAllCleared
                ? 'border-emerald-400/50 shadow-[0_0_20px_rgba(16,185,129,0.28)]'
                : 'border-zinc-800'
            }`}
          >
            <div
              className={`relative h-full rounded-full transition-all duration-700 ease-out ${
                isAllCleared
                  ? 'progress-shimmer bg-gradient-to-r from-emerald-500 via-teal-300 to-emerald-400'
                  : 'bg-gradient-to-r from-violet-500 via-fuchsia-400 to-emerald-400'
              }`}
              style={{ width: `${clampedPct}%` }}
            />
          </div>
        </div>

        {/* Primary Quick Action Buttons */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={() => onStartFocus('coding', 45)}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-violet-500 px-3.5 text-xs font-semibold text-zinc-950 shadow-[0_6px_18px_-6px_rgba(139,92,246,0.55)] transition hover:bg-violet-400 active:scale-[0.98]"
          >
            <Play className="h-3.5 w-3.5 shrink-0 fill-zinc-950" />
            <span className="truncate">开始 45m 编码专注</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyStrictMentorPrompt()}
            className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition active:scale-[0.98] ${
              copiedMentorPrompt
                ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200'
                : 'border-zinc-700 bg-zinc-900 text-zinc-100 hover:border-violet-500/40 hover:bg-zinc-800'
            }`}
          >
            {copiedMentorPrompt ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5 shrink-0 text-violet-400" />
            )}
            <span className="truncate">
              {copiedMentorPrompt ? '已复制导师提示词' : '复制严厉导师提示词'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/12 px-3.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20 active:scale-[0.98]"
          >
            <History className="h-3.5 w-3.5 shrink-0 text-amber-300" />
            <span className="truncate">批量补录历史课程</span>
          </button>

          <button
            type="button"
            onClick={() => setCreateModalOpen(true)}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/12 px-3.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20 active:scale-[0.98]"
          >
            <Plus className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
            <span className="truncate">新增里程碑</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenCheckout('coding')}
            className="col-span-2 inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100 sm:col-span-1"
          >
            <ReceiptText className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>单课结账入库</span>
          </button>
        </div>
      </div>

      {/* Fetch Error Banner */}
      {fetchError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{fetchError}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchRoadmapData()}
            className="rounded-lg border border-rose-400/35 bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-100 hover:bg-rose-500/25"
          >
            重试加载
          </button>
        </div>
      )}

      {/* Compact Section View Filter Pills */}
      <div className="min-w-0 overflow-x-auto pb-0.5">
        <div className="inline-flex w-max items-center gap-1 rounded-xl border border-zinc-800/90 bg-zinc-950/90 p-1">
          {(
            [
              { key: 'all', label: '全景视图', icon: Layers },
              {
                key: 'roadmap',
                label: `通关路线图 (${summary.done}/${summary.total})`,
                icon: Code2,
              },
              {
                key: 'museum',
                label: `踩坑博物馆 (${totalCardsCount})`,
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
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition ${
                  active
                    ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5 text-violet-400" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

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
