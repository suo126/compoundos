import { WORKOUT_SPLIT_TYPES, type WorkoutSplitType } from '@/types/compound';

// ============================================================================
// Lightweight Workout Split Metadata & PR Comparison Helpers
// Split out from fitness-meta.ts so initial Home/Sidebar bundles do not pull
// the 50-exercise EXERCISE_LIBRARY encyclopedia.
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
      '上斜杠铃卧推',
      '平板哑铃卧推',
      '史密斯上斜卧推',
    ],
    badgeClass: 'bg-[var(--surface-tint-soft)] text-ink-muted',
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
      '单臂哑铃划船',
      'T杠划船',
      '传统硬拉',
      '山羊挺身',
    ],
    badgeClass: 'bg-[var(--surface-tint-soft)] text-ink-muted',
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
      '俯卧腿弯举',
      '保加利亚分腿蹲',
      '杠铃臀推',
      '哑铃箭步蹲',
      '站姿提踵',
    ],
    badgeClass: 'bg-[var(--surface-tint-soft)] text-ink-muted',
  },
  shoulders_arms: {
    id: 'shoulders_arms',
    label: '肩臂',
    shortLabel: '肩臂',
    subtitle: '三角肌推举与二三头',
    exercises: [
      '坐姿哑铃推举',
      '哑铃侧平举',
      'Y字侧平举',
      '绳索面拉',
      '绳索V把上推',
      '绳索颈后臂屈伸',
      '杠铃弯举',
      '绳索下压',
      '站姿推举',
      '绳索单臂侧平举',
      '反向蝴蝶机夹胸',
      '哑铃俯身飞鸟',
      '哑铃交替弯举',
      '锤式弯举',
      '上斜哑铃弯举',
      '牧师凳弯举',
      '仰卧杠铃臂屈伸',
    ],
    badgeClass: 'bg-[var(--surface-tint-soft)] text-ink-muted',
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
      '哑铃侧平举',
      'Y字侧平举',
      '绳索V把上推',
      '绳索颈后臂屈伸',
      '绳索下压',
      '器械夹胸',
      '龙门架绳索夹胸',
      '仰卧杠铃臂屈伸',
    ],
    badgeClass: 'bg-[var(--surface-tint-soft)] text-ink-muted',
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
      '坐姿器械划船',
      '绳索面拉',
      '单臂哑铃划船',
      '直臂下压',
      '反向蝴蝶机夹胸',
      '杠铃弯举',
      '哑铃交替弯举',
      '锤式弯举',
      '上斜哑铃弯举',
    ],
    badgeClass: 'bg-[var(--surface-tint-soft)] text-ink-muted',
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
      '罗马尼亚硬拉',
      '保加利亚分腿蹲',
      '悬垂举腿',
      '健腹轮滚动',
      '农夫行走',
    ],
    badgeClass: 'bg-[var(--surface-tint-soft)] text-ink-muted',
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
