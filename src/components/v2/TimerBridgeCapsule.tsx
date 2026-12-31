'use client';

import { X } from 'lucide-react';
import {
  PILLAR_FOCUS_LABEL,
  formatFocusMinutes,
  type TimerBridgeContext,
} from '@/lib/v2/timer-bridge';
import { cx } from './ui';

/**
 * 静音计时衔接胶囊：置于输出输入框上方，一键带入本次专注上下文或安静关闭，绝不弹阻断弹窗。
 */
export function TimerBridgeCapsule({
  bridge,
  onApply,
  onDismiss,
  className,
}: {
  bridge: TimerBridgeContext;
  onApply: (bridge: TimerBridgeContext) => void;
  onDismiss: () => void;
  className?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cx(
        'v2-rise mt-2 flex min-h-11 items-center justify-between gap-2 rounded-[14px] border border-v2-line bg-v2-surface px-3 py-0.5 text-[13px] text-v2-ink-2',
        className,
      )}
    >
      <span className="min-w-0 flex-1 truncate">
        刚刚专注{PILLAR_FOCUS_LABEL[bridge.pillar]}{' '}
        <span className="v2-num font-medium text-v2-ink">
          {formatFocusMinutes(bridge.minutes)}
        </span>
      </span>
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={() => onApply(bridge)}
          className="inline-flex h-11 min-h-11 items-center justify-center rounded-[10px] px-3 text-[13px] font-semibold text-v2-accent-ink transition-colors hover:bg-v2-accent-soft"
        >
          带入
        </button>
        <button
          type="button"
          aria-label="关闭计时提示"
          onClick={onDismiss}
          className="inline-flex h-11 w-11 min-h-11 min-w-11 items-center justify-center rounded-full text-v2-ink-3 transition-colors hover:bg-v2-well hover:text-v2-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
