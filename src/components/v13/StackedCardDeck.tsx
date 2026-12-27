'use client';

import { type ReactNode } from 'react';
import { computeDeckLayerStyle } from '@/lib/motion';

export interface StackedCardDeckProps<T> {
  items: readonly T[];
  getKey: (item: T) => string;
  renderFront: (item: T) => ReactNode;
  renderBackPreview?: (item: T, depthIndex: number) => ReactNode;
  slidingOut?: 'left' | 'right' | null;
  ariaLabel?: string;
  className?: string;
}

/**
 * CompoundOS V13 — Stacked Card Deck (2–3 Depth Layers)
 * - 0 items: returns null
 * - 1 item: renders cleanly as a single card (data-v13-deck="single")
 * - >=2 items: shows 1–2 recessed backing cards peeking upward with soft depth shadow,
 *   and smoothly promotes the next card on exit.
 */
export function StackedCardDeck<T>({
  items,
  getKey,
  renderFront,
  renderBackPreview,
  slidingOut = null,
  ariaLabel,
  className = '',
}: StackedCardDeckProps<T>) {
  if (items.length === 0) return null;

  const isStacked = items.length >= 2;
  const frontItem = items[0]!;
  const backItems = isStacked ? items.slice(1, 3) : [];
  const topSpaceClass =
    backItems.length >= 2 ? 'pt-3.5' : backItems.length === 1 ? 'pt-2' : '';
  const backTopClass = backItems.length >= 2 ? 'top-3.5' : 'top-2';

  return (
    <div
      aria-label={ariaLabel}
      data-v13-deck={isStacked ? 'stacked' : 'single'}
      className={`relative ${topSpaceClass} ${className}`}
    >
      {/* Peeking Back Depth Layers (Rendered back-to-front so index 2 sits behind index 1) */}
      {[...backItems].reverse().map((item, revIdx) => {
        const depthIndex = backItems.length - revIdx;
        const layer = computeDeckLayerStyle(depthIndex, items.length, false);
        if (!layer.visible) return null;

        return (
          <div
            key={`deck-back-${getKey(item)}`}
            aria-hidden="true"
            data-v13-deck-index={depthIndex}
            style={{
              transform: `translate3d(0, ${layer.translateY}px, 0) scale(${layer.scale})`,
              opacity: layer.opacity,
              zIndex: layer.zIndex,
            }}
            className={`v13-deck-back-card pointer-events-none absolute inset-x-0 ${backTopClass} h-11 max-h-11 overflow-hidden origin-top rounded-2xl border border-[#1D3E42]/[0.08] bg-[#F2F5F2] px-4 py-2.5 shadow-[0_6px_16px_-8px_rgba(29,62,66,0.18),inset_0_1px_0_rgba(255,255,255,0.75)] dark:border-white/[0.09] dark:bg-[#181c2a] dark:shadow-[0_10px_24px_-10px_rgba(0,0,0,0.68),inset_0_1px_0_rgba(255,255,255,0.08)]`}
          >
            {renderBackPreview ? (
              renderBackPreview(item, depthIndex)
            ) : (
              <div className="h-1.5 w-20 rounded-full bg-[var(--surface-tint-soft)]" />
            )}
          </div>
        );
      })}

      {/* Active Front Card (Guaranteed opaque backing surface so back layers never bleed through) */}
      <div
        key={getKey(frontItem)}
        data-v13-deck-index={0}
        className={`v13-deck-front relative z-30 rounded-2xl bg-[var(--bg-surface-solid)] ${
          slidingOut === 'right'
            ? 'v13-deck-exit-right'
            : slidingOut === 'left'
              ? 'v13-deck-exit-left'
              : 'v13-deck-promote'
        }`}
      >
        {renderFront(frontItem)}
      </div>
    </div>
  );
}
