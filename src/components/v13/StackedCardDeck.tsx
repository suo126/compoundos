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
            className="v13-deck-back-card pointer-events-none absolute inset-x-0 top-3.5 min-h-[72px] origin-top rounded-2xl border border-[#1D3E42]/[0.07] bg-surface px-4 py-3 shadow-[0_6px_18px_-8px_rgba(29,62,66,0.16)] dark:border-white/[0.08] dark:bg-[#191d2b] dark:shadow-[0_10px_24px_-10px_rgba(0,0,0,0.65)]"
          >
            {renderBackPreview ? (
              renderBackPreview(item, depthIndex)
            ) : (
              <div className="h-3 w-2/5 rounded-full bg-[var(--surface-tint-soft)]" />
            )}
          </div>
        );
      })}

      {/* Active Front Card */}
      <div
        key={getKey(frontItem)}
        data-v13-deck-index={0}
        className={`v13-deck-front relative z-30 ${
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
