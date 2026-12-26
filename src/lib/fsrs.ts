import { addDaysToDateString, diffCalendarDays } from '@/lib/supabase';

// ============================================================================
// CompoundOS V8 — FSRS-4.5-Inspired Adaptive Spaced Repetition Scheduler
// Models Stability (S, days), Difficulty (D ∈ [1, 10]), Retrievability R(t, S)
// Compatible with legacy stage ladder [1, 3, 7, 14, 30] while unlocking:
//   - Long-term mastery intervals up to 180 days (past the old 30d ceiling)
//   - Overdue recall bonus (remembering a card after long delay boosts stability)
//   - Difficulty adaptation on lapses (harder cards stay tighter after relearning)
// ============================================================================

export type FsrsRating = 'forgot' | 'hard' | 'remembered';

export interface FsrsState {
  stability_days: number;
  difficulty: number;
  reps: number;
  lapses: number;
  last_reviewed_date: string | null;
}

export interface FsrsScheduleResult {
  newStage: number;
  intervalDays: number;
  nextReviewDate: string;
  retrievability: number;
  state: FsrsState;
}

const LEGACY_STAGE_STABILITY = [1, 3, 7, 14, 30, 60, 120] as const;
const MAX_INTERVAL_DAYS = 180;
const MIN_DIFFICULTY = 1.0;
const MAX_DIFFICULTY = 10.0;
const DEFAULT_DIFFICULTY = 5.0;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * 标准 FSRS 遗忘曲线：R(t, S) = (1 + (19/81) * t / S)^(-0.5)
 * 当 t = S 时，理论回忆概率 R ≈ 90%。
 */
export function computeRetrievability(elapsedDays: number, stabilityDays: number): number {
  const safeS = Math.max(0.5, stabilityDays);
  const safeT = Math.max(0, elapsedDays);
  return round2(Math.pow(1 + (19 / 81) * (safeT / safeS), -0.5));
}

/**
 * 将历史仅存 stage 的卡片平滑迁移至 FSRS 状态。
 */
export function migrateLegacyStageToFsrs(
  stage: number,
  lastReviewedDate: string | null = null,
): FsrsState {
  const safeStage = Number.isFinite(stage) ? Math.max(0, Math.floor(stage)) : 0;
  const stability =
    LEGACY_STAGE_STABILITY[Math.min(safeStage, LEGACY_STAGE_STABILITY.length - 1)] ?? 30;
  return {
    stability_days: stability,
    difficulty: DEFAULT_DIFFICULTY,
    reps: safeStage,
    lapses: 0,
    last_reviewed_date: lastReviewedDate,
  };
}

/**
 * 基于 FSRS 动力学计算下次复习间隔与更新后的记忆稳定性/难度状态。
 */
export function computeFsrsSchedule(params: {
  rating: FsrsRating;
  currentStage: number;
  today: string;
  prevState?: Partial<FsrsState> | null;
}): FsrsScheduleResult {
  const safeStage = Number.isFinite(params.currentStage)
    ? Math.max(0, Math.floor(params.currentStage))
    : 0;
  const fallback = migrateLegacyStageToFsrs(safeStage, params.prevState?.last_reviewed_date ?? null);

  const prevS =
    typeof params.prevState?.stability_days === 'number' &&
    Number.isFinite(params.prevState.stability_days) &&
    params.prevState.stability_days > 0
      ? params.prevState.stability_days
      : fallback.stability_days;

  const prevD =
    typeof params.prevState?.difficulty === 'number' &&
    Number.isFinite(params.prevState.difficulty)
      ? clamp(params.prevState.difficulty, MIN_DIFFICULTY, MAX_DIFFICULTY)
      : DEFAULT_DIFFICULTY;

  const prevReps =
    typeof params.prevState?.reps === 'number' && Number.isFinite(params.prevState.reps)
      ? Math.max(0, Math.floor(params.prevState.reps))
      : fallback.reps;

  const prevLapses =
    typeof params.prevState?.lapses === 'number' && Number.isFinite(params.prevState.lapses)
      ? Math.max(0, Math.floor(params.prevState.lapses))
      : 0;

  const prevDate =
    typeof params.prevState?.last_reviewed_date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(params.prevState.last_reviewed_date)
      ? params.prevState.last_reviewed_date
      : null;

  const elapsedDays = prevDate ? Math.max(0, diffCalendarDays(prevDate, params.today)) : prevS;
  const retrievability = computeRetrievability(elapsedDays, prevS);

  // 1) Forgot (Again): 遗忘重置阶段，提升难度，衰减稳定性，次日复查
  if (params.rating === 'forgot') {
    const nextD = round2(clamp(prevD + 1.15, MIN_DIFFICULTY, MAX_DIFFICULTY));
    const postLapseS = round2(clamp(Math.min(prevS * 0.35, 1.5), 0.8, 2));
    return {
      newStage: 0,
      intervalDays: 1,
      nextReviewDate: addDaysToDateString(params.today, 1),
      retrievability,
      state: {
        stability_days: postLapseS,
        difficulty: nextD,
        reps: prevReps + 1,
        lapses: prevLapses + 1,
        last_reviewed_date: params.today,
      },
    };
  }

  // 2) Hard (Fuzzy): 保持阶段，小幅升难，保守推进间隔
  if (params.rating === 'hard') {
    const nextD = round2(clamp(prevD + 0.45, MIN_DIFFICULTY, MAX_DIFFICULTY));
    const nextS = round2(clamp(Math.max(1, prevS * 1.15), 1, MAX_INTERVAL_DAYS));
    const intervalDays = Math.max(1, Math.min(MAX_INTERVAL_DAYS, Math.round(nextS)));
    return {
      newStage: safeStage,
      intervalDays,
      nextReviewDate: addDaysToDateString(params.today, intervalDays),
      retrievability,
      state: {
        stability_days: nextS,
        difficulty: nextD,
        reps: prevReps + 1,
        lapses: prevLapses,
        last_reviewed_date: params.today,
      },
    };
  }

  // 3) Remembered (Good):
  // - 均值回归微降难度 D
  // - 对于无失误且准时复习的 0..3 阶卡片，保持直觉化的 [3, 7, 14, 30] 基线；
  // - 一旦进入逾期回忆奖励、有历史失误（高难度）、或突破第 4 阶（长期熟练），
  //   由 FSRS 动力学自适应扩展至最长 180 天！
  const nextStage = safeStage + 1;
  const nextD = round2(
    clamp(prevD - 0.35 + 0.1 * (DEFAULT_DIFFICULTY - prevD), MIN_DIFFICULTY, MAX_DIFFICULTY),
  );

  const isCleanOnTimeEarlyLadder =
    prevLapses === 0 &&
    safeStage <= 3 &&
    elapsedDays <= prevS + 2;

  let nextS: number;
  if (isCleanOnTimeEarlyLadder) {
    nextS = LEGACY_STAGE_STABILITY[nextStage] ?? 30;
  } else {
    // FSRS stability growth factor: harder cards grow slower; overdue successful recalls grow faster
    const difficultyFactor = clamp(1.35 - (nextD - 1) * 0.065, 0.72, 1.35);
    const overdueBonus = elapsedDays > prevS ? 1 + Math.min(0.85, (1 - retrievability) * 1.4) : 1;
    const baseMultiplier = nextStage <= 1 ? 2.6 : 2.05;
    nextS = round2(
      clamp(
        Math.max(prevS + 1, prevS * baseMultiplier * difficultyFactor * overdueBonus),
        1,
        MAX_INTERVAL_DAYS,
      ),
    );
  }

  const intervalDays = Math.max(1, Math.min(MAX_INTERVAL_DAYS, Math.round(nextS)));

  return {
    newStage: nextStage,
    intervalDays,
    nextReviewDate: addDaysToDateString(params.today, intervalDays),
    retrievability,
    state: {
      stability_days: nextS,
      difficulty: nextD,
      reps: prevReps + 1,
      lapses: prevLapses,
      last_reviewed_date: params.today,
    },
  };
}
