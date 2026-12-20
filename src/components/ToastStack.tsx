'use client';

import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  message: string;
  xp?: number;
  tone?: 'success' | 'info' | 'error';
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
      className="pointer-events-none fixed inset-x-0 top-4 z-50 flex flex-col items-center gap-2.5 px-4 sm:items-end sm:px-6"
    >
      {toasts.map((toast) => {
        const tone = toast.tone ?? 'success';
        const accentRing =
          tone === 'error'
            ? 'border-[#ff5c5c]/35'
            : tone === 'info'
              ? 'border-[#4da6ff]/35'
              : 'border-[#2dd4a8]/35';

        const iconBadgeClass =
          tone === 'error'
            ? 'bg-[#ff5c5c]/16 text-[#ff8080]'
            : tone === 'info'
              ? 'bg-[#4da6ff]/16 text-[#6eb8ff]'
              : 'bg-[#2dd4a8]/16 text-[#2dd4a8]';

        return (
          <div
            key={toast.id}
            className={`animate-toast-enter pointer-events-auto flex w-full max-w-sm items-center gap-2.5 rounded-2xl border ${accentRing} border-b-[3px] border-b-black/50 bg-[#1f2333] py-2 pl-3 pr-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.11),0_18px_38px_-12px_rgba(4,6,14,0.85)] sm:w-auto`}
          >
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${iconBadgeClass}`}
              aria-hidden="true"
            >
              {tone === 'error' ? (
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

            {typeof toast.xp === 'number' && toast.xp > 0 && (
              <span className="animate-xp-pop shrink-0 rounded-lg border border-[#ffb627]/40 bg-[#ffb627]/16 px-2 py-0.5 font-mono text-xs font-bold tabular-nums text-[#ffd275]">
                +{toast.xp} XP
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
          </div>
        );
      })}
    </div>
  );
}
