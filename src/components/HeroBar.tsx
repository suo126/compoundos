'use client';

import {
  Clock,
  Crown,
  Flame,
  Plus,
  Settings,
  Shield,
  Sparkles,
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
    <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/85 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
      <div className="mx-auto max-w-[1440px] px-3.5 py-3 sm:px-6 lg:px-8">
        {/* Row 1: Brand + Date + Stats Pills + Quick Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Left: Identity & Date */}
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-gradient-to-br from-amber-500/20 via-amber-500/5 to-emerald-500/10 text-amber-400 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold tracking-tight text-zinc-100 sm:text-base">
                  CompoundOS
                </span>
                <span className="hidden rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 sm:inline-block">
                  COCKPIT
                </span>
              </div>
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-400">
                <span className="hidden sm:inline">{fullDate}</span>
                <span className="sm:hidden">{monthDay}</span>
                <span className="text-zinc-600">·</span>
                <span className="text-zinc-300">{weekday}</span>
              </div>
            </div>
          </div>

          {/* Center-Right: Gamified Telemetry Pills */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Level + XP Progress Pill */}
            <div className="hidden items-center gap-2.5 rounded-xl border border-zinc-800/90 bg-zinc-900/75 px-3 py-1.5 md:flex">
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center rounded-md bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-300 ring-1 ring-inset ring-amber-400/25">
                  LV.{stats.level}
                </span>
                <span className="font-mono text-xs tabular-nums text-zinc-300">
                  {stats.total_xp.toLocaleString()} XP
                </span>
              </div>
              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300 transition-all duration-500"
                  style={{ width: `${xpPercent}%` }}
                />
              </div>
              <span className="font-mono text-[10px] tabular-nums text-zinc-500">
                {stats.current_level_xp}/{stats.next_level_xp}
              </span>
            </div>

            {/* Streak + Shield Pill */}
            <div
              title={`当前连胜 ${stats.current_streak} 天 · 历史最佳 ${stats.best_streak} 天 · 剩余护盾 ${stats.shield_remaining} 枚`}
              className="flex items-center gap-1.5 rounded-xl border border-zinc-800/90 bg-zinc-900/75 px-2.5 py-1.5"
            >
              <Flame
                className={`h-3.5 w-3.5 ${
                  stats.current_streak > 0
                    ? 'fill-amber-400/30 text-amber-400'
                    : 'text-zinc-500'
                }`}
              />
              <span className="font-mono text-xs font-semibold tabular-nums text-zinc-100">
                {stats.current_streak}
                <span className="ml-0.5 text-[10px] font-normal text-zinc-400">天</span>
              </span>
              <span className="mx-0.5 h-3 w-px bg-zinc-800" />
              <Shield
                className={`h-3.5 w-3.5 ${
                  stats.shield_active
                    ? 'fill-emerald-400/20 text-emerald-400'
                    : 'text-zinc-600'
                }`}
              />
              <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                {stats.shield_remaining}
              </span>
            </div>

            {/* Desktop Floating Pomodoro Capsule (when active) */}
            {isTimerActive && (
              <button
                type="button"
                onClick={onOpenPomodoro}
                className="hidden items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/12 px-3 py-1.5 text-xs font-medium text-amber-200 shadow-[0_0_20px_rgba(245,158,11,0.18)] transition hover:bg-amber-500/20 lg:inline-flex"
              >
                <span className="relative flex h-2 w-2">
                  {activePomodoro.status === 'running' && (
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex h-2 w-2 rounded-full ${
                      activePomodoro.status === 'running'
                        ? 'bg-amber-400'
                        : 'bg-zinc-400'
                    }`}
                  />
                </span>
                <span className="text-zinc-300">
                  {PILLAR_META[activePomodoro.pillar].shortLabel}
                </span>
                <span className="font-mono text-xs font-semibold tabular-nums text-amber-300">
                  {formatClockMs(activePomodoro.remainingMs)}
                </span>
              </button>
            )}

            {/* Desktop Quick Pomodoro trigger when idle */}
            {!isTimerActive && (
              <button
                type="button"
                onClick={onOpenPomodoro}
                className="hidden items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:bg-zinc-800/90 hover:text-zinc-100 lg:inline-flex"
              >
                <Timer className="h-3.5 w-3.5 text-amber-400" />
                <span>番茄钟</span>
              </button>
            )}

            {/* Desktop Quick Checkout CTA */}
            <button
              type="button"
              onClick={onOpenCheckout}
              className="hidden items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 shadow-[0_4px_16px_-4px_rgba(245,158,11,0.45)] transition hover:bg-amber-400 active:scale-[0.98] lg:inline-flex"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
              <span>结账 / 快记</span>
            </button>

            {/* Settings Gear Button */}
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="打开设置与同步状态"
              className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800/90 bg-zinc-900/80 text-zinc-400 transition hover:border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <Settings className="h-4 w-4" />
              {(syncHasError || syncHasOk) && (
                <span
                  className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full ring-2 ring-zinc-950 ${
                    syncHasError ? 'bg-rose-400' : 'bg-emerald-400'
                  }`}
                />
              )}
            </button>
          </div>
        </div>

        {/* Mobile compact Level + XP row */}
        <div className="mt-2 flex items-center justify-between gap-2 md:hidden">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300 ring-1 ring-inset ring-amber-400/25">
              LV.{stats.level}
            </span>
            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300"
                style={{ width: `${xpPercent}%` }}
              />
            </div>
            <span className="font-mono text-[11px] tabular-nums text-zinc-400">
              {stats.total_xp.toLocaleString()} XP
            </span>
          </div>

          <div className="flex items-center gap-1 font-mono text-[11px] tabular-nums text-zinc-400">
            <Clock className="h-3 w-3 text-emerald-400" />
            <span className="font-medium text-zinc-200">{totalFocusedMinutes}</span>
            <span>/{totalTargetMinutes}m</span>
          </div>
        </div>

        {/* Row 2: Core Visual Anchor — Today's Overall Progress Bar (0% -> 100%) */}
        <div className="mt-3 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-medium text-zinc-300">今日复利完成度</span>
              <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                {completedPillarsCount}/4 支柱达成
              </span>
              {isPerfect && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300 shadow-[0_0_16px_rgba(245,158,11,0.3)]">
                  <Crown className="h-3 w-3 text-amber-400" />
                  今日全满贯
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              <div className="hidden items-center gap-1.5 font-mono text-xs tabular-nums text-zinc-400 md:flex">
                <Clock className="h-3.5 w-3.5 text-emerald-400" />
                <span>今日专注</span>
                <span className="font-semibold text-zinc-100">
                  {totalFocusedMinutes}
                </span>
                <span className="text-zinc-500">/ {totalTargetMinutes} min</span>
              </div>

              <span
                className={`font-mono text-sm font-bold tabular-nums ${
                  isPerfect ? 'text-amber-300' : 'text-zinc-100'
                }`}
              >
                {clampedProgress}%
              </span>
            </div>
          </div>

          <div
            className={`relative h-2.5 w-full overflow-hidden rounded-full border bg-zinc-900 ${
              isPerfect
                ? 'border-amber-400/50 shadow-[0_0_24px_rgba(245,158,11,0.35)]'
                : 'border-zinc-800/90'
            }`}
          >
            <div
              className={`relative h-full rounded-full transition-all duration-700 ease-out ${
                isPerfect
                  ? 'progress-shimmer bg-gradient-to-r from-emerald-500 via-amber-400 to-emerald-300'
                  : 'bg-gradient-to-r from-amber-500 via-amber-400 to-emerald-400'
              }`}
              style={{ width: `${clampedProgress}%` }}
            />
          </div>
        </div>
      </div>
    </header>
  );
}
