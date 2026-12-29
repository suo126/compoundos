'use client';

import type { CSSProperties } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Sparkles,
  X,
} from 'lucide-react';
import type { ToastTone } from '@/types/compound';
import { resolveToastTone } from '@/lib/toast-tone';

export { resolveToastTone, type ToastTone };

export interface ToastItem {
  id: string;
  message: string;
  xp?: number;
  tone?: ToastTone;
  durationMs?: number;
}

interface ToastStackProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      data-testid="toast-stack"
      className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+1rem)] z-[70] flex flex-col items-center gap-2.5 px-4 lg:top-auto lg:bottom-[calc(1.5rem+var(--desktop-capsule-offset,0px))] lg:items-end lg:px-6 xl:top-3 xl:bottom-auto xl:left-1/2 xl:right-auto xl:-translate-x-1/2 xl:items-center xl:px-0"
    >
      {toasts.map((toast) => {
        const tone = resolveToastTone(toast.message, toast.xp, toast.tone);
        const hasXp = typeof toast.xp === 'number' && toast.xp > 0;
        const isCelebratoryXp = hasXp && tone === 'success';
        const durationMs =
          typeof toast.durationMs === 'number' && toast.durationMs > 0
            ? toast.durationMs
            : hasXp
              ? 4200
              : tone === 'error' || tone === 'warning'
                ? 4600
                : 3800;

        const accentRing =
          tone === 'error'
            ? 'border-coral-accent/45 dark:border-coral-accent/45'
            : tone === 'warning'
              ? 'border-amber-accent/55 dark:border-amber-accent/50'
              : tone === 'info'
                ? 'border-sky-accent/40 dark:border-sky-accent/40'
                : isCelebratoryXp
                  ? 'border-amber-accent/45'
                  : 'border-mint-accent/40 dark:border-mint-accent/40';

        const surfaceClass =
          tone === 'error'
            ? 'bg-tint-coral shadow-[0_14px_34px_-10px_rgba(160,55,40,0.22)] dark:bg-[#2b1a1c] dark:shadow-[inset_0_1px_0_rgba(255,190,180,0.12),0_18px_38px_-12px_rgba(4,6,14,0.88)]'
            : tone === 'warning'
              ? 'bg-tint-amber shadow-[0_14px_34px_-10px_rgba(165,112,27,0.22)] dark:bg-[#2a2214] dark:shadow-[inset_0_1px_0_rgba(255,224,148,0.14),0_18px_38px_-12px_rgba(4,6,14,0.88)]'
              : tone === 'info'
                ? 'bg-tint-sky shadow-[0_14px_34px_-10px_rgba(29,62,66,0.18)] dark:bg-[#192334] dark:shadow-[inset_0_1px_0_rgba(160,210,255,0.12),0_18px_38px_-12px_rgba(4,6,14,0.86)]'
                : isCelebratoryXp
                  ? 'bg-surface shadow-[0_14px_34px_-10px_rgba(29,62,66,0.2)] dark:bg-[linear-gradient(135deg,#252438_0%,#1f2333_56%,#1f2634_100%)] dark:shadow-[inset_0_1px_0_rgba(255,232,175,0.18),0_18px_40px_-10px_rgba(4,6,14,0.88)]'
                  : 'bg-tint-mint shadow-[0_14px_34px_-10px_rgba(29,62,66,0.18)] dark:bg-[#162724] dark:shadow-[inset_0_1px_0_rgba(148,245,218,0.12),0_18px_38px_-12px_rgba(4,6,14,0.86)]';

        const iconBadgeClass =
          tone === 'error'
            ? 'h-6 w-6 rounded-lg bg-coral-accent/18 text-coral-ink'
            : tone === 'warning'
              ? 'h-6 w-6 rounded-lg bg-amber-accent/22 text-amber-ink'
              : tone === 'info'
                ? 'h-6 w-6 rounded-lg bg-sky-accent/18 text-sky-ink'
                : isCelebratoryXp
                  ? 'h-7 w-7 rounded-xl border border-mint-accent/35 bg-mint-accent/16 text-mint-ink'
                  : 'h-6 w-6 rounded-lg bg-mint-accent/18 text-mint-ink';

        const timerBarClass =
          tone === 'error'
            ? 'bg-coral-accent/85'
            : tone === 'warning'
              ? 'bg-amber-accent/85'
              : tone === 'info'
                ? 'bg-sky-accent/80'
                : isCelebratoryXp
                  ? 'bg-gradient-to-r from-[var(--brand-amber)] to-mint-accent dark:from-amber-accent dark:to-mint-accent'
                  : 'bg-mint-accent/80';

        const timerStyle = {
          '--toast-duration': `${durationMs}ms`,
        } as CSSProperties;

        return (
          <div
            key={toast.id}
            role={tone === 'error' ? 'alert' : 'status'}
            data-toast-tone={tone}
            className={`animate-toast-enter motion-reduce:animate-none pointer-events-auto relative flex w-full max-w-sm items-center gap-2.5 overflow-hidden rounded-2xl border ${accentRing} dark:border-b-[3px] dark:border-b-black/55 ${surfaceClass} py-2.5 pl-3 pr-2 sm:w-auto sm:max-w-md lg:max-w-[340px] xl:max-w-[400px]`}
          >
            <span
              className={`flex shrink-0 items-center justify-center ${iconBadgeClass}`}
              aria-hidden="true"
            >
              {tone === 'error' ? (
                <AlertCircle className="h-3.5 w-3.5" />
              ) : tone === 'warning' ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : tone === 'info' ? (
                <Info className="h-3.5 w-3.5" />
              ) : isCelebratoryXp ? (
                <CheckCircle2 className="h-4 w-4 stroke-[2.3]" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
            </span>

            <span className="min-w-0 flex-1 break-words text-xs font-semibold leading-snug text-ink">
              {toast.message}
            </span>

            {hasXp && (
              <span className="animate-xp-pop motion-reduce:animate-none inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#C98E2E]/35 bg-[#E6A94D] px-2.5 py-1 font-mono text-xs font-extrabold leading-none tracking-tight tabular-nums text-[#1C2A2B] dark:border-[#ffe299]/45 dark:bg-gradient-to-b dark:from-[#ffc857] dark:to-[#eb9f0e] dark:text-[var(--ink-dark)]">
                <Sparkles className="h-3 w-3 shrink-0 stroke-[2.4]" aria-hidden="true" />
                <span>+{toast.xp} XP</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              title="关闭通知"
              aria-label="关闭通知"
              className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-[var(--surface-tint-hover)] hover:text-ink lg:h-7 lg:w-7 lg:min-h-0 lg:min-w-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>

            {/* Crisp bottom auto-dismiss progress underline */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px] bg-[var(--surface-tint-soft)]"
            >
              <span
                style={timerStyle}
                className={`animate-toast-timer motion-reduce:animate-none block h-full w-full ${timerBarClass}`}
              />
            </span>
          </div>
        );
      })}
    </div>
  );
}
