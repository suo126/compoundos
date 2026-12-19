'use client';

import { useMemo, useState } from 'react';
import {
  Check,
  Flame,
  Loader2,
  Minus,
  Plus,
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

  return (
    <section
      aria-label="王牌动作顶组与 PR 记录器"
      className="surface-card rounded-xl p-4 sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5]">
            王牌动作 &amp; PR 记录
          </h2>
          <span className="text-xs text-[#6c727f]">{splitMeta.label}日</span>
        </div>

        <span className="text-xs tabular-nums text-[#8a8f98]">
          今日 <strong className="font-semibold text-[#f2f3f5]">{todayTotalSets}</strong> 组
          {todayPrCount > 0 && (
            <span className="ml-1.5 font-medium text-[#d99b43]">
              · {todayPrCount} PR
            </span>
          )}
        </span>
      </div>

      {/* PR Breakthrough Notice */}
      {prCelebration && (
        <div
          role="status"
          className="animate-toast-enter mt-3.5 flex items-start justify-between gap-2 rounded-lg bg-[#d99b43]/12 p-3 ring-1 ring-[#d99b43]/30"
        >
          <div className="flex items-start gap-2.5">
            <Trophy className="mt-0.5 h-4 w-4 shrink-0 text-[#d99b43]" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-[#e5b363]">
                  新 PR 突破
                </span>
                <span className="text-xs font-semibold tabular-nums text-[#d99b43]">
                  +{prCelebration.xpEarned} XP
                </span>
              </div>
              <p className="mt-0.5 text-xs tabular-nums text-[#f2f3f5]">
                {prCelebration.exerciseName}{' '}
                {formatLiftDisplay(prCelebration.weightKg, prCelebration.reps)}
                {prCelebration.estimated1RM > 0 && (
                  <span className="ml-1.5 text-[#a1a6b0]">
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
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#a1a6b0] transition hover:bg-[#1c1e22] hover:text-[#f2f3f5]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Quick Exercise Selector */}
      <div className="mt-3.5 flex flex-wrap gap-1.5">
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
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition active:scale-[0.98] ${
                isSelected
                  ? 'bg-[#252830] text-[#f2f3f5] ring-1 ring-[#d99b43]/45'
                  : 'bg-[#1c1e22] text-[#8a8f98] hover:bg-[#252830] hover:text-[#f2f3f5]'
              }`}
            >
              <span>{name}</span>
              {hasHistory && !isSelected && (
                <span className="h-1 w-1 rounded-full bg-[#6c727f]" />
              )}
            </button>
          );
        })}
      </div>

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
            className="h-10 w-full rounded-lg bg-[#0c0d0f] pl-3.5 pr-9 text-sm font-medium text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
          />
          {exerciseName && (
            <button
              type="button"
              onClick={() =>
                setExerciseOverride({ split: selectedSplit, name: '' })
              }
              aria-label="清空动作名称"
              className="absolute right-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-[#6c727f] transition hover:bg-[#1c1e22] hover:text-[#f2f3f5]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Historical Reference Strip */}
        {exerciseName.trim().length > 0 && (
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs ${
              willBreakPR
                ? 'bg-[#d99b43]/12 text-[#e5b363]'
                : 'bg-[#0c0d0f]/60 text-[#8a8f98]'
            }`}
          >
            {activeHistory ? (
              <>
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums">
                  <span>
                    上次{' '}
                    <strong className="font-semibold text-[#f2f3f5]">
                      {formatLiftDisplay(
                        activeHistory.last.weight_kg,
                        activeHistory.last.reps,
                      )}
                    </strong>
                  </span>
                  <span className="text-[#5c616b]">·</span>
                  <span>
                    PR{' '}
                    <strong className="font-semibold text-[#d99b43]">
                      {formatLiftDisplay(
                        activeHistory.best_pr.weight_kg,
                        activeHistory.best_pr.reps,
                      )}
                    </strong>
                  </span>
                  {activeHistory.best_pr.estimated_1rm > 0 && (
                    <span className="text-[11px] text-[#6c727f]">
                      1RM {activeHistory.best_pr.estimated_1rm}kg
                    </span>
                  )}
                </div>

                {willBreakPR && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#d99b43]">
                    <Flame className="h-3 w-3" />
                    预计刷新 PR
                  </span>
                )}
              </>
            ) : (
              <div className="flex w-full items-center justify-between gap-2">
                <span>首次记录「{exerciseName.trim()}」</span>
                {liveEst1RM > 0 && (
                  <span className="tabular-nums text-[#a1a6b0]">
                    1RM {liveEst1RM}kg
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {/* Weight & Reps Precision Steppers */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {/* Weight */}
          <div className="rounded-lg bg-[#0c0d0f]/75 p-2.5">
            <div className="mb-1.5 flex items-center justify-between px-0.5">
              <label
                htmlFor="fitness-weight-kg"
                className="text-[11px] font-medium text-[#8a8f98]"
              >
                重量 (kg)
              </label>
              <span className="text-[10px] text-[#5c616b]">0 为自重</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleStepWeight(-2.5)}
                aria-label="减少 2.5 公斤"
                className="flex h-11 min-w-[52px] shrink-0 items-center justify-center rounded-lg bg-[#1c1e22] text-xs font-semibold tabular-nums text-[#d4d7de] transition hover:bg-[#252830] hover:text-[#f2f3f5] active:scale-95"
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
                className="h-11 min-w-0 flex-1 rounded-lg bg-[#141518] px-2 text-center text-2xl font-semibold tracking-tight tabular-nums text-[#f2f3f5] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
              />
              <button
                type="button"
                onClick={() => handleStepWeight(2.5)}
                aria-label="增加 2.5 公斤"
                className="flex h-11 min-w-[52px] shrink-0 items-center justify-center rounded-lg bg-[#1c1e22] text-xs font-semibold tabular-nums text-[#f2f3f5] transition hover:bg-[#252830] active:scale-95"
              >
                +2.5
              </button>
            </div>
          </div>

          {/* Reps */}
          <div className="rounded-lg bg-[#0c0d0f]/75 p-2.5">
            <div className="mb-1.5 flex items-center justify-between px-0.5">
              <label
                htmlFor="fitness-reps"
                className="text-[11px] font-medium text-[#8a8f98]"
              >
                次数 (Reps)
              </label>
              <span className="text-[10px] tabular-nums text-[#8a8f98]">
                {liveEst1RM > 0 ? `估算 1RM ${liveEst1RM}kg` : '自重'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleStepReps(-1)}
                aria-label="减少 1 次"
                className="flex h-11 min-w-[48px] shrink-0 items-center justify-center rounded-lg bg-[#1c1e22] text-[#d4d7de] transition hover:bg-[#252830] hover:text-[#f2f3f5] active:scale-95"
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
                className="h-11 min-w-0 flex-1 rounded-lg bg-[#141518] px-2 text-center text-2xl font-semibold tracking-tight tabular-nums text-[#f2f3f5] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
              />
              <button
                type="button"
                onClick={() => handleStepReps(1)}
                aria-label="增加 1 次"
                className="flex h-11 min-w-[48px] shrink-0 items-center justify-center rounded-lg bg-[#1c1e22] text-[#f2f3f5] transition hover:bg-[#252830] active:scale-95"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Sets Selector + Notes Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-[#6c727f]">组数</span>
            {SETS_QUICK_OPTIONS.map((count) => (
              <button
                key={count}
                type="button"
                onClick={() => setSets(count)}
                className={`h-8 min-w-[42px] rounded-lg px-2.5 text-xs font-medium tabular-nums transition active:scale-95 ${
                  sets === count
                    ? 'bg-[#252830] font-semibold text-[#f2f3f5] ring-1 ring-white/[0.14]'
                    : 'bg-[#1c1e22] text-[#8a8f98] hover:text-[#d4d7de]'
                }`}
              >
                {count}组
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowNotesField((v) => !v)}
            className="h-8 rounded-lg bg-[#1c1e22] px-2.5 text-xs text-[#8a8f98] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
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
            className="h-10 w-full rounded-lg bg-[#0c0d0f] px-3 text-xs text-[#f2f3f5] placeholder:text-[#5c616b] focus:outline-none focus:ring-1 focus:ring-[#d99b43]/50"
          />
        )}

        {formError && (
          <p
            role="alert"
            className="rounded-lg bg-[#d97777]/12 px-3 py-2 text-xs text-[#e29797]"
          >
            {formError}
          </p>
        )}

        {/* Calm High-Contrast Primary CTA + Quick Rest Trigger */}
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={submitting}
            className={`flex h-11 flex-1 items-center justify-center gap-2 rounded-lg px-4 text-[13px] font-semibold transition active:scale-[0.99] disabled:opacity-50 ${
              willBreakPR
                ? 'bg-[#d99b43] text-[#0c0d0f] hover:bg-[#e3aa56]'
                : 'bg-[#f2f3f5] text-[#0c0d0f] hover:bg-white'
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
                <Check className="h-4 w-4 stroke-[2.4]" />
                <span>记下这一组</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onStartRestQuick}
            title="立即启动组间倒计时"
            aria-label="立即启动组间倒计时"
            className="flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#1c1e22] px-3.5 text-xs font-medium text-[#d4d7de] transition hover:bg-[#252830] hover:text-[#f2f3f5] active:scale-95"
          >
            <Timer className="h-4 w-4 text-[#8a8f98]" />
            <span className="hidden sm:inline">开组休</span>
          </button>
        </div>
      </form>

      {/* Compact Tabular Today Completed Sets Ledger */}
      <div className="mt-5 border-t border-white/[0.06] pt-4">
        <div className="mb-2 flex items-baseline justify-between">
          <h3 className="text-xs font-semibold text-[#d4d7de]">今日训练记录</h3>
          <span className="text-[11px] tabular-nums text-[#6c727f]">
            {todayLogs.length > 0
              ? `${todayLogs.length} 条 · 共 ${todayTotalSets} 组`
              : '等待第 1 组'}
          </span>
        </div>

        {todayLogs.length === 0 ? (
          <div className="rounded-lg bg-[#0c0d0f]/60 px-4 py-5 text-center">
            <p className="text-xs text-[#8a8f98]">今日尚未记录训练组</p>
            <p className="mt-1 text-[11px] text-[#5c616b]">
              完成后点击「记下这一组」，自动点亮健身支柱并比对 PR
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.05]">
            {todayLogs.map((log) => {
              const est1RM = calcEpley1RM(log.weight_kg, log.reps);
              const isConfirming = confirmDeleteId === log.id;
              const isDeleting = deletingId === log.id;

              return (
                <li
                  key={log.id}
                  className="group flex items-center justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="truncate text-[13px] font-medium text-[#f2f3f5]">
                        {log.exercise_name}
                      </span>
                      {log.is_pr && (
                        <span className="rounded bg-[#d99b43]/16 px-1.5 py-0.5 text-[10px] font-semibold text-[#e3b162]">
                          PR
                        </span>
                      )}
                      <span className="text-[13px] font-semibold tabular-nums text-[#d4d7de]">
                        {formatLiftDisplay(log.weight_kg, log.reps)}
                      </span>
                      {log.sets > 1 && (
                        <span className="text-xs tabular-nums text-[#8a8f98]">
                          × {log.sets}组
                        </span>
                      )}
                      {est1RM > 0 && (
                        <span className="text-[11px] tabular-nums text-[#6c727f]">
                          1RM {est1RM}kg
                        </span>
                      )}
                    </div>

                    {log.notes && (
                      <p className="mt-0.5 truncate text-[11px] text-[#6c727f]">
                        {log.notes}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[11px] tabular-nums text-[#6c727f]">
                      {formatTimeHHMM(log.created_at)}
                    </span>

                    {isConfirming ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => void handleConfirmDelete(log.id)}
                          className="inline-flex h-7 items-center rounded-md bg-[#c95656] px-2 text-[11px] font-semibold text-white transition hover:bg-[#d66565] disabled:opacity-50"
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
                          className="inline-flex h-7 items-center rounded-md bg-[#1c1e22] px-2 text-[11px] text-[#a1a6b0] hover:text-[#f2f3f5]"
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
                        className="flex h-7 w-7 items-center justify-center rounded-md text-[#5c616b] transition hover:bg-[#1c1e22] hover:text-[#e29797]"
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
      </div>
    </section>
  );
}
