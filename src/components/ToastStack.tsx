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
          ? 'border-[#ffb627]/45'
          : tone === 'error'
            ? 'border-[#ff5c5c]/35'
            : tone === 'info'
              ? 'border-[#4da6ff]/35'
              : 'border-[#2dd4a8]/35';

        const surfaceClass = hasXp
          ? 'bg-[linear-gradient(135deg,#252438_0%,#1f2333_56%,#1f2634_100%)] shadow-[inset_0_1px_0_rgba(255,232,175,0.18),0_18px_40px_-10px_rgba(4,6,14,0.88)]'
          : 'bg-[#1f2333] shadow-[inset_0_1px_0_rgba(255,255,255,0.11),0_18px_38px_-12px_rgba(4,6,14,0.85)]';

        const iconBadgeClass = hasXp
          ? 'h-7 w-7 rounded-xl border border-[#2dd4a8]/38 bg-[#2dd4a8]/18 text-[#3de0b6] shadow-[inset_0_1px_0_rgba(190,255,238,0.22)]'
          : tone === 'error'
            ? 'h-6 w-6 rounded-lg bg-[#ff5c5c]/16 text-[#ff8080]'
            : tone === 'info'
              ? 'h-6 w-6 rounded-lg bg-[#4da6ff]/16 text-[#6eb8ff]'
              : 'h-6 w-6 rounded-lg bg-[#2dd4a8]/16 text-[#2dd4a8]';

        const timerBarClass = hasXp
          ? 'bg-gradient-to-r from-[#ffb627] via-[#ffd275] to-[#2dd4a8]'
          : tone === 'error'
            ? 'bg-[#ff5c5c]/80'
            : tone === 'info'
              ? 'bg-[#4da6ff]/80'
              : 'bg-[#2dd4a8]/80';

        const timerStyle = {
          '--toast-duration': `${durationMs}ms`,
        } as CSSProperties;

        return (
          <div
            key={toast.id}
            role={tone === 'error' ? 'alert' : 'status'}
            className={`animate-toast-enter pointer-events-auto relative flex w-full max-w-sm items-center gap-2.5 overflow-hidden rounded-2xl border ${accentRing} border-b-[3px] border-b-black/55 ${surfaceClass} py-2.5 pl-3 pr-2 sm:w-auto sm:max-w-md`}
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

            <span className="min-w-0 flex-1 text-xs font-semibold leading-snug text-[#f7f8fc]">
              {toast.message}
            </span>

            {hasXp && (
              <span className="animate-xp-pop inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#ffe299]/45 border-b-[2px] border-b-[#8c5a06] bg-gradient-to-b from-[#ffc857] to-[#eb9f0e] px-2.5 py-1 font-mono text-xs font-extrabold leading-none tracking-tight tabular-nums text-[#181207] shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_4px_12px_-3px_rgba(255,182,39,0.42)]">
                <Sparkles className="h-3 w-3 shrink-0 stroke-[2.4]" aria-hidden="true" />
                <span>+{toast.xp} XP</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              title="关闭通知"
              aria-label="关闭通知"
              className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-[#98a2be] transition hover:bg-white/[0.08] hover:text-[#f7f8fc] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7"
            >
              <X className="h-3.5 w-3.5" />
            </button>

            {/* Crisp bottom auto-dismiss progress underline */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px] bg-white/[0.06]"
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
