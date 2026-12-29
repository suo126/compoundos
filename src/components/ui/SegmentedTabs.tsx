'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

export interface SegmentedTabItem<T extends string = string> {
  id: T;
  label: string;
  shortLabel?: string;
  badge?: string | number | null;
  badgeTone?: 'default' | 'alert' | 'amber' | 'mint' | 'muted';
  showZeroBadge?: boolean;
  icon?: ReactNode;
}

interface SegmentedTabsProps<T extends string> {
  items: readonly SegmentedTabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  idPrefix?: string;
  className?: string;
  fullWidthOnMobile?: boolean;
}

const BADGE_TONE_CLASSES: Record<
  NonNullable<SegmentedTabItem['badgeTone']>,
  string
> = {
  default: 'bg-[var(--surface-tint-badge)] text-ink-2',
  alert: 'bg-coral-accent/18 text-coral-ink',
  amber: 'bg-amber-accent/18 text-amber-ink',
  mint: 'bg-mint-accent/18 text-mint-ink',
  muted: 'bg-[var(--surface-tint-soft)] text-ink-muted',
};

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  idPrefix = 'seg',
  className = '',
  fullWidthOnMobile = false,
}: SegmentedTabsProps<T>) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [indicator, setIndicator] = useState<{
    x: number;
    width: number;
    ready: boolean;
  }>({ x: 0, width: 0, ready: false });
  const [liquidTrail, setLiquidTrail] = useState<{
    x: number;
    width: number;
    active: boolean;
  }>({ x: 0, width: 0, active: false });
  const prevIndicatorRef = useRef<{ x: number; width: number; ready: boolean }>({
    x: 0,
    width: 0,
    ready: false,
  });
  const trailTimerRef = useRef<number | null>(null);
  const [scrollEdges, setScrollEdges] = useState<{
    left: boolean;
    right: boolean;
  }>({ left: false, right: false });

  const isDenseMobile = items.length >= 3;

  const activeIndex = Math.max(
    0,
    items.findIndex((item) => item.id === value),
  );

  const syncScrollEdges = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const maxScroll = container.scrollWidth - container.clientWidth;
    const nextLeft = container.scrollLeft > 4;
    const nextRight = maxScroll > 4 && container.scrollLeft < maxScroll - 4;
    setScrollEdges((prev) =>
      prev.left === nextLeft && prev.right === nextRight
        ? prev
        : { left: nextLeft, right: nextRight },
    );
  }, []);

  const syncIndicator = useCallback(() => {
    const activeBtn = buttonRefs.current[activeIndex];
    const trackEl = trackRef.current;
    if (!activeBtn || !trackEl) return;
    const nextX = activeBtn.offsetLeft;
    const nextWidth = activeBtn.offsetWidth;
    const prev = prevIndicatorRef.current;
    if (prev.ready && (prev.x !== nextX || prev.width !== nextWidth)) {
      setLiquidTrail({ x: prev.x, width: prev.width, active: true });
      if (trailTimerRef.current !== null) {
        window.clearTimeout(trailTimerRef.current);
      }
      trailTimerRef.current = window.setTimeout(() => {
        setLiquidTrail({ x: nextX, width: nextWidth, active: false });
        trailTimerRef.current = null;
      }, 240);
    }
    prevIndicatorRef.current = { x: nextX, width: nextWidth, ready: true };
    setIndicator((cur) =>
      cur.ready && cur.x === nextX && cur.width === nextWidth
        ? cur
        : { x: nextX, width: nextWidth, ready: true },
    );
    syncScrollEdges();
  }, [activeIndex, syncScrollEdges]);

  useEffect(() => {
    return () => {
      if (trailTimerRef.current !== null) {
        window.clearTimeout(trailTimerRef.current);
      }
    };
  }, []);

  useIsomorphicLayoutEffect(() => {
    syncIndicator();
  }, [syncIndicator, items.length, value]);

  useEffect(() => {
    const trackEl = trackRef.current;
    if (!trackEl) return;

    const handleResize = () => syncIndicator();
    window.addEventListener('resize', handleResize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => syncIndicator());
      observer.observe(trackEl);
      if (scrollContainerRef.current) {
        observer.observe(scrollContainerRef.current);
      }
      for (const btn of buttonRefs.current) {
        if (btn) observer.observe(btn);
      }
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      observer?.disconnect();
    };
  }, [syncIndicator, items.length]);

  useEffect(() => {
    const activeBtn = buttonRefs.current[activeIndex];
    const container = scrollContainerRef.current;
    if (!activeBtn || !container) return;
    if (container.scrollWidth > container.clientWidth) {
      const targetLeft =
        activeBtn.offsetLeft -
        (container.clientWidth - activeBtn.offsetWidth) / 2;
      container.scrollTo({
        left: Math.max(0, targetLeft),
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth',
      });
    }
  }, [activeIndex]);

  const handleSelectItem = useCallback(
    (nextId: T) => {
      if (nextId === value) return;
      onChange(nextId);
      if (typeof window !== 'undefined' && window.scrollY > 120) {
        window.scrollTo({ top: 0, behavior: 'instant' });
      }
    },
    [onChange, value],
  );

  function handleKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIndex = (index + 1) % items.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (index - 1 + items.length) % items.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = items.length - 1;
    }

    if (nextIndex !== null) {
      e.preventDefault();
      const targetItem = items[nextIndex];
      if (!targetItem) return;
      handleSelectItem(targetItem.id);
      buttonRefs.current[nextIndex]?.focus();
    }
  }

  return (
    <div
      className={`relative max-w-full ${fullWidthOnMobile ? 'w-full sm:w-auto' : ''} ${className}`}
    >
      {scrollEdges.left && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 z-20 w-5 rounded-l-xl bg-gradient-to-r from-[var(--bg-canvas)] to-transparent"
        />
      )}
      {scrollEdges.right && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 z-20 w-6 rounded-r-xl bg-gradient-to-l from-[var(--bg-canvas)] via-[var(--bg-canvas)]/80 to-transparent"
        />
      )}
      <div
        ref={scrollContainerRef}
        onScroll={syncScrollEdges}
        className="max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
      <div
        ref={trackRef}
        role="tablist"
        aria-label={ariaLabel}
        className={`tactile-well relative inline-flex items-center gap-0.5 rounded-xl p-1 ${
          fullWidthOnMobile ? 'min-w-full sm:min-w-0' : 'min-w-max'
        }`}
      >
        {/* Sliding GPU-composited Liquid Merge indicator layer (strictly beneath text so copy stays razor-sharp; concentric 12 - 4 = 8px) */}
        {indicator.ready && indicator.width > 0 && (
          <span
            aria-hidden="true"
            data-v13-motion="liquid"
            className="v13-gooey-layer pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
          >
            {liquidTrail.active && liquidTrail.width > 0 && (
              <span
                className="v13-liquid-trail segmented-pill-active absolute inset-y-1 left-0 rounded-lg opacity-85"
                style={{
                  width: `${liquidTrail.width}px`,
                  transform: `translate3d(${liquidTrail.x}px, 0, 0) scaleX(0.92)`,
                }}
              />
            )}
            <span
              className="segmented-indicator v13-liquid-indicator segmented-pill-active absolute inset-y-1 left-0 rounded-lg"
              style={{
                width: `${indicator.width}px`,
                transform: `translate3d(${indicator.x}px, 0, 0)`,
              }}
            />
          </span>
        )}

        {items.map((item, idx) => {
          const isActive = item.id === value;
          const isZeroBadge = item.badge === 0 || item.badge === '0';
          const badgeVisible =
            item.badge !== undefined &&
            item.badge !== null &&
            item.badge !== '' &&
            (!isZeroBadge || Boolean(item.showZeroBadge));
          const resolvedTone =
            isZeroBadge && item.showZeroBadge
              ? 'muted'
              : (item.badgeTone ?? (isActive ? 'amber' : 'default'));
          const badgeClass = BADGE_TONE_CLASSES[resolvedTone];

          return (
            <button
              key={item.id}
              ref={(el) => {
                buttonRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              id={`${idPrefix}-tab-${item.id}`}
              aria-selected={isActive}
              aria-controls={`${idPrefix}-panel-${item.id}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => handleSelectItem(item.id)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              className={`v13-jelly relative z-10 inline-flex min-h-[40px] shrink-0 touch-manipulation select-none items-center justify-center whitespace-nowrap rounded-lg font-semibold tabular-nums sm:min-h-[32px] ${
                isDenseMobile
                  ? 'gap-1 px-2 text-[11px] sm:gap-1.5 sm:px-3 sm:text-xs'
                  : 'gap-1.5 px-3 text-xs sm:px-3.5'
              } ${
                fullWidthOnMobile ? 'flex-1 sm:flex-initial' : ''
              } ${
                isActive
                  ? !indicator.ready
                    ? 'segmented-pill-active font-bold text-ink'
                    : 'font-bold text-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {item.icon && (
                <span
                  aria-hidden="true"
                  className={`shrink-0 transition-colors ${
                    isDenseMobile ? 'hidden sm:inline-flex' : ''
                  } ${
                    isActive ? 'text-brand-teal dark:text-amber-accent' : 'text-ink-muted'
                  }`}
                >
                  {item.icon}
                </span>
              )}
              {item.shortLabel ? (
                <>
                  <span className="sm:hidden">{item.shortLabel}</span>
                  <span className="hidden sm:inline">{item.label}</span>
                </>
              ) : (
                <span>{item.label}</span>
              )}
              {badgeVisible && (
                <span
                  className={`rounded-full font-mono font-extrabold leading-none tabular-nums ${
                    isDenseMobile
                      ? 'px-1 py-0.5 text-[9.5px] sm:px-1.5 sm:text-[10px]'
                      : 'px-1.5 py-0.5 text-[10px]'
                  } ${badgeClass}`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
      </div>
    </div>
  );
}
