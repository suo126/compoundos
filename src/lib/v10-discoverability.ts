import type { DailyCorePillar, DashboardData } from '@/types/compound';
import { SPLIT_META } from '@/components/fitness/split-meta';
import type { WorkoutSplitType } from '@/types/compound';

// ============================================================================
// CompoundOS V10 — Pure Discoverability Badges & Pillar Preview Builders
// Zero React/DOM imports so every calculation is deterministic and unit-tested.
// ============================================================================

export type BadgeTone = 'default' | 'alert' | 'amber' | 'mint' | 'muted';

export interface ResolvedTabBadge {
  text: string | null;
  tone: BadgeTone;
}

export interface TodayPillarPreview {
  pillar: DailyCorePillar;
  /** Short next-action line displayed inside Today's 4-pillar card */
  nextAction: string;
  /** Compact hidden-items count/progress micro-pill */
  hiddenCountText: string | null;
  hiddenCountTone: BadgeTone;
}

export interface PillarPreviewContextInput {
  pendingVocabCount: number;
  codingDoneCount: number;
  codingTotalCount: number;
  codingMicroNotesCount: number;
  nextMilestoneTitle: string | null;
  activeBookTitle: string | null;
  activeBookChapter: string | null;
  pendingInboxCount: number;
  todaySplit: WorkoutSplitType | null;
  recommendedSplit: WorkoutSplitType;
  todayFitnessSets: number;
  supplementsCompletedCount: number;
}

/**
 * Today -> 「统计与回顾」 badge:
 * Prioritizes due blind-box reviews (alert), otherwise surfaces today's loot or identity votes.
 */
export function computeTodayStatsBadge(input: {
  dueReviewsCount: number;
  todayLootCount: number;
  todayVotesCount: number;
}): ResolvedTabBadge {
  const due = Math.max(0, Math.round(input.dueReviewsCount || 0));
  if (due > 0) {
    return { text: `${due}待复`, tone: 'alert' };
  }
  const loot = Math.max(0, Math.round(input.todayLootCount || 0));
  if (loot > 0) {
    return { text: `${loot}战果`, tone: 'mint' };
  }
  const votes = Math.max(0, Math.round(input.todayVotesCount || 0));
  if (votes > 0) {
    return { text: `${votes}票`, tone: 'default' };
  }
  return { text: '热力', tone: 'muted' };
}

/**
 * Reading -> 「书架管理」 unambiguous badge (replaces cryptic "5/6" ratio).
 */
export function computeReadingShelfBadge(input: {
  booksCount: number;
  inboxCount: number;
  modelsCount: number;
}): ResolvedTabBadge {
  const books = Math.max(0, Math.round(input.booksCount || 0));
  const inbox = Math.max(0, Math.round(input.inboxCount || 0));
  const models = Math.max(0, Math.round(input.modelsCount || 0));

  if (inbox > 0) {
    return { text: `${inbox}闪记`, tone: 'amber' };
  }
  if (books > 0 && models > 0) {
    return { text: `${books}书`, tone: 'default' };
  }
  if (books > 0) {
    return { text: `${books}书`, tone: 'default' };
  }
  if (models > 0) {
    return { text: `${models}模型`, tone: 'default' };
  }
  return { text: null, tone: 'muted' };
}

/**
 * Reading -> 「今日推进」 badge: surfaces active book reading progress or chapter count.
 */
export function computeReadingTodayBadge(input: {
  activeBookPercent: number;
  hasActiveBook: boolean;
  focusCompleted: boolean;
}): ResolvedTabBadge {
  if (input.focusCompleted) {
    return { text: '达标', tone: 'mint' };
  }
  if (input.hasActiveBook && input.activeBookPercent > 0) {
    return { text: `${Math.min(100, Math.round(input.activeBookPercent))}%`, tone: 'amber' };
  }
  return { text: null, tone: 'muted' };
}

/**
 * English -> 「CET-4 Lab」 badge: indicates external Lab readiness.
 */
export function computeEnglishLabBadge(input: {
  hasLabUrl: boolean;
  hasLocalAuth: boolean;
}): ResolvedTabBadge {
  if (input.hasLabUrl && input.hasLocalAuth) {
    return { text: '就绪', tone: 'mint' };
  }
  if (input.hasLabUrl) {
    return { text: '直达', tone: 'default' };
  }
  return { text: '待配', tone: 'muted' };
}

/**
 * Coding -> 「伴学开工」 badge: reflects current focus mode or active boss progress.
 */
export function computeCodingCompanionBadge(input: {
  modeLabel: string;
  hasActiveTopic: boolean;
}): ResolvedTabBadge {
  if (input.hasActiveTopic && input.modeLabel) {
    return { text: input.modeLabel, tone: 'amber' };
  }
  return { text: null, tone: 'muted' };
}

/**
 * Vault -> 「周复盘」 badge: surfaces 7d active trend or weekly focus progress.
 */
export function computeVaultWeeklyBadge(input: {
  weeklyMinutes: number;
  deltaPct?: number | null;
}): ResolvedTabBadge {
  if (typeof input.deltaPct === 'number' && Number.isFinite(input.deltaPct)) {
    if (input.deltaPct > 0) {
      return { text: `+${Math.round(input.deltaPct)}%`, tone: 'mint' };
    }
    if (input.deltaPct < 0) {
      return { text: `${Math.round(input.deltaPct)}%`, tone: 'amber' };
    }
  }
  const mins = Math.max(0, Math.round(input.weeklyMinutes || 0));
  if (mins >= 60) {
    const hrs = Math.round((mins / 60) * 10) / 10;
    return { text: `${hrs}h`, tone: 'default' };
  }
  if (mins > 0) {
    return { text: `${mins}m`, tone: 'default' };
  }
  return { text: '7日', tone: 'muted' };
}

/**
 * Compute rich 1-glance preview ("next action + hidden items count") for each of Today's 4 pillar cards.
 */
export function computeTodayPillarPreviews(
  dashboard: Pick<DashboardData, 'pillars' | 'pending_vocab_count'>,
  ctx: PillarPreviewContextInput,
): Record<DailyCorePillar, TodayPillarPreview> {
  const dueVocab = Math.max(0, ctx.pendingVocabCount || dashboard.pending_vocab_count || 0);
  const splitKey = ctx.todaySplit ?? ctx.recommendedSplit;
  const splitLabel = SPLIT_META[splitKey]?.label ?? '胸';

  const english: TodayPillarPreview = {
    pillar: 'english',
    nextAction:
      dueVocab > 0
        ? `刷 ${dueVocab} 张到期词卡 · 语境挖句`
        : dashboard.pillars.english?.completed
          ? '可去词库混抽造句或精学 Lab'
          : '2m 语境热身或「不背单词」速记',
    hiddenCountText: dueVocab > 0 ? `${dueVocab} 词待刷` : '4 词库',
    hiddenCountTone: dueVocab > 0 ? 'alert' : 'muted',
  };

  const coding: TodayPillarPreview = {
    pillar: 'coding',
    nextAction: ctx.nextMilestoneTitle
      ? `攻坚：${ctx.nextMilestoneTitle}`
      : ctx.codingTotalCount > 0 && ctx.codingDoneCount === ctx.codingTotalCount
        ? '路线已全通关 · 沉淀踩坑图鉴'
        : '开启伴学流或记 1 条微笔记',
    hiddenCountText:
      ctx.codingMicroNotesCount > 0
        ? `${ctx.codingMicroNotesCount} 笔记`
        : ctx.codingTotalCount > 0
          ? `${ctx.codingDoneCount}/${ctx.codingTotalCount} 关`
          : null,
    hiddenCountTone: ctx.codingMicroNotesCount > 0 ? 'amber' : 'default',
  };

  const reading: TodayPillarPreview = {
    pillar: 'reading',
    nextAction: ctx.activeBookTitle
      ? `续读《${ctx.activeBookTitle}》${ctx.activeBookChapter ? `· ${ctx.activeBookChapter}` : ''}`
      : ctx.pendingInboxCount > 0
        ? `提纯 ${ctx.pendingInboxCount} 条待挖闪记`
        : '添第 1 本在读书并导入目录',
    hiddenCountText:
      ctx.pendingInboxCount > 0
        ? `${ctx.pendingInboxCount} 闪记`
        : ctx.activeBookTitle
          ? '目录/伴读'
          : null,
    hiddenCountTone: ctx.pendingInboxCount > 0 ? 'amber' : 'muted',
  };

  const fitness: TodayPillarPreview = {
    pillar: 'fitness',
    nextAction:
      ctx.todayFitnessSets > 0
        ? `${splitLabel}日已练 ${ctx.todayFitnessSets} 组 · 补剂 ${ctx.supplementsCompletedCount}/2`
        : `${ctx.todaySplit ? '今日' : '推荐'}${splitLabel}日 · 记 1 组即达标`,
    hiddenCountText:
      ctx.todayFitnessSets > 0
        ? `补剂 ${ctx.supplementsCompletedCount}/2`
        : `推荐 ${splitLabel}日`,
    hiddenCountTone:
      ctx.supplementsCompletedCount >= 2
        ? 'mint'
        : ctx.todayFitnessSets > 0
          ? 'amber'
          : 'default',
  };

  return { english, coding, reading, fitness };
}
