'use client';

import { Play, Sparkles, SlidersHorizontal } from 'lucide-react';
import type { DailyCorePillar, Pillar } from '@/types/compound';
import { TWO_MINUTE_ICEBREAKERS } from '@/lib/atomic-habits';
import { useWorkbenchPreferences } from '@/lib/preferences';
import { PILLAR_META } from '@/components/ui-meta';

interface PillarCueStripProps {
  pillar: DailyCorePillar;
  onStartFocus: (pillar: Pillar, minutes?: number) => void;
  onOpenSettings?: (section?: 'targets' | 'focus' | 'integrations' | 'data') => void;
}

/**
 * 支柱页 If-Then 触发线索提示条（原子习惯 · 显而易见 → 2 分钟简便启动闭环）
 * 当用户在首页或设置里配置了该支柱的实施意图线索时，立即在对应专栏顶栏呈现。
 */
export function PillarCueStrip({
  pillar,
  onStartFocus,
  onOpenSettings,
}: PillarCueStripProps) {
  const prefs = useWorkbenchPreferences();
  const cue = prefs.atomic_cues[pillar]?.trim();
  if (!cue) return null;

  const meta = PILLAR_META[pillar];
  const icebreaker = TWO_MINUTE_ICEBREAKERS[pillar];

  return (
    <div
      role="region"
      aria-label={`${meta.shortLabel} If-Then 触发线索`}
      className={`tactile-well flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs ${meta.accentBorder}`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2 sm:items-center">
        <Sparkles className={`mt-0.5 h-3.5 w-3.5 shrink-0 sm:mt-0 ${meta.accentText}`} />
        <p className="min-w-0 break-words leading-snug text-[#d9e0f2]">
          <span className={`mr-1.5 font-bold ${meta.accentText}`}>触发线索</span>
          <span>{cue}</span>
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => onStartFocus(pillar, 2)}
          className={`inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 text-[11px] font-bold transition-[background-color,border-color,transform] duration-150 active:scale-[0.97] sm:min-h-[28px] sm:px-2 ${meta.accentBorder} ${meta.accentBgSoft} ${meta.accentText} [@media(hover:hover)_and_(pointer:fine)]:hover:brightness-110`}
        >
          <Play className="h-2.5 w-2.5 fill-current" />
          <span className="sm:hidden">2m·{icebreaker.shortLabel}</span>
          <span className="hidden sm:inline">2m · {icebreaker.label}</span>
        </button>

        {onOpenSettings && (
          <button
            type="button"
            onClick={() => onOpenSettings('targets')}
            aria-label={`编辑${meta.shortLabel} If-Then 线索`}
            title="修改 If-Then 实施意图"
            className="btn-tertiary flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#9fa9c6] hover:text-[#f7f8fc] sm:min-h-[28px] sm:min-w-[28px]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
