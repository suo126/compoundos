'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Dumbbell,
  Play,
  ReceiptText,
  RefreshCw,
  Sparkles,
  Star,
  Trophy,
} from 'lucide-react';
import { computeWorkoutSessionSummary } from '@/lib/fitness-overload';
import { AiLaunchBar } from '@/components/AiLaunchBar';
import { PillarCueStrip } from '@/components/PillarCueStrip';
import { copyTextToClipboard, formatShortWeekday, getTodaySGT } from '@/components/ui-meta';
import {
  API_CACHE_KEYS,
  fetchCachedJson,
  getCachedApiData,
  invalidateApiCache,
} from '@/lib/client-cache';
import {
  saveLocalWorkbenchPreferences,
  useWorkbenchPreferences,
} from '@/lib/preferences';
import type {
  ApiErrorResponse,
  FitnessDaily,
  SyncStatus,
  TabCommonProps,
  WorkoutLog,
  WorkoutSplitType,
} from '@/types/compound';
import { savePersistedSyncStatus } from '@/components/sidebar/useSidebarContext';
import { FlameStreakSvg, PillarEmblemSvg } from '@/components/TactileIcons';
const MuscleAnatomySvg = dynamic(
  () =>
    import('@/components/fitness/MuscleAnatomySvg').then(
      (m) => m.MuscleAnatomySvg,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="tactile-well h-64 animate-pulse rounded-2xl" />
    ),
  },
);
import {
  EXERCISE_MUSCLE_GROUP_META,
  EXERCISE_MUSCLE_GROUP_ORDER,
  SPLIT_META,
  SPLIT_SCHEME_GROUPS,
  calcEpley1RM,
  calcEpley1RMRaw,
  formatKg,
  formatLiftDisplay,
  getSplitSchemeForType,
  isWorkoutSplitType,
  lookupExerciseSpec,
  type CreateWorkoutLogExtendedResponse,
  type ExerciseMuscleGroup,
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

type FitnessSubView = 'workout' | 'analytics';

function getSevenDaysAgoDate(todayIso: string): string {
  const parts = todayIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return todayIso;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - 6));
  return dt.toISOString().slice(0, 10);
}

function mapSplitToMuscleGroup(split: WorkoutSplitType): ExerciseMuscleGroup {
  switch (split) {
    case 'chest':
    case 'push':
      return 'chest';
    case 'back':
    case 'pull':
      return 'back';
    case 'legs':
      return 'legs';
    case 'shoulders_arms':
      return 'shoulders';
    case 'full':
      return 'core';
  }
}

function mapMuscleGroupToSplit(
  group: ExerciseMuscleGroup,
  scheme: SplitPresetScheme,
): WorkoutSplitType {
  if (scheme === 'ppl') {
    switch (group) {
      case 'chest':
      case 'shoulders':
        return 'push';
      case 'back':
        return 'pull';
      case 'arms':
        return 'push';
      case 'legs':
        return 'legs';
      case 'core':
        return 'full';
    }
  }
  switch (group) {
    case 'chest':
      return 'chest';
    case 'back':
      return 'back';
    case 'legs':
    case 'core':
      return 'legs';
    case 'shoulders':
    case 'arms':
      return 'shoulders_arms';
  }
}

export const FitnessTab = memo(function FitnessTab({
  dashboard,
  onRefresh,
  onStartFocus,
  onOpenCheckout,
  onOpenSettings,
  onToast,
}: TabCommonProps) {
  const prefs = useWorkbenchPreferences();
  const autoRestAfterLog = prefs.fitness_auto_rest;
  const weeklyMuscleTargetSets = prefs.fitness_weekly_muscle_target_sets;

  const [overview, setOverview] = useState<FitnessOverviewData | null>(() =>
    getCachedApiData<FitnessOverviewData>(API_CACHE_KEYS.fitnessOverview),
  );
  const [loading, setLoading] = useState(
    () => !getCachedApiData<FitnessOverviewData>(API_CACHE_KEYS.fitnessOverview),
  );
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [subView, setSubView] = useState<FitnessSubView>('workout');
  const [manualScheme, setManualScheme] = useState<SplitPresetScheme | null>(
    null,
  );
  const [manualSplit, setManualSplit] = useState<WorkoutSplitType | null>(null);
  const [manualInspectedMuscle, setManualInspectedMuscle] =
    useState<ExerciseMuscleGroup | null>(null);

  const [savingSplit, setSavingSplit] = useState(false);
  const [savingSupps, setSavingSupps] = useState(false);
  const [savingWeight, setSavingWeight] = useState(false);

  const [restTrigger, setRestTrigger] = useState<RestTimerTrigger | null>(null);
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [activeExerciseInfo, setActiveExerciseInfo] = useState<{
    name: string;
    spec: ExerciseSpec | null;
  }>(() => {
    const defaultSplit =
      SPLIT_SCHEME_GROUPS[prefs.fitness_default_scheme][0] ?? 'chest';
    const first = SPLIT_META[defaultSplit].exercises[0] ?? '平板卧推';
    return { name: first, spec: lookupExerciseSpec(first) };
  });
  const restSectionRef = useRef<HTMLDivElement | null>(null);

  const serverTodaySplit = useMemo<WorkoutSplitType | null>(() => {
    if (!overview) return null;
    if (isWorkoutSplitType(overview.daily?.split_type)) {
      return overview.daily.split_type;
    }
    if (overview.today_logs.length > 0) {
      return overview.today_logs[0].split_type;
    }
    return null;
  }, [overview]);

  const splitScheme: SplitPresetScheme =
    manualScheme ??
    (serverTodaySplit
      ? getSplitSchemeForType(serverTodaySplit)
      : prefs.fitness_default_scheme);

  const selectedSplit: WorkoutSplitType =
    manualSplit ??
    serverTodaySplit ??
    SPLIT_SCHEME_GROUPS[splitScheme][0];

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

  const fetchOverview = useCallback(
    async (silent = false, force = true) => {
      if (!silent) {
        setRefreshing(true);
      }
      try {
        const res = await fetchCachedJson<FitnessOverviewData | ApiErrorResponse>(
          API_CACHE_KEYS.fitnessOverview,
          { staleMs: 45_000, force },
        );
        if (res.status === 401) {
          void onRefresh();
          return;
        }
        const data = res.data;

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
        const res = await fetchCachedJson<FitnessOverviewData | ApiErrorResponse>(
          API_CACHE_KEYS.fitnessOverview,
          { staleMs: 45_000, force: false },
        );
        if (cancelled) return;
        if (res.status === 401) {
          void onRefresh();
          return;
        }
        const data = res.data;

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
    const next = !prefs.fitness_auto_rest;
    saveLocalWorkbenchPreferences({ fitness_auto_rest: next });
    onToast(
      next ? '已开启：记完一组自动启动组间倒计时' : '已关闭记完自动计时',
    );
  }, [onToast, prefs.fitness_auto_rest]);

  const triggerRestTimer = useCallback((scrollIntoView = false) => {
    setRestTrigger({ id: Date.now() });
    if (scrollIntoView && restSectionRef.current) {
      restSectionRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, []);

  const handleRestFinished = useCallback(() => {
    onToast('组间休息结束，准备下一组');
  }, [onToast]);

  const handleStartRestTimer = useCallback(() => {
    triggerRestTimer(true);
  }, [triggerRestTimer]);

  const handleSelectInspectedMuscle = useCallback(
    (group: ExerciseMuscleGroup) => {
      setManualInspectedMuscle(group);
    },
    [],
  );

  const handleSelectSplit = async (split: WorkoutSplitType) => {
    if (savingSplit) return;
    const previousManualSplit = manualSplit;
    const previousManualScheme = manualScheme;
    const previousDaily = overview?.daily ?? null;
    const previousRecentSplits = overview?.recent_splits_7d ?? null;
    const rollbackSplit = () => {
      setManualSplit(previousManualSplit);
      setManualScheme(previousManualScheme);
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              daily: previousDaily,
              recent_splits_7d: previousRecentSplits ?? prev.recent_splits_7d,
            }
          : prev,
      );
    };

    setManualSplit(split);
    setManualScheme(getSplitSchemeForType(split));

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
        rollbackSplit();
        void onRefresh();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | UpsertFitnessDailyExtendedResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        rollbackSplit();
        onToast(
          data && !data.ok && data.error
            ? `保存分化失败：${data.error}`
            : '保存今日分化失败',
        );
        return;
      }

      setOverview((prev) =>
        prev
          ? {
              ...prev,
              daily: data.daily,
              recent_splits_7d: prev.recent_splits_7d.map((d) =>
                d.date === prev.date
                  ? {
                      ...d,
                      split_type: isWorkoutSplitType(data.daily.split_type)
                        ? data.daily.split_type
                        : split,
                    }
                  : d,
              ),
            }
          : prev,
      );
      invalidateApiCache([
        API_CACHE_KEYS.fitnessOverview,
        API_CACHE_KEYS.weeklyInsights,
      ]);
      void onRefresh();
      onToast(`今日分化已保存：${SPLIT_META[split].label}日`);
    } catch {
      rollbackSplit();
      onToast('网络异常，今日分化保存失败');
    } finally {
      setSavingSplit(false);
    }
  };

  const handleToggleSupplement = async (
    field: 'protein_taken' | 'creatine_taken',
  ) => {
    if (savingSupps) return;
    const previousDaily = overview?.daily ?? null;
    const previousRecentSplits = overview?.recent_splits_7d ?? null;
    const currentVal = Boolean(previousDaily?.[field]);
    const nextVal = !currentVal;
    const label = field === 'protein_taken' ? '蛋白粉' : '肌酸';
    const rollbackSupplement = () => {
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              daily: previousDaily,
              recent_splits_7d: previousRecentSplits ?? prev.recent_splits_7d,
            }
          : prev,
      );
    };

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
        recent_splits_7d: prev.recent_splits_7d.map((d) =>
          d.date === prev.date ? { ...d, [field]: nextVal } : d,
        ),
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
        rollbackSupplement();
        void onRefresh();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | UpsertFitnessDailyExtendedResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        rollbackSupplement();
        onToast(
          data && !data.ok && data.error
            ? `补剂同步失败：${data.error}`
            : '补剂状态同步失败',
        );
        return;
      }

      setOverview((prev) =>
        prev
          ? {
              ...prev,
              daily: data.daily,
              recent_splits_7d: prev.recent_splits_7d.map((d) =>
                d.date === prev.date
                  ? {
                      ...d,
                      protein_taken: data.daily.protein_taken,
                      creatine_taken: data.daily.creatine_taken,
                    }
                  : d,
              ),
            }
          : prev,
      );

      invalidateApiCache([
        API_CACHE_KEYS.fitnessOverview,
        API_CACHE_KEYS.weeklyInsights,
        ...(data.supplement_bonus_awarded && data.xp_earned
          ? [API_CACHE_KEYS.dashboard]
          : []),
      ]);
      void onRefresh();

      if (data.supplement_bonus_awarded && data.xp_earned) {
        onToast('蛋白粉 + 肌酸双补剂达成', data.xp_earned);
      } else {
        onToast(`${label}${nextVal ? '打卡成功' : '已取消'}`);
      }
    } catch {
      rollbackSupplement();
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

      invalidateApiCache([
        API_CACHE_KEYS.fitnessOverview,
        API_CACHE_KEYS.weeklyInsights,
      ]);
      onToast(`今日体重已记录：${formatKg(kg)} kg`);
      await fetchOverview(true, true);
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
      const maybeSyncStatus = (res as { sync_status?: SyncStatus }).sync_status;
      if (maybeSyncStatus) {
        savePersistedSyncStatus(maybeSyncStatus);
      }
      invalidateApiCache([
        API_CACHE_KEYS.fitnessOverview,
        API_CACHE_KEYS.dashboard,
        API_CACHE_KEYS.reviews,
        API_CACHE_KEYS.weeklyInsights,
        '/api/vault',
      ]);
      await Promise.resolve(onRefresh());
      await fetchOverview(true, false);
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
        invalidateApiCache([
          API_CACHE_KEYS.fitnessOverview,
          API_CACHE_KEYS.dashboard,
          API_CACHE_KEYS.reviews,
          API_CACHE_KEYS.weeklyInsights,
          '/api/vault',
        ]);
        await Promise.resolve(onRefresh());
        await fetchOverview(true, false);
      } catch {
        onToast('网络异常，删除失败');
      }
    },
    [fetchOverview, onRefresh, onToast],
  );

  const fitnessProgress = dashboard?.pillars.fitness;
  const todayLogs = useMemo(
    () => overview?.today_logs ?? [],
    [overview?.today_logs],
  );
  const todayTotalSets = useMemo(
    () => todayLogs.reduce((sum, l) => sum + (l.sets || 1), 0),
    [todayLogs],
  );
  const isFitnessLit =
    Boolean(fitnessProgress?.completed) || todayLogs.length > 0;
  const activeSchemeSplits = SPLIT_SCHEME_GROUPS[splitScheme];
  const todayPrCount = todayLogs.filter((l) => l.is_pr).length;

  const todaySetsBySplit: Partial<Record<WorkoutSplitType, number>> = {};
  for (const log of todayLogs) {
    todaySetsBySplit[log.split_type] =
      (todaySetsBySplit[log.split_type] ?? 0) + (log.sets || 1);
  }

  // Smart Next-Split Recommendation: least recently trained (or untrained in 7d) split
  const recommendedSplit = useMemo<WorkoutSplitType | null>(() => {
    if (!overview || activeSchemeSplits.length === 0) return null;
    const todayDate = overview.date;
    const lastTrainedDateBySplit = new Map<WorkoutSplitType, string>();

    for (const day of overview.recent_splits_7d) {
      if (day.date === todayDate && todayTotalSets === 0) {
        continue;
      }
      const daySets = day.sets_count ?? day.logs_count;
      if (day.split_type && daySets > 0) {
        const prevDate = lastTrainedDateBySplit.get(day.split_type);
        if (!prevDate || day.date > prevDate) {
          lastTrainedDateBySplit.set(day.split_type, day.date);
        }
      }
    }

    const sevenDaysAgo =
      overview.recent_splits_7d[0]?.date ?? getSevenDaysAgoDate(todayDate);
    for (const log of overview.recent_logs) {
      if (log.log_date === todayDate && todayTotalSets === 0) continue;
      if (log.log_date < sevenDaysAgo) continue;
      const prevDate = lastTrainedDateBySplit.get(log.split_type);
      if (!prevDate || log.log_date > prevDate) {
        lastTrainedDateBySplit.set(log.split_type, log.log_date);
      }
    }

    let bestSplit: WorkoutSplitType = activeSchemeSplits[0];
    let bestDate: string | null =
      lastTrainedDateBySplit.get(bestSplit) ?? null;

    for (let i = 1; i < activeSchemeSplits.length; i += 1) {
      const candidate = activeSchemeSplits[i];
      const candDate = lastTrainedDateBySplit.get(candidate) ?? null;
      if (bestDate === null) {
        break;
      }
      if (candDate === null || candDate < bestDate) {
        bestSplit = candidate;
        bestDate = candDate;
      }
    }

    return bestSplit;
  }, [overview, activeSchemeSplits, todayTotalSets]);

  // 7-Day Full-Body Muscle Load Aggregation across 6 ExerciseMuscleGroup buckets
  const muscleLoad7d = useMemo(() => {
    const baseDate = overview?.date ?? getTodaySGT();
    const sevenDaysAgoDate =
      overview?.recent_splits_7d[0]?.date ?? getSevenDaysAgoDate(baseDate);

    const seenIds = new Set<string>();
    const logs7d: WorkoutLog[] = [];

    for (const log of todayLogs) {
      if (log.id && seenIds.has(log.id)) continue;
      if (log.id) seenIds.add(log.id);
      if (log.log_date >= sevenDaysAgoDate) {
        logs7d.push(log);
      }
    }
    for (const log of overview?.recent_logs ?? []) {
      if (log.id && seenIds.has(log.id)) continue;
      if (log.id) seenIds.add(log.id);
      if (log.log_date >= sevenDaysAgoDate) {
        logs7d.push(log);
      }
    }

    const setsMap: Record<ExerciseMuscleGroup, number> = {
      chest: 0,
      back: 0,
      legs: 0,
      shoulders: 0,
      arms: 0,
      core: 0,
    };

    for (const log of logs7d) {
      const group =
        lookupExerciseSpec(log.exercise_name)?.muscleGroup ??
        mapSplitToMuscleGroup(log.split_type);
      setsMap[group] += Math.max(1, log.sets || 1);
    }

    const totalSets7d = EXERCISE_MUSCLE_GROUP_ORDER.reduce(
      (acc, g) => acc + setsMap[g],
      0,
    );

    return {
      setsMap,
      totalSets7d,
      items: EXERCISE_MUSCLE_GROUP_ORDER.map((group) => {
        const sets = setsMap[group];
        const percent = Math.min(
          100,
          Math.round((sets / Math.max(1, weeklyMuscleTargetSets)) * 100),
        );
        const status: 'idle' | 'active' | 'cleared' =
          sets === 0
            ? 'idle'
            : sets >= weeklyMuscleTargetSets
              ? 'cleared'
              : 'active';
        return {
          group,
          label: EXERCISE_MUSCLE_GROUP_META[group].label,
          sets,
          percent,
          status,
        };
      }),
    };
  }, [overview, todayLogs, weeklyMuscleTargetSets]);

  const inspectedMuscle: ExerciseMuscleGroup =
    manualInspectedMuscle ?? mapSplitToMuscleGroup(selectedSplit);

  // Top 8 Personal Records Hall of Fame sorted by Epley 1RM descending
  const prHallOfFame = useMemo(() => {
    const raw = overview?.pr_records ?? [];
    const enriched = raw.map((log) => ({
      log,
      est1RM: calcEpley1RM(log.weight_kg, log.reps),
      raw1RM: calcEpley1RMRaw(log.weight_kg, log.reps),
    }));
    enriched.sort((a, b) => {
      if (Math.abs(b.raw1RM - a.raw1RM) > 1e-6) {
        return b.raw1RM - a.raw1RM;
      }
      if (Math.abs(b.log.weight_kg - a.log.weight_kg) > 1e-6) {
        return b.log.weight_kg - a.log.weight_kg;
      }
      return b.log.reps - a.log.reps;
    });
    const top8 = enriched.slice(0, 8);
    const max1RM = top8.reduce(
      (max, item) => (item.est1RM > max ? item.est1RM : max),
      0,
    );
    return { items: top8, max1RM };
  }, [overview?.pr_records]);

  const handleTrainMuscleGroup = (group: ExerciseMuscleGroup) => {
    setManualInspectedMuscle(group);
    const targetSplit = mapMuscleGroupToSplit(group, splitScheme);
    setSubView('workout');
    if (targetSplit !== selectedSplit) {
      void handleSelectSplit(targetSplit);
    } else {
      onToast(`已切回今日训练舱 · ${EXERCISE_MUSCLE_GROUP_META[group].label}部训练`);
    }
  };

  const proteinTaken = Boolean(overview?.daily?.protein_taken);
  const creatineTaken = Boolean(overview?.daily?.creatine_taken);

  const workoutSummary = useMemo(
    () =>
      computeWorkoutSessionSummary(
        todayLogs,
        SPLIT_META[selectedSplit]?.label ?? '综合',
        overview?.date ?? getTodaySGT(),
      ),
    [overview?.date, selectedSplit, todayLogs],
  );

  async function handleCopyWorkoutSummaryMarkdown() {
    const ok = await copyTextToClipboard(workoutSummary.markdown);
    if (ok) {
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2000);
      onToast('已复制今日训练战报 Markdown');
    } else {
      onToast('复制失败，请检查剪贴板权限');
    }
  }

  return (
    <div className="min-w-0 space-y-5">
      {/* ================================================================== */}
      {/* TACTILE FITNESS HEADER: Emblem + Split Selector + 7-Day Rotation   */}
      {/* ================================================================== */}
      <section aria-label="今日训练分化选择" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <PillarEmblemSvg pillar="fitness" className="h-10 w-10" />
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-[-0.025em] text-[#f7f8fc]">
                体能健身
              </h1>

              {isFitnessLit ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#2dd4a8]/45 bg-[#2dd4a8]/16 px-2.5 py-1 text-xs font-bold tabular-nums text-[#3de0b6]">
                  <Check className="h-3.5 w-3.5 stroke-[2.75]" />
                  <span>
                    {todayTotalSets > 0
                      ? `${todayTotalSets} 组 · 已达标`
                      : '今日已完成'}
                  </span>
                </span>
              ) : (
                <span className="inline-flex items-center rounded-full border border-[#2dd4a8]/35 bg-[#2dd4a8]/12 px-2.5 py-1 text-xs font-semibold text-[#3de0b6]">
                  记 1 组即达标
                </span>
              )}

              {todayPrCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#ffb627]/50 bg-[#ffb627]/16 px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-[#ffc857]">
                  <FlameStreakSvg className="h-3.5 w-3.5" />
                  <span>{todayPrCount} PR</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Tactile Segmented Rocker: 四分化 / 推拉腿 */}
            <div
              role="group"
              aria-label="训练分化方案切换"
              className="tactile-well inline-flex rounded-xl p-1"
            >
              <button
                type="button"
                onClick={() => setManualScheme('bro4')}
                aria-pressed={splitScheme === 'bro4'}
                className={`min-h-[40px] min-w-[40px] whitespace-nowrap rounded-[9px] px-3 text-xs font-bold transition sm:min-h-0 sm:min-w-0 sm:h-8 sm:px-2.5 ${
                  splitScheme === 'bro4'
                    ? 'border border-white/[0.14] border-b-2 border-b-black/50 bg-[#252a3d] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'text-[#98a2be] hover:text-[#f7f8fc]'
                }`}
              >
                四分化
              </button>
              <button
                type="button"
                onClick={() => setManualScheme('ppl')}
                aria-pressed={splitScheme === 'ppl'}
                className={`min-h-[40px] min-w-[40px] whitespace-nowrap rounded-[9px] px-3 text-xs font-bold transition sm:min-h-0 sm:min-w-0 sm:h-8 sm:px-2.5 ${
                  splitScheme === 'ppl'
                    ? 'border border-white/[0.14] border-b-2 border-b-black/50 bg-[#252a3d] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                    : 'text-[#98a2be] hover:text-[#f7f8fc]'
                }`}
              >
                推拉腿
              </button>
            </div>

            <button
              type="button"
              onClick={() => onStartFocus('fitness', 2)}
              title="2 分钟破冰热身倒计时"
              className="btn-mango inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 whitespace-nowrap px-3 text-xs font-extrabold sm:min-h-0 sm:min-w-0 sm:h-9"
            >
              <Play className="h-3 w-3 fill-current" />
              <span>2m 热身</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenCheckout('fitness')}
              title="10 秒健身快记（直接记入战利品流水）"
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs font-bold text-[#f7f8fc] sm:min-h-0 sm:min-w-0 sm:h-9"
            >
              <ReceiptText className="h-3.5 w-3.5 text-[#ffb627]" />
              <span>快记</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void (async () => {
                  setRefreshing(true);
                  await Promise.resolve(onRefresh());
                  await fetchOverview(false, false);
                })();
              }}
              disabled={refreshing}
              title="刷新健身数据"
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs font-semibold text-[#c4cbe0] sm:min-h-0 sm:min-w-0 sm:h-9"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-[#3de0b6]' : ''}`}
              />
              <span>刷新</span>
            </button>
          </div>
        </div>

      {/* V8 Atomic Habits If-Then Trigger Cue */}
      <PillarCueStrip
        pillar="fitness"
        onStartFocus={onStartFocus}
        onOpenSettings={onOpenSettings}
      />

      {/* Sculpted 4-Split / PPL Selector Cards with Smart Mango Recommendation */}
        <div className="grid grid-cols-4 gap-2 sm:gap-2.5">
          {activeSchemeSplits.map((splitKey) => {
            const meta = SPLIT_META[splitKey];
            const isSelected = selectedSplit === splitKey;
            const splitSetsToday = todaySetsBySplit[splitKey] ?? 0;
            const hasSetsToday = splitSetsToday > 0;
            const isRecommendedToday =
              todayTotalSets === 0 && recommendedSplit === splitKey;

            return (
              <button
                key={splitKey}
                type="button"
                disabled={savingSplit}
                onClick={() => void handleSelectSplit(splitKey)}
                aria-pressed={isSelected}
                className={`flex min-h-[56px] min-w-[40px] flex-col items-center justify-center rounded-2xl px-1 py-2 text-center transition active:translate-y-[1px] sm:min-h-[62px] sm:px-3 ${
                  isSelected
                    ? hasSetsToday
                      ? 'border border-[#2dd4a8]/65 border-b-[3px] border-b-[#12785d] bg-gradient-to-b from-[#1a4339] to-[#14302a] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(170,255,232,0.24),0_8px_18px_-8px_rgba(45,212,168,0.42)]'
                      : 'border border-[#ff5c5c]/65 border-b-[3px] border-b-[#841b24] bg-gradient-to-b from-[#36202a] to-[#261722] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,190,192,0.22),0_8px_18px_-8px_rgba(255,92,92,0.4)]'
                    : 'tactile-card text-[#c4cbe0] hover:bg-[#23273a] hover:text-[#f7f8fc]'
                }`}
              >
                <span className="inline-flex max-w-full flex-wrap items-center justify-center gap-1 text-sm font-bold tracking-tight">
                  <span className="truncate">{meta.label}</span>
                  {hasSetsToday ? (
                    <span className="rounded-md bg-[#2dd4a8]/20 px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums text-[#3de0b6]">
                      {splitSetsToday}组
                    </span>
                  ) : isRecommendedToday ? (
                    <span className="rounded-md border border-[#ffb627]/45 bg-[#ffb627]/18 px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-[#ffd170]">
                      推荐
                    </span>
                  ) : null}
                </span>
                <span
                  className={`mt-1 hidden max-w-full truncate text-[11px] sm:block ${
                    isSelected ? 'text-[#c4cbe0]' : 'text-[#98a2be]'
                  }`}
                >
                  {meta.exercises[0]}
                </span>
              </button>
            );
          })}
        </div>

        {/* 7-Day Rotation Strip in #1d202e Tactile Tiles */}
        {overview && overview.recent_splits_7d.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
              <span className="font-semibold text-[#c4cbe0]">
                近 7 天分化轮换
              </span>
              <span className="text-[#98a2be]">
                按实际总组数统计 · 避免连练同肌群
              </span>
            </div>

            <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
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
                    }${day.has_pr ? ' · 当日破 PR' : ''}`}
                    className={`relative flex min-w-0 flex-col items-center justify-center rounded-xl border border-b-[3px] px-1 py-2 text-center transition ${
                      hasWork
                        ? isToday
                          ? 'border-[#ffb627] border-b-[#12785d] bg-gradient-to-b from-[#1a3e36] to-[#152d28] ring-1 ring-[#ffb627]/75 shadow-[inset_0_1px_0_rgba(170,255,232,0.18)]'
                          : 'border-[#2dd4a8]/50 border-b-[#12785d] bg-gradient-to-b from-[#1a3a33] to-[#162a27] shadow-[inset_0_1px_0_rgba(170,255,232,0.15)]'
                        : isToday
                          ? 'border-[#ffb627]/85 border-b-[#8c5a06] bg-[#1d202e] ring-1 ring-[#ffb627]/55 shadow-[inset_0_1px_0_rgba(255,225,150,0.14)]'
                          : 'border-white/[0.08] border-b-black/45 bg-[#1d202e] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]'
                    }`}
                  >
                    <span
                      className={`text-[10px] font-semibold ${
                        isToday
                          ? 'text-[#ffc44d]'
                          : hasWork
                            ? 'text-[#c4cbe0]'
                            : 'text-[#98a2be]'
                      }`}
                    >
                      {isToday ? '今' : formatShortWeekday(day.date)}
                    </span>

                    <span
                      className={`mt-0.5 max-w-full truncate text-xs font-bold ${
                        hasSplit || hasWork ? 'text-[#f7f8fc]' : 'text-[#98a2be]'
                      }`}
                    >
                      {splitLabel}
                    </span>

                    <span
                      className={`mt-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                        hasWork ? 'text-[#3de0b6]' : 'text-[#98a2be]'
                      }`}
                    >
                      {hasWork ? `${daySets}组` : '—'}
                    </span>

                    {day.has_pr && (
                      <span
                        aria-label="当日破 PR"
                        title="当日破 PR"
                        className="absolute right-1 top-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#ffb627]/20"
                      >
                        <Star className="h-2.5 w-2.5 fill-[#ffb627] text-[#ffb627]" />
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* ================================================================== */}
      {/* 2-MODE SUB-NAVIGATION SWITCHER                                     */}
      {/* ================================================================== */}
      <div className="min-w-0">
        <div
          role="tablist"
          aria-label="体能健身子视图切换"
          className="tactile-well grid w-full grid-cols-2 items-center gap-1 rounded-xl p-1 sm:inline-flex sm:w-auto sm:rounded-full"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'workout'}
            onClick={() => setSubView('workout')}
            className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-[11.5px] font-bold tabular-nums transition sm:min-h-0 sm:min-w-0 sm:h-8 sm:rounded-full sm:px-4 sm:text-xs ${
              subView === 'workout'
                ? 'border border-white/[0.14] border-b-2 border-b-black/50 bg-gradient-to-b from-[#2e344e] to-[#24293f] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                : 'border border-transparent text-[#aeb6cc] hover:text-[#f7f8fc]'
            }`}
          >
            <Dumbbell
              className={`h-3.5 w-3.5 shrink-0 ${
                subView === 'workout' ? 'text-[#2dd4a8]' : 'text-[#98a2be]'
              }`}
            />
            <span>今日训练舱</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subView === 'analytics'}
            onClick={() => setSubView('analytics')}
            className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-[11.5px] font-bold tabular-nums transition sm:min-h-0 sm:min-w-0 sm:h-8 sm:rounded-full sm:px-4 sm:text-xs ${
              subView === 'analytics'
                ? 'border border-white/[0.14] border-b-2 border-b-black/50 bg-gradient-to-b from-[#2e344e] to-[#24293f] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                : 'border border-transparent text-[#aeb6cc] hover:text-[#f7f8fc]'
            }`}
          >
            <Activity
              className={`h-3.5 w-3.5 shrink-0 ${
                subView === 'analytics' ? 'text-[#ffb627]' : 'text-[#98a2be]'
              }`}
            />
            <span>肌群热力 &amp; PR 殿堂</span>
          </button>
        </div>
      </div>

      {/* Warning / Error Banners */}
      {overview?.warning && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-[#ffb627]/40 bg-[#ffb627]/12 px-4 py-3 text-xs font-medium text-[#ffe3a3]">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#ffb627]" />
          <span>{overview.warning}</span>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-[#ff5c5c]/40 bg-[#ff5c5c]/14 px-4 py-3 text-xs font-medium text-[#ffb3b3]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-[#ff8080]" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchOverview(false)}
            className="btn-primary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center whitespace-nowrap px-3.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-8"
          >
            重试
          </button>
        </div>
      )}

      {/* ================================================================== */}
      {/* SUB-VIEW 1: 今日训练舱 ('workout')                                 */}
      {/* ================================================================== */}
      {subView === 'workout' ? (
        <div className="flex flex-col gap-6 lg:grid lg:grid-cols-12 lg:items-start">
          {/* Right Column on Desktop / First on Mobile */}
          <div className="order-1 min-w-0 lg:order-2 lg:col-span-7">
            {loading && !overview ? (
              <div className="tactile-card h-80 animate-pulse rounded-2xl" />
            ) : (
              <LiftPRLogger
                selectedSplit={selectedSplit}
                todayLogs={todayLogs}
                recentLogs={overview?.recent_logs ?? []}
                exerciseHistoryMap={overview?.exerciseHistoryMap ?? {}}
                autoRestAfterLog={autoRestAfterLog}
                onActiveExerciseChange={handleActiveExerciseChange}
                onStartRestTimer={handleStartRestTimer}
                onLogSubmitted={handleLogSubmitted}
                onDeleteLog={handleDeleteLog}
                onToast={onToast}
              />
            )}
          </div>

          {/* Left Sticky Column on Desktop: Single Stable RestTimerCard Mount */}
          <div className="order-2 min-w-0 space-y-3.5 lg:order-1 lg:col-span-5 lg:sticky lg:top-6">
            <div ref={restSectionRef}>
              <RestTimerCard
                externalTrigger={restTrigger}
                recommendedSeconds={
                  loading && !overview
                    ? null
                    : (activeExerciseInfo.spec?.restSeconds ?? null)
                }
                recommendedExerciseName={
                  loading && !overview
                    ? null
                    : (activeExerciseInfo.spec?.name ?? null)
                }
                autoRestAfterLog={autoRestAfterLog}
                onToggleAutoRest={handleToggleAutoRest}
                onRestFinished={handleRestFinished}
              />
            </div>

            {/* Compact 1-Row Quick Supplements & Bodyweight Status Strip */}
            {!(loading && !overview) && (
              <div
                aria-label="快捷补剂打卡与身体数据入口"
                className="tactile-card flex items-center gap-2 rounded-2xl p-2.5 sm:p-3"
              >
                <button
                  type="button"
                  role="switch"
                  aria-checked={proteinTaken}
                  disabled={savingSupps}
                  onClick={() => void handleToggleSupplement('protein_taken')}
                  className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-bold transition active:translate-y-[1px] disabled:opacity-60 sm:px-3 ${
                    proteinTaken
                      ? 'border border-[#2dd4a8]/65 border-b-[3px] border-b-[#12785d] bg-gradient-to-b from-[#1a4339] to-[#13322b] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(170,255,232,0.24)]'
                      : 'btn-secondary text-[#c4cbe0]'
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                      proteinTaken
                        ? 'bg-[#2dd4a8] text-[#081e18]'
                        : 'border border-white/[0.18] bg-[#131621] text-transparent'
                    }`}
                  >
                    <Check className="h-2.5 w-2.5 stroke-[3]" />
                  </span>
                  <span>蛋白粉</span>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={creatineTaken}
                  disabled={savingSupps}
                  onClick={() => void handleToggleSupplement('creatine_taken')}
                  className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-xs font-bold transition active:translate-y-[1px] disabled:opacity-60 sm:px-3 ${
                    creatineTaken
                      ? 'border border-[#2dd4a8]/65 border-b-[3px] border-b-[#12785d] bg-gradient-to-b from-[#1a4339] to-[#13322b] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(170,255,232,0.24)]'
                      : 'btn-secondary text-[#c4cbe0]'
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                      creatineTaken
                        ? 'bg-[#2dd4a8] text-[#081e18]'
                        : 'border border-white/[0.18] bg-[#131621] text-transparent'
                    }`}
                  >
                    <Check className="h-2.5 w-2.5 stroke-[3]" />
                  </span>
                  <span>肌酸</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSubView('analytics')}
                  className="btn-secondary inline-flex min-h-[44px] min-w-[44px] flex-1 items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs font-bold text-[#f7f8fc] sm:px-3"
                >
                  <span className="truncate">体重 / 肌群热力</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#ffb627]" />
                </button>
              </div>
            )}

            {/* V8 Post-Workout Summary Battle Report Card */}
            {todayLogs.length > 0 && (
              <section
                aria-label="训练结束总结战报卡"
                className="tactile-card space-y-3 rounded-2xl border-[#2dd4a8]/30 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="h-4 w-4 text-[#2dd4a8]" />
                    <h3 className="text-sm font-extrabold text-[#f7f8fc]">
                      今日训练战报卡
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleCopyWorkoutSummaryMarkdown()}
                      className="btn-secondary inline-flex min-h-[44px] touch-manipulation items-center gap-1 px-3 text-[11px] sm:min-h-[30px] sm:px-2.5"
                    >
                      {copiedSummary ? (
                        <Check className="h-3 w-3 text-[#3de0b6]" />
                      ) : (
                        <Copy className="h-3 w-3 text-[#c4cbe0]" />
                      )}
                      <span>{copiedSummary ? '已复制 MD' : '复制 Markdown'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSummaryExpanded((v) => !v)}
                      className="btn-mango inline-flex min-h-[44px] touch-manipulation items-center gap-1 px-3 text-[11px] font-extrabold sm:min-h-[30px] sm:px-2.5"
                    >
                      <span>{summaryExpanded ? '收起 AI 点评' : '发给 AI 点评'}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="tactile-well rounded-xl px-2.5 py-2 text-center">
                    <div className="text-[10.5px] text-[#98a2be]">总容量</div>
                    <div className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-[#f7f8fc]">
                      {workoutSummary.totalVolumeKg.toLocaleString()}
                      <span className="ml-0.5 text-[10px] text-[#98a2be]">kg</span>
                    </div>
                  </div>
                  <div className="tactile-well rounded-xl px-2.5 py-2 text-center">
                    <div className="text-[10.5px] text-[#98a2be]">总组数</div>
                    <div className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-[#3de0b6]">
                      {workoutSummary.totalSets} 组
                    </div>
                  </div>
                  <div className="tactile-well rounded-xl px-2.5 py-2 text-center">
                    <div className="text-[10.5px] text-[#98a2be]">PR 突破</div>
                    <div className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-[#ffc44d]">
                      {workoutSummary.prCount} 项
                    </div>
                  </div>
                </div>

                {workoutSummary.muscleGroups.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="text-[#98a2be]">覆盖肌群：</span>
                    {workoutSummary.muscleGroups.map((m) => (
                      <span
                        key={m}
                        className="rounded-md border border-[#2dd4a8]/30 bg-[#2dd4a8]/12 px-2 py-0.5 font-semibold text-[#8df5d8]"
                      >
                        {m}
                      </span>
                    ))}
                  </div>
                )}

                {summaryExpanded && (
                  <div className="border-t border-white/[0.08] pt-3">
                    <AiLaunchBar
                      prompt={workoutSummary.aiReviewPrompt}
                      pillar="fitness"
                      label="训练安排 AI 点评提示词"
                      compact
                      onOpenCheckout={onOpenCheckout}
                      onToast={onToast}
                      checkoutLabel="结账存档"
                    />
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      ) : (
        /* ================================================================== */
        /* SUB-VIEW 2: 肌群热力 & PR 殿堂 ('analytics')                        */
        /* ================================================================== */
        <div className="min-w-0 space-y-5">
          {/* Visualization 1: 近 7 天全身肌群负荷热力舱 */}
          <section
            aria-label="近 7 天全身肌群负荷热力舱"
            className="tactile-card rounded-2xl p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-extrabold tracking-tight text-[#f7f8fc]">
                  近 7 天全身肌群负荷热力舱
                </h2>
                <span className="rounded-full border border-[#2dd4a8]/35 bg-[#2dd4a8]/12 px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#3de0b6]">
                  合计 {muscleLoad7d.totalSets7d} 组
                </span>
              </div>

              <span className="font-mono text-[11px] font-semibold tabular-nums text-[#98a2be]">
                单部位周目标 {weeklyMuscleTargetSets} 组
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-center">
              {/* Interactive Full-Body Anatomy SVG Spotlight */}
              <div className="tactile-well flex flex-col justify-between gap-3 rounded-2xl p-3.5 lg:col-span-4">
                <MuscleAnatomySvg
                  exerciseSpec={null}
                  fallbackGroup={inspectedMuscle}
                  onSelectMuscleGroup={handleSelectInspectedMuscle}
                />

                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#1d202e] px-3 py-2 text-xs">
                  <span className="font-bold text-[#f7f8fc]">
                    检视：{EXERCISE_MUSCLE_GROUP_META[inspectedMuscle].label}部
                  </span>
                  <span className="font-mono font-bold tabular-nums text-[#ffc857]">
                    {muscleLoad7d.setsMap[inspectedMuscle]}/{weeklyMuscleTargetSets} 组
                  </span>
                </div>
              </div>

              {/* 6-Muscle Volume & Recovery Progress Matrix */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:col-span-8">
                {muscleLoad7d.items.map((item) => {
                  const isInspected = inspectedMuscle === item.group;
                  const statusLabel =
                    item.status === 'cleared'
                      ? '周目标达成'
                      : item.status === 'active'
                        ? '稳步刺激'
                        : '待激活 0组';

                  return (
                    <div
                      key={item.group}
                      onClick={() => setManualInspectedMuscle(item.group)}
                      className={`tactile-well flex min-w-0 cursor-pointer flex-col justify-between gap-2.5 rounded-xl p-3 transition ${
                        isInspected
                          ? 'ring-1 ring-[#ff5c5c]/60'
                          : 'hover:border-white/[0.15]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          aria-pressed={isInspected}
                          onClick={(e) => {
                            e.stopPropagation();
                            setManualInspectedMuscle(item.group);
                          }}
                          className="inline-flex min-h-[40px] min-w-[40px] items-center gap-2 text-left sm:min-h-0 sm:min-w-0"
                        >
                          <span className="text-sm font-extrabold text-[#f7f8fc]">
                            {item.label}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${
                              item.status === 'cleared'
                                ? 'border-[#2dd4a8]/40 bg-[#2dd4a8]/15 text-[#3de0b6]'
                                : item.status === 'active'
                                  ? 'border-[#ffb627]/40 bg-[#ffb627]/15 text-[#ffd170]'
                                  : 'border-white/[0.1] bg-white/[0.04] text-[#98a2be]'
                            }`}
                          >
                            {statusLabel}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTrainMuscleGroup(item.group);
                          }}
                          className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2.5 text-[11px] font-bold text-[#f7f8fc] sm:min-h-0 sm:min-w-0 sm:h-7"
                        >
                          <span>去练该部位</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className={`h-full rounded-full transition-[width] duration-300 ${
                              item.status === 'cleared'
                                ? 'bg-gradient-to-r from-[#1eb88f] to-[#3de0b6]'
                                : item.status === 'active'
                                  ? 'bg-gradient-to-r from-[#ffb627] to-[#ff5c5c]'
                                  : 'bg-transparent'
                            }`}
                            style={{
                              width:
                                item.sets > 0
                                  ? `${Math.max(8, item.percent)}%`
                                  : '0%',
                            }}
                          />
                        </div>
                        <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums text-[#c4cbe0]">
                          {item.sets}/{weeklyMuscleTargetSets}组
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Bottom 2-Column Grid: PR Hall of Fame + Full BodyAndSuppsCard */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
            {/* Visualization 2: 个人力量 PR 殿堂 */}
            <section
              aria-label="个人力量 PR 殿堂"
              className="tactile-card rounded-2xl p-4 sm:p-5 lg:col-span-7"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[15px] font-extrabold tracking-tight text-[#f7f8fc]">
                    个人力量 PR 殿堂
                  </h2>
                  {prHallOfFame.items.length > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#ffb627]/40 bg-[#ffb627]/14 px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#ffd170]">
                      <Trophy className="h-3 w-3 text-[#ffb627]" />
                      <span>Top {prHallOfFame.items.length}</span>
                    </span>
                  )}
                </div>

                <span className="text-[11px] font-medium text-[#98a2be]">
                  按 Epley 估算 1RM 排序
                </span>
              </div>

              {prHallOfFame.items.length === 0 ? (
                <div className="tactile-well mt-4 flex flex-col items-center justify-center gap-3 rounded-2xl px-4 py-7 text-center">
                  <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#ffb627]/35 bg-[#ffb627]/12 text-[#ffb627]">
                    <Trophy className="h-5 w-5" />
                  </span>
                  <p className="max-w-sm text-xs leading-relaxed text-[#c4cbe0]">
                    在训练舱记下第一组动作后，系统将自动追踪并点亮你的力量 1RM 殿堂
                  </p>
                  <button
                    type="button"
                    onClick={() => setSubView('workout')}
                    className="btn-primary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-4 text-xs sm:min-h-0 sm:min-w-0 sm:h-9"
                  >
                    <Dumbbell className="h-3.5 w-3.5" />
                    <span>前往今日训练舱</span>
                  </button>
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {prHallOfFame.items.map(({ log, est1RM }, idx) => {
                    const barPct =
                      prHallOfFame.max1RM > 0 && est1RM > 0
                        ? Math.max(
                            12,
                            Math.round((est1RM / prHallOfFame.max1RM) * 100),
                          )
                        : 12;
                    return (
                      <div
                        key={`${log.id || log.exercise_name}-${idx}`}
                        className="tactile-well flex min-w-0 flex-col justify-between gap-2 rounded-xl p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-extrabold tabular-nums ${
                                  idx === 0
                                    ? 'bg-[#ffb627]/20 text-[#ffd170]'
                                    : idx === 1
                                      ? 'bg-[#4da6ff]/18 text-[#8ac6ff]'
                                      : idx === 2
                                        ? 'bg-[#2dd4a8]/18 text-[#74edd0]'
                                        : 'bg-white/[0.06] text-[#98a2be]'
                                }`}
                              >
                                #{idx + 1}
                              </span>
                              <h3 className="truncate text-[13.5px] font-extrabold text-[#f7f8fc]">
                                {log.exercise_name}
                              </h3>
                            </div>
                            <p className="mt-1 font-mono text-[11px] font-semibold tabular-nums text-[#aeb6cc]">
                              最佳组 {formatLiftDisplay(log.weight_kg, log.reps)}
                            </p>
                          </div>

                          <span className="shrink-0 font-mono text-xs font-extrabold tabular-nums text-[#ffc857]">
                            {est1RM > 0
                              ? `1RM ${formatKg(est1RM)} kg`
                              : `自重 ${log.reps} 次`}
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#ffb627] to-[#ff5c5c]"
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                          <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-[#98a2be]">
                            {log.log_date}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Full Supplements + Bodyweight + 30-Day Mint Sparkline */}
            <div className="min-w-0 lg:col-span-5">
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
        </div>
      )}
    </div>
  );
});
