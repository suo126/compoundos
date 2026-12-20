'use client';

import {
  Plus,
  Settings,
  Shield,
  Timer,
} from 'lucide-react';
import type { DashboardResponse, Pillar, SyncStatus } from '@/types/compound';
import { CompoundBrandGlyph, FlameStreakSvg } from './TactileIcons';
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
    <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#11131b]/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="mx-auto max-w-[1440px] px-3.5 py-3 sm:px-6 lg:px-8">
        {/* Row 1: Brand + Date + Telemetry + Tactile Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <CompoundBrandGlyph className="h-7 w-7" />
            <span className="text-[15px] font-bold tracking-tight text-[#f7f8fc] sm:text-base">
              CompoundOS
            </span>
            <span className="font-mono text-xs tabular-nums text-[#98a2be]">
              <span className="hidden sm:inline">{fullDate}</span>
              <span className="sm:hidden">{monthDay}</span>
              <span className="mx-1">·</span>
              <span>{weekday}</span>
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Level + XP */}
            <div className="hidden items-center gap-2.5 rounded-xl border border-white/[0.09] bg-[#1d202e] px-3 py-1.5 md:flex">
              <span className="font-mono text-xs font-bold tabular-nums text-[#ffc44d]">
                Lv.{stats.level}
              </span>
              <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[#131621]">
                <div
                  className="progress-fill h-full rounded-full transition-all duration-500"
                  style={{ width: `${xpPercent}%` }}
                />
              </div>
              <span className="font-mono text-[11px] tabular-nums text-[#c4cbe0]">
                {stats.total_xp.toLocaleString()} XP
              </span>
            </div>

            {/* Streak + Shield */}
            <div
              title={`当前连胜 ${stats.current_streak} 天 · 历史最佳 ${stats.best_streak} 天 · 剩余护盾 ${stats.shield_remaining} 枚`}
              className="flex items-center gap-2 rounded-xl border border-[#ffb627]/25 bg-[#1d202e] px-2.5 py-1.5 text-xs tabular-nums"
            >
              <span className="inline-flex items-center gap-1">
                <FlameStreakSvg className="h-3.5 w-3.5" />
                <span className="font-mono font-bold text-[#ffb627]">
                  {stats.current_streak}天
                </span>
              </span>
              <span className="inline-flex items-center gap-0.5 font-mono text-[#98a2be]">
                <Shield className="h-3 w-3" />
                <span>{stats.shield_remaining}</span>
              </span>
            </div>

            {/* Pomodoro Button */}
            <button
              type="button"
              onClick={onOpenPomodoro}
              title="打开专注番茄钟"
              className={`hidden h-9 items-center gap-1.5 rounded-[11px] px-3 text-xs font-semibold transition lg:inline-flex ${
                isTimerActive
                  ? 'border border-[#2dd4a8]/35 bg-[#2dd4a8]/14 text-[#3de0b6]'
                  : 'btn-secondary'
              }`}
            >
              <Timer
                className={`h-3.5 w-3.5 ${
                  isTimerActive ? 'text-[#2dd4a8]' : 'text-[#c4cbe0]'
                }`}
              />
              <span>
                {isTimerActive
                  ? PILLAR_META[activePomodoro.pillar].shortLabel
                  : '番茄钟'}
              </span>
              {isTimerActive && (
                <span className="font-mono font-bold tabular-nums">
                  {formatClockMs(activePomodoro.remainingMs)}
                </span>
              )}
            </button>

            {/* Primary Checkout CTA */}
            <button
              type="button"
              onClick={onOpenCheckout}
              className="btn-primary hidden h-9 items-center gap-1.5 rounded-[11px] px-3 text-xs font-bold text-white lg:inline-flex"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.5] text-white" />
              <span>结账 / 快记</span>
            </button>

            {/* Settings */}
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="打开设置与同步状态"
              title="系统设置与同步状态"
              className="btn-secondary relative flex h-10 w-10 min-h-[40px] items-center justify-center rounded-[11px] text-[#c4cbe0] hover:text-[#f7f8fc] sm:h-9 sm:w-9 sm:min-h-0"
            >
              <Settings className="h-4 w-4" />
              {(syncHasError || syncHasOk) && (
                <span
                  className={`absolute right-2 top-2 h-1.5 w-1.5 rounded-full ${
                    syncHasError ? 'bg-[#ff5c5c]' : 'bg-[#2dd4a8]'
                  }`}
                />
              )}
            </button>
          </div>
        </div>

        {/* Row 2: Today Overall Progress */}
        <div className="mt-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="font-semibold tabular-nums text-[#f7f8fc]">
                4 大支柱达成 {clampedProgress}%
              </span>
              <span className="font-mono tabular-nums text-[#98a2be]">
                {completedPillarsCount}/4 已达标
              </span>
              {isPerfect && (
                <span className="rounded-md border border-[#2dd4a8]/30 bg-[#2dd4a8]/14 px-1.5 py-0.5 text-[11px] font-bold text-[#3de0b6]">
                  全满贯
                </span>
              )}
            </div>

            <div
              title={`今日累计专注 ${totalFocusedMinutes} 分钟（四支柱参考总目标 ${totalTargetMinutes}m）`}
              className="flex items-baseline gap-3 font-mono tabular-nums"
            >
              <span className="text-[#c4cbe0]">
                <strong className="font-bold text-[#f7f8fc]">
                  {totalFocusedMinutes}m
                </strong>{' '}
                专注
              </span>
            </div>
          </div>

          <div className="mt-2 h-2 w-full overflow-hidden rounded-full border border-white/[0.06] bg-[#131621]">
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
