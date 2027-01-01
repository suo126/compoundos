'use client';

import type { ReactNode } from 'react';
import { cx } from './ui';

/**
 * 温和胶囊提示：用于 AI 超时 / 断网待同步等非打扰式反馈。
 * 绝不使用红/橙告警色，不弹层、不遮挡；可选右侧轻量重试按钮（≥44px 触控）。
 */
export function SoftCapsule({
  children,
  actionLabel,
  onAction,
  actionLoading,
  className,
}: {
  children: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  actionLoading?: boolean;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cx(
        'v2-rise flex min-h-11 items-center justify-between gap-2 rounded-[18px] bg-v2-accent-soft px-4 py-1.5 text-[13px] leading-snug text-v2-accent-ink shadow-[var(--v2-shadow-subtle)]',
        className,
      )}
    >
      <span className="min-w-0 flex-1">{children}</span>
      {actionLabel && onAction && (
        <button
          type="button"
          disabled={actionLoading}
          onClick={onAction}
          className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-full px-3.5 text-[13px] font-semibold text-v2-accent-ink transition-colors hover:bg-v2-well disabled:cursor-not-allowed disabled:opacity-55"
        >
          {actionLoading ? '同步中…' : actionLabel}
        </button>
      )}
    </div>
  );
}
