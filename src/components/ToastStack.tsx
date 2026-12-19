'use client';

import { CheckCircle2, Info, Sparkles, TriangleAlert, X } from 'lucide-react';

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
      className="pointer-events-none fixed inset-x-0 top-4 z-50 flex flex-col items-center gap-2 px-4 sm:items-end sm:px-6"
    >
      {toasts.map((toast) => {
        const tone = toast.tone ?? 'success';
        const borderClass =
          tone === 'error'
            ? 'border-rose-500/35 bg-zinc-950/95'
            : tone === 'info'
              ? 'border-zinc-700/80 bg-zinc-950/95'
              : 'border-emerald-500/30 bg-zinc-950/95';

        return (
          <div
            key={toast.id}
            className={`animate-toast-enter pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-xl border px-3.5 py-2.5 shadow-[0_12px_36px_-10px_rgba(0,0,0,0.85)] backdrop-blur-md ${borderClass}`}
          >
            {tone === 'error' ? (
              <TriangleAlert className="h-4 w-4 shrink-0 text-rose-400" />
            ) : tone === 'info' ? (
              <Info className="h-4 w-4 shrink-0 text-sky-400" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            )}

            <span className="text-xs font-medium leading-snug text-zinc-100 sm:text-sm">
              {toast.message}
            </span>

            {typeof toast.xp === 'number' && toast.xp > 0 && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.22)]">
                <Sparkles className="h-3 w-3 text-amber-400" />+{toast.xp} XP
              </span>
            )}

            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="关闭通知"
              className="ml-0.5 rounded-md p-0.5 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
