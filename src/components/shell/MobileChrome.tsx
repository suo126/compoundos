'use client';

import { Library, Plus, Settings, Sparkles } from 'lucide-react';
import type { DashboardData, NavTab, Pillar, SettingsSectionTab } from '@/types/compound';
import { CompoundBrandGlyph } from '@/components/TactileIcons';
import { ThemeToggleButton } from '@/components/ThemeToggleButton';
import { PillarIllustrationBadge } from '@/components/TodayVisuals';
import type { SidebarNavItem } from '@/components/sidebar/DesktopSidebar';
import { MOBILE_DOCK_CONFIG } from '@/lib/mobile-dock-geometry';

const MOBILE_DOCK_DOT_COLOR: Record<NavTab, string> = {
  today: 'bg-[var(--brand-amber)]',
  english: 'bg-[var(--pillar-english)]',
  coding: 'bg-[var(--pillar-coding)]',
  reading: 'bg-[var(--brand-amber)]',
  fitness: 'bg-[var(--brand-coral)]',
  vault: 'bg-sky-accent',
};

export interface MobileTopHeaderProps {
  activeTab: NavTab;
  activeNavMeta: SidebarNavItem;
  clampedProgress: number;
  isPerfect: boolean;
  syncHasError: boolean;
  syncHasOk: boolean;
  onPrefetchTab: (tab: NavTab) => void;
  onOpenAiDrawer: () => void;
  onOpenVaultDefault: () => void;
  onOpenSettings: (section?: SettingsSectionTab) => void;
}

export function MobileTopHeader({
  activeTab,
  activeNavMeta,
  clampedProgress,
  isPerfect,
  syncHasError,
  syncHasOk,
  onPrefetchTab,
  onOpenAiDrawer,
  onOpenVaultDefault,
  onOpenSettings,
}: MobileTopHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-hairline bg-canvas/[0.92] backdrop-blur-md pt-safe dark:border-white/[0.08] dark:bg-rail/[0.96] lg:hidden">
      <div className="flex h-14 items-center justify-between gap-1.5 px-3">
        {/* Left: Brand / Pillar 3D Badge + Title + Progress Pill */}
        <div className="flex min-w-0 items-center gap-1.5">
          {activeTab === 'today' ? (
            <CompoundBrandGlyph className="h-7 w-7 shrink-0" />
          ) : activeTab === 'vault' ? (
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-amber-accent/35 bg-amber-accent/14 text-amber-ink">
              <Library className="h-4 w-4" />
            </span>
          ) : activeNavMeta.pillar ? (
            <PillarIllustrationBadge pillar={activeNavMeta.pillar} size="sm" />
          ) : null}
          <span className="truncate text-[14px] font-bold tracking-tight text-ink">
            {activeTab === 'today' ? 'CompoundOS' : activeNavMeta.title}
          </span>
          {activeTab !== 'today' && (
            <span
              title={`4 大支柱达成 ${clampedProgress}%`}
              className={`shrink-0 rounded-full bg-[var(--v13-tonal-bg)] px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${
                isPerfect ? 'text-mint-ink' : 'text-amber-ink'
              }`}
            >
              {clampedProgress}%
            </span>
          )}
        </div>

        {/* Right: >=40px AI Pill, Theme Toggle, Vault Icon & Settings Icon */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenAiDrawer}
            aria-label="打开 AI 快捷助手"
            title="AI 快捷助手"
            data-testid="ai-quick-entry"
            className="v13-jelly inline-flex h-10 min-h-[40px] shrink-0 items-center justify-center gap-1 rounded-full bg-brand-teal px-2.5 text-xs font-extrabold text-white shadow-[0_4px_12px_-4px_rgba(29,62,66,0.35)] transition hover:opacity-95 dark:border dark:border-amber-accent/35 dark:bg-amber-accent/20 dark:text-amber-ink"
          >
            <Sparkles
              className="h-3.5 w-3.5 shrink-0 text-[#FCE1A6] dark:text-amber-accent"
              aria-hidden="true"
            />
            <span>AI</span>
          </button>

          <ThemeToggleButton variant="compact" />

          <button
            type="button"
            onMouseEnter={() => onPrefetchTab('vault')}
            onTouchStart={() => onPrefetchTab('vault')}
            onClick={onOpenVaultDefault}
            aria-label="打开复利资产库与周复盘"
            aria-current={activeTab === 'vault' ? 'page' : undefined}
            title="复利资产库与周复盘"
            className={`v13-jelly flex h-10 w-10 min-h-[40px] items-center justify-center rounded-xl transition ${
              activeTab === 'vault'
                ? 'bg-brand-teal text-white shadow-[0_4px_12px_-4px_rgba(29,62,66,0.35)] dark:bg-amber-accent/20 dark:text-amber-ink'
                : 'v13-icon-btn text-ink-2 hover:text-ink'
            }`}
          >
            <Library className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => onOpenSettings('targets')}
            aria-label="打开设置与同步状态"
            title="系统设置与同步状态"
            className="v13-icon-btn v13-jelly relative flex h-10 w-10 min-h-[40px] items-center justify-center rounded-xl text-ink-2 hover:text-ink"
          >
            <Settings className="h-4 w-4" />
            {(syncHasError || syncHasOk) && (
              <span
                className={`absolute right-2 top-2 h-1.5 w-1.5 rounded-full ${
                  syncHasError ? 'bg-coral-accent' : 'bg-mint-accent'
                }`}
              />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}

export interface MobileFloatingDockProps {
  leftItems: readonly SidebarNavItem[];
  rightItems: readonly SidebarNavItem[];
  activeTab: NavTab;
  dashboard: DashboardData;
  isPerfect: boolean;
  defaultCheckoutPillar: Pillar;
  onPrefetchTab: (tab: NavTab) => void;
  onSelectTab: (tab: NavTab) => void;
  onOpenCheckout: (pillar: Pillar) => void;
}

export function MobileFloatingDock({
  leftItems,
  rightItems,
  activeTab,
  dashboard,
  isPerfect,
  defaultCheckoutPillar,
  onPrefetchTab,
  onSelectTab,
  onOpenCheckout,
}: MobileFloatingDockProps) {
  return (
    <nav
      aria-label="底部栏目导航"
      data-dark-surface="true"
      style={{ gridTemplateColumns: MOBILE_DOCK_CONFIG.gridTemplateColumns }}
      className="mobile-floating-dock-offset fixed inset-x-3 z-40 mx-auto grid h-[60px] max-w-md grid-cols-7 items-center overflow-visible rounded-[28px] border border-white/[0.12] bg-[rgba(28,42,43,0.95)] px-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_16px_38px_-8px_rgba(28,42,43,0.52)] backdrop-blur-2xl dark:border-white/[0.14] dark:bg-[rgba(20,24,38,0.95)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_18px_40px_-8px_rgba(0,0,0,0.72)] lg:hidden"
    >
      {leftItems.map((item) => {
        const Icon = item.icon;
        const isActive = activeTab === item.id;
        const isDone = item.pillar
          ? Boolean(dashboard.pillars[item.pillar]?.completed)
          : isPerfect;

        return (
          <button
            key={item.id}
            type="button"
            onMouseEnter={() => onPrefetchTab(item.id)}
            onTouchStart={() => onPrefetchTab(item.id)}
            onClick={() => onSelectTab(item.id)}
            aria-label={item.title}
            title={item.title}
            aria-current={isActive ? 'page' : undefined}
            className={`v13-jelly relative z-[1] flex min-h-[48px] touch-manipulation flex-col items-center justify-center gap-1 rounded-[20px] ${
              isActive ? 'text-white' : 'text-white/75 hover:text-white'
            }`}
          >
            <span
              className={`relative flex h-8 w-9 items-center justify-center rounded-2xl transition-colors ${
                isActive ? 'bg-white/[0.16]' : 'bg-transparent'
              }`}
            >
              <Icon
                className="h-[19px] w-[19px]"
                strokeWidth={isActive ? 2.3 : 1.8}
                aria-hidden="true"
              />
              {isDone && (
                <span
                  aria-hidden="true"
                  className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-mint-accent"
                />
              )}
            </span>
            <span
              aria-hidden="true"
              className={`h-1 w-1 rounded-full transition-opacity ${
                isActive
                  ? `opacity-100 ${MOBILE_DOCK_DOT_COLOR[item.id]}`
                  : 'opacity-0'
              }`}
            />
          </button>
        );
      })}

      {/* Center Levitating Warm Amber (+) Quick Capture Button (20px above dock top, 48px inside >=56px track -> zero neighbor overlap) */}
      <div className="relative flex h-full items-center justify-center">
        <button
          type="button"
          onClick={() => onOpenCheckout(defaultCheckoutPillar)}
          aria-label="结账 / 快记"
          title="结账 / 快记"
          data-testid="mobile-dock-add-btn"
          data-v13-motion="liquid"
          className="v13-dock-fab v13-jelly absolute -top-[20px] left-1/2 flex h-12 w-12 -translate-x-1/2 items-center justify-center rounded-full"
        >
          <Plus className="h-[22px] w-[22px] stroke-[2.7]" aria-hidden="true" />
        </button>
      </div>

      {rightItems.map((item) => {
        const Icon = item.icon;
        const isActive = activeTab === item.id;
        const isDone = item.pillar
          ? Boolean(dashboard.pillars[item.pillar]?.completed)
          : false;

        return (
          <button
            key={item.id}
            type="button"
            onMouseEnter={() => onPrefetchTab(item.id)}
            onTouchStart={() => onPrefetchTab(item.id)}
            onClick={() => onSelectTab(item.id)}
            aria-label={item.title}
            title={item.title}
            aria-current={isActive ? 'page' : undefined}
            className={`v13-jelly relative z-[1] flex min-h-[48px] touch-manipulation flex-col items-center justify-center gap-1 rounded-[20px] ${
              isActive ? 'text-white' : 'text-white/75 hover:text-white'
            }`}
          >
            <span
              className={`relative flex h-8 w-9 items-center justify-center rounded-2xl transition-colors ${
                isActive ? 'bg-white/[0.16]' : 'bg-transparent'
              }`}
            >
              <Icon
                className="h-[19px] w-[19px]"
                strokeWidth={isActive ? 2.3 : 1.8}
                aria-hidden="true"
              />
              {isDone && (
                <span
                  aria-hidden="true"
                  className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-mint-accent"
                />
              )}
            </span>
            <span
              aria-hidden="true"
              className={`h-1 w-1 rounded-full transition-opacity ${
                isActive
                  ? `opacity-100 ${MOBILE_DOCK_DOT_COLOR[item.id]}`
                  : 'opacity-0'
              }`}
            />
          </button>
        );
      })}
    </nav>
  );
}
