'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ReceiptText,
  RefreshCw,
} from 'lucide-react';
import type {
  ApiErrorResponse,
  FitnessDaily,
  TabCommonProps,
  WorkoutSplitType,
} from '@/types/compound';
import { formatShortWeekday } from '@/components/ui-meta';
import {
  SPLIT_META,
  SPLIT_SCHEME_GROUPS,
  formatKg,
  getSplitSchemeForType,
  isWorkoutSplitType,
  lookupExerciseSpec,
  type CreateWorkoutLogExtendedResponse,
  type ExerciseSpec,
  type FitnessOverviewData,
  type SplitPresetScheme,
  type UpsertFitnessDailyExtendedResponse,
} from '@/components/fitness/fitness-meta';
import {
  RestTimerCard,
  type RestTimerTrigger,
} from '@/components/fitness/RestTimerCard';
import { LiftPRLogger } from '@/components/fitness/LiftPRLogger';
import { BodyAndSuppsCard } from '@/components/fitness/BodyAndSuppsCard';

const AUTO_REST_PREF_KEY = 'compoundos_fitness_auto_rest_v1';

export function FitnessTab({
  dashboard,
  onRefresh,
  onOpenCheckout,
  onToast,
}: TabCommonProps) {
  const [overview, setOverview] = useState<FitnessOverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [splitScheme, setSplitScheme] = useState<SplitPresetScheme>('bro4');
  const [selectedSplit, setSelectedSplit] = useState<WorkoutSplitType>('chest');
  const [savingSplit, setSavingSplit] = useState(false);
  const [savingSupps, setSavingSupps] = useState(false);
  const [savingWeight, setSavingWeight] = useState(false);

  const [autoRestAfterLog, setAutoRestAfterLog] = useState(false);
  const [restTrigger, setRestTrigger] = useState<RestTimerTrigger | null>(null);
  const [activeExerciseInfo, setActiveExerciseInfo] = useState<{
    name: string;
    spec: ExerciseSpec | null;
  }>(() => {
    const first = SPLIT_META.chest.exercises[0] ?? '平板卧推';
    return { name: first, spec: lookupExerciseSpec(first) };
  });
  const restSectionRef = useRef<HTMLDivElement | null>(null);
  const splitSyncedFromServerRef = useRef(false);

  const handleActiveExerciseChange = useCallback(
    (name: string, spec: ExerciseSpec | null) => {
      setActiveExerciseInfo((prev) =>
        prev.name === name && prev.spec?.restSeconds === spec?.restSeconds
          ? prev
          : { name, spec },
      );
    },
    [],
  );

  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        const saved = window.localStorage.getItem(AUTO_REST_PREF_KEY);
        if (saved === '1') {
          setAutoRestAfterLog(true);
        }
      } catch {
        // Ignore storage read errors
      }
    }, 0);
    return () => window.clearTimeout(id);
  }, []);

  const fetchOverview = useCallback(
    async (silent = false) => {
      if (!silent) {
        setRefreshing(true);
      }
      try {
        const res = await fetch('/api/fitness/overview', { cache: 'no-store' });
        if (res.status === 401) {
          void onRefresh();
          return;
        }
        const data = (await res.json().catch(() => null)) as
          | FitnessOverviewData
          | ApiErrorResponse
          | null;

        if (!res.ok || !data || !data.ok) {
          setError(
            data && !data.ok && data.error
              ? data.error
              : `加载健身数据失败（HTTP ${res.status}）`,
          );
          return;
        }

        setOverview(data);
        setError(null);

        if (!splitSyncedFromServerRef.current) {
          splitSyncedFromServerRef.current = true;
          const serverSplit = data.daily?.split_type;
          if (isWorkoutSplitType(serverSplit)) {
            setSelectedSplit(serverSplit);
            setSplitScheme(getSplitSchemeForType(serverSplit));
          } else if (data.today_logs.length > 0) {
            const firstLogSplit = data.today_logs[0].split_type;
            setSelectedSplit(firstLogSplit);
            setSplitScheme(getSplitSchemeForType(firstLogSplit));
          }
        }
      } catch {
        setError('无法连接到健身 API，请检查网络状态');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onRefresh],
  );

  useEffect(() => {
    let cancelled = false;

    async function initLoad() {
      try {
        const res = await fetch('/api/fitness/overview', { cache: 'no-store' });
        if (cancelled) return;
        if (res.status === 401) {
          void onRefresh();
          return;
        }
        const data = (await res.json().catch(() => null)) as
          | FitnessOverviewData
          | ApiErrorResponse
          | null;

        if (cancelled) return;

        if (!res.ok || !data || !data.ok) {
          setError(
            data && !data.ok && data.error
              ? data.error
              : `加载健身数据失败（HTTP ${res.status}）`,
          );
          return;
        }

        setOverview(data);
        setError(null);

        if (!splitSyncedFromServerRef.current) {
          splitSyncedFromServerRef.current = true;
          const serverSplit = data.daily?.split_type;
          if (isWorkoutSplitType(serverSplit)) {
            setSelectedSplit(serverSplit);
            setSplitScheme(getSplitSchemeForType(serverSplit));
          } else if (data.today_logs.length > 0) {
            const firstLogSplit = data.today_logs[0].split_type;
            setSelectedSplit(firstLogSplit);
            setSplitScheme(getSplitSchemeForType(firstLogSplit));
          }
        }
      } catch {
        if (!cancelled) {
          setError('无法连接到健身 API，请检查网络状态');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void initLoad();
    return () => {
      cancelled = true;
    };
  }, [onRefresh]);

  const handleToggleAutoRest = useCallback(() => {
    setAutoRestAfterLog((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(AUTO_REST_PREF_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage write errors
      }
      onToast(
        next ? '已开启：记完一组自动启动组间倒计时' : '已关闭记完自动计时',
      );
      return next;
    });
  }, [onToast]);

  const triggerRestTimer = useCallback((scrollIntoView = false) => {
    setRestTrigger({ id: Date.now() });
    if (scrollIntoView && restSectionRef.current) {
      restSectionRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, []);

  const handleSelectSplit = async (split: WorkoutSplitType) => {
    const previousSplit = selectedSplit;
    const previousDaily = overview?.daily ?? null;
    setSelectedSplit(split);

    setOverview((prev) => {
      if (!prev) return prev;
      const baseDaily: FitnessDaily = prev.daily ?? {
        log_date: prev.date,
        bodyweight_kg: null,
        protein_taken: false,
        creatine_taken: false,
        split_type: split,
        updated_at: new Date().toISOString(),
      };
      return {
        ...prev,
        daily: { ...baseDaily, split_type: split },
        recent_splits_7d: prev.recent_splits_7d.map((d) =>
          d.date === prev.date ? { ...d, split_type: split } : d,
        ),
      };
    });

    if (overview?.configured === false) {
      onToast(`今日分化切换为「${SPLIT_META[split].label}」`);
      return;
    }

    setSavingSplit(true);
    try {
      const res = await fetch('/api/fitness/daily', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ split_type: split }),
      });

      if (res.status === 401) {
        void onRefresh();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | UpsertFitnessDailyExtendedResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        setSelectedSplit(previousSplit);
        setOverview((prev) =>
          prev ? { ...prev, daily: previousDaily } : prev,
        );
        onToast(
          data && !data.ok && data.error
            ? `保存分化失败：${data.error}`
            : '保存今日分化失败',
        );
        return;
      }

      setOverview((prev) => (prev ? { ...prev, daily: data.daily } : prev));
      onToast(`今日分化已保存：${SPLIT_META[split].label}日`);
    } catch {
      setSelectedSplit(previousSplit);
      setOverview((prev) => (prev ? { ...prev, daily: previousDaily } : prev));
      onToast('网络异常，今日分化保存失败');
    } finally {
      setSavingSplit(false);
    }
  };

  const handleToggleSupplement = async (
    field: 'protein_taken' | 'creatine_taken',
  ) => {
    const previousDaily = overview?.daily ?? null;
    const currentVal = Boolean(previousDaily?.[field]);
    const nextVal = !currentVal;
    const label = field === 'protein_taken' ? '蛋白粉' : '肌酸';

    setOverview((prev) => {
      if (!prev) return prev;
      const baseDaily: FitnessDaily = prev.daily ?? {
        log_date: prev.date,
        bodyweight_kg: null,
        protein_taken: false,
        creatine_taken: false,
        split_type: selectedSplit,
        updated_at: new Date().toISOString(),
      };
      return {
        ...prev,
        daily: { ...baseDaily, [field]: nextVal },
      };
    });

    if (overview?.configured === false) {
      onToast(`${label}已${nextVal ? '打卡' : '取消'}`);
      return;
    }

    setSavingSupps(true);
    try {
      const res = await fetch('/api/fitness/daily', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: nextVal }),
      });

      if (res.status === 401) {
        void onRefresh();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | UpsertFitnessDailyExtendedResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        setOverview((prev) =>
          prev ? { ...prev, daily: previousDaily } : prev,
        );
        onToast(
          data && !data.ok && data.error
            ? `补剂同步失败：${data.error}`
            : '补剂状态同步失败',
        );
        return;
      }

      setOverview((prev) => (prev ? { ...prev, daily: data.daily } : prev));

      if (data.supplement_bonus_awarded && data.xp_earned) {
        onToast('蛋白粉 + 肌酸双补剂达成', data.xp_earned);
        void onRefresh();
      } else {
        onToast(`${label}${nextVal ? '打卡成功' : '已取消'}`);
      }
    } catch {
      setOverview((prev) => (prev ? { ...prev, daily: previousDaily } : prev));
      onToast('网络异常，补剂状态未能同步');
    } finally {
      setSavingSupps(false);
    }
  };

  const handleSaveBodyweight = async (kg: number) => {
    setSavingWeight(true);
    try {
      const res = await fetch('/api/fitness/daily', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bodyweight_kg: kg }),
      });

      if (res.status === 401) {
        void onRefresh();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | UpsertFitnessDailyExtendedResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error
            ? `体重保存失败：${data.error}`
            : '保存体重失败',
        );
        return;
      }

      onToast(`今日体重已记录：${formatKg(kg)} kg`);
      await fetchOverview(true);
    } catch {
      onToast('网络异常，体重保存失败');
    } finally {
      setSavingWeight(false);
    }
  };

  const handleLogSubmitted = useCallback(
    async (res: CreateWorkoutLogExtendedResponse) => {
      if (autoRestAfterLog) {
        triggerRestTimer(false);
      }
      if (res.grand_slam_triggered) {
        onToast('四大支柱全满贯达成，额外 +50 XP');
      }
      await Promise.all([fetchOverview(true), Promise.resolve(onRefresh())]);
    },
    [autoRestAfterLog, fetchOverview, onRefresh, onToast, triggerRestTimer],
  );

  const handleDeleteLog = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(
          `/api/fitness/log?id=${encodeURIComponent(id)}`,
          { method: 'DELETE' },
        );

        if (res.status === 401) {
          void onRefresh();
          return;
        }

        const data = (await res.json().catch(() => null)) as
          | { ok: true; id: string }
          | ApiErrorResponse
          | null;

        if (!res.ok || !data || !data.ok) {
          onToast(
            data && !data.ok && data.error
              ? `删除失败：${data.error}`
              : '删除训练记录失败',
          );
          return;
        }

        onToast('已删除该条训练记录');
        await Promise.all([fetchOverview(true), Promise.resolve(onRefresh())]);
      } catch {
        onToast('网络异常，删除失败');
      }
    },
    [fetchOverview, onRefresh, onToast],
  );

  const fitnessProgress = dashboard?.pillars.fitness;
  const todayLogs = overview?.today_logs ?? [];
  const todayTotalSets = todayLogs.reduce((sum, l) => sum + (l.sets || 1), 0);
  const isFitnessLit =
    Boolean(fitnessProgress?.completed) || todayLogs.length > 0;
  const activeSchemeSplits = SPLIT_SCHEME_GROUPS[splitScheme];
  const todayPrCount = todayLogs.filter((l) => l.is_pr).length;

  const todaySetsBySplit: Partial<Record<WorkoutSplitType, number>> = {};
  for (const log of todayLogs) {
    todaySetsBySplit[log.split_type] =
      (todaySetsBySplit[log.split_type] ?? 0) + (log.sets || 1);
  }

  return (
    <div className="min-w-0 space-y-5">
      {/* ================================================================== */}
      {/* OPEN EDITORIAL HEADER: Split Selector + Compact 7-Day Rotation     */}
      {/* ================================================================== */}
      <section
        aria-label="今日训练分化选择"
        className="border-b border-white/[0.08] pb-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#34d399]" />
              <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[#f2f3f5]">
                体能健身
              </h1>
              {isFitnessLit ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#34d399]">
                  <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                  {todayTotalSets > 0 ? `${todayTotalSets} 组 · 已达标` : '今日已完成'}
                </span>
              ) : (
                <span className="text-xs text-[#9aa0ad]">记 1 组即达标</span>
              )}
              {todayPrCount > 0 && (
                <span className="rounded border border-[#d99b43]/35 bg-[#d99b43]/14 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#f7dca8]">
                  {todayPrCount} PR
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Scheme Switch */}
            <div className="inline-flex rounded-lg border border-white/[0.08] bg-white/[0.03] p-0.5">
              <button
                type="button"
                onClick={() => setSplitScheme('bro4')}
                className={`h-10 rounded-md px-3 text-xs font-medium transition sm:h-8 sm:px-2.5 ${
                  splitScheme === 'bro4'
                    ? 'bg-white/[0.1] text-[#f2f3f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                    : 'text-[#8e95a2] hover:text-[#f2f3f5]'
                }`}
              >
                四分化
              </button>
              <button
                type="button"
                onClick={() => setSplitScheme('ppl')}
                className={`h-10 rounded-md px-3 text-xs font-medium transition sm:h-8 sm:px-2.5 ${
                  splitScheme === 'ppl'
                    ? 'bg-white/[0.1] text-[#f2f3f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                    : 'text-[#8e95a2] hover:text-[#f2f3f5]'
                }`}
              >
                推拉腿
              </button>
            </div>

            <button
              type="button"
              onClick={() => onOpenCheckout('fitness')}
              title="10 秒健身快记（直接记入战利品流水）"
              className="btn-secondary inline-flex h-10 items-center justify-center gap-1.5 px-3 text-xs font-medium transition active:scale-[0.98] sm:h-8"
            >
              <ReceiptText className="h-3.5 w-3.5 text-[#9aa0ad]" />
              <span>快记</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void fetchOverview(false);
                void onRefresh();
              }}
              disabled={refreshing}
              title="刷新健身数据"
              className="btn-tertiary inline-flex h-10 items-center justify-center gap-1.5 px-2.5 text-xs font-medium transition active:scale-[0.98] disabled:opacity-50 sm:h-8"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
              />
              <span>刷新</span>
            </button>
          </div>
        </div>

        {/* Unified 4-Split Segmented Bar */}
        <div className="surface-glass mt-4 grid grid-cols-4 gap-1.5 rounded-xl p-1.5">
          {activeSchemeSplits.map((splitKey) => {
            const meta = SPLIT_META[splitKey];
            const isSelected = selectedSplit === splitKey;
            const splitSetsToday = todaySetsBySplit[splitKey] ?? 0;
            return (
              <button
                key={splitKey}
                type="button"
                disabled={savingSplit}
                onClick={() => void handleSelectSplit(splitKey)}
                aria-pressed={isSelected}
                className={`flex min-h-[48px] flex-col items-center justify-center rounded-lg px-2 py-1.5 transition active:scale-[0.98] ${
                  isSelected
                    ? 'border border-white/[0.16] bg-white/[0.08] text-[#f2f3f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]'
                    : 'border border-transparent text-[#9aa0ad] hover:bg-white/[0.04] hover:text-[#f2f3f5]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold tracking-tight">
                  <span>{meta.label}</span>
                  {splitSetsToday > 0 && (
                    <span className="rounded bg-[#34d399]/16 px-1 py-0.5 font-mono text-[10px] font-medium leading-none tabular-nums text-[#34d399]">
                      {splitSetsToday}组
                    </span>
                  )}
                </span>
                <span
                  className={`mt-0.5 hidden truncate text-[11px] sm:block ${
                    isSelected ? 'text-[#bcc2ce]' : 'text-[#8e95a2]'
                  }`}
                >
                  {meta.exercises[0]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Compact Inline 7-Day Split Rotation Strip (consistent total sets) */}
        {overview && overview.recent_splits_7d.length > 0 && (
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between text-[11px]">
              <span className="text-[#9aa0ad]">近 7 天分化轮换</span>
              <span className="text-[#8e95a2]">按实际总组数统计 · 避免连练同肌群</span>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {overview.recent_splits_7d.map((day) => {
                const isToday = day.date === overview.date;
                const daySets =
                  day.sets_count ?? (isToday ? todayTotalSets : day.logs_count);
                const splitLabel = day.split_type
                  ? SPLIT_META[day.split_type].shortLabel
                  : '休';
                const hasSplit = Boolean(day.split_type);
                const hasWork = daySets > 0;

                return (
                  <div
                    key={day.date}
                    title={`${day.date} · ${
                      day.split_type
                        ? `${SPLIT_META[day.split_type].label}日（共 ${daySets} 组）`
                        : hasWork
                          ? `已练 ${daySets} 组`
                          : '休息日'
                    }`}
                    className={`relative flex flex-col items-center justify-center rounded-lg py-2 text-center ${
                      isToday
                        ? 'border border-[#d99b43]/40 bg-[#d99b43]/10'
                        : hasWork
                          ? 'border border-white/[0.08] bg-white/[0.03]'
                          : 'border border-white/[0.05] bg-white/[0.015]'
                    }`}
                  >
                    <span className="text-[10px] text-[#8e95a2]">
                      {isToday ? '今' : formatShortWeekday(day.date)}
                    </span>
                    <span
                      className={`mt-0.5 text-xs font-semibold ${
                        hasSplit || hasWork
                          ? isToday
                            ? 'text-[#f2f3f5]'
                            : 'text-[#d4d8e1]'
                          : 'text-[#8e95a2]'
                      }`}
                    >
                      {splitLabel}
                    </span>
                    <span
                      className={`mt-0.5 font-mono text-[10px] leading-none tabular-nums ${
                        hasWork
                          ? isToday
                            ? 'text-[#e5b15c]'
                            : 'text-[#9aa0ad]'
                          : 'text-[#8e95a2]/60'
                      }`}
                    >
                      {hasWork ? `${daySets}组` : '—'}
                    </span>
                    {day.has_pr && (
                      <span
                        aria-label="当日破 PR"
                        title="当日破 PR"
                        className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#e5b15c]"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Warning / Error Banners */}
      {overview?.warning && (
        <div className="flex items-center gap-2 rounded-xl border border-[#d99b43]/30 bg-[#d99b43]/10 px-4 py-3 text-xs text-[#f7dca8]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#e5b15c]" />
          <span>{overview.warning}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#f87171]/25 bg-[#f87171]/10 px-4 py-3 text-xs text-[#fca5a5]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchOverview(false)}
            className="h-8 shrink-0 rounded-lg bg-[#f87171]/20 px-3 font-medium text-white"
          >
            重试
          </button>
        </div>
      )}

      {/* Main Balanced 2-Column Studio:
          Mobile (<lg): LiftPRLogger renders FIRST above the fold.
          Desktop (lg+): Sticky Left Column (RestTimer + BodyAndSupps) glides cleanly next to tall Right Lift/Log column. */}
      {loading && !overview ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          <div ref={restSectionRef} className="lg:col-span-5 lg:sticky lg:top-6">
            <RestTimerCard
              externalTrigger={restTrigger}
              autoRestAfterLog={autoRestAfterLog}
              onToggleAutoRest={handleToggleAutoRest}
              onRestFinished={() => onToast('组间休息结束，准备下一组')}
            />
          </div>
          <div className="space-y-4 lg:col-span-7">
            <div className="h-72 animate-pulse rounded-2xl bg-white/[0.04]" />
            <div className="h-44 animate-pulse rounded-2xl bg-white/[0.03]" />
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-6 lg:grid lg:grid-cols-12 lg:items-start">
          {/* Right Column on Desktop / First on Mobile */}
          <div className="order-1 lg:order-2 lg:col-span-7">
            <LiftPRLogger
              selectedSplit={selectedSplit}
              todayLogs={todayLogs}
              recentLogs={overview?.recent_logs ?? []}
              exerciseHistoryMap={overview?.exerciseHistoryMap ?? {}}
              autoRestAfterLog={autoRestAfterLog}
              onActiveExerciseChange={handleActiveExerciseChange}
              onLogSubmitted={handleLogSubmitted}
              onDeleteLog={handleDeleteLog}
              onToast={onToast}
            />
          </div>

          {/* Left Sticky Column on Desktop (RestTimer + BodyAndSupps) */}
          <div className="order-2 space-y-5 lg:order-1 lg:col-span-5 lg:sticky lg:top-6">
            <div ref={restSectionRef}>
              <RestTimerCard
                externalTrigger={restTrigger}
                recommendedSeconds={activeExerciseInfo.spec?.restSeconds ?? null}
                recommendedExerciseName={activeExerciseInfo.spec?.name ?? null}
                autoRestAfterLog={autoRestAfterLog}
                onToggleAutoRest={handleToggleAutoRest}
                onRestFinished={() => onToast('组间休息结束，准备下一组')}
              />
            </div>

            <BodyAndSuppsCard
              daily={overview?.daily ?? null}
              bodyweightTrend30d={overview?.bodyweight_trend_30d ?? []}
              latestBodyweightKg={overview?.latest_bodyweight_kg ?? null}
              bodyweightDelta30d={overview?.bodyweight_delta_30d ?? null}
              savingSupps={savingSupps}
              savingWeight={savingWeight}
              onToggleSupplement={handleToggleSupplement}
              onSaveBodyweight={handleSaveBodyweight}
            />
          </div>
        </div>
      )}
    </div>
  );
}
