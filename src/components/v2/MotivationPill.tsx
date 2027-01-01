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
        className="group v2-tactile-btn v2-num inline-flex min-h-11 -my-1.5 shrink-0 items-center justify-center rounded-full"
      >
        <span className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full bg-v2-well px-3 text-[12.5px] font-medium text-v2-ink-2 transition-colors group-hover:bg-v2-accent-soft group-hover:text-v2-accent-ink">
          <FlameStreakSvg className="h-3.5 w-3.5 shrink-0" />
          <span className="font-semibold text-v2-ink group-hover:text-v2-accent-ink">
            Lv.{dashboard.stats.level}
          </span>
          <span className="text-v2-ink-3 group-hover:text-v2-accent-ink">
            · {dashboard.stats.total_xp} XP
          </span>
        </span>
      </button>
    );
  }

  if (loading) {
    return (
      <span
        aria-hidden
        className="v2-num inline-flex min-h-11 -my-1.5 shrink-0 items-center justify-center"
      >
        <span className="inline-flex h-8 items-center gap-1.5 rounded-full bg-v2-well px-3 text-[12.5px] text-v2-ink-3">
          <FlameStreakSvg className="h-3.5 w-3.5 shrink-0 opacity-50" />
          <span>— XP</span>
        </span>
      </span>
    );
  }

  return null;
}
