'use client';

import {
  Flame,
  Plus,
  Settings,
  Shield,
  Timer,
} from 'lucide-react';
import type { DashboardResponse, Pillar, SyncStatus } from '@/types/compound';
import {
  CORE_PILLAR_ORDER,
  PILLAR_META,
  formatClockMs,
  formatDateHeader,
} from './ui-meta';

interface ActivePomodoroSummary {
  status: 'idle' | 'running' | 'paused' | 'completed';
  pillar: Pillar;
  remainingMs: number;
}

interface HeroBarProps {
  dashboard: DashboardResponse;
  activePomodoro: ActivePomodoroSummary;
  lastSyncStatus: SyncStatus | null;
  onOpenSettings: () => void;
  onOpenPomodoro: () => void;
  onOpenCheckout: () => void;
}

export function HeroBar({
  dashboard,
  activePomodoro,
  lastSyncStatus,
  onOpenSettings,
  onOpenPomodoro,
  onOpenCheckout,
}: HeroBarProps) {
  const { fullDate, weekday, monthDay } = formatDateHeader(dashboard.date);
  const { stats, overall_progress_percent } = dashboard;

  const clampedProgress = Math.max(0, Math.min(100, Math.round(overall_progress_percent)));
  const isPerfect = clampedProgress >= 100;

  const xpPercent =
    stats.next_level_xp > 0
      ? Math.max(0, Math.min(100, Math.round((stats.current_level_xp / stats.next_level_xp) * 100)))
      : 0;

  const totalFocusedMinutes = CORE_PILLAR_ORDER.reduce(
    (acc, key) => acc + (dashboard.pillars[key]?.focused_minutes ?? 0),
    0,
  );
  const totalTargetMinutes = CORE_PILLAR_ORDER.reduce(
    (acc, key) => acc + (dashboard.pillars[key]?.target_minutes ?? 60),
    0,
  );
  const completedPillarsCount = CORE_PILLAR_ORDER.filter(
    (key) => dashboard.pillars[key]?.completed,
  ).length;

  const syncHasError = lastSyncStatus
    ? Object.values(lastSyncStatus).some((ch) => ch.status === 'error')
    : false;
  const syncHasOk = lastSyncStatus
    ? Object.values(lastSyncStatus).some((ch) => ch.status === 'ok')
    : false;

  const isTimerActive =
    activePomodoro.status === 'running' || activePomodoro.status === 'paused';

  return (
    <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#0b0c0e]/92 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto max-w-[1440px] px-3.5 py-3 sm:px-6 lg:px-8">
        {/* Row 1: Brand + Date + Quiet Telemetry + Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-baseline gap-2.5">
            <span className="text-[15px] font-semibold tracking-tight text-[#f2f3f5] sm:text-base">
              CompoundOS
            </span>
            <span className="font-mono text-xs tabular-nums text-[#8e95a2]">
              <span className="hidden sm:inline">{fullDate}</span>
              <span className="sm:hidden">{monthDay}</span>
              <span className="mx-1">·</span>
              <span>{weekday}</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Level + XP */}
            <div className="hidden items-center gap-2.5 rounded-lg border border-white/[0.07] bg-white/[0.03] px-3 py-1.5 md:flex">
              <span className="text-xs font-semibold tabular-nums text-[#f2f3f5]">
                Lv.{stats.level}
              </span>
              <div className="h-1 w-16 overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className="progress-fill h-full rounded-full transition-all duration-500"
                  style={{ width: `${xpPercent}%` }}
                />
              </div>
              <span className="font-mono text-[11px] tabular-nums text-[#9aa0ad]">
                {stats.total_xp.toLocaleString()} XP
              </span>
            </div>

            {/* Streak + Shield */}
            <div
              title={`当前连胜 ${stats.current_streak} 天 · 历史最佳 ${stats.best_streak} 天 · 剩余护盾 ${stats.shield_remaining} 枚`}
              className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.03] px-2.5 py-1.5 text-xs tabular-nums"
            >
              <span className="inline-flex items-center gap-1">
                <Flame
                  className={`h-3.5 w-3.5 ${
                    stats.current_streak > 0 ? 'text-[#e5b15c]' : 'text-[#8e95a2]'
                  }`}
                />
                <span className="font-medium text-[#f2f3f5]">
                  {stats.current_streak}天
                </span>
              </span>
              <span className="inline-flex items-center gap-0.5 text-[#8e95a2]">
                <Shield className="h-3 w-3" />
                <span>{stats.shield_remaining}</span>
              </span>
            </div>

            {/* Pomodoro Button */}
            <button
              type="button"
              onClick={onOpenPomodoro}
              title="打开专注番茄钟"
              className={`hidden items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition lg:inline-flex ${
                isTimerActive
                  ? 'border border-[#d99b43]/35 bg-[#d99b43]/14 text-[#f7dca8]'
                  : 'btn-secondary'
              }`}
            >
              <Timer
                className={`h-3.5 w-3.5 ${
                  isTimerActive ? 'text-[#e5b15c]' : 'text-[#9aa0ad]'
                }`}
              />
              <span>
                {isTimerActive
                  ? PILLAR_META[activePomodoro.pillar].shortLabel
                  : '番茄钟'}
              </span>
              {isTimerActive && (
                <span className="font-mono font-semibold tabular-nums">
                  {formatClockMs(activePomodoro.remainingMs)}
                </span>
              )}
            </button>

            {/* Primary Checkout CTA */}
            <button
              type="button"
              onClick={onOpenCheckout}
              className="btn-primary hidden items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition active:scale-[0.98] lg:inline-flex"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.4]" />
              <span>结账 / 快记</span>
            </button>

            {/* Settings */}
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="打开设置与同步状态"
              title="系统设置与同步状态"
              className="btn-secondary relative flex h-8 w-8 items-center justify-center rounded-lg transition"
            >
              <Settings className="h-4 w-4" />
              {(syncHasError || syncHasOk) && (
                <span
                  className={`absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full ${
                    syncHasError ? 'bg-[#f87171]' : 'bg-[#34d399]'
                  }`}
                />
              )}
            </button>
          </div>
        </div>

        {/* Row 2: Today Overall Progress (Cleanly separated from focus minutes) */}
        <div className="mt-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="font-medium text-[#e6e8ec]">
                4 大支柱达成 {clampedProgress}%
              </span>
              <span className="tabular-nums text-[#8e95a2]">
                {completedPillarsCount}/4 已达标
              </span>
              {isPerfect && (
                <span className="font-medium text-[#34d399]">全满贯</span>
              )}
            </div>

            <div
              title={`今日累计专注 ${totalFocusedMinutes} 分钟（四支柱参考总目标 ${totalTargetMinutes}m）`}
              className="flex items-baseline gap-3 font-mono tabular-nums"
            >
              <span className="text-[#9aa0ad]">
                <strong className="font-medium text-[#f2f3f5]">
                  {totalFocusedMinutes}m
                </strong>{' '}
                专注
              </span>
            </div>
          </div>

          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
            <div
              className="progress-fill h-full rounded-full transition-all duration-500 ease-out"
              style={{ width: `${clampedProgress}%` }}
            />
          </div>
        </div>
      </div>
    </header>
  );
}
