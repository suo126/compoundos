'use client';

import { X } from 'lucide-react';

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
        const dotClass =
          tone === 'error'
            ? 'bg-[#d97777]'
            : tone === 'info'
              ? 'bg-[#8a8f98]'
              : 'bg-[#d99b43]';

        return (
          <div
            key={toast.id}
            className="animate-toast-enter pointer-events-auto flex max-w-sm items-center gap-2.5 rounded-lg bg-[#1c1e22]/95 px-3.5 py-2.5 shadow-2xl shadow-black/80 ring-1 ring-white/[0.08] backdrop-blur-md"
          >
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} />

            <span className="text-xs font-medium leading-snug text-[#f2f3f5]">
              {toast.message}
            </span>

            {typeof toast.xp === 'number' && toast.xp > 0 && (
              <span className="shrink-0 text-xs font-semibold tabular-nums text-[#d99b43]">
                +{toast.xp} XP
              </span>
            )}

            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="关闭通知"
              className="ml-0.5 rounded p-0.5 text-[#6c727f] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
