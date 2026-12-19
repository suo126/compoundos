'use client';

import type { LucideIcon } from 'lucide-react';
import {
  BookMarked,
  Brain,
  Check,
  Compass,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
} from 'lucide-react';
import type {
  DailyCorePillar,
  DashboardData,
  NavTab,
  SyncChannelResult,
  SyncStatus,
} from '@/types/compound';
import type { PomodoroState } from '@/components/PomodoroTimer';
import {
  PILLAR_META,
  getSidebarPillarStatText,
  type TodayXpSummary,
} from '@/components/ui-meta';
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
  onOpenCheckout: () => void;
  onOpenBlindBox: () => void;
  onOpenSettings: () => void;
  context: SidebarContextData;
  sessionSyncStatus: SyncStatus | null;
  persistedSyncStatus: SyncStatus | null;
  /** True while a checkout sync request is actively in flight */
  syncing?: boolean;
  pomodoroState: PomodoroState;
  onPomodoroPlay: () => void;
  onPomodoroPause: () => void;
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

  // 1. Notion: in-session checkout > live /api/reviews probe > cached checkout > historical ref
  let notionRow: ResolvedSyncRow;
  if (sessionSyncStatus?.notion) {
    notionRow = mapChannelResultToRow(
      'notion',
      'Notion',
      sessionSyncStatus.notion,
    );
  } else if (!context.reviews.loading && context.reviews.configured !== null) {
    if (context.reviews.configured && !context.reviews.warning) {
      notionRow = {
        id: 'notion',
        name: 'Notion',
        label: '在线',
        tone: 'online',
        tooltip: 'Notion 知识库已连通（实时盲盒查询正常）· 点击查看通道配置',
      };
    } else if (context.reviews.configured && context.reviews.warning) {
      notionRow = {
        id: 'notion',
        name: 'Notion',
        label: '待排查',
        tone: 'warning',
        tooltip: `Notion：${context.reviews.warning} · 点击查看通道配置`,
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
      return 'bg-[#34d399]/85';
    case 'connected':
      return 'bg-[#34d399]/75';
    case 'warning':
      return 'bg-[#e5b15c]';
    case 'error':
      return 'bg-[#f87171]';
    case 'syncing':
    case 'checking':
      return 'live-pulse-dot bg-[#d99b43] text-[#d99b43]';
    case 'unconfigured':
    case 'pending':
    default:
      return 'bg-[#8e95a2]/45';
  }
}

function getSyncTextClass(tone: SyncIndicatorTone): string {
  switch (tone) {
    case 'online':
    case 'connected':
      return 'text-[#9aa0ad]';
    case 'syncing':
    case 'checking':
      return 'text-[#e5b15c]';
    case 'warning':
      return 'text-[#e5b15c]';
    case 'error':
      return 'text-[#fca5a5]';
    default:
      return 'text-[#8e95a2]';
  }
}

export function DesktopSidebar({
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
  onOpenCheckout,
  onOpenBlindBox,
  onOpenSettings,
  context,
  sessionSyncStatus,
  persistedSyncStatus,
  syncing = false,
  pomodoroState,
  onPomodoroPlay,
  onPomodoroPause,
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

  // Tiny circular XP ring geometry (footer)
  const xpRingRadius = 7.5;
  const xpRingCircumference = 2 * Math.PI * xpRingRadius;
  const xpRingOffset = xpRingCircumference * (1 - xpPercent / 100);
  const xpTooltip = `Lv.${dashboard.stats.level} · 当前等级进度 ${xpPercent}% · 今日 +${todayXp.totalTodayXp} XP · 连胜 ${dashboard.stats.current_streak} 天 · 护盾 ${dashboard.stats.shield_remaining}`;

  return (
    <aside
      aria-label="主导航侧边栏"
      className={`fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-white/[0.07] bg-[#0f1014] transition-[width] duration-200 ease-out lg:flex ${
        collapsed ? 'w-16' : 'w-[244px]'
      }`}
    >
      {/* ================================================================== */}
      {/* 1. TOP BRAND ROW + COLLAPSE TOGGLE + SOLID MATTE PRIMARY ACTION    */}
      {/* ================================================================== */}
      {collapsed ? (
        <div className="flex shrink-0 flex-col items-center gap-2 px-2 pb-2.5 pt-4">
          <button
            type="button"
            onClick={() => onSelectTab('today')}
            title="CompoundOS · 返回今日工作台"
            aria-label="CompoundOS · 返回今日工作台"
            className="flex h-7 w-7 items-center justify-center rounded-[7px] border border-white/[0.16] bg-[#f2f3f5] text-[#0d0e11] shadow-[0_1px_2px_rgba(0,0,0,0.45)] transition hover:bg-white active:scale-95"
          >
            <svg
              viewBox="0 0 16 16"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M8 2.2 13.4 5.3 8 8.4 2.6 5.3 8 2.2Z" />
              <path d="M2.6 8.3 8 11.4 13.4 8.3" opacity="0.72" />
              <path d="M2.6 11.1 8 14.2 13.4 11.1" opacity="0.42" />
            </svg>
          </button>

          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label="展开侧边栏"
            aria-expanded={false}
            title="展开侧边栏"
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#8e95a2] transition-colors hover:bg-white/[0.06] hover:text-[#f2f3f5]"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onOpenCheckout}
            aria-label="结账 / 快记 (⌘K)"
            title="结账 / 快记 (⌘K)"
            className="btn-primary mt-0.5 flex h-9 w-9 items-center justify-center rounded-[8px] transition active:scale-95"
          >
            <Plus className="h-4 w-4 stroke-[2.4]" />
          </button>
        </div>
      ) : (
        <div className="shrink-0">
          {/* Brand Lockup + Subtle Collapse Button */}
          <div className="flex items-center justify-between gap-2 px-3.5 pb-2.5 pt-4">
            <button
              type="button"
              onClick={() => onSelectTab('today')}
              title="返回今日工作台"
              className="flex min-w-0 items-center gap-2.5 rounded-md text-left transition hover:opacity-95"
            >
              <span
                aria-hidden="true"
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border border-white/[0.16] bg-[#f2f3f5] text-[#0d0e11] shadow-[0_1px_2px_rgba(0,0,0,0.45)]"
              >
                <svg
                  viewBox="0 0 16 16"
                  className="h-3.5 w-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.85"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M8 2.2 13.4 5.3 8 8.4 2.6 5.3 8 2.2Z" />
                  <path d="M2.6 8.3 8 11.4 13.4 8.3" opacity="0.72" />
                  <path d="M2.6 11.1 8 14.2 13.4 11.1" opacity="0.42" />
                </svg>
              </span>
              <span className="truncate text-[14px] font-semibold tracking-[-0.02em] text-[#f2f3f5]">
                CompoundOS
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label="收起侧边栏"
              aria-expanded={true}
              title="收起为图标轨"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#8e95a2] transition-colors hover:bg-white/[0.06] hover:text-[#f2f3f5]"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </div>

          {/* Single Solid Matte Off-White Primary Button (+ 结账 / 快记 ⌘K) */}
          <div className="px-3 pb-3 pt-0.5">
            <button
              type="button"
              onClick={onOpenCheckout}
              title="打开结账与快记弹窗 (⌘K)"
              className="btn-primary flex h-9 w-full items-center justify-between gap-2 rounded-[8px] px-2.5 transition active:scale-[0.985]"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Plus className="h-3.5 w-3.5 shrink-0 stroke-[2.4] text-[#0d0e11]" />
                <span className="truncate text-[12.5px] font-semibold tracking-[-0.01em] text-[#0d0e11]">
                  结账 / 快记
                </span>
              </span>
              <kbd className="shrink-0 rounded-[5px] border border-black/[0.12] bg-black/[0.06] px-1.5 py-[3px] font-mono text-[10px] font-medium leading-none text-[#343842]">
                ⌘K
              </kbd>
            </button>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* SCROLLABLE MIDDLE RAIL: PRIMARY NAV + 当前进行中 + SYNC            */}
      {/* ================================================================== */}
      <div
        className={`flex-1 overflow-y-auto ${collapsed ? 'px-2 py-1' : 'px-3 py-1'}`}
      >
        {/* 2. PRIMARY NAVIGATION (Minimal 5 Items) */}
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
                    : `${item.label}${sidebarStat ? ` · ${sidebarStat}` : ''}${
                        isCompleted ? '（已达标）' : ''
                      }`;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectTab(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    aria-label={collapsedTooltip}
                    title={collapsedTooltip}
                    className={`relative flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                      isActive
                        ? 'bg-white/[0.08] text-[#f2f3f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                        : 'text-[#9aa0ad] hover:bg-white/[0.04] hover:text-[#f2f3f5]'
                    }`}
                  >
                    <Icon className="h-4 w-4" strokeWidth={isActive ? 2 : 1.75} />
                    {(item.id === 'today' ? isPerfect : isCompleted) && (
                      <span
                        aria-hidden="true"
                        className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#34d399]"
                      />
                    )}
                  </button>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`group flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-[7px] text-left text-[13px] transition-colors ${
                    isActive
                      ? 'bg-white/[0.07] font-medium text-[#f2f3f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]'
                      : 'text-[#9aa0ad] hover:bg-white/[0.035] hover:text-[#f2f3f5]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={`h-4 w-4 shrink-0 transition-colors ${
                        isActive
                          ? 'text-[#f2f3f5]'
                          : 'text-[#8e95a2] group-hover:text-[#bcc2ce]'
                      }`}
                      strokeWidth={isActive ? 2 : 1.75}
                    />
                    <span className="truncate">{item.label}</span>
                    {pillarMeta && (
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${pillarMeta.dotColor} ${
                          isActive ? 'opacity-100' : 'opacity-65'
                        }`}
                      />
                    )}
                  </span>

                  {item.id === 'today' ? (
                    <span
                      title={`4 大支柱达成 ${clampedProgress}%`}
                      className={`shrink-0 font-mono text-[11px] font-medium tabular-nums ${
                        isPerfect
                          ? 'text-[#34d399]'
                          : isActive
                            ? 'text-[#e5b15c]'
                            : 'text-[#8e95a2]'
                      }`}
                    >
                      {clampedProgress}%
                    </span>
                  ) : isCompleted && sidebarStat ? (
                    <span
                      title={`今日已达标 · ${sidebarStat}`}
                      className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] tabular-nums text-[#9aa0ad]"
                    >
                      <Check className="h-3 w-3 shrink-0 stroke-[2.4] text-[#34d399]" />
                      <span>{sidebarStat}</span>
                    </span>
                  ) : sidebarStat ? (
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#8e95a2]">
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
          <div className="mt-3 flex flex-col items-center border-t border-white/[0.06] pt-3">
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
              className="relative flex h-9 w-9 items-center justify-center rounded-lg text-[#9aa0ad] transition-colors hover:bg-white/[0.04] hover:text-[#f2f3f5]"
            >
              <Brain className="h-4 w-4" strokeWidth={1.75} />
              {context.reviews.dueCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#e5b15c] ring-2 ring-[#0f1014]"
                />
              )}
            </button>
          </div>
        ) : (
          <section
            aria-label="当前进行中"
            className="mt-4 border-t border-white/[0.06] pt-3"
          >
            <div className="px-2.5 pb-1 text-[10.5px] font-medium tracking-[0.04em] text-[#8e95a2]">
              当前进行中
            </div>

            <div className="space-y-0.5">
              {/* Row 1: 旧知盲盒 */}
              <button
                type="button"
                onClick={onOpenBlindBox}
                title={
                  context.reviews.dueCount > 0
                    ? `有 ${context.reviews.dueCount} 张旧知卡片待复习 · 点击打开盲盒`
                    : '查看今日旧知盲盒'
                }
                className="group flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/[0.04]"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Brain
                    className={`h-3.5 w-3.5 shrink-0 transition-colors ${
                      context.reviews.dueCount > 0
                        ? 'text-[#e5b15c]'
                        : 'text-[#8e95a2] group-hover:text-[#bcc2ce]'
                    }`}
                  />
                  <span className="truncate text-[12px] font-medium text-[#d4d8e1] group-hover:text-[#f2f3f5]">
                    旧知盲盒
                  </span>
                </span>

                {context.reviews.loading ? (
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-11 shrink-0 animate-pulse rounded bg-white/[0.06]"
                  />
                ) : context.reviews.dueCount > 0 ? (
                  <span className="shrink-0 rounded-md bg-[#d99b43]/15 px-1.5 py-0.5 font-mono text-[10.5px] font-medium leading-none tabular-nums text-[#e5b15c]">
                    {context.reviews.dueCount} 张待复习
                  </span>
                ) : context.reviews.configured === false ? (
                  <span className="shrink-0 text-[11px] text-[#8e95a2]">
                    未接入
                  </span>
                ) : (
                  <span className="shrink-0 text-[11px] text-[#8e95a2]">
                    暂无待复习
                  </span>
                )}
              </button>

              {/* Row 2: 在读书籍 */}
              <button
                type="button"
                onClick={() => onSelectTab('reading')}
                title={
                  context.activeBook
                    ? `在读书籍：《${context.activeBook.title}》 · 点击前往阅读`
                    : '前往阅读书架添加在读书籍'
                }
                className="group flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/[0.04]"
              >
                <BookMarked className="mt-[2px] h-3.5 w-3.5 shrink-0 text-[#8e95a2] transition-colors group-hover:text-[#38bdf8]" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[10.5px] leading-tight text-[#8e95a2]">
                    在读书籍
                  </span>
                  {context.readingLoading ? (
                    <span
                      aria-hidden="true"
                      className="mt-1 block h-3.5 w-24 animate-pulse rounded bg-white/[0.06]"
                    />
                  ) : context.activeBook ? (
                    <span className="mt-0.5 block truncate text-[12px] font-medium leading-snug text-[#d4d8e1] group-hover:text-[#f2f3f5]">
                      《{context.activeBook.title}》
                    </span>
                  ) : (
                    <span className="mt-0.5 block truncate text-[12px] leading-snug text-[#8e95a2] group-hover:text-[#bcc2ce]">
                      添加在读书籍
                    </span>
                  )}
                </span>
              </button>

              {/* Row 3: 编程下一课 */}
              <button
                type="button"
                onClick={() => onSelectTab('coding')}
                title={
                  context.nextMilestone
                    ? `编程下一课：${context.nextMilestone.title}（${context.nextMilestone.phase}）· 点击前往编程`
                    : '前往编程工作台查看学习路线'
                }
                className="group flex w-full items-start gap-2 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-white/[0.04]"
              >
                <Compass className="mt-[2px] h-3.5 w-3.5 shrink-0 text-[#8e95a2] transition-colors group-hover:text-[#a78bfa]" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-1.5 text-[10.5px] leading-tight text-[#8e95a2]">
                    <span>编程下一课</span>
                    {context.nextMilestone?.status === 'in_progress' && (
                      <span className="text-[10px] font-medium text-[#e5b15c]">
                        进行中
                      </span>
                    )}
                  </span>
                  {context.codingLoading ? (
                    <span
                      aria-hidden="true"
                      className="mt-1 block h-3.5 w-28 animate-pulse rounded bg-white/[0.06]"
                    />
                  ) : context.nextMilestone ? (
                    <span className="mt-0.5 block truncate text-[12px] font-medium leading-snug text-[#d4d8e1] group-hover:text-[#f2f3f5]">
                      {context.nextMilestone.title}
                    </span>
                  ) : context.allMilestonesDone ? (
                    <span className="mt-0.5 block truncate text-[12px] leading-snug text-[#6ee7b7]">
                      全部路线已通关
                    </span>
                  ) : (
                    <span className="mt-0.5 block truncate text-[12px] leading-snug text-[#8e95a2] group-hover:text-[#bcc2ce]">
                      规划编程路线
                    </span>
                  )}
                </span>
              </button>
            </div>
          </section>
        )}

        {/* 4. KNOWLEDGE BASE SYNC STRIP: SYNC (Voxwell ENGINES Section) */}
        {!collapsed && (
          <section
            aria-label="知识库同步状态"
            className="mt-4 border-t border-white/[0.06] pt-3"
          >
            <div className="flex items-center justify-between gap-2 px-2.5 pb-1">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8e95a2]">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    syncIsActive
                      ? 'live-pulse-dot bg-[#d99b43] text-[#d99b43]'
                      : syncHasError
                        ? 'bg-[#f87171]'
                        : syncHasOnline
                          ? 'bg-[#34d399]/80'
                          : 'bg-[#8e95a2]/45'
                  }`}
                />
                <span>SYNC</span>
              </span>
              {syncIsActive && (
                <span className="font-mono text-[10px] font-medium text-[#e5b15c]">
                  {syncing ? '同步中' : '检测中'}
                </span>
              )}
            </div>

            <div className="space-y-0.5">
              {syncRows.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  onClick={onOpenSettings}
                  title={row.tooltip}
                  className="group flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.035]"
                >
                  <span className="truncate text-[11.5px] font-medium text-[#bcc2ce] group-hover:text-[#f2f3f5]">
                    {row.name}
                  </span>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 text-[11px] ${getSyncTextClass(
                      row.tone,
                    )}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 rounded-full ${getSyncDotClass(
                        row.tone,
                      )}`}
                    />
                    <span>{row.label}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* ================================================================== */}
      {/* 5. EMBEDDED MINI FOCUS PLAYER (Docked Near Bottom)                 */}
      {/* ================================================================== */}
      <div className="shrink-0 border-t border-white/[0.06]">
        <SidebarFocusPlayer
          state={pomodoroState}
          collapsed={collapsed}
          onPlay={onPomodoroPlay}
          onPause={onPomodoroPause}
          onOpenModal={onOpenPomodoroModal}
        />
      </div>

      {/* ================================================================== */}
      {/* 6. MINIMAL FOOTER BAR (Tiny XP Ring + Level/XP + Settings Icon)    */}
      {/* ================================================================== */}
      {collapsed ? (
        <div className="flex shrink-0 flex-col items-center gap-2 border-t border-white/[0.07] px-2 py-2.5">
          <div
            title={xpTooltip}
            aria-label={xpTooltip}
            className="relative flex h-6 w-6 items-center justify-center"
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
                stroke="rgba(255,255,255,0.11)"
                strokeWidth="2.1"
              />
              <circle
                cx="10"
                cy="10"
                r={xpRingRadius}
                fill="none"
                stroke="#e5b15c"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeDasharray={xpRingCircumference}
                strokeDashoffset={xpRingOffset}
                className="transition-[stroke-dashoffset] duration-500 ease-out"
              />
            </svg>
            <span className="absolute font-mono text-[8.5px] font-semibold leading-none tabular-nums text-[#f2f3f5]">
              {dashboard.stats.level}
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="打开工作台设置与同步状态"
            title="工作台设置与同步状态"
            className="relative flex h-8 w-8 items-center justify-center rounded-lg text-[#8e95a2] transition-colors hover:bg-white/[0.06] hover:text-[#f2f3f5]"
          >
            <Settings className="h-3.5 w-3.5" />
            {syncIsActive ? (
              <span
                aria-hidden="true"
                className="live-pulse-dot absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#d99b43] text-[#d99b43]"
              />
            ) : syncHasError ? (
              <span
                aria-hidden="true"
                className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#f87171]"
              />
            ) : null}
          </button>
        </div>
      ) : (
        <div className="flex shrink-0 items-center justify-between gap-2 border-t border-white/[0.07] px-3 py-2.5">
          <div
            title={xpTooltip}
            className="flex min-w-0 items-center gap-2"
          >
            <span
              aria-hidden="true"
              className="relative flex h-5 w-5 shrink-0 items-center justify-center"
            >
              <svg viewBox="0 0 20 20" className="h-full w-full -rotate-90">
                <circle
                  cx="10"
                  cy="10"
                  r={xpRingRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.11)"
                  strokeWidth="2.2"
                />
                <circle
                  cx="10"
                  cy="10"
                  r={xpRingRadius}
                  fill="none"
                  stroke="#e5b15c"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeDasharray={xpRingCircumference}
                  strokeDashoffset={xpRingOffset}
                  className="transition-[stroke-dashoffset] duration-500 ease-out"
                />
              </svg>
            </span>

            <span className="truncate font-mono text-[11.5px] font-medium tabular-nums text-[#e6e8ec]">
              Lv.{dashboard.stats.level}
              <span className="mx-1 text-white/25">·</span>
              <span className="text-[#9aa0ad]">
                {dashboard.stats.total_xp.toLocaleString()} XP
              </span>
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="打开工作台设置与同步状态"
            title="工作台设置与同步状态"
            className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#8e95a2] transition-colors hover:bg-white/[0.06] hover:text-[#f2f3f5]"
          >
            <Settings className="h-3.5 w-3.5" />
            {syncIsActive ? (
              <span
                aria-hidden="true"
                className="live-pulse-dot absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#d99b43] text-[#d99b43]"
              />
            ) : syncHasError ? (
              <span
                aria-hidden="true"
                className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#f87171]"
              />
            ) : null}
          </button>
        </div>
      )}
    </aside>
  );
}
