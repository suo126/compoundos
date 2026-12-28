'use client';

import {
  ArrowUpRight,
  BarChart3,
  Check,
  Library,
  Play,
  Zap,
} from 'lucide-react';
import type {
  DashboardData,
  NavTab,
  Pillar,
  ReviewAction,
  StartFocusOptions,
  ToastTone,
} from '@/types/compound';
import {
  TWO_MINUTE_ICEBREAKERS,
  computeIdentityVotes,
  computeWeeklyLogsCountFromHeatmap,
} from '@/lib/atomic-habits';
import { V11_PILLAR_ASSETS } from '@/lib/today-visuals';
import type { TodaySubTab, VaultSubTab } from '@/lib/subtab-memory';
import {
  computeTodayPillarPreviews,
  computeTodayStatsBadge,
} from '@/lib/pillar-badges';
import {
  CORE_PILLAR_ORDER,
  PILLAR_META,
  getPillarMetricDisplay,
  type TodayXpSummary,
} from '@/lib/ui-meta';
import { AtomicHabitsCockpit } from '@/components/AtomicHabitsCockpit';
import { MotivationPanel } from '@/components/MotivationPanel';
import { ReviewBlindBox } from '@/components/ReviewBlindBox';
import { ThemeToggleButton } from '@/components/ThemeToggleButton';
import {
  PillarIllustrationBadge,
  TodayHeroCard,
  TodayRingsAndWeekStrip,
} from '@/components/TodayVisuals';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { SubViewQuickDock } from '@/components/ui/SubViewQuickDock';
import { WeeklyCommitmentsBar } from '@/components/WeeklyCommitmentsBar';
import {
  TodayActionDock,
  type QuickCheckinInput,
  type QuickCheckinResult,
} from '@/components/TodayActionDock';
import type { SidebarContextData } from '@/components/sidebar/useSidebarContext';

export interface TodayTabProps {
  dashboard: DashboardData;
  sidebarContext: SidebarContextData;
  todaySubTab: TodaySubTab;
  onChangeTodaySubTab: (next: TodaySubTab) => void;
  dateHeader: { monthDay: string; weekday: string };
  completedPillarsCount: number;
  totalFocusedMinutes: number;
  totalTargetMinutes: number;
  xpPercent: number;
  todayXp: TodayXpSummary;
  isPerfect: boolean;
  isTimerActive: boolean;
  activePomodoroPillar: Pillar;
  codingMicroNotesCount: number;
  focusBlindBoxSeq: number;
  blindBoxHighlighted: boolean;
  reviewsRefreshSignal: number;
  onSelectTab: (tab: NavTab) => void;
  onPrefetchTab: (tab: NavTab) => void;
  onStartFocus: (
    pillar: Pillar,
    minutes?: number,
    options?: StartFocusOptions,
  ) => void;
  onOpenVault: (options?: {
    view?: VaultSubTab | null;
    date?: string | null;
    focusSearch?: boolean;
  }) => void;
  onOpenVaultDefault: () => void;
  onOpenBlindBox: () => void;
  onOpenQuickCapture: (pillar: Pillar) => void;
  onOpenQuickFitnessLoot: () => void;
  onQuickCheckin: (input: QuickCheckinInput) => Promise<QuickCheckinResult>;
  onReviewDone: (xpEarned: number, action: ReviewAction) => Promise<void>;
  onUnauthorized: () => void;
  onOpenIntegrationsSettings: () => void;
  onInspectHeatmapDate: (date: string) => void;
  onTabToast: (msg: string, xp?: number, tone?: ToastTone) => void;
  onNotify: (payload: {
    message: string;
    xp?: number;
    tone?: ToastTone;
  }) => void;
}

export function TodayTab({
  dashboard,
  sidebarContext,
  todaySubTab,
  onChangeTodaySubTab,
  dateHeader,
  completedPillarsCount,
  totalFocusedMinutes,
  totalTargetMinutes,
  xpPercent,
  todayXp,
  isPerfect,
  isTimerActive,
  activePomodoroPillar,
  codingMicroNotesCount,
  focusBlindBoxSeq,
  blindBoxHighlighted,
  reviewsRefreshSignal,
  onSelectTab,
  onPrefetchTab,
  onStartFocus,
  onOpenVault,
  onOpenVaultDefault,
  onOpenBlindBox,
  onOpenQuickCapture,
  onOpenQuickFitnessLoot,
  onQuickCheckin,
  onReviewDone,
  onUnauthorized,
  onOpenIntegrationsSettings,
  onInspectHeatmapDate,
  onTabToast,
  onNotify,
}: TodayTabProps) {
  const pillarMetrics = CORE_PILLAR_ORDER.map((pillarKey) => {
    const prog = dashboard.pillars[pillarKey];
    return {
      pillarKey,
      meta: PILLAR_META[pillarKey],
      prog,
      metric: getPillarMetricDisplay(pillarKey, prog, dashboard.today_loot),
    };
  });

  const todayIdentityVotesCount = computeIdentityVotes(dashboard).reduce(
    (sum, item) => sum + item.todayVotes,
    0,
  );
  const weeklyLogsTotal = computeWeeklyLogsCountFromHeatmap(
    dashboard.heatmap_90d,
  );
  const todayStatsBadge = computeTodayStatsBadge({
    dueReviewsCount: sidebarContext.reviews.dueCount,
    todayLootCount: dashboard.today_loot.length,
    todayVotesCount: todayIdentityVotesCount,
  });
  const pillarPreviews = computeTodayPillarPreviews(dashboard, {
    pendingVocabCount: dashboard.pending_vocab_count ?? 0,
    codingDoneCount: sidebarContext.codingDoneCount,
    codingTotalCount: sidebarContext.codingTotalCount,
    codingMicroNotesCount,
    nextMilestoneTitle: sidebarContext.nextMilestone?.title ?? null,
    activeBookTitle: sidebarContext.activeBook?.title ?? null,
    activeBookChapter: sidebarContext.activeBookChapter,
    pendingInboxCount: sidebarContext.pendingInboxCount,
    todaySplit: sidebarContext.todaySplit,
    recommendedSplit: sidebarContext.recommendedSplit,
    todayFitnessSets: sidebarContext.todayFitnessSets,
    supplementsCompletedCount: sidebarContext.supplementsCompletedCount,
  });

  return (
    <div className="space-y-2">
      {/* ====================================================== */}
      {/* 1. CLEAN TOP ROW: DATE + THEME TOGGLE + TABS           */}
      {/* ====================================================== */}
      <header
        aria-label="今日工作台顶栏"
        className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h1 className="text-[17px] font-extrabold tracking-[-0.02em] text-ink sm:text-[18px]">
            {dateHeader.monthDay} {dateHeader.weekday}
          </h1>
          <span className="truncate text-xs font-medium text-ink-muted">
            今日复利工作台
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden lg:inline-flex">
            <ThemeToggleButton variant="compact" />
          </span>

          <SegmentedTabs
            idPrefix="today-view"
            ariaLabel="今日工作台视图切换"
            value={todaySubTab}
            onChange={onChangeTodaySubTab}
            fullWidthOnMobile
            items={[
              {
                id: 'action',
                label: '今日行动',
                icon: <Zap className="h-3.5 w-3.5" />,
                badge:
                  completedPillarsCount < 4
                    ? `${completedPillarsCount}/4`
                    : '满贯',
                badgeTone: completedPillarsCount >= 4 ? 'mint' : 'amber',
              },
              {
                id: 'stats',
                label: '统计与回顾',
                icon: <BarChart3 className="h-3.5 w-3.5" />,
                badge: todayStatsBadge.text,
                badgeTone: todayStatsBadge.tone,
              },
            ]}
          />
        </div>
      </header>

      {/* ====================================================== */}
      {/* TAB 1: 今日行动 (Sage Warm 1-Screen Cockpit)           */}
      {/* ====================================================== */}
      {todaySubTab === 'action' ? (
        <>
          <div
            role="tabpanel"
            id="today-view-panel-action"
            aria-labelledby="today-view-tab-action"
            className="space-y-2"
          >
            {/* 0. Compact Weekly If-Then Commitments Top Ribbon (renders null when empty; collapsed single row when populated) */}
            <WeeklyCommitmentsBar mode="compact" onToast={onTabToast} />

            {/* 1. Signature Deep Pine Teal Hero Card */}
            <TodayHeroCard
              dashboard={dashboard}
              completedPillarsCount={completedPillarsCount}
              totalFocusedMinutes={totalFocusedMinutes}
              totalTargetMinutes={totalTargetMinutes}
              xpPercent={xpPercent}
              todayXp={todayXp}
              isPerfect={isPerfect}
              onOpenWeeklyReview={() =>
                onOpenVault({ view: 'weekly', date: null })
              }
            />

            {/* 2. Four-Color SVG Rings + Compact 7-Day Check-In Dots */}
            <TodayRingsAndWeekStrip
              dashboard={dashboard}
              pillarMetrics={pillarMetrics}
              todayXpTotal={todayXp.totalTodayXp}
              onSelectTab={onSelectTab}
              onPrefetchTab={onPrefetchTab}
            />

            {/* 2.5 Optional Never Miss Twice + If-Then Cue 1-Line Strip */}
            <AtomicHabitsCockpit
              mode="action"
              dashboard={dashboard}
              context={sidebarContext}
              codingMicroNotesCount={codingMicroNotesCount}
              onSelectTab={onSelectTab}
              onStartFocus={onStartFocus}
              onOpenVault={onOpenVaultDefault}
              onOpenBlindBox={onOpenBlindBox}
              onToast={onTabToast}
            />

            {/* 3. Four Pastel 3D Illustration Pillar Cards */}
            <section
              aria-label="四大支柱快切卡"
              className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3"
            >
              {pillarMetrics.map(({ pillarKey, meta, prog, metric }) => {
                const spec = V11_PILLAR_ASSETS[pillarKey];
                const icebreaker = TWO_MINUTE_ICEBREAKERS[pillarKey];
                const isThisTimerActive =
                  isTimerActive && activePomodoroPillar === pillarKey;
                const focused = prog?.focused_minutes ?? 0;
                const target = prog?.target_minutes ?? 60;
                const remainingMins = Math.max(0, target - focused);

                let statusBadge: {
                  label: string;
                  className: string;
                  kind: 'done' | 'live' | 'progress' | 'idle';
                };

                if (metric.timeGoalCompleted) {
                  statusBadge = {
                    label: '已达标',
                    className:
                      'border-mint-accent/30 bg-white/85 text-mint-ink dark:border-mint-accent/35 dark:bg-mint-accent/14',
                    kind: 'done',
                  };
                } else if (metric.completed) {
                  statusBadge = {
                    label: '已破冰',
                    className:
                      'border-mint-accent/30 bg-white/85 text-mint-ink dark:border-mint-accent/35 dark:bg-mint-accent/14',
                    kind: 'done',
                  };
                } else if (isThisTimerActive) {
                  statusBadge = {
                    label: '专注中',
                    className:
                      'border-amber-accent/40 bg-white/90 text-amber-ink dark:border-amber-accent/35 dark:bg-amber-accent/15',
                    kind: 'live',
                  };
                } else if (focused > 0 && remainingMins > 0) {
                  statusBadge = {
                    label: `差 ${remainingMins}m`,
                    className: `bg-white/80 dark:bg-well ${meta.accentBorder} ${meta.accentText}`,
                    kind: 'progress',
                  };
                } else {
                  statusBadge = {
                    label: pillarKey === 'fitness' ? '待开练' : '未开始',
                    className:
                      'border-hairline bg-white/80 text-ink-muted dark:border-white/[0.08] dark:bg-well dark:text-ink-2',
                    kind: 'idle',
                  };
                }

                return (
                  <article
                    key={pillarKey}
                    onMouseEnter={() => onPrefetchTab(pillarKey)}
                    onTouchStart={() => onPrefetchTab(pillarKey)}
                    className={`group relative flex min-w-0 flex-col justify-between rounded-[20px] border p-2.5 shadow-[0_4px_20px_rgba(29,62,66,0.05)] transition-[border-color,box-shadow] duration-150 sm:p-3 dark:border-b-[3px] dark:border-b-black/48 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.09),0_12px_28px_-14px_rgba(4,6,14,0.64)] ${spec.cardClass} ${
                      isThisTimerActive
                        ? 'ring-2 ring-[var(--brand-amber)]/70 dark:ring-amber-accent/55'
                        : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectTab(pillarKey)}
                      aria-label={`进入${meta.label}专栏`}
                      className="w-full text-left focus-visible:rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-teal/45 dark:focus-visible:ring-amber-accent/60"
                    >
                      {/* Header + Seamless 3D Clay Illustration */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-[13.5px] font-extrabold tracking-tight text-ink">
                              {meta.shortLabel}
                            </span>
                            <span
                              className={`inline-flex shrink-0 items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-[9.5px] font-bold leading-none tabular-nums ${statusBadge.className}`}
                            >
                              {statusBadge.kind === 'done' && (
                                <Check className="h-2.5 w-2.5 stroke-[2.8]" />
                              )}
                              {statusBadge.kind === 'live' && (
                                <span
                                  aria-hidden="true"
                                  className="live-pulse-dot h-1.5 w-1.5 rounded-full bg-[var(--brand-amber)] text-[var(--brand-amber)]"
                                />
                              )}
                              <span>{statusBadge.label}</span>
                            </span>
                          </div>

                          <div className="flex items-baseline gap-1 tabular-nums">
                            <span className="font-mono text-[20px] font-extrabold leading-none tracking-[-0.03em] text-ink sm:text-[22px]">
                              {metric.primaryValue}
                            </span>
                            {metric.primaryUnit && (
                              <span className="font-mono text-[11px] font-semibold text-ink-muted">
                                {metric.primaryUnit}
                              </span>
                            )}
                          </div>
                        </div>

                        <PillarIllustrationBadge
                          pillar={pillarKey}
                          size="lg"
                          seamless
                        />
                      </div>

                      {/* Sleek Progress Track */}
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-brand-teal/[0.09] dark:border dark:border-white/[0.06] dark:bg-well">
                        <div
                          className={`h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none ${meta.barColor}`}
                          style={{
                            width: `${metric.barPercent}%`,
                          }}
                        />
                      </div>

                      {/* 1-Glance Next Action + Hidden Items Telemetry */}
                      <div className="mt-1.5 flex items-center justify-between gap-1.5">
                        <p
                          title={pillarPreviews[pillarKey].nextAction}
                          className="min-w-0 flex-1 truncate text-[11px] font-medium text-ink-2"
                        >
                          {pillarPreviews[pillarKey].nextAction}
                        </p>
                        {pillarPreviews[pillarKey].hiddenCountText && (
                          <span
                            className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-bold leading-none tabular-nums ${
                              pillarPreviews[pillarKey].hiddenCountTone ===
                              'alert'
                                ? 'bg-coral-accent/15 text-coral-ink dark:bg-coral-accent/18'
                                : pillarPreviews[pillarKey].hiddenCountTone ===
                                    'amber'
                                  ? 'bg-amber-accent/16 text-amber-ink'
                                  : pillarPreviews[pillarKey]
                                        .hiddenCountTone === 'mint'
                                    ? 'bg-mint-accent/15 text-mint-ink dark:bg-mint-accent/16'
                                    : 'bg-brand-teal/[0.08] text-ink-muted dark:bg-white/[0.06]'
                            }`}
                          >
                            {pillarPreviews[pillarKey].hiddenCountText}
                          </span>
                        )}
                      </div>
                    </button>

                    {/* Footer Actions: Enter ↗ + 2m Quick Start */}
                    <div className="mt-2 flex items-center justify-between gap-1.5">
                      <button
                        type="button"
                        onClick={() => onSelectTab(pillarKey)}
                        className="inline-flex min-h-[40px] items-center gap-0.5 text-[11px] font-semibold text-ink-muted transition hover:text-ink sm:min-h-[26px]"
                      >
                        <span>进入</span>
                        <ArrowUpRight className="h-3 w-3 transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onStartFocus(pillarKey, 2)}
                        title={`2 分钟破冰版：${icebreaker.microAction}`}
                        aria-label={`开始${meta.shortLabel} 2 分钟启动`}
                        className={`inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1 rounded-[10px] px-2.5 text-[11px] font-bold sm:min-h-[28px] ${
                          isThisTimerActive
                            ? 'btn-mint'
                            : 'btn-secondary text-ink'
                        }`}
                      >
                        <Play
                          className={`h-2.5 w-2.5 shrink-0 fill-current ${
                            isThisTimerActive ? '' : meta.accentText
                          }`}
                        />
                        <span className="whitespace-nowrap">
                          {isThisTimerActive ? '进行中' : '2m 启动'}
                        </span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </section>

            {/* 4. Compact 10-Second Quick Checkin Bar */}
            <TodayActionDock
              dashboard={dashboard}
              context={sidebarContext}
              onSelectTab={onSelectTab}
              onStartFocus={onStartFocus}
              onOpenQuickCapture={onOpenQuickCapture}
              onQuickCheckin={onQuickCheckin}
            />

            {/* 5. Collapsible 1-Line Review Blind Box Strip */}
            <ReviewBlindBox
              sectionId="review-blind-box"
              defaultCollapsed
              forceExpandSignal={focusBlindBoxSeq}
              highlighted={blindBoxHighlighted}
              refreshSignal={reviewsRefreshSignal}
              onReviewed={onReviewDone}
              onSummaryChange={sidebarContext.applyLiveReviewSummary}
              onUnauthorized={onUnauthorized}
              onOpenSettings={onOpenIntegrationsSettings}
              onOpenVault={onOpenVaultDefault}
              onNotify={onNotify}
            />

            {/* 6. Compact 「本栏还有」 Quick-Jump Preview Dock */}
            <SubViewQuickDock
              ariaLabel="今日工作台更多功能直达"
              items={[
                {
                  id: 'today-stats-heatmap',
                  label: '90天热力图 & 7日趋势',
                  detail:
                    weeklyLogsTotal > 0
                      ? `本周 ${weeklyLogsTotal} 条战果`
                      : '查看复利轨迹',
                  badge:
                    dashboard.today_loot.length > 0
                      ? `今日 ${dashboard.today_loot.length}条`
                      : '图表',
                  badgeTone:
                    dashboard.today_loot.length > 0 ? 'mint' : 'muted',
                  icon: <BarChart3 className="h-3.5 w-3.5 text-amber-accent" />,
                  onClick: () => onChangeTodaySubTab('stats'),
                },
                {
                  id: 'today-identity-votes',
                  label: '身份投票 & 周承诺',
                  detail: '原子习惯闭环与 If-Then',
                  badge:
                    todayIdentityVotesCount > 0
                      ? `+${todayIdentityVotesCount}票`
                      : '闭环',
                  badgeTone: todayIdentityVotesCount > 0 ? 'amber' : 'muted',
                  icon: <Zap className="h-3.5 w-3.5 text-sky-accent" />,
                  onClick: () => onChangeTodaySubTab('stats'),
                },
                {
                  id: 'today-vault-jump',
                  label: '复利资产库 & 周复盘',
                  detail: '档案检索与 14 日环比',
                  badge:
                    sidebarContext.reviews.dueCount > 0
                      ? `${sidebarContext.reviews.dueCount}到期`
                      : '档案',
                  badgeTone:
                    sidebarContext.reviews.dueCount > 0 ? 'alert' : 'default',
                  icon: <Library className="h-3.5 w-3.5 text-mint-accent" />,
                  onClick: onOpenVaultDefault,
                },
              ]}
            />
          </div>
          <div
            role="tabpanel"
            id="today-view-panel-stats"
            aria-labelledby="today-view-tab-stats"
            hidden
          />
        </>
      ) : (
        /* ====================================================== */
        /* TAB 2: 统计与回顾 (Full Analytics + Review + Habits)    */
        /* ====================================================== */
        <>
          <div
            role="tabpanel"
            id="today-view-panel-action"
            aria-labelledby="today-view-tab-action"
            hidden
          />
          <div
            role="tabpanel"
            id="today-view-panel-stats"
            aria-labelledby="today-view-tab-stats"
            className="space-y-4"
          >
            <ReviewBlindBox
              sectionId="review-blind-box"
              highlighted={blindBoxHighlighted}
              refreshSignal={reviewsRefreshSignal}
              onReviewed={onReviewDone}
              onSummaryChange={sidebarContext.applyLiveReviewSummary}
              onUnauthorized={onUnauthorized}
              onOpenSettings={onOpenIntegrationsSettings}
              onOpenVault={onOpenVaultDefault}
              onNotify={onNotify}
            />

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
              <div className="min-w-0 space-y-4">
                <MotivationPanel
                  dashboard={dashboard}
                  sections="loot"
                  onOpenQuickLoot={onOpenQuickFitnessLoot}
                  onOpenVault={onOpenVaultDefault}
                />

                <MotivationPanel
                  dashboard={dashboard}
                  sections="weekly"
                  onOpenQuickLoot={onOpenQuickFitnessLoot}
                />

                <WeeklyCommitmentsBar mode="full" onToast={onTabToast} />
              </div>

              <div className="min-w-0 space-y-4">
                <MotivationPanel
                  dashboard={dashboard}
                  sections="heatmap_studio"
                  onOpenQuickLoot={onOpenQuickFitnessLoot}
                  onInspectDate={onInspectHeatmapDate}
                />

                <AtomicHabitsCockpit
                  mode="stats"
                  dashboard={dashboard}
                  context={sidebarContext}
                  codingMicroNotesCount={codingMicroNotesCount}
                  onSelectTab={onSelectTab}
                  onStartFocus={onStartFocus}
                  onOpenVault={onOpenVaultDefault}
                  onOpenBlindBox={onOpenBlindBox}
                  onToast={onTabToast}
                />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
