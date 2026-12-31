import type { Pillar } from '@/types/compound';

// ============================================================================
// CompoundOS v2.6 (A2) — 静音计时衔接纯函数模块（2 小时 TTL，零弹窗）
// ============================================================================

export const TIMER_BRIDGE_KEY = 'compoundos_v2_timer_bridge_v1';
export const TIMER_BRIDGE_TTL_MS = 2 * 60 * 60 * 1000;

const MAX_FUTURE_SKEW_MS = 60_000;
const MAX_FOCUS_MINUTES = 600;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface TimerBridgeContext {
  pillar: Pillar;
  minutes: number;
  endedAt: number;
}

export const PILLAR_FOCUS_LABEL: Record<Pillar, string> = {
  reading: '阅读',
  english: '单词',
  coding: '编程',
  fitness: '健身',
  thinking: '思考',
};

const VALID_PILLARS: ReadonlySet<string> = new Set<Pillar>([
  'reading',
  'english',
  'coding',
  'fitness',
  'thinking',
]);

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isValidPillar(value: unknown): value is Pillar {
  return typeof value === 'string' && VALID_PILLARS.has(value);
}

export function writeTimerBridge(
  session: TimerBridgeContext,
  storage?: StorageLike | null,
): void {
  const store = resolveStorage(storage);
  if (!store || !session) return;
  if (!isValidPillar(session.pillar)) return;
  if (
    typeof session.minutes !== 'number' ||
    !Number.isFinite(session.minutes) ||
    !Number.isInteger(session.minutes) ||
    session.minutes < 1 ||
    session.minutes > MAX_FOCUS_MINUTES
  ) {
    return;
  }
  if (typeof session.endedAt !== 'number' || !Number.isFinite(session.endedAt)) {
    return;
  }
  try {
    store.setItem(
      TIMER_BRIDGE_KEY,
      JSON.stringify({
        pillar: session.pillar,
        minutes: session.minutes,
        endedAt: session.endedAt,
      }),
    );
  } catch {
    // ignore storage quota / privacy errors
  }
}

export function readTimerBridge(
  now = Date.now(),
  storage?: StorageLike | null,
): TimerBridgeContext | null {
  const store = resolveStorage(storage);
  if (!store) return null;
  const safeNow = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  try {
    const raw = store.getItem(TIMER_BRIDGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const rec = parsed as Record<string, unknown>;
    if (!isValidPillar(rec.pillar)) return null;
    if (
      typeof rec.minutes !== 'number' ||
      !Number.isFinite(rec.minutes) ||
      !Number.isInteger(rec.minutes) ||
      rec.minutes < 1 ||
      rec.minutes > MAX_FOCUS_MINUTES
    ) {
      return null;
    }
    if (typeof rec.endedAt !== 'number' || !Number.isFinite(rec.endedAt)) {
      return null;
    }
    if (safeNow - rec.endedAt > TIMER_BRIDGE_TTL_MS) return null;
    if (rec.endedAt > safeNow + MAX_FUTURE_SKEW_MS) return null;
    return {
      pillar: rec.pillar,
      minutes: rec.minutes,
      endedAt: rec.endedAt,
    };
  } catch {
    return null;
  }
}

export function clearTimerBridge(storage?: StorageLike | null): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.removeItem(TIMER_BRIDGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function formatFocusMinutes(minutes: number): string {
  const safe = Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : 0;
  return `${safe}m`;
}
