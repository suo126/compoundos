'use client';

import type { CSSProperties } from 'react';
import { AlertCircle, CheckCircle2, Info, Sparkles, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  message: string;
  xp?: number;
  tone?: 'success' | 'info' | 'error';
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
      className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+1rem)] z-[70] flex flex-col items-center gap-2.5 px-4 sm:top-auto sm:bottom-[calc(1.5rem+var(--desktop-capsule-offset,0px))] sm:items-end sm:px-6"
    >
      {toasts.map((toast) => {
        const tone = toast.tone ?? 'success';
        const hasXp = typeof toast.xp === 'number' && toast.xp > 0;
        const durationMs =
          typeof toast.durationMs === 'number' && toast.durationMs > 0
            ? toast.durationMs
            : hasXp
              ? 4200
              : 3800;

        const accentRing = hasXp
          ? 'border-amber-accent/45'
          : tone === 'error'
            ? 'border-coral-accent/35'
            : tone === 'info'
              ? 'border-sky-accent/35'
              : 'border-mint-accent/35';

        const surfaceClass = hasXp
          ? 'bg-surface shadow-[0_14px_34px_-10px_rgba(29,62,66,0.2)] dark:bg-[linear-gradient(135deg,#252438_0%,#1f2333_56%,#1f2634_100%)] dark:shadow-[inset_0_1px_0_rgba(255,232,175,0.18),0_18px_40px_-10px_rgba(4,6,14,0.88)]'
          : 'bg-surface shadow-[0_14px_34px_-10px_rgba(29,62,66,0.18)] dark:bg-elevated dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.11),0_18px_38px_-12px_rgba(4,6,14,0.85)]';

        const iconBadgeClass = hasXp
          ? 'h-7 w-7 rounded-xl border border-mint-accent/35 bg-mint-accent/16 text-mint-ink'
          : tone === 'error'
            ? 'h-6 w-6 rounded-lg bg-coral-accent/16 text-coral-ink'
            : tone === 'info'
              ? 'h-6 w-6 rounded-lg bg-sky-accent/16 text-sky-ink'
              : 'h-6 w-6 rounded-lg bg-mint-accent/16 text-mint-ink';

        const timerBarClass = hasXp
          ? 'bg-gradient-to-r from-[var(--brand-amber)] to-mint-accent dark:from-amber-accent dark:to-mint-accent'
          : tone === 'error'
            ? 'bg-coral-accent/80'
            : tone === 'info'
              ? 'bg-sky-accent/80'
              : 'bg-mint-accent/80';

        const timerStyle = {
          '--toast-duration': `${durationMs}ms`,
        } as CSSProperties;

        return (
          <div
            key={toast.id}
            role={tone === 'error' ? 'alert' : 'status'}
            className={`animate-toast-enter pointer-events-auto relative flex w-full max-w-sm items-center gap-2.5 overflow-hidden rounded-2xl border ${accentRing} dark:border-b-[3px] dark:border-b-black/55 ${surfaceClass} py-2.5 pl-3 pr-2 sm:w-auto sm:max-w-md`}
          >
            <span
              className={`flex shrink-0 items-center justify-center ${iconBadgeClass}`}
              aria-hidden="true"
            >
              {hasXp ? (
                <CheckCircle2 className="h-4 w-4 stroke-[2.3]" />
              ) : tone === 'error' ? (
                <AlertCircle className="h-3.5 w-3.5" />
              ) : tone === 'info' ? (
                <Info className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
            </span>

            <span className="min-w-0 flex-1 text-xs font-semibold leading-snug text-ink">
              {toast.message}
            </span>

            {hasXp && (
              <span className="animate-xp-pop inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#C98E2E]/35 bg-[#E6A94D] px-2.5 py-1 font-mono text-xs font-extrabold leading-none tracking-tight tabular-nums text-[#1C2A2B] dark:border-[#ffe299]/45 dark:bg-gradient-to-b dark:from-[#ffc857] dark:to-[#eb9f0e] dark:text-[var(--ink-dark)]">
                <Sparkles className="h-3 w-3 shrink-0 stroke-[2.4]" aria-hidden="true" />
                <span>+{toast.xp} XP</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              title="关闭通知"
              aria-label="关闭通知"
              className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-ink-muted transition hover:bg-[var(--surface-tint-hover)] hover:text-ink sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7"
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
                className={`animate-toast-timer block h-full w-full ${timerBarClass}`}
              />
            </span>
          </div>
        );
      })}
    </div>
  );
}
