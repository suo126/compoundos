'use client';

import type { MouseEvent as ReactMouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { Moon, Sun } from 'lucide-react';
import { useAppTheme } from '@/lib/theme';
import { computeRevealRadius, shouldReduceMotion } from '@/lib/motion';

interface ViewTransitionLike {
  ready: Promise<void>;
  finished: Promise<void>;
}

type DocumentWithViewTransition = Document & {
  startViewTransition?: (updateCallback: () => void) => ViewTransitionLike;
};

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

  function handleClick(e: ReactMouseEvent<HTMLButtonElement>) {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      toggleTheme();
      return;
    }

    const doc = document as DocumentWithViewTransition;
    const canTransition =
      typeof doc.startViewTransition === 'function' && !shouldReduceMotion();

    if (!canTransition) {
      toggleTheme();
      return;
    }

    let originX = e.clientX;
    let originY = e.clientY;
    // Keyboard activation reports (0, 0) — anchor radial wave at the button center
    if (originX === 0 && originY === 0) {
      const rect = e.currentTarget.getBoundingClientRect();
      originX = rect.left + rect.width / 2;
      originY = rect.top + rect.height / 2;
    }

    const radius = computeRevealRadius(
      originX,
      originY,
      window.innerWidth,
      window.innerHeight,
    );

    const root = document.documentElement;
    root.style.setProperty('--v13-reveal-x', `${Math.round(originX)}px`);
    root.style.setProperty('--v13-reveal-y', `${Math.round(originY)}px`);
    root.style.setProperty('--v13-reveal-r', `${radius}px`);

    try {
      const vt = doc.startViewTransition!(() => {
        flushSync(() => {
          toggleTheme();
        });
      });
      void vt?.finished?.catch(() => {
        // Ignore aborted transition when user toggles rapidly
      });
    } catch {
      toggleTheme();
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      data-testid="theme-toggle-btn"
      className={`v13-icon-btn v13-jelly inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl text-ink-2 hover:text-ink ${
        variant === 'pill'
          ? 'px-3 text-xs font-semibold sm:min-h-[36px]'
          : 'h-10 w-10 sm:h-9 sm:w-9 sm:min-h-[36px] sm:min-w-[36px]'
      } ${className}`}
    >
      {isDark ? (
        <Sun className="h-4 w-4 shrink-0 text-amber-accent" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4 shrink-0 text-brand-teal" aria-hidden="true" />
      )}
      {variant === 'pill' && (
        <span className="hidden sm:inline">{isDark ? '浅色' : '深色'}</span>
      )}
    </button>
  );
}
