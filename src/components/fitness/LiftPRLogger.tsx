'use client';

import { useMemo, useState } from 'react';
import {
  Check,
  Dumbbell,
  Flame,
  Loader2,
  Minus,
  Plus,
  Sparkles,
  Timer,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import type {
  ApiErrorResponse,
  WorkoutLog,
  WorkoutSplitType,
} from '@/types/compound';
import { formatTimeHHMM } from '@/components/ui-meta';
import {
  SPLIT_META,
  calcEpley1RM,
  calcEpley1RMRaw,
  formatKg,
  formatLiftDisplay,
  lookupExerciseHistory,
  normalizeExerciseKey,
  type CreateWorkoutLogExtendedResponse,
  type ExerciseHistorySummary,
} from './fitness-meta';

interface LiftPRLoggerProps {
  selectedSplit: WorkoutSplitType;
  todayLogs: WorkoutLog[];
  recentLogs: WorkoutLog[];
  exerciseHistoryMap: Record<string, ExerciseHistorySummary>;
  onLogSubmitted: (res: CreateWorkoutLogExtendedResponse) => Promise<void> | void;
  onDeleteLog: (id: string) => Promise<void>;
  onStartRestQuick: () => void;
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

const SETS_QUICK_OPTIONS = [1, 3, 4, 5] as const;

export function LiftPRLogger({
  selectedSplit,
  todayLogs,
  recentLogs,
  exerciseHistoryMap,
  onLogSubmitted,
  onDeleteLog,
  onStartRestQuick,
  onToast,
}: LiftPRLoggerProps) {
  const splitMeta = SPLIT_META[selectedSplit];

  // Combine preset exercises for current split + user's recent custom exercises in this split
  const quickExercises = useMemo(() => {
    const result: string[] = [...splitMeta.exercises];
    const seen = new Set(result.map((name) => normalizeExerciseKey(name)));

    for (const log of recentLogs) {
      if (log.split_type !== selectedSplit) continue;
      const key = normalizeExerciseKey(log.exercise_name);
      if (key && !seen.has(key)) {
        seen.add(key);
        result.push(log.exercise_name);
        if (result.length >= 8) break;
      }
    }
    return result;
  }, [splitMeta.exercises, recentLogs, selectedSplit]);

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

  const exerciseName =
    exerciseOverride && exerciseOverride.split === selectedSplit
      ? exerciseOverride.name
      : (splitMeta.exercises[0] ?? '平板卧推');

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

  // Predict in real time whether current input would beat historical PR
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
          `🔥 新 PR！${data.log.exercise_name} ${formatLiftDisplay(data.log.weight_kg, data.log.reps)}`,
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

  return (
    <section
      aria-label="王牌动作顶组与 PR 记录器"
      className="surface-card rounded-2xl border border-zinc-800/90 p-4 sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-400">
            <Dumbbell className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-zinc-100">
                王牌动作顶组 &amp; PR 记录器
              </h2>
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${splitMeta.badgeClass}`}
              >
                {splitMeta.label}日
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">
              自动比对 Epley 1RM 与最大重量 · 破纪录 +40 XP
            </p>
          </div>
        </div>

        <span className="font-mono text-xs tabular-nums text-zinc-400">
          今日 {todayLogs.length} 组
          {todayPrCount > 0 && (
            <span className="ml-1.5 font-semibold text-amber-300">
              · {todayPrCount} PR
            </span>
          )}
        </span>
      </div>

      {/* Amber-Gold PR Breakthrough Celebration Banner */}
      {prCelebration && (
        <div
          role="status"
          className="animate-toast-enter mt-4 rounded-2xl border border-amber-400/60 bg-gradient-to-r from-amber-500/22 via-amber-400/12 to-orange-500/15 p-3.5 shadow-[0_0_28px_-8px_rgba(245,158,11,0.45)]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-400/50 bg-amber-500/25 text-amber-300">
                <Trophy className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-bold text-amber-200">
                    🔥 新 PR 突破！
                  </span>
                  <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-400 px-2 py-0.5 font-mono text-[11px] font-bold text-zinc-950">
                    <Sparkles className="h-3 w-3" />+{prCelebration.xpEarned} XP
                  </span>
                </div>
                <p className="mt-1 font-mono text-xs font-semibold text-zinc-100">
                  {prCelebration.exerciseName}{' '}
                  {formatLiftDisplay(prCelebration.weightKg, prCelebration.reps)}
                  {prCelebration.estimated1RM > 0 && (
                    <span className="ml-1.5 text-amber-300">
                      (估算 1RM {prCelebration.estimated1RM}kg
                      {prCelebration.previousBest1RM
                        ? ` · 原纪录 ${prCelebration.previousBest1RM}kg`
                        : ''}
                      )
                    </span>
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setPrCelebration(null)}
              aria-label="关闭破纪录提示"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-amber-200/70 transition hover:bg-amber-500/20 hover:text-amber-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Smart Split-Aware Exercise Quick Pills */}
      <div className="mt-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-medium text-zinc-400">
            「{splitMeta.label}」快捷王牌动作
          </span>
          <span className="text-[10px] text-zinc-500">
            点选自动带入上次重量
          </span>
        </div>

        <div className="flex flex-wrap gap-2">
          {quickExercises.map((name) => {
            const isSelected =
              normalizeExerciseKey(exerciseName) === normalizeExerciseKey(name);
            const hasHistory = Boolean(
              lookupExerciseHistory(exerciseHistoryMap, name),
            );
            return (
              <button
                key={name}
                type="button"
                onClick={() => handleSelectQuickExercise(name)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition active:scale-95 ${
                  isSelected
                    ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200 shadow-[0_0_14px_-4px_rgba(16,185,129,0.45)]'
                    : 'border-zinc-800 bg-zinc-900/90 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                }`}
              >
                <span>{name}</span>
                {hasHistory && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isSelected ? 'bg-emerald-300' : 'bg-zinc-600'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Minimalist Lift Form */}
      <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
        {/* Exercise Name Input */}
        <div>
          <label
            htmlFor="fitness-exercise-name"
            className="mb-1.5 block text-[11px] font-medium text-zinc-400"
          >
            动作名称（可手输任意自定义动作）
          </label>
          <div className="relative">
            <input
              id="fitness-exercise-name"
              type="text"
              value={exerciseName}
              onChange={(e) => {
                setExerciseOverride({
                  split: selectedSplit,
                  name: e.target.value,
                });
                setFormError(null);
              }}
              placeholder="例如：平板卧推、高位下拉、深蹲…"
              maxLength={80}
              className="h-12 w-full rounded-xl border border-zinc-700/90 bg-zinc-950/90 pl-3.5 pr-11 text-sm font-semibold text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/70 focus:outline-none"
            />
            {exerciseName && (
              <button
                type="button"
                onClick={() =>
                  setExerciseOverride({ split: selectedSplit, name: '' })
                }
                aria-label="清空动作名称"
                className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Auto-Emerging Historical Reference Strip */}
        {exerciseName.trim().length > 0 && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs transition ${
              willBreakPR
                ? 'border-amber-400/55 bg-amber-500/12 text-amber-200'
                : activeHistory
                  ? 'border-zinc-800 bg-zinc-950/85 text-zinc-300'
                  : 'border-dashed border-zinc-800/90 bg-zinc-950/50 text-zinc-500'
            }`}
          >
            {activeHistory ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-xs tabular-nums">
                  <span>
                    <span className="text-zinc-400">上次 </span>
                    <strong className="text-zinc-100">
                      {formatLiftDisplay(
                        activeHistory.last.weight_kg,
                        activeHistory.last.reps,
                      )}
                    </strong>
                  </span>
                  <span className="text-zinc-700">|</span>
                  <span>
                    <span className="text-amber-400/90">历史 PR </span>
                    <strong className="text-amber-300">
                      {formatLiftDisplay(
                        activeHistory.best_pr.weight_kg,
                        activeHistory.best_pr.reps,
                      )}
                    </strong>
                  </span>
                  {activeHistory.best_pr.estimated_1rm > 0 && (
                    <span className="text-[11px] text-zinc-500">
                      (1RM {activeHistory.best_pr.estimated_1rm}kg)
                    </span>
                  )}
                </div>

                {willBreakPR && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 font-mono text-[10px] font-bold text-zinc-950">
                    <Flame className="h-3 w-3" />
                    预计刷新 PR!
                  </span>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <span>首次记录「{exerciseName.trim()}」· 将作为基准成绩</span>
                {liveEst1RM > 0 && (
                  <span className="font-mono text-[11px] tabular-nums text-zinc-400">
                    估算 1RM {liveEst1RM}kg
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Weight (+/- 2.5kg) & Reps (+/- 1) Large One-Handed Steppers */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {/* Weight Stepper */}
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/70 p-2.5">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <label
                htmlFor="fitness-weight-kg"
                className="text-[11px] font-semibold text-zinc-300"
              >
                重量 (kg)
              </label>
              <span className="font-mono text-[10px] text-zinc-500">
                ±2.5kg 步进 · 0=自重
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleStepWeight(-2.5)}
                aria-label="减少 2.5 公斤"
                className="flex h-12 min-w-[60px] shrink-0 items-center justify-center rounded-xl border border-zinc-700/90 bg-zinc-900 font-mono text-sm font-bold text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800 active:scale-95"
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
                className="h-12 min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-2 text-center font-mono text-xl font-bold tabular-nums text-zinc-50 focus:border-emerald-500/70 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleStepWeight(2.5)}
                aria-label="增加 2.5 公斤"
                className="flex h-12 min-w-[60px] shrink-0 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 font-mono text-sm font-bold text-emerald-300 transition hover:bg-emerald-500/25 active:scale-95"
              >
                +2.5
              </button>
            </div>
          </div>

          {/* Reps Stepper */}
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-950/70 p-2.5">
            <div className="mb-1.5 flex items-center justify-between px-1">
              <label
                htmlFor="fitness-reps"
                className="text-[11px] font-semibold text-zinc-300"
              >
                次数 (Reps)
              </label>
              <span className="font-mono text-[10px] tabular-nums text-zinc-400">
                {liveEst1RM > 0 ? `估算 1RM ${liveEst1RM}kg` : '自重模式'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleStepReps(-1)}
                aria-label="减少 1 次"
                className="flex h-12 min-w-[54px] shrink-0 items-center justify-center rounded-xl border border-zinc-700/90 bg-zinc-900 text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800 active:scale-95"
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
                className="h-12 min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-2 text-center font-mono text-xl font-bold tabular-nums text-zinc-50 focus:border-emerald-500/70 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleStepReps(1)}
                aria-label="增加 1 次"
                className="flex h-12 min-w-[54px] shrink-0 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 transition hover:bg-emerald-500/25 active:scale-95"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Compact Sets Selector & Optional Notes Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-zinc-400">组数:</span>
            {SETS_QUICK_OPTIONS.map((count) => (
              <button
                key={count}
                type="button"
                onClick={() => setSets(count)}
                className={`min-h-[44px] min-w-[44px] rounded-xl border px-2.5 font-mono text-xs font-semibold transition active:scale-95 ${
                  sets === count
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                    : 'border-zinc-800 bg-zinc-900/75 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {count}组
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowNotesField((v) => !v)}
            className="min-h-[44px] rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 text-xs font-medium text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
          >
            {showNotesField ? '收起备注' : '+ 体感备注'}
          </button>
        </div>

        {showNotesField && (
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="例如：RPE 9 / 最后 1 次略借力 / 肩胛稳定…"
            maxLength={300}
            className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950/90 px-3.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
          />
        )}

        {formError && (
          <p
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300"
          >
            {formError}
          </p>
        )}

        {/* Primary Submit CTA + Quick Rest Trigger */}
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={submitting}
            className={`flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition active:scale-[0.99] disabled:opacity-60 ${
              willBreakPR
                ? 'bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-300 text-zinc-950 shadow-[0_8px_24px_-6px_rgba(245,158,11,0.55)] hover:brightness-105'
                : 'bg-gradient-to-r from-emerald-500 to-teal-400 text-zinc-950 shadow-[0_8px_24px_-6px_rgba(16,185,129,0.45)] hover:brightness-105'
            }`}
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>正在入库比对 PR…</span>
              </>
            ) : willBreakPR ? (
              <>
                <Flame className="h-4 w-4" />
                <span>记下这一组 · 冲击新 PR (+40 XP)</span>
              </>
            ) : (
              <>
                <Check className="h-4 w-4 stroke-[2.6]" />
                <span>记下这一组</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onStartRestQuick}
            title="立即启动组间倒计时"
            aria-label="立即启动组间倒计时"
            className="flex min-h-[52px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-zinc-700/90 bg-zinc-900 px-3.5 text-xs font-semibold text-zinc-200 transition hover:border-emerald-500/50 hover:text-emerald-300 active:scale-95"
          >
            <Timer className="h-4 w-4 text-emerald-400" />
            <span className="hidden sm:inline">开组休</span>
          </button>
        </div>
      </form>

      {/* Today's Completed Top Sets List */}
      <div className="mt-5 border-t border-zinc-800/80 pt-4">
        <div className="mb-2.5 flex items-center justify-between">
          <h3 className="text-xs font-semibold text-zinc-300">
            今日已完成王牌动作
          </h3>
          <span className="font-mono text-[11px] tabular-nums text-zinc-500">
            {todayLogs.length > 0 ? `共 ${todayLogs.length} 条记录` : '等待第 1 组'}
          </span>
        </div>

        {todayLogs.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800/90 bg-zinc-950/50 px-4 py-5 text-center">
            <p className="text-xs font-medium text-zinc-400">
              今天还没有记录力量顶组
            </p>
            <p className="mt-1 text-[11px] text-zinc-500">
              完成一组王牌动作后点上方「记下这一组」，自动点亮今日健身支柱并检测 PR
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {todayLogs.map((log) => {
              const logSplit = SPLIT_META[log.split_type] ?? SPLIT_META.full;
              const est1RM = calcEpley1RM(log.weight_kg, log.reps);
              const isConfirming = confirmDeleteId === log.id;
              const isDeleting = deletingId === log.id;

              return (
                <li
                  key={log.id}
                  className={`rounded-xl border p-3 transition ${
                    log.is_pr
                      ? 'border-amber-400/45 bg-amber-500/[0.06]'
                      : 'border-zinc-800/85 bg-zinc-950/75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-zinc-100">
                          {log.exercise_name}
                        </span>
                        {log.is_pr && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-400/20 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300 ring-1 ring-inset ring-amber-400/45">
                            🔥 新PR
                          </span>
                        )}
                        <span
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${logSplit.badgeClass}`}
                        >
                          {logSplit.shortLabel}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500">
                          {formatTimeHHMM(log.created_at)}
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 font-mono text-xs tabular-nums">
                        <span className="text-sm font-bold text-emerald-300">
                          {formatLiftDisplay(log.weight_kg, log.reps)}
                        </span>
                        {log.sets > 1 && (
                          <span className="text-zinc-400">× {log.sets} 组</span>
                        )}
                        {est1RM > 0 && (
                          <span className="text-[11px] text-zinc-500">
                            1RM ≈ {est1RM}kg
                          </span>
                        )}
                      </div>

                      {log.notes && (
                        <p className="mt-1 text-[11px] text-zinc-400">
                          {log.notes}
                        </p>
                      )}
                    </div>

                    {/* Two-step safe delete button (>= 44px touch target) */}
                    <div className="flex shrink-0 items-center gap-1">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleConfirmDelete(log.id)}
                            className="inline-flex min-h-[44px] items-center rounded-xl bg-rose-500/90 px-3 text-xs font-bold text-white transition hover:bg-rose-500 active:scale-95 disabled:opacity-50"
                          >
                            {isDeleting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              '确认删'
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="inline-flex min-h-[44px] items-center rounded-xl border border-zinc-700 bg-zinc-900 px-2.5 text-xs text-zinc-300 transition hover:text-zinc-100"
                          >
                            取消
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(log.id)}
                          aria-label={`删除 ${log.exercise_name} 记录`}
                          title="删除误记"
                          className="flex h-11 w-11 items-center justify-center rounded-xl border border-transparent text-zinc-500 transition hover:border-rose-500/30 hover:bg-rose-500/10 hover:text-rose-400 active:scale-95"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
