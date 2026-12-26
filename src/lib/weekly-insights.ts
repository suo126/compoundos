import {
  ALL_PILLARS,
  DAILY_CORE_PILLARS,
  DEFAULT_DAILY_TARGETS,
  type DailyCorePillar,
  type DailyLogRecord,
  type DailyTargets,
  type Pillar,
  type UserStatsRecord,
  type VaultItem,
  type WeeklyHighlightItem,
  type WeeklyInsightsResponse,
  type WeeklyPillarComparison,
} from '@/types/compound';
import {
  addDaysToDateString,
  buildDashboardUserStats,
  evaluateDailyPillars,
  getDateRangeStrings,
  getEmptyUserStats,
  toLocalDateString,
  type DailyPillarMetrics,
} from '@/lib/supabase';
import {
  aggregateVaultTags,
  extractVaultItem,
  isMicroLogRecord,
} from '@/lib/local-srs';

const CORE_PILLAR_LABELS: Record<DailyCorePillar, string> = {
  english: '英语',
  coding: '编程',
  reading: '阅读',
  fitness: '健身',
};

const CORE_PILLAR_TIPS: Record<DailyCorePillar, string> = {
  english: '建议先开 10 分钟英语破冰，或速记 30 词不背单词保住语感连击。',
  coding: '建议挑 1 个小 Bug 或路线图子关卡，先做 10 分钟脱稿排雷复述。',
  reading: '建议只读 5 页或处理 1 条闪记金句，提炼 1 句因果机制即可入账。',
  fitness: '建议先完成 1 组热身或基础动作（记 1 组即点亮），别断掉体能底座。',
};

const PILLAR_SET = new Set<string>(ALL_PILLARS);
const CORE_PILLAR_SET = new Set<string>(DAILY_CORE_PILLARS);

export interface WeeklySessionInput {
  pillar: string;
  duration_minutes: number;
  xp_earned?: number | null;
  created_at: string;
}

export interface WeeklyWorkoutInput {
  log_date: string;
  exercise_name: string;
  weight_kg: number;
  reps: number;
  sets: number;
  is_pr: boolean;
}

export interface WeeklyFitnessDailyInput {
  log_date: string;
  bodyweight_kg: number | null;
  protein_taken: boolean;
  creatine_taken: boolean;
}

export interface WeeklyVocabCardInput {
  stage: number;
  next_review_date: string;
}

export interface WeeklyInsightsInput {
  today: string;
  dailyTargets: DailyTargets;
  userStats: UserStatsRecord | null;
  focusSessions: readonly WeeklySessionInput[];
  dailyLogs: readonly DailyLogRecord[];
  workoutLogs: readonly WeeklyWorkoutInput[];
  fitnessDaily: readonly WeeklyFitnessDailyInput[];
  vocabCards: readonly WeeklyVocabCardInput[];
  codingMilestones: ReadonlyArray<{ status: string }>;
  books: ReadonlyArray<{ status: string }>;
  inboxPendingCount: number;
}

export function computeDeltaPct(current: number, prev: number): number | null {
  if (current <= 0 && prev <= 0) return null;
  if (prev <= 0 && current > 0) return 100;
  return Math.round(((current - prev) / prev) * 100);
}

function createZeroMinutesByPillar(): Record<Pillar, number> {
  return { english: 0, coding: 0, reading: 0, fitness: 0, thinking: 0 };
}

function createZeroLogsByPillar(): Record<Pillar, number> {
  return { english: 0, coding: 0, reading: 0, fitness: 0, thinking: 0 };
}

export function computeWeeklyInsights(
  input: WeeklyInsightsInput,
): Omit<WeeklyInsightsResponse, 'ok' | 'weekly_review_prompt' | 'configured' | 'warning'> {
  const { today, dailyTargets } = input;
  const currentDates = getDateRangeStrings(today, 7);
  const currentStart = currentDates[0]!;
  const currentEnd = today;
  const prevEnd = addDaysToDateString(currentStart, -1);
  const prevDates = getDateRangeStrings(prevEnd, 7);
  const prevStart = prevDates[0]!;

  const currentSet = new Set(currentDates);
  const prevSet = new Set(prevDates);

  const curMinutesByPillar = createZeroMinutesByPillar();
  const prevMinutesByPillar = createZeroMinutesByPillar();
  const curLogsByPillar = createZeroLogsByPillar();
  const prevLogsByPillar = createZeroLogsByPillar();

  let currentMinutes = 0;
  let prevMinutes = 0;
  let currentXp = 0;
  let prevXp = 0;
  let currentLogs = 0;
  let prevLogs = 0;

  const dayMetricsMap = new Map<string, DailyPillarMetrics & { totalXp: number; totalMinutes: number; logsCount: number }>();
  for (const d of currentDates) {
    dayMetricsMap.set(d, {
      minutesByPillar: { english: 0, coding: 0, reading: 0, fitness: 0 },
      logsCountByPillar: { english: 0, coding: 0, reading: 0, fitness: 0 },
      sessionsCountByPillar: { english: 0, coding: 0, reading: 0, fitness: 0 },
      totalXp: 0,
      totalMinutes: 0,
      logsCount: 0,
    });
  }

  for (const session of input.focusSessions) {
    const localDate = toLocalDateString(session.created_at);
    const mins = Math.max(0, Number(session.duration_minutes) || 0);
    const xp = Math.max(0, Number(session.xp_earned) || 0);
    const pillar = PILLAR_SET.has(session.pillar) ? (session.pillar as Pillar) : 'thinking';

    if (currentSet.has(localDate)) {
      currentMinutes += mins;
      currentXp += xp;
      curMinutesByPillar[pillar] += mins;
      const dayBucket = dayMetricsMap.get(localDate);
      if (dayBucket) {
        dayBucket.totalMinutes += mins;
        dayBucket.totalXp += xp;
        if (CORE_PILLAR_SET.has(pillar)) {
          const cp = pillar as DailyCorePillar;
          dayBucket.minutesByPillar[cp] += mins;
          dayBucket.sessionsCountByPillar[cp] += 1;
        }
      }
    } else if (prevSet.has(localDate)) {
      prevMinutes += mins;
      prevXp += xp;
      prevMinutesByPillar[pillar] += mins;
    }
  }

  const currentNonMicroVaultItems: VaultItem[] = [];
  for (const row of input.dailyLogs) {
    const logDate = String(row.log_date ?? '').slice(0, 10);
    const xp = Math.max(0, Number(row.xp_earned) || 0);
    const pillar = PILLAR_SET.has(row.pillar) ? (row.pillar as Pillar) : 'thinking';

    if (currentSet.has(logDate)) {
      currentLogs += 1;
      currentXp += xp;
      curLogsByPillar[pillar] += 1;
      const dayBucket = dayMetricsMap.get(logDate);
      if (dayBucket) {
        dayBucket.logsCount += 1;
        dayBucket.totalXp += xp;
        if (CORE_PILLAR_SET.has(pillar)) {
          dayBucket.logsCountByPillar[pillar as DailyCorePillar] += 1;
        }
      }
      if (!isMicroLogRecord(row)) {
        currentNonMicroVaultItems.push(extractVaultItem(row, today));
      }
    } else if (prevSet.has(logDate)) {
      prevLogs += 1;
      prevXp += xp;
      prevLogsByPillar[pillar] += 1;
    }
  }

  const workoutDateSet = new Set<string>();
  for (const w of input.workoutLogs) {
    const wDate = String(w.log_date ?? '').slice(0, 10);
    if (currentSet.has(wDate)) {
      workoutDateSet.add(wDate);
    }
  }

  let activeDays = 0;
  let perfectDays = 0;
  for (const d of currentDates) {
    const bucket = dayMetricsMap.get(d)!;
    if (
      bucket.totalMinutes > 0 ||
      bucket.logsCount > 0 ||
      bucket.totalXp > 0 ||
      workoutDateSet.has(d)
    ) {
      activeDays += 1;
    }
    const evalRes = evaluateDailyPillars(dailyTargets, bucket);
    if (evalRes.allCompleted) {
      perfectDays += 1;
    }
  }

  const orderedPillars: Pillar[] = ['english', 'coding', 'reading', 'fitness', 'thinking'];
  const pillars: WeeklyPillarComparison[] = orderedPillars.map((pillar) => {
    const curM = curMinutesByPillar[pillar];
    const prevM = prevMinutesByPillar[pillar];
    const dailyTarget = CORE_PILLAR_SET.has(pillar)
      ? Math.max(1, dailyTargets[pillar as DailyCorePillar] || DEFAULT_DAILY_TARGETS[pillar as DailyCorePillar])
      : 0;
    const weeklyTarget = dailyTarget * 7;
    const targetPct =
      weeklyTarget > 0 ? Math.min(100, Math.round((curM / weeklyTarget) * 100)) : 0;

    return {
      pillar,
      current_minutes: curM,
      prev_minutes: prevM,
      delta_minutes: curM - prevM,
      delta_pct: computeDeltaPct(curM, prevM),
      current_logs: curLogsByPillar[pillar],
      prev_logs: prevLogsByPillar[pillar],
      weekly_target_minutes: weeklyTarget,
      target_completion_pct: targetPct,
    };
  });

  // Cross-Pillar Milestones (computed before diagnosis so fitness sets prevent false 0-activity diagnosis)
  let fitnessSets7d = 0;
  let fitnessPrs7d = 0;
  let topPr: { text: string; score: number } | null = null;
  for (const w of input.workoutLogs) {
    const wDate = String(w.log_date ?? '').slice(0, 10);
    if (!currentSet.has(wDate)) continue;
    fitnessSets7d += Math.max(1, Number(w.sets) || 1);
    if (w.is_pr) {
      fitnessPrs7d += 1;
      const weight = Number(w.weight_kg) || 0;
      const reps = Number(w.reps) || 0;
      const epley = weight > 0 && reps > 0 ? weight * (1 + reps / 30) : reps;
      if (!topPr || epley > topPr.score) {
        topPr = {
          text: `${w.exercise_name} ${weight > 0 ? `${weight}kg` : '自重'} × ${reps}`,
          score: epley,
        };
      }
    }
  }

  // Strongest & Weakest Core Pillar Diagnosis
  let strongestPillar: DailyCorePillar | null = null;
  let weakestPillar: DailyCorePillar | null = null;
  let headline = '本周尚未留下记录，先用一个 10 分钟微行动破冰';
  let suggestion = '挑选阻力最小的支柱（英语速刷或 1 组健身）先点亮第 1 个活跃天。';

  if (currentMinutes > 0 || currentLogs > 0 || fitnessSets7d > 0) {
    const ranked = DAILY_CORE_PILLARS.map((cp) => {
      const pRow = pillars.find((p) => p.pillar === cp)!;
      const nonMicroLogsForPillar = currentNonMicroVaultItems.filter(
        (it) => it.pillar === cp,
      ).length;
      const effectiveActivity =
        cp === 'fitness'
          ? Math.max(nonMicroLogsForPillar * 20, fitnessSets7d * 5)
          : nonMicroLogsForPillar * 20;
      // 综合得分：专注完成度 + 深度战果活跃加权（健身兼容记组次数，避免微打卡刷分压过深度学习）
      const score = pRow.target_completion_pct + Math.min(100, effectiveActivity);
      return {
        pillar: cp,
        score,
        minutes: pRow.current_minutes,
        logs: pRow.current_logs + (cp === 'fitness' ? fitnessSets7d : 0),
      };
    });

    ranked.sort((a, b) => b.score - a.score || b.minutes - a.minutes);
    strongestPillar = ranked[0]!.pillar;
    weakestPillar = ranked[ranked.length - 1]!.pillar;

    const strongLabel = CORE_PILLAR_LABELS[strongestPillar];
    const weakLabel = CORE_PILLAR_LABELS[weakestPillar];
    const weakEntry = ranked[ranked.length - 1]!;

    if (perfectDays >= 5) {
      headline = `高燃复利周：7 天里达成 ${perfectDays} 个全满贯日，${strongLabel}领跑全站`;
      suggestion = `下周保持节奏，可给「${weakLabel}」再提一点质量门槛（如加 1 次 Gemini 深度拷问）。`;
    } else if (weakEntry.minutes === 0 && weakEntry.logs === 0) {
      headline = `本周${strongLabel}表现最稳，但「${weakLabel}」完全挂零，存在木桶短板`;
      suggestion = CORE_PILLAR_TIPS[weakestPillar];
    } else {
      headline = `本周${strongLabel}推进最强，「${weakLabel}」投入相对偏薄`;
      suggestion = CORE_PILLAR_TIPS[weakestPillar];
    }
  }

  let proteinDays7d = 0;
  let creatineDays7d = 0;
  const sortedWeights: Array<{ date: string; kg: number }> = [];
  for (const fd of input.fitnessDaily) {
    const fDate = String(fd.log_date ?? '').slice(0, 10);
    if (!currentSet.has(fDate)) continue;
    if (fd.protein_taken) proteinDays7d += 1;
    if (fd.creatine_taken) creatineDays7d += 1;
    const bw = fd.bodyweight_kg !== null ? Number(fd.bodyweight_kg) : NaN;
    if (Number.isFinite(bw) && bw > 0) {
      sortedWeights.push({ date: fDate, kg: bw });
    }
  }
  sortedWeights.sort((a, b) => a.date.localeCompare(b.date));
  const latestBodyweight =
    sortedWeights.length > 0 ? sortedWeights[sortedWeights.length - 1]!.kg : null;
  const bodyweightDelta =
    sortedWeights.length >= 2
      ? Number((sortedWeights[sortedWeights.length - 1]!.kg - sortedWeights[0]!.kg).toFixed(1))
      : null;

  let vocabDue = 0;
  let vocabMastered = 0;
  for (const v of input.vocabCards) {
    if (v.next_review_date && v.next_review_date <= today) vocabDue += 1;
    if ((Number(v.stage) || 0) >= 3) vocabMastered += 1;
  }

  const codingTotal = input.codingMilestones.length;
  const codingDone = input.codingMilestones.filter((m) => m.status === 'done').length;

  const booksReading = input.books.filter((b) => b.status === 'reading').length;
  const booksFinished = input.books.filter((b) => b.status === 'finished').length;

  const statsSnapshot = input.userStats
    ? buildDashboardUserStats(input.userStats, today)
    : getEmptyUserStats(today);

  const highlights: WeeklyHighlightItem[] = currentNonMicroVaultItems
    .slice(0, 12)
    .map((item) => ({
      id: item.id,
      log_date: item.log_date,
      pillar: item.pillar,
      title: item.title,
      loot_summary: item.loot_summary,
      takeaways: item.takeaways.slice(0, 3),
      tags: item.tags.slice(0, 4),
    }));

  const topTags = aggregateVaultTags(currentNonMicroVaultItems, 12);

  return {
    generated_date: today,
    window: {
      current_start: currentStart,
      current_end: currentEnd,
      prev_start: prevStart,
      prev_end: prevEnd,
    },
    summary: {
      current_minutes: currentMinutes,
      prev_minutes: prevMinutes,
      minutes_delta_pct: computeDeltaPct(currentMinutes, prevMinutes),
      current_xp: currentXp,
      prev_xp: prevXp,
      xp_delta_pct: computeDeltaPct(currentXp, prevXp),
      current_logs: currentLogs,
      prev_logs: prevLogs,
      active_days: activeDays,
      perfect_days: perfectDays,
      current_streak: statsSnapshot.current_streak,
      best_streak: statsSnapshot.best_streak,
      shield_remaining: statsSnapshot.shield_remaining,
      level: statsSnapshot.level,
      total_xp: statsSnapshot.total_xp,
    },
    pillars,
    diagnosis: {
      strongest_pillar: strongestPillar,
      weakest_pillar: weakestPillar,
      headline,
      suggestion,
    },
    milestones: {
      fitness_sets_7d: fitnessSets7d,
      fitness_prs_7d: fitnessPrs7d,
      fitness_top_pr: topPr?.text ?? null,
      protein_days_7d: proteinDays7d,
      creatine_days_7d: creatineDays7d,
      latest_bodyweight_kg: latestBodyweight,
      bodyweight_delta_kg: bodyweightDelta,
      vocab_total: input.vocabCards.length,
      vocab_due: vocabDue,
      vocab_mastered: vocabMastered,
      coding_done: codingDone,
      coding_total: codingTotal,
      books_reading: booksReading,
      books_finished: booksFinished,
      inbox_pending: input.inboxPendingCount,
    },
    top_tags: topTags,
    highlights,
  };
}

export function buildEmptyWeeklyInsights(
  today: string,
): Omit<WeeklyInsightsResponse, 'ok' | 'weekly_review_prompt' | 'configured' | 'warning'> {
  return computeWeeklyInsights({
    today,
    dailyTargets: DEFAULT_DAILY_TARGETS,
    userStats: null,
    focusSessions: [],
    dailyLogs: [],
    workoutLogs: [],
    fitnessDaily: [],
    vocabCards: [],
    codingMilestones: [],
    books: [],
    inboxPendingCount: 0,
  });
}
