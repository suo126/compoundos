'use client';

import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import dynamic from 'next/dynamic';
import { createIdempotencyKey } from '@/lib/idempotency';
import { emitMilestoneFeedback } from '@/lib/milestone-feedback';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Bug,
  Check,
  ChevronDown,
  ClipboardPaste,
  Code2,
  Compass,
  Crown,
  Flame,
  History,
  Loader2,
  NotebookPen,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  RotateCcw,
  Sparkles,
  TerminalSquare,
  Wrench,
  Zap,
} from 'lucide-react';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { MoreMenu, type MoreMenuItem } from '@/components/ui/MoreMenu';
import { ModalErrorBoundary } from '@/components/ModalErrorBoundary';
import { PageHeroBanner } from '@/components/page-chrome/PageHeroBanner';
import { PillarMetricStrip } from '@/components/page-chrome/PillarMetricStrip';
import { PastelBentoGrid } from '@/components/page-chrome/PastelBentoGrid';
import {
  V12_HERO_THEMES,
  V12_PAGE_BENTO_BLUEPRINTS,
  computeCodingRings,
} from '@/lib/page-registry';
import {
  API_CACHE_KEYS,
  fetchCachedJson,
  getCachedApiData,
  invalidateApiCache,
} from '@/lib/client-cache';
import { buildInterrogationPrompt } from '@/lib/prompts';
import { useWorkbenchPreferences } from '@/lib/preferences';
import { useCodingCompanionStore } from '@/lib/learning-loop-storage';
import { CODING_STUDY_MODES } from '@/lib/coding-companion';
import { useRememberedSubTab } from '@/lib/use-subtab';
import { computeCodingCompanionBadge } from '@/lib/pillar-badges';
import { CodingCompanionCard } from '@/components/coding/CodingCompanionCard';
import { PillarCueStrip } from '@/components/PillarCueStrip';
import { triggerParticleBurst } from '@/components/motion/MotionPrimitives';
import type {
  ApiErrorResponse,
  CheckoutResponse,
  CodingMilestone,
  CodingMilestoneStatus,
  CodingMilestonesSummary,
  CreateCodingMilestoneResponse,
  DeleteCodingMilestoneResponse,
  SyncStatus,
  TabCommonProps,
} from '@/types/compound';
import { SyncStatusBadges } from '@/components/SyncStatusBadges';
import { copyTextToClipboard, isValidHttpUrl } from '@/lib/ui-meta';
import { PitfallMuseum } from '@/components/coding/PitfallMuseum';
import { RoadmapTimeline } from '@/components/coding/RoadmapTimeline';
import {
  computeRoadmapSummary,
  matchesPitfallQuery,
  matchesPitfallTag,
  type CodingKnowledgeCard,
  type GetCodingRoadmapResponse,
  type HistoricalImportResponse,
  type PatchCodingRoadmapResponse,
  type TagCountItem,
} from '@/lib/coding-utils';

const HistoryImportModal = dynamic(
  () =>
    import('@/components/coding/HistoryImportModal').then(
      (m) => m.HistoryImportModal,
    ),
  { ssr: false },
);

const MilestoneFormModal = dynamic(
  () =>
    import('@/components/coding/MilestoneFormModal').then(
      (m) => m.MilestoneFormModal,
    ),
  { ssr: false },
);

type CodingQuickLogTypeId = 'bug' | 'feature' | 'refactor' | 'source';

const GEMINI_APP_URL = 'https://gemini.google.com/app';

const CODING_QUICK_LOG_TYPES: ReadonlyArray<{
  id: CodingQuickLogTypeId;
  label: string;
  tags: string[];
  icon: typeof Bug;
  activeClass: string;
  dotClass: string;
}> = [
  {
    id: 'bug',
    label: 'Bug 排雷',
    tags: ['报错排查', 'Bug 排雷'],
    icon: Bug,
    activeClass:
      'border-coral-accent/60 dark:border-b-[#841b24] bg-tint-coral text-coral-ink',
    dotClass: 'bg-coral-accent',
  },
  {
    id: 'feature',
    label: '新功能',
    tags: ['新功能'],
    icon: Rocket,
    activeClass:
      'border-mint-accent/60 dark:border-b-[#12785d] bg-tint-mint text-mint-ink',
    dotClass: 'bg-mint-accent',
  },
  {
    id: 'refactor',
    label: '重构优化',
    tags: ['重构优化'],
    icon: Wrench,
    activeClass:
      'border-sky-accent/60 dark:border-b-[#1c5ba1] bg-tint-sky text-sky-ink',
    dotClass: 'bg-sky-accent',
  },
  {
    id: 'source',
    label: '源码笔记',
    tags: ['源码笔记'],
    icon: BookOpen,
    activeClass:
      'border-violet-accent/60 dark:border-b-[#553da8] bg-tint-violet text-violet-ink',
    dotClass: 'bg-violet-accent',
  },
] as const;

const QUICK_MINUTES_OPTIONS = [
  { value: 0, label: '无' },
  { value: 15, label: '15m' },
  { value: 30, label: '30m' },
  { value: 45, label: '45m' },
] as const;

function detectTechTags(text: string): string[] {
  const tags: string[] = [];
  if (/(next\.?js|react|tailwind|css|html|vue|dom|前端|水合|组件|typescript|\bts\b)/i.test(text)) {
    tags.push('前端');
  }
  if (/(python|\bpy\b|pip|fastapi|django|flask|pandas|pydantic)/i.test(text)) {
    tags.push('Python');
  }
  if (/(\bjson\b|schema|zod|序列化|反序列化)/i.test(text)) {
    tags.push('JSON');
  }
  if (/(\bn8n\b|webhook|workflow)/i.test(text)) {
    tags.push('n8n');
  }
  if (/(sql|supabase|postgres|rls|数据库)/i.test(text)) {
    tags.push('SQL');
  }
  return tags;
}

const EMPTY_SUMMARY: CodingMilestonesSummary = {
  total: 0,
  done: 0,
  in_progress: 0,
  todo: 0,
  completion_percent: 0,
};

const TAG_HEAT_PALETTE = [
  {
    bar: 'bg-violet-accent',
    dot: 'bg-violet-accent',
    activeBorder: 'border-violet-accent/55 bg-violet-accent/16 text-violet-ink',
    text: 'text-violet-ink',
  },
  {
    bar: 'bg-sky-accent',
    dot: 'bg-sky-accent',
    activeBorder: 'border-sky-accent/55 bg-sky-accent/16 text-sky-ink',
    text: 'text-sky-ink',
  },
  {
    bar: 'bg-mint-accent',
    dot: 'bg-mint-accent',
    activeBorder: 'border-mint-accent/55 bg-mint-accent/16 text-mint-ink',
    text: 'text-mint-ink',
  },
  {
    bar: 'bg-amber-accent',
    dot: 'bg-amber-accent',
    activeBorder: 'border-amber-accent/55 bg-amber-accent/16 text-amber-ink',
    text: 'text-amber-ink',
  },
  {
    bar: 'bg-coral-accent',
    dot: 'bg-coral-accent',
    activeBorder: 'border-coral-accent/55 bg-coral-accent/16 text-coral-ink',
    text: 'text-coral-ink',
  },
  {
    bar: 'bg-sky-accent',
    dot: 'bg-sky-accent',
    activeBorder: 'border-sky-accent/55 bg-sky-accent/16 text-sky-ink',
    text: 'text-sky-ink',
  },
] as const;

export const CodingTab = memo(function CodingTab({
  dashboard,
  onRefresh,
  onStartFocus,
  onOpenCheckout,
  onOpenSettings,
  onToast,
}: TabCommonProps) {
  const prefs = useWorkbenchPreferences();
  const {
    companion,
    updateCompanion,
    addMicroNote,
    deleteMicroNote,
    clearNotesForTopic,
    setMilestoneSourceUrl,
  } = useCodingCompanionStore();
  const codingFocusMinutes = prefs.focus_defaults.coding;
  const hasCodingSiteUrl = isValidHttpUrl(prefs.coding_site_url);

  const progress = dashboard?.pillars.coding;

  const initialCached = getCachedApiData<GetCodingRoadmapResponse>(
    API_CACHE_KEYS.codingRoadmap,
  );

  const [milestones, setMilestones] = useState<CodingMilestone[]>(
    () => initialCached?.milestones ?? [],
  );
  const [summary, setSummary] = useState<CodingMilestonesSummary>(
    () => initialCached?.summary ?? EMPTY_SUMMARY,
  );
  const [knowledgeCards, setKnowledgeCards] = useState<CodingKnowledgeCard[]>(
    () => initialCached?.knowledge_cards ?? [],
  );
  const [totalCardsCount, setTotalCardsCount] = useState(
    () => initialCached?.total_cards_count ?? 0,
  );
  const [availableTags, setAvailableTags] = useState<TagCountItem[]>(
    () => initialCached?.available_tags ?? [],
  );
  const [warning, setWarning] = useState<string | null>(
    () => initialCached?.warning ?? null,
  );

  const [initialLoading, setInitialLoading] = useState(!initialCached);
  const [museumLoading, setMuseumLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [busyMilestoneId, setBusyMilestoneId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [selectedTag, setSelectedTag] = useState('');
  const [sectionView, setSectionView] = useRememberedSubTab('coding');

  const [copiedMentorPrompt, setCopiedMentorPrompt] = useState(false);
  const [copiedBossPrompt, setCopiedBossPrompt] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);

  // Inline 3-Second Pitfall / Progress Quick-Log state
  const [quickLogType, setQuickLogType] = useState<CodingQuickLogTypeId>('bug');
  const [quickLogText, setQuickLogText] = useState('');
  const [quickLogMinutes, setQuickLogMinutes] = useState<number>(0);
  const [submittingQuickLog, setSubmittingQuickLog] = useState(false);
  const [quickLogSyncStatus, setQuickLogSyncStatus] = useState<SyncStatus | null>(
    null,
  );
  const [directQuickLogOpen, setDirectQuickLogOpen] = useState(false);
  const [assistPanel, setAssistPanel] = useState<'breakdown' | 'debug' | null>(
    null,
  );
  const [assistFocusSeq, setAssistFocusSeq] = useState(0);
  const batchMilestoneLock = useSubmitLock();

  const hasLoadedOnceRef = useRef(Boolean(initialCached));
  const companionSectionRef = useRef<HTMLDivElement | null>(null);

  const handleUnauthorized = useCallback(() => {
    onToast('访问会话已失效，请重新输入 PIN 码解锁', undefined, 'error');
    void onRefresh();
  }, [onRefresh, onToast]);

  const fetchRoadmapData = useCallback(
    async (opts?: {
      silentStart?: boolean;
      force?: boolean;
    }) => {
      if (!opts?.silentStart) {
        if (hasLoadedOnceRef.current) {
          setMuseumLoading(true);
        } else {
          setInitialLoading(true);
        }
      }

      try {
        const res = await fetchCachedJson<
          GetCodingRoadmapResponse | ApiErrorResponse
        >(API_CACHE_KEYS.codingRoadmap, {
          staleMs: 45_000,
          force: opts?.force ?? true,
        });

        if (res.status === 401) {
          handleUnauthorized();
          return;
        }

        const data = res.data;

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
      } catch {
        setFetchError('无法连接到编程路线图服务，请稍后重试');
      } finally {
        setInitialLoading(false);
        setMuseumLoading(false);
      }
    },
    [handleUnauthorized],
  );

  useEffect(() => {
    let cancelled = false;

    async function syncRoadmap() {
      try {
        const res = await fetchCachedJson<
          GetCodingRoadmapResponse | ApiErrorResponse
        >(API_CACHE_KEYS.codingRoadmap, { staleMs: 45_000, force: false });

        if (cancelled) return;

        if (res.status === 401) {
          handleUnauthorized();
          setInitialLoading(false);
          setMuseumLoading(false);
          return;
        }

        const data = res.data;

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
      } catch {
        if (cancelled) return;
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
    };
  }, [handleUnauthorized]);

  // Instant 0ms client-side Pitfall filtering (zero redundant network roundtrips!)
  const filteredKnowledgeCards = useMemo(() => {
    const q = deferredSearchQuery.trim();
    if (!q && !selectedTag) return knowledgeCards;
    return knowledgeCards.filter(
      (card) => matchesPitfallTag(card, selectedTag) && matchesPitfallQuery(card, q),
    );
  }, [deferredSearchQuery, knowledgeCards, selectedTag]);

  const existingPhases = useMemo(
    () => Array.from(new Set(milestones.map((m) => m.phase).filter(Boolean))),
    [milestones],
  );

  const activeBoss = useMemo(
    () =>
      milestones.find((m) => m.status === 'in_progress') ??
      milestones.find((m) => m.status === 'todo') ??
      null,
    [milestones],
  );

  const phases = useMemo(() => {
    const map = new Map<
      string,
      { phase: string; done: number; inProgress: number; total: number }
    >();
    for (const m of milestones) {
      const phaseName = m.phase.trim() || '核心阶段';
      const existing = map.get(phaseName);
      if (existing) {
        existing.total += 1;
        if (m.status === 'done') existing.done += 1;
        if (m.status === 'in_progress') existing.inProgress += 1;
      } else {
        map.set(phaseName, {
          phase: phaseName,
          done: m.status === 'done' ? 1 : 0,
          inProgress: m.status === 'in_progress' ? 1 : 0,
          total: 1,
        });
      }
    }
    return Array.from(map.values()).map((item) => ({
      ...item,
      percent: item.total > 0 ? Math.round((item.done / item.total) * 100) : 0,
    }));
  }, [milestones]);

  const topTagStats = useMemo(() => {
    const top6 = availableTags.slice(0, 6);
    const totalTopCount = top6.reduce((acc, item) => acc + item.count, 0);
    const totalAllTagHits = availableTags.reduce((acc, item) => acc + item.count, 0);
    return {
      items: top6.map((item, idx) => ({
        ...item,
        barSharePercent:
          totalTopCount > 0
            ? Math.max(6, Math.round((item.count / totalTopCount) * 100))
            : 0,
        shareOfAllPercent:
          totalAllTagHits > 0
            ? Math.round((item.count / totalAllTagHits) * 100)
            : 0,
        palette: TAG_HEAT_PALETTE[idx % TAG_HEAT_PALETTE.length],
      })),
      totalAllTagHits,
    };
  }, [availableTags]);

  const handleSearchQueryChange = useCallback((val: string) => {
    setSearchQuery(val);
  }, []);

  const handleSelectTag = useCallback((tag: string) => {
    setSelectedTag(tag);
  }, []);

  const handleToggleTagChip = useCallback(
    (tag: string) => {
      const nextTag = selectedTag === tag ? '' : tag;
      handleSelectTag(nextTag);
    },
    [handleSelectTag, selectedTag],
  );

  async function handleCopyStrictMentorPrompt() {
    const currentTopic = activeBoss?.title;
    const ok = await copyTextToClipboard(
      buildInterrogationPrompt('coding', { topic: currentTopic }),
    );
    if (ok) {
      setCopiedMentorPrompt(true);
      onToast(
        currentTopic
          ? `已复制「${currentTopic}」拷问提示词，点右侧「去 Gemini」可直接粘贴对话`
          : '已复制编程复述与排雷拷问提示词，点右侧「去 Gemini」可直接粘贴对话',
      );
      window.setTimeout(() => setCopiedMentorPrompt(false), 6000);
    }
  }

  async function handleCopyBossPrompt(topic: string) {
    const ok = await copyTextToClipboard(
      buildInterrogationPrompt('coding', { topic }),
    );
    if (ok) {
      setCopiedBossPrompt(true);
      onToast(`已复制课题「${topic}」专属拷问提示词，可前往 Gemini 粘贴提问`);
      window.setTimeout(() => setCopiedBossPrompt(false), 6000);
    }
  }

  async function handleQuickLogSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submittingQuickLog) return;

    const cleanText = quickLogText.trim();
    if (!cleanText) {
      onToast('先写一句话记下今天修的坑、新模块或源码结论吧', undefined, 'info');
      return;
    }

    const typeMeta =
      CODING_QUICK_LOG_TYPES.find((item) => item.id === quickLogType) ??
      CODING_QUICK_LOG_TYPES[0];
    const shortHeadline =
      cleanText.length > 34 ? `${cleanText.slice(0, 34)}…` : cleanText;
    const title = `${typeMeta.label} · ${shortHeadline}`;
    const mergedTags = Array.from(
      new Set([...typeMeta.tags, ...detectTechTags(cleanText)]),
    );

    setSubmittingQuickLog(true);
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': createIdempotencyKey('coding-quick'),
        },
        body: JSON.stringify({
          mode: 'quick_loot',
          pillar: 'coding',
          title,
          loot_summary: cleanText,
          duration_minutes: quickLogMinutes > 0 ? quickLogMinutes : undefined,
          tags: mergedTags,
        }),
      });

      if (res.status === 401) {
        handleUnauthorized();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | CheckoutResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error
            ? data.error
            : '极速记录失败，请稍后重试',
          undefined,
          'error',
        );
        return;
      }

      setQuickLogText('');
      setQuickLogSyncStatus(data.sync_status);
      emitMilestoneFeedback(data);
      triggerParticleBurst(null, { count: 14, tone: 'mint' });
      invalidateApiCache([
        API_CACHE_KEYS.codingRoadmap,
        API_CACHE_KEYS.dashboard,
      ]);
      await Promise.all([
        fetchRoadmapData({ silentStart: true, force: true }),
        Promise.resolve(onRefresh()),
      ]);
      onToast(
        `已记入「${typeMeta.label}」并收入踩坑图鉴${quickLogMinutes > 0 ? ` · ${quickLogMinutes}m` : ''}`,
        data.xp_earned,
      );
    } catch {
      onToast('网络异常，未能提交编程极速记录', undefined, 'error');
    } finally {
      setSubmittingQuickLog(false);
    }
  }

  async function handleCreateMilestone(
    input: {
      phase: string;
      title: string;
      description: string | null;
      status: CodingMilestoneStatus;
      key_takeaway: string | null;
      notion_url: string | null;
      source_url?: string | null;
      isBackfill: boolean;
    },
    options?: { silent?: boolean },
  ): Promise<boolean> {
    try {
      const { source_url: milestoneSourceUrl, ...apiPayload } = input;
      const res = await fetch('/api/coding/roadmap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(apiPayload),
      });

      if (res.status === 401) {
        handleUnauthorized();
        return false;
      }

      const data = (await res.json().catch(() => null)) as
        | (CreateCodingMilestoneResponse & {
            xp_earned?: number;
            level?: number;
            grand_slam_triggered?: boolean;
            shield_consumed?: boolean;
            shield_remaining?: number;
            level_up?: boolean;
            previous_level?: number;
          })
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        if (!options?.silent) {
          onToast(
            data && !data.ok && data.error ? data.error : '新增里程碑失败，请重试',
            undefined,
            'error',
          );
        }
        return false;
      }

      if (milestoneSourceUrl) {
        setMilestoneSourceUrl(data.milestone.id, milestoneSourceUrl);
      }
      setMilestones((prev) => {
        const nextList = [...prev, data.milestone].sort(
          (a, b) => a.sort_order - b.sort_order,
        );
        setSummary(computeRoadmapSummary(nextList));
        return nextList;
      });
      invalidateApiCache([
        API_CACHE_KEYS.codingRoadmap,
        API_CACHE_KEYS.weeklyInsights,
      ]);

      if (!options?.silent) {
        if (data.xp_earned && data.xp_earned > 0) {
          emitMilestoneFeedback(data);
          invalidateApiCache([API_CACHE_KEYS.dashboard]);
          onToast(
            data.grand_slam_triggered
              ? `已新增通关节点「${data.milestone.title}」并触发今日全满贯！`
              : `已新增通关节点「${data.milestone.title}」`,
            data.xp_earned,
          );
          void onRefresh();
          void fetchRoadmapData({ silentStart: true, force: true });
        } else {
          onToast(`已新增里程碑「${data.milestone.title}」`, undefined, 'success');
        }
      }

      return true;
    } catch {
      if (!options?.silent) {
        onToast('网络异常，新增里程碑失败', undefined, 'error');
      }
      return false;
    }
  }

  async function handleBatchCreateMilestones(
    steps: Array<{ title: string; verify: string }>,
  ): Promise<{ succeededIndices: number[]; failedIndices: number[] }> {
    if (!batchMilestoneLock.tryLock()) {
      return { succeededIndices: [], failedIndices: [] };
    }

    const succeededIndices: number[] = [];
    const failedIndices: number[] = [];

    try {
      for (let i = 0; i < steps.length; i += 1) {
        const step = steps[i]!;
        const ok = await handleCreateMilestone(
          {
            phase: 'AI 拆解',
            title: step.title,
            description: step.verify,
            status: 'todo',
            key_takeaway: null,
            notion_url: null,
            isBackfill: false,
          },
          { silent: true },
        );
        if (ok) {
          succeededIndices.push(i);
        } else {
          failedIndices.push(i);
        }
      }

      if (succeededIndices.length > 0) {
        void fetchRoadmapData({ silentStart: true, force: true });
      }

      if (succeededIndices.length > 0 && failedIndices.length === 0) {
        onToast(`已新增 ${succeededIndices.length} 个里程碑`, undefined, 'success');
      } else if (succeededIndices.length > 0 && failedIndices.length > 0) {
        onToast(
          `已新增 ${succeededIndices.length} 个里程碑，另有 ${failedIndices.length} 个失败，可点按钮重试剩余项`,
          undefined,
          'info',
        );
      } else if (failedIndices.length > 0) {
        onToast('里程碑写入失败，请稍后重试', undefined, 'error');
      }

      return { succeededIndices, failedIndices };
    } finally {
      batchMilestoneLock.release();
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
          undefined,
          'error',
        );
        return;
      }

      const nextList = milestones.map((item) =>
        item.id === data.milestone.id ? data.milestone : item,
      );
      setMilestones(nextList);
      setSummary(computeRoadmapSummary(nextList));
      invalidateApiCache([
        API_CACHE_KEYS.codingRoadmap,
        API_CACHE_KEYS.weeklyInsights,
      ]);

      if (nextStatus === 'done') {
        if (data.xp_earned && data.xp_earned > 0) {
          emitMilestoneFeedback(data);
          triggerParticleBurst(null, { count: 16, tone: 'celebration' });
          invalidateApiCache([API_CACHE_KEYS.dashboard]);
          const prefix = data.is_backfill ? '历史补勾通关' : '恭喜通关';
          onToast(
            data.grand_slam_triggered
              ? `${prefix}「${data.milestone.title}」并触发今日全满贯！`
              : `${prefix}「${data.milestone.title}」`,
            data.xp_earned,
          );
          void onRefresh();
          if (data.milestone.key_takeaway) {
            void fetchRoadmapData({ silentStart: true, force: true });
          }
        } else {
          onToast(
            `已重新点亮「${data.milestone.title}」（该节点已领过首次通关 XP）`,
            undefined,
            'info',
          );
        }
      } else if (nextStatus === 'in_progress') {
        onToast(`已将「${data.milestone.title}」标记为进行中`, undefined, 'info');
      } else {
        onToast(`已将「${data.milestone.title}」重置为未开始`, undefined, 'info');
      }
    } catch {
      onToast('网络异常，未能更新里程碑状态', undefined, 'error');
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
          undefined,
          'error',
        );
        return false;
      }

      const nextList = milestones.map((item) =>
        item.id === data.milestone.id ? data.milestone : item,
      );
      setMilestones(nextList);
      setSummary(computeRoadmapSummary(nextList));
      invalidateApiCache([
        API_CACHE_KEYS.codingRoadmap,
        API_CACHE_KEYS.weeklyInsights,
      ]);

      if (data.xp_earned && data.xp_earned > 0) {
        emitMilestoneFeedback(data);
        invalidateApiCache([API_CACHE_KEYS.dashboard]);
        onToast(`已保存并点亮「${data.milestone.title}」`, data.xp_earned);
        void onRefresh();
        void fetchRoadmapData({ silentStart: true, force: true });
      } else {
        onToast(`已保存节点「${data.milestone.title}」`, undefined, 'success');
      }

      return true;
    } catch {
      onToast('网络异常，未能保存修改', undefined, 'error');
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
          undefined,
          'error',
        );
        return;
      }

      setMilestones(data.milestones);
      setSummary(computeRoadmapSummary(data.milestones));
      invalidateApiCache([
        API_CACHE_KEYS.codingRoadmap,
        API_CACHE_KEYS.weeklyInsights,
      ]);
      onToast('已更新路线图节点顺序', undefined, 'success');
    } catch {
      onToast('网络异常，调整顺序失败', undefined, 'error');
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
          undefined,
          'error',
        );
        return;
      }

      const nextList = milestones.filter((item) => item.id !== id);
      setMilestones(nextList);
      setSummary(computeRoadmapSummary(nextList));
      invalidateApiCache([
        API_CACHE_KEYS.codingRoadmap,
        API_CACHE_KEYS.weeklyInsights,
      ]);
      onToast('已删除里程碑节点', undefined, 'success');
    } catch {
      onToast('网络异常，删除节点失败', undefined, 'error');
    } finally {
      setBusyMilestoneId(null);
    }
  }

  async function handleImportComplete(res: HistoricalImportResponse) {
    if (res.importedCount > 0) {
      emitMilestoneFeedback(res);
      const roadmapHint =
        res.roadmap_synced_count > 0
          ? `，并同步点亮 ${res.roadmap_synced_count} 个路线图节点`
          : '';
      onToast(
        `成功补录 ${res.importedCount} 条历史编程课程${roadmapHint}`,
        res.xp_earned > 0 ? res.xp_earned : undefined,
      );
    } else if (res.failedCount > 0) {
      onToast(
        `本次同步未成功入库（失败 ${res.failedCount} 条），请查看详情`,
        undefined,
        'error',
      );
    }

    invalidateApiCache([
      API_CACHE_KEYS.codingRoadmap,
      API_CACHE_KEYS.dashboard,
    ]);
    await Promise.all([
      fetchRoadmapData({ silentStart: true, force: true }),
      onRefresh(),
    ]);
  }

  const focusedMinutes = progress?.focused_minutes ?? 0;
  const targetMinutes = progress?.target_minutes ?? 60;
  const isAllCleared = summary.total > 0 && summary.done === summary.total;
  const activeModeMeta =
    CODING_STUDY_MODES.find((m) => m.id === companion.activeMode) ??
    CODING_STUDY_MODES[2]!;
  const companionTabBadge = computeCodingCompanionBadge({
    modeLabel: activeModeMeta.label,
    hasActiveTopic: Boolean(companion.activeTopic.trim() || activeBoss),
  });

  const codingMoreItems: MoreMenuItem[] = [
    {
      id: 'checkout',
      label: '粘贴结账 JSON 入库',
      badge: 'AI',
      badgeTone: 'amber',
      icon: <ClipboardPaste className="h-3.5 w-3.5 text-amber-ink" />,
      onClick: () => onOpenCheckout('coding', undefined, 'gemini_json'),
    },
    {
      id: 'new-milestone',
      label: '新增路线图课题',
      badge: summary.total > 0 ? `${summary.done}/${summary.total}` : null,
      badgeTone: 'mint',
      icon: <Plus className="h-3.5 w-3.5 text-mint-ink" />,
      onClick: () => setCreateModalOpen(true),
    },
    {
      id: 'import-history',
      label: '导入历史编程记录',
      badge: totalCardsCount > 0 ? `${totalCardsCount}条` : null,
      icon: <History className="h-3.5 w-3.5 text-ink-2" />,
      onClick: () => setImportModalOpen(true),
    },
    ...(hasCodingSiteUrl
      ? [
          {
            id: 'coding-site',
            label: '打开编程外链站',
            icon: <ArrowUpRight className="h-3.5 w-3.5 text-violet-ink" />,
            href: prefs.coding_site_url,
          },
        ]
      : []),
    {
      id: 'refresh',
      label: '刷新编程数据',
      icon: (
        <RefreshCw
          className={`h-3.5 w-3.5 ${
            initialLoading || museumLoading ? 'animate-spin' : ''
          }`}
        />
      ),
      onClick: () => {
        void Promise.all([fetchRoadmapData(), onRefresh()]);
        onToast('已刷新编程工作台数据');
      },
    },
  ];

  const codingFocusPercent = Math.max(
    0,
    Math.min(100, Math.round(progress?.completion_percent ?? 0)),
  );
  const codingFocusCompleted = Boolean(progress?.completed);

  const codingRings = useMemo(() => {
    const base = computeCodingRings({
      focusedMinutes,
      targetMinutes,
      focusCompleted: codingFocusCompleted,
      microNotesCount: companion.notes.length,
      roadmapDone: summary.done,
      roadmapTotal: summary.total,
      pitfallCardsCount: totalCardsCount,
    });
    return [
      {
        ...base[0],
        active: sectionView === 'companion',
        onClick: () => setSectionView('companion'),
      },
      {
        ...base[1],
        active: sectionView === 'notes',
        onClick: () => setSectionView('notes'),
      },
      {
        ...base[2],
        active: sectionView === 'roadmap',
        onClick: () => setSectionView('roadmap'),
      },
      {
        ...base[3],
        active: sectionView === 'museum',
        onClick: () => setSectionView('museum'),
      },
    ];
  }, [
    codingFocusCompleted,
    companion.notes.length,
    focusedMinutes,
    sectionView,
    setSectionView,
    summary.done,
    summary.total,
    targetMinutes,
    totalCardsCount,
  ]);

  return (
    <section className="min-w-0 space-y-2 wide:space-y-2.5">
      {/* ================================================================== */}
      {/* 1. V12 EDITORIAL HERO BANNER (hero-coding.webp)                    */}
      {/* ================================================================== */}
      <PageHeroBanner
        compact
        theme={V12_HERO_THEMES.coding}
        ariaLabel="编程实战主视觉总览"
        title="编程实战"
        heroMetric={`${focusedMinutes}/${targetMinutes}m`}
        heroMetricLabel="今日专注"
        badge={
          isAllCleared
            ? '路线满星'
            : summary.total > 0
              ? `路线 ${summary.done}/${summary.total}`
              : `目标 ${targetMinutes}m`
        }
        extraBadges={
          isAllCleared ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#E6A94D]/22 px-2.5 py-0.5 text-[11px] font-semibold leading-tight text-[#FCE1A6]">
              <Crown className="h-3 w-3" aria-hidden="true" />
              <span>满星</span>
            </span>
          ) : null
        }
        summary={
          activeBoss ? (
            <span className="max-w-[240px] truncate">
              当前课题：{activeBoss.title}
            </span>
          ) : (
            <span>
              踩坑图鉴 {totalCardsCount} 条
            </span>
          )
        }
        progressPercent={codingFocusPercent}
        warningText={warning && sectionView !== 'roadmap' ? warning : null}
        warningScope="coding"
        actions={
          <>
            <button
              type="button"
              onClick={() => onStartFocus('coding', codingFocusMinutes)}
              className="btn-mango v13-shimmer-border v13-jelly inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-extrabold tabular-nums sm:h-9 sm:min-h-[36px]"
            >
              <Play className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
              <span>{codingFocusMinutes}m 专注</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyStrictMentorPrompt()}
              title="复制编程强制输出拷问提示词粘贴到 Gemini"
              className={`v13-jelly inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-bold sm:h-9 sm:min-h-[36px] ${
                copiedMentorPrompt
                  ? 'bg-[#4B8B73]/42 text-[#E2FBF1] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
                  : 'bg-white/15 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_4px_12px_-6px_rgba(0,0,0,0.32)] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/24'
              }`}
            >
              {copiedMentorPrompt ? (
                <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.8]" aria-hidden="true" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#D4F7E8]" aria-hidden="true" />
              )}
              <span>{copiedMentorPrompt ? '已复制' : 'Gemini 拷问'}</span>
            </button>

            {copiedMentorPrompt && (
              <a
                href={GEMINI_APP_URL}
                target="_blank"
                rel="noopener noreferrer"
                title="在新标签页打开 Gemini"
                className="inline-flex min-h-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-xl border border-[#74D8B3]/50 bg-[#4B8B73]/38 px-2.5 text-xs font-bold text-[#E2FBF1] transition sm:h-9 sm:min-h-[36px]"
              >
                <span>去 Gemini</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </a>
            )}

            <button
              type="button"
              onClick={() => {
                setSectionView('companion');
                setAssistPanel('breakdown');
                setAssistFocusSeq((n) => n + 1);
              }}
              title="展开下方 AI 冲刺助手：拆解目标或速诊报错"
              className="v13-jelly inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-white/15 px-3 text-xs font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_4px_12px_-6px_rgba(0,0,0,0.32)] sm:h-9 sm:min-h-[36px] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/24"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#FCE1A6]" aria-hidden="true" />
              <span>拆解 / 速诊</span>
            </button>

            <MoreMenu
              variant="hero"
              items={codingMoreItems}
              ariaLabel="编程工作台更多操作"
            />
          </>
        }
      />

      {/* ================================================================== */}
      {/* 2. V12 FOUR-RING METRIC RHYTHM STRIP                               */}
      {/* ================================================================== */}
      <PillarMetricStrip
        compact
        ariaLabel="编程实战四维节奏圆环"
        tone="sage"
        items={codingRings}
      />

      {/* V8 Atomic Habits If-Then Trigger Cue */}
      <PillarCueStrip
        pillar="coding"
        onStartFocus={onStartFocus}
        onOpenSettings={onOpenSettings}
      />

      {/* Fetch Error Banner */}
      {fetchError && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-coral-accent/32 bg-coral-accent/10 px-3.5 py-2.5 text-xs text-coral-ink">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{fetchError}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchRoadmapData()}
            className="btn-secondary min-h-[36px] whitespace-nowrap px-3 text-xs sm:h-8 sm:min-h-0"
          >
            重试加载
          </button>
        </div>
      )}

      {/* V9 4-Tab Segmented Switcher: 伴学开工（默认）｜ 微笔记 ｜ 路线图 ｜ 踩坑图鉴 */}
      <SegmentedTabs
        idPrefix="coding-view"
        ariaLabel="编程工作台视图切换"
        value={sectionView}
        onChange={setSectionView}
        fullWidthOnMobile
        items={[
          {
            id: 'companion',
            label: '伴学开工',
            shortLabel: '伴学',
            icon: <Compass className="h-3.5 w-3.5" />,
            badge: companionTabBadge.text,
            badgeTone: companionTabBadge.tone,
          },
          {
            id: 'notes',
            label: '微笔记',
            icon: <NotebookPen className="h-3.5 w-3.5" />,
            badge: companion.notes.length > 0 ? companion.notes.length : 0,
            showZeroBadge: true,
            badgeTone: 'amber',
          },
          {
            id: 'roadmap',
            label: '路线图',
            icon: <Code2 className="h-3.5 w-3.5" />,
            badge:
              summary.total > 0 ? `${summary.done}/${summary.total}` : null,
            badgeTone: 'mint',
          },
          {
            id: 'museum',
            label: '踩坑图鉴',
            shortLabel: '图鉴',
            icon: <TerminalSquare className="h-3.5 w-3.5" />,
            badge: totalCardsCount > 0 ? totalCardsCount : 0,
            showZeroBadge: true,
            badgeTone: 'default',
          },
        ]}
      />

      {/* ================================================================== */}
      {/* TAB 1: 伴学开工 ('companion', Default — Compact 1-Screen Focus)     */}
      {/* ================================================================== */}
      {sectionView === 'companion' ? (
        <div
          ref={companionSectionRef}
          role="tabpanel"
          id="coding-view-panel-companion"
          aria-labelledby="coding-view-tab-companion"
          className="space-y-2 wide:space-y-2.5"
        >
          <CodingCompanionCard
            view="start"
            activeBoss={activeBoss}
            focusedMinutesToday={focusedMinutes}
            activeMode={companion.activeMode}
            activeTopic={companion.activeTopic}
            activeSourceUrl={companion.activeSourceUrl}
            notes={companion.notes}
            milestoneSourceUrl={
              activeBoss
                ? companion.milestoneSourceUrls[activeBoss.id]
                : undefined
            }
            assistPanel={assistPanel}
            onAssistPanelChange={setAssistPanel}
            assistFocusSeq={assistFocusSeq}
            onUpdateCompanion={updateCompanion}
            onAddNote={addMicroNote}
            onDeleteNote={deleteMicroNote}
            onClearNotes={clearNotesForTopic}
            onBatchCreateMilestones={handleBatchCreateMilestones}
            onViewAllNotes={() => {
              setSectionView('notes');
              if (typeof window !== 'undefined' && window.scrollY > 120) {
                window.scrollTo({ top: 0, behavior: 'instant' });
              }
            }}
            onStartFocus={onStartFocus}
            onOpenCheckout={onOpenCheckout}
            onToast={onToast}
          />

          <PastelBentoGrid
            compact
            sectionLabel={null}
            ariaLabel="编程工作台其他视图直达"
            columns={4}
            items={[
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.coding[0].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.coding[0].title,
                subtitle: activeBoss
                  ? `当前攻坚：${activeBoss.title}`
                  : V12_PAGE_BENTO_BLUEPRINTS.coding[0].defaultSubtitle,
                badge:
                  summary.total > 0 ? `${summary.done}/${summary.total}` : '规划',
                badgeTone: summary.total > 0 ? 'mint' : 'muted',
                tone: V12_PAGE_BENTO_BLUEPRINTS.coding[0].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.coding[0].iconSrc,
                onClick: () => setSectionView('roadmap'),
              },
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.coding[1].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.coding[1].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.coding[1].defaultSubtitle,
                badge: totalCardsCount > 0 ? `${totalCardsCount} 条` : '图鉴',
                badgeTone: totalCardsCount > 0 ? 'default' : 'muted',
                tone: V12_PAGE_BENTO_BLUEPRINTS.coding[1].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.coding[1].iconSrc,
                onClick: () => setSectionView('museum'),
              },
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.coding[2].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.coding[2].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.coding[2].defaultSubtitle,
                badge:
                  companion.notes.length > 0
                    ? `${companion.notes.length} 条`
                    : '0 条',
                badgeTone: companion.notes.length > 0 ? 'amber' : 'muted',
                tone: V12_PAGE_BENTO_BLUEPRINTS.coding[2].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.coding[2].iconSrc,
                onClick: () => setSectionView('notes'),
              },
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.coding[3].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.coding[3].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.coding[3].defaultSubtitle,
                badge: '批量导入',
                badgeTone: 'default',
                tone: V12_PAGE_BENTO_BLUEPRINTS.coding[3].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.coding[3].iconSrc,
                actionLabel: '打开',
                onClick: () => setImportModalOpen(true),
              },
            ]}
          />
        </div>
      ) : (
        <div
          role="tabpanel"
          id="coding-view-panel-companion"
          aria-labelledby="coding-view-tab-companion"
          hidden
        />
      )}

      {/* ================================================================== */}
      {/* TAB 2: 微笔记 ('notes' — Full Stream + Debrief + Legacy Quick-Log)  */}
      {/* ================================================================== */}
      {sectionView === 'notes' ? (
        <div
          role="tabpanel"
          id="coding-view-panel-notes"
          aria-labelledby="coding-view-tab-notes"
          className="space-y-3.5"
        >
          <CodingCompanionCard
            view="notes"
            activeBoss={activeBoss}
            focusedMinutesToday={focusedMinutes}
            activeMode={companion.activeMode}
            activeTopic={companion.activeTopic}
            activeSourceUrl={companion.activeSourceUrl}
            notes={companion.notes}
            milestoneSourceUrl={
              activeBoss
                ? companion.milestoneSourceUrls[activeBoss.id]
                : undefined
            }
            onUpdateCompanion={updateCompanion}
            onAddNote={addMicroNote}
            onDeleteNote={deleteMicroNote}
            onClearNotes={clearNotesForTopic}
            onStartFocus={onStartFocus}
            onOpenCheckout={onOpenCheckout}
            onToast={onToast}
          />

          <div className="space-y-2">
            <div className="tactile-well rounded-2xl px-3.5 py-2">
              <button
                type="button"
                aria-expanded={directQuickLogOpen}
                onClick={() => setDirectQuickLogOpen((v) => !v)}
                className="flex min-h-[40px] w-full items-center justify-between gap-2 text-left text-xs font-semibold text-ink-2 transition hover:text-ink"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Zap className="h-3.5 w-3.5 shrink-0 text-amber-ink" />
                  <span className="truncate">
                    免 AI 复盘 · 直接速记入踩坑图鉴 (+30 XP)
                  </span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-ink-muted">
                  <span className="hidden sm:inline">
                    {directQuickLogOpen ? '收起直记通道' : '展开直记通道'}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform ${
                      directQuickLogOpen ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>

              {directQuickLogOpen && (
                <form
                  onSubmit={(e) => void handleQuickLogSubmit(e)}
                  aria-label="免 AI 复盘直接速记入踩坑图鉴"
                  data-v13-fold="open"
                  className="v13-spatial-fold mt-2.5 space-y-3 border-t border-hairline pt-3 pb-1.5"
                >
                  <p className="text-[11px] leading-relaxed text-ink-muted">
                    若本次无需 AI 复盘、只想极速直入踩坑图鉴，可在此直接提交。
                  </p>

                  <div
                    role="radiogroup"
                    aria-label="选择本次记录类型"
                    className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center"
                  >
                    {CODING_QUICK_LOG_TYPES.map((item) => {
                      const Icon = item.icon;
                      const active = quickLogType === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setQuickLogType(item.id)}
                          className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-xl border border-b-[2.5px] px-3 text-xs font-bold transition active:translate-y-[1px] sm:h-8 sm:min-h-0 sm:min-w-0 ${
                            active
                              ? item.activeClass
                              : 'border-hairline dark:border-b-black/45 bg-well text-ink-2 hover:border-hairline-strong hover:text-ink'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${item.dotClass}`}
                          />
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
                    <input
                      type="text"
                      value={quickLogText}
                      onChange={(e) => setQuickLogText(e.target.value)}
                      maxLength={280}
                      placeholder="一句话直记今天修完的坑或完成的模块…"
                      aria-label="一句话直记今天修完的坑或完成的模块"
                      className="input-obsidian min-h-[42px] w-full min-w-0 flex-1 rounded-xl px-3.5 text-xs sm:h-10 sm:text-[13px]"
                    />

                    <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center lg:shrink-0">
                      <div
                        role="group"
                        aria-label="可选记录耗时"
                        className="tactile-well grid grid-cols-4 items-center gap-1 rounded-xl p-1 sm:inline-flex"
                      >
                        {QUICK_MINUTES_OPTIONS.map((opt) => {
                          const active = quickLogMinutes === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setQuickLogMinutes(opt.value)}
                              className={`min-h-[40px] min-w-[40px] rounded-lg px-2.5 font-mono text-xs font-bold tabular-nums transition sm:h-8 sm:min-h-0 sm:min-w-0 ${
                                active
                                  ? 'border border-hairline-strong border-b-2 dark:border-b-black/50 bg-surface-raised text-ink'
                                  : 'text-ink-muted hover:text-ink'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="submit"
                        disabled={submittingQuickLog || !quickLogText.trim()}
                        className="btn-primary inline-flex min-h-[42px] min-w-[40px] w-full items-center justify-center gap-1.5 whitespace-nowrap px-4 text-xs sm:h-10 sm:w-auto"
                      >
                        {submittingQuickLog ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Zap className="h-3.5 w-3.5 fill-[var(--tone-amber-bright)] text-amber-ink" />
                        )}
                        <span>直记图鉴 (+30 XP)</span>
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </div>

            {quickLogSyncStatus && (
              <div className="tactile-card flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2">
                <span className="text-[11px] font-semibold text-ink-2">
                  速记同步回执
                </span>
                <SyncStatusBadges
                  syncStatus={quickLogSyncStatus}
                  variant="compact"
                />
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          role="tabpanel"
          id="coding-view-panel-notes"
          aria-labelledby="coding-view-tab-notes"
          hidden
        />
      )}

      {/* ================================================================== */}
      {/* TAB 3: 路线图 ('roadmap' — Boss + Phases + Serpentine Timeline)     */}
      {/* ================================================================== */}
      {sectionView === 'roadmap' ? (
        <div
          role="tabpanel"
          id="coding-view-panel-roadmap"
          aria-labelledby="coding-view-tab-roadmap"
          className="space-y-4"
        >
          {milestones.length > 0 && (
            <div className="tactile-card rounded-2xl p-3.5 sm:p-4">
            <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
                    当前攻坚课题
                  </h2>

                  {activeBoss ? (
                    <>
                      <span className="rounded-full border border-violet-accent/35 bg-violet-accent/14 px-2.5 py-0.5 text-[11px] font-bold text-violet-ink">
                        {activeBoss.phase}
                      </span>
                      {activeBoss.status === 'in_progress' ? (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-accent/40 bg-amber-accent/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-ink">
                          <span className="live-pulse-dot h-1.5 w-1.5 rounded-full bg-amber-accent text-amber-ink" />
                          <span>攻坚中</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-sky-accent/35 bg-sky-accent/14 px-2.5 py-0.5 text-[11px] font-bold text-sky-ink">
                          <span>待开启</span>
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-mint-accent/40 bg-mint-accent/15 px-2.5 py-0.5 text-[11px] font-bold text-mint-ink">
                      <Crown className="h-3 w-3 text-amber-ink" />
                      <span>100% 满星通关</span>
                    </span>
                  )}
                </div>

                {activeBoss ? (
                  <div className="mt-1.5 min-w-0">
                    <p className="break-words text-base font-extrabold leading-snug text-ink">
                      {activeBoss.title}
                    </p>
                    {activeBoss.description && (
                      <p className="mt-0.5 line-clamp-1 text-xs text-ink-2">
                        {activeBoss.description}
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="mt-1.5 text-sm font-bold text-ink">
                    全部课题已通关 · 共点亮 {summary.done} 个里程碑节点
                  </p>
                )}
              </div>

              {/* Boss Quick Action Keycaps */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onStartFocus('coding', codingFocusMinutes)}
                  className="btn-primary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs tabular-nums sm:min-h-0 sm:min-w-0 sm:h-8"
                >
                  <Play className="h-3 w-3 shrink-0 fill-current" />
                  <span>专注本课 · {codingFocusMinutes}m</span>
                </button>

                {activeBoss ? (
                  <>
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleCopyBossPrompt(activeBoss.title)}
                        className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-8 ${
                          copiedBossPrompt ? 'btn-mint' : 'btn-secondary'
                        }`}
                      >
                        {copiedBossPrompt ? (
                          <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.8]" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 shrink-0 text-sky-ink" />
                        )}
                        <span>{copiedBossPrompt ? '已复制' : '拷问本课'}</span>
                      </button>
                      {copiedBossPrompt && (
                        <a
                          href={GEMINI_APP_URL}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-mint inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-8"
                        >
                          <span>去 Gemini</span>
                          <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                        </a>
                      )}
                    </div>

                    {activeBoss.status === 'in_progress' ? (
                      <button
                        type="button"
                        disabled={busyMilestoneId === activeBoss.id}
                        onClick={() =>
                          void handleChangeStatus(activeBoss, 'done', false)
                        }
                        className="btn-mint inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-8"
                      >
                        {busyMilestoneId === activeBoss.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Check className="h-3.5 w-3.5 shrink-0 stroke-[2.8]" />
                        )}
                        <span>标记通关</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyMilestoneId === activeBoss.id}
                        onClick={() =>
                          void handleChangeStatus(
                            activeBoss,
                            'in_progress',
                            false,
                          )
                        }
                        className="btn-mango inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-8"
                      >
                        {busyMilestoneId === activeBoss.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Flame className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>开始攻坚</span>
                      </button>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setCreateModalOpen(true)}
                    className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-8"
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0 text-mint-ink" />
                    <span>新增下一课题</span>
                  </button>
                )}
              </div>
            </div>

            {/* Phase Completion Matrix */}
            {phases.length > 0 && (
              <div className="mt-3.5 border-t border-hairline pt-3.5">
                <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                  {phases.map((p) => {
                    const phaseCleared = p.total > 0 && p.done === p.total;
                    const barWidth =
                      p.percent > 0
                        ? `${p.percent}%`
                        : p.inProgress > 0
                          ? '14%'
                          : '0%';
                    return (
                      <div
                        key={p.phase}
                        className="tactile-well min-w-0 rounded-xl px-3 py-2.5"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            title={p.phase}
                            className="min-w-0 truncate text-xs font-bold text-ink"
                          >
                            {p.phase}
                          </span>
                          <span
                            className={`shrink-0 font-mono text-[11px] font-bold tabular-nums ${
                              phaseCleared
                                ? 'text-mint-ink'
                                : 'text-ink-2'
                            }`}
                          >
                            {p.done}/{p.total}
                          </span>
                        </div>

                        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-tint-soft)]">
                          <div
                            className={`h-full rounded-full transition-[width] duration-300 ${
                              phaseCleared
                                ? 'bg-gradient-to-r from-[var(--mint-deep)] to-mint-accent'
                                : p.done > 0
                                  ? 'bg-gradient-to-r from-violet-accent to-mint-accent'
                                  : 'bg-violet-accent/75'
                            }`}
                            style={{ width: barWidth }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
          )}

          {/* BESPOKE SERPENTINE RPG QUEST PATH + STAGE LIST */}
          <RoadmapTimeline
            milestones={milestones}
            loading={initialLoading}
            warning={warning}
            busyMilestoneId={busyMilestoneId}
            milestoneSourceUrls={companion.milestoneSourceUrls}
            onSetMilestoneSourceUrl={setMilestoneSourceUrl}
            onLaunchMilestone={(milestone, sourceUrl) => {
              updateCompanion({
                activeTopic: milestone.title,
                activeSourceUrl: sourceUrl ?? '',
              });
              setSectionView('companion');
              if (typeof window !== 'undefined' && window.scrollY > 120) {
                window.scrollTo({ top: 0, behavior: 'instant' });
              }
              onStartFocus('coding', 2, {
                openModal: false,
                toastMessage: `已将「${milestone.title}」填入伴学开工并开启 2m 破冰`,
              });
            }}
            onCycleStatus={handleCycleStatus}
            onChangeStatus={handleChangeStatus}
            onUpdateMilestone={handleUpdateMilestone}
            onReorderMilestones={handleReorderMilestones}
            onDeleteMilestone={handleDeleteMilestone}
            onOpenHistoryImport={() => setImportModalOpen(true)}
            onOpenCreateModal={() => setCreateModalOpen(true)}
          />
        </div>
      ) : (
        <div
          role="tabpanel"
          id="coding-view-panel-roadmap"
          aria-labelledby="coding-view-tab-roadmap"
          hidden
        />
      )}

      {/* ================================================================== */}
      {/* TAB 4: 踩坑图鉴 ('museum' — Firepower Heatbar + Pitfall Museum)     */}
      {/* ================================================================== */}
      {sectionView === 'museum' ? (
        <div
          role="tabpanel"
          id="coding-view-panel-museum"
          aria-labelledby="coding-view-tab-museum"
          className="space-y-4"
        >
          {availableTags.length > 0 && (
            <div className="tactile-card rounded-2xl p-3.5 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
                  踩坑热力标签分布
                </h2>
                <span className="rounded-full border border-hairline bg-well px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-ink-2">
                  Top {topTagStats.items.length} 技术栈
                </span>
              </div>

              {selectedTag && (
                <button
                  type="button"
                  onClick={() => handleSelectTag('')}
                  className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center gap-1.5 whitespace-nowrap px-2.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-7 sm:text-[11px]"
                >
                  <RotateCcw className="h-3 w-3 text-amber-ink" />
                  <span>已筛 #{selectedTag} · 重置</span>
                </button>
              )}
            </div>

            {/* Proportional Horizontal Stacked Bar */}
            <div
              className="tactile-well mt-3 flex h-3.5 w-full gap-0.5 overflow-hidden rounded-full p-0.5"
              aria-hidden="true"
            >
              {topTagStats.items.map((item) => {
                const isSelected = selectedTag === item.tag;
                const dimmed = Boolean(selectedTag) && !isSelected;
                return (
                  <div
                    key={item.tag}
                    title={`${item.tag}: ${item.count} 张 (${item.shareOfAllPercent}%)`}
                    onClick={() => handleToggleTagChip(item.tag)}
                    style={{ flexGrow: item.count, flexBasis: 0 }}
                    className={`h-full min-w-[10px] cursor-pointer rounded-full transition-opacity ${
                      item.palette.bar
                    } ${dimmed ? 'opacity-30 hover:opacity-65' : 'opacity-100'}`}
                  />
                );
              })}
            </div>

            {/* Top-6 Interactive Tag Breakdown Chips */}
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {topTagStats.items.map((item) => {
                const isSelected = selectedTag === item.tag;
                return (
                  <button
                    key={item.tag}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleToggleTagChip(item.tag)}
                    className={`flex min-h-[42px] min-w-[40px] items-center justify-between gap-1.5 rounded-xl border px-2.5 py-2 text-left transition active:translate-y-[1px] sm:min-h-0 sm:py-2 ${
                      isSelected
                        ? item.palette.activeBorder
                        : 'tactile-well text-ink-2 hover:border-hairline-strong hover:text-ink'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 shrink-0 rounded-full ${item.palette.dot}`}
                      />
                      <span className="truncate text-xs font-bold">
                        {item.tag}
                      </span>
                    </span>
                    <span
                      className={`shrink-0 font-mono text-[11px] font-bold tabular-nums ${
                        isSelected ? 'text-ink' : item.palette.text
                      }`}
                    >
                      {item.count} · {item.shareOfAllPercent}%
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

      {/* BUG COLLECTOR GALLERY (踩坑图鉴) */}
          <PitfallMuseum
            cards={filteredKnowledgeCards}
            totalCardsCount={totalCardsCount}
            availableTags={availableTags}
            searchQuery={searchQuery}
            selectedTag={selectedTag}
            loading={initialLoading || museumLoading}
            onSearchQueryChange={handleSearchQueryChange}
            onSelectTag={handleSelectTag}
            onOpenHistoryImport={() => setImportModalOpen(true)}
            onOpenCheckout={() => onOpenCheckout('coding')}
            onToast={onToast}
          />
        </div>
      ) : (
        <div
          role="tabpanel"
          id="coding-view-panel-museum"
          aria-labelledby="coding-view-tab-museum"
          hidden
        />
      )}

      {/* ================================================================== */}
      {/* 4. Modals                                                          */}
      {/* ================================================================== */}
      {importModalOpen && (
        <ModalErrorBoundary
          modalName="历史编程记录导入"
          open={importModalOpen}
          onClose={() => setImportModalOpen(false)}
        >
          <HistoryImportModal
            open={importModalOpen}
            onClose={() => setImportModalOpen(false)}
            onImportComplete={handleImportComplete}
            onUnauthorized={handleUnauthorized}
            onToast={onToast}
          />
        </ModalErrorBoundary>
      )}

      {createModalOpen && (
        <ModalErrorBoundary
          modalName="新增编程里程碑"
          open={createModalOpen}
          onClose={() => setCreateModalOpen(false)}
        >
          <MilestoneFormModal
            open={createModalOpen}
            existingPhases={existingPhases}
            onClose={() => setCreateModalOpen(false)}
            onCreate={handleCreateMilestone}
          />
        </ModalErrorBoundary>
      )}
    </section>
  );
});
