import type { CreateWorkoutLogRequest, WorkoutLog, WorkoutSplitType } from '@/types/compound';

// ============================================================================
// CompoundOS v2.6 (A2) — 健身弱网待同步本地队列纯函数模块
// 零 React / DOM 依赖，Node 单测与浏览器端共用。
// ============================================================================

export const FITNESS_PENDING_STORAGE_KEY = 'compoundos_v2_fitness_pending_v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface PendingWorkoutEntry {
  log: WorkoutLog;
  input: CreateWorkoutLogRequest;
  idempotencyKey: string;
}

const VALID_SPLITS: ReadonlySet<string> = new Set<WorkoutSplitType>([
  'chest',
  'back',
  'legs',
  'shoulders_arms',
  'push',
  'pull',
  'full',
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

export function createPendingWorkoutLog(
  input: CreateWorkoutLogRequest,
  opts: { id?: string; today: string; nowIso?: string },
): WorkoutLog {
  const id =
    opts.id ??
    `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const nowIso = opts.nowIso ?? new Date().toISOString();
  return {
    id,
    log_date: opts.today,
    split_type: input.split_type,
    exercise_name: input.exercise_name,
    weight_kg: input.weight_kg,
    reps: input.reps,
    sets: input.sets ?? 1,
    is_pr: false,
    notes: input.notes ?? null,
    created_at: nowIso,
  };
}

export function mergeTodayLogs(
  serverLogs: readonly WorkoutLog[],
  pendingLogs: readonly WorkoutLog[],
): WorkoutLog[] {
  const seen = new Set<string>();
  const merged: WorkoutLog[] = [];
  for (const log of serverLogs ?? []) {
    if (!log || !log.id || seen.has(log.id)) continue;
    seen.add(log.id);
    merged.push(log);
  }
  for (const log of pendingLogs ?? []) {
    if (!log || !log.id || seen.has(log.id)) continue;
    seen.add(log.id);
    merged.push(log);
  }
  return merged;
}

export function groupTodayLogsByExercise(
  logs: readonly WorkoutLog[],
): Array<[string, WorkoutLog[]]> {
  const m = new Map<string, WorkoutLog[]>();
  const sorted = [...(logs ?? [])].sort((a, b) =>
    a.created_at.localeCompare(b.created_at),
  );
  for (const l of sorted) {
    const arr = m.get(l.exercise_name) ?? [];
    arr.push(l);
    m.set(l.exercise_name, arr);
  }
  return [...m.entries()].reverse();
}

export function removePendingWorkoutEntry(
  entries: readonly PendingWorkoutEntry[],
  id: string,
): PendingWorkoutEntry[] {
  return (entries ?? []).filter((e) => e.log.id !== id);
}

function isValidEntry(value: unknown): value is PendingWorkoutEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  if (typeof rec.idempotencyKey !== 'string' || !rec.idempotencyKey.trim()) return false;
  const log = rec.log as Record<string, unknown> | null;
  const input = rec.input as Record<string, unknown> | null;
  if (!log || typeof log !== 'object' || !input || typeof input !== 'object') return false;
  if (typeof log.id !== 'string' || !log.id.trim()) return false;
  if (typeof log.log_date !== 'string' || !log.log_date.trim()) return false;
  if (typeof log.split_type !== 'string' || !VALID_SPLITS.has(log.split_type)) return false;
  if (typeof log.exercise_name !== 'string' || !log.exercise_name.trim()) return false;
  if (typeof log.weight_kg !== 'number' || !Number.isFinite(log.weight_kg)) return false;
  if (typeof log.reps !== 'number' || !Number.isFinite(log.reps)) return false;
  if (typeof log.created_at !== 'string' || !log.created_at.trim()) return false;
  if (typeof input.split_type !== 'string' || !VALID_SPLITS.has(input.split_type)) return false;
  if (typeof input.exercise_name !== 'string' || !input.exercise_name.trim()) return false;
  if (typeof input.weight_kg !== 'number' || !Number.isFinite(input.weight_kg)) return false;
  if (typeof input.reps !== 'number' || !Number.isFinite(input.reps)) return false;
  return true;
}

export function readPendingWorkoutEntries(
  storage?: StorageLike | null,
): PendingWorkoutEntry[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(FITNESS_PENDING_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidEntry).slice(0, 50);
  } catch {
    return [];
  }
}

export function writePendingWorkoutEntries(
  entries: readonly PendingWorkoutEntry[],
  storage?: StorageLike | null,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    if (!entries || entries.length === 0) {
      store.removeItem(FITNESS_PENDING_STORAGE_KEY);
    } else {
      store.setItem(FITNESS_PENDING_STORAGE_KEY, JSON.stringify(entries.slice(0, 50)));
    }
  } catch {
    // ignore storage quota errors
  }
}
