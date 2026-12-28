// ============================================================================
// CompoundOS V13 — Pure Motion Math & Accessibility Helpers
// Zero React/DOM side-effects at import time for deterministic Node testing.
// ============================================================================

export const MOTION_EASE_OUT = 'cubic-bezier(0.22, 1, 0.36, 1)';
export const MOTION_EASE_JELLY = 'cubic-bezier(0.34, 1.56, 0.64, 1)';

export const MOTION_DURATIONS = {
  jellyMs: 260,
  spatialFoldMs: 230,
  dynamicIslandMs: 480,
  themeRevealMs: 520,
  particleMinMs: 700,
  particleMaxMs: 880,
  liquidTabMs: 280,
  deckPromoteMs: 280,
} as const;

export const MAX_PARTICLES = 18;

export type ParticleTone = 'amber' | 'mint' | 'celebration';

export interface ParticleSpec {
  id: number;
  angleDeg: number;
  dx: number;
  dy: number;
  size: number;
  delayMs: number;
  durationMs: number;
  rotationDeg: number;
  color: string;
  shape: 'circle' | 'pill' | 'diamond';
}

const PARTICLE_PALETTES: Readonly<Record<ParticleTone, readonly string[]>> = {
  amber: ['#E6A94D', '#F4C97A', '#E07A5F', '#4B8B73', '#F9E1AD'],
  mint: ['#4B8B73', '#74D8B3', '#E6A94D', '#5E8BB5', '#A8EDD2'],
  celebration: ['#E6A94D', '#4B8B73', '#5E8BB5', '#E07A5F', '#F4C97A'],
};

export interface MatchMediaLike {
  (query: string): { matches: boolean };
}

/**
 * Safely checks `prefers-reduced-motion: reduce`.
 * Accepts an explicit boolean or custom matchMedia function for unit tests.
 */
export function shouldReduceMotion(
  overrideOrMatchMedia?: boolean | MatchMediaLike | null,
): boolean {
  if (typeof overrideOrMatchMedia === 'boolean') {
    return overrideOrMatchMedia;
  }
  const fn: MatchMediaLike | undefined =
    typeof overrideOrMatchMedia === 'function'
      ? overrideOrMatchMedia
      : typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? (q) => window.matchMedia(q)
        : undefined;
  if (!fn) return false;
  try {
    return Boolean(fn('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

/**
 * Computes the exact circular clip-path radius required to cover the entire
 * viewport starting from click origin (x, y).
 */
export function computeRevealRadius(
  x: number,
  y: number,
  viewportWidth: number,
  viewportHeight: number,
): number {
  const w = Number.isFinite(viewportWidth) && viewportWidth > 0 ? viewportWidth : 0;
  const h = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 0;
  const safeX = Number.isFinite(x) ? Math.max(0, Math.min(w, x)) : w / 2;
  const safeY = Number.isFinite(y) ? Math.max(0, Math.min(h, y)) : h / 2;
  const farthestX = Math.max(safeX, w - safeX);
  const farthestY = Math.max(safeY, h - safeY);
  return Math.ceil(Math.hypot(farthestX, farthestY));
}

/**
 * Deterministic radial particle burst generator.
 * - Returns an empty array when `reduced` is true (zero DOM nodes created).
 * - Clamps particle count to <= MAX_PARTICLES (18) and duration to 700–880ms.
 */
export function getParticleBurst(
  count = 14,
  reduced = false,
  tone: ParticleTone = 'celebration',
): ParticleSpec[] {
  if (reduced) return [];
  if (!Number.isFinite(count) || count <= 0) return [];

  const safeCount = Math.max(1, Math.min(MAX_PARTICLES, Math.round(count)));
  const palette = PARTICLE_PALETTES[tone] ?? PARTICLE_PALETTES.celebration;
  const shapes: readonly ParticleSpec['shape'][] = ['circle', 'pill', 'diamond'];
  const particles: ParticleSpec[] = [];

  for (let i = 0; i < safeCount; i += 1) {
    // Even radial distribution with deterministic organic phase offset
    const baseAngle = (360 / safeCount) * i;
    const jitterAngle = (((i * 37) % 19) - 9) * 1.15;
    const angleDeg = (baseAngle + jitterAngle + 360) % 360;
    const rad = (angleDeg * Math.PI) / 180;

    // Slight upward celebration bias (-10px on y) + radial scatter (34px–74px)
    const dist = 34 + ((i * 23) % 41);
    const dx = Math.round(Math.cos(rad) * dist * 10) / 10;
    const dy = Math.round((Math.sin(rad) * dist - 10) * 10) / 10;
    const size = 4 + ((i * 7) % 4); // 4px–7px
    const delayMs = (i % 5) * 20; // 0–80ms stagger
    const durationMs =
      MOTION_DURATIONS.particleMinMs +
      ((i * 29) %
        (MOTION_DURATIONS.particleMaxMs - MOTION_DURATIONS.particleMinMs + 1));
    const rotationDeg = ((i * 53) % 240) - 120;

    particles.push({
      id: i,
      angleDeg: Math.round(angleDeg * 10) / 10,
      dx,
      dy,
      size,
      delayMs,
      durationMs,
      rotationDeg,
      color: palette[i % palette.length]!,
      shape: shapes[i % shapes.length]!,
    });
  }

  return particles;
}

export type DynamicIslandMorphState = 'idle' | 'active' | 'completed';

export function resolveDynamicIslandState(
  status: 'idle' | 'running' | 'paused' | 'completed',
): DynamicIslandMorphState {
  if (status === 'completed') return 'completed';
  if (status === 'running' || status === 'paused') return 'active';
  return 'idle';
}

export interface DeckLayerStyle {
  visible: boolean;
  translateY: number;
  scale: number;
  opacity: number;
  zIndex: number;
}

/**
 * Pure depth-layer geometry for StackedCardDeck (2–3 visible layers).
 * Only activates depth stacking when `total >= 2`; naturally degrades for 0/1 cards.
 */
export function computeDeckLayerStyle(
  depthIndex: number,
  total: number,
  reduced = false,
): DeckLayerStyle {
  if (total <= 0 || depthIndex < 0 || depthIndex >= Math.min(3, total)) {
    return {
      visible: false,
      translateY: 0,
      scale: 1,
      opacity: 0,
      zIndex: 0,
    };
  }
  if (depthIndex === 0 || total === 1) {
    return {
      visible: true,
      translateY: 0,
      scale: 1,
      opacity: 1,
      zIndex: 30,
    };
  }
  const stepY = reduced ? -4 : -6;
  const translateY = depthIndex * stepY;
  const scale = Math.round((1 - depthIndex * 0.036) * 1000) / 1000;
  const opacity = depthIndex === 1 ? 0.78 : 0.48;
  return {
    visible: true,
    translateY,
    scale,
    opacity,
    zIndex: 30 - depthIndex * 10,
  };
}
