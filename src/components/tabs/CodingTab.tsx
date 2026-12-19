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
    <section className="min-w-0 space-y-6">
      {/* ================================================================== */}
      {/* 1. OPEN EDITORIAL HEADER (NO BOX WRAPPER)                          */}
      {/* ================================================================== */}
      <div className="border-b border-white/[0.06] pb-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-[#818cf8]"
                aria-hidden="true"
              />
              <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[#f7f8fb]">
                硬核编程
              </h1>
              {isAllCleared && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#5e72eb]/16 px-2 py-0.5 text-[11px] font-medium text-[#a5b4fc]">
                  <Crown className="h-3 w-3" />
                  全部通关
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[#7b859a]">
              可视化通关路线图 · 历史课程批量补录 · 代码踩坑博物馆随时秒查
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-lg border border-white/[0.06] bg-white/[0.03] px-2.5 py-1.5 font-mono text-xs font-medium tabular-nums text-[#8e97aa]">
              今日{' '}
              <span className="font-semibold text-[#f7f8fb]">
                {progress?.focused_minutes ?? 0}
              </span>{' '}
              / {progress?.target_minutes ?? 60}m
            </span>
            <button
              type="button"
              onClick={() => {
                void Promise.all([fetchRoadmapData(), onRefresh()]);
                onToast('已刷新编程工作台数据');
              }}
              aria-label="刷新编程工作台"
              title="刷新数据"
              className="btn-secondary flex h-10 w-10 items-center justify-center rounded-lg transition sm:h-8 sm:w-8"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  initialLoading || museumLoading ? 'animate-spin' : ''
                }`}
              />
            </button>
          </div>
        </div>

        {/* Open Roadmap Progress Readout */}
        <div className="mt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <span className="text-2xl font-semibold tracking-tight tabular-nums text-[#f7f8fb]">
                {summary.done}
                <span className="text-sm font-normal text-[#646e82]">
                  {' '}
                  / {summary.total} 课
                </span>
              </span>
              <span className="font-mono text-xs font-semibold tabular-nums text-[#8ba0ff]">
                {clampedPct}%
              </span>
              {summary.in_progress > 0 && (
                <span className="text-xs text-[#8e97aa]">
                  · {summary.in_progress} 课进行中
                </span>
              )}
            </div>

            <span className="font-mono text-xs tabular-nums text-[#646e82]">
              踩坑知识库 {totalCardsCount} 张
            </span>
          </div>

          <div className="mt-2.5 h-[3px] w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className="progress-fill h-full rounded-full transition-all duration-500 ease-out"
              style={{ width: `${clampedPct}%` }}
            />
          </div>
        </div>

        {/* Primary Quick Action Buttons */}
        <div className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={() => onStartFocus('coding', 45)}
            className="btn-primary inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition active:scale-[0.98] sm:h-9"
          >
            <Play className="h-3.5 w-3.5 shrink-0 fill-current" />
            <span className="truncate">开始 45m 编码专注</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyStrictMentorPrompt()}
            className={`inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition active:scale-[0.98] sm:h-9 ${
              copiedMentorPrompt
                ? 'border border-[#6e85ff]/40 bg-[#5e72eb]/16 text-[#c7d2fe]'
                : 'btn-secondary'
            }`}
          >
            {copiedMentorPrompt ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-[#8ba0ff]" />
            ) : (
              <Copy className="h-3.5 w-3.5 shrink-0 text-[#8e97aa]" />
            )}
            <span className="truncate">
              {copiedMentorPrompt ? '已复制导师提示词' : '复制严厉导师提示词'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setImportModalOpen(true)}
            className="btn-secondary inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition active:scale-[0.98] sm:h-9"
          >
            <History className="h-3.5 w-3.5 shrink-0 text-[#8e97aa]" />
            <span className="truncate">批量补录历史课程</span>
          </button>

          <button
            type="button"
            onClick={() => setCreateModalOpen(true)}
            className="btn-secondary inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition active:scale-[0.98] sm:h-9"
          >
            <Plus className="h-3.5 w-3.5 shrink-0 text-[#8ba0ff]" />
            <span className="truncate">新增里程碑</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenCheckout('coding')}
            className="btn-secondary col-span-2 inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-medium text-[#9aa3b5] transition sm:col-span-1 sm:h-9"
          >
            <ReceiptText className="h-3.5 w-3.5 shrink-0 text-[#7b859a]" />
            <span>单课结账入库</span>
          </button>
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

      {/* Compact Section View Filter Pills — Equal 3-Col Fit on 375px Mobile */}
      <div className="min-w-0">
        <div className="grid w-full grid-cols-3 items-center gap-1 rounded-lg border border-white/[0.07] bg-white/[0.025] p-1 sm:inline-flex sm:w-auto">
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
                mobileLabel: `路线图 ${summary.done}/${summary.total}`,
                desktopLabel: `通关路线图 · ${summary.done}/${summary.total}`,
                icon: Code2,
              },
              {
                key: 'museum',
                mobileLabel: `踩坑 ${totalCardsCount}`,
                desktopLabel: `踩坑博物馆 · ${totalCardsCount}`,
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
                    ? 'bg-white/[0.09] text-[#f7f8fb] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                    : 'text-[#8e97aa] hover:text-[#e2e6f0]'
                }`}
              >
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    active ? 'text-[#8ba0ff]' : 'text-[#646e82]'
                  }`}
                />
                <span className="truncate sm:hidden">{item.mobileLabel}</span>
                <span className="hidden sm:inline">{item.desktopLabel}</span>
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
