'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Dumbbell,
  Flame,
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
  type CreateWorkoutLogExtendedResponse,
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
  const restSectionRef = useRef<HTMLDivElement | null>(null);
  const splitSyncedFromServerRef = useRef(false);

  // Hydrate auto-rest preference from localStorage (async tick avoids SSR mismatch & cascading renders)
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

        // Align initial split selection with today's saved split_type on first load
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

  // 1) One-tap Split Selection -> auto-save via PATCH /api/fitness/daily
  const handleSelectSplit = async (split: WorkoutSplitType) => {
    const previousSplit = selectedSplit;
    const previousDaily = overview?.daily ?? null;
    setSelectedSplit(split);

    // Optimistic update on local overview daily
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

  // 2) Toggle Protein / Creatine -> instant PATCH /api/fitness/daily (+10 XP first time both done)
  const handleToggleSupplement = async (
    field: 'protein_taken' | 'creatine_taken',
  ) => {
    const previousDaily = overview?.daily ?? null;
    const currentVal = Boolean(previousDaily?.[field]);
    const nextVal = !currentVal;
    const label = field === 'protein_taken' ? '蛋白粉' : '肌酸';

    // Optimistic update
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
        onToast('蛋白粉 + 肌酸双补剂达成！', data.xp_earned);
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

  // 3) Save Today's Bodyweight -> PATCH /api/fitness/daily + refresh 30d sparkline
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

  // 4) Lift Logged -> refresh overview + refresh global dashboard + optional auto rest timer
  const handleLogSubmitted = useCallback(
    async (res: CreateWorkoutLogExtendedResponse) => {
      if (autoRestAfterLog) {
        triggerRestTimer(false);
      }
      if (res.grand_slam_triggered) {
        onToast('👑 四大支柱全满贯达成！额外 +50 XP');
      }
      await Promise.all([fetchOverview(true), Promise.resolve(onRefresh())]);
    },
    [autoRestAfterLog, fetchOverview, onRefresh, onToast, triggerRestTimer],
  );

  // 5) Delete mislogged workout set -> DELETE /api/fitness/log?id=...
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
        await fetchOverview(true);
      } catch {
        onToast('网络异常，删除失败');
      }
    },
    [fetchOverview, onRefresh, onToast],
  );

  const fitnessProgress = dashboard?.pillars.fitness;
  const isFitnessLit =
    Boolean(fitnessProgress?.completed) || (overview?.today_logs.length ?? 0) > 0;
  const activeSchemeSplits = SPLIT_SCHEME_GROUPS[splitScheme];
  const todayLogs = overview?.today_logs ?? [];
  const todayPrCount = todayLogs.filter((l) => l.is_pr).length;

  return (
    <div className="space-y-4">
      {/* ================================================================== */}
      {/* TOP BAR: One-Tap Today Split Selector + 7-Day Split History Strip  */}
      {/* ================================================================== */}
      <section
        aria-label="今日训练分化选择"
        className="surface-card rounded-2xl border border-emerald-500/25 p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-400">
              <Dumbbell className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-zinc-100">
                  健身房实战台
                </h1>
                {isFitnessLit ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    今日支柱已亮
                  </span>
                ) : (
                  <span className="rounded-full border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                    记 1 组即点亮
                  </span>
                )}
                {todayPrCount > 0 && (
                  <span className="inline-flex items-center gap-0.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                    <Flame className="h-3 w-3" />
                    {todayPrCount} PR
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-400">
                点选今日分化 · 下方王牌动作自动切换
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Scheme Switch: 胸/背/腿/肩臂 vs 推/拉/腿/全身 */}
            <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-950/90 p-1">
              <button
                type="button"
                onClick={() => setSplitScheme('bro4')}
                className={`min-h-[36px] rounded-lg px-2.5 text-xs font-semibold transition ${
                  splitScheme === 'bro4'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                四分化
              </button>
              <button
                type="button"
                onClick={() => setSplitScheme('ppl')}
                className={`min-h-[36px] rounded-lg px-2.5 text-xs font-semibold transition ${
                  splitScheme === 'ppl'
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                推拉腿
              </button>
            </div>

            <button
              type="button"
              onClick={() => onOpenCheckout('fitness')}
              title="10 秒健身快记"
              aria-label="10 秒健身快记"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 text-zinc-400 transition hover:border-emerald-500/40 hover:text-emerald-300 active:scale-95"
            >
              <ReceiptText className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                void fetchOverview(false);
                void onRefresh();
              }}
              disabled={refreshing}
              title="刷新健身数据"
              aria-label="刷新健身数据"
              className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/90 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100 active:scale-95 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        </div>

        {/* 4 Big One-Tap Split Capsules (min-h 52px for gym thumb use) */}
        <div className="mt-3.5 grid grid-cols-4 gap-2">
          {activeSchemeSplits.map((splitKey) => {
            const meta = SPLIT_META[splitKey];
            const isSelected = selectedSplit === splitKey;
            return (
              <button
                key={splitKey}
                type="button"
                disabled={savingSplit}
                onClick={() => void handleSelectSplit(splitKey)}
                aria-pressed={isSelected}
                className={`flex min-h-[52px] flex-col items-center justify-center rounded-2xl border px-2 py-2 transition active:scale-95 ${
                  isSelected
                    ? 'border-emerald-400/75 bg-emerald-500/20 text-emerald-100 shadow-[0_0_20px_-6px_rgba(16,185,129,0.55)]'
                    : 'border-zinc-800 bg-zinc-900/85 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                }`}
              >
                <span className="text-sm font-bold tracking-tight sm:text-base">
                  {meta.label}
                </span>
                <span
                  className={`mt-0.5 hidden truncate text-[10px] sm:block ${
                    isSelected ? 'text-emerald-300/90' : 'text-zinc-500'
                  }`}
                >
                  {meta.exercises[0]}
                </span>
              </button>
            );
          })}
        </div>

        {/* 7-Day Split Rotation Mini Strip */}
        {overview && overview.recent_splits_7d.length > 0 && (
          <div className="mt-3.5 border-t border-zinc-800/80 pt-3">
            <div className="mb-1.5 flex items-center justify-between text-[11px]">
              <span className="font-medium text-zinc-400">近 7 天训练分化</span>
              <span className="font-mono text-[10px] text-zinc-500">
                防连练同部位
              </span>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {overview.recent_splits_7d.map((day) => {
                const isToday = day.date === overview.date;
                const splitLabel = day.split_type
                  ? SPLIT_META[day.split_type].shortLabel
                  : '休';
                const hasSplit = Boolean(day.split_type);

                return (
                  <div
                    key={day.date}
                    title={`${day.date} · ${
                      day.split_type
                        ? `${SPLIT_META[day.split_type].label}日 (${day.logs_count} 组)`
                        : '休息日'
                    }`}
                    className={`relative flex flex-col items-center justify-center rounded-xl border py-1.5 text-center ${
                      isToday
                        ? 'border-emerald-500/55 bg-emerald-500/12'
                        : hasSplit
                          ? 'border-zinc-800 bg-zinc-900/85'
                          : 'border-zinc-900 bg-zinc-950/60'
                    }`}
                  >
                    <span className="font-mono text-[10px] text-zinc-500">
                      {isToday ? '今' : formatShortWeekday(day.date)}
                    </span>
                    <span
                      className={`mt-0.5 text-xs font-bold ${
                        hasSplit
                          ? isToday
                            ? 'text-emerald-300'
                            : 'text-zinc-100'
                          : 'text-zinc-600'
                      }`}
                    >
                      {splitLabel}
                    </span>
                    {day.has_pr && (
                      <span
                        aria-label="当日破 PR"
                        className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-400"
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
        <div className="flex items-center gap-2 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>{overview.warning}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchOverview(false)}
            className="min-h-[36px] shrink-0 rounded-lg border border-rose-400/40 bg-rose-500/15 px-3 font-semibold text-rose-100"
          >
            重试
          </button>
        </div>
      )}

      {/* Initial Loading Skeleton (Rest Timer still loads immediately!) */}
      {loading && !overview ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
          <div ref={restSectionRef} className="lg:col-span-5">
            <RestTimerCard
              externalTrigger={restTrigger}
              autoRestAfterLog={autoRestAfterLog}
              onToggleAutoRest={handleToggleAutoRest}
              onRestFinished={() => onToast('⏰ 组间休息结束，开下一组！')}
            />
          </div>
          <div className="space-y-4 lg:col-span-7">
            <div className="h-80 animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50" />
            <div className="h-52 animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50" />
          </div>
        </div>
      ) : (
        /* Main Responsive Gym Cockpit:
           Mobile order: 1. RestTimerCard -> 2. LiftPRLogger -> 3. BodyAndSuppsCard
           Desktop grid: Left col (5/12) RestTimer + BodyAndSupps, Right col (7/12) LiftPRLogger */
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
          <div ref={restSectionRef} className="lg:col-span-5">
            <RestTimerCard
              externalTrigger={restTrigger}
              autoRestAfterLog={autoRestAfterLog}
              onToggleAutoRest={handleToggleAutoRest}
              onRestFinished={() => onToast('⏰ 组间休息结束，开下一组！')}
            />
          </div>

          <div className="lg:col-span-7 lg:row-span-2">
            <LiftPRLogger
              selectedSplit={selectedSplit}
              todayLogs={todayLogs}
              recentLogs={overview?.recent_logs ?? []}
              exerciseHistoryMap={overview?.exerciseHistoryMap ?? {}}
              onLogSubmitted={handleLogSubmitted}
              onDeleteLog={handleDeleteLog}
              onStartRestQuick={() => triggerRestTimer(true)}
              onToast={onToast}
            />
          </div>

          <div className="lg:col-span-5">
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
