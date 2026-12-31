'use client';

import { formatDraftAge } from '@/lib/v2/draft-store';
import { cx } from './ui';

/**
 * 极淡一行草稿恢复提示：「已恢复 X草稿 · 清空」
 * 无边框盒、不抢视觉、触控区 ≥44px、零硬编码色值。
 */
export function DraftRestoreChip({
  updatedAt,
  onClear,
  className,
}: {
  updatedAt: number | null;
  onClear: () => void;
  className?: string;
}) {
  if (updatedAt === null) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={cx('inline-flex h-6 items-center gap-0.5 text-[12px] leading-none text-v2-ink-3', className)}
    >
      <span>已恢复 {formatDraftAge(updatedAt)}草稿</span>
      <span aria-hidden="true">·</span>
      <button
        type="button"
        onClick={onClear}
        aria-label="清空已恢复草稿"
        className="inline-flex h-11 min-h-11 min-w-11 -my-2.5 items-center justify-center rounded-full px-2 text-[12px] font-medium text-v2-ink-3 transition-colors hover:bg-v2-well hover:text-v2-ink"
      >
        清空
      </button>
    </div>
  );
}
