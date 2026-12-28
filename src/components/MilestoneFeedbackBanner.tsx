'use client';

import { ArrowUpCircle, Shield, Trophy, X } from 'lucide-react';
import type { MilestoneFeedbackItem } from '@/lib/milestone-feedback';

export interface ActiveMilestoneNotice {
  id: string;
  items: MilestoneFeedbackItem[];
}

interface MilestoneFeedbackBannerProps {
  notice: ActiveMilestoneNotice | null;
  onDismiss: () => void;
}

/**
 * Centralized milestone celebration banner (Grand Slam +50 XP / Shield Consumed / Level Up).
 * Strictly respects `prefers-reduced-motion`: animations & transforms are disabled under reduced-motion.
 */
export function MilestoneFeedbackBanner({
  notice,
  onDismiss,
}: MilestoneFeedbackBannerProps) {
  if (!notice || notice.items.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      data-milestone-feedback="true"
      className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4.5rem)] z-[72] flex justify-center px-4 sm:top-5"
    >
      <div className="animate-toast-enter motion-reduce:animate-none motion-reduce:transition-none motion-reduce:transform-none pointer-events-auto flex w-full max-w-md flex-col gap-2 rounded-2xl border border-amber-accent/50 bg-tint-amber/98 p-3 shadow-[0_18px_42px_-12px_rgba(29,62,66,0.28)] backdrop-blur-sm dark:border-amber-accent/45 dark:bg-[#231f16]/96 dark:shadow-[inset_0_1px_0_rgba(255,226,153,0.18),0_20px_48px_-12px_rgba(4,6,14,0.9)]">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-2">
            {notice.items.map((item) => {
              const Icon =
                item.kind === 'grand_slam'
                  ? Trophy
                  : item.kind === 'shield_consumed'
                    ? Shield
                    : ArrowUpCircle;
              const badgeTone =
                item.kind === 'grand_slam'
                  ? 'border-amber-accent/45 bg-amber-accent/20 text-amber-ink'
                  : item.kind === 'shield_consumed'
                    ? 'border-sky-accent/45 bg-sky-accent/18 text-sky-ink'
                    : 'border-mint-accent/45 bg-mint-accent/18 text-mint-ink';
              const iconTone =
                item.kind === 'grand_slam'
                  ? 'bg-amber-accent/22 text-amber-ink'
                  : item.kind === 'shield_consumed'
                    ? 'bg-sky-accent/20 text-sky-ink'
                    : 'bg-mint-accent/20 text-mint-ink';

              return (
                <div
                  key={`${notice.id}-${item.kind}`}
                  data-milestone-kind={item.kind}
                  className="flex items-start gap-2.5"
                >
                  <span
                    aria-hidden="true"
                    className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl ${iconTone}`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-extrabold tracking-tight text-ink">
                        {item.title}
                      </span>
                      <span
                        className={`rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums ${badgeTone}`}
                      >
                        {item.badge}
                      </span>
                    </div>
                    <p className="mt-0.5 break-words text-[11px] leading-snug text-ink-2">
                      {item.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="关闭激励提示"
            title="关闭激励提示"
            className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-[var(--surface-tint-hover)] hover:text-ink motion-reduce:transition-none sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
