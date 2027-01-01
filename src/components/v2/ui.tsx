'use client';

import { forwardRef, useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, X } from 'lucide-react';
import { ModalShell } from '../ModalShell';

// ============================================================================
// v2 基础组件：按钮 / 胶囊 / 底部面板 / 分割标题
// 栅格 4/8；触控目标 ≥44px；颜色只用 v2 token。
// ============================================================================

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'md' | 'lg' | 'sm';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
  block?: boolean;
}

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    'bg-v2-accent text-v2-on-accent hover:brightness-[1.06] active:brightness-95 disabled:opacity-60',
  secondary:
    'bg-v2-well text-v2-ink hover:brightness-[0.97] active:brightness-95 disabled:opacity-60',
  ghost: 'text-v2-ink-2 hover:bg-v2-well hover:text-v2-ink active:bg-v2-well disabled:opacity-55',
  danger: 'text-v2-danger hover:bg-v2-danger-soft active:bg-v2-danger-soft disabled:opacity-55',
};

const SIZE: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-[14px] rounded-full gap-1.5',
  md: 'h-11 px-4 text-[15px] rounded-full gap-2',
  lg: 'h-12 px-5 text-[16px] rounded-full gap-2',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', loading, icon, block, className, children, disabled, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled || loading}
      className={cx(
        'v2-tactile-btn inline-flex select-none items-center justify-center font-semibold disabled:cursor-not-allowed',
        (variant === 'ghost' || variant === 'danger') && 'v2-tactile-flat',
        VARIANT[variant],
        SIZE[size],
        block && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  );
});

interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  compact?: boolean;
}

export function Chip({ selected, compact, className, children, ...rest }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cx(
        'v2-tactile-btn inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full font-medium',
        compact ? 'min-w-11 px-2.5 text-[13px] sm:min-w-0 sm:px-3.5 sm:text-[14px]' : 'px-4 text-[14px]',
        selected
          ? 'bg-v2-accent text-v2-on-accent'
          : 'bg-v2-well text-v2-ink-2 hover:text-v2-ink',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Tag({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: 'neutral' | 'warn' | 'accent' | 'forest' | 'terra';
}) {
  return (
    <span
      className={cx(
        'inline-flex h-6 items-center rounded-full px-2.5 text-[12px] font-medium',
        tone === 'neutral' && 'bg-v2-well text-v2-ink-2',
        tone === 'warn' && 'bg-v2-warn-soft text-v2-warn',
        tone === 'accent' && 'bg-v2-accent-soft text-v2-accent-ink',
        tone === 'terra' && 'bg-v2-terra-soft text-v2-accent-ink',
        tone === 'forest' && 'bg-v2-forest-soft text-v2-forest',
      )}
    >
      {children}
    </span>
  );
}

export function IconButton({
  label,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cx(
        'v2-tactile-btn v2-tactile-flat inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-v2-ink-2 hover:bg-v2-well hover:text-v2-ink active:bg-v2-well',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

/**
 * 手机：底部面板；桌面：居中对话框。
 * 复用 ModalShell（焦点陷阱、引用计数滚动锁、IME 安全的 Esc、回焦），外面只换 v2 的外观。
 */
export function Sheet({
  open,
  onClose,
  title,
  icon,
  children,
  footer,
  wide,
  resetScrollKey,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  icon?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  resetScrollKey?: string;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [resetScrollKey]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="v2-portal">
      <ModalShell
        open={open}
        onClose={onClose}
        ariaLabel={title}
        backdropClassName="v2-fade fixed inset-0 z-[80] flex items-end justify-center bg-[var(--v2-scrim)] lg:items-center lg:p-6"
        panelClassName={cx(
          'v2-sheet relative flex max-h-[88dvh] w-full flex-col rounded-t-[28px] bg-v2-surface shadow-[var(--v2-shadow-sheet)] outline-none sm:rounded-[28px]',
          wide ? 'lg:max-w-[640px]' : 'lg:max-w-[480px]',
        )}
      >
        <div className="flex items-center justify-between gap-2 border-b border-v2-line px-5 pb-3 pt-3 lg:pt-4">
          <span aria-hidden className="absolute left-1/2 top-2 h-1 w-9 -translate-x-1/2 rounded-full bg-v2-well lg:hidden" />
          <div className="flex min-w-0 items-center gap-2.5 pt-2">
            {icon}
            <h2 className="min-w-0 truncate text-[17px] font-semibold tracking-[-0.015em] text-v2-ink">{title}</h2>
          </div>
          <IconButton label="关闭" onClick={onClose} className="-mr-2 mt-1">
            <X className="h-5 w-5" />
          </IconButton>
        </div>
        <div
          ref={scrollRef}
          className={cx(
            'min-h-0 flex-1 overflow-y-auto px-5 pt-4',
            footer ? 'pb-5' : 'pb-[max(20px,env(safe-area-inset-bottom))]',
          )}
        >
          {children}
        </div>
        {footer && (
          <div className="border-t border-v2-line px-5 pb-[max(16px,env(safe-area-inset-bottom))] pt-3">{footer}</div>
        )}
      </ModalShell>
    </div>,
    document.body,
  );
}

export function Card({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cx(
        'rounded-[24px] bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SectionLabel({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-v2-ink-3">{children}</h3>
      {action}
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 aria-hidden className={cx('h-4 w-4 animate-spin', className)} />;
}

/** 根据日期给出「今天 / 昨天 / 3天前 / 12月3日」 */
export function relativeDay(date: string, today: string): string {
  const toUtc = (d: string) => {
    const [y, m, dd] = d.split('-').map(Number);
    return Date.UTC(y ?? 1970, (m ?? 1) - 1, dd ?? 1);
  };
  const diff = Math.round((toUtc(today) - toUtc(date)) / 86_400_000);
  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  if (diff === -1) return '明天';
  if (diff > 1 && diff < 7) return `${diff}天前`;
  if (diff < -1 && diff > -7) return `${-diff}天后`;
  const [, m, d] = date.split('-').map(Number);
  return `${m}月${d}日`;
}
