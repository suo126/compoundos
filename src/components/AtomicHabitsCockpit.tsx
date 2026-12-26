'use client';

import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  Edit3,
  Heart,
  Layers,
  Play,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  DAILY_CORE_PILLARS,
  type DailyCorePillar,
  type DashboardData,
  type NavTab,
  type Pillar,
} from '@/types/compound';
import {
  TWO_MINUTE_ICEBREAKERS,
  computeIdentityVotes,
  computeKnowledgeLoopStats,
  computeNeverMissTwiceStatus,
  computeWeeklyLogsCountFromHeatmap,
  formatNeverMissTwiceBanner,
  resolvePendingDraftsTargetTab,
} from '@/lib/atomic-habits';
import {
  getClientWorkbenchPreferences,
  saveLocalWorkbenchPreferences,
  useWorkbenchPreferences,
} from '@/lib/preferences';
import { API_CACHE_KEYS, invalidateApiCache } from '@/lib/client-cache';
import { SPLIT_META } from '@/components/fitness/split-meta';
import type { SidebarContextData } from '@/components/sidebar/useSidebarContext';
import { PILLAR_META } from '@/components/ui-meta';

interface AtomicHabitsCockpitProps {
  dashboard: DashboardData;
  context: SidebarContextData;
  codingMicroNotesCount: number;
  onSelectTab: (tab: NavTab) => void;
  onStartFocus: (pillar: Pillar, minutes?: number) => void;
  onOpenVault: () => void;
  onOpenBlindBox: () => void;
  onToast: (msg: string, xp?: number) => void;
}

export function AtomicHabitsCockpit({
  dashboard,
  context,
  codingMicroNotesCount,
  onSelectTab,
  onStartFocus,
  onOpenVault,
  onOpenBlindBox,
  onToast,
}: AtomicHabitsCockpitProps) {
  const prefs = useWorkbenchPreferences();
  const [editingCues, setEditingCues] = useState(false);
  const [cueDrafts, setCueDrafts] = useState<Record<DailyCorePillar, string>>(() => ({
    ...prefs.atomic_cues,
  }));

  const neverMissItems = useMemo(
    () =>
      computeNeverMissTwiceStatus(
        dashboard.weekly_pillar_distribution ?? [],
        dashboard.date,
        dashboard.pillars,
      ),
    [dashboard.date, dashboard.pillars, dashboard.weekly_pillar_distribution],
  );
  const atRiskItems = neverMissItems.filter((item) => item.state === 'at_risk');
  const neverMissBanner = useMemo(
    () => formatNeverMissTwiceBanner(atRiskItems),
    [atRiskItems],
  );

  const identityVotes = useMemo(
    () => computeIdentityVotes(dashboard),
    [dashboard],
  );

  const weeklyLogsCount = useMemo(
    () => computeWeeklyLogsCountFromHeatmap(dashboard.heatmap_90d),
    [dashboard.heatmap_90d],
  );

  const loopStats = useMemo(
    () =>
      computeKnowledgeLoopStats({
        pendingInboxCount: context.pendingInboxCount,
        codingMicroNotesCount,
        weeklyLogsCount,
        dueReviewsCount: context.reviews.dueCount,
      }),
    [
      codingMicroNotesCount,
      context.pendingInboxCount,
      context.reviews.dueCount,
      weeklyLogsCount,
    ],
  );

  const activeOrRecSplit = context.todaySplit ?? context.recommendedSplit;
  const splitLabel = SPLIT_META[activeOrRecSplit]?.label ?? '胸';

  const anchors: Array<{
    pillar: DailyCorePillar;
    title: string;
    detail: string;
    cue: string;
  }> = [
    {
      pillar: 'reading',
      title: context.activeBook
        ? `《${context.activeBook.title}》`
        : '开启在读书籍',
      detail: context.activeBookChapter
        ? `上次停在：${context.activeBookChapter}`
        : context.pendingInboxCount > 0
          ? `${context.pendingInboxCount} 条闪记待深挖`
          : TWO_MINUTE_ICEBREAKERS.reading.label,
      cue: prefs.atomic_cues.reading,
    },
    {
      pillar: 'coding',
      title: context.nextMilestone?.title ?? '编程伴学启动器',
      detail: context.nextMilestone
        ? context.nextMilestone.phase
        : TWO_MINUTE_ICEBREAKERS.coding.label,
      cue: prefs.atomic_cues.coding,
    },
    {
      pillar: 'fitness',
      title: context.todaySplit ? `今日 ${splitLabel}日` : `推荐 ${splitLabel}日`,
      detail:
        context.todayFitnessSets > 0
          ? `已完成 ${context.todayFitnessSets} 组`
          : TWO_MINUTE_ICEBREAKERS.fitness.label,
      cue: prefs.atomic_cues.fitness,
    },
    {
      pillar: 'english',
      title:
        dashboard.pending_vocab_count > 0
          ? `${dashboard.pending_vocab_count} 个到期语境词`
          : '2 分钟语境热身',
      detail: TWO_MINUTE_ICEBREAKERS.english.label,
      cue: prefs.atomic_cues.english,
    },
  ];

  async function persistAtomicCuesRemote(
    nextCues: Record<DailyCorePillar, string>,
  ) {
    invalidateApiCache([API_CACHE_KEYS.dashboard, API_CACHE_KEYS.settings]);
    try {
      await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          preferences: { atomic_cues: nextCues },
        }),
      });
    } catch {
      // LocalStorage already saved optimistically; ignore offline/unconfigured errors
    }
  }

  function commitAtomicCues(
    candidateCues: Record<DailyCorePillar, string>,
    toastMessage: string,
    silent = false,
  ): boolean {
    const latestCues = getClientWorkbenchPreferences().atomic_cues;
    const nextCues: Record<DailyCorePillar, string> = {
      english: (candidateCues.english ?? '').trim().slice(0, 160),
      coding: (candidateCues.coding ?? '').trim().slice(0, 160),
      reading: (candidateCues.reading ?? '').trim().slice(0, 160),
      fitness: (candidateCues.fitness ?? '').trim().slice(0, 160),
    };
    const changed = DAILY_CORE_PILLARS.some(
      (p) => nextCues[p] !== (latestCues[p] ?? '').trim(),
    );
    if (!changed) return false;
    saveLocalWorkbenchPreferences({ atomic_cues: nextCues });
    void persistAtomicCuesRemote(nextCues);
    if (!silent) {
      onToast(toastMessage);
    }
    return true;
  }

  function handleSaveCue(pillar: DailyCorePillar, value: string, silent = false) {
    const latestCues = getClientWorkbenchPreferences().atomic_cues;
    commitAtomicCues(
      {
        ...latestCues,
        [pillar]: value,
      },
      `已保存${PILLAR_META[pillar].shortLabel} If-Then 线索（首页与专栏同步生效）`,
      silent,
    );
  }

  function handleToggleCueEditor() {
    if (!editingCues) {
      setCueDrafts({ ...getClientWorkbenchPreferences().atomic_cues });
      setEditingCues(true);
      return;
    }
    commitAtomicCues(
      cueDrafts,
      '已保存 If-Then 实施意图（首页与四大支柱实时生效）',
    );
    setEditingCues(false);
  }

  const pendingDraftsTab = resolvePendingDraftsTargetTab(
    context.pendingInboxCount,
    codingMicroNotesCount,
  );

  return (
    <section
      aria-label="原子习惯四定律驾驶舱"
      className="tactile-card space-y-4 rounded-2xl p-4 sm:p-5"
    >
      {/* Top Header + Knowledge Loop Distance Capsule */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[15px] font-extrabold tracking-tight text-[#f7f8fc]">
            继续上次 · 2 分钟启动
          </h2>
          <button
            type="button"
            onClick={handleToggleCueEditor}
            className="btn-tertiary inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-[11px] text-[#98a2be] hover:text-[#f7f8fc] sm:min-h-[34px] sm:px-2"
          >
            <Edit3 className="h-3 w-3" />
            <span>{editingCues ? '完成 If-Then' : '设置 If-Then 线索'}</span>
          </button>
        </div>

        {/* 我 ↔ AI ↔ 知识库 Distance Capsule */}
        <div
          aria-label="我与 AI 与知识库的距离状态"
          className="tactile-well flex flex-wrap items-center gap-1.5 rounded-2xl px-2.5 py-1.5 text-[11px] sm:rounded-full"
        >
          <span className="inline-flex items-center gap-1 font-semibold text-[#c4cbe0]">
            <Layers className="h-3 w-3 text-[#ffb627]" />
            <span>知识闭环</span>
          </span>
          <button
            type="button"
            onClick={() => onSelectTab(pendingDraftsTab)}
            title={`阅读闪记 ${context.pendingInboxCount} 条 · 编程微笔记 ${codingMicroNotesCount} 条（点按进入${pendingDraftsTab === 'coding' ? '编程' : '阅读'}整理）`}
            className="inline-flex min-h-[44px] touch-manipulation items-center rounded-full border border-[#ffb627]/30 bg-[#ffb627]/12 px-3 font-mono font-bold tabular-nums text-[#ffd275] sm:min-h-0 sm:px-2 sm:py-0.5"
          >
            待拷问 {loopStats.pendingDraftsCount}
          </button>
          <button
            type="button"
            onClick={onOpenVault}
            className="inline-flex min-h-[44px] touch-manipulation items-center rounded-full border border-[#2dd4a8]/30 bg-[#2dd4a8]/12 px-3 font-mono font-bold tabular-nums text-[#74edd0] sm:min-h-0 sm:px-2 sm:py-0.5"
          >
            本周入库 {loopStats.weeklyCardsCount}
          </button>
          <button
            type="button"
            onClick={onOpenBlindBox}
            className="inline-flex min-h-[44px] touch-manipulation items-center rounded-full border border-[#4da6ff]/30 bg-[#4da6ff]/12 px-3 font-mono font-bold tabular-nums text-[#8ac6ff] sm:min-h-0 sm:px-2 sm:py-0.5"
          >
            待复习 {loopStats.dueReviewsCount}
          </button>
        </div>
      </div>

      {/* Satisfying: Never Miss Twice Gentle Shield */}
      {atRiskItems.length > 0 && neverMissBanner && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#ffb627]/30 bg-[#ffb627]/[0.09] px-3.5 py-2.5 text-xs text-[#ffe0a3]">
          <div className="flex min-w-0 items-start gap-2 sm:items-center">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#ffb627] sm:mt-0" />
            <span className="leading-snug">{neverMissBanner}</span>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {atRiskItems.slice(0, 2).map((item) => (
              <button
                key={item.pillar}
                type="button"
                onClick={() => onStartFocus(item.pillar, 2)}
                className="btn-mango inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap px-3 text-[11px] font-extrabold sm:min-h-[30px] sm:px-2.5"
              >
                <Play className="h-2.5 w-2.5 fill-current" />
                <span>2m 续{PILLAR_META[item.pillar].shortLabel}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Obvious + Easy: Last Session Anchor + Two-Minute Rule Cards */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        {anchors.map((anchor) => {
          const meta = PILLAR_META[anchor.pillar];
          const icebreaker = TWO_MINUTE_ICEBREAKERS[anchor.pillar];
          return (
            <div
              key={anchor.pillar}
              className="tactile-well flex min-w-0 flex-col justify-between gap-2.5 rounded-xl p-3"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-[#c4cbe0]">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${meta.dotColor}`}
                    />
                    <span>{meta.shortLabel}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectTab(anchor.pillar)}
                    className="-mr-1.5 inline-flex min-h-[44px] touch-manipulation items-center gap-0.5 rounded-lg px-2.5 text-[11px] font-semibold text-[#98a2be] hover:text-[#f7f8fc] sm:mr-0 sm:min-h-0 sm:px-0"
                  >
                    <span>进入</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>

                <p className="truncate text-[13px] font-bold text-[#f7f8fc]">
                  {anchor.title}
                </p>
                <p className="truncate text-[11px] text-[#98a2be]">
                  {anchor.detail}
                </p>

                {editingCues ? (
                  <input
                    type="text"
                    value={cueDrafts[anchor.pillar] ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCueDrafts((prev) => ({
                        ...prev,
                        [anchor.pillar]: val,
                      }));
                    }}
                    onBlur={(e) => handleSaveCue(anchor.pillar, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveCue(anchor.pillar, e.currentTarget.value);
                      }
                    }}
                    placeholder="吃完晚饭坐回桌前 → 先开 2 分钟…"
                    aria-label={`${meta.shortLabel} If-Then 实施意图`}
                    className="input-obsidian mt-1 min-h-[40px] w-full rounded-lg px-2.5 text-[11px] sm:h-9 sm:min-h-0"
                  />
                ) : (
                  anchor.cue && (
                    <p className="truncate rounded-md border border-white/[0.06] bg-[#1d202e] px-2 py-0.5 text-[10.5px] text-[#c4cbe0]">
                      线索：{anchor.cue}
                    </p>
                  )
                )}
              </div>

              <button
                type="button"
                onClick={() => onStartFocus(anchor.pillar, 2)}
                title={`2 分钟破冰版：${icebreaker.microAction}`}
                className="btn-secondary flex min-h-[40px] w-full items-center justify-center gap-1.5 px-2.5 text-xs font-bold text-[#f7f8fc] sm:min-h-[34px]"
              >
                <Play className={`h-3 w-3 shrink-0 fill-current ${meta.accentText}`} />
                <span className="truncate">2m · {icebreaker.label}</span>
              </button>
            </div>
          );
        })}
      </div>

      {/* Attractive: Identity Votes Strip */}
      <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-3">
        <span className="inline-flex items-center gap-1 text-[11.5px] font-bold text-[#c4cbe0]">
          <Heart className="h-3.5 w-3.5 text-[#ffb627]" />
          <span>身份投票</span>
        </span>
        {DAILY_CORE_PILLARS.map((pKey) => {
          const vote = identityVotes.find((v) => v.pillar === pKey);
          const meta = PILLAR_META[pKey];
          if (!vote) return null;
          return (
            <span
              key={pKey}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-[#131621] px-2.5 py-1 text-[11px] font-semibold text-[#c4cbe0]"
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${meta.dotColor}`}
              />
              <span>{vote.identity}</span>
              <strong className="font-mono font-bold tabular-nums text-[#f7f8fc]">
                {vote.totalVotes} 票
              </strong>
              {vote.todayVotes > 0 && (
                <span className="inline-flex items-center gap-0.5 font-mono text-[10px] font-bold text-[#3de0b6]">
                  {vote.totalVotes > 0 ? (
                    <Sparkles className="h-2.5 w-2.5" />
                  ) : (
                    <Check className="h-2.5 w-2.5" />
                  )}
                  +{vote.todayVotes}
                </span>
              )}
            </span>
          );
        })}
      </div>
    </section>
  );
}
