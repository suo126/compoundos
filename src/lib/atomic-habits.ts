import type {
  DailyCorePillar,
  DashboardData,
  HeatmapDay,
  WeeklyPillarDay,
} from '@/types/compound';

// ============================================================================
// CompoundOS V8 — Atomic Habits Four Laws Pure Telemetry Helpers
// Pure module: zero server/Node/Supabase imports.
// ============================================================================

export interface TwoMinuteIcebreaker {
  pillar: DailyCorePillar;
  label: string;
  microAction: string;
  durationMinutes: 2;
}

export const TWO_MINUTE_ICEBREAKERS: Record<
  DailyCorePillar,
  TwoMinuteIcebreaker
> = {
  english: {
    pillar: 'english',
    label: '听 1 个语境句',
    microAction: '打开 1 张带例句词卡跟读并造 1 句短句',
    durationMinutes: 2,
  },
  coding: {
    pillar: 'coding',
    label: '记 1 个报错/卡点',
    microAction: '打开伴学启动器，敲 1 行微笔记或问 AI 1 个反问',
    durationMinutes: 2,
  },
  reading: {
    pillar: 'reading',
    label: '读 1 页书',
    microAction: '翻开在读书接续上次章节，抓 1 个核心关键词',
    durationMinutes: 2,
  },
  fitness: {
    pillar: 'fitness',
    label: '练 1 组热身',
    microAction: '先做 1 组轻重量热身或活动肩髋，点下 +1 组',
    durationMinutes: 2,
  },
};

export interface NeverMissTwiceItem {
  pillar: DailyCorePillar;
  state: 'at_risk' | 'saved' | 'active' | 'steady';
  message: string;
}

const PILLAR_SHORT: Record<DailyCorePillar, string> = {
  english: '英语',
  coding: '编程',
  reading: '阅读',
  fitness: '健身',
};

/**
 * 「从不连续错过两次（Never Miss Twice）」温和护盾计算：
 * 若某支柱昨天为 0 分钟且今天也未开始（0 分钟且未 completed），温和提示续上，绝不红色羞辱。
 */
export function computeNeverMissTwiceStatus(
  weeklyDistribution: readonly WeeklyPillarDay[],
  todayDate: string,
  pillars: DashboardData['pillars'],
): NeverMissTwiceItem[] {
  const corePillars: DailyCorePillar[] = [
    'english',
    'coding',
    'reading',
    'fitness',
  ];

  // Find yesterday entry strictly before todayDate
  const sorted = [...weeklyDistribution].sort((a, b) =>
    a.date.localeCompare(b.date),
  );
  const todayIdx = sorted.findIndex((d) => d.date === todayDate);
  const yesterdayRow =
    todayIdx > 0
      ? sorted[todayIdx - 1]
      : sorted.length >= 2
        ? sorted[sorted.length - 2]
        : null;

  return corePillars.map((pillar) => {
    const prog = pillars[pillar];
    const todayActive =
      Boolean(prog?.completed) ||
      (prog?.focused_minutes ?? 0) > 0 ||
      (prog?.logs_count ?? 0) > 0;
    const yesterdayMins = yesterdayRow ? Number(yesterdayRow[pillar]) || 0 : 0;

    if (!todayActive && yesterdayRow && yesterdayMins <= 0) {
      return {
        pillar,
        state: 'at_risk',
        message: `${PILLAR_SHORT[pillar]}昨天歇了一天，今天花 2 分钟续上就不算断！`,
      };
    }

    if (todayActive && yesterdayRow && yesterdayMins <= 0) {
      return {
        pillar,
        state: 'saved',
        message: `${PILLAR_SHORT[pillar]}已成功接续，守住了「从不连续错过两次」`,
      };
    }

    if (todayActive) {
      return {
        pillar,
        state: 'active',
        message: `${PILLAR_SHORT[pillar]}今日已投入，继续保持复利节奏`,
      };
    }

    return {
      pillar,
      state: 'steady',
      message: `${PILLAR_SHORT[pillar]}昨日已达成，今天 2 分钟破冰延续`,
    };
  });
}

/**
 * 格式化「从不连续错过两次」护盾文案（1 项 / 多项自然表达）
 */
export function formatNeverMissTwiceBanner(
  items: readonly NeverMissTwiceItem[],
): string {
  const atRisk = items.filter((item) => item.state === 'at_risk');
  if (atRisk.length === 0) return '';
  if (atRisk.length === 1) {
    return `${PILLAR_SHORT[atRisk[0]!.pillar]}昨天歇了一天，今天花 2 分钟续上就不算断！`;
  }
  const names = atRisk.map((item) => PILLAR_SHORT[item.pillar]).join('、');
  return `昨天歇了一天：${names}。今天花 2 分钟续上，就不算断！`;
}

export interface IdentityVoteItem {
  pillar: DailyCorePillar;
  identity: string;
  totalVotes: number;
  todayVotes: number;
}

const IDENTITY_LABELS: Record<DailyCorePillar, string> = {
  english: '英语实战者',
  coding: '动手工程师',
  reading: '深度思考者',
  fitness: '长期训练者',
};

/**
 * 身份投票（Identity Votes）：将近 7 天真实专注与结账转化为 4 项身份票数
 */
export function computeIdentityVotes(
  dashboard: Pick<
    DashboardData,
    'weekly_pillar_totals' | 'pillars' | 'today_loot' | 'weekly_pillar_distribution'
  >,
): IdentityVoteItem[] {
  const corePillars: DailyCorePillar[] = [
    'english',
    'coding',
    'reading',
    'fitness',
  ];

  return corePillars.map((pillar) => {
    const weeklyMins = Number(dashboard.weekly_pillar_totals?.[pillar]) || 0;
    const activeDays = (dashboard.weekly_pillar_distribution ?? []).filter(
      (day) => (Number(day[pillar]) || 0) > 0,
    ).length;
    const todayLogs = dashboard.pillars[pillar]?.logs_count ?? 0;
    const todayMins = dashboard.pillars[pillar]?.focused_minutes ?? 0;
    const lootCount = (dashboard.today_loot ?? []).filter(
      (item) =>
        item.pillar === pillar ||
        (pillar === 'reading' && item.pillar === 'thinking'),
    ).length;

    const todayVotes =
      (todayMins > 0 ? 1 : 0) + Math.min(3, Math.max(todayLogs, lootCount));
    const totalVotes =
      activeDays +
      Math.floor(weeklyMins / 25) +
      Math.max(0, todayVotes - (todayMins > 0 ? 1 : 0));

    return {
      pillar,
      identity: IDENTITY_LABELS[pillar],
      totalVotes,
      todayVotes,
    };
  });
}

export interface KnowledgeLoopStats {
  pendingDraftsCount: number;
  weeklyCardsCount: number;
  dueReviewsCount: number;
}

/**
 * 与 WeeklyInsights 口径一致：汇总近 7 天（含今日）的每日 logs_count。
 */
export function computeWeeklyLogsCountFromHeatmap(
  heatmap90d?: readonly Pick<HeatmapDay, 'logs_count'>[] | null,
): number {
  if (!heatmap90d || heatmap90d.length === 0) return 0;
  return heatmap90d
    .slice(-7)
    .reduce((acc, day) => acc + Math.max(0, Number(day.logs_count) || 0), 0);
}

/**
 * 「我 ↔ AI ↔ 知识库」距离可视化统计
 */
export function computeKnowledgeLoopStats(input: {
  pendingInboxCount: number;
  codingMicroNotesCount: number;
  weeklyLogsCount: number;
  dueReviewsCount: number;
}): KnowledgeLoopStats {
  return {
    pendingDraftsCount: Math.max(
      0,
      (Number(input.pendingInboxCount) || 0) +
        (Number(input.codingMicroNotesCount) || 0),
    ),
    weeklyCardsCount: Math.max(0, Number(input.weeklyLogsCount) || 0),
    dueReviewsCount: Math.max(0, Number(input.dueReviewsCount) || 0),
  };
}
