import {
  type DailyCorePillar,
  type DashboardResponse,
  type Pillar,
  type PillarDailyProgress,
  type PromptTemplateId,
  type TodayLootReceipt,
} from '@/types/compound';
import { getClientWorkbenchPreferences } from '@/lib/preferences';
import { compareAttemptForPR } from '@/lib/fitness-split-meta';
import {
  DEFAULT_DISPLAY_TIMEZONE,
  formatCompactTimestampInTimeZone,
  formatDateInTimeZone,
  formatTimeInTimeZone,
  getTodayDateStringInTimeZone,
} from '@/lib/display-timezone';

// ============================================================================
// Display Timezone (Dynamic IANA Registry — fallback from display-timezone.ts)
// ============================================================================

export const APP_DISPLAY_TIMEZONE = DEFAULT_DISPLAY_TIMEZONE;

// ============================================================================
// Pillar Visual & Copy Metadata (Converged Palette: Micro-Dot & Subtle Text Only)
// ============================================================================

export interface PillarMeta {
  id: Pillar;
  label: string;
  shortLabel: string;
  englishName: string;
  targetSuffix: string;
  description: string;
  promptTemplateId: PromptTemplateId;
  promptActionLabel: string;
  accentText: string;
  accentBgSoft: string;
  accentBorder: string;
  barColor: string;
  dotColor: string;
  ringColor: string;
}

export const PILLAR_META: Record<Pillar, PillarMeta> = {
  english: {
    id: 'english',
    label: '英语实战',
    shortLabel: '英语',
    englishName: 'English',
    targetSuffix: 'm',
    description: '主动造句纠偏 · 生词注入 · 反向精读',
    promptTemplateId: 'english',
    promptActionLabel: '复制英语提示词',
    accentText: 'text-[#28547D] dark:text-[#62b3ff]',
    accentBgSoft: 'bg-[#EEF4F9] dark:bg-[#4da6ff]/14',
    accentBorder: 'border-[#5E8BB5]/32 dark:border-[#4da6ff]/30',
    barColor:
      'bg-[#5E8BB5] dark:bg-gradient-to-r dark:from-[#3a91eb] dark:to-[#62b3ff]',
    dotColor: 'bg-[#5E8BB5] dark:bg-[#4da6ff]',
    ringColor: 'ring-[#5E8BB5]/40 dark:ring-[#4da6ff]/40',
  },
  coding: {
    id: 'coding',
    label: '硬核编程',
    shortLabel: '编程',
    englishName: 'Coding',
    targetSuffix: 'm',
    description: '脏代码排雷 · 最小复现 · 口述根因',
    promptTemplateId: 'coding',
    promptActionLabel: '复制编程提示词',
    accentText: 'text-[#235A45] dark:text-[#b79dff]',
    accentBgSoft: 'bg-[#EDF4F0] dark:bg-[#a78bfa]/14',
    accentBorder: 'border-[#4B8B73]/32 dark:border-[#a78bfa]/30',
    barColor:
      'bg-[#4B8B73] dark:bg-gradient-to-r dark:from-[#8b6ff5] dark:to-[#b79dff]',
    dotColor: 'bg-[#4B8B73] dark:bg-[#a78bfa]',
    ringColor: 'ring-[#4B8B73]/40 dark:ring-[#a78bfa]/40',
  },
  reading: {
    id: 'reading',
    label: '深度阅读',
    shortLabel: '阅读',
    englishName: 'Reading',
    targetSuffix: 'm',
    description: '因果机制提炼 · 反例边界 · 7 日迁移',
    promptTemplateId: 'reading',
    promptActionLabel: '复制阅读提示词',
    accentText: 'text-[#734B0B] dark:text-[#ffc44d]',
    accentBgSoft: 'bg-[#FAF4E8] dark:bg-[#ffb627]/14',
    accentBorder: 'border-[#C98E2E]/34 dark:border-[#ffb627]/30',
    barColor:
      'bg-[#E6A94D] dark:bg-gradient-to-r dark:from-[#eb9f0e] dark:to-[#ffc44d]',
    dotColor: 'bg-[#C98E2E] dark:bg-[#ffb627]',
    ringColor: 'ring-[#E6A94D]/45 dark:ring-[#ffb627]/40',
  },
  fitness: {
    id: 'fitness',
    label: '体能健身',
    shortLabel: '健身',
    englishName: 'Fitness',
    targetSuffix: 'm+',
    description: '力量与有氧 · 精力底座 · 10 秒快记',
    promptTemplateId: 'tweet',
    promptActionLabel: '复制灵感提纯词',
    accentText: 'text-[#983921] dark:text-[#f3a18b]',
    accentBgSoft: 'bg-[#F9EFEA] dark:bg-[#E07A5F]/16',
    accentBorder: 'border-[#C96045]/32 dark:border-[#E07A5F]/34',
    barColor:
      'bg-[#E07A5F] dark:bg-gradient-to-r dark:from-[#d96b4e] dark:to-[#f09b82]',
    dotColor: 'bg-[#C96045] dark:bg-[#E07A5F]',
    ringColor: 'ring-[#E07A5F]/40 dark:ring-[#E07A5F]/40',
  },
  thinking: {
    id: 'thinking',
    label: '思维卡片',
    shortLabel: '思维',
    englishName: 'Thinking',
    targetSuffix: 'm',
    description: '推文降噪 · 第一性原理 · 碎片提纯',
    promptTemplateId: 'tweet',
    promptActionLabel: '复制推文提纯词',
    accentText: 'text-[#983921] dark:text-[#F2A08A]',
    accentBgSoft: 'bg-[#F9EFEA] dark:bg-[#E07A5F]/14',
    accentBorder: 'border-[#C96045]/30 dark:border-[#E07A5F]/30',
    barColor:
      'bg-[#C96045] dark:bg-gradient-to-r dark:from-[#C4573B] dark:to-[#E07A5F]',
    dotColor: 'bg-[#C96045] dark:bg-[#E07A5F]',
    ringColor: 'ring-[#C96045]/40 dark:ring-[#E07A5F]/40',
  },
};

export const CORE_PILLAR_ORDER: readonly DailyCorePillar[] = [
  'english',
  'coding',
  'reading',
  'fitness',
] as const;

// ============================================================================
// Formatting Helpers (Dynamic Display Timezone via display-timezone.ts)
// ============================================================================

const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

export function getTodaySGT(now: Date = new Date()): string {
  return getTodayDateStringInTimeZone(now);
}

export function formatDateHeader(dateStr: string): {
  fullDate: string;
  weekday: string;
  monthDay: string;
} {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) {
    const todayIso = getTodaySGT();
    return formatDateHeader(todayIso);
  }
  const [y, m, d] = parts;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return {
    fullDate: dateStr,
    weekday: WEEKDAY_CN[dt.getUTCDay()],
    monthDay: `${m}月${d}日`,
  };
}

export function formatShortWeekday(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return dateStr.slice(5);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return WEEKDAY_CN[dt.getUTCDay()].replace('周', '');
}

export function formatClockMs(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * 按当前工作台显示时区格式化记录时间 HH:mm（默认遵循服务端 APP_TIMEZONE 或浏览器时区）。
 */
export function formatTimeHHMM(isoStr: string): string {
  return formatTimeInTimeZone(isoStr);
}

export function formatDateYYYYMMDDInSGT(isoStr: string | null | undefined): string {
  return formatDateInTimeZone(isoStr);
}

export function formatCompactTimestampSGT(isoStr: string): string {
  return formatCompactTimestampInTimeZone(isoStr);
}

export function getReviewStageLabel(stage: number): string {
  const map: Record<number, string> = {
    0: 'D+1 首轮回忆',
    1: 'D+3 强化提取',
    2: 'D+7 周期巩固',
    3: 'D+14 长期沉淀',
    4: 'D+30+ 肌肉记忆',
  };
  return map[stage] ?? `阶段 ${stage + 1}`;
}

// ============================================================================
// Pillar Real Metric Presentation (Eliminates "0/60m+" on Completed Pillars)
// ============================================================================

export interface ParsedFitnessLootInfo {
  isWorkoutLog: boolean;
  isPr: boolean;
  splitLabel: string | null;
  exerciseName: string;
  liftDisplay: string | null;
  setsCount: number;
  est1Rm: string | null;
  extraNote: string | null;
}

/**
 * 解析健身 daily_logs 标题与摘要（兼容 /api/fitness/log 生成的格式及快捷打卡）。
 */
export function parseFitnessLootItem(item: TodayLootReceipt): ParsedFitnessLootInfo {
  const cleanTitle = item.title.replace(/^🔥\s*/, '').trim();
  const cleanSummary = (item.loot_summary ?? '').replace(/^🔥\s*/, '').trim();
  const isPr =
    item.title.includes('新PR') ||
    item.title.includes('🔥') ||
    cleanSummary.includes('新PR');

  // Extract explicit sets count like "× 4组" or "x4组"
  const setsMatch =
    cleanSummary.match(/[×x]\s*(\d+)\s*组/) ?? cleanTitle.match(/[×x]\s*(\d+)\s*组/);
  const explicitSets = setsMatch ? Math.max(1, Number(setsMatch[1])) : null;

  // Extract 1RM note if present
  const oneRmMatch = cleanSummary.match(/估算\s*1RM\s*([\d.]+\s*kg)/i);
  const est1Rm = oneRmMatch ? oneRmMatch[1].replace(/\s+/g, '') : null;

  // Extract split label from "胸日 · ..." or "胸分化 · ..."
  const splitMatch =
    cleanTitle.match(/^([^\s·]+)日\s*·\s*/) ??
    cleanSummary.match(/(?:新PR[!！]\s*)?([^\s·]+)分化\s*·\s*/);
  const splitLabel = splitMatch ? splitMatch[1] : null;

  // Strip prefix ("新PR · ", "胸日 · ") to isolate "平板卧推 80kg × 8"
  const bodyFromTitle = cleanTitle
    .replace(/^新PR\s*[·!！]\s*/, '')
    .replace(/^[^\s·]+日\s*·\s*/, '')
    .trim();

  // Match "<exerciseName> <weight/bodyweight> × <reps>"
  const liftMatch = bodyFromTitle.match(
    /^(.+?)\s+((?:[\d.]+\s*kg|自重)\s*[×x]\s*\d+)$/i,
  );

  if (liftMatch) {
    const exerciseName = liftMatch[1].trim();
    const liftDisplay = liftMatch[2].replace(/\s*[×x]\s*/i, ' × ').trim();

    // Check if summary carries trailing custom note after 1RM/sets
    let extraNote: string | null = null;
    const segments = cleanSummary.split(/\s*·\s*/).map((s) => s.trim()).filter(Boolean);
    const tailSegments = segments.filter(
      (seg) =>
        !seg.includes('分化') &&
        !seg.includes('新PR') &&
        !seg.includes(exerciseName) &&
        !/^估算\s*1RM/i.test(seg),
    );
    if (tailSegments.length > 0) {
      extraNote = tailSegments.join(' · ');
    }

    return {
      isWorkoutLog: true,
      isPr,
      splitLabel,
      exerciseName,
      liftDisplay,
      setsCount: explicitSets ?? 1,
      est1Rm,
      extraNote,
    };
  }

  return {
    isWorkoutLog: Boolean(splitLabel || explicitSets),
    isPr,
    splitLabel,
    exerciseName: bodyFromTitle || cleanTitle,
    liftDisplay: null,
    setsCount: explicitSets ?? (splitLabel ? 1 : 0),
    est1Rm,
    extraNote: null,
  };
}

export function countTodayFitnessSets(todayLoot: readonly TodayLootReceipt[]): number {
  let total = 0;
  for (const item of todayLoot) {
    if (item.pillar !== 'fitness') continue;
    const parsed = parseFitnessLootItem(item);
    if (parsed.setsCount > 0) {
      total += parsed.setsCount;
    }
  }
  return total;
}

/**
 * 统一今日 XP 汇总口径（全站唯一真相源）：
 * - lootXp：今日 daily_logs 战利品流水合计
 * - focusXp：今日 focus_sessions 番茄钟独立产出 XP（= totalTodayXp - lootXp）
 * - totalTodayXp：今日总 XP（daily_logs + focus_sessions，与 90 天热力图当日口径严格一致）
 */
export interface TodayXpSummary {
  lootXp: number;
  focusXp: number;
  totalTodayXp: number;
}

export function getTodayXpSummary(dashboard: DashboardResponse): TodayXpSummary {
  const lootXp = dashboard.today_loot.reduce(
    (sum, item) => sum + (Number(item.xp_earned) || 0),
    0,
  );
  const todayHeatmapEntry =
    dashboard.heatmap_90d.find((d) => d.date === dashboard.date) ??
    dashboard.heatmap_90d[dashboard.heatmap_90d.length - 1] ??
    null;
  const heatmapXp = todayHeatmapEntry ? Number(todayHeatmapEntry.xp_earned) || 0 : lootXp;
  const totalTodayXp = Math.max(lootXp, heatmapXp);
  const focusXp = Math.max(0, totalTodayXp - lootXp);

  return { lootXp, focusXp, totalTodayXp };
}

/**
 * 侧边栏各支柱紧凑实时读数：即使已达标也保留真实统计值（如 85m / 28 组 / 2 项），不隐藏在裸 ✓ 后。
 */
export function getSidebarPillarStatText(
  pillarKey: DailyCorePillar,
  progress: PillarDailyProgress | undefined,
  todayLoot: readonly TodayLootReceipt[],
): string {
  const focused = progress?.focused_minutes ?? 0;
  const logsCount = progress?.logs_count ?? 0;

  if (pillarKey === 'fitness') {
    const setsCount = countTodayFitnessSets(todayLoot);
    if (setsCount > 0) return `${setsCount} 组`;
    if (focused > 0) return `${focused}m`;
    if (logsCount > 0) return `${logsCount} 次`;
    return '0 组';
  }

  if (focused > 0) return `${focused}m`;
  if (logsCount > 0) return `${logsCount} 项`;
  return '0m';
}

export interface PillarMetricDisplay {
  /** Large primary figure (e.g. "35", "15", "0") */
  primaryValue: string;
  /** Compact unit immediately following primaryValue (e.g. "/60m", "组", "/60m+") */
  primaryUnit: string;
  /** Quiet right-hand meta readout (e.g. "已达标", "已破冰 · 1 项", "未开始") */
  secondaryText: string;
  /** Real focus progress bar fill percentage (0-100); never inflated to 100% by icebreaker logs alone */
  barPercent: number;
  /** Whether pillar completed today (icebreaker or time goal — streak / Grand Slam eligibility) */
  completed: boolean;
  /** Whether real focus time goal was reached (focused_minutes >= target_minutes) */
  timeGoalCompleted: boolean;
  /** Whether at least one real log was recorded today */
  icebreakerCompleted: boolean;
}

export function getPillarMetricDisplay(
  pillarKey: DailyCorePillar,
  progress: PillarDailyProgress | undefined,
  todayLoot: readonly TodayLootReceipt[],
): PillarMetricDisplay {
  const meta = PILLAR_META[pillarKey];
  const focused = Math.max(0, progress?.focused_minutes ?? 0);
  const target = Math.max(1, progress?.target_minutes ?? 60);
  const logsCount = Math.max(0, progress?.logs_count ?? 0);
  const completed = Boolean(progress?.completed);
  const computedPct = Math.min(100, Math.round((focused / target) * 100));
  const rawPct =
    progress && typeof progress.completion_percent === 'number' && Number.isFinite(progress.completion_percent)
      ? focused === 0 && progress.completion_percent === 100 && progress.time_goal_completed !== true
        ? 0
        : Math.max(0, Math.min(100, Math.round(progress.completion_percent)))
      : computedPct;
  const timeGoalCompleted =
    progress?.time_goal_completed ?? (focused >= target);
  const icebreakerCompleted =
    progress?.icebreaker_completed ?? (logsCount >= 1);

  if (pillarKey === 'fitness') {
    const setsCount = countTodayFitnessSets(todayLoot);
    if (focused > 0) {
      return {
        primaryValue: String(focused),
        primaryUnit: `/${target}${meta.targetSuffix}`,
        secondaryText: timeGoalCompleted
          ? setsCount > 0
            ? `${setsCount} 组 · 已达标`
            : '已达标'
          : setsCount > 0
            ? `已破冰 · ${setsCount} 组`
            : logsCount > 0
              ? `已破冰 · ${logsCount} 项`
              : `${rawPct}%`,
        barPercent: timeGoalCompleted ? 100 : rawPct,
        completed,
        timeGoalCompleted,
        icebreakerCompleted,
      };
    }
    if (completed || icebreakerCompleted || setsCount > 0) {
      if (setsCount > 0) {
        return {
          primaryValue: String(setsCount),
          primaryUnit: ' 组',
          secondaryText: timeGoalCompleted ? '已达标' : `已破冰 · ${setsCount} 组`,
          barPercent: timeGoalCompleted ? 100 : rawPct,
          completed: true,
          timeGoalCompleted,
          icebreakerCompleted: true,
        };
      }
      if (logsCount > 0) {
        return {
          primaryValue: '0',
          primaryUnit: `/${target}${meta.targetSuffix}`,
          secondaryText: timeGoalCompleted ? '已达标' : `已破冰 · ${logsCount} 项`,
          barPercent: timeGoalCompleted ? 100 : rawPct,
          completed: true,
          timeGoalCompleted,
          icebreakerCompleted: true,
        };
      }
      return {
        primaryValue: '0',
        primaryUnit: `/${target}${meta.targetSuffix}`,
        secondaryText: timeGoalCompleted ? '已达标' : '已破冰',
        barPercent: timeGoalCompleted ? 100 : rawPct,
        completed: true,
        timeGoalCompleted,
        icebreakerCompleted,
      };
    }
    return {
      primaryValue: '0',
      primaryUnit: ' 组',
      secondaryText: '待开练',
      barPercent: 0,
      completed: false,
      timeGoalCompleted: false,
      icebreakerCompleted: false,
    };
  }

  // English / Coding / Reading
  if (focused > 0) {
    return {
      primaryValue: String(focused),
      primaryUnit: `/${target}${meta.targetSuffix}`,
      secondaryText: timeGoalCompleted
        ? logsCount > 0
          ? `${logsCount} 战果 · 已达标`
          : '已达标'
        : logsCount > 0
          ? `已破冰 · ${logsCount} 项`
          : `${rawPct}%`,
      barPercent: timeGoalCompleted ? 100 : rawPct,
      completed,
      timeGoalCompleted,
      icebreakerCompleted,
    };
  }

  if (completed || icebreakerCompleted) {
    return {
      primaryValue: '0',
      primaryUnit: `/${target}${meta.targetSuffix}`,
      secondaryText: timeGoalCompleted
        ? '已达标'
        : logsCount > 0
          ? `已破冰 · ${logsCount} 项`
          : '已破冰',
      barPercent: timeGoalCompleted ? 100 : rawPct,
      completed: true,
      timeGoalCompleted,
      icebreakerCompleted,
    };
  }

  return {
    primaryValue: '0',
    primaryUnit: `/${target}${meta.targetSuffix}`,
    secondaryText: logsCount > 0 ? `已破冰 · ${logsCount} 项` : '未开始',
    barPercent: rawPct,
    completed,
    timeGoalCompleted,
    icebreakerCompleted,
  };
}

// ============================================================================
// Today Loot Deduplication & Same-Action Folding
// ============================================================================

export interface GroupedLootRow {
  key: string;
  pillar: Pillar;
  title: string;
  /** Compact non-redundant detail (null when subtitle only duplicates title) */
  subtitle: string | null;
  /** Folded badge like "4 组" or "×3", null for single plain item */
  countLabel: string | null;
  isPr: boolean;
  totalXp: number;
  latestTime: string;
  notionUrl: string | null;
  items: TodayLootReceipt[];
}

function normalizeForDupCheck(text: string): string {
  return text
    .replace(/^🔥\s*/, '')
    .replace(/新PR[!！·\s]*/g, '')
    .replace(/[^\u4e00-\u9fa5a-zA-Z0-9]+/g, '')
    .toLowerCase();
}

function extractNonRedundantSubtitle(
  title: string,
  summary: string | null | undefined,
): string | null {
  const cleanSummary = (summary ?? '').replace(/^🔥\s*/, '').trim();
  if (!cleanSummary) return null;
  const normTitle = normalizeForDupCheck(title);
  const normSummary = normalizeForDupCheck(cleanSummary);
  if (!normSummary || normSummary === normTitle) return null;
  if (normSummary.includes(normTitle) && normSummary.length - normTitle.length <= 10) {
    return null;
  }
  return cleanSummary;
}

interface LiftAttemptScore {
  weightKg: number;
  reps: number;
}

function parseLiftDisplayScore(liftDisplay: string | null): LiftAttemptScore | null {
  if (!liftDisplay) return null;
  const match = liftDisplay.match(/^(?:自重|([\d.]+)\s*kg)\s*[×x]\s*(\d+)$/i);
  if (!match) return null;
  const weightKg = match[1] ? Number(match[1]) : 0;
  const reps = Number(match[2]);
  if (!Number.isFinite(weightKg) || !Number.isFinite(reps) || reps <= 0) return null;
  return { weightKg, reps };
}

/**
 * 判断候选组是否优于当前最佳组：按 Epley 估算 1RM 最高，平局取更重重量，再比次数。
 */
function isBetterLiftAttempt(
  candidate: LiftAttemptScore | null,
  incumbent: LiftAttemptScore | null,
): boolean {
  if (!candidate) return false;
  if (!incumbent) return true;
  return (
    compareAttemptForPR(
      { weight_kg: candidate.weightKg, reps: candidate.reps },
      { weight_kg: incumbent.weightKg, reps: incumbent.reps },
    ) > 0
  );
}

/**
 * 将今日战利品流水去重并按相同动作/条目适度折叠，消灭标题副标题重复与刷屏噪音。
 */
export function groupTodayLoot(items: readonly TodayLootReceipt[]): GroupedLootRow[] {
  const groups = new Map<
    string,
    GroupedLootRow & {
      fitnessSets: number;
      bestLift: string | null;
      bestLiftScore: LiftAttemptScore | null;
    }
  >();
  const order: string[] = [];

  for (const item of items) {
    if (item.pillar === 'fitness') {
      const parsed = parseFitnessLootItem(item);
      if (parsed.isWorkoutLog) {
        const key = `fitness::${parsed.exerciseName.toLowerCase()}`;
        const existing = groups.get(key);
        const itemTime = formatTimeHHMM(item.created_at);
        const setDescriptor = [parsed.liftDisplay, parsed.est1Rm ? `1RM ${parsed.est1Rm}` : null]
          .filter(Boolean)
          .join(' · ');
        const liftScore = parseLiftDisplayScore(parsed.liftDisplay);

        if (!existing) {
          order.push(key);
          groups.set(key, {
            key,
            pillar: 'fitness',
            title: parsed.exerciseName,
            subtitle: setDescriptor || parsed.extraNote || null,
            countLabel: parsed.setsCount > 0 ? `${parsed.setsCount} 组` : null,
            isPr: parsed.isPr,
            totalXp: item.xp_earned || 0,
            latestTime: itemTime,
            notionUrl: item.notion_url,
            items: [item],
            fitnessSets: parsed.setsCount,
            bestLift: parsed.liftDisplay,
            bestLiftScore: liftScore,
          });
        } else {
          existing.items.push(item);
          existing.totalXp += item.xp_earned || 0;
          existing.fitnessSets += parsed.setsCount;
          existing.isPr = existing.isPr || parsed.isPr;
          existing.countLabel = `${existing.fitnessSets} 组`;
          if (isBetterLiftAttempt(liftScore, existing.bestLiftScore)) {
            existing.bestLift = parsed.liftDisplay;
            existing.bestLiftScore = liftScore;
            existing.subtitle = setDescriptor || parsed.extraNote || existing.subtitle;
          } else if (!existing.bestLift && parsed.liftDisplay) {
            existing.bestLift = parsed.liftDisplay;
            existing.bestLiftScore = liftScore;
            existing.subtitle = setDescriptor || existing.subtitle;
          }
          if (!existing.notionUrl && item.notion_url) {
            existing.notionUrl = item.notion_url;
          }
        }
        continue;
      }
    }

    const cleanTitle = item.title.replace(/^🔥\s*/, '').trim();
    const key = `${item.pillar}::${cleanTitle.toLowerCase()}`;
    const existing = groups.get(key);
    const itemTime = formatTimeHHMM(item.created_at);

    if (!existing) {
      order.push(key);
      groups.set(key, {
        key,
        pillar: item.pillar,
        title: cleanTitle,
        subtitle: extractNonRedundantSubtitle(cleanTitle, item.loot_summary),
        countLabel: null,
        isPr: item.title.includes('PR'),
        totalXp: item.xp_earned || 0,
        latestTime: itemTime,
        notionUrl: item.notion_url,
        items: [item],
        fitnessSets: 0,
        bestLift: null,
        bestLiftScore: null,
      });
    } else {
      existing.items.push(item);
      existing.totalXp += item.xp_earned || 0;
      existing.countLabel = `×${existing.items.length}`;
      if (!existing.notionUrl && item.notion_url) {
        existing.notionUrl = item.notion_url;
      }
    }
  }

  return order.map((key) => {
    const g = groups.get(key)!;
    return {
      key: g.key,
      pillar: g.pillar,
      title: g.title,
      subtitle: g.subtitle,
      countLabel: g.countLabel,
      isPr: g.isPr,
      totalXp: g.totalXp,
      latestTime: g.latestTime,
      notionUrl: g.notionUrl,
      items: g.items,
    };
  });
}

// ============================================================================
// Clipboard Utility
// ============================================================================

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.left = '0';
    textarea.style.fontSize = '16px';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

// ============================================================================
// Web Audio Precision Chime (iOS Safari Safe Single-Context + Silent Unlock)
// ============================================================================

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * 必须在用户手势（如点击「开始」或「试听」）内**同步**调用：
 * 1. 创建/复用单例 AudioContext；
 * 2. 同步调用 resume()；
 * 3. 播放 1ms 静音 buffer 完成 iOS Safari AudioContext 解锁。
 */
export function primeAudioContext(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    // 1ms silent buffer unlock required by iOS Safari
    const frameCount = Math.max(1, Math.round(ctx.sampleRate * 0.001));
    const silentBuffer = ctx.createBuffer(1, frameCount, ctx.sampleRate);
    const source = ctx.createBufferSource();
    source.buffer = silentBuffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Ignore audio context restriction errors
  }
}

/**
 * 页面从后台切回可见或重新获得焦点时尝试恢复 AudioContext。
 */
export function resumeAudioContextIfNeeded(): void {
  try {
    if (sharedAudioCtx && sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
  } catch {
    // Ignore resume errors
  }
}

/**
 * 兼容振动反馈（Android / 支持 Vibration API 的设备，尊重系统设置震动开关）。
 */
export function triggerTimerVibration(options?: { force?: boolean }): void {
  try {
    if (!options?.force && !getClientWorkbenchPreferences().timer_vibration_enabled) {
      return;
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([200, 100, 200]);
    }
  } catch {
    // Ignore unsupported vibration errors
  }
}

function scheduleMultiToneChime(ctx: AudioContext): void {
  const now = ctx.currentTime + 0.02;

  // 3 声清晰上行和弦提示音（D5 -> F#5 -> A5+D6，总时长约 1.65s，gain 0.34~0.44）
  const pulses = [
    {
      freq: 587.33, // D5
      harmonicFreq: 1174.66, // D6
      delay: 0.0,
      duration: 0.46,
      gain: 0.34,
    },
    {
      freq: 739.99, // F#5
      harmonicFreq: 1479.98, // F#6
      delay: 0.38,
      duration: 0.5,
      gain: 0.38,
    },
    {
      freq: 880.0, // A5
      harmonicFreq: 1760.0, // A6
      delay: 0.78,
      duration: 0.85,
      gain: 0.44,
    },
    {
      freq: 1174.66, // D6 shimmer resolving chord
      harmonicFreq: 2349.32,
      delay: 0.86,
      duration: 0.8,
      gain: 0.22,
    },
  ];

  // Master limiter/compressor prevents clipping while keeping chime loud & clear
  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(0.92, now);

  if (typeof ctx.createDynamicsCompressor === 'function') {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.setValueAtTime(-10, now);
    comp.knee.setValueAtTime(12, now);
    comp.ratio.setValueAtTime(4, now);
    comp.attack.setValueAtTime(0.005, now);
    comp.release.setValueAtTime(0.15, now);
    masterGain.connect(comp);
    comp.connect(ctx.destination);
  } else {
    masterGain.connect(ctx.destination);
  }

  for (const pulse of pulses) {
    const startAt = now + pulse.delay;
    const endAt = startAt + pulse.duration;

    const osc = ctx.createOscillator();
    const harmonic = ctx.createOscillator();
    const noteGain = ctx.createGain();
    const harmonicGain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(pulse.freq, startAt);

    harmonic.type = 'triangle';
    harmonic.frequency.setValueAtTime(pulse.harmonicFreq, startAt);
    harmonicGain.gain.setValueAtTime(0.28, startAt);

    noteGain.gain.setValueAtTime(0.0001, startAt);
    noteGain.gain.linearRampToValueAtTime(pulse.gain, startAt + 0.018);
    noteGain.gain.exponentialRampToValueAtTime(pulse.gain * 0.45, startAt + pulse.duration * 0.45);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, endAt);

    osc.connect(noteGain);
    harmonic.connect(harmonicGain);
    harmonicGain.connect(noteGain);
    noteGain.connect(masterGain);

    osc.start(startAt);
    harmonic.start(startAt);
    osc.stop(endAt + 0.04);
    harmonic.stop(endAt + 0.04);
  }
}

/**
 * 播放清晰悦耳的多音提示铃声（约 1.65s，正弦 + 三角谐波，支持 iOS 异步恢复）。
 */
export function playGentleChime(options?: { userGesture?: boolean; force?: boolean }): void {
  try {
    if (!options?.force && !options?.userGesture && !getClientWorkbenchPreferences().timer_sound_enabled) {
      return;
    }
    if (options?.userGesture) {
      primeAudioContext();
    }
    const ctx = getAudioContext();
    if (!ctx) return;

    if (ctx.state === 'suspended') {
      const resumePromise = ctx.resume();
      if (options?.userGesture) {
        scheduleMultiToneChime(ctx);
      } else {
        void resumePromise
          .then(() => {
            scheduleMultiToneChime(ctx);
          })
          .catch(() => {
            // Audio blocked by browser policy
          });
      }
      return;
    }

    scheduleMultiToneChime(ctx);
  } catch {
    // Gracefully skip audio on unsupported environments
  }
}

/**
 * 「试听提示音」按钮专用：在用户手势内同步解锁并立即播放完整提示音 + 轻震动。
 */
export function testTimerChime(): void {
  playGentleChime({ userGesture: true, force: true });
  triggerTimerVibration({ force: true });
}

export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      !parsed.username &&
      !parsed.password &&
      Boolean(parsed.hostname)
    );
  } catch {
    return false;
  }
}
