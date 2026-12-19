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

  return (
    <div className="min-w-0 space-y-4">
      {/* ================================================================== */}
      {/* ================================================================== */}
      {/* OPEN EDITORIAL HEADER: Split Selector + Compact 7-Day Rotation     */}
      {/* ================================================================== */}
      <section
        aria-label="今日训练分化选择"
        className="border-b border-white/[0.06] pb-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#34d399]" />
              <h1 className="text-2xl font-semibold tracking-[-0.025em] text-[#f7f8fb]">
                体能健身
              </h1>
              {isFitnessLit ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#8ba0ff]">
                  <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                  {todayTotalSets > 0 ? `${todayTotalSets} 组 · 已完成` : '今日已完成'}
                </span>
              ) : (
                <span className="text-xs text-[#646e82]">记 1 组即达标</span>
              )}
              {todayPrCount > 0 && (
                <span className="rounded bg-[#5e72eb]/18 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#a5b4fc]">
                  {todayPrCount} PR
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Scheme Switch */}
            <div className="inline-flex rounded-lg border border-white/[0.07] bg-white/[0.03] p-0.5">
              <button
                type="button"
                onClick={() => setSplitScheme('bro4')}
                className={`h-10 rounded-md px-3 text-xs font-medium transition sm:h-8 sm:px-2.5 ${
                  splitScheme === 'bro4'
                    ? 'bg-white/[0.09] text-[#f7f8fb] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                    : 'text-[#7b859a] hover:text-[#e2e6f0]'
                }`}
              >
                四分化
              </button>
              <button
                type="button"
                onClick={() => setSplitScheme('ppl')}
                className={`h-10 rounded-md px-3 text-xs font-medium transition sm:h-8 sm:px-2.5 ${
                  splitScheme === 'ppl'
                    ? 'bg-white/[0.09] text-[#f7f8fb] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                    : 'text-[#7b859a] hover:text-[#e2e6f0]'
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
              className="btn-secondary flex h-10 w-10 items-center justify-center rounded-lg transition active:scale-95 sm:h-9 sm:w-9"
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
              className="btn-secondary flex h-10 w-10 items-center justify-center rounded-lg transition active:scale-95 disabled:opacity-50 sm:h-9 sm:w-9"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        </div>

        {/* Unified 4-Split Glass Segmented Bar */}
        <div className="surface-glass mt-4 grid grid-cols-4 gap-1.5 rounded-xl p-1.5">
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
                className={`flex min-h-[46px] flex-col items-center justify-center rounded-lg px-2 py-1.5 transition active:scale-[0.98] ${
                  isSelected
                    ? 'border border-[#6e85ff]/40 bg-[#5e72eb]/16 text-[#f7f8fb] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'border border-transparent text-[#8e97aa] hover:bg-white/[0.04] hover:text-[#f7f8fb]'
                }`}
              >
                <span className="text-sm font-semibold tracking-tight">
                  {meta.label}
                </span>
                <span
                  className={`mt-0.5 hidden truncate text-[10px] sm:block ${
                    isSelected ? 'text-[#a5b4fc]' : 'text-[#646e82]'
                  }`}
                >
                  {meta.exercises[0]}
                </span>
              </button>
            );
          })}
        </div>

        {/* Compact Inline 7-Day Split Rotation Strip */}
        {overview && overview.recent_splits_7d.length > 0 && (
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between text-[11px]">
              <span className="text-[#8e97aa]">近 7 天分化轮换</span>
              <span className="text-[#525b6e]">避免连练同肌群</span>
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
                    className={`relative flex flex-col items-center justify-center rounded-lg py-1.5 text-center ${
                      isToday
                        ? 'border border-[#6e85ff]/40 bg-[#5e72eb]/12'
                        : hasSplit
                          ? 'border border-white/[0.06] bg-white/[0.03]'
                          : 'border border-white/[0.04] bg-white/[0.015]'
                    }`}
                  >
                    <span className="text-[10px] text-[#646e82]">
                      {isToday ? '今' : formatShortWeekday(day.date)}
                    </span>
                    <span
                      className={`mt-0.5 text-xs font-semibold ${
                        hasSplit
                          ? isToday
                            ? 'text-[#f7f8fb]'
                            : 'text-[#dce1ec]'
                          : 'text-[#525b6e]'
                      }`}
                    >
                      {splitLabel}
                    </span>
                    {day.has_pr && (
                      <span
                        aria-label="当日破 PR"
                        className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-[#8ba0ff] shadow-[0_0_6px_rgba(139,160,255,0.75)]"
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
        <div className="flex items-center gap-2 rounded-xl border border-[#6e85ff]/25 bg-[#5e72eb]/10 px-4 py-3 text-xs text-[#c7d2fe]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#8ba0ff]" />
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
          Desktop (lg+): Row 1 max-content (RestTimer) + Row 2 1fr (BodyAndSupps) beside LiftPRLogger */}
      {loading && !overview ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
          <div ref={restSectionRef} className="lg:col-span-5">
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
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:grid-rows-[max-content_1fr] lg:items-start">
          {/* Mobile-first: LiftPRLogger renders FIRST above the fold; Desktop keeps balanced right column */}
          <div className="order-1 lg:order-none lg:col-span-7 lg:col-start-6 lg:row-start-1 lg:row-span-2">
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

          <div
            ref={restSectionRef}
            className="order-2 lg:order-none lg:col-span-5 lg:col-start-1 lg:row-start-1"
          >
            <RestTimerCard
              externalTrigger={restTrigger}
              autoRestAfterLog={autoRestAfterLog}
              onToggleAutoRest={handleToggleAutoRest}
              onRestFinished={() => onToast('组间休息结束，准备下一组')}
            />
          </div>

          <div className="order-3 lg:order-none lg:col-span-5 lg:col-start-1 lg:row-start-2">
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
