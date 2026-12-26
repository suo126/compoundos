import type { WorkoutLog } from '@/types/compound';
import {
  EXERCISE_LIBRARY,
  EXERCISE_MUSCLE_GROUP_META,
  calcEpley1RM,
  formatKg,
  lookupExerciseSpec,
  normalizeExerciseKey,
  type ExerciseHistorySummary,
  type ExerciseSpec,
} from '@/components/fitness/fitness-meta';
import { CHECKOUT_PROTOCOL_BLOCK } from '@/lib/prompts';

// ============================================================================
// CompoundOS V8 — Progressive Overload, Alternatives & Workout Summary Engine
// Pure module: zero server/Node/Supabase imports.
// ============================================================================

export interface ProgressiveOverloadTarget {
  referenceLabel: '上次训练' | '最近记录';
  lastWeightKg: number;
  lastReps: number;
  lastEstimated1RM: number;
  weightStepKg: number;
  repStep: number;
  targetWeightKg: number;
  targetWeightReps: number;
  targetRepsWeightKg: number;
  targetReps: number;
  isBodyweight: boolean;
}

/**
 * 基于历史记录计算「上次表现」与「今日突破小目标」：
 * - 大重量/常规增肌动作：+2.5kg 或 +1 次
 * - 小重量多次（pump 泵感孤立动作）：+1.25kg 或 +2 次
 */
export function computeProgressiveOverloadTarget(
  history: ExerciseHistorySummary | null | undefined,
  spec?: ExerciseSpec | null,
): ProgressiveOverloadTarget | null {
  if (!history) return null;

  const ref = history.previous_session ?? history.last;
  const referenceLabel = history.previous_session ? '上次训练' : '最近记录';
  const lastWeightKg = Number(ref.weight_kg) || 0;
  const lastReps = Math.max(1, Math.round(Number(ref.reps) || 1));
  const lastEstimated1RM = calcEpley1RM(lastWeightKg, lastReps);
  const isBodyweight = lastWeightKg <= 0;
  const isPumpStyle = spec?.repStyle === 'pump';
  const weightStepKg = isPumpStyle ? 1.25 : 2.5;
  const repStep = isPumpStyle ? 2 : 1;

  return {
    referenceLabel,
    lastWeightKg,
    lastReps,
    lastEstimated1RM,
    weightStepKg,
    repStep,
    targetWeightKg: isBodyweight
      ? 0
      : Math.round((lastWeightKg + weightStepKg) * 100) / 100,
    targetWeightReps: lastReps,
    targetRepsWeightKg: lastWeightKg,
    targetReps: lastReps + repStep,
    isBodyweight,
  };
}

/**
 * 器械排队替代动作：根据同肌群推荐 2–3 个可替代动作（优先相同主练肌束）
 */
export function findSameMuscleAlternatives(
  exerciseName: string,
  limit = 3,
): ExerciseSpec[] {
  const currentSpec = lookupExerciseSpec(exerciseName);
  if (!currentSpec) return [];

  const currentKey = normalizeExerciseKey(exerciseName);
  const candidates = EXERCISE_LIBRARY.filter(
    (spec) =>
      spec.muscleGroup === currentSpec.muscleGroup &&
      normalizeExerciseKey(spec.name) !== currentKey,
  );

  // Sort same primaryMuscle first, then similar repStyle
  const ranked = [...candidates].sort((a, b) => {
    const aSamePrimary =
      a.primaryMuscle === currentSpec.primaryMuscle ? 0 : 1;
    const bSamePrimary =
      b.primaryMuscle === currentSpec.primaryMuscle ? 0 : 1;
    if (aSamePrimary !== bSamePrimary) return aSamePrimary - bSamePrimary;

    const aSameStyle = a.repStyle === currentSpec.repStyle ? 0 : 1;
    const bSameStyle = b.repStyle === currentSpec.repStyle ? 0 : 1;
    return aSameStyle - bSameStyle;
  });

  return ranked.slice(0, Math.max(1, limit));
}

export interface WorkoutSessionSummary {
  date: string;
  splitLabel: string;
  totalVolumeKg: number;
  totalSets: number;
  prCount: number;
  exerciseCount: number;
  muscleGroups: string[];
  topLifts: Array<{
    name: string;
    weightKg: number;
    reps: number;
    sets: number;
    volumeKg: number;
    isPr: boolean;
  }>;
  markdown: string;
  aiReviewPrompt: string;
}

/**
 * 汇总当天训练总容量（Total Volume kg）、组数、PR 数、锻炼肌群摘要与 Markdown/AI 点评文本
 */
export function computeWorkoutSessionSummary(
  todayLogs: readonly WorkoutLog[],
  splitLabel: string,
  date: string,
): WorkoutSessionSummary {
  let totalVolumeKg = 0;
  let totalSets = 0;
  let prCount = 0;
  const muscleSet = new Set<string>();
  const exerciseMap = new Map<
    string,
    {
      name: string;
      weightKg: number;
      reps: number;
      sets: number;
      volumeKg: number;
      isPr: boolean;
    }
  >();

  for (const log of todayLogs) {
    const sets = Math.max(1, Math.round(log.sets || 1));
    const weightKg = Math.max(0, Number(log.weight_kg) || 0);
    const reps = Math.max(1, Math.round(log.reps || 1));
    const vol = weightKg * reps * sets;

    totalVolumeKg += vol;
    totalSets += sets;
    if (log.is_pr) prCount += 1;

    const spec = lookupExerciseSpec(log.exercise_name);
    if (spec) {
      muscleSet.add(EXERCISE_MUSCLE_GROUP_META[spec.muscleGroup].label);
    }

    const key = normalizeExerciseKey(log.exercise_name) || log.exercise_name;
    const prev = exerciseMap.get(key);
    if (prev) {
      prev.sets += sets;
      prev.volumeKg += vol;
      prev.isPr = prev.isPr || log.is_pr;
      if (weightKg > prev.weightKg || (weightKg === prev.weightKg && reps > prev.reps)) {
        prev.weightKg = weightKg;
        prev.reps = reps;
      }
    } else {
      exerciseMap.set(key, {
        name: log.exercise_name,
        weightKg,
        reps,
        sets,
        volumeKg: vol,
        isPr: log.is_pr,
      });
    }
  }

  const roundedVolume = Math.round(totalVolumeKg);
  const topLifts = Array.from(exerciseMap.values()).sort(
    (a, b) => b.volumeKg - a.volumeKg || b.sets - a.sets,
  );
  const muscleGroups = Array.from(muscleSet);

  const liftLines = topLifts.map((lift) => {
    const weightPart =
      lift.weightKg > 0 ? `${formatKg(lift.weightKg)}kg × ${lift.reps}` : `自重 × ${lift.reps}`;
    return `- ${lift.name}：${weightPart} · 共 ${lift.sets} 组${lift.volumeKg > 0 ? `（容量 ${Math.round(lift.volumeKg)}kg）` : ''}${lift.isPr ? ' [PR]' : ''}`;
  });

  const markdown = [
    `## 训练战报 · ${date}（${splitLabel}日）`,
    `- **总容量**：${roundedVolume.toLocaleString()} kg`,
    `- **总组数**：${totalSets} 组（${topLifts.length} 个动作）`,
    `- **PR 突破**：${prCount} 项`,
    `- **锻炼肌群**：${muscleGroups.length > 0 ? muscleGroups.join(' / ') : splitLabel}`,
    '',
    '### 动作明细',
    ...(liftLines.length > 0 ? liftLines : ['- 今日暂无动作记录']),
  ].join('\n');

  const aiBody = `你现在是我的循证力量训练教练。以下是我在 CompoundOS 记录的今日训练战报，请从容量分布、动作先后顺序、渐进超负荷节奏和恢复风险 4 个维度给出犀利点评（不超过 250 字，禁止鸡汤）：

${markdown}

请额外给我 1 个下次${splitLabel}日的具体微调建议（明确到动作或组次数）。如果我回复「结账」，请输出标准 JSON（\`pillar\` 填 \`"fitness"\`，\`source_type\` 填 \`"fitness"\`）。`;

  return {
    date,
    splitLabel,
    totalVolumeKg: roundedVolume,
    totalSets,
    prCount,
    exerciseCount: topLifts.length,
    muscleGroups,
    topLifts,
    markdown,
    aiReviewPrompt: `${aiBody}\n\n${CHECKOUT_PROTOCOL_BLOCK}`,
  };
}
