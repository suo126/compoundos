'use client';

import { Moon, Sun } from 'lucide-react';
import { useAppTheme } from '@/lib/theme';

interface ThemeToggleButtonProps {
  /** 'compact' = icon-only 40px target; 'pill' = icon + label on wide desktop */
  variant?: 'compact' | 'pill';
  className?: string;
}

export function ThemeToggleButton({
  variant = 'compact',
  className = '',
}: ThemeToggleButtonProps) {
  const { isDark, toggleTheme } = useAppTheme();
  const label = isDark ? '切换浅色模式' : '切换深色模式';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      data-testid="theme-toggle-btn"
      className={`btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl text-ink-2 hover:text-ink active:scale-[0.97] ${
        variant === 'pill' ? 'px-3 text-xs font-semibold sm:min-h-[36px]' : 'h-10 w-10 sm:h-9 sm:w-9 sm:min-h-[36px] sm:min-w-[36px]'
      } ${className}`}
    >
      {isDark ? (
        <Sun className="h-4 w-4 shrink-0 text-[#ffb627]" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4 shrink-0 text-[#1D3E42]" aria-hidden="true" />
      )}
      {variant === 'pill' && (
        <span className="hidden sm:inline">{isDark ? '浅色' : '深色'}</span>
      )}
    </button>
  );
}
