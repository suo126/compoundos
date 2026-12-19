'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Flame,
  Loader2,
  Minus,
  Plus,
  Search,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import type {
  ApiErrorResponse,
  WorkoutLog,
  WorkoutSplitType,
} from '@/types/compound';
import { formatTimeHHMM, primeAudioContext } from '@/components/ui-meta';
import {
  EXERCISE_LIBRARY,
  EXERCISE_MUSCLE_GROUP_META,
  EXERCISE_MUSCLE_GROUP_ORDER,
  REP_STYLE_META,
  SPLIT_META,
  calcEpley1RM,
  calcEpley1RMRaw,
  formatKg,
  formatLiftDisplay,
  lookupExerciseHistory,
  lookupExerciseSpec,
  normalizeExerciseKey,
  type CreateWorkoutLogExtendedResponse,
  type ExerciseHistorySummary,
  type ExerciseMuscleGroup,
  type ExerciseSpec,
} from './fitness-meta';

type ExerciseFilterMode = 'split' | 'all' | ExerciseMuscleGroup;

interface LiftPRLoggerProps {
  selectedSplit: WorkoutSplitType;
  todayLogs: WorkoutLog[];
  recentLogs: WorkoutLog[];
  exerciseHistoryMap: Record<string, ExerciseHistorySummary>;
  autoRestAfterLog?: boolean;
  onActiveExerciseChange?: (name: string, spec: ExerciseSpec | null) => void;
  onLogSubmitted: (res: CreateWorkoutLogExtendedResponse) => Promise<void> | void;
  onDeleteLog: (id: string) => Promise<void>;
  onToast: (msg: string, xp?: number) => void;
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
  onActiveExerciseChange,
  onLogSubmitted,
  onDeleteLog,
  onToast,
}: LiftPRLoggerProps) {
  const splitMeta = SPLIT_META[selectedSplit];

  const [muscleFilter, setMuscleFilter] = useState<ExerciseFilterMode>('split');
  const [exerciseSearch, setExerciseSearch] = useState('');
  const [showAllChips, setShowAllChips] = useState(false);

  const [exerciseOverride, setExerciseOverride] = useState<{
    split: WorkoutSplitType;
    name: string;
  } | null>(null);
  const [metricsOverride, setMetricsOverride] = useState<{
    key: string;
    weight: string;
    reps: string;
  } | null>(null);
  const [sets, setSets] = useState<number>(1);
  const [notes, setNotes] = useState<string>('');
  const [showNotesField, setShowNotesField] = useState<boolean>(false);

  const [submitting, setSubmitting] = useState(false);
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

  const exerciseName =
    exerciseOverride && exerciseOverride.split === selectedSplit
      ? exerciseOverride.name
      : (splitMeta.exercises[0] ?? '平板卧推');

  const activeSpec = useMemo(
    () => lookupExerciseSpec(exerciseName),
    [exerciseName],
  );

  useEffect(() => {
    onActiveExerciseChange?.(exerciseName, activeSpec);
  }, [exerciseName, activeSpec, onActiveExerciseChange]);

  const activeHistory = useMemo(
    () => lookupExerciseHistory(exerciseHistoryMap, exerciseName),
    [exerciseHistoryMap, exerciseName],
  );

  const currentMetricKey = `${selectedSplit}::${normalizeExerciseKey(exerciseName)}`;
  const defaultWeight = activeHistory
    ? formatKg(activeHistory.last.weight_kg)
    : '60';
  const defaultReps = activeHistory ? String(activeHistory.last.reps) : '8';

  const weightInput =
    metricsOverride && metricsOverride.key === currentMetricKey
      ? metricsOverride.weight
      : defaultWeight;
  const repsInput =
    metricsOverride && metricsOverride.key === currentMetricKey
      ? metricsOverride.reps
      : defaultReps;

  const setWeightInput = (nextWeight: string) => {
    setMetricsOverride({
      key: currentMetricKey,
      weight: nextWeight,
      reps: repsInput,
    });
  };

  const setRepsInput = (nextReps: string) => {
    setMetricsOverride({
      key: currentMetricKey,
      weight: weightInput,
      reps: nextReps,
    });
  };

  const parsedWeight = useMemo(() => {
    const n = Number(weightInput);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
  }, [weightInput]);

  const parsedReps = useMemo(() => {
    const n = Number(repsInput);
    return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
  }, [repsInput]);

  const liveEst1RM = useMemo(
    () => calcEpley1RM(parsedWeight, parsedReps),
    [parsedWeight, parsedReps],
  );

  const willBreakPR = useMemo(() => {
    if (!activeHistory || parsedReps < 1) return false;
    if (parsedWeight > 0) {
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
  }, [activeHistory, parsedWeight, parsedReps]);

  function handleSelectQuickExercise(name: string) {
    setExerciseOverride({ split: selectedSplit, name });
    setMetricsOverride(null);
    setFormError(null);
  }

  function handleStepWeight(delta: number) {
    const next = Math.max(0, Math.min(1000, Math.round((parsedWeight + delta) * 100) / 100));
    setWeightInput(formatKg(next));
  }

  function handleStepReps(delta: number) {
    const next = Math.max(1, Math.min(500, parsedReps + delta));
    setRepsInput(String(next));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const cleanName = exerciseName.trim();
    if (!cleanName) {
      setFormError('请先选择或输入一个动作名称');
      return;
    }

    const weightVal = Number(weightInput);
    if (!Number.isFinite(weightVal) || weightVal < 0 || weightVal > 1000) {
      setFormError('重量需在 0 ~ 1000 kg 之间（自重动作可填 0）');
      return;
    }

    const repsVal = Math.round(Number(repsInput));
    if (!Number.isFinite(repsVal) || repsVal < 1 || repsVal > 500) {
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
          weight_kg: Math.round(weightVal * 100) / 100,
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
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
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
    <div className="space-y-6">
      {/* Studio Lift Input Panel */}
      <section
        aria-label="王牌动作顶组与 PR 记录器"
        className="surface-glass rounded-2xl p-5"
      >
        {/* Header */}
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5]">
              王牌动作 &amp; PR 记录
            </h2>
            <span className="text-xs text-[#8e95a2]">{splitMeta.label}日</span>
          </div>

          <span className="font-mono text-xs tabular-nums text-[#9aa0ad]">
            今日 <strong className="font-semibold text-[#f2f3f5]">{todayTotalSets}</strong> 组
            {todayPrCount > 0 && (
              <span className="ml-1.5 font-medium text-[#e5b15c]">
                · {todayPrCount} PR
              </span>
            )}
          </span>
        </div>

        {/* PR Breakthrough Notice */}
        {prCelebration && (
          <div
            role="status"
            className="animate-toast-enter mt-3.5 flex items-start justify-between gap-2 rounded-xl border border-[#d99b43]/40 bg-[#d99b43]/14 p-3"
          >
            <div className="flex items-start gap-2.5">
              <Trophy className="mt-0.5 h-4 w-4 shrink-0 text-[#e5b15c]" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-[#f2f3f5]">
                    新 PR 突破
                  </span>
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#f7dca8]">
                    +{prCelebration.xpEarned} XP
                  </span>
                </div>
                <p className="mt-0.5 text-xs tabular-nums text-[#d4d8e1]">
                  {prCelebration.exerciseName}{' '}
                  {formatLiftDisplay(prCelebration.weightKg, prCelebration.reps)}
                  {prCelebration.estimated1RM > 0 && (
                    <span className="ml-1.5 text-[#9aa0ad]">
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
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#9aa0ad] transition hover:bg-white/[0.08] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Compact Muscle-Group Filter Bar + Exercise Search */}
        <div className="mt-3.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label="按目标肌群筛选动作"
            className="flex flex-wrap items-center gap-1"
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
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setMuscleFilter(tab.id);
                    setExerciseSearch('');
                    setShowAllChips(false);
                  }}
                  className={`h-7 rounded-md px-2 text-[11px] font-medium transition ${
                    active
                      ? 'bg-white/[0.11] text-[#f2f3f5]'
                      : 'text-[#8e95a2] hover:bg-white/[0.04] hover:text-[#f2f3f5]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-44">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8e95a2]" />
            <input
              type="search"
              value={exerciseSearch}
              onChange={(e) => {
                setExerciseSearch(e.target.value);
                setShowAllChips(true);
              }}
              placeholder="搜动作或肌群…"
              aria-label="搜索健身动作库"
              className="input-obsidian h-8 w-full rounded-lg pl-8 pr-2.5 text-xs placeholder:text-[#8e95a2]/80"
            />
          </div>
        </div>

        {/* Quick Exercise Selector (ONLY highlights exercises with records today) */}
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {quickExercises.length === 0 ? (
            <p className="py-1 text-xs text-[#8e95a2]">
              未匹配到内置动作，可直接在下方输入自定义动作名记录。
            </p>
          ) : (
            <>
              {(showAllChips || exerciseSearch.trim() || muscleFilter !== 'split'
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
                    className={`inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition active:scale-[0.98] sm:h-8 ${
                      hasLoggedToday
                        ? isSelected
                          ? 'border border-[#34d399]/55 bg-[#34d399]/16 text-[#f2f3f5] ring-1 ring-white/25'
                          : 'border border-[#34d399]/30 bg-[#34d399]/10 text-[#d1fae5] hover:bg-[#34d399]/16'
                        : isSelected
                          ? 'border border-white/[0.24] bg-white/[0.09] text-[#f2f3f5]'
                          : 'btn-secondary text-[#9aa0ad]'
                    }`}
                  >
                    <span>{name}</span>
                    {hasLoggedToday && (
                      <span className="font-mono text-[10px] font-semibold tabular-nums text-[#34d399]">
                        {todaySets}组
                      </span>
                    )}
                  </button>
                );
              })}
              {!exerciseSearch.trim() &&
                muscleFilter === 'split' &&
                quickExercises.length > 10 && (
                  <button
                    type="button"
                    onClick={() => setShowAllChips((v) => !v)}
                    className="btn-tertiary inline-flex h-10 items-center px-2.5 text-xs font-medium sm:h-8"
                  >
                    {showAllChips
                      ? '收起'
                      : `展开全部 (${quickExercises.length})`}
                  </button>
                )}
            </>
          )}
        </div>

        {/* Compact Linear-Style Exercise Encyclopedia Metadata Ribbon */}
        {activeSpec && (
          <div className="mt-3 rounded-lg border border-white/[0.08] bg-[#0e1014] px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="text-[#9aa0ad]">
                主练{' '}
                <strong className="font-medium text-[#f2f3f5]">
                  {activeSpec.primaryMuscle}
                </strong>
                <span className="mx-1.5 text-white/20">·</span>
                协同{' '}
                <span className="text-[#bcc2ce]">{activeSpec.secondaryMuscles}</span>
              </span>
              <span
                className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums ${REP_STYLE_META[activeSpec.repStyle].badgeClass}`}
              >
                {REP_STYLE_META[activeSpec.repStyle].label} {activeSpec.repRange}
              </span>
              <span className="inline-flex items-center rounded border border-white/[0.09] bg-white/[0.04] px-1.5 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[#e5b15c]">
                休息 {activeSpec.restSeconds}s
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-[#9aa0ad]">
              {activeSpec.cue}
            </p>
          </div>
        )}

        {/* Lift Form */}
        <form onSubmit={handleSubmit} className="mt-3.5 space-y-3">
          {/* Exercise Name Input */}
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
                });
                setFormError(null);
              }}
              placeholder="选择上方动作或输入自定义动作…"
              maxLength={80}
              className="input-obsidian h-10 w-full rounded-lg pl-3.5 pr-11 text-sm font-medium placeholder:text-[#8e95a2]/75 sm:pr-9"
            />
            {exerciseName && (
              <button
                type="button"
                onClick={() =>
                  setExerciseOverride({ split: selectedSplit, name: '' })
                }
                aria-label="清空动作名称"
                title="清空动作名称"
                className="absolute right-0 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-md text-[#8e95a2] transition hover:bg-white/[0.06] hover:text-[#f2f3f5] sm:right-1.5 sm:h-7 sm:w-7"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Historical Reference Strip */}
          {exerciseName.trim().length > 0 && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                willBreakPR
                  ? 'border-[#d99b43]/40 bg-[#d99b43]/12 text-[#f7dca8]'
                  : 'border-white/[0.07] bg-white/[0.02] text-[#9aa0ad]'
              }`}
            >
              {activeHistory ? (
                <>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono tabular-nums">
                    <span>
                      上次{' '}
                      <strong className="font-semibold text-[#f2f3f5]">
                        {formatLiftDisplay(
                          activeHistory.last.weight_kg,
                          activeHistory.last.reps,
                        )}
                      </strong>
                    </span>
                    <span className="text-white/20">·</span>
                    <span>
                      PR{' '}
                      <strong className="font-semibold text-[#e5b15c]">
                        {formatLiftDisplay(
                          activeHistory.best_pr.weight_kg,
                          activeHistory.best_pr.reps,
                        )}
                      </strong>
                    </span>
                    {activeHistory.best_pr.estimated_1rm > 0 && (
                      <span className="text-[11px] text-[#8e95a2]">
                        1RM {activeHistory.best_pr.estimated_1rm}kg
                      </span>
                    )}
                  </div>

                  {willBreakPR && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#f7dca8]">
                      <Flame className="h-3 w-3 text-[#e5b15c]" />
                      预计刷新 PR
                    </span>
                  )}
                </>
              ) : (
                <div className="flex w-full items-center justify-between gap-2">
                  <span>首次记录「{exerciseName.trim()}」</span>
                  {liveEst1RM > 0 && (
                    <span className="font-mono tabular-nums text-[#bcc2ce]">
                      1RM {liveEst1RM}kg
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Weight & Reps Precision Steppers */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Weight */}
            <div className="rounded-xl border border-white/[0.07] bg-[#0b0c0e]/85 p-3">
              <div className="mb-1.5 flex items-center justify-between px-0.5">
                <label
                  htmlFor="fitness-weight-kg"
                  className="text-[11px] font-medium text-[#9aa0ad]"
                >
                  重量 (kg)
                </label>
                <span className="text-[11px] text-[#8e95a2]">0 为自重</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleStepWeight(-2.5)}
                  aria-label="减少 2.5 公斤"
                  title="减少 2.5 kg"
                  className="btn-secondary flex h-11 min-w-[50px] shrink-0 items-center justify-center rounded-lg font-mono text-xs font-semibold tabular-nums transition active:scale-95"
                >
                  -2.5
                </button>
                <input
                  id="fitness-weight-kg"
                  type="number"
                  inputMode="decimal"
                  step="0.5"
                  min={0}
                  max={1000}
                  value={weightInput}
                  onChange={(e) => setWeightInput(e.target.value)}
                  className="h-11 min-w-0 flex-1 rounded-lg bg-white/[0.03] px-2 text-center text-[26px] font-semibold tracking-tight tabular-nums text-[#f2f3f5] focus:bg-white/[0.05] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/60"
                />
                <button
                  type="button"
                  onClick={() => handleStepWeight(2.5)}
                  aria-label="增加 2.5 公斤"
                  title="增加 2.5 kg"
                  className="btn-secondary flex h-11 min-w-[50px] shrink-0 items-center justify-center rounded-lg font-mono text-xs font-semibold tabular-nums transition active:scale-95"
                >
                  +2.5
                </button>
              </div>
            </div>

            {/* Reps */}
            <div className="rounded-xl border border-white/[0.07] bg-[#0b0c0e]/85 p-3">
              <div className="mb-1.5 flex items-center justify-between px-0.5">
                <label
                  htmlFor="fitness-reps"
                  className="text-[11px] font-medium text-[#9aa0ad]"
                >
                  次数 (Reps)
                </label>
                <span className="font-mono text-[11px] tabular-nums text-[#9aa0ad]">
                  {liveEst1RM > 0 ? `估算 1RM ${liveEst1RM}kg` : '自重'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleStepReps(-1)}
                  aria-label="减少 1 次"
                  title="减少 1 次"
                  className="btn-secondary flex h-11 min-w-[46px] shrink-0 items-center justify-center rounded-lg transition active:scale-95"
                >
                  <Minus className="h-4 w-4" />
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
                  className="h-11 min-w-0 flex-1 rounded-lg bg-white/[0.03] px-2 text-center text-[26px] font-semibold tracking-tight tabular-nums text-[#f2f3f5] focus:bg-white/[0.05] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/60"
                />
                <button
                  type="button"
                  onClick={() => handleStepReps(1)}
                  aria-label="增加 1 次"
                  title="增加 1 次"
                  className="btn-secondary flex h-11 min-w-[46px] shrink-0 items-center justify-center rounded-lg transition active:scale-95"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Sets Selector (1 / 2 / 3 / 4 / 5 组) + Notes Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-[#9aa0ad]">组数</span>
              {SETS_QUICK_OPTIONS.map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => setSets(count)}
                  aria-pressed={sets === count}
                  className={`h-10 min-w-[44px] rounded-lg px-2.5 font-mono text-xs font-medium tabular-nums transition active:scale-95 sm:h-8 sm:min-w-[42px] ${
                    sets === count
                      ? 'border border-[#d99b43]/50 bg-[#d99b43]/16 font-semibold text-[#f2f3f5]'
                      : 'btn-secondary text-[#9aa0ad]'
                  }`}
                >
                  {count}组
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowNotesField((v) => !v)}
              className="btn-tertiary h-10 rounded-lg px-2.5 text-xs transition sm:h-8"
            >
              {showNotesField ? '收起备注' : '+ 备注'}
            </button>
          </div>

          {showNotesField && (
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="例如：RPE 9 / 落点稳定…"
              maxLength={300}
              className="input-obsidian h-10 w-full rounded-lg px-3 text-xs placeholder:text-[#8e95a2]/75"
            />
          )}

          {formError && (
            <p
              role="alert"
              className="rounded-lg border border-[#f87171]/25 bg-[#f87171]/12 px-3 py-2 text-xs text-[#fca5a5]"
            >
              {formError}
            </p>
          )}

          {/* Single Unmistakable Primary CTA (Rest timer unified in sticky left column) */}
          <div className="pt-0.5">
            <button
              type="submit"
              disabled={submitting}
              className={`flex h-11 w-full items-center justify-center gap-2 rounded-lg px-4 text-[13px] font-semibold transition active:scale-[0.99] disabled:opacity-50 ${
                willBreakPR
                  ? 'border border-[#e5b15c]/50 bg-[#d99b43] text-[#0d0e11] shadow-[inset_0_1px_0_rgba(255,255,255,0.3)] hover:bg-[#e5b15c]'
                  : 'btn-primary'
              }`}
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>保存中…</span>
                </>
              ) : willBreakPR ? (
                <>
                  <Flame className="h-4 w-4" />
                  <span>记下这一组 · 冲击新 PR (+40 XP)</span>
                </>
              ) : (
                <>
                  <Check className="h-4 w-4 stroke-[2.5]" />
                  <span>记下这一组</span>
                </>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Open Hairline Today Completed Sets Ledger */}
      <section aria-label="今日训练记录" className="pt-1">
        <div className="mb-2.5 flex items-baseline justify-between">
          <h3 className="text-sm font-semibold tracking-tight text-[#f2f3f5]">
            今日训练记录
          </h3>
          <span className="font-mono text-xs tabular-nums text-[#9aa0ad]">
            {todayLogs.length > 0
              ? `${todayLogs.length} 条 · 共 ${todayTotalSets} 组`
              : '等待第 1 组'}
          </span>
        </div>

        {todayLogs.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#141518] px-4 py-4 text-xs text-[#9aa0ad]">
            今日尚未记录训练组 — 完成后点击「记下这一组」，自动点亮健身支柱并比对历史 PR。
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.06] border-y border-white/[0.08]">
            {todayLogs.map((log) => {
              const est1RM = calcEpley1RM(log.weight_kg, log.reps);
              const isConfirming = confirmDeleteId === log.id;
              const isDeleting = deletingId === log.id;

              return (
                <li
                  key={log.id}
                  className="group flex items-center justify-between gap-3 py-3 transition-colors hover:bg-white/[0.02]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                      <span className="truncate text-[13.5px] font-medium text-[#f2f3f5]">
                        {log.exercise_name}
                      </span>
                      {log.is_pr && (
                        <span className="rounded border border-[#d99b43]/35 bg-[#d99b43]/16 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#f7dca8]">
                          PR
                        </span>
                      )}
                      <span className="font-mono text-[13px] font-semibold tabular-nums text-[#d4d8e1]">
                        {formatLiftDisplay(log.weight_kg, log.reps)}
                      </span>
                      {log.sets > 1 && (
                        <span className="font-mono text-xs tabular-nums text-[#9aa0ad]">
                          × {log.sets}组
                        </span>
                      )}
                      {est1RM > 0 && (
                        <span className="font-mono text-[11px] tabular-nums text-[#8e95a2]">
                          1RM {est1RM}kg
                        </span>
                      )}
                    </div>

                    {log.notes && (
                      <p className="mt-0.5 truncate text-xs text-[#8e95a2]">
                        {log.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2.5">
                    <span className="font-mono text-[11px] tabular-nums text-[#8e95a2]">
                      {formatTimeHHMM(log.created_at)}
                    </span>

                    {isConfirming ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => void handleConfirmDelete(log.id)}
                          className="inline-flex h-10 items-center rounded-lg bg-[#ef4444] px-3 text-xs font-semibold text-white transition hover:bg-[#f87171] disabled:opacity-50 sm:h-7 sm:rounded-md sm:px-2 sm:text-[11px]"
                        >
                          {isDeleting ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            '删除'
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => setConfirmDeleteId(null)}
                          className="btn-secondary inline-flex h-10 items-center rounded-lg px-3 text-xs sm:h-7 sm:rounded-md sm:px-2 sm:text-[11px]"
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
                        className="flex h-10 w-10 items-center justify-center rounded-lg text-[#8e95a2] transition hover:bg-[#f87171]/15 hover:text-[#fca5a5] sm:h-7 sm:w-7 sm:rounded-md"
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
    </div>
  );
}
