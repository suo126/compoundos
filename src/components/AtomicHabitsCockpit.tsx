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
  X,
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
  /** 'action' = V9 紧凑主焦点（仅 2m 启动 + 1 行 If-Then + Never Miss Twice）；'stats' = 身份投票 + 线索编辑 + 知识闭环详情 */
  mode?: 'action' | 'stats' | 'full';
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
  mode = 'action',
  onSelectTab,
  onStartFocus,
  onOpenVault,
  onOpenBlindBox,
  onToast,
}: AtomicHabitsCockpitProps) {
  const prefs = useWorkbenchPreferences();
  const [editingCues, setEditingCues] = useState(false);
  const [dismissedNeverMiss, setDismissedNeverMiss] = useState(false);
  const [cueDrafts, setCueDrafts] = useState<Record<DailyCorePillar, string>>(
    () => ({
      ...prefs.atomic_cues,
    }),
  );

  const neverMissItems = useMemo(
    () =>
      computeNeverMissTwiceStatus(
        dashboard.weekly_pillar_distribution ?? [],
        dashboard.date,
        dashboard.pillars,
      ),
    [dashboard.date, dashboard.pillars, dashboard.weekly_pillar_distribution],
  );
  const hasPriorHistory = useMemo(() => {
    if ((dashboard.stats.total_xp ?? 0) > 0) return true;
    if ((dashboard.stats.current_streak ?? 0) > 0) return true;
    return (dashboard.weekly_pillar_distribution ?? []).some(
      (d) => (Number(d.total_minutes) || 0) > 0,
    );
  }, [
    dashboard.stats.current_streak,
    dashboard.stats.total_xp,
    dashboard.weekly_pillar_distribution,
  ]);
  const atRiskItems = useMemo(
    () =>
      hasPriorHistory
        ? neverMissItems.filter((item) => item.state === 'at_risk')
        : [],
    [hasPriorHistory, neverMissItems],
  );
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
    cue: string;
  }> = [
    {
      pillar: 'reading',
      title: context.activeBook
        ? `《${context.activeBook.title}》`
        : context.pendingInboxCount > 0
          ? `${context.pendingInboxCount} 条闪记待挖`
          : '开启在读书籍',
      cue: prefs.atomic_cues.reading,
    },
    {
      pillar: 'coding',
      title: context.nextMilestone?.title ?? '编程伴学启动',
      cue: prefs.atomic_cues.coding,
    },
    {
      pillar: 'fitness',
      title: context.todaySplit
        ? `今日 ${splitLabel}日${context.todayFitnessSets > 0 ? ` · ${context.todayFitnessSets}组` : ''}`
        : `推荐 ${splitLabel}日`,
      cue: prefs.atomic_cues.fitness,
    },
    {
      pillar: 'english',
      title:
        dashboard.pending_vocab_count > 0
          ? `${dashboard.pending_vocab_count} 词到期复习`
          : '语境挖句热身',
      cue: prefs.atomic_cues.english,
    },
  ];

  const activeCuesSummary = useMemo(() => {
    const filled = DAILY_CORE_PILLARS.filter((p) =>
      Boolean(prefs.atomic_cues[p]?.trim()),
    );
    if (filled.length === 0) return '尚未设置 If-Then 触发线索（点击行内编辑）';
    return filled
      .map((p) => `${PILLAR_META[p].shortLabel}：${prefs.atomic_cues[p].trim()}`)
      .join(' · ');
  }, [prefs.atomic_cues]);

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

  function handleSaveCue(
    pillar: DailyCorePillar,
    value: string,
    silent = false,
  ) {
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

  // ==========================================================================
  // STATS MODE (Rendered in Today -> 「统计与回顾」 Tab)
  // ==========================================================================
  if (mode === 'stats') {
    return (
      <section
        aria-label="身份投票、If-Then 线索与知识闭环"
        className="tactile-card space-y-4 rounded-2xl p-3.5 sm:p-4"
      >
        {/* Identity Votes */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold text-[#f7f8fc]">
              <Heart className="h-3.5 w-3.5 text-[#ffb627]" />
              <span>身份投票</span>
            </h2>
            <span className="text-[11px] text-[#98a2be]">
              每次行动都在为理想身份投 1 票
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {DAILY_CORE_PILLARS.map((pKey) => {
              const vote = identityVotes.find((v) => v.pillar === pKey);
              const meta = PILLAR_META[pKey];
              if (!vote) return null;
              return (
                <div
                  key={pKey}
                  className="tactile-well flex flex-col gap-1 rounded-xl px-2.5 py-2 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-2 sm:px-3"
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-[#c4cbe0]">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${meta.dotColor}`}
                    />
                    <span className="truncate">{vote.identity}</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-mono font-bold tabular-nums text-[#f7f8fc]">
                    <span>{vote.totalVotes}票</span>
                    {vote.todayVotes > 0 && (
                      <span className="inline-flex items-center text-[10.5px] text-[#3de0b6]">
                        {vote.totalVotes > 0 ? (
                          <Sparkles className="mr-0.5 h-2.5 w-2.5" />
                        ) : (
                          <Check className="mr-0.5 h-2.5 w-2.5" />
                        )}
                        +{vote.todayVotes}
                      </span>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* 我 ↔ AI ↔ 知识库 Details */}
        <div className="space-y-2 border-t border-white/[0.07] pt-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-[#f7f8fc]">
              <Layers className="h-3.5 w-3.5 text-[#ffb627]" />
              <span>我 ↔ AI ↔ 知识库闭环</span>
            </h3>
            <span className="text-[11px] text-[#98a2be]">
              闪记 {context.pendingInboxCount} · 微笔记 {codingMicroNotesCount}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onSelectTab(pendingDraftsTab)}
              className="tactile-well flex min-h-[48px] flex-col items-center justify-center rounded-xl px-2 py-2 text-center transition hover:border-[#ffb627]/40"
            >
              <span className="font-mono text-sm font-extrabold tabular-nums text-[#ffd275]">
                {loopStats.pendingDraftsCount}
              </span>
              <span className="text-[11px] text-[#98a2be]">待拷问草稿</span>
            </button>
            <button
              type="button"
              onClick={onOpenVault}
              className="tactile-well flex min-h-[48px] flex-col items-center justify-center rounded-xl px-2 py-2 text-center transition hover:border-[#2dd4a8]/40"
            >
              <span className="font-mono text-sm font-extrabold tabular-nums text-[#74edd0]">
                {loopStats.weeklyCardsCount}
              </span>
              <span className="text-[11px] text-[#98a2be]">本周入库</span>
            </button>
            <button
              type="button"
              onClick={onOpenBlindBox}
              className="tactile-well flex min-h-[48px] flex-col items-center justify-center rounded-xl px-2 py-2 text-center transition hover:border-[#4da6ff]/40"
            >
              <span className="font-mono text-sm font-extrabold tabular-nums text-[#8ac6ff]">
                {loopStats.dueReviewsCount}
              </span>
              <span className="text-[11px] text-[#98a2be]">待复习卡片</span>
            </button>
          </div>
        </div>

        {/* If-Then Cues Editor */}
        <div className="space-y-2 border-t border-white/[0.07] pt-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-[#f7f8fc]">
              四大支柱 If-Then 触发线索
            </h3>
            <button
              type="button"
              onClick={handleToggleCueEditor}
              className="btn-secondary inline-flex min-h-[36px] items-center gap-1 px-2.5 text-[11px]"
            >
              <Edit3 className="h-3 w-3 text-[#ffb627]" />
              <span>{editingCues ? '保存线索' : '编辑线索'}</span>
            </button>
          </div>

          {editingCues ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {DAILY_CORE_PILLARS.map((pKey) => {
                const meta = PILLAR_META[pKey];
                return (
                  <label key={pKey} className="space-y-1 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#c4cbe0]">
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full ${meta.dotColor}`}
                      />
                      <span>{meta.shortLabel}</span>
                    </span>
                    <input
                      type="text"
                      value={cueDrafts[pKey] ?? ''}
                      onChange={(e) =>
                        setCueDrafts((prev) => ({
                          ...prev,
                          [pKey]: e.target.value,
                        }))
                      }
                      onBlur={(e) => handleSaveCue(pKey, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveCue(pKey, e.currentTarget.value);
                        }
                      }}
                      placeholder="例如：晚饭后坐回桌前 → 先开 2 分钟…"
                      className="input-obsidian min-h-[40px] w-full rounded-xl px-2.5 text-xs"
                    />
                  </label>
                );
              })}
            </div>
          ) : (
            <p className="tactile-well truncate rounded-xl px-3 py-2 text-xs text-[#aeb6cc]">
              {activeCuesSummary}
            </p>
          )}
        </div>
      </section>
    );
  }

  // ==========================================================================
  // ACTION MODE (V9 First-Screen Main Focus: Compact 4-Col Desktop / 2x2 Mobile)
  // ==========================================================================
  return (
    <div className="space-y-2.5">
      {/* 1. Dismissible 1-Line Never Miss Twice Alert Strip (only if actually missed yesterday) */}
      {atRiskItems.length > 0 && neverMissBanner && !dismissedNeverMiss && (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-xl border border-[#ffb627]/32 bg-[#ffb627]/[0.09] px-3 py-2 text-xs text-[#ffe0a3] sm:flex-row sm:items-center sm:justify-between sm:py-1.5"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2 sm:items-center">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#ffb627] sm:mt-0" />
            <span className="leading-snug sm:truncate">{neverMissBanner}</span>
          </div>
          <div className="flex shrink-0 items-center justify-end gap-1.5">
            {atRiskItems.slice(0, 2).map((item) => (
              <button
                key={item.pillar}
                type="button"
                onClick={() => onStartFocus(item.pillar, 2)}
                className="btn-mango inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap px-2.5 text-[11px] font-extrabold sm:min-h-[30px]"
              >
                <Play className="h-2.5 w-2.5 fill-current" />
                <span>2m 续{PILLAR_META[item.pillar].shortLabel}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setDismissedNeverMiss(true)}
              aria-label="暂时关闭防连断提示"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#ffe0a3]/80 hover:bg-white/[0.08] hover:text-white sm:min-h-[30px] sm:min-w-[30px]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 2. Unique Main Focus Card: 继续上次 · 2 分钟启动 */}
      <section
        aria-label="继续上次 2 分钟启动"
        className="tactile-hero-card space-y-2 rounded-2xl p-3 sm:p-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[14.5px] font-extrabold tracking-[-0.015em] text-[#f7f8fc]">
            继续上次 · 2 分钟启动
          </h2>
          <button
            type="button"
            onClick={handleToggleCueEditor}
            title={activeCuesSummary}
            className="btn-tertiary inline-flex min-h-[40px] max-w-[60%] items-center gap-1.5 rounded-lg px-2 text-[11px] text-[#98a2be] hover:text-[#f7f8fc] sm:min-h-[30px]"
          >
            <Edit3 className="h-3 w-3 shrink-0 text-[#ffb627]" />
            <span className="truncate">
              {editingCues ? '完成 If-Then' : 'If-Then 线索'}
            </span>
          </button>
        </div>

        {/* 4-Col Desktop / 2x2 Mobile Compact Grid (Max 2 lines + 2m CTA per cell) */}
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {anchors.map((anchor) => {
            const meta = PILLAR_META[anchor.pillar];
            const icebreaker = TWO_MINUTE_ICEBREAKERS[anchor.pillar];
            return (
              <div
                key={anchor.pillar}
                className="tactile-well flex min-w-0 flex-col justify-between gap-2 rounded-xl p-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] font-bold text-[#c4cbe0]">
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 shrink-0 rounded-full ${meta.dotColor}`}
                      />
                      <span className="truncate">{meta.shortLabel}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectTab(anchor.pillar)}
                      aria-label={`进入${meta.shortLabel}专栏`}
                      className="-my-1.5 inline-flex min-h-[40px] shrink-0 items-center gap-0.5 rounded px-1.5 text-[10.5px] font-semibold text-[#98a2be] hover:text-[#f7f8fc] sm:my-0 sm:min-h-[26px] sm:px-1"
                    >
                      <span>进入</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>

                  <p
                    title={anchor.title}
                    className="truncate text-[12.5px] font-bold leading-snug text-[#f7f8fc]"
                  >
                    {anchor.title}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onStartFocus(anchor.pillar, 2)}
                  title={`2 分钟破冰版：${icebreaker.microAction}`}
                  className="btn-secondary flex min-h-[40px] w-full items-center justify-center gap-1 px-2 text-[11.5px] font-bold text-[#f7f8fc] sm:min-h-[30px]"
                >
                  <Play
                    className={`h-3 w-3 shrink-0 fill-current ${meta.accentText}`}
                  />
                  <span className="whitespace-nowrap sm:hidden">
                    2m·{icebreaker.shortLabel}
                  </span>
                  <span className="hidden truncate sm:inline">
                    2m · {icebreaker.label}
                  </span>
                </button>
              </div>
            );
          })}
        </div>

        {/* 1-Line Collapsible If-Then Cue Strip / Inline Editor */}
        {editingCues ? (
          <div className="grid grid-cols-1 gap-2 border-t border-white/[0.07] pt-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {DAILY_CORE_PILLARS.map((pKey) => {
              const meta = PILLAR_META[pKey];
              return (
                <input
                  key={pKey}
                  type="text"
                  value={cueDrafts[pKey] ?? ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCueDrafts((prev) => ({
                      ...prev,
                      [pKey]: val,
                    }));
                  }}
                  onBlur={(e) => handleSaveCue(pKey, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveCue(pKey, e.currentTarget.value);
                    }
                  }}
                  placeholder={`${meta.shortLabel}：晚饭后 → 先开 2m…`}
                  aria-label={`${meta.shortLabel} If-Then 实施意图`}
                  className="input-obsidian min-h-[40px] w-full rounded-lg px-2.5 text-xs sm:h-9 sm:min-h-0"
                />
              );
            })}
          </div>
        ) : (
          DAILY_CORE_PILLARS.some((p) => Boolean(prefs.atomic_cues[p]?.trim())) && (
            <button
              type="button"
              onClick={handleToggleCueEditor}
              className="flex min-h-[40px] w-full items-center justify-between gap-2 border-t border-white/[0.06] pt-2 text-left text-[11px] text-[#9fa9c6] hover:text-[#f7f8fc] sm:min-h-[28px]"
            >
              <span className="truncate">线索：{activeCuesSummary}</span>
              <span className="shrink-0 font-semibold text-[#ffb627]">编辑</span>
            </button>
          )
        )}
      </section>
    </div>
  );
}
