'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  Dumbbell,
  Loader2,
  Play,
  ReceiptText,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Trophy,
} from 'lucide-react';
import { computeWorkoutSessionSummary } from '@/lib/fitness-overload';
import { AiLaunchBar } from '@/components/AiLaunchBar';
import { PillarCueStrip } from '@/components/PillarCueStrip';
import { triggerParticleBurst } from '@/components/motion/MotionPrimitives';
import { SegmentedTabs } from '@/components/ui/SegmentedTabs';
import { MoreMenu, type MoreMenuItem } from '@/components/ui/MoreMenu';
import { PageHeroBanner } from '@/components/page-chrome/PageHeroBanner';
import { PillarMetricStrip } from '@/components/page-chrome/PillarMetricStrip';
import {
  PastelBentoGrid,
  V12EmptyStateCard,
} from '@/components/page-chrome/PastelBentoGrid';
import {
  V12_ASSETS,
  V12_HERO_THEMES,
  V12_PAGE_BENTO_BLUEPRINTS,
  computeFitnessRings,
} from '@/lib/page-registry';
import { useRememberedSubTab } from '@/lib/use-subtab';
import {
  copyTextToClipboard,
  formatShortWeekday,
  formatTimeHHMM,
  getTodaySGT,
} from '@/lib/ui-meta';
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
  WorkoutSplitType,
} from '@/types/compound';
import { savePersistedSyncStatus } from '@/components/sidebar/useSidebarContext';
import { emitMilestoneFeedback } from '@/lib/milestone-feedback';
import { FlameStreakSvg } from '@/components/TactileIcons';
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
  EXERCISE_LIBRARY,
  EXERCISE_MUSCLE_GROUP_META,
  EXERCISE_MUSCLE_GROUP_ORDER,
  SPLIT_META,
  SPLIT_SCHEME_GROUPS,
  aggregateMuscleLoadByDateWindow,
  calcEpley1RM,
  calcEpley1RMRaw,
  formatKg,
  formatLiftDisplay,
  getSplitSchemeForType,
  isWorkoutSplitType,
  lookupExerciseSpec,
  mapSplitToMuscleGroup,
  type CreateWorkoutLogExtendedResponse,
  type ExerciseMuscleGroup,
  type ExerciseSpec,
  type FitnessOverviewData,
  type SplitPresetScheme,
  type UpsertFitnessDailyExtendedResponse,
} from '@/lib/fitness-meta';
import { RestTimerCard } from '@/components/fitness/RestTimerCard';
import { startGlobalRestTimer } from '@/lib/rest-timer-store';
import { LiftPRLogger } from '@/components/fitness/LiftPRLogger';
import { BodyAndSuppsCard } from '@/components/fitness/BodyAndSuppsCard';

type FitnessLibraryPanel = 'encyclopedia' | 'pr_body';

function getSevenDaysAgoDate(todayIso: string): string {
  const parts = todayIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return todayIso;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - 6));
  return dt.toISOString().slice(0, 10);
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

  const [subView, setSubView] = useRememberedSubTab('fitness');
  const [libraryPanel, setLibraryPanel] =
    useState<FitnessLibraryPanel>('encyclopedia');
  const [manualScheme, setManualScheme] = useState<SplitPresetScheme | null>(
    null,
  );
  const [manualSplit, setManualSplit] = useState<WorkoutSplitType | null>(null);
  const [manualInspectedMuscle, setManualInspectedMuscle] =
    useState<ExerciseMuscleGroup | null>(null);

  const [savingSplit, setSavingSplit] = useState(false);
  const [savingSupps, setSavingSupps] = useState(false);
  const [savingWeight, setSavingWeight] = useState(false);

  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [libraryMuscle, setLibraryMuscle] = useState<
    'all' | ExerciseMuscleGroup
  >('all');
  const [librarySearch, setLibrarySearch] = useState('');
  const [libraryLimit, setLibraryLimit] = useState(6);
  const [selectedLibrarySpec, setSelectedLibrarySpec] =
    useState<ExerciseSpec | null>(EXERCISE_LIBRARY[0] ?? null);
  const [externalExercise, setExternalExercise] = useState<{
    name: string;
    seq: number;
  } | null>(null);
  const [confirmDeleteLogId, setConfirmDeleteLogId] = useState<string | null>(
    null,
  );
  const [deletingLogId, setDeletingLogId] = useState<string | null>(null);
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

  const triggerRestTimer = useCallback(
    (scrollIntoView = false) => {
      // P0-20: 直接写入顶层全局 Store（不留陈旧 restTrigger 状态，切子标签/主栏目零重放、不断电）
      startGlobalRestTimer(activeExerciseInfo.spec?.restSeconds ?? undefined, {
        keepAsPreset: false,
        exerciseName: activeExerciseInfo.name,
      });
      if (
        scrollIntoView &&
        restSectionRef.current &&
        restSectionRef.current.offsetHeight > 0
      ) {
        const reduceMotion = window.matchMedia(
          '(prefers-reduced-motion: reduce)',
        ).matches;
        restSectionRef.current.scrollIntoView({
          behavior: reduceMotion ? 'auto' : 'smooth',
          block: 'nearest',
        });
      }
    },
    [activeExerciseInfo.name, activeExerciseInfo.spec?.restSeconds],
  );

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
          undefined,
          'error',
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
      onToast(`今日分化已保存：${SPLIT_META[split].label}日`, undefined, 'success');
    } catch {
      rollbackSplit();
      onToast('网络异常，今日分化保存失败', undefined, 'error');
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
          undefined,
          'error',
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
        triggerParticleBurst(null, { count: 14, tone: 'mint' });
        onToast('蛋白粉 + 肌酸双补剂达成', data.xp_earned);
      } else {
        onToast(
          `${label}${nextVal ? '打卡成功' : '已取消'}`,
          undefined,
          nextVal ? 'success' : 'info',
        );
      }
    } catch {
      rollbackSupplement();
      onToast('网络异常，补剂状态未能同步', undefined, 'error');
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
          undefined,
          'error',
        );
        return;
      }

      invalidateApiCache([
        API_CACHE_KEYS.fitnessOverview,
        API_CACHE_KEYS.weeklyInsights,
      ]);
      onToast(`今日体重已记录：${formatKg(kg)} kg`, undefined, 'success');
      await fetchOverview(true, true);
    } catch {
      onToast('网络异常，体重保存失败', undefined, 'error');
    } finally {
      setSavingWeight(false);
    }
  };

  const handleLogSubmitted = useCallback(
    async (res: CreateWorkoutLogExtendedResponse) => {
      triggerParticleBurst(null, {
        count: res.grand_slam_triggered || res.log?.is_pr ? 18 : 12,
        tone: res.log?.is_pr ? 'celebration' : 'mint',
      });
      if (autoRestAfterLog) {
        triggerRestTimer(false);
      }
      emitMilestoneFeedback(res);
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
    [autoRestAfterLog, fetchOverview, onRefresh, triggerRestTimer],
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
            undefined,
            'error',
          );
          return;
        }

        onToast('已删除该条训练记录', undefined, 'success');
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
        onToast('网络异常，删除失败', undefined, 'error');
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
  // 优先消费服务端基于全量近 7 天日志聚合的 muscle_load_7d，彻底避免 recent_logs 30 行截断失真
  const muscleLoad7d = useMemo(() => {
    const serverSets = overview?.muscle_load_7d?.sets_by_group;
    let setsMap: Record<ExerciseMuscleGroup, number>;
    let totalSets7d: number;

    if (serverSets) {
      setsMap = {
        chest: serverSets.chest ?? 0,
        back: serverSets.back ?? 0,
        legs: serverSets.legs ?? 0,
        shoulders: serverSets.shoulders ?? 0,
        arms: serverSets.arms ?? 0,
        core: serverSets.core ?? 0,
      };
      totalSets7d = EXERCISE_MUSCLE_GROUP_ORDER.reduce(
        (acc, g) => acc + setsMap[g],
        0,
      );
    } else {
      const baseDate = overview?.date ?? getTodaySGT();
      const sevenDaysAgoDate =
        overview?.recent_splits_7d[0]?.date ?? getSevenDaysAgoDate(baseDate);
      const fallback = aggregateMuscleLoadByDateWindow(
        [...todayLogs, ...(overview?.recent_logs ?? [])],
        sevenDaysAgoDate,
        baseDate,
      );
      setsMap = fallback.sets_by_group;
      totalSets7d = fallback.total_sets;
    }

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
    if (typeof window !== 'undefined' && window.scrollY > 120) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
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
      onToast('已复制今日训练战报 Markdown', undefined, 'success');
    } else {
      onToast('复制失败，请检查剪贴板权限', undefined, 'error');
    }
  }

  const filteredLibrary = useMemo(() => {
    const q = librarySearch.trim().toLowerCase();
    return EXERCISE_LIBRARY.filter((spec) => {
      if (libraryMuscle !== 'all' && spec.muscleGroup !== libraryMuscle) {
        return false;
      }
      if (!q) return true;
      return `${spec.name} ${spec.primaryMuscle} ${spec.secondaryMuscles} ${EXERCISE_MUSCLE_GROUP_META[spec.muscleGroup].label}`
        .toLowerCase()
        .includes(q);
    });
  }, [libraryMuscle, librarySearch]);

  const handleUseLibraryExercise = (spec: ExerciseSpec) => {
    setSelectedLibrarySpec(spec);
    const targetSplit = mapMuscleGroupToSplit(spec.muscleGroup, splitScheme);
    if (targetSplit !== selectedSplit) {
      setManualSplit(targetSplit);
    }
    setExternalExercise((prev) => ({
      name: spec.name,
      seq: (prev?.seq ?? 0) + 1,
    }));
    setSubView('workout');
    if (typeof window !== 'undefined' && window.scrollY > 120) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    onToast(`已载入「${spec.name}」到今日开练`);
  };

  async function handleConfirmDeleteReportLog(id: string) {
    setDeletingLogId(id);
    try {
      await handleDeleteLog(id);
      setConfirmDeleteLogId(null);
    } finally {
      setDeletingLogId(null);
    }
  }

  const fitnessMoreItems: MoreMenuItem[] = [
    {
      id: 'quick-checkout',
      label: '10 秒健身快记入账',
      badge: '快记',
      badgeTone: 'amber',
      icon: <ReceiptText className="h-3.5 w-3.5 text-amber-ink" />,
      onClick: () => onOpenCheckout('fitness'),
    },
    {
      id: 'jump-library',
      label: '50 动作百科与解剖图',
      badge: `${EXERCISE_LIBRARY.length}动作`,
      icon: <BookOpen className="h-3.5 w-3.5 text-amber-ink" />,
      onClick: () => {
        setLibraryPanel('encyclopedia');
        setSubView('library');
      },
    },
    {
      id: 'jump-pr',
      label: '力量 PR 殿堂与体测',
      badge: prHallOfFame.items.length > 0 ? `${prHallOfFame.items.length}PR` : '体测',
      badgeTone: prHallOfFame.items.length > 0 ? 'amber' : 'default',
      icon: <Trophy className="h-3.5 w-3.5 text-mint-ink" />,
      onClick: () => {
        setLibraryPanel('pr_body');
        setSubView('library');
      },
    },
    {
      id: 'refresh',
      label: '刷新健身数据',
      icon: (
        <RefreshCw
          className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin text-mint-ink' : ''}`}
        />
      ),
      disabled: refreshing,
      onClick: () => {
        void (async () => {
          setRefreshing(true);
          await Promise.resolve(onRefresh());
          await fetchOverview(false, false);
        })();
      },
    },
  ];

  const todayExercisesCount = useMemo(
    () => new Set(todayLogs.map((l) => l.exercise_name)).size,
    [todayLogs],
  );
  const weeklyWorkoutsCount = useMemo(
    () =>
      (overview?.recent_splits_7d ?? []).filter(
        (d) => (d.sets_count ?? d.logs_count) > 0,
      ).length,
    [overview?.recent_splits_7d],
  );
  const supplementsTakenCount =
    (proteinTaken ? 1 : 0) + (creatineTaken ? 1 : 0);

  const fitnessRings = useMemo(() => {
    const base = computeFitnessRings({
      todaySets: todayTotalSets,
      targetSets: 12,
      exerciseLibraryCount: EXERCISE_LIBRARY.length,
      prCount: prHallOfFame.items.length,
      supplementsTaken: supplementsTakenCount,
    });
    return [
      {
        ...base[0],
        active: subView === 'workout',
        onClick: () => setSubView('workout'),
      },
      {
        ...base[1],
        active: subView === 'library',
        onClick: () => {
          setLibraryPanel('encyclopedia');
          setSubView('library');
        },
      },
      {
        ...base[2],
        active: subView === 'report',
        onClick: () => setSubView('report'),
      },
      {
        ...base[3],
        onClick: () => {
          if (!proteinTaken) {
            void handleToggleSupplement('protein_taken');
          } else if (!creatineTaken) {
            void handleToggleSupplement('creatine_taken');
          } else {
            setLibraryPanel('pr_body');
            setSubView('library');
          }
        },
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    creatineTaken,
    prHallOfFame.items.length,
    proteinTaken,
    subView,
    supplementsTakenCount,
    todayTotalSets,
  ]);

  return (
    <div className="min-w-0 space-y-1.5">
      {/* ================================================================== */}
      {/* 1. V12 EDITORIAL HERO BANNER (hero-fitness.webp)                   */}
      {/* ================================================================== */}
      <PageHeroBanner
        compact
        theme={V12_HERO_THEMES.fitness}
        ariaLabel="健身实战主视觉总览"
        title="健身实战"
        badge={isFitnessLit ? '今日已达标' : '记 1 组即达标'}
        heroMetric={`${todayTotalSets} 组`}
        heroMetricLabel="今日训练组数"
        extraBadges={
          todayPrCount > 0 ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#E6A94D]/22 px-2 py-0.5 font-mono text-[11px] font-semibold leading-tight tabular-nums text-[#FCE1A6]">
              <FlameStreakSvg className="h-3 w-3" />
              <span>{todayPrCount} PR</span>
            </span>
          ) : null
        }
        summary={
          <>
            <span>
              <strong className="font-bold text-white">{todayExercisesCount}</strong> 动作
            </span>
            <span aria-hidden="true" className="text-white/40">·</span>
            <span>
              本周 <strong className="font-bold text-white">{weeklyWorkoutsCount}</strong> 练
            </span>
            <span aria-hidden="true" className="text-white/40">·</span>
            <span>
              补剂打卡 <strong className="font-bold text-white">{supplementsTakenCount}</strong>/2
            </span>
          </>
        }
        warningText={overview?.warning ?? null}
        warningScope="fitness"
        actions={
          <>
            <button
              type="button"
              onClick={() => onStartFocus('fitness', 2)}
              title="2 分钟破冰热身倒计时"
              className="btn-mango v13-shimmer-border v13-jelly inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-xs font-bold sm:h-8 sm:min-h-[32px] wide:h-9 wide:min-h-[36px]"
            >
              <Play className="h-3 w-3 fill-current" aria-hidden="true" />
              <span>2m 热身</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (subView !== 'workout') {
                  setSubView('workout');
                } else {
                  onOpenCheckout('fitness');
                }
              }}
              title={
                subView !== 'workout'
                  ? '回到今日开练记录训练组'
                  : '10 秒健身快记（直接记入战利品流水）'
              }
              className="v13-jelly inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-white/15 px-3 text-xs font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_4px_12px_-6px_rgba(0,0,0,0.3)] sm:h-8 sm:min-h-[32px] wide:h-9 wide:min-h-[36px] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/24"
            >
              <ReceiptText className="h-3.5 w-3.5 text-[#FFD7CC]" aria-hidden="true" />
              <span>开始记录</span>
            </button>

            <MoreMenu
              variant="hero"
              items={fitnessMoreItems}
              ariaLabel="健身工作台更多操作"
            />
          </>
        }
      />

      {/* ================================================================== */}
      {/* 2. V12 FOUR-RING METRIC RHYTHM STRIP                               */}
      {/* ================================================================== */}
      <PillarMetricStrip
        compact
        tone="peach"
        ariaLabel="健身实战四维节奏圆环"
        items={fitnessRings}
      />

      {/* V8 Atomic Habits If-Then Trigger Cue */}
      <PillarCueStrip
        pillar="fitness"
        onStartFocus={onStartFocus}
        onOpenSettings={onOpenSettings}
      />

      {/* ================================================================== */}
      {/* 3. V9 3-TAB SEGMENTED SWITCHER + DESKTOP SPLIT CHIPS (1 CRISP ROW) */}
      {/* ================================================================== */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <SegmentedTabs
          idPrefix="fitness-view"
          ariaLabel="体能健身子视图切换"
          value={subView}
          onChange={setSubView}
          fullWidthOnMobile
          items={[
            {
              id: 'workout',
              label: '今日开练',
              icon: <Dumbbell className="h-3.5 w-3.5" />,
              badge: todayTotalSets > 0 ? `${todayTotalSets}组` : '0组',
              badgeTone: todayTotalSets > 0 ? 'mint' : 'muted',
            },
            {
              id: 'library',
              label: '动作与 PR',
              icon: <BookOpen className="h-3.5 w-3.5" />,
              badge:
                prHallOfFame.items.length > 0
                  ? `${prHallOfFame.items.length}PR`
                  : `${EXERCISE_LIBRARY.length}动作`,
              badgeTone: prHallOfFame.items.length > 0 ? 'amber' : 'default',
            },
            {
              id: 'report',
              label: '训练战报',
              icon: <Activity className="h-3.5 w-3.5" />,
              badge:
                muscleLoad7d.totalSets7d > 0
                  ? `${muscleLoad7d.totalSets7d}组`
                  : '7日',
              badgeTone: muscleLoad7d.totalSets7d > 0 ? 'default' : 'muted',
            },
          ]}
        />

        {/* Desktop & Mobile Split Selector + Scheme Rocker (merged onto same row on lg+ for <=830px 1-screen fit) */}
        <div className="flex w-full flex-wrap items-center justify-between gap-1.5 lg:w-auto lg:justify-end">
          {subView === 'workout' && (
            <div className="grid flex-1 grid-cols-4 gap-1 sm:max-w-[300px] lg:w-[270px] lg:flex-none">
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
                    className={`flex min-h-[40px] items-center justify-center gap-0.5 rounded-xl px-1.5 text-xs font-semibold transition active:translate-y-[1px] sm:h-8 sm:min-h-0 sm:px-2 ${
                      isSelected
                        ? hasSetsToday
                          ? 'bg-tint-mint text-ink ring-1 ring-mint-accent/55'
                          : 'bg-tint-coral text-ink ring-1 ring-coral-accent/50'
                        : 'tactile-card text-ink-2 hover:bg-surface-raised hover:text-ink'
                    }`}
                  >
                    <span className="truncate">{meta.label}</span>
                    {hasSetsToday ? (
                      <span className="rounded-full bg-mint-accent/20 px-1.5 py-0 font-mono text-[9.5px] font-bold tabular-nums text-mint-ink">
                        {splitSetsToday}
                      </span>
                    ) : isRecommendedToday ? (
                      <span className="rounded-full bg-amber-accent/20 px-1.5 py-0 text-[9px] font-bold text-amber-ink">
                        推
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}

          {/* Compact Scheme Rocker: 四分化 / 推拉腿 */}
          <div
            role="group"
            aria-label="训练分化方案切换"
            className="tactile-well inline-flex shrink-0 rounded-xl p-1"
          >
            <button
              type="button"
              onClick={() => setManualScheme('bro4')}
              aria-pressed={splitScheme === 'bro4'}
              className={`v13-jelly min-h-[40px] whitespace-nowrap rounded-lg px-2 text-[11px] font-semibold sm:h-7 sm:min-h-0 sm:px-2.5 ${
                splitScheme === 'bro4'
                  ? 'segmented-pill-active text-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              四分化
            </button>
            <button
              type="button"
              onClick={() => setManualScheme('ppl')}
              aria-pressed={splitScheme === 'ppl'}
              className={`v13-jelly min-h-[40px] whitespace-nowrap rounded-lg px-2 text-[11px] font-semibold sm:h-7 sm:min-h-0 sm:px-2.5 ${
                splitScheme === 'ppl'
                  ? 'segmented-pill-active text-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              推拉腿
            </button>
          </div>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="flex items-center justify-between gap-2.5 rounded-xl border border-coral-accent/40 bg-coral-accent/14 px-3.5 py-2.5 text-xs font-medium text-coral-ink">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-coral-ink" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchOverview(false)}
            className="btn-primary inline-flex min-h-[36px] shrink-0 items-center justify-center whitespace-nowrap px-3 text-xs sm:h-8 sm:min-h-0"
          >
            重试
          </button>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 1: 今日开练 ('workout', Default — Compact Split Chips + 2-Col)  */}
      {/* ================================================================== */}
      {subView === 'workout' ? (
        <div
          role="tabpanel"
          id="fitness-view-panel-workout"
          aria-labelledby="fitness-view-tab-workout"
          className="pb-mobile-fitness-workout space-y-1.5 wide:space-y-2"
        >
          {/* 2-Column Desktop (Left Sticky RestTimer + Supps, Right Compact LiftPRLogger) */}
          <div className="flex flex-col gap-2 lg:grid lg:grid-cols-12 lg:items-start lg:gap-2.5 wide:gap-3">
            {/* Right Column on Desktop / First on Mobile */}
            <div className="order-1 min-w-0 lg:order-2 lg:col-span-7">
              {loading && !overview ? (
                <div className="tactile-card h-80 animate-pulse rounded-2xl" />
              ) : (
                <LiftPRLogger
                  compact
                  hideTodayLogList
                  selectedSplit={selectedSplit}
                  todayLogs={todayLogs}
                  recentLogs={overview?.recent_logs ?? []}
                  exerciseHistoryMap={overview?.exerciseHistoryMap ?? {}}
                  autoRestAfterLog={autoRestAfterLog}
                  externalSelectedExercise={externalExercise}
                  onOpenReport={() => setSubView('report')}
                  onActiveExerciseChange={handleActiveExerciseChange}
                  onStartRestTimer={handleStartRestTimer}
                  onLogSubmitted={handleLogSubmitted}
                  onDeleteLog={handleDeleteLog}
                  onToast={onToast}
                />
              )}
            </div>

            {/* Left Sticky Column on Desktop: RestTimerCard (First-Screen Visible) + Compact Supps Strip */}
            <div className="order-2 min-w-0 space-y-1.5 lg:order-1 lg:col-span-5 lg:sticky lg:top-4 wide:space-y-2">
              <div ref={restSectionRef}>
                <RestTimerCard
                  compact
                  mobileStickyBar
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
                />
              </div>

              {!(loading && !overview) && (
                <div
                  aria-label="快捷补剂打卡与身体数据入口"
                  className="tactile-card flex items-center gap-1.5 rounded-[20px] p-1.5 wide:p-2"
                >
                  <button
                    type="button"
                    role="switch"
                    aria-checked={proteinTaken}
                    disabled={savingSupps}
                    onClick={() => void handleToggleSupplement('protein_taken')}
                    className={`inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition active:translate-y-[1px] disabled:opacity-60 lg:h-8 lg:min-h-0 wide:h-9 ${
                      proteinTaken
                        ? 'bg-tint-mint text-ink ring-1 ring-mint-accent/55'
                        : 'btn-secondary text-ink-2'
                    }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full ${
                        proteinTaken
                          ? 'bg-mint-accent text-[var(--ink-dark)]'
                          : 'border border-hairline-strong bg-well text-transparent'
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
                    className={`inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition active:translate-y-[1px] disabled:opacity-60 lg:h-8 lg:min-h-0 wide:h-9 ${
                      creatineTaken
                        ? 'bg-tint-mint text-ink ring-1 ring-mint-accent/55'
                        : 'btn-secondary text-ink-2'
                    }`}
                  >
                    <span
                      className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full ${
                        creatineTaken
                          ? 'bg-mint-accent text-[var(--ink-dark)]'
                          : 'border border-hairline-strong bg-well text-transparent'
                      }`}
                    >
                      <Check className="h-2.5 w-2.5 stroke-[3]" />
                    </span>
                    <span>肌酸</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setLibraryPanel('encyclopedia');
                      setSubView('library');
                      if (typeof window !== 'undefined' && window.scrollY > 120) {
                        window.scrollTo({ top: 0, behavior: 'instant' });
                      }
                    }}
                    className="btn-secondary inline-flex min-h-[40px] flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold text-ink lg:h-8 lg:min-h-0 wide:h-9"
                  >
                    <span className="truncate">动作百科 / PR</span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-amber-ink" />
                  </button>
                </div>
              )}

              {/* Desktop Left-Column Recent Log Summary (balances left & right column heights without adding right-column overflow) */}
              {!(loading && !overview) && todayLogs.length > 0 && (
                <section
                  aria-label="今日已记训练速览"
                  className="tactile-card hidden rounded-[20px] p-2.5 lg:block"
                >
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <span className="text-xs font-bold text-ink">
                      今日已记{' '}
                      <span className="font-mono tabular-nums text-mint-ink">
                        {todayLogs.length}
                      </span>{' '}
                      条 ·{' '}
                      <span className="font-mono tabular-nums text-ink-2">
                        {todayTotalSets} 组
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setSubView('report')}
                      className="inline-flex items-center gap-0.5 rounded-lg px-1.5 py-0.5 text-[11px] font-bold text-amber-ink transition hover:bg-[var(--surface-tint-hover)]"
                    >
                      <span>看战报</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                  <ul className="mt-1.5 space-y-1">
                    {todayLogs.slice(0, 3).map((log, idx) => (
                      <li
                        key={log.id}
                        className={`tactile-well items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-[11.5px] ${
                          idx === 2 ? 'hidden wide:flex' : 'flex'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate font-semibold text-ink">
                            {log.exercise_name}
                          </span>
                          {log.is_pr && (
                            <span className="shrink-0 rounded-full bg-amber-accent/18 px-1.5 py-0 font-mono text-[9.5px] font-bold text-amber-ink">
                              PR
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-ink-2">
                          {formatLiftDisplay(log.weight_kg, log.reps)}
                          {log.sets > 1 ? ` ×${log.sets}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          </div>

          {/* V12 Pastel 3D Bento Row (PR Report / 50 Exercise Library / PR Hall & Body) */}
          <PastelBentoGrid
            compact
            sectionLabel={null}
            ariaLabel="体能健身其他视图直达"
            columns={3}
            items={[
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.fitness[0].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.fitness[0].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.fitness[0].defaultSubtitle,
                badge:
                  muscleLoad7d.totalSets7d > 0
                    ? `${muscleLoad7d.totalSets7d} 组`
                    : '战报',
                badgeTone: muscleLoad7d.totalSets7d > 0 ? 'mint' : 'muted',
                tone: V12_PAGE_BENTO_BLUEPRINTS.fitness[0].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.fitness[0].iconSrc,
                onClick: () => setSubView('report'),
              },
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.fitness[1].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.fitness[1].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.fitness[1].defaultSubtitle,
                badge: `${EXERCISE_LIBRARY.length} 动作`,
                badgeTone: 'default',
                tone: V12_PAGE_BENTO_BLUEPRINTS.fitness[1].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.fitness[1].iconSrc,
                onClick: () => {
                  setLibraryPanel('encyclopedia');
                  setSubView('library');
                },
              },
              {
                id: V12_PAGE_BENTO_BLUEPRINTS.fitness[2].id,
                title: V12_PAGE_BENTO_BLUEPRINTS.fitness[2].title,
                subtitle: V12_PAGE_BENTO_BLUEPRINTS.fitness[2].defaultSubtitle,
                badge:
                  prHallOfFame.items.length > 0
                    ? `${prHallOfFame.items.length} PR`
                    : `补剂 ${supplementsTakenCount}/2`,
                badgeTone: prHallOfFame.items.length > 0 ? 'amber' : 'default',
                tone: V12_PAGE_BENTO_BLUEPRINTS.fitness[2].tone,
                iconSrc: V12_PAGE_BENTO_BLUEPRINTS.fitness[2].iconSrc,
                onClick: () => {
                  setLibraryPanel('pr_body');
                  setSubView('library');
                },
              },
            ]}
          />
        </div>
      ) : (
        <div
          role="tabpanel"
          id="fitness-view-panel-workout"
          aria-labelledby="fitness-view-tab-workout"
          hidden
        />
      )}

      {/* ================================================================== */}
      {/* TAB 2: 动作与 PR ('library' — 50 动作百科 + 体重补剂 + PR 殿堂)      */}
      {/* ================================================================== */}
      {subView === 'library' ? (
        <div
          role="tabpanel"
          id="fitness-view-panel-library"
          aria-labelledby="fitness-view-tab-library"
          className="min-w-0 space-y-2 wide:space-y-3"
        >
          {/* Compact 2-Section Inner Switcher (Keeps 375px <= 2 screens & 1280x800 <= 1 screen) */}
          <div
            role="group"
            aria-label="动作与 PR 分区切换"
            className="tactile-well grid grid-cols-2 gap-1 rounded-xl p-1 sm:inline-flex"
          >
            <button
              type="button"
              aria-pressed={libraryPanel === 'encyclopedia'}
              onClick={() => setLibraryPanel('encyclopedia')}
              className={`v13-jelly inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold sm:h-7 sm:min-h-0 wide:h-8 ${
                libraryPanel === 'encyclopedia'
                  ? 'segmented-pill-active text-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <span>动作百科 &amp; 解剖图</span>
              <span className="rounded-full bg-[var(--surface-tint-badge)] px-1.5 py-0.5 font-mono text-[10px] font-extrabold leading-none tabular-nums text-ink-2">
                {EXERCISE_LIBRARY.length}
              </span>
            </button>
            <button
              type="button"
              aria-pressed={libraryPanel === 'pr_body'}
              onClick={() => setLibraryPanel('pr_body')}
              className={`v13-jelly inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold sm:h-7 sm:min-h-0 wide:h-8 ${
                libraryPanel === 'pr_body'
                  ? 'segmented-pill-active text-ink'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <span>PR 殿堂 &amp; 体重补剂</span>
              <span className="rounded-full bg-amber-accent/18 px-1.5 py-0.5 font-mono text-[10px] font-extrabold leading-none tabular-nums text-amber-ink">
                {prHallOfFame.items.length}PR
              </span>
            </button>
          </div>

          {libraryPanel === 'encyclopedia' && (
          <section
            aria-label="50 动作百科与解剖图"
            className="tactile-card space-y-2.5 rounded-2xl p-3 sm:space-y-2 sm:p-3 wide:space-y-3.5 wide:p-4"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-extrabold text-ink">
                  动作百科 ({EXERCISE_LIBRARY.length} 动作)
                </h2>
                <div className="flex flex-wrap gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setLibraryMuscle('all');
                      setLibraryLimit(6);
                    }}
                    className={`v13-jelly min-h-[40px] min-w-[44px] rounded-lg px-2.5 text-[11px] font-bold sm:h-7 sm:min-h-0 sm:min-w-0 sm:px-2 ${
                      libraryMuscle === 'all'
                        ? 'bg-amber-accent/18 text-amber-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                        : 'v13-tonal-chip'
                    }`}
                  >
                    全部
                  </button>
                  {EXERCISE_MUSCLE_GROUP_ORDER.map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => {
                        setLibraryMuscle(g);
                        setLibraryLimit(6);
                      }}
                      className={`v13-jelly min-h-[40px] min-w-[40px] rounded-lg px-2.5 text-[11px] font-bold sm:h-7 sm:min-h-0 sm:min-w-0 sm:px-2 ${
                        libraryMuscle === g
                          ? 'bg-amber-accent/18 text-amber-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                          : 'v13-tonal-chip'
                      }`}
                    >
                      {EXERCISE_MUSCLE_GROUP_META[g].label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative w-full sm:w-48">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                <input
                  type="search"
                  value={librarySearch}
                  onChange={(e) => {
                    setLibrarySearch(e.target.value);
                    setLibraryLimit(6);
                  }}
                  placeholder="搜索动作或肌群…"
                  aria-label="搜索动作百科"
                  className="input-obsidian min-h-[40px] w-full rounded-xl pl-8 pr-3 text-xs sm:h-8 sm:min-h-0"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-start wide:gap-3.5">
              {/* Left Anatomy Spotlight */}
              <div className="tactile-well flex flex-col justify-between gap-1.5 rounded-2xl p-2.5 lg:col-span-4 wide:gap-2.5 wide:p-3">
                <MuscleAnatomySvg
                  exerciseSpec={selectedLibrarySpec}
                  fallbackGroup={
                    libraryMuscle === 'all' ? 'chest' : libraryMuscle
                  }
                  onSelectMuscleGroup={(g) => setLibraryMuscle(g)}
                />
                {selectedLibrarySpec && (
                  <div className="space-y-1 rounded-xl bg-surface p-2 text-xs shadow-[0_2px_10px_-4px_rgba(29,62,66,0.12),inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.07)] wide:space-y-1.5 wide:p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-extrabold text-ink">
                        {selectedLibrarySpec.name}
                      </span>
                      <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-amber-ink">
                        {selectedLibrarySpec.repRange} · 休{selectedLibrarySpec.restSeconds}s
                      </span>
                    </div>
                    <p className="text-[11px] text-ink-2">
                      主练：{selectedLibrarySpec.primaryMuscle}
                    </p>
                    <p className="line-clamp-2 text-[11px] leading-snug text-ink-muted">
                      {selectedLibrarySpec.cue}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        handleUseLibraryExercise(selectedLibrarySpec)
                      }
                      className="btn-mango v13-jelly mt-0.5 flex min-h-[40px] w-full items-center justify-center gap-1 text-xs font-extrabold sm:h-7 sm:min-h-0 wide:h-8"
                    >
                      <Dumbbell className="h-3.5 w-3.5" />
                      <span>在今日开练中使用</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Right Exercise Cards List (progressive pagination, zero scroll trap) */}
              <div className="space-y-2 lg:col-span-8 wide:space-y-2.5">
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 wide:gap-2">
                  {filteredLibrary.slice(0, libraryLimit).map((spec) => {
                    const isActive = selectedLibrarySpec?.name === spec.name;
                    return (
                      <div
                        key={spec.name}
                        className={`tactile-well flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-xs transition wide:px-3 wide:py-2 ${
                          isActive ? 'ring-1 ring-amber-accent/50 bg-surface-raised' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedLibrarySpec(spec)}
                          className="min-h-[40px] min-w-0 flex-1 text-left sm:min-h-0"
                        >
                          <div className="truncate font-bold text-ink">
                            {spec.name}
                          </div>
                          <div className="mt-0.5 truncate text-[10.5px] text-ink-muted">
                            {spec.primaryMuscle} · {spec.repRange}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUseLibraryExercise(spec)}
                          className="btn-secondary v13-jelly inline-flex min-h-[40px] min-w-[48px] shrink-0 items-center justify-center px-2.5 text-[11px] font-bold sm:h-7 sm:min-h-0 sm:min-w-0"
                        >
                          开练
                        </button>
                      </div>
                    );
                  })}
                </div>
                {filteredLibrary.length > libraryLimit && (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-0">
                    <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                      已显示 {Math.min(libraryLimit, filteredLibrary.length)} / {filteredLibrary.length} 个动作
                    </span>
                    <button
                      type="button"
                      onClick={() => setLibraryLimit((n) => n + 12)}
                      className="btn-secondary v13-jelly min-h-[40px] rounded-lg px-3 text-[11px] font-bold sm:h-7 sm:min-h-0 wide:h-8"
                    >
                      展开更多 +12
                    </button>
                    <button
                      type="button"
                      onClick={() => setLibraryLimit(filteredLibrary.length)}
                      className="btn-tertiary min-h-[40px] rounded-lg px-2.5 text-[11px] sm:h-7 sm:min-h-0 wide:h-8"
                    >
                      查看全部
                    </button>
                  </div>
                )}
              </div>
            </div>
          </section>
          )}

          {/* Bottom 2-Column Grid: PR Hall of Fame + Full BodyAndSuppsCard */}
          {libraryPanel === 'pr_body' && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
            <section
              aria-label="个人力量 PR 殿堂"
              className="tactile-card rounded-2xl p-3.5 sm:p-4 lg:col-span-7"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm font-extrabold tracking-tight text-ink">
                    个人力量 PR 殿堂
                  </h2>
                  {prHallOfFame.items.length > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-accent/40 bg-amber-accent/14 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-amber-ink">
                      <Trophy className="h-3 w-3 text-amber-ink" />
                      <span>Top {prHallOfFame.items.length}</span>
                    </span>
                  )}
                </div>

                <span className="text-[11px] font-medium text-ink-muted">
                  按 Epley 估算 1RM 排序
                </span>
              </div>

              {prHallOfFame.items.length === 0 ? (
                <V12EmptyStateCard
                  compact
                  className="mt-3"
                  iconSrc={V12_ASSETS.iconTrophyPr}
                  tone="peach"
                  title="力量 PR 殿堂等待首条纪录"
                  description="在今日开练记下第一组动作后，系统将自动追踪并点亮你的力量 1RM 殿堂。"
                  actions={
                    <button
                      type="button"
                      onClick={() => {
                        setSubView('workout');
                        if (typeof window !== 'undefined' && window.scrollY > 120) {
                          window.scrollTo({ top: 0, behavior: 'instant' });
                        }
                      }}
                      className="btn-mango inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap px-4 text-xs font-extrabold sm:h-8 sm:min-h-0"
                    >
                      <Dumbbell className="h-3.5 w-3.5" />
                      <span>前往今日开练</span>
                    </button>
                  }
                />
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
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
                                    ? 'bg-amber-accent/20 text-amber-ink'
                                    : idx === 1
                                      ? 'bg-sky-accent/18 text-sky-ink'
                                      : idx === 2
                                        ? 'bg-mint-accent/18 text-mint-ink'
                                        : 'bg-[var(--surface-tint-soft)] text-ink-muted'
                                }`}
                              >
                                #{idx + 1}
                              </span>
                              <h3 className="truncate text-[13px] font-extrabold text-ink">
                                {log.exercise_name}
                              </h3>
                            </div>
                            <p className="mt-1 font-mono text-[11px] font-semibold tabular-nums text-ink-2">
                              最佳组 {formatLiftDisplay(log.weight_kg, log.reps)}
                            </p>
                          </div>

                          <span className="shrink-0 font-mono text-xs font-extrabold tabular-nums text-amber-ink">
                            {est1RM > 0
                              ? `1RM ${formatKg(est1RM)} kg`
                              : `自重 ${log.reps} 次`}
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-tint-soft)]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-amber-accent to-coral-accent"
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                          <span className="shrink-0 font-mono text-[10.5px] tabular-nums text-ink-muted">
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
          )}
        </div>
      ) : (
        <div
          role="tabpanel"
          id="fitness-view-panel-library"
          aria-labelledby="fitness-view-tab-library"
          hidden
        />
      )}

      {/* ================================================================== */}
      {/* TAB 3: 训练战报 ('report' — 今日记录 + 战报卡 + 7日轮换 + 肌群热力)   */}
      {/* ================================================================== */}
      {subView === 'report' ? (
        <div
          role="tabpanel"
          id="fitness-view-panel-report"
          aria-labelledby="fitness-view-tab-report"
          className="min-w-0 space-y-4"
        >
          {/* Top 2-Col: Today's Workout Log + Summary Battle Report Card */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
            {/* Today's Workout Logs */}
            <section
              aria-label="今日训练记录"
              className="tactile-card rounded-2xl p-3.5 sm:p-4 lg:col-span-7"
            >
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold text-ink">
                  今日训练记录
                </h2>
                <span className="font-mono text-xs font-semibold tabular-nums text-ink-2">
                  {todayLogs.length > 0
                    ? `${todayLogs.length} 条 · 共 ${todayTotalSets} 组`
                    : '等待第 1 组'}
                </span>
              </div>

              {todayLogs.length === 0 ? (
                <div className="tactile-well flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-3 text-xs text-ink-muted">
                  <span>今日尚未记录训练组</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSubView('workout');
                      if (typeof window !== 'undefined' && window.scrollY > 120) {
                        window.scrollTo({ top: 0, behavior: 'instant' });
                      }
                    }}
                    className="btn-secondary min-h-[40px] px-3 text-xs font-bold text-ink sm:min-h-[34px]"
                  >
                    去开练
                  </button>
                </div>
              ) : (
                <ul className="space-y-2">
                  {todayLogs.map((log) => {
                    const est1RM = calcEpley1RM(log.weight_kg, log.reps);
                    const isConfirming = confirmDeleteLogId === log.id;
                    const isDeleting = deletingLogId === log.id;

                    return (
                      <li
                        key={log.id}
                        className={`tactile-well flex items-center justify-between gap-2 rounded-xl px-3 py-2 ${
                          log.is_pr ? 'border-amber-accent/35' : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="truncate text-xs font-bold text-ink">
                              {log.exercise_name}
                            </span>
                            {log.is_pr && (
                              <span className="rounded bg-amber-accent/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-ink">
                                PR
                              </span>
                            )}
                            <span className="font-mono text-xs font-bold tabular-nums text-ink">
                              {formatLiftDisplay(log.weight_kg, log.reps)}
                            </span>
                            {log.sets > 1 && (
                              <span className="rounded bg-mint-accent/14 px-1.5 py-0.5 font-mono text-[10.5px] font-bold tabular-nums text-mint-ink">
                                ×{log.sets}组
                              </span>
                            )}
                            {est1RM > 0 && (
                              <span className="font-mono text-[10.5px] tabular-nums text-ink-muted">
                                1RM {est1RM}kg
                              </span>
                            )}
                          </div>
                          {log.notes && (
                            <p className="mt-0.5 truncate text-[11px] text-ink-muted">
                              {log.notes}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="font-mono text-[10.5px] tabular-nums text-ink-muted">
                            {formatTimeHHMM(log.created_at)}
                          </span>
                          {isConfirming ? (
                            <>
                              <button
                                type="button"
                                disabled={isDeleting}
                                onClick={() =>
                                  void handleConfirmDeleteReportLog(log.id)
                                }
                                className="btn-primary min-h-[40px] px-2.5 text-[11px] sm:h-7 sm:min-h-0"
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
                                onClick={() => setConfirmDeleteLogId(null)}
                                className="btn-secondary min-h-[40px] px-2 text-[11px] sm:h-7 sm:min-h-0"
                              >
                                取消
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteLogId(log.id)}
                              aria-label={`删除 ${log.exercise_name} 记录`}
                              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-ink-muted hover:bg-coral-accent/16 hover:text-coral-ink sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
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

            {/* V8 Post-Workout Summary Battle Report Card */}
            <section
              aria-label="训练结束总结战报卡"
              className="tactile-card space-y-3 rounded-2xl border-mint-accent/30 p-3.5 sm:p-4 lg:col-span-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4 text-mint-ink" />
                  <h2 className="text-sm font-extrabold text-ink">
                    今日训练战报卡
                  </h2>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={todayLogs.length === 0}
                    onClick={() => void handleCopyWorkoutSummaryMarkdown()}
                    className="btn-secondary inline-flex min-h-[40px] items-center gap-1 px-2.5 text-[11px] disabled:opacity-45 sm:min-h-[30px]"
                  >
                    {copiedSummary ? (
                      <Check className="h-3 w-3 text-mint-ink" />
                    ) : (
                      <Copy className="h-3 w-3 text-ink-2" />
                    )}
                    <span>{copiedSummary ? '已复制 MD' : '复制 MD'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={todayLogs.length === 0}
                    onClick={() => setSummaryExpanded((v) => !v)}
                    className="btn-mango inline-flex min-h-[40px] items-center gap-1 px-2.5 text-[11px] font-extrabold disabled:opacity-45 sm:min-h-[30px]"
                  >
                    <span>{summaryExpanded ? '收起 AI' : 'AI 点评'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="tactile-well rounded-xl px-2 py-2 text-center">
                  <div className="text-[10.5px] text-ink-muted">总容量</div>
                  <div className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-ink">
                    {workoutSummary.totalVolumeKg.toLocaleString()}
                    <span className="ml-0.5 text-[10px] text-ink-muted">kg</span>
                  </div>
                </div>
                <div className="tactile-well rounded-xl px-2 py-2 text-center">
                  <div className="text-[10.5px] text-ink-muted">总组数</div>
                  <div className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-mint-ink">
                    {workoutSummary.totalSets} 组
                  </div>
                </div>
                <div className="tactile-well rounded-xl px-2 py-2 text-center">
                  <div className="text-[10.5px] text-ink-muted">PR 突破</div>
                  <div className="mt-0.5 font-mono text-sm font-extrabold tabular-nums text-amber-ink">
                    {workoutSummary.prCount} 项
                  </div>
                </div>
              </div>

              {workoutSummary.muscleGroups.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-ink-muted">覆盖肌群：</span>
                  {workoutSummary.muscleGroups.map((m) => (
                    <span
                      key={m}
                      className="rounded-md border border-mint-accent/30 bg-mint-accent/12 px-2 py-0.5 font-semibold text-mint-ink"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              )}

              {summaryExpanded && todayLogs.length > 0 && (
                <div className="border-t border-hairline pt-2.5">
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
          </div>

          {/* 7-Day Rotation Strip */}
          {overview && overview.recent_splits_7d.length > 0 && (
            <section
              aria-label="近 7 天分化轮换"
              className="tactile-card space-y-2.5 rounded-2xl p-3.5 sm:p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <h2 className="font-extrabold text-ink">
                  近 7 天分化轮换
                </h2>
                <span className="text-[11px] text-ink-muted">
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
                      className={`relative flex min-w-0 flex-col items-center justify-center rounded-xl border dark:border-b-[3px] px-1 pt-4 pb-2 text-center transition sm:py-2 ${
                        hasWork
                          ? isToday
                            ? 'border-amber-accent dark:border-b-[#12785d] bg-tint-mint ring-1 ring-amber-accent/75'
                            : 'border-mint-accent/50 dark:border-b-[#12785d] bg-tint-mint'
                          : isToday
                            ? 'border-amber-accent/85 dark:border-b-[#8c5a06] bg-surface ring-1 ring-amber-accent/55'
                            : 'border-hairline dark:border-b-black/45 bg-surface'
                      }`}
                    >
                      <span
                        className={`text-[10px] font-semibold ${
                          isToday
                            ? 'text-amber-ink'
                            : hasWork
                              ? 'text-ink-2'
                              : 'text-ink-muted'
                        }`}
                      >
                        {isToday ? '今' : formatShortWeekday(day.date)}
                      </span>
                      <span
                        className={`mt-0.5 max-w-full truncate text-xs font-bold ${
                          hasSplit || hasWork
                            ? 'text-ink'
                            : 'text-ink-muted'
                        }`}
                      >
                        {splitLabel}
                      </span>
                      <span
                        className={`mt-0.5 font-mono text-[10px] font-bold leading-none tabular-nums ${
                          hasWork ? 'text-mint-ink' : 'text-ink-muted'
                        }`}
                      >
                        {hasWork ? `${daySets}组` : '—'}
                      </span>
                      {day.has_pr && (
                        <span
                          aria-label="当日破 PR"
                          className="absolute right-1 top-1 flex h-3 w-3 items-center justify-center rounded-full bg-amber-accent/20 sm:h-3.5 sm:w-3.5"
                        >
                          <Star className="h-2 w-2 fill-amber-accent text-amber-ink sm:h-2.5 sm:w-2.5" />
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 近 7 天全身肌群负荷热力舱 + 6 肌肉体积矩阵 */}
          <section
            aria-label="近 7 天全身肌群负荷热力舱"
            className="tactile-card rounded-2xl p-3.5 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-extrabold tracking-tight text-ink">
                  近 7 天全身肌群负荷热力舱
                </h2>
                <span className="rounded-full border border-mint-accent/35 bg-mint-accent/12 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-mint-ink">
                  合计 {muscleLoad7d.totalSets7d} 组
                </span>
              </div>

              <span className="font-mono text-[11px] font-semibold tabular-nums text-ink-muted">
                单部位周目标 {weeklyMuscleTargetSets} 组
              </span>
            </div>

            <div className="mt-3.5 grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-center">
              <div className="tactile-well flex flex-col justify-between gap-2.5 rounded-2xl p-3 lg:col-span-4">
                <MuscleAnatomySvg
                  exerciseSpec={null}
                  fallbackGroup={inspectedMuscle}
                  onSelectMuscleGroup={handleSelectInspectedMuscle}
                />

                <div className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-surface px-3 py-2 text-xs">
                  <span className="font-bold text-ink">
                    检视：{EXERCISE_MUSCLE_GROUP_META[inspectedMuscle].label}部
                  </span>
                  <span className="font-mono font-bold tabular-nums text-amber-ink">
                    {muscleLoad7d.setsMap[inspectedMuscle]}/{weeklyMuscleTargetSets} 组
                  </span>
                </div>
              </div>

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
                      className={`tactile-well flex min-w-0 cursor-pointer flex-col justify-between gap-2 rounded-xl p-3 transition ${
                        isInspected
                          ? 'ring-1 ring-coral-accent/60'
                          : 'hover:border-hairline-strong'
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
                          className="inline-flex min-h-[40px] items-center gap-2 text-left sm:min-h-0"
                        >
                          <span className="text-sm font-extrabold text-ink">
                            {item.label}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${
                              item.status === 'cleared'
                                ? 'border-mint-accent/40 bg-mint-accent/15 text-mint-ink'
                                : item.status === 'active'
                                  ? 'border-amber-accent/40 bg-amber-accent/15 text-amber-ink'
                                  : 'border-hairline bg-[var(--surface-tint-soft)] text-ink-muted'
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
                          className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center whitespace-nowrap px-2.5 text-[11px] font-bold text-ink sm:h-7 sm:min-h-0"
                        >
                          去练该部位
                        </button>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-[var(--surface-tint-soft)]">
                          <div
                            className={`h-full rounded-full transition-[width] duration-300 ${
                              item.status === 'cleared'
                                ? 'bg-gradient-to-r from-[var(--mint-deep)] to-mint-accent'
                                : item.status === 'active'
                                  ? 'bg-gradient-to-r from-amber-accent to-coral-accent'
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
                        <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums text-ink-2">
                          {item.sets}/{weeklyMuscleTargetSets}组
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </div>
      ) : (
        <div
          role="tabpanel"
          id="fitness-view-panel-report"
          aria-labelledby="fitness-view-tab-report"
          hidden
        />
      )}
    </div>
  );
});
