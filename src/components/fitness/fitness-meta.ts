import {
  WORKOUT_SPLIT_TYPES,
  type FitnessDaily,
  type GetFitnessOverviewResponse,
  type CreateWorkoutLogResponse,
  type UpsertFitnessDailyResponse,
  type WorkoutLog,
  type WorkoutSplitType,
} from '@/types/compound';

// ============================================================================
// Extended Fitness Domain Contracts (compatible superset of src/types/compound.ts)
// ============================================================================

export interface ExerciseAttemptSnapshot {
  log_id: string;
  log_date: string;
  weight_kg: number;
  reps: number;
  sets: number;
  estimated_1rm: number;
  created_at: string;
}

export interface ExerciseHistorySummary {
  exercise_name: string;
  normalized_key: string;
  /** 最近一次记录（包含今日最新） */
  last: ExerciseAttemptSnapshot;
  /** 上一次非今日训练记录（如有） */
  previous_session: ExerciseAttemptSnapshot | null;
  /** 历史最佳成绩（按 Epley 估算 1RM 最高，平局取更大重量/更多次数） */
  best_pr: ExerciseAttemptSnapshot;
  /** 历史最大重量记录 */
  max_weight: ExerciseAttemptSnapshot;
  total_entries: number;
}

export interface BodyweightPoint {
  date: string;
  bodyweight_kg: number;
}

export interface RecentSplitDay {
  date: string;
  split_type: WorkoutSplitType | null;
  logs_count: number;
  has_pr: boolean;
  protein_taken: boolean;
  creatine_taken: boolean;
  bodyweight_kg: number | null;
}

export interface FitnessOverviewData extends GetFitnessOverviewResponse {
  exerciseHistoryMap: Record<string, ExerciseHistorySummary>;
  bodyweight_trend_30d: BodyweightPoint[];
  recent_splits_7d: RecentSplitDay[];
  latest_bodyweight_kg: number | null;
  bodyweight_delta_30d: number | null;
  configured?: boolean;
  warning?: string;
}

export interface CreateWorkoutLogExtendedResponse extends CreateWorkoutLogResponse {
  estimated_1rm: number;
  previous_best_1rm: number | null;
  previous_max_weight: number | null;
}

export interface UpsertFitnessDailyExtendedResponse extends UpsertFitnessDailyResponse {
  supplement_bonus_awarded?: boolean;
}

// ============================================================================
// Workout Split Metadata & Smart Quick-Exercise Presets
// ============================================================================

export type SplitPresetScheme = 'bro4' | 'ppl';

export interface SplitMeta {
  id: WorkoutSplitType;
  label: string;
  shortLabel: string;
  subtitle: string;
  exercises: readonly string[];
  badgeClass: string;
}

export const SPLIT_META: Record<WorkoutSplitType, SplitMeta> = {
  chest: {
    id: 'chest',
    label: '胸',
    shortLabel: '胸',
    subtitle: '胸部推举与夹胸',
    exercises: [
      '平板卧推',
      '上斜哑铃卧推',
      '双杠臂屈伸',
      '器械夹胸',
      '龙门架绳索夹胸',
    ],
    badgeClass: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
  },
  back: {
    id: 'back',
    label: '背',
    shortLabel: '背',
    subtitle: '垂直下拉与水平划船',
    exercises: [
      '高位下拉',
      '引体向上',
      '杠铃划船',
      '坐姿器械划船',
      '直臂下压',
    ],
    badgeClass: 'border-sky-500/35 bg-sky-500/15 text-sky-300',
  },
  legs: {
    id: 'legs',
    label: '腿',
    shortLabel: '腿',
    subtitle: '深蹲硬拉与下肢轰炸',
    exercises: [
      '杠铃深蹲',
      '罗马尼亚硬拉',
      '哈克深蹲',
      '倒蹬腿举',
      '坐姿腿屈伸',
    ],
    badgeClass: 'border-amber-500/35 bg-amber-500/15 text-amber-300',
  },
  shoulders_arms: {
    id: 'shoulders_arms',
    label: '肩臂',
    shortLabel: '肩臂',
    subtitle: '三角肌推举与二三头',
    exercises: [
      '坐姿哑铃推举',
      '哑铃侧平举',
      '绳索面拉',
      '杠铃弯举',
      '绳索下压',
    ],
    badgeClass: 'border-violet-500/35 bg-violet-500/15 text-violet-300',
  },
  push: {
    id: 'push',
    label: '推',
    shortLabel: '推',
    subtitle: '胸 · 肩前中束 · 三头',
    exercises: [
      '平板卧推',
      '上斜哑铃卧推',
      '坐姿哑铃推举',
      '双杠臂屈伸',
      '绳索下压',
    ],
    badgeClass: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300',
  },
  pull: {
    id: 'pull',
    label: '拉',
    shortLabel: '拉',
    subtitle: '背 · 后束 · 二头',
    exercises: [
      '引体向上',
      '高位下拉',
      '杠铃划船',
      '绳索面拉',
      '哑铃弯举',
    ],
    badgeClass: 'border-sky-500/35 bg-sky-500/15 text-sky-300',
  },
  full: {
    id: 'full',
    label: '全身',
    shortLabel: '全',
    subtitle: '三大项与复合动作',
    exercises: [
      '杠铃深蹲',
      '平板卧推',
      '传统硬拉',
      '引体向上',
      '站姿推举',
    ],
    badgeClass: 'border-rose-500/35 bg-rose-500/15 text-rose-300',
  },
};

export const SPLIT_SCHEME_GROUPS: Record<
  SplitPresetScheme,
  readonly WorkoutSplitType[]
> = {
  bro4: ['chest', 'back', 'legs', 'shoulders_arms'],
  ppl: ['push', 'pull', 'legs', 'full'],
};

const WORKOUT_SPLIT_SET = new Set<string>(WORKOUT_SPLIT_TYPES);

export function isWorkoutSplitType(value: unknown): value is WorkoutSplitType {
  return typeof value === 'string' && WORKOUT_SPLIT_SET.has(value);
}

export function getSplitSchemeForType(
  split: WorkoutSplitType | null | undefined,
): SplitPresetScheme {
  if (split === 'push' || split === 'pull' || split === 'full') {
    return 'ppl';
  }
  return 'bro4';
}

// ============================================================================
// Normalization, Epley 1RM & Formatting Helpers
// ============================================================================

export function normalizeExerciseKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Unrounded Epley 1RM used for exact PR comparisons.
 * Formula: weight * (1 + reps / 30) (when reps === 1, exact 1RM equals weight).
 */
export function calcEpley1RMRaw(weightKg: number, reps: number): number {
  if (!Number.isFinite(weightKg) || !Number.isFinite(reps)) return 0;
  if (weightKg <= 0 || reps <= 0) return 0;
  if (reps === 1) return weightKg;
  return weightKg * (1 + reps / 30);
}

/**
 * Rounded Epley 1RM (1 decimal place) for UI display.
 */
export function calcEpley1RM(weightKg: number, reps: number): number {
  const raw = calcEpley1RMRaw(weightKg, reps);
  return Math.round(raw * 10) / 10;
}

export function formatKg(weightKg: number): string {
  if (!Number.isFinite(weightKg)) return '0';
  const rounded = Math.round(weightKg * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function formatLiftDisplay(weightKg: number, reps: number): string {
  if (weightKg <= 0) {
    return `自重 × ${reps}`;
  }
  return `${formatKg(weightKg)}kg × ${reps}`;
}

export function formatRestClockMs(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function lookupExerciseHistory(
  map: Record<string, ExerciseHistorySummary>,
  exerciseName: string,
): ExerciseHistorySummary | null {
  const trimmed = exerciseName.trim();
  if (!trimmed) return null;
  const key = normalizeExerciseKey(trimmed);
  return map[key] ?? map[trimmed] ?? null;
}

export function compareAttemptForPR(
  candidate: { weight_kg: number; reps: number },
  incumbent: { weight_kg: number; reps: number },
): number {
  const cand1RM = calcEpley1RMRaw(candidate.weight_kg, candidate.reps);
  const inc1RM = calcEpley1RMRaw(incumbent.weight_kg, incumbent.reps);
  if (Math.abs(cand1RM - inc1RM) > 1e-6) {
    return cand1RM - inc1RM;
  }
  if (Math.abs(candidate.weight_kg - incumbent.weight_kg) > 1e-6) {
    return candidate.weight_kg - incumbent.weight_kg;
  }
  return candidate.reps - incumbent.reps;
}

export function normalizeWorkoutLogRow(raw: Record<string, unknown>): WorkoutLog {
  const splitCandidate = String(raw.split_type ?? 'full');
  const splitType: WorkoutSplitType = isWorkoutSplitType(splitCandidate)
    ? splitCandidate
    : 'full';

  return {
    id: String(raw.id ?? ''),
    log_date: String(raw.log_date ?? '').slice(0, 10),
    split_type: splitType,
    exercise_name: String(raw.exercise_name ?? '').trim(),
    weight_kg: Number(raw.weight_kg) || 0,
    reps: Math.max(0, Math.round(Number(raw.reps) || 0)),
    sets: Math.max(1, Math.round(Number(raw.sets) || 1)),
    is_pr: Boolean(raw.is_pr),
    notes:
      typeof raw.notes === 'string' && raw.notes.trim().length > 0
        ? raw.notes.trim()
        : null,
    created_at: String(raw.created_at ?? new Date().toISOString()),
  };
}

export function normalizeFitnessDailyRow(
  raw: Record<string, unknown>,
): FitnessDaily {
  const rawWeight = raw.bodyweight_kg;
  const parsedWeight =
    rawWeight === null || rawWeight === undefined || rawWeight === ''
      ? null
      : Number(rawWeight);

  return {
    log_date: String(raw.log_date ?? '').slice(0, 10),
    bodyweight_kg:
      parsedWeight !== null && Number.isFinite(parsedWeight)
        ? Math.round(parsedWeight * 100) / 100
        : null,
    protein_taken: Boolean(raw.protein_taken),
    creatine_taken: Boolean(raw.creatine_taken),
    split_type:
      typeof raw.split_type === 'string' && raw.split_type.trim().length > 0
        ? raw.split_type.trim()
        : null,
    updated_at: String(raw.updated_at ?? new Date().toISOString()),
  };
}
