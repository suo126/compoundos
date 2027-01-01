'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Pause, Play, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { CreateWorkoutLogRequest, WorkoutSplitType } from '@/types/compound';
import { lookupExerciseSpec, type FitnessOverviewData } from '@/lib/fitness-meta';
import { SPLIT_META, SPLIT_SCHEME_GROUPS, isWorkoutSplitType } from '@/lib/fitness-split-meta';
import { enqueueOfflineWrite, flushOfflineOutbox } from '@/lib/offline-outbox';
import { saveLocalWorkbenchPreferences, useWorkbenchPreferences } from '@/lib/preferences';
import { startGlobalRestTimer, useGlobalRestTimer } from '@/lib/rest-timer-store';
import {
  DEMO_MODE,
  deleteWorkoutSet,
  fetchFitnessOverview,
  logWorkoutSet,
  newIdempotencyKey,
} from '@/lib/v2/client';
import {
  createPendingWorkoutLog,
  groupTodayLogsByExercise,
  mergeTodayLogs,
  readPendingWorkoutEntries,
  removePendingWorkoutEntry,
  writePendingWorkoutEntries,
  type PendingWorkoutEntry,
} from '@/lib/v2/fitness-pending';
import { V24_ASSETS } from '@/lib/v2/v24';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import { useV2 } from './context';
import { formatRest } from './RestMiniBar';
import { BodyPrSection } from './fitness/BodyPrSection';
import { SoftCapsule } from './SoftCapsule';
import { HeroBanner } from './V2Media';
import { Button, Chip, IconButton, SectionLabel, cx } from './ui';

type FitnessSectionId = 'log' | 'body';

const FITNESS_SECTIONS: ReadonlyArray<{ id: FitnessSectionId; label: string }> = [
  { id: 'log', label: '记录' },
  { id: 'body', label: '身体与PR' },
];

function isFitnessSection(val: string | null): val is FitnessSectionId {
  return val === 'log' || val === 'body';
}

const SPLIT_ORDER: WorkoutSplitType[] = ['chest', 'back', 'legs', 'shoulders_arms', 'push', 'pull', 'full'];
const REST_PRESETS = [60, 90, 120, 180] as const;

function fmtKg(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
}

export function FitnessView() {
  const { toast, targetSection, clearTargetSection } = useV2();
  const prefs = useWorkbenchPreferences();
  const [section, setSection] = useState<FitnessSectionId>(() =>
    isFitnessSection(targetSection) ? targetSection : 'log',
  );
  const [overview, setOverview] = useState<FitnessOverviewData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [split, setSplit] = useState<WorkoutSplitType | null>(null);
  const [exercise, setExercise] = useState<string | null>(null);
  const [customName, setCustomName] = useState('');
  const [weight, setWeight] = useState(20);
  const [reps, setReps] = useState(8);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pendingEntries, setPendingEntries] = useState<PendingWorkoutEntry[]>([]);
  const [retryingSync, setRetryingSync] = useState(false);
  const logLock = useSubmitLock();
  const syncLock = useSubmitLock();
  const pendingRef = useRef<PendingWorkoutEntry[]>([]);

  useEffect(() => {
    pendingRef.current = pendingEntries;
  }, [pendingEntries]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      const stored = readPendingWorkoutEntries();
      if (stored.length > 0) setPendingEntries(stored);
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!targetSection) return;
    if (isFitnessSection(targetSection)) {
      const next = targetSection;
      const t = window.setTimeout(() => {
        setSection(next);
        clearTargetSection();
      }, 0);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [targetSection, clearTargetSection]);

  function selectSection(next: FitnessSectionId) {
    setSection(next);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', 'fitness');
      if (next === 'log') url.searchParams.delete('section');
      else url.searchParams.set('section', next);
      try {
        window.history.replaceState({ tab: 'fitness', section: next }, '', `${url.pathname}${url.search}`);
      } catch {
        // ignore
      }
    }
  }

  const load = useCallback(async () => {
    const res = await fetchFitnessOverview();
    if (res.ok) {
      setOverview(res.data);
      setLoadError(null);
    } else if (res.status !== 401) {
      setLoadError(res.error);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const todayLogs = useMemo(() => overview?.today_logs ?? [], [overview?.today_logs]);

  const serverSplit: WorkoutSplitType | null = useMemo(() => {
    if (!overview) return null;
    if (isWorkoutSplitType(overview.daily?.split_type)) return overview.daily.split_type;
    return todayLogs[0]?.split_type ?? null;
  }, [overview, todayLogs]);

  const activeSplit: WorkoutSplitType =
    split ?? serverSplit ?? SPLIT_SCHEME_GROUPS[prefs.fitness_default_scheme][0] ?? 'chest';

  const exercises = useMemo(() => {
    const base = [...SPLIT_META[activeSplit].exercises];
    const usedToday = todayLogs.filter((l) => l.split_type === activeSplit).map((l) => l.exercise_name);
    return Array.from(new Set([...usedToday, ...base])).slice(0, 10);
  }, [activeSplit, todayLogs]);

  const activeExercise = exercise ?? todayLogs[0]?.exercise_name ?? exercises[0] ?? '平板卧推';
  const history = overview?.exerciseHistoryMap?.[activeExercise] ?? null;
  const spec = useMemo(() => lookupExerciseSpec(activeExercise), [activeExercise]);

  // 切换动作时，用上次的重量次数作为起点
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (history) {
        setWeight(history.last.weight_kg);
        setReps(history.last.reps);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [activeExercise, history]);

  const pendingLogs = useMemo(() => pendingEntries.map((e) => e.log), [pendingEntries]);
  const pendingIdSet = useMemo(() => new Set(pendingEntries.map((e) => e.log.id)), [pendingEntries]);
  const mergedTodayLogs = useMemo(
    () => mergeTodayLogs(todayLogs, pendingLogs),
    [todayLogs, pendingLogs],
  );
  const grouped = useMemo(() => groupTodayLogsByExercise(mergedTodayLogs), [mergedTodayLogs]);
  const totalSets = mergedTodayLogs.reduce((s, l) => s + (l.sets || 1), 0);

  const retryPendingSync = useCallback(async () => {
    if (!syncLock.tryLock()) return;
    const current = pendingRef.current;
    if (current.length === 0) {
      syncLock.release();
      return;
    }
    setRetryingSync(true);
    try {
      if (DEMO_MODE) {
        const succeededIds = new Set<string>();
        for (const entry of current) {
          const res = await logWorkoutSet(entry.input);
          if (res.ok) succeededIds.add(entry.log.id);
        }
        if (succeededIds.size > 0) {
          const remaining = pendingRef.current.filter((e) => !succeededIds.has(e.log.id));
          setPendingEntries(remaining);
          writePendingWorkoutEntries(remaining);
          void load();
          toast('已同步到云端', 'success');
        }
        return;
      }

      const summary = await flushOfflineOutbox();
      if (summary.replayed > 0 || (summary.failed === 0 && current.length > 0)) {
        setPendingEntries([]);
        writePendingWorkoutEntries([]);
        void load();
        toast('已同步到云端', 'success');
      }
    } finally {
      setRetryingSync(false);
      syncLock.release();
    }
  }, [load, syncLock, toast]);

  useEffect(() => {
    const onOnline = () => {
      if (pendingRef.current.length > 0) {
        void retryPendingSync();
      }
    };
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('online', onOnline);
    };
  }, [retryPendingSync]);

  async function logSet() {
    if (saving || !logLock.tryLock()) return;
    setSaving(true);
    const input: CreateWorkoutLogRequest = {
      split_type: activeSplit,
      exercise_name: activeExercise,
      weight_kg: weight,
      reps,
      sets: 1,
    };
    const idem = newIdempotencyKey();
    try {
      const res = await logWorkoutSet(input);
      if (!res.ok) {
        if (res.code === 'NETWORK' || res.status === 0) {
          const localLog = createPendingWorkoutLog(input, {
            today: overview?.date ?? new Date().toISOString().slice(0, 10),
          });
          const nextEntries: PendingWorkoutEntry[] = [
            ...pendingRef.current,
            { log: localLog, input, idempotencyKey: idem },
          ];
          setPendingEntries(nextEntries);
          writePendingWorkoutEntries(nextEntries);
          await enqueueOfflineWrite({
            url: '/api/fitness/log',
            method: 'POST',
            body: input as unknown as Record<string, unknown>,
            idempotencyKey: idem,
            label: `记一组：${activeExercise} ${fmtKg(weight)}kg×${reps}`,
          });
          if (prefs.fitness_auto_rest) {
            startGlobalRestTimer(spec?.restSeconds ?? undefined, {
              keepAsPreset: false,
              exerciseName: activeExercise,
            });
          }
          return;
        }
        toast(`没记上：${res.error}`, 'error');
        return;
      }
      const setNo = (grouped.find(([n]) => n === activeExercise)?.[1].length ?? 0) + 1;
      toast(res.data.is_pr ? `新纪录！${activeExercise} ${fmtKg(weight)}kg × ${reps}` : `第 ${setNo} 组记下了`, 'success');
      if (prefs.fitness_auto_rest) {
        startGlobalRestTimer(spec?.restSeconds ?? undefined, { keepAsPreset: false, exerciseName: activeExercise });
      }
      void load();
    } finally {
      setSaving(false);
      logLock.release();
    }
  }

  async function removeSet(id: string) {
    if (pendingIdSet.has(id)) {
      const nextEntries = removePendingWorkoutEntry(pendingRef.current, id);
      setPendingEntries(nextEntries);
      writePendingWorkoutEntries(nextEntries);
      return;
    }
    setDeletingId(id);
    const res = await deleteWorkoutSet(id);
    setDeletingId(null);
    if (!res.ok) {
      toast(`删除失败：${res.error}`, 'error');
      return;
    }
    void load();
  }

  const restPanel = (
    <RestTimerPanel
      autoRest={prefs.fitness_auto_rest}
      onToggleAuto={() => saveLocalWorkbenchPreferences({ fitness_auto_rest: !prefs.fitness_auto_rest })}
      recommended={spec?.restSeconds ?? null}
      exerciseName={activeExercise}
    />
  );

  return (
    <div className="pt-2">
      <div
        role="tablist"
        aria-label="健身分区"
        className="v2-scroll-x -mx-4 mb-6 flex gap-2 border-b border-v2-line px-4 pb-3.5 sm:mx-0 sm:px-0"
      >
        {FITNESS_SECTIONS.map((item) => {
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectSection(item.id)}
              className={cx(
                'v2-tactile-btn inline-flex h-11 shrink-0 items-center rounded-full px-4 text-[14px] font-medium',
                active
                  ? 'bg-v2-accent text-v2-on-accent shadow-[var(--v2-shadow-subtle)]'
                  : 'bg-v2-well text-v2-ink-2 hover:text-v2-ink',
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <HeroBanner src={V24_ASSETS.heroFitness} className="mb-6" />

      <div key={section} className="v2-spring-in">
      {section === 'body' ? (
        <BodyPrSection overview={overview} loadError={loadError} onRefresh={load} toast={toast} />
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12">
      <div className="min-w-0">
        <section aria-label="记一组" className="rounded-[24px] bg-v2-surface p-4 shadow-[var(--v2-shadow-card)] sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate text-[22px] font-semibold tracking-[-0.01em] text-v2-ink">{activeExercise}</h2>
              <p className="mt-1 text-[14px] text-v2-ink-2">
                {history ? (
                  <>
                    上次 <span className="v2-num">{fmtKg(history.last.weight_kg)}kg × {history.last.reps}</span>
                    <span aria-hidden="true" className="mx-2 text-v2-ink-3">|</span>
                    最佳 <span className="v2-num">{fmtKg(history.best_pr.weight_kg)}kg × {history.best_pr.reps}</span>
                  </>
                ) : (
                  '第一次练这个动作'
                )}
              </p>
              {spec && (
                <p className="mt-0.5 text-[13px] text-v2-ink-3">
                  建议 {spec.repRange} 次 · 休息 {spec.restSeconds}s
                </p>
              )}
            </div>
            <Button
              size="md"
              variant="secondary"
              className="shrink-0 lg:hidden"
              aria-expanded={pickerOpen}
              onClick={() => setPickerOpen((v) => !v)}
            >
              {pickerOpen ? '收起' : '换动作'}
            </Button>
          </div>

          <div className={cx('mt-5', pickerOpen ? 'block' : 'hidden', 'lg:block')}>
            <div className="v2-scroll-x -mx-4 flex gap-2 px-4 sm:mx-0 sm:flex-wrap sm:px-0">
              {SPLIT_ORDER.map((s) => (
                <Chip
                  key={s}
                  selected={activeSplit === s}
                  onClick={() => {
                    setSplit(s);
                    setExercise(null);
                  }}
                >
                  {SPLIT_META[s].label}
                </Chip>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {exercises.map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={activeExercise === name}
                  onClick={() => {
                    setExercise(name);
                    setPickerOpen(false);
                  }}
                  className={cx(
                    'h-11 rounded-full px-4 text-[14px] font-medium transition-colors',
                    activeExercise === name
                      ? 'bg-v2-terra-soft text-v2-accent-ink'
                      : 'bg-v2-well text-v2-ink-2 hover:text-v2-ink',
                  )}
                >
                  {name}
                </button>
              ))}
            </div>
            <form
              className="mt-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const n = customName.trim();
                if (!n) return;
                setExercise(n);
                setCustomName('');
                setPickerOpen(false);
              }}
            >
              <input
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="其他动作"
                aria-label="其他动作名称"
                maxLength={80}
                className="h-11 min-w-0 flex-1 rounded-full border border-dashed border-v2-line bg-v2-well px-4 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-terra"
              />
              {customName.trim() && (
                <Button size="md" variant="secondary" type="submit">
                  用这个
                </Button>
              )}
            </form>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3">
            <Stepper label="重量" unit="kg" value={weight} step={2.5} min={0} max={1000} onChange={setWeight} format={fmtKg} />
            <Stepper label="次数" unit="次" value={reps} step={1} min={1} max={500} onChange={setReps} format={String} />
          </div>

          <Button size="lg" block className="mt-4" loading={saving} onClick={() => void logSet()}>
            记一组
          </Button>
        </section>

        <div className="mt-8 lg:hidden">{restPanel}</div>

        <section aria-label="今天的训练" className="mt-10">
          <SectionLabel>
            今天 · <span className="v2-num">{totalSets}</span> 组
          </SectionLabel>
          {loadError && (
            <SoftCapsule className="mt-3" actionLabel="重试" onAction={() => void load()}>
              健身数据没加载出来：{loadError}
            </SoftCapsule>
          )}
          {pendingEntries.length > 0 && (
            <SoftCapsule
              className="mt-3"
              actionLabel="重试"
              actionLoading={retryingSync}
              onAction={() => void retryPendingSync()}
            >
              已存本机，联网后自动同步
            </SoftCapsule>
          )}
          {overview === null && !loadError && grouped.length === 0 ? (
            <div aria-hidden className="mt-3 space-y-2.5">
              <div className="v2-skeleton h-16 w-full" />
              <div className="v2-skeleton h-16 w-full" />
            </div>
          ) : overview === null && loadError && grouped.length === 0 ? null : grouped.length === 0 ? (
            <p className="mt-3 text-[14px] text-v2-ink-3">还没记录。练完一组点上面的按钮。</p>
          ) : (
            <ul className="mt-2 divide-y divide-v2-line border-t border-v2-line">
              {grouped.map(([name, logs]) => (
                <li key={name} className="py-3">
                  <div className="text-[15px] font-medium text-v2-ink">{name}</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {logs.map((l, i) => {
                      const isPending = pendingIdSet.has(l.id);
                      return (
                        <span
                          key={l.id}
                          className={cx(
                            'v2-num inline-flex h-11 items-center gap-1.5 rounded-full pl-3.5 pr-0.5 text-[13px]',
                            l.is_pr
                              ? 'bg-v2-forest-soft font-medium text-v2-forest'
                              : isPending
                                ? 'bg-v2-well text-v2-ink-2'
                                : 'bg-v2-forest-soft text-v2-forest',
                          )}
                        >
                          <span className="opacity-70">{i + 1}</span>
                          {fmtKg(l.weight_kg)}×{l.reps}
                          {l.is_pr && (
                            <span className="rounded-full bg-v2-forest px-1.5 py-0.5 text-[10px] font-semibold leading-none text-v2-on-forest">
                              PR
                            </span>
                          )}
                          {isPending && <span className="text-[11px] font-medium text-v2-ink-3">待同步</span>}
                          <button
                            type="button"
                            aria-label={`删除 ${name} 第 ${i + 1} 组`}
                            disabled={deletingId === l.id}
                            onClick={() => void removeSet(l.id)}
                            className={cx(
                              'flex h-11 w-11 items-center justify-center rounded-full transition-colors',
                              isPending
                                ? 'text-v2-ink-3 hover:bg-v2-line hover:text-v2-ink'
                                : 'text-v2-forest hover:bg-v2-surface/60',
                            )}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="hidden lg:block">
        <div className="sticky top-10">{restPanel}</div>
      </div>
        </div>
      )}
      </div>
    </div>
  );
}

function Stepper({
  label,
  unit,
  value,
  step,
  min,
  max,
  onChange,
  format,
}: {
  label: string;
  unit: string;
  value: number;
  step: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  format: (n: number) => string;
}) {
  const clamp = (v: number) => Math.max(min, Math.min(max, Math.round(v * 100) / 100));
  const shown = format(value);
  const valueSize = shown.length >= 5 ? '!text-[17px]' : shown.length === 4 ? '!text-[21px]' : '!text-[26px]';
  return (
    <div className="rounded-[18px] bg-v2-well p-2">
      <div className="px-2 pt-1 text-[12px] text-v2-ink-3">
        {label}（{unit}）
      </div>
      <div className="flex items-center justify-between">
        <IconButton label={`${label}减少`} onClick={() => onChange(clamp(value - step))}>
          <Minus className="h-5 w-5" />
        </IconButton>
        <input
          type="number"
          inputMode="decimal"
          value={format(value)}
          onChange={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n)) onChange(clamp(n));
          }}
          aria-label={label}
          className={cx('v2-num h-11 w-full min-w-11 bg-transparent text-center font-semibold text-v2-ink outline-none', valueSize)}
        />
        <IconButton label={`${label}增加`} onClick={() => onChange(clamp(value + step))}>
          <Plus className="h-5 w-5" />
        </IconButton>
      </div>
    </div>
  );
}

function RestTimerPanel({
  autoRest,
  onToggleAuto,
  recommended,
  exerciseName,
}: {
  autoRest: boolean;
  onToggleAuto: () => void;
  recommended: number | null;
  exerciseName: string;
}) {
  const rest = useGlobalRestTimer();
  const { state } = rest;
  const running = state.status === 'running';
  const paused = state.status === 'paused';
  const done = state.status === 'done';
  const total = Math.max(1, state.totalSeconds * 1000);
  const progress = state.status === 'idle' ? 0 : Math.min(1, 1 - state.remainingMs / total);
  const display = state.status === 'idle' ? state.presetSeconds * 1000 : state.remainingMs;

  return (
    <section aria-label="组间休息" className="rounded-[24px] bg-v2-surface p-5 shadow-[var(--v2-shadow-card)]">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-v2-ink">组间休息</h2>
        <label className="flex min-h-[44px] cursor-pointer items-center gap-2 text-[13px] text-v2-ink-2">
          记完自动开始
          <button
            type="button"
            role="switch"
            aria-checked={autoRest}
            aria-label="记完一组自动开始休息"
            onClick={onToggleAuto}
            className="inline-flex h-11 w-12 shrink-0 items-center justify-center rounded-full"
          >
            <span
              className={cx(
                'relative block h-6 w-10 rounded-full transition-colors',
                autoRest ? 'bg-v2-terra' : 'bg-v2-well',
              )}
            >
              <span
                className={cx(
                  'absolute top-0.5 h-5 w-5 rounded-full bg-v2-surface shadow transition-[left] duration-200',
                  autoRest ? 'left-[18px]' : 'left-0.5',
                )}
              />
            </span>
          </button>
        </label>
      </div>

      <div className="mt-4 flex items-end justify-between gap-3">
        <div
          aria-live="off"
          className={cx(
            'v2-num text-[56px] font-semibold leading-none tracking-[-0.03em]',
            done ? 'text-v2-forest' : running ? 'text-v2-terra' : 'text-v2-ink',
          )}
        >
          {done ? '0:00' : formatRest(display)}
        </div>
        <p className="pb-1 text-right text-[13px] text-v2-ink-3">
          {done ? '该下一组了' : running ? (state.exerciseName ?? '休息中') : paused ? '已暂停' : recommended && recommended !== state.presetSeconds ? `本动作建议 ${recommended}s` : '准备好了'}
        </p>
      </div>
      <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-v2-well" aria-hidden>
        <div
          className={cx('v2-bar-elastic h-full rounded-full', done ? 'bg-v2-forest' : 'bg-v2-terra')}
          style={{ width: `${progress * 100}%` }}
        />
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {REST_PRESETS.map((s) => (
          <Chip key={s} selected={state.presetSeconds === s && !running} onClick={() => rest.selectPreset(s)} className="v2-num">
            {s}s
          </Chip>
        ))}
      </div>

      <div className="mt-4 flex items-center gap-2">
        <Button variant="secondary" size="lg" className="w-14 shrink-0 px-0" aria-label="减 15 秒" onClick={() => rest.adjustSeconds(-15)}>
          −15
        </Button>
        {running || paused ? (
          <Button size="lg" block icon={running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />} onClick={rest.togglePauseResume}>
            {running ? '暂停' : '继续'}
          </Button>
        ) : (
          <Button
            size="lg"
            block
            icon={<Play className="h-4 w-4" />}
            onClick={() =>
              startGlobalRestTimer(undefined, { keepAsPreset: false, exerciseName })
            }
          >
            {done ? '再休息一轮' : '开始休息'}
          </Button>
        )}
        <Button variant="secondary" size="lg" className="w-14 shrink-0 px-0" aria-label="加 15 秒" onClick={() => rest.adjustSeconds(15)}>
          +15
        </Button>
        {state.status !== 'idle' && (
          <IconButton label="重置休息" onClick={rest.reset}>
            <RotateCcw className="h-4 w-4" />
          </IconButton>
        )}
      </div>
    </section>
  );
}
