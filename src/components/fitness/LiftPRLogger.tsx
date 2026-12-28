'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  CopyPlus,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Search,
  Timer,
  Trash2,
  TrendingUp,
  Trophy,
  User,
  X,
} from 'lucide-react';
import {
  computeProgressiveOverloadTarget,
  findSameMuscleAlternatives,
} from '@/lib/fitness-overload';
import type {
  ApiErrorResponse,
  ToastTone,
  WorkoutLog,
  WorkoutSplitType,
} from '@/types/compound';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { formatTimeHHMM, primeAudioContext } from '@/lib/ui-meta';
import { FlameStreakSvg } from '@/components/TactileIcons';
import { MuscleAnatomySvg } from './MuscleAnatomySvg';
import {
  EXERCISE_LIBRARY,
  EXERCISE_MUSCLE_GROUP_META,
  EXERCISE_MUSCLE_GROUP_ORDER,
  SPLIT_META,
  calcEpley1RM,
  calcEpley1RMRaw,
  formatKg,
  formatLiftDisplay,
  lookupExerciseHistory,
  lookupExerciseSpec,
  normalizeExerciseKey,
  validateWorkoutWeightInput,
  type CreateWorkoutLogExtendedResponse,
  type ExerciseHistorySummary,
  type ExerciseMuscleGroup,
  type ExerciseSpec,
  type RepRangeStyle,
} from '@/lib/fitness-meta';

type ExerciseFilterMode = 'split' | 'all' | ExerciseMuscleGroup;

const TACTILE_REP_STYLE: Record<
  RepRangeStyle,
  { label: string; badgeClass: string }
> = {
  heavy: {
    label: '大重量低次',
    badgeClass: 'bg-coral-accent/14 text-coral-ink',
  },
  hypertrophy: {
    label: '增肌',
    badgeClass: 'bg-amber-accent/14 text-amber-ink',
  },
  pump: {
    label: '泵感',
    badgeClass: 'bg-sky-accent/14 text-sky-ink',
  },
};

function getFallbackMuscleGroup(
  filter: ExerciseFilterMode,
  split: WorkoutSplitType,
): ExerciseMuscleGroup {
  if (filter !== 'split' && filter !== 'all') {
    return filter;
  }
  switch (split) {
    case 'chest':
    case 'push':
      return 'chest';
    case 'back':
    case 'pull':
      return 'back';
    case 'legs':
    case 'full':
      return 'legs';
    case 'shoulders_arms':
      return 'shoulders';
  }
}

interface LiftPRLoggerProps {
  selectedSplit: WorkoutSplitType;
  todayLogs: WorkoutLog[];
  recentLogs: WorkoutLog[];
  exerciseHistoryMap: Record<string, ExerciseHistorySummary>;
  autoRestAfterLog?: boolean;
  /** V9 紧凑开练模式：横向滚动动作胶囊 + 紧凑肌群详情 + 并排重量/次数输入 */
  compact?: boolean;
  /** 隐藏底部完整今日记录长表（改为 1 行摘要跳转到训练战报） */
  hideTodayLogList?: boolean;
  /** 从动作百科选中某个动作时外部注入 */
  externalSelectedExercise?: { name: string; seq: number } | null;
  onOpenReport?: () => void;
  onActiveExerciseChange?: (name: string, spec: ExerciseSpec | null) => void;
  onStartRestTimer?: () => void;
  onLogSubmitted: (res: CreateWorkoutLogExtendedResponse) => Promise<void> | void;
  onDeleteLog: (id: string) => Promise<void>;
  onToast: (msg: string, xp?: number, tone?: ToastTone) => void;
}

interface PrCelebrationState {
  exerciseName: string;
  weightKg: number;
  reps: number;
  estimated1RM: number;
  previousBest1RM: number | null;
  xpEarned: number;
}

const SETS_QUICK_OPTIONS = [1, 2, 3, 4, 5] as const;

export function LiftPRLogger({
  selectedSplit,
  todayLogs,
  recentLogs,
  exerciseHistoryMap,
  autoRestAfterLog = false,
  compact = false,
  hideTodayLogList = false,
  externalSelectedExercise = null,
  onOpenReport,
  onActiveExerciseChange,
  onStartRestTimer,
  onLogSubmitted,
  onDeleteLog,
  onToast,
}: LiftPRLoggerProps) {
  const splitMeta = SPLIT_META[selectedSplit];

  const [muscleFilter, setMuscleFilter] = useState<ExerciseFilterMode>('split');
  const [exerciseSearch, setExerciseSearch] = useState('');
  const [showMobileSearch, setShowMobileSearch] = useState(false);
  const [anatomyOpenMobile, setAnatomyOpenMobile] = useState(false);
  const [customExerciseEditing, setCustomExerciseEditing] = useState(false);
  const [showAllChips, setShowAllChips] = useState(false);

  const [exerciseOverride, setExerciseOverride] = useState<{
    split: WorkoutSplitType;
    name: string;
    seq: number;
  } | null>(null);
  const [metricsOverride, setMetricsOverride] = useState<{
    key: string;
    weight: string;
    reps: string;
    isBodyweight: boolean;
  } | null>(null);
  const [sets, setSets] = useState<number>(1);
  const [notes, setNotes] = useState<string>('');
  const [showNotesField, setShowNotesField] = useState<boolean>(false);

  const [submitting, setSubmitting] = useState(false);
  const [repeatingLastSet, setRepeatingLastSet] = useState(false);
  const submitLock = useSubmitLock();
  const [showAlternatives, setShowAlternatives] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [prCelebration, setPrCelebration] = useState<PrCelebrationState | null>(
    null,
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const quickExercises = useMemo(() => {
    const query = exerciseSearch.trim().toLowerCase();
    const seen = new Set<string>();
    const result: string[] = [];

    const pushUnique = (name: string) => {
      const key = normalizeExerciseKey(name);
      if (!key || seen.has(key)) return;
      seen.add(key);
      result.push(name);
    };

    if (query) {
      // Search across all built-in library + user's custom history exercises
      for (const spec of EXERCISE_LIBRARY) {
        const haystack =
          `${spec.name} ${spec.primaryMuscle} ${spec.secondaryMuscles} ${EXERCISE_MUSCLE_GROUP_META[spec.muscleGroup].label}`.toLowerCase();
        if (haystack.includes(query)) {
          pushUnique(spec.name);
        }
      }
      for (const log of recentLogs) {
        if (log.exercise_name.toLowerCase().includes(query)) {
          pushUnique(log.exercise_name);
        }
      }
      for (const summary of Object.values(exerciseHistoryMap)) {
        if (summary.exercise_name.toLowerCase().includes(query)) {
          pushUnique(summary.exercise_name);
        }
      }
      return result;
    }

    if (muscleFilter === 'split') {
      // Put today's logged exercises for this split first, then curated split exercises, then custom history
      for (const log of todayLogs) {
        if (log.split_type === selectedSplit) {
          pushUnique(log.exercise_name);
        }
      }
      for (const name of splitMeta.exercises) {
        pushUnique(name);
      }
      for (const log of recentLogs) {
        if (log.split_type === selectedSplit) {
          pushUnique(log.exercise_name);
        }
      }
      return result;
    }

    if (muscleFilter === 'all') {
      for (const spec of EXERCISE_LIBRARY) {
        pushUnique(spec.name);
      }
      for (const summary of Object.values(exerciseHistoryMap)) {
        pushUnique(summary.exercise_name);
      }
      return result;
    }

    for (const spec of EXERCISE_LIBRARY) {
      if (spec.muscleGroup === muscleFilter) {
        pushUnique(spec.name);
      }
    }
    return result;
  }, [
    exerciseSearch,
    muscleFilter,
    splitMeta.exercises,
    todayLogs,
    recentLogs,
    selectedSplit,
    exerciseHistoryMap,
  ]);

  const externalSeq = externalSelectedExercise?.seq ?? 0;
  const exerciseName =
    externalSelectedExercise && externalSeq > (exerciseOverride?.seq ?? 0)
      ? externalSelectedExercise.name
      : exerciseOverride && exerciseOverride.split === selectedSplit
        ? exerciseOverride.name
        : (splitMeta.exercises[0] ?? '平板卧推');

  const activeExerciseSpec = useMemo(
    () => lookupExerciseSpec(exerciseName),
    [exerciseName],
  );

  const activeMuscleGroupFallback = useMemo(
    () => getFallbackMuscleGroup(muscleFilter, selectedSplit),
    [muscleFilter, selectedSplit],
  );

  useEffect(() => {
    onActiveExerciseChange?.(exerciseName, activeExerciseSpec);
  }, [exerciseName, activeExerciseSpec, onActiveExerciseChange]);

  const activeHistory = useMemo(
    () => lookupExerciseHistory(exerciseHistoryMap, exerciseName),
    [exerciseHistoryMap, exerciseName],
  );

  const overloadTarget = useMemo(
    () => computeProgressiveOverloadTarget(activeHistory, activeExerciseSpec),
    [activeHistory, activeExerciseSpec],
  );

  const sameMuscleAlternatives = useMemo(
    () => findSameMuscleAlternatives(exerciseName, 3),
    [exerciseName],
  );

  const latestRepeatCandidate = useMemo(() => {
    const activeKey = normalizeExerciseKey(exerciseName);
    const sameExerciseToday = todayLogs.find(
      (l) => normalizeExerciseKey(l.exercise_name) === activeKey,
    );
    return sameExerciseToday ?? todayLogs[0] ?? null;
  }, [exerciseName, todayLogs]);

  const currentMetricKey = `${selectedSplit}::${normalizeExerciseKey(exerciseName)}`;
  const defaultIsBodyweight = Boolean(
    activeHistory && activeHistory.last.weight_kg === 0,
  );
  const defaultWeight = activeHistory
    ? formatKg(activeHistory.last.weight_kg)
    : '60';
  const defaultReps = activeHistory ? String(activeHistory.last.reps) : '8';

  const isBodyweight =
    metricsOverride && metricsOverride.key === currentMetricKey
      ? metricsOverride.isBodyweight
      : defaultIsBodyweight;
  const weightInput =
    metricsOverride && metricsOverride.key === currentMetricKey
      ? metricsOverride.weight
      : defaultWeight;
  const repsInput =
    metricsOverride && metricsOverride.key === currentMetricKey
      ? metricsOverride.reps
      : defaultReps;

  const setWeightInput = (nextWeight: string, nextBodyweight = isBodyweight) => {
    setMetricsOverride({
      key: currentMetricKey,
      weight: nextWeight,
      reps: repsInput,
      isBodyweight: nextBodyweight,
    });
    setFormError(null);
  };

  const setRepsInput = (nextReps: string) => {
    setMetricsOverride({
      key: currentMetricKey,
      weight: weightInput,
      reps: nextReps,
      isBodyweight,
    });
    setFormError(null);
  };

  const handleToggleBodyweight = () => {
    const nextBw = !isBodyweight;
    const restoredWeight =
      activeHistory && activeHistory.last.weight_kg > 0
        ? formatKg(activeHistory.last.weight_kg)
        : weightInput.trim() && Number(weightInput) > 0
          ? weightInput
          : '20';
    setMetricsOverride({
      key: currentMetricKey,
      weight: nextBw ? '0' : restoredWeight,
      reps: repsInput,
      isBodyweight: nextBw,
    });
    setFormError(null);
  };

  const parsedWeight = useMemo(() => {
    if (isBodyweight) return 0;
    const trimmed = weightInput.trim();
    if (!trimmed) return 0;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
  }, [isBodyweight, weightInput]);

  const parsedReps = useMemo(() => {
    const n = Number(repsInput);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
  }, [repsInput]);

  const liveEst1RM = useMemo(
    () => (isBodyweight ? 0 : calcEpley1RM(parsedWeight, parsedReps)),
    [isBodyweight, parsedWeight, parsedReps],
  );

  const willBreakPR = useMemo(() => {
    if (!activeHistory || parsedReps < 1) return false;
    if (!isBodyweight) {
      if (weightInput.trim() === '' || parsedWeight <= 0) return false;
      const candidateRaw1RM = calcEpley1RMRaw(parsedWeight, parsedReps);
      const bestRaw1RM = calcEpley1RMRaw(
        activeHistory.best_pr.weight_kg,
        activeHistory.best_pr.reps,
      );
      return (
        candidateRaw1RM > bestRaw1RM + 1e-6 ||
        parsedWeight > activeHistory.max_weight.weight_kg + 1e-6
      );
    }
    return (
      activeHistory.max_weight.weight_kg === 0 &&
      parsedReps > activeHistory.best_pr.reps
    );
  }, [activeHistory, isBodyweight, parsedWeight, parsedReps, weightInput]);

  function handleSelectQuickExercise(name: string) {
    setExerciseOverride({ split: selectedSplit, name, seq: externalSeq });
    setMetricsOverride(null);
    setShowAlternatives(false);
    setFormError(null);
  }

  async function handleQuickRepeatLastSet() {
    if (
      !latestRepeatCandidate ||
      repeatingLastSet ||
      submitting ||
      !submitLock.tryLock()
    ) {
      return;
    }
    setFormError(null);
    if (autoRestAfterLog) {
      primeAudioContext();
    }
    setRepeatingLastSet(true);
    try {
      const res = await fetch('/api/fitness/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          split_type: latestRepeatCandidate.split_type || selectedSplit,
          exercise_name: latestRepeatCandidate.exercise_name,
          weight_kg: latestRepeatCandidate.weight_kg,
          reps: latestRepeatCandidate.reps,
          sets: 1,
          notes: null,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | CreateWorkoutLogExtendedResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        const msg =
          data && !data.ok && data.error
            ? data.error
            : `快速记组失败（HTTP ${res.status}）`;
        setFormError(msg);
        return;
      }

      onToast(
        `+1 组完成：${data.log.exercise_name} ${formatLiftDisplay(data.log.weight_kg, data.log.reps)}${autoRestAfterLog ? ' · 已自动开组休' : ''}`,
        data.xp_earned,
      );
      await onLogSubmitted(data);
    } catch {
      setFormError('网络异常，快速记组未完成，请重试');
    } finally {
      submitLock.release();
      setRepeatingLastSet(false);
    }
  }

  function handleStepWeight(delta: number) {
    const base = isBodyweight ? 0 : parsedWeight;
    const next = Math.max(
      0,
      Math.min(1000, Math.round((base + delta) * 100) / 100),
    );
    if (next <= 0) {
      setWeightInput('0', true);
    } else {
      setWeightInput(formatKg(next), false);
    }
  }

  function handleStepReps(delta: number) {
    const next = Math.max(1, Math.min(500, parsedReps + delta));
    setRepsInput(String(next));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting || repeatingLastSet || !submitLock.tryLock()) return;
    setFormError(null);

    const cleanName = exerciseName.trim();
    if (!cleanName) {
      submitLock.release();
      setFormError('请先选择或输入一个动作名称');
      return;
    }

    const weightCheck = validateWorkoutWeightInput(weightInput, isBodyweight);
    if (!weightCheck.ok) {
      submitLock.release();
      setFormError(weightCheck.error);
      return;
    }

    const repsVal = Math.round(Number(repsInput));
    if (!Number.isFinite(repsVal) || repsVal < 1 || repsVal > 500) {
      submitLock.release();
      setFormError('次数需为 1 ~ 500 的正整数');
      return;
    }

    if (autoRestAfterLog) {
      // Unlock AudioContext synchronously in user tap before async fetch starts auto-rest
      primeAudioContext();
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/fitness/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          split_type: selectedSplit,
          exercise_name: cleanName,
          weight_kg: weightCheck.weightKg,
          reps: repsVal,
          sets,
          notes: notes.trim() || null,
        }),
      });

      const data = (await res.json().catch(() => null)) as
        | CreateWorkoutLogExtendedResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        const msg =
          data && !data.ok && data.error
            ? data.error
            : `记录失败（HTTP ${res.status}）`;
        setFormError(msg);
        return;
      }

      if (data.is_pr) {
        setPrCelebration({
          exerciseName: data.log.exercise_name,
          weightKg: data.log.weight_kg,
          reps: data.log.reps,
          estimated1RM: data.estimated_1rm,
          previousBest1RM: data.previous_best_1rm,
          xpEarned: data.xp_earned,
        });
        try {
          if (
            typeof navigator !== 'undefined' &&
            typeof navigator.vibrate === 'function'
          ) {
            navigator.vibrate([100, 60, 180]);
          }
        } catch {
          // Ignore vibrate errors
        }
        onToast(
          `新 PR！${data.log.exercise_name} ${formatLiftDisplay(data.log.weight_kg, data.log.reps)}`,
          data.xp_earned,
        );
      } else {
        setPrCelebration(null);
        onToast(
          `已记下 ${data.log.exercise_name} ${formatLiftDisplay(data.log.weight_kg, data.log.reps)}`,
          data.xp_earned,
        );
      }

      setNotes('');
      await onLogSubmitted(data);
    } catch {
      setFormError('网络异常，未能保存训练记录，请重试');
    } finally {
      submitLock.release();
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete(id: string) {
    setDeletingId(id);
    try {
      await onDeleteLog(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  }

  const todayPrCount = todayLogs.filter((l) => l.is_pr).length;
  const todayTotalSets = todayLogs.reduce((sum, l) => sum + (l.sets || 1), 0);

  // Only highlight exercises that actually have records today
  const todayExerciseSetsMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const log of todayLogs) {
      const key = normalizeExerciseKey(log.exercise_name);
      if (!key) continue;
      map[key] = (map[key] ?? 0) + (log.sets || 1);
    }
    return map;
  }, [todayLogs]);

  return (
    <div className="min-w-0 space-y-2">
      {/* Studio Lift Input & Anatomical Telemetry Panel */}
      <section
        aria-label="王牌动作顶组与 PR 记录器"
        className={`tactile-hero-card rounded-[20px] ${compact ? 'p-2 wide:p-2.5' : 'p-4 sm:p-5'}`}
      >
        {/* Clean Tactile Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <h2 className="text-xs font-bold tracking-tight text-ink sm:text-sm">
              王牌动作 &amp; PR 记录
            </h2>
            <span className="rounded-full bg-[var(--v13-tonal-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-ink-2 sm:text-[11px]">
              {splitMeta.label}日
            </span>
          </div>

          <div className="flex items-center gap-1.5 font-mono text-[11.5px] tabular-nums text-ink-2 sm:gap-2 sm:text-xs">
            <span>
              今日 <strong className="font-bold text-ink">{todayTotalSets}</strong> 组
            </span>
            {todayPrCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-accent/14 px-2 py-0.5 text-[11px] font-bold text-amber-ink">
                <FlameStreakSvg className="h-3 w-3" />
                {todayPrCount} PR
              </span>
            )}
            {hideTodayLogList && todayLogs.length > 0 && onOpenReport && (
              <button
                type="button"
                onClick={onOpenReport}
                className="inline-flex items-center gap-0.5 rounded-full bg-[var(--v13-tonal-bg)] px-2 py-0.5 font-sans text-[11px] font-bold text-amber-ink transition hover:bg-[var(--v13-tonal-bg-hover)] lg:hidden"
              >
                <span>{todayLogs.length}条战报</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {/* PR Breakthrough Notice */}
        {prCelebration && (
          <div
            role="status"
            className="animate-toast-enter mt-2.5 flex items-start justify-between gap-2.5 rounded-2xl border border-amber-accent/50 dark:border-b-[3px] dark:border-b-[#8c5a06] bg-tint-amber p-3"
          >
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-accent/20 text-amber-ink">
                <Trophy className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-ink">
                    新 PR 突破
                  </span>
                  <span className="rounded-md bg-amber-accent/20 px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-amber-ink">
                    +{prCelebration.xpEarned} XP
                  </span>
                </div>
                <p className="mt-1 font-mono text-xs font-semibold tabular-nums text-ink">
                  {prCelebration.exerciseName}{' '}
                  {formatLiftDisplay(prCelebration.weightKg, prCelebration.reps)}
                  {prCelebration.estimated1RM > 0 && (
                    <span className="ml-1.5 font-normal text-ink-2">
                      1RM {prCelebration.estimated1RM}kg
                      {prCelebration.previousBest1RM
                        ? `（原 ${prCelebration.previousBest1RM}kg）`
                        : ''}
                    </span>
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setPrCelebration(null)}
              aria-label="关闭破纪录提示"
              title="关闭提示"
              className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-lg text-ink-2 transition hover:bg-[var(--surface-tint-hover)] hover:text-ink sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Muscle-Group Filter Pills + Exercise Search (Compact mobile toggle saves 44px on first screen) */}
        <div className="mt-1.5 flex flex-col gap-1.5 sm:mt-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2 lg:mt-1 wide:mt-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <div
              role="group"
              aria-label="按目标肌群筛选动作"
              className={
                compact
                  ? 'scroll-fade-x flex min-w-0 flex-1 items-center gap-1 overflow-x-auto pb-0.5 pr-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
                  : 'flex flex-wrap items-center gap-1.5'
              }
            >
              {(
                [
                  { id: 'split' as const, label: `${splitMeta.label}分化` },
                  ...EXERCISE_MUSCLE_GROUP_ORDER.map((g) => ({
                    id: g as ExerciseFilterMode,
                    label: EXERCISE_MUSCLE_GROUP_META[g].label,
                  })),
                  { id: 'all' as const, label: `全部 ${EXERCISE_LIBRARY.length}` },
                ] as Array<{ id: ExerciseFilterMode; label: string }>
              ).map((tab) => {
                const active = !exerciseSearch.trim() && muscleFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setMuscleFilter(tab.id);
                      setExerciseSearch('');
                      setShowAllChips(false);
                    }}
                    className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 text-[11.5px] font-semibold transition active:translate-y-[1px] ${
                      compact
                        ? 'min-h-[40px] min-w-[40px] sm:h-7 sm:min-h-0 sm:min-w-0'
                        : 'min-h-[40px] min-w-[40px] sm:h-8 sm:min-h-0 sm:min-w-0'
                    } ${
                      active
                        ? 'bg-amber-accent/16 text-amber-ink ring-1 ring-amber-accent/45'
                        : 'bg-[var(--v13-tonal-bg)] text-ink-2 hover:bg-[var(--v13-tonal-hover)] hover:text-ink'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {compact && (
              <button
                type="button"
                aria-expanded={showMobileSearch}
                aria-label="搜索动作"
                title="搜索动作"
                onClick={() => setShowMobileSearch((v) => !v)}
                className={`flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border transition sm:hidden ${
                  showMobileSearch || exerciseSearch
                    ? 'border-amber-accent/55 bg-amber-accent/16 text-amber-ink'
                    : 'border-hairline bg-well text-ink-2'
                }`}
              >
                <Search className="h-4 w-4" />
              </button>
            )}
          </div>

          <div
            className={`relative w-full shrink-0 sm:block sm:w-36 ${
              compact && !showMobileSearch && !exerciseSearch ? 'hidden' : 'block'
            }`}
          >
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
            <input
              type="search"
              value={exerciseSearch}
              onChange={(e) => {
                setExerciseSearch(e.target.value);
                setShowAllChips(true);
              }}
              placeholder="搜动作…"
              aria-label="搜索健身动作库"
              className="input-obsidian min-h-[40px] w-full rounded-xl pl-8 pr-2.5 text-xs sm:h-7 sm:min-h-0 sm:rounded-lg"
            />
          </div>
        </div>

        {/* Quick Exercise Capsules (Single-row horizontal scroll in compact mode with right edge fade) */}
        <div
          className={
            compact
              ? 'scroll-fade-x mt-1.5 flex items-center gap-1.5 overflow-x-auto pb-0.5 pr-5 lg:mt-1 wide:mt-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
              : 'mt-2.5 flex flex-wrap gap-1.5'
          }
        >
          {quickExercises.length === 0 ? (
            <p className="py-1 text-xs text-ink-muted">
              未匹配到内置动作，可直接在下方输入自定义动作名记录。
            </p>
          ) : (
            <>
              {(compact || showAllChips || exerciseSearch.trim() || muscleFilter !== 'split'
                ? quickExercises
                : quickExercises.slice(0, 10)
              ).map((name) => {
                const key = normalizeExerciseKey(name);
                const isSelected = normalizeExerciseKey(exerciseName) === key;
                const todaySets = todayExerciseSetsMap[key] ?? 0;
                const hasLoggedToday = todaySets > 0;
                return (
                  <button
                    key={name}
                    type="button"
                    onClick={() => handleSelectQuickExercise(name)}
                    aria-pressed={isSelected}
                    className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition active:translate-y-[1px] ${
                      compact
                        ? 'min-h-[40px] sm:h-7 sm:min-h-0 wide:h-8'
                        : 'min-h-[40px] sm:h-8 sm:min-h-0'
                    } ${
                      hasLoggedToday
                        ? isSelected
                          ? 'bg-tint-mint text-ink ring-1 ring-mint-accent/55'
                          : 'bg-tint-mint text-mint-ink hover:brightness-95'
                        : isSelected
                          ? 'bg-tint-coral text-ink ring-1 ring-coral-accent/50'
                          : 'btn-secondary text-ink-2'
                    }`}
                  >
                    <span>{name}</span>
                    {hasLoggedToday && (
                      <span className="font-mono text-[10px] font-bold tabular-nums text-mint-ink">
                        {todaySets}组
                      </span>
                    )}
                  </button>
                );
              })}
              {!compact &&
                !exerciseSearch.trim() &&
                muscleFilter === 'split' &&
                quickExercises.length > 10 && (
                  <button
                    type="button"
                    onClick={() => setShowAllChips((v) => !v)}
                    className="btn-secondary inline-flex min-h-[40px] items-center px-3 text-xs font-semibold text-ink-2 sm:h-8 sm:min-h-0"
                  >
                    {showAllChips
                      ? '收起'
                      : `展开全部 (${quickExercises.length})`}
                  </button>
                )}
            </>
          )}
        </div>

        {/* Anatomical Telemetry Bay (concentric rounded-lg inside 20px card with 11-13px inset) */}
        <div
          className={`tactile-well rounded-lg ${compact ? 'mt-1.5 p-2 lg:mt-1 lg:p-1.5 wide:mt-1.5 wide:p-2' : 'mt-3.5 p-3.5'}`}
        >
          <div className="flex flex-col gap-1.5 lg:flex-row lg:items-center lg:gap-2.5">
            {/* Left: Interactive Muscle Anatomy SVG (Always visible on lg+; collapsible on mobile in compact mode) */}
            <div
              className={
                compact
                  ? `${
                      anatomyOpenMobile ? 'block' : 'hidden'
                    } mx-auto w-[124px] shrink-0 lg:mx-0 lg:block lg:w-[96px] wide:w-[108px]`
                  : 'mx-auto w-full max-w-[216px] shrink-0 sm:mx-0 sm:w-[196px]'
              }
            >
              <MuscleAnatomySvg
                compact={compact}
                exerciseSpec={activeExerciseSpec}
                fallbackGroup={activeMuscleGroupFallback}
                onSelectMuscleGroup={(g) => {
                  setMuscleFilter(g);
                  setExerciseSearch('');
                  setShowAllChips(false);
                }}
              />
            </div>

            {/* Right: Exercise Telemetry, Muscle Pills & PR Strip */}
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-1">
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-[13.5px] font-bold tracking-tight text-ink sm:text-sm">
                      {exerciseName.trim() || '自定义动作'}
                    </span>

                    {activeExerciseSpec ? (
                      <>
                        <span
                          className={`hidden shrink-0 items-center rounded-lg px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums sm:inline-flex ${TACTILE_REP_STYLE[activeExerciseSpec.repStyle].badgeClass}`}
                        >
                          {TACTILE_REP_STYLE[activeExerciseSpec.repStyle].label}{' '}
                          {activeExerciseSpec.repRange}
                        </span>
                        <span className="hidden shrink-0 items-center rounded-lg bg-surface px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-ink-2 sm:inline-flex">
                          休 {activeExerciseSpec.restSeconds}s
                        </span>
                      </>
                    ) : (
                      <span className="inline-flex shrink-0 items-center rounded-lg bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-ink-2">
                        {EXERCISE_MUSCLE_GROUP_META[activeMuscleGroupFallback].label}
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {compact && (
                      <button
                        type="button"
                        aria-expanded={anatomyOpenMobile}
                        onClick={() => setAnatomyOpenMobile((v) => !v)}
                        title={anatomyOpenMobile ? '收起肌群解剖图' : '展开肌群解剖图'}
                        className={`inline-flex min-h-[40px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-[11px] font-bold transition lg:hidden ${
                          anatomyOpenMobile
                            ? 'border-coral-accent/50 bg-coral-accent/14 text-coral-ink'
                            : 'btn-secondary text-ink-2'
                        }`}
                      >
                        <User className="h-3.5 w-3.5 text-coral-ink" />
                        <span>解剖</span>
                        {anatomyOpenMobile ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                      </button>
                    )}

                    {compact && (
                      <button
                        type="button"
                        aria-expanded={customExerciseEditing}
                        aria-label="自定义动作名称"
                        title="自定义动作名称"
                        onClick={() => setCustomExerciseEditing((v) => !v)}
                        className={`inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border px-1.5 text-[10.5px] font-bold transition sm:min-h-[26px] sm:min-w-[26px] ${
                          customExerciseEditing
                            ? 'border-amber-accent/55 bg-amber-accent/16 text-amber-ink'
                            : 'btn-secondary text-ink-2'
                        }`}
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                    )}

                    {sameMuscleAlternatives.length > 0 && (
                      <button
                        type="button"
                        aria-expanded={showAlternatives}
                        onClick={() => setShowAlternatives((v) => !v)}
                        title="器械排队时一键切换同肌群替代动作"
                        className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[10.5px] font-bold text-ink-2 sm:min-h-[26px]"
                      >
                        <ArrowLeftRight className="h-3 w-3 text-amber-ink" />
                        <span className="sm:hidden">换动作</span>
                        <span className="hidden sm:inline">换同肌群</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Machine-Occupied Same-Muscle Alternatives Drawer */}
                {showAlternatives && sameMuscleAlternatives.length > 0 && (
                  <div className="rounded-xl border border-amber-accent/30 bg-surface p-2">
                    <p className="mb-1 text-[11px] font-semibold text-amber-ink">
                      器械占用？点一下无缝替换同肌群动作：
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {sameMuscleAlternatives.map((alt) => (
                        <button
                          key={alt.name}
                          type="button"
                          onClick={() => {
                            handleSelectQuickExercise(alt.name);
                            onToast(`已切换为替代动作「${alt.name}」`);
                          }}
                          className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-bold text-ink sm:min-h-[30px]"
                        >
                          <span>{alt.name}</span>
                          <span className="font-mono text-[10px] font-medium tabular-nums text-ink-muted">
                            {alt.repRange}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Primary (Coral) & Secondary (Mango) Muscle Pills — Single horizontal row on mobile */}
                {activeExerciseSpec ? (
                  <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap">
                    <span
                      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-lg px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums sm:hidden ${TACTILE_REP_STYLE[activeExerciseSpec.repStyle].badgeClass}`}
                    >
                      {activeExerciseSpec.repRange}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-coral-accent/12 px-2 py-0.5 text-[10.5px] font-semibold text-coral-ink sm:text-[11px]">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-coral-accent"
                      />
                      <span>主练·{activeExerciseSpec.primaryMuscle}</span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-amber-accent/12 px-2 py-0.5 text-[10.5px] font-semibold text-amber-ink sm:text-[11px]">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-accent"
                      />
                      <span>协同·{activeExerciseSpec.secondaryMuscles}</span>
                    </span>
                  </div>
                ) : (
                  <p className="text-xs text-ink-muted">
                    点击解剖图肌块，可一键切换对应肌群动作库。
                  </p>
                )}

                {/* Coaching Cue (Desktop wide 1 line; Mobile visible when anatomy expanded) */}
                {activeExerciseSpec && (
                  <p
                    title={activeExerciseSpec.cue}
                    className={`text-[11px] leading-snug text-ink-2 ${
                      compact
                        ? anatomyOpenMobile
                          ? 'block'
                          : 'hidden wide:block wide:line-clamp-1'
                        : 'leading-relaxed text-ink-2'
                    }`}
                  >
                    {activeExerciseSpec.cue}
                  </p>
                )}
              </div>

              {/* V8 Progressive Overload Reference & 1-Tap Breakthrough Targets */}
              {overloadTarget && (
                <div
                  className={`rounded-md border border-mint-accent/30 bg-tint-mint text-xs ${
                    compact ? 'px-2 py-1' : 'px-3 py-2'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-mint-ink">
                      <TrendingUp className="h-3 w-3 shrink-0 text-mint-ink" />
                      <span>
                        {compact ? '上次' : overloadTarget.referenceLabel}：
                        <strong className="font-bold text-ink">
                          {formatLiftDisplay(
                            overloadTarget.lastWeightKg,
                            overloadTarget.lastReps,
                          )}
                        </strong>
                        {!compact && overloadTarget.lastEstimated1RM > 0
                          ? `（估 1RM ${overloadTarget.lastEstimated1RM}kg）`
                          : ''}
                      </span>
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {!overloadTarget.isBodyweight && (
                        <button
                          type="button"
                          onClick={() => {
                            setMetricsOverride({
                              key: currentMetricKey,
                              weight: formatKg(overloadTarget.targetWeightKg),
                              reps: String(overloadTarget.targetWeightReps),
                              isBodyweight: overloadTarget.targetWeightKg === 0,
                            });
                            onToast(
                              `已套用渐进目标：${formatKg(overloadTarget.targetWeightKg)}kg × ${overloadTarget.targetWeightReps}`,
                            );
                          }}
                          className={`rounded-full border border-amber-accent/45 bg-amber-accent/16 font-mono font-bold tabular-nums text-amber-ink transition hover:bg-amber-accent/25 ${
                            compact
                              ? 'min-h-[34px] px-2 text-[10.5px] sm:min-h-[24px]'
                              : 'min-h-[40px] px-2.5 text-[11px] sm:min-h-[28px]'
                          }`}
                        >
                          +{overloadTarget.weightStepKg}kg ({formatKg(overloadTarget.targetWeightKg)}×{overloadTarget.targetWeightReps})
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setMetricsOverride({
                            key: currentMetricKey,
                            weight: formatKg(overloadTarget.targetRepsWeightKg),
                            reps: String(overloadTarget.targetReps),
                            isBodyweight: overloadTarget.targetRepsWeightKg === 0,
                          });
                          onToast(
                            `已套用渐进目标：${formatLiftDisplay(overloadTarget.targetRepsWeightKg, overloadTarget.targetReps)}`,
                          );
                        }}
                        className={`rounded-full border border-mint-accent/45 bg-mint-accent/16 font-mono font-bold tabular-nums text-mint-ink transition hover:bg-mint-accent/25 ${
                          compact
                            ? 'min-h-[34px] px-2 text-[10.5px] sm:min-h-[24px]'
                            : 'min-h-[40px] px-2.5 text-[11px] sm:min-h-[28px]'
                        }`}
                      >
                        +{overloadTarget.repStep}次 ({formatLiftDisplay(overloadTarget.targetRepsWeightKg, overloadTarget.targetReps)})
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Live 1RM & Historical PR Telemetry Row (Hidden in compact mode when no history, since Reps well already shows 1RM) */}
              {(!compact || activeHistory) && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-1.5 border-t border-hairline/80 ${
                    compact ? 'pt-0.5 text-[11px]' : 'pt-1.5 text-xs'
                  } ${willBreakPR ? 'text-amber-ink' : 'text-ink-2'}`}
                >
                  {activeHistory ? (
                    <>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums">
                        <span>
                          {overloadTarget?.referenceLabel === '上次训练' &&
                          activeHistory.previous_session
                            ? '今日最近'
                            : '上次'}{' '}
                          <strong className="font-bold text-ink">
                            {formatLiftDisplay(
                              activeHistory.last.weight_kg,
                              activeHistory.last.reps,
                            )}
                          </strong>
                        </span>
                        <span className="text-[var(--divider-dot)]">·</span>
                        <span>
                          PR{' '}
                          <strong className="font-bold text-amber-ink">
                            {formatLiftDisplay(
                              activeHistory.best_pr.weight_kg,
                              activeHistory.best_pr.reps,
                            )}
                          </strong>
                        </span>
                        {activeHistory.best_pr.estimated_1rm > 0 && (
                          <span className="text-[10.5px] text-ink-muted">
                            1RM {activeHistory.best_pr.estimated_1rm}kg
                          </span>
                        )}
                      </div>

                      {willBreakPR ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-accent/18 px-2 py-0.5 text-[10.5px] font-bold text-amber-ink">
                          <FlameStreakSvg className="h-3 w-3" />
                          <span>预计破 PR</span>
                        </span>
                      ) : !compact && liveEst1RM > 0 ? (
                        <span className="font-mono text-[11px] font-semibold tabular-nums text-mint-ink">
                          本组 1RM {liveEst1RM}kg
                        </span>
                      ) : null}
                    </>
                  ) : (
                    <div className="flex w-full flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-ink-2">
                        首次记录「{exerciseName.trim() || '自定义动作'}」
                      </span>
                      {liveEst1RM > 0 && (
                        <span className="font-mono text-[11px] font-bold tabular-nums text-mint-ink">
                          估算 1RM {liveEst1RM}kg
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Lift Logging Form */}
        <form
          onSubmit={handleSubmit}
          className={
            compact
              ? 'mt-1 space-y-1 wide:mt-1.5 wide:space-y-1.5'
              : 'mt-2 space-y-2'
          }
        >
          {/* Custom / Editable Exercise Name Input (In compact mode, toggled via pencil button or shown when empty/custom) */}
          {(!compact ||
            customExerciseEditing ||
            !exerciseName.trim() ||
            quickExercises.length === 0) && (
            <div className="relative">
              <input
                id="fitness-exercise-name"
                type="text"
                aria-label="动作名称"
                value={exerciseName}
                onChange={(e) => {
                  setExerciseOverride({
                    split: selectedSplit,
                    name: e.target.value,
                    seq: externalSeq,
                  });
                  setFormError(null);
                }}
                placeholder="选择上方动作或输入自定义动作…"
                maxLength={80}
                className="input-obsidian min-h-[40px] w-full rounded-xl pl-3 pr-10 text-xs font-semibold sm:h-9 sm:min-h-0 sm:text-sm"
              />
              {exerciseName && (
                <button
                  type="button"
                  onClick={() =>
                    setExerciseOverride({
                      split: selectedSplit,
                      name: '',
                      seq: externalSeq,
                    })
                  }
                  aria-label="清空动作名称"
                  title="清空动作名称"
                  className="absolute right-0 top-1/2 flex min-h-[40px] min-w-[40px] -translate-y-1/2 items-center justify-center rounded-lg text-ink-muted transition hover:bg-[var(--surface-tint-hover)] hover:text-ink sm:right-1 sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Tactile Weight & Reps Stepper Wells (Side-by-side 2-col on ALL screens in compact mode) */}
          <div
            className={
              compact
                ? 'grid grid-cols-2 gap-2'
                : 'grid grid-cols-1 gap-3 sm:grid-cols-2'
            }
          >
            {/* Weight Well (concentric rounded-lg inside 20px card) */}
            <div
              className={`tactile-well rounded-lg ${compact ? 'p-1.5 lg:p-1 wide:p-1.5' : 'p-3'}`}
            >
              <div className={`flex items-center justify-between gap-1 px-0.5 ${compact ? 'mb-0.5 wide:mb-1' : 'mb-1'}`}>
                <label
                  htmlFor="fitness-weight-kg"
                  className="text-[11px] font-semibold text-ink-2"
                >
                  {isBodyweight ? '自重动作' : '重量 (kg)'}
                </label>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isBodyweight}
                  onClick={handleToggleBodyweight}
                  title="切换为自重动作（显式记 0kg），避免误删重量后错误入库"
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold transition ${
                    isBodyweight
                      ? 'border-mint-accent/55 bg-mint-accent/18 text-mint-ink'
                      : 'border-hairline bg-surface text-ink-muted hover:border-amber-accent/40 hover:text-ink'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${
                      isBodyweight ? 'bg-mint-accent' : 'bg-ink-muted/50'
                    }`}
                  />
                  <span>{isBodyweight ? '自重模式' : '切换自重'}</span>
                </button>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleStepWeight(-2.5)}
                  disabled={isBodyweight}
                  aria-label="减少 2.5 公斤"
                  title="减少 2.5 kg"
                  className={`btn-secondary flex min-w-[36px] shrink-0 items-center justify-center rounded-md px-1 font-mono text-[11px] font-bold tabular-nums text-ink disabled:opacity-40 sm:min-w-[46px] ${compact ? 'h-10 sm:h-7 wide:h-8' : 'h-10'}`}
                >
                  -2.5
                </button>
                {isBodyweight ? (
                  <input
                    id="fitness-weight-kg"
                    type="text"
                    readOnly
                    aria-readonly="true"
                    value="自重 (0kg)"
                    className={`min-w-0 flex-1 cursor-default rounded-md border border-mint-accent/40 bg-mint-accent/10 px-1 text-center font-mono text-sm font-bold tracking-tight text-mint-ink focus:outline-none ${compact ? 'h-10 sm:h-7 wide:h-8' : 'h-10'}`}
                  />
                ) : (
                  <input
                    id="fitness-weight-kg"
                    type="number"
                    inputMode="decimal"
                    step="0.25"
                    min={0}
                    max={1000}
                    placeholder="填重量"
                    value={weightInput}
                    onChange={(e) => setWeightInput(e.target.value, false)}
                    className={`min-w-0 flex-1 rounded-md border border-hairline bg-surface px-1 text-center font-mono text-lg font-bold tracking-tight tabular-nums text-ink focus:border-amber-accent/65 focus:outline-none focus:ring-2 focus:ring-amber-accent/20 wide:text-xl ${compact ? 'h-10 sm:h-7 wide:h-8' : 'h-10'}`}
                  />
                )}
                <button
                  type="button"
                  onClick={() => handleStepWeight(2.5)}
                  aria-label="增加 2.5 公斤"
                  title="增加 2.5 kg"
                  className={`btn-secondary flex min-w-[36px] shrink-0 items-center justify-center rounded-md px-1 font-mono text-[11px] font-bold tabular-nums text-ink sm:min-w-[46px] ${compact ? 'h-10 sm:h-7 wide:h-8' : 'h-10'}`}
                >
                  +2.5
                </button>
              </div>
            </div>

            {/* Reps Well (concentric rounded-lg inside 20px card) */}
            <div
              className={`tactile-well rounded-lg ${compact ? 'p-1.5 lg:p-1 wide:p-1.5' : 'p-3'}`}
            >
              <div className={`flex items-center justify-between px-0.5 ${compact ? 'mb-0.5 wide:mb-1' : 'mb-1'}`}>
                <label
                  htmlFor="fitness-reps"
                  className="text-[11px] font-semibold text-ink-2"
                >
                  次数
                </label>
                <span className="truncate font-mono text-[10px] font-semibold tabular-nums text-amber-ink">
                  {liveEst1RM > 0
                    ? `1RM ${liveEst1RM}kg`
                    : isBodyweight
                      ? '自重'
                      : '待填重量'}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleStepReps(-1)}
                  aria-label="减少 1 次"
                  title="减少 1 次"
                  className={`btn-secondary flex min-w-[36px] shrink-0 items-center justify-center rounded-md text-ink sm:min-w-[42px] ${compact ? 'h-10 sm:h-7 wide:h-8' : 'h-10'}`}
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <input
                  id="fitness-reps"
                  type="number"
                  inputMode="numeric"
                  step="1"
                  min={1}
                  max={500}
                  value={repsInput}
                  onChange={(e) => setRepsInput(e.target.value)}
                  className={`min-w-0 flex-1 rounded-md border border-hairline bg-surface px-1 text-center font-mono text-lg font-bold tracking-tight tabular-nums text-ink focus:border-amber-accent/65 focus:outline-none focus:ring-2 focus:ring-amber-accent/20 wide:text-xl ${compact ? 'h-10 sm:h-7 wide:h-8' : 'h-10'}`}
                />
                <button
                  type="button"
                  onClick={() => handleStepReps(1)}
                  aria-label="增加 1 次"
                  title="增加 1 次"
                  className={`btn-secondary flex min-w-[36px] shrink-0 items-center justify-center rounded-md text-ink sm:min-w-[42px] ${compact ? 'h-10 sm:h-7 wide:h-8' : 'h-10'}`}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Sets Selector (1 / 2 / 3 / 4 / 5 组) + Optional Note Toggle (1 crisp line on mobile) */}
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1">
              <span className="hidden text-xs font-semibold text-ink-2 sm:inline">
                组数
              </span>
              {SETS_QUICK_OPTIONS.map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => setSets(count)}
                  aria-pressed={sets === count}
                  className={`min-h-[40px] min-w-[40px] rounded-lg px-1.5 font-mono text-xs font-bold tabular-nums transition active:translate-y-[1px] sm:min-h-0 sm:min-w-[42px] sm:px-2.5 ${
                    compact ? 'sm:h-6 wide:h-7' : 'sm:h-8'
                  } ${
                    sets === count
                      ? 'bg-amber-accent/16 text-amber-ink ring-1 ring-amber-accent/45'
                      : 'btn-secondary text-ink-2'
                  }`}
                >
                  {count}组
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowNotesField((v) => !v)}
              className={`btn-secondary min-h-[40px] shrink-0 whitespace-nowrap rounded-lg px-2.5 text-[11.5px] font-semibold text-ink-2 sm:min-h-0 ${
                compact ? 'sm:h-6 wide:h-7' : 'sm:h-8'
              }`}
            >
              {showNotesField ? '收起' : '+ 备注'}
            </button>
          </div>

          {showNotesField && (
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="例如：RPE 9 / 落点稳定…"
              maxLength={300}
              className="input-obsidian h-10 w-full rounded-xl px-3.5 text-xs"
            />
          )}

          {formError && (
            <p
              role="alert"
              className="rounded-xl border border-coral-accent/40 bg-coral-accent/14 px-3.5 py-2.5 text-xs font-medium text-coral-ink"
            >
              {formError}
            </p>
          )}

          {/* V8 One-Handed Sweaty-Palm Quick Repeat Bar */}
          {latestRepeatCandidate && (
            <button
              type="button"
              disabled={repeatingLastSet || submitting}
              onClick={() => void handleQuickRepeatLastSet()}
              className={`btn-mint flex w-full items-center justify-between gap-2 rounded-lg text-xs font-extrabold disabled:opacity-50 ${
                compact
                  ? 'min-h-[44px] px-3 py-1 sm:min-h-[30px] wide:min-h-[34px]'
                  : 'min-h-[52px] px-3.5 py-2 sm:min-h-[48px] sm:px-4'
              }`}
            >
              <span className="flex min-w-0 flex-1 items-center gap-2">
                {repeatingLastSet ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                ) : (
                  <CopyPlus className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="flex min-w-0 flex-col items-start text-left sm:flex-row sm:items-center sm:gap-1.5">
                  <span className="leading-tight">复制上一组 / +1 组完成</span>
                  <span className="font-mono text-[11px] font-bold leading-tight tabular-nums opacity-90">
                    {latestRepeatCandidate.exercise_name}{' '}
                    {formatLiftDisplay(
                      latestRepeatCandidate.weight_kg,
                      latestRepeatCandidate.reps,
                    )}
                  </span>
                </span>
              </span>
              <span className="shrink-0 whitespace-nowrap rounded-full bg-black/15 px-2 py-0.5 font-mono text-[10px] font-bold">
                {autoRestAfterLog ? '自动开组休' : '+1 组'}
              </span>
            </button>
          )}

          {/* Main CTA Row: Juicy Coral/Mango Log Keycap + Secondary Rest Timer Keycap */}
          <div className="flex items-center gap-2 pt-0 wide:pt-0.5">
            <button
              type="submit"
              disabled={submitting}
              className={`flex min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold ${
                compact ? 'h-11 lg:h-8 wide:h-9' : 'h-11'
              } ${
                willBreakPR ? 'btn-mango' : 'btn-primary'
              }`}
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>保存中…</span>
                </>
              ) : willBreakPR ? (
                <>
                  <Trophy className="h-4 w-4 shrink-0" />
                  <span className="truncate">记下这一组 · 刷新 PR (+40 XP)</span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4 shrink-0 stroke-[2.75]" />
                  <span>记下这一组</span>
                </>
              )}
            </button>

            {onStartRestTimer && (
              <button
                type="button"
                onClick={() => {
                  primeAudioContext();
                  onStartRestTimer();
                }}
                title="立即开启组间休息倒计时"
                className={`btn-secondary inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold text-ink sm:px-4 ${
                  compact ? 'h-11 lg:h-8 wide:h-9' : 'h-11'
                }`}
              >
                <Timer className="h-4 w-4 text-amber-ink" />
                <span>开组休</span>
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Today's Workout Log Card (Omitted when hideTodayLogList=true; summary lives in header + desktop left column) */}
      {hideTodayLogList ? null : (
        <section
          aria-label="今日训练记录"
          className="tactile-card rounded-2xl p-4 sm:p-5"
        >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-[15px] font-bold tracking-tight text-ink">
            今日训练记录
          </h3>
          <span className="font-mono text-xs font-semibold tabular-nums text-ink-2">
            {todayLogs.length > 0
              ? `${todayLogs.length} 条 · 共 ${todayTotalSets} 组`
              : '等待第 1 组'}
          </span>
        </div>

        {todayLogs.length === 0 ? (
          <div className="tactile-well rounded-xl px-4 py-4 text-xs leading-relaxed text-ink-muted">
            今日尚未记录训练组 — 完成后点击「记下这一组」，自动点亮健身支柱并实时比对历史 PR。
          </div>
        ) : (
          <ul className="space-y-2">
            {todayLogs.map((log) => {
              const est1RM = calcEpley1RM(log.weight_kg, log.reps);
              const isConfirming = confirmDeleteId === log.id;
              const isDeleting = deletingId === log.id;

              return (
                <li
                  key={log.id}
                  className={`tactile-well flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 transition ${
                    log.is_pr ? 'border-amber-accent/35' : ''
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="truncate text-[13.5px] font-bold text-ink">
                        {log.exercise_name}
                      </span>
                      {log.is_pr && (
                        <span className="inline-flex items-center gap-0.5 rounded-md border border-amber-accent/50 bg-tint-amber px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-ink">
                          PR
                        </span>
                      )}
                      <span className="font-mono text-[13px] font-bold tabular-nums text-ink">
                        {formatLiftDisplay(log.weight_kg, log.reps)}
                      </span>
                      {log.sets > 1 && (
                        <span className="rounded bg-mint-accent/14 px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-mint-ink">
                          × {log.sets}组
                        </span>
                      )}
                      {est1RM > 0 && (
                        <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                          1RM {est1RM}kg
                        </span>
                      )}
                    </div>

                    {log.notes && (
                      <p className="mt-1 truncate text-xs text-ink-muted">
                        {log.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                      {formatTimeHHMM(log.created_at)}
                    </span>

                    {isConfirming ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => void handleConfirmDelete(log.id)}
                          className="btn-primary inline-flex min-h-[40px] items-center justify-center px-3 text-xs sm:min-h-0 sm:h-7 sm:px-2.5 sm:text-[11px]"
                        >
                          {isDeleting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            '删除'
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeleteId(null)}
                          className="btn-secondary inline-flex min-h-[40px] items-center justify-center px-3 text-xs sm:min-h-0 sm:h-7 sm:px-2.5 sm:text-[11px]"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(log.id)}
                        aria-label={`删除 ${log.exercise_name} 记录`}
                        title="删除误记"
                        className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-ink-muted transition hover:bg-coral-accent/16 hover:text-coral-ink sm:min-h-0 sm:h-8 sm:w-8"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      )}
    </div>
  );
}
