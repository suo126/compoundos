'use client';

import type { DashboardResponse } from '@/types/compound';
import { FlameStreakSvg } from '@/components/TactileIcons';

export function MotivationPill({
  dashboard,
  loading,
  onOpen,
}: {
  dashboard: DashboardResponse | null;
  loading: boolean;
  onOpen: () => void;
}) {
  if (dashboard) {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label={`动力与复盘：Lv.${dashboard.stats.level}，${dashboard.stats.total_xp} XP，连续 ${dashboard.stats.current_streak} 天`}
        className="v2-tactile-btn v2-num inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-v2-line bg-v2-surface px-3 text-[13px] font-medium text-v2-ink-2 hover:bg-v2-well"
      >
        <FlameStreakSvg className="h-4 w-4 shrink-0" />
        <span>
          Lv.{dashboard.stats.level} · {dashboard.stats.total_xp} XP
        </span>
      </button>
    );
  }

  if (loading) {
    return (
      <span
        aria-hidden
        className="v2-num inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-v2-line bg-v2-surface px-3 text-[13px] text-v2-ink-3"
      >
        <FlameStreakSvg className="h-4 w-4 shrink-0 opacity-50" />
        <span>— XP</span>
      </span>
    );
  }

  return null;
}
