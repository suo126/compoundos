'use client';

import { memo } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  BookMarked,
  Brain,
  Check,
  Compass,
  Dumbbell,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
} from 'lucide-react';
import {
  computeKnowledgeLoopStats,
  computeWeeklyLogsCountFromHeatmap,
  resolvePendingDraftsTargetTab,
} from '@/lib/atomic-habits';
import type {
  DailyCorePillar,
  DashboardData,
  NavTab,
  SettingsSectionTab,
  SyncChannelResult,
  SyncStatus,
} from '@/types/compound';
import { SPLIT_META } from '@/lib/fitness-split-meta';
import type { PomodoroState } from '@/lib/pomodoro-store';
import { CompoundBrandGlyph, FlameStreakSvg } from '@/components/TactileIcons';
import { ThemeToggleButton } from '@/components/ThemeToggleButton';
import {
  PILLAR_META,
  getSidebarPillarStatText,
  type TodayXpSummary,
} from '@/lib/ui-meta';
import { SidebarFocusPlayer } from './SidebarFocusPlayer';
import type { SidebarContextData } from './useSidebarContext';

export interface SidebarNavItem {
  id: NavTab;
  label: string;
  title: string;
  pillar?: DailyCorePillar;
  icon: LucideIcon;
}

interface DesktopSidebarProps {
  navItems: readonly SidebarNavItem[];
  activeTab: NavTab;
  dashboard: DashboardData;
  clampedProgress: number;
  isPerfect: boolean;
  xpPercent: number;
  todayXp: TodayXpSummary;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  onSelectTab: (tab: NavTab) => void;
  onPrefetchTab?: (tab: NavTab) => void;
  onOpenCheckout: () => void;
  onOpenBlindBox: () => void;
  onOpenVault?: () => void;
  onOpenSettings: (section?: SettingsSectionTab) => void;
  codingMicroNotesCount?: number;
  context: SidebarContextData;
  sessionSyncStatus: SyncStatus | null;
  persistedSyncStatus: SyncStatus | null;
  /** True while a checkout sync request is actively in flight */
  syncing?: boolean;
  pomodoroState: PomodoroState;
  onPomodoroPlay: () => void;
  onPomodoroPause: () => void;
  onPomodoroFinishEarly?: () => void;
  onPomodoroDismiss?: () => void;
  onOpenPomodoroModal: () => void;
}

type SyncIndicatorTone =
  | 'online'
  | 'connected'
  | 'warning'
  | 'error'
  | 'unconfigured'
  | 'pending'
  | 'checking'
  | 'syncing';

interface ResolvedSyncRow {
  id: 'notion' | 'sheets' | 'docs';
  name: string;
  label: string;
  tone: SyncIndicatorTone;
  tooltip: string;
}

function mapChannelResultToRow(
  id: 'notion' | 'sheets' | 'docs',
  name: string,
  result: SyncChannelResult,
): ResolvedSyncRow {
  if (result.status === 'ok') {
    return {
      id,
      name,
      label: '在线',
      tone: 'online',
      tooltip: `${name}：最近一次结账同步成功 · 点击查看通道配置`,
    };
  }
  if (result.status === 'error') {
    return {
      id,
      name,
      label: '异常',
      tone: 'error',
      tooltip: `${name}：${result.error || '同步失败'} · 点击查看通道配置`,
    };
  }
  return {
    id,
    name,
    label: '未配置',
    tone: 'unconfigured',
    tooltip: `${name}：${result.error || '服务端环境变量未配置'} · 点击查看配置指引`,
  };
}

function resolveSyncRows(params: {
  sessionSyncStatus: SyncStatus | null;
  persistedSyncStatus: SyncStatus | null;
  context: SidebarContextData;
  dashboard: DashboardData;
  syncing?: boolean;
}): ResolvedSyncRow[] {
  const { sessionSyncStatus, persistedSyncStatus, context, dashboard, syncing } =
    params;

  if (syncing) {
    return [
      {
        id: 'notion',
        name: 'Notion',
        label: '同步中',
        tone: 'syncing',
        tooltip: 'Notion 知识卡片正在并发同步…',
      },
      {
        id: 'sheets',
        name: 'Google Sheets',
        label: '同步中',
        tone: 'syncing',
        tooltip: 'Google Sheets 流水账正在并发同步…',
      },
      {
        id: 'docs',
        name: 'Google Docs',
        label: '同步中',
        tone: 'syncing',
        tooltip: 'Google Docs 月度复盘正在并发同步…',
      },
    ];
  }

  const hasTodayNotionUrl = dashboard.today_loot.some((item) =>
    Boolean(item.notion_url),
  );
  const hasTodayDocRef = dashboard.today_loot.some((item) =>
    Boolean(item.doc_ref),
  );

  // 1. Notion: in-session checkout > live /api/reviews notion_configured probe > cached checkout > historical ref
  let notionRow: ResolvedSyncRow;
  if (sessionSyncStatus?.notion) {
    notionRow = mapChannelResultToRow(
      'notion',
      'Notion',
      sessionSyncStatus.notion,
    );
  } else if (
    !context.reviews.loading &&
    context.reviews.notionConfigured !== null
  ) {
    if (context.reviews.notionConfigured && !context.reviews.notionWarning) {
      notionRow = {
        id: 'notion',
        name: 'Notion',
        label: '在线',
        tone: 'online',
        tooltip: 'Notion 知识库已连通（实时盲盒查询正常）· 点击查看通道配置',
      };
    } else if (context.reviews.notionConfigured && context.reviews.notionWarning) {
      notionRow = {
        id: 'notion',
        name: 'Notion',
        label: '待排查',
        tone: 'warning',
        tooltip: `Notion：${context.reviews.notionWarning} · 点击查看通道配置`,
      };
    } else {
      notionRow = {
        id: 'notion',
        name: 'Notion',
        label: '未配置',
        tone: 'unconfigured',
        tooltip: 'Notion 尚未配置服务端环境变量 · 点击查看配置指引',
      };
    }
  } else if (persistedSyncStatus?.notion) {
    notionRow = mapChannelResultToRow(
      'notion',
      'Notion',
      persistedSyncStatus.notion,
    );
  } else if (hasTodayNotionUrl || context.hasVerifiedNotionUrl) {
    notionRow = {
      id: 'notion',
      name: 'Notion',
      label: '已接入',
      tone: 'connected',
      tooltip: '已检测到 Notion 同步归档记录 · 点击查看通道配置',
    };
  } else if (context.reviews.loading) {
    notionRow = {
      id: 'notion',
      name: 'Notion',
      label: '检测中',
      tone: 'checking',
      tooltip: '正在检测 Notion 连通状态…',
    };
  } else {
    notionRow = {
      id: 'notion',
      name: 'Notion',
      label: '待检测',
      tone: 'pending',
      tooltip: '首次结账后将同步检测状态 · 点击查看配置指引',
    };
  }

  // 2. Google Sheets: in-session checkout > cached checkout > honest pending (never fake green)
  let sheetsRow: ResolvedSyncRow;
  if (sessionSyncStatus?.sheets) {
    sheetsRow = mapChannelResultToRow(
      'sheets',
      'Google Sheets',
      sessionSyncStatus.sheets,
    );
  } else if (persistedSyncStatus?.sheets) {
    sheetsRow = mapChannelResultToRow(
      'sheets',
      'Google Sheets',
      persistedSyncStatus.sheets,
    );
  } else {
    sheetsRow = {
      id: 'sheets',
      name: 'Google Sheets',
      label: '待检测',
      tone: 'pending',
      tooltip: 'Google Sheets 流水账将于下次结账后检测状态 · 点击查看配置指引',
    };
  }

  // 3. Google Docs: in-session checkout > cached checkout > real doc_ref proof > honest pending
  let docsRow: ResolvedSyncRow;
  if (sessionSyncStatus?.docs) {
    docsRow = mapChannelResultToRow(
      'docs',
      'Google Docs',
      sessionSyncStatus.docs,
    );
  } else if (persistedSyncStatus?.docs) {
    docsRow = mapChannelResultToRow(
      'docs',
      'Google Docs',
      persistedSyncStatus.docs,
    );
  } else if (hasTodayDocRef || context.hasVerifiedDocRef) {
    docsRow = {
      id: 'docs',
      name: 'Google Docs',
      label: '已接入',
      tone: 'connected',
      tooltip: '已检测到 Google Docs 复盘归档记录 · 点击查看通道配置',
    };
  } else {
    docsRow = {
      id: 'docs',
      name: 'Google Docs',
      label: '待检测',
      tone: 'pending',
      tooltip: 'Google Docs 归档将于下次结账后检测状态 · 点击查看配置指引',
    };
  }

  return [notionRow, sheetsRow, docsRow];
}

function getSyncDotClass(tone: SyncIndicatorTone): string {
  switch (tone) {
    case 'online':
      return 'bg-mint-accent';
    case 'connected':
      return 'bg-mint-accent/80';
    case 'warning':
      return 'bg-amber-accent';
    case 'error':
      return 'bg-coral-accent';
    case 'syncing':
    case 'checking':
      return 'live-pulse-dot bg-amber-accent text-amber-accent';
    case 'unconfigured':
    case 'pending':
    default:
      return 'bg-ink-muted/45';
  }
}

export const DesktopSidebar = memo(function DesktopSidebar({
  navItems,
  activeTab,
  dashboard,
  clampedProgress,
  isPerfect,
  xpPercent,
  todayXp,
  collapsed,
  onToggleCollapsed,
  onSelectTab,
  onPrefetchTab,
  onOpenCheckout,
  onOpenBlindBox,
  onOpenVault,
  onOpenSettings,
  codingMicroNotesCount = 0,
  context,
  sessionSyncStatus,
  persistedSyncStatus,
  syncing = false,
  pomodoroState,
  onPomodoroPlay,
  onPomodoroPause,
  onPomodoroFinishEarly,
  onPomodoroDismiss,
  onOpenPomodoroModal,
}: DesktopSidebarProps) {
  const syncRows = resolveSyncRows({
    sessionSyncStatus,
    persistedSyncStatus,
    context,
    dashboard,
    syncing,
  });

  const syncHasError = syncRows.some((row) => row.tone === 'error');
  const syncHasOnline = syncRows.some(
    (row) => row.tone === 'online' || row.tone === 'connected',
  );
  const syncIsActive =
    syncing ||
    syncRows.some((row) => row.tone === 'syncing' || row.tone === 'checking');

  const weeklyLogsCount = computeWeeklyLogsCountFromHeatmap(
    dashboard.heatmap_90d,
  );
  const loopStats = computeKnowledgeLoopStats({
    pendingInboxCount: context.pendingInboxCount,
    codingMicroNotesCount,
    weeklyLogsCount,
    dueReviewsCount: context.reviews.dueCount,
  });

  // Tiny circular XP ring geometry (footer)
  const xpRingRadius = 7.5;
  const xpRingCircumference = 2 * Math.PI * xpRingRadius;
  const xpRingOffset = xpRingCircumference * (1 - xpPercent / 100);
  const xpTooltip = `Lv.${dashboard.stats.level} · 当前等级进度 ${xpPercent}% · 今日 +${todayXp.totalTodayXp} XP · 连胜 ${dashboard.stats.current_streak} 天 · 护盾 ${dashboard.stats.shield_remaining}`;

  return (
    <aside
      aria-label="主导航侧边栏"
      className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-hairline bg-rail shadow-[2px_0_18px_rgba(29,62,66,0.035)] transition-[width] duration-200 ease-out dark:shadow-none lg:flex ${
        collapsed ? 'w-16' : 'w-[244px]'
      }`}
    >
      {/* ================================================================== */}
      {/* 1. TOP BRAND ROW + COLLAPSE TOGGLE + PRIMARY CTA                   */}
      {/* ================================================================== */}
      {collapsed ? (
        <div className="flex shrink-0 flex-col items-center gap-2 px-2 pb-2.5 pt-4">
          <button
            type="button"
            onClick={() => onSelectTab('today')}
            title="CompoundOS · 返回今日工作台"
            aria-label="CompoundOS · 返回今日工作台"
            className="rounded-[10px] transition hover:brightness-105 active:scale-95"
          >
            <CompoundBrandGlyph className="h-8 w-8" />
          </button>

          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label="展开侧边栏"
            aria-expanded={false}
            title="展开侧边栏"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-[var(--surface-tint-hover)] hover:text-ink"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onOpenCheckout}
            aria-label="结账 / 快记 (⌘K)"
            title="结账 / 快记 (⌘K)"
            className="btn-primary v13-shimmer-border v13-jelly mt-0.5 flex h-9 w-9 items-center justify-center rounded-[11px] text-white"
          >
            <Plus className="h-4 w-4 stroke-[2.5] text-white" />
          </button>
        </div>
      ) : (
        <div className="shrink-0">
          {/* Brand Lockup + Subtle Collapse Button */}
          <div className="flex items-center justify-between gap-2 px-3.5 pb-1.5 pt-3">
            <button
              type="button"
              onClick={() => onSelectTab('today')}
              title="返回今日工作台"
              className="flex min-w-0 items-center gap-2 rounded-lg text-left transition hover:opacity-90"
            >
              <CompoundBrandGlyph className="h-6 w-6" />
              <span className="truncate text-[14.5px] font-bold tracking-[-0.02em] text-ink">
                CompoundOS
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label="收起侧边栏"
              aria-expanded={true}
              title="收起为图标轨"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-[var(--surface-tint-hover)] hover:text-ink"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </div>

          {/* Primary CTA (+ 结账 / 快记 ⌘K) */}
          <div className="px-3 pb-1.5 pt-0.5">
            <button
              type="button"
              onClick={onOpenCheckout}
              title="打开结账与快记弹窗 (⌘K)"
              className="btn-primary v13-shimmer-border v13-jelly flex h-9 w-full items-center justify-between gap-2 rounded-[11px] px-2.5 text-white"
            >
              <span className="flex min-w-0 items-center gap-1.5">
                <Plus className="h-3.5 w-3.5 shrink-0 stroke-[2.5] text-white" />
                <span className="truncate text-[12.5px] font-bold tracking-[-0.01em] text-white">
                  结账 / 快记
                </span>
              </span>
              <kbd className="shrink-0 rounded-[5px] border border-hairline-strong bg-black/20 px-1.5 py-[2px] font-mono text-[9.5px] font-semibold leading-none text-white/95">
                ⌘K
              </kbd>
            </button>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* SCROLLABLE MIDDLE RAIL: PRIMARY NAV + 当前进行中 + 同步通道        */}
      {/* ================================================================== */}
      <div
        className={`flex-1 overflow-y-auto ${collapsed ? 'px-2 py-1' : 'px-2.5 py-0.5'}`}
      >
        {/* 2. PRIMARY NAVIGATION (6 Tactile Capsules) */}
        <nav aria-label="核心工作区导航">
          <div className={collapsed ? 'flex flex-col items-center gap-1' : 'space-y-0.5'}>
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const pillarProgress = item.pillar
                ? dashboard.pillars[item.pillar]
                : null;
              const isCompleted = Boolean(pillarProgress?.completed);
              const pillarMeta = item.pillar ? PILLAR_META[item.pillar] : null;
              const sidebarStat = item.pillar
                ? getSidebarPillarStatText(
                    item.pillar,
                    pillarProgress ?? undefined,
                    dashboard.today_loot,
                  )
                : null;

              if (collapsed) {
                const collapsedTooltip =
                  item.id === 'today'
                    ? `${item.label} · 4 大支柱达成 ${clampedProgress}%`
                    : item.id === 'vault'
                      ? `${item.label} · 档案检索与周复盘 (⌘J)`
                      : `${item.label}${sidebarStat ? ` · ${sidebarStat}` : ''}${
                          isCompleted ? '（已达标）' : ''
                        }`;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => onPrefetchTab?.(item.id)}
                    onFocus={() => onPrefetchTab?.(item.id)}
                    onClick={() => onSelectTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={collapsedTooltip}
                    title={collapsedTooltip}
                    className={`relative flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
                      isActive
                        ? 'border border-brand-teal bg-brand-teal text-white shadow-[0_4px_10px_-4px_rgba(29,62,66,0.35)] dark:border-white/[0.1] dark:border-b-2 dark:border-b-black/50 dark:bg-surface dark:text-ink dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                        : 'border border-transparent text-ink-muted hover:bg-[var(--surface-tint-hover)] hover:text-ink'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 ${
                        isActive
                          ? 'text-[var(--brand-amber)] dark:text-amber-accent'
                          : ''
                      }`}
                      strokeWidth={isActive ? 2.1 : 1.75}
                    />
                    {(item.id === 'today' ? isPerfect : isCompleted) && (
                      <span
                        aria-hidden="true"
                        className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-mint-accent"
                      />
                    )}
                  </button>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => onPrefetchTab?.(item.id)}
                  onFocus={() => onPrefetchTab?.(item.id)}
                  onClick={() => onSelectTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`group flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-[4.5px] text-left text-[12.5px] transition-colors ${
                    isActive
                      ? 'border border-brand-teal bg-brand-teal font-semibold text-white shadow-[0_4px_12px_-4px_rgba(29,62,66,0.3)] dark:border-white/[0.1] dark:border-b-2 dark:border-b-black/50 dark:bg-surface dark:text-ink dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                      : 'border border-transparent font-medium text-ink-2 hover:bg-[var(--surface-tint-hover)] hover:text-ink'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 shrink-0 transition-colors ${
                        isActive
                          ? 'text-[var(--brand-amber)] dark:text-amber-accent'
                          : 'text-ink-muted group-hover:text-ink'
                      }`}
                      strokeWidth={isActive ? 2.1 : 1.75}
                    />
                    <span className="truncate">{item.label}</span>
                    {pillarMeta && (
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${pillarMeta.dotColor} ${
                          isActive ? 'opacity-100 ring-1 ring-white/40' : 'opacity-75'
                        }`}
                      />
                    )}
                  </span>

                  {item.id === 'today' ? (
                    <span
                      title={`4 大支柱达成 ${clampedProgress}%`}
                      className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums ${
                        isActive
                          ? 'text-[#F8D48B]'
                          : isPerfect
                            ? 'text-mint-ink'
                            : 'text-ink-muted'
                      }`}
                    >
                      {clampedProgress}%
                    </span>
                  ) : item.id === 'vault' ? (
                    <kbd
                      className={`shrink-0 rounded-[5px] border px-1 py-[2px] font-mono text-[9.5px] font-semibold leading-none ${
                        isActive
                          ? 'border-hairline-strong bg-[var(--surface-tint-badge)] text-white/90'
                          : 'border-hairline bg-[var(--surface-tint-soft)] text-ink-muted'
                      }`}
                    >
                      ⌘J
                    </kbd>
                  ) : isCompleted && sidebarStat ? (
                    <span
                      title={`今日已达标 · ${sidebarStat}`}
                      className={`inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-medium tabular-nums ${
                        isActive ? 'text-[#A5E8CE]' : 'text-mint-ink'
                      }`}
                    >
                      <Check className="h-3 w-3 shrink-0 stroke-[2.6]" />
                      <span>{sidebarStat}</span>
                    </span>
                  ) : sidebarStat ? (
                    <span
                      className={`shrink-0 font-mono text-[11px] tabular-nums ${
                        isActive ? 'text-white/85' : 'text-ink-muted'
                      }`}
                    >
                      {sidebarStat}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </nav>

        {/* 3. MIDDLE CONTEXT ZONE: 「当前进行中」 */}
        {collapsed ? (
          <div className="mt-3 flex flex-col items-center border-t border-hairline pt-3">
            <button
              type="button"
              onClick={onOpenBlindBox}
              aria-label={
                context.reviews.dueCount > 0
                  ? `旧知盲盒 · ${context.reviews.dueCount} 张待复习`
                  : '旧知盲盒'
              }
              title={
                context.reviews.dueCount > 0
                  ? `旧知盲盒 · ${context.reviews.dueCount} 张待复习（点击进入复习）`
                  : '旧知盲盒 · 点击查看复习队列'
              }
              className="relative flex h-9 w-9 items-center justify-center rounded-xl text-ink-muted transition-colors hover:bg-[var(--surface-tint-hover)] hover:text-ink"
            >
              <Brain className="h-4 w-4" strokeWidth={1.75} />
              {context.reviews.dueCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-accent ring-2 ring-rail"
                />
              )}
            </button>
          </div>
        ) : (
          <section
            aria-label="当前进行中"
            className="mt-1.5 border-t border-hairline pt-1.5"
          >
            <div className="px-2 pb-0.5 text-[10px] font-semibold text-ink-muted">
              当前进行中
            </div>

            <div className="space-y-0">
              {/* Row 1: 旧知盲盒 */}
              <button
                type="button"
                onClick={onOpenBlindBox}
                title={
                  context.reviews.dueCount > 0
                    ? `有 ${context.reviews.dueCount} 张旧知卡片待复习 · 点击打开盲盒`
                    : '查看今日旧知盲盒'
                }
                className="group flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-surface/70"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Brain
                    className={`h-3.5 w-3.5 shrink-0 transition-colors ${
                      context.reviews.dueCount > 0
                        ? 'text-amber-ink'
                        : 'text-ink-muted group-hover:text-ink'
                    }`}
                  />
                  <span className="truncate text-[11.5px] font-medium text-ink-2 group-hover:text-ink">
                    旧知盲盒
                  </span>
                </span>

                {context.reviews.loading ? (
                  <span
                    aria-hidden="true"
                    className="h-3 w-10 shrink-0 animate-pulse rounded bg-[var(--surface-tint-soft)]"
                  />
                ) : context.reviews.dueCount > 0 ? (
                  <span className="shrink-0 rounded-md border border-amber-accent/30 bg-amber-accent/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none tabular-nums text-amber-ink">
                    {context.reviews.dueCount} 待复习
                  </span>
                ) : context.reviews.configured === false ? (
                  <span className="shrink-0 text-[10.5px] text-ink-muted">
                    未接入
                  </span>
                ) : (
                  <span className="shrink-0 text-[10.5px] text-ink-muted">
                    暂无
                  </span>
                )}
              </button>

              {/* Row 2: 在读书籍 (Compact 1-Line) */}
              <button
                type="button"
                onClick={() => onSelectTab('reading')}
                title={
                  context.activeBook
                    ? `在读书籍：《${context.activeBook.title}》 · 点击前往阅读`
                    : '前往阅读书架添加在读书籍'
                }
                className="group flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-surface/70"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <BookMarked className="h-3.5 w-3.5 shrink-0 text-ink-muted transition-colors group-hover:text-amber-ink" />
                  {context.readingLoading ? (
                    <span
                      aria-hidden="true"
                      className="h-3 w-20 animate-pulse rounded bg-[var(--surface-tint-soft)]"
                    />
                  ) : context.activeBook ? (
                    <span className="truncate text-[11.5px] font-medium text-ink-2 group-hover:text-ink">
                      《{context.activeBook.title}》
                    </span>
                  ) : (
                    <span className="truncate text-[11.5px] text-ink-muted group-hover:text-ink-2">
                      在读书籍
                    </span>
                  )}
                </span>
                {!context.readingLoading && !context.activeBook && (
                  <span className="shrink-0 text-[10.5px] text-ink-muted">添加</span>
                )}
              </button>

              {/* Row 3: 编程下一课 (Compact 1-Line) */}
              <button
                type="button"
                onClick={() => onSelectTab('coding')}
                title={
                  context.nextMilestone
                    ? `编程下一课：${context.nextMilestone.title}（${context.nextMilestone.phase}）· 点击前往编程`
                    : '前往编程工作台查看学习路线'
                }
                className="group flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-surface/70"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Compass className="h-3.5 w-3.5 shrink-0 text-ink-muted transition-colors group-hover:text-violet-ink" />
                  {context.codingLoading ? (
                    <span
                      aria-hidden="true"
                      className="h-3 w-24 animate-pulse rounded bg-[var(--surface-tint-soft)]"
                    />
                  ) : context.nextMilestone ? (
                    <span className="truncate text-[11.5px] font-medium text-ink-2 group-hover:text-ink">
                      {context.nextMilestone.title}
                    </span>
                  ) : context.allMilestonesDone ? (
                    <span className="truncate text-[11.5px] font-medium text-mint-ink">
                      编程全通关
                    </span>
                  ) : (
                    <span className="truncate text-[11.5px] text-ink-muted group-hover:text-ink-2">
                      编程路线
                    </span>
                  )}
                </span>
                {!context.codingLoading && context.nextMilestone?.status === 'in_progress' ? (
                  <span className="shrink-0 text-[10px] font-semibold text-amber-ink">
                    进行中
                  </span>
                ) : !context.codingLoading && !context.nextMilestone && !context.allMilestonesDone ? (
                  <span className="shrink-0 text-[10.5px] text-ink-muted">规划</span>
                ) : null}
              </button>

              {/* Row 4: 今日分化与体能 */}
              <button
                type="button"
                onClick={() => onSelectTab('fitness')}
                title="前往体能健身工作台"
                className="group flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left transition-colors hover:bg-surface/70"
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <Dumbbell className="h-3.5 w-3.5 shrink-0 text-ink-muted transition-colors group-hover:text-mint-ink" />
                  <span className="truncate text-[11.5px] font-medium text-ink-2 group-hover:text-ink">
                    {context.todaySplit
                      ? `今日 · ${SPLIT_META[context.todaySplit]?.label ?? '训练'}日`
                      : `推荐 · ${SPLIT_META[context.recommendedSplit]?.label ?? '胸'}日`}
                  </span>
                </span>
                <span
                  className={`shrink-0 font-mono text-[10.5px] tabular-nums ${
                    context.todayFitnessSets > 0
                      ? 'font-semibold text-mint-ink'
                      : 'text-ink-muted'
                  }`}
                >
                  {context.todayFitnessSets > 0
                    ? `${context.todayFitnessSets} 组`
                    : '开练'}
                </span>
              </button>
            </div>
          </section>
        )}

        {/* 3.5 V8 「我 ↔ AI ↔ 知识库」 DISTANCE CAPSULE */}
        {!collapsed && (
          <section
            aria-label="我与 AI 与知识库闭环胶囊"
            className="mt-1.5 border-t border-hairline pt-1.5"
          >
            <div className="flex items-center justify-between px-2 pb-1 text-[10px] font-semibold text-ink-muted">
              <span className="inline-flex items-center gap-1">
                <Layers className="h-3 w-3 text-amber-ink" />
                <span>我 ↔ AI ↔ 知识库</span>
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 px-0.5">
              <button
                type="button"
                onClick={() =>
                  onSelectTab(
                    resolvePendingDraftsTargetTab(
                      context.pendingInboxCount,
                      codingMicroNotesCount,
                    ),
                  )
                }
                title="待拷问草稿（阅读闪记 + 编程微笔记）"
                className="flex flex-col items-center rounded-lg border border-hairline bg-well/80 px-1 py-0.5 text-center transition hover:border-amber-accent/35 hover:bg-surface"
              >
                <span className="font-mono text-[11.5px] font-bold leading-tight tabular-nums text-amber-ink">
                  {loopStats.pendingDraftsCount}
                </span>
                <span className="text-[9.5px] leading-tight text-ink-muted">待拷问</span>
              </button>
              <button
                type="button"
                onClick={() => (onOpenVault ? onOpenVault() : onSelectTab('vault'))}
                title="本周已入库卡片"
                className="flex flex-col items-center rounded-lg border border-hairline bg-well/80 px-1 py-0.5 text-center transition hover:border-mint-accent/35 hover:bg-surface"
              >
                <span className="font-mono text-[11.5px] font-bold leading-tight tabular-nums text-mint-ink">
                  {loopStats.weeklyCardsCount}
                </span>
                <span className="text-[9.5px] leading-tight text-ink-muted">周入库</span>
              </button>
              <button
                type="button"
                onClick={onOpenBlindBox}
                title="本地 + Notion 复习待办"
                className="flex flex-col items-center rounded-lg border border-hairline bg-well/80 px-1 py-0.5 text-center transition hover:border-sky-accent/35 hover:bg-surface"
              >
                <span className="font-mono text-[11.5px] font-bold leading-tight tabular-nums text-sky-ink">
                  {loopStats.dueReviewsCount}
                </span>
                <span className="text-[9.5px] leading-tight text-ink-muted">待复习</span>
              </button>
            </div>
          </section>
        )}

        {/* 4. KNOWLEDGE BASE SYNC STRIP (Compact 1-Row) */}
        {!collapsed && (
          <section
            aria-label="知识库同步状态"
            className="mt-1.5 border-t border-hairline pt-1.5"
          >
            <div className="grid grid-cols-3 gap-1 px-0.5">
              {syncRows.map((row) => {
                const shortName =
                  row.id === 'notion'
                    ? 'Notion'
                    : row.id === 'sheets'
                      ? 'Sheets'
                      : 'Docs';
                return (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => onOpenSettings('integrations')}
                    title={`${row.name}：${row.label}${row.tooltip ? ` · ${row.tooltip}` : ''}`}
                    className="group flex min-w-0 items-center justify-center gap-1 rounded-lg border border-hairline bg-well/70 px-1 py-1 text-center transition-colors hover:border-hairline-strong hover:bg-surface"
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${getSyncDotClass(
                        row.tone,
                      )}`}
                    />
                    <span className="truncate text-[10px] font-medium text-ink-2 group-hover:text-ink">
                      {shortName}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* ================================================================== */}
      {/* 5. EMBEDDED TACTILE FOCUS PLAYER (Docked Near Bottom)              */}
      {/* ================================================================== */}
      <div className="shrink-0 border-t border-hairline">
        <SidebarFocusPlayer
          state={pomodoroState}
          collapsed={collapsed}
          onPlay={onPomodoroPlay}
          onPause={onPomodoroPause}
          onFinishEarly={onPomodoroFinishEarly}
          onDismiss={onPomodoroDismiss}
          onOpenModal={onOpenPomodoroModal}
        />
      </div>

      {/* ================================================================== */}
      {/* 6. FOOTER BAR (Theme Toggle + Settings + XP Ring + Streak)         */}
      {/* ================================================================== */}
      {collapsed ? (
        <div className="flex shrink-0 flex-col items-center gap-2 border-t border-hairline px-2 py-2.5">
          <div
            title={xpTooltip}
            aria-label={xpTooltip}
            className="relative flex h-7 w-7 items-center justify-center"
          >
            <svg
              viewBox="0 0 20 20"
              className="h-full w-full -rotate-90"
              aria-hidden="true"
            >
              <circle
                cx="10"
                cy="10"
                r={xpRingRadius}
                fill="none"
                className="stroke-brand-teal/15 dark:stroke-white/15"
                strokeWidth="2.2"
              />
              <circle
                cx="10"
                cy="10"
                r={xpRingRadius}
                fill="none"
                stroke="#E6A94D"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeDasharray={xpRingCircumference}
                strokeDashoffset={xpRingOffset}
                className="transition-[stroke-dashoffset] duration-500 ease-out"
              />
            </svg>
            <span className="absolute font-mono text-[8px] font-bold leading-none tabular-nums text-ink">
              L{dashboard.stats.level}
            </span>
          </div>

          <div
            title={`当前连胜 ${dashboard.stats.current_streak} 天`}
            className="inline-flex items-center gap-0.5 rounded-md border border-amber-accent/30 bg-amber-accent/12 px-1.5 py-0.5"
          >
            <FlameStreakSvg className="h-3 w-3" />
            <span className="font-mono text-[10px] font-bold leading-none tabular-nums text-amber-ink">
              {dashboard.stats.current_streak}
            </span>
          </div>

          <ThemeToggleButton variant="compact" />

          <button
            type="button"
            onClick={() => onOpenSettings('targets')}
            aria-label="打开系统设置与控制中心"
            title="系统设置与控制中心"
            className="relative flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-[var(--surface-tint-hover)] hover:text-ink"
          >
            <Settings className="h-4 w-4" />
            {syncIsActive ? (
              <span
                aria-hidden="true"
                className="live-pulse-dot absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-amber-accent text-amber-accent"
              />
            ) : syncHasError ? (
              <span
                aria-hidden="true"
                className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-coral-accent"
              />
            ) : null}
          </button>
        </div>
      ) : (
        <div className="shrink-0 space-y-1.5 border-t border-hairline px-3 py-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onOpenSettings('targets')}
              className="btn-secondary flex min-h-[40px] flex-1 items-center justify-between gap-2 rounded-xl px-2.5 text-[11.5px] font-semibold text-ink-2 hover:text-ink sm:min-h-[36px]"
            >
              <span className="inline-flex items-center gap-1.5">
                <Settings className="h-3.5 w-3.5 text-amber-accent" />
                <span>设置与偏好</span>
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-ink-muted">
                {syncIsActive ? (
                  <span className="live-pulse-dot h-1.5 w-1.5 rounded-full bg-amber-accent text-amber-accent" />
                ) : syncHasError ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-coral-accent" />
                ) : syncHasOnline ? (
                  <span className="h-1.5 w-1.5 rounded-full bg-mint-accent" />
                ) : null}
              </span>
            </button>

            <ThemeToggleButton variant="compact" />
          </div>

          <div className="flex items-center justify-between gap-2 px-0.5">
            <div title={xpTooltip} className="flex min-w-0 items-center gap-1.5">
              <span
                aria-hidden="true"
                className="relative flex h-4 w-4 shrink-0 items-center justify-center"
              >
                <svg viewBox="0 0 20 20" className="h-full w-full -rotate-90">
                  <circle
                    cx="10"
                    cy="10"
                    r={xpRingRadius}
                    fill="none"
                    className="stroke-brand-teal/15 dark:stroke-white/15"
                    strokeWidth="2.3"
                  />
                  <circle
                    cx="10"
                    cy="10"
                    r={xpRingRadius}
                    fill="none"
                    stroke="#E6A94D"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    strokeDasharray={xpRingCircumference}
                    strokeDashoffset={xpRingOffset}
                    className="transition-[stroke-dashoffset] duration-500 ease-out"
                  />
                </svg>
              </span>

              <span className="truncate font-mono text-[11px] font-semibold tabular-nums text-ink">
                Lv.{dashboard.stats.level}
                <span className="mx-1 text-[var(--divider-dot)]">·</span>
                <span className="font-medium text-ink-muted">
                  {dashboard.stats.total_xp.toLocaleString()} XP
                </span>
              </span>
            </div>

            <span
              title={`当前连胜 ${dashboard.stats.current_streak} 天 · 护盾 ${dashboard.stats.shield_remaining} 枚`}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-accent/30 bg-amber-accent/12 px-1.5 py-0.5"
            >
              <FlameStreakSvg className="h-3 w-3" />
              <span className="font-mono text-[10.5px] font-bold leading-none tabular-nums text-amber-ink">
                {dashboard.stats.current_streak}天
              </span>
            </span>
          </div>
        </div>
      )}
    </aside>
  );
});
