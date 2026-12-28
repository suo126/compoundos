'use client';

import { useMemo, useState } from 'react';
import {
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
  type ToastTone,
} from '@/types/compound';
import {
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
import type { SidebarContextData } from '@/components/sidebar/useSidebarContext';
import { PILLAR_META } from '@/lib/ui-meta';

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
  onToast: (msg: string, xp?: number, tone?: ToastTone) => void;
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
            <h2 className="inline-flex items-center gap-1.5 text-sm font-bold text-ink">
              <Heart className="h-3.5 w-3.5 text-amber-ink" />
              <span>身份投票</span>
            </h2>
            <span className="text-[11px] text-ink-muted">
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
                  <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-ink-2">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${meta.dotColor}`}
                    />
                    <span className="truncate">{vote.identity}</span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-mono font-bold tabular-nums text-ink">
                    <span>{vote.totalVotes}票</span>
                    {vote.todayVotes > 0 && (
                      <span className="inline-flex items-center text-[10.5px] text-mint-ink">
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
        <div className="space-y-2 border-t border-hairline pt-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
              <Layers className="h-3.5 w-3.5 text-amber-ink" />
              <span>我 ↔ AI ↔ 知识库闭环</span>
            </h3>
            <span className="text-[11px] text-ink-muted">
              闪记 {context.pendingInboxCount} · 微笔记 {codingMicroNotesCount}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onSelectTab(pendingDraftsTab)}
              className="tactile-well flex min-h-[48px] flex-col items-center justify-center rounded-xl px-2 py-2 text-center transition hover:border-amber-accent/40"
            >
              <span className="font-mono text-sm font-extrabold tabular-nums text-amber-ink">
                {loopStats.pendingDraftsCount}
              </span>
              <span className="text-[11px] text-ink-muted">待拷问草稿</span>
            </button>
            <button
              type="button"
              onClick={onOpenVault}
              className="tactile-well flex min-h-[48px] flex-col items-center justify-center rounded-xl px-2 py-2 text-center transition hover:border-mint-accent/40"
            >
              <span className="font-mono text-sm font-extrabold tabular-nums text-mint-ink">
                {loopStats.weeklyCardsCount}
              </span>
              <span className="text-[11px] text-ink-muted">本周入库</span>
            </button>
            <button
              type="button"
              onClick={onOpenBlindBox}
              className="tactile-well flex min-h-[48px] flex-col items-center justify-center rounded-xl px-2 py-2 text-center transition hover:border-sky-accent/40"
            >
              <span className="font-mono text-sm font-extrabold tabular-nums text-sky-ink">
                {loopStats.dueReviewsCount}
              </span>
              <span className="text-[11px] text-ink-muted">待复习卡片</span>
            </button>
          </div>
        </div>

        {/* If-Then Cues Editor */}
        <div className="space-y-2 border-t border-hairline pt-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-ink">
              四大支柱 If-Then 触发线索
            </h3>
            <button
              type="button"
              onClick={handleToggleCueEditor}
              className="btn-secondary inline-flex min-h-[36px] items-center gap-1 px-2.5 text-[11px]"
            >
              <Edit3 className="h-3 w-3 text-amber-ink" />
              <span>{editingCues ? '保存线索' : '编辑线索'}</span>
            </button>
          </div>

          {editingCues ? (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {DAILY_CORE_PILLARS.map((pKey) => {
                const meta = PILLAR_META[pKey];
                return (
                  <label key={pKey} className="space-y-1 text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-ink-2">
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
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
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
            <p className="tactile-well truncate rounded-xl px-3 py-2 text-xs text-ink-2">
              {activeCuesSummary}
            </p>
          )}
        </div>
      </section>
    );
  }

  // ==========================================================================
  // ACTION MODE (V11 Compact Strip: Never Miss Twice + Collapsible If-Then Cue)
  // ==========================================================================
  const hasAnyCue = DAILY_CORE_PILLARS.some((p) =>
    Boolean(prefs.atomic_cues[p]?.trim()),
  );
  const showNeverMiss =
    atRiskItems.length > 0 && Boolean(neverMissBanner) && !dismissedNeverMiss;

  if (!showNeverMiss && !editingCues && !hasAnyCue) {
    return null;
  }

  return (
    <div className="space-y-2">
      {/* 1. Dismissible 1-Line Never Miss Twice Alert Strip (only if actually missed yesterday) */}
      {showNeverMiss && neverMissBanner && (
        <div
          role="status"
          className="flex flex-col gap-2 rounded-2xl border border-amber-accent/35 bg-amber-accent/12 px-3.5 py-2 text-xs text-amber-ink sm:flex-row sm:items-center sm:justify-between sm:py-1.5"
        >
          <div className="flex min-w-0 flex-1 items-start gap-2 sm:items-center">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-accent sm:mt-0" />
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
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-amber-ink/80 hover:bg-[var(--surface-tint-hover)] hover:text-ink sm:min-h-[30px] sm:min-w-[30px]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 2. Compact 1-Line If-Then Cue Strip / Inline Editor */}
      {editingCues ? (
        <div className="tactile-card rounded-2xl p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
              <Edit3 className="h-3.5 w-3.5 text-amber-accent" />
              <span>If-Then 实施意图线索</span>
            </span>
            <button
              type="button"
              onClick={handleToggleCueEditor}
              className="btn-secondary inline-flex min-h-[32px] items-center px-2.5 text-[11px]"
            >
              保存并收起
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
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
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveCue(pKey, e.currentTarget.value);
                    }
                  }}
                  placeholder={`${meta.shortLabel}：晚饭后 → 先开 2m…`}
                  aria-label={`${meta.shortLabel} If-Then 实施意图`}
                  className="input-obsidian min-h-[40px] w-full rounded-xl px-2.5 text-xs sm:h-9 sm:min-h-0"
                />
              );
            })}
          </div>
        </div>
      ) : (
        hasAnyCue && (
          <button
            type="button"
            onClick={handleToggleCueEditor}
            className="tactile-well flex min-h-[40px] w-full items-center justify-between gap-2 rounded-2xl px-3.5 py-1.5 text-left text-[11.5px] text-ink-muted transition hover:text-ink sm:min-h-[32px]"
          >
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <Edit3 className="h-3 w-3 shrink-0 text-amber-accent" />
              <span className="truncate">If-Then 线索：{activeCuesSummary}</span>
            </span>
            <span className="shrink-0 font-semibold text-amber-ink">编辑</span>
          </button>
        )
      )}
    </div>
  );
}
