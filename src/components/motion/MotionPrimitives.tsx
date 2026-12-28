'use client';

import { memo, useCallback, useEffect, useState, type CSSProperties } from 'react';
import {
  getParticleBurst,
  shouldReduceMotion,
  type ParticleSpec,
  type ParticleTone,
} from '@/lib/motion';

export interface ParticleBurstOptions {
  count?: number;
  tone?: ParticleTone;
  x?: number;
  y?: number;
}

interface BurstEventPayload {
  id: number;
  x: number;
  y: number;
  particles: ParticleSpec[];
  maxDurationMs: number;
}

type BurstListener = (burst: BurstEventPayload) => void;

const listeners = new Set<BurstListener>();
let burstSeq = 0;

/**
 * Global imperative trigger for lightweight GPU particle dissolve bursts.
 * Silently no-ops under `prefers-reduced-motion: reduce` (zero DOM nodes created).
 */
export function triggerParticleBurst(
  anchorEl?: HTMLElement | null,
  opts?: ParticleBurstOptions,
): boolean {
  if (typeof window === 'undefined') return false;
  if (shouldReduceMotion()) return false;

  const particles = getParticleBurst(
    opts?.count ?? 14,
    false,
    opts?.tone ?? 'celebration',
  );
  if (particles.length === 0) return false;

  let x = opts?.x;
  let y = opts?.y;
  if (
    (typeof x !== 'number' || typeof y !== 'number') &&
    anchorEl &&
    typeof anchorEl.getBoundingClientRect === 'function'
  ) {
    const rect = anchorEl.getBoundingClientRect();
    x = rect.left + rect.width / 2;
    y = rect.top + rect.height / 2;
  }

  const resolvedX =
    typeof x === 'number' && Number.isFinite(x) ? x : window.innerWidth / 2;
  const resolvedY =
    typeof y === 'number' && Number.isFinite(y)
      ? y
      : Math.min(180, window.innerHeight * 0.24);

  const maxDurationMs = particles.reduce(
    (max, p) => Math.max(max, p.durationMs + p.delayMs),
    780,
  );

  burstSeq += 1;
  const payload: BurstEventPayload = {
    id: burstSeq,
    x: resolvedX,
    y: resolvedY,
    particles,
    maxDurationMs,
  };

  for (const listener of listeners) {
    listener(payload);
  }
  return true;
}

export function useParticleBurst() {
  const trigger = useCallback(
    (anchorEl?: HTMLElement | null, opts?: ParticleBurstOptions) =>
      triggerParticleBurst(anchorEl, opts),
    [],
  );
  return { trigger };
}

/**
 * Fixed GPU-composited particle burst host mounted once in AppShell.
 * Uses only transform/opacity; creates zero nodes when reduced-motion is active.
 */
export const ParticleBurstLayer = memo(function ParticleBurstLayer() {
  const [bursts, setBursts] = useState<BurstEventPayload[]>([]);

  useEffect(() => {
    const timers: number[] = [];

    const onBurst: BurstListener = (payload) => {
      if (shouldReduceMotion()) return;
      setBursts((prev) => [...prev.slice(-3), payload]);
      const t = window.setTimeout(() => {
        setBursts((prev) => prev.filter((item) => item.id !== payload.id));
      }, payload.maxDurationMs + 140);
      timers.push(t);
    };

    listeners.add(onBurst);
    return () => {
      listeners.delete(onBurst);
      for (const t of timers) {
        window.clearTimeout(t);
      }
    };
  }, []);

  return (
    <div
      data-testid="v13-particle-host"
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[70] overflow-hidden"
    >
      {bursts.map((burst) => (
        <div
          key={burst.id}
          className="absolute left-0 top-0"
          style={{
            transform: `translate3d(${burst.x}px, ${burst.y}px, 0)`,
          }}
        >
          {burst.particles.map((p) => {
            const width = p.shape === 'pill' ? p.size * 1.8 : p.size;
            const height = p.shape === 'pill' ? Math.max(3, p.size * 0.72) : p.size;
            const borderRadius =
              p.shape === 'diamond' ? '2px' : '9999px';
            return (
              <span
                key={p.id}
                data-v13-particle="true"
                className="v13-particle-dot absolute left-0 top-0 block"
                style={
                  {
                    width: `${width}px`,
                    height: `${height}px`,
                    marginLeft: `${-width / 2}px`,
                    marginTop: `${-height / 2}px`,
                    borderRadius,
                    backgroundColor: p.color,
                    '--v13-dx': `${p.dx}px`,
                    '--v13-dy': `${p.dy}px`,
                    '--v13-rot': `${p.rotationDeg}deg`,
                    '--v13-dur': `${p.durationMs}ms`,
                    '--v13-delay': `${p.delayMs}ms`,
                  } as CSSProperties
                }
              />
            );
          })}
        </div>
      ))}
    </div>
  );
});

/**
 * Shared SVG Gooey Liquid Merge filter definition (applied strictly to background
 * indicator layers so foreground text labels stay 100% razor-sharp).
 */
export const GooeyFilterDefs = memo(function GooeyFilterDefs() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      className="pointer-events-none fixed h-0 w-0 overflow-hidden"
    >
      <defs>
        <filter id="v13-gooey-merge" colorInterpolationFilters="sRGB">
          <feGaussianBlur in="SourceGraphic" stdDeviation="3.6" result="blur" />
          <feColorMatrix
            in="blur"
            mode="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 18 -7"
            result="goo"
          />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
      </defs>
    </svg>
  );
});
