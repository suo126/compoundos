import {
  DAILY_CORE_PILLARS,
  type DailyCorePillar,
  type DashboardResponse,
  type FocusSessionRecord,
  type Pillar,
  type VaultItem,
  type WeeklyPillarDay,
} from '@/types/compound';
import type { KnowledgeCard } from './output';

// ============================================================================
// CompoundOS v2.3 — 纯函数集合（浏览器、Node 单测共用，零 React/Next 依赖）
// ============================================================================

export const MILESTONE_SEEN_LEVEL_KEY = 'compoundos_v2_seen_level_v1';
export const MILESTONE_DISMISSED_KEY = 'compoundos_v2_milestone_dismissed_v1';
export const ENGLISH_LAB_AUTH_KEY = 'compoundos_english_lab_local_auth_v1';

const WEEKDAY_CN = ['日', '一', '二', '三', '四', '五', '六'] as const;

export interface WeeklyPillarSeriesDay {
  date: string;
  weekday: string;
  english: number;
  coding: number;
  reading: number;
  fitness: number;
  total: number;
}

export interface WeeklyPillarSeries {
  days: WeeklyPillarSeriesDay[];
  totals: Record<Pillar, number>;
  maxTotal: number;
}

function clampMinutes(val: unknown): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n);
}

function weekdayLabelForDate(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '';
  const dt = new Date(Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!));
  return WEEKDAY_CN[dt.getUTCDay()] ?? '';
}

/**
 * 将近 7 天支柱分布整理为四栏堆叠柱状图序列与汇总。
 * thinking 保留在 totals.thinking 中，四栏堆叠与 maxTotal 按 english/coding/reading/fitness 计算。
 */
export function buildWeeklyPillarSeries(
  weekly: readonly WeeklyPillarDay[] | null | undefined,
): WeeklyPillarSeries {
  const totals: Record<Pillar, number> = {
    english: 0,
    coding: 0,
    reading: 0,
    thinking: 0,
    fitness: 0,
  };

  if (!Array.isArray(weekly) || weekly.length === 0) {
    return { days: [], totals, maxTotal: 1 };
  }

  let maxTotal = 1;
  const days: WeeklyPillarSeriesDay[] = weekly.map((row) => {
    const english = clampMinutes(row?.english);
    const coding = clampMinutes(row?.coding);
    const reading = clampMinutes(row?.reading);
    const fitness = clampMinutes(row?.fitness);
    const thinking = clampMinutes(row?.thinking);
    const total = english + coding + reading + fitness;

    totals.english += english;
    totals.coding += coding;
    totals.reading += reading;
    totals.fitness += fitness;
    totals.thinking += thinking;

    if (total > maxTotal) maxTotal = total;

    const date = typeof row?.date === 'string' ? row.date : '';
    return {
      date,
      weekday: weekdayLabelForDate(date),
      english,
      coding,
      reading,
      fitness,
      total,
    };
  });

  return { days, totals, maxTotal };
}

/**
 * 挑出今日尚未启动的支柱（优先 focused_minutes === 0 且 logs_count === 0 且 !completed）。
 * 按 DAILY_CORE_PILLARS 顺序返回第一个；四栏都已动则返回 null。
 */
export function pickMinimalActionPillar(
  pillars: DashboardResponse['pillars'] | null | undefined,
): DailyCorePillar | null {
  if (!pillars) return null;
  for (const pillar of DAILY_CORE_PILLARS) {
    const prog = pillars[pillar];
    if (!prog) continue;
    if (!prog.completed && (prog.focused_minutes ?? 0) <= 0 && (prog.logs_count ?? 0) <= 0) {
      return pillar;
    }
  }
  return null;
}

export interface MilestoneBannerItem {
  kind: 'grand_slam' | 'level';
  title: string;
  subtitle: string;
}

export interface MilestoneBannerData {
  signature: string;
  grandSlam: boolean;
  levelUp: boolean;
  level: number;
  items: MilestoneBannerItem[];
}

/**
 * 根据 dashboard 与上次已读等级，计算是否展示纸质里程碑横幅（今日大满贯 / 升级）。
 */
export function getMilestoneBanner(
  dashboard: DashboardResponse | null | undefined,
  seenLevel?: number | null,
): MilestoneBannerData | null {
  if (!dashboard || !dashboard.stats) return null;

  const allCompleted =
    Boolean(dashboard.pillars) &&
    DAILY_CORE_PILLARS.every((p) => Boolean(dashboard.pillars[p]?.completed));
  const grandSlam =
    allCompleted ||
    (Boolean(dashboard.date) && dashboard.stats.last_perfect_date === dashboard.date);

  const currentLevel = Math.max(1, Math.floor(Number(dashboard.stats.level) || 1));
  const validSeen =
    typeof seenLevel === 'number' && Number.isFinite(seenLevel) && seenLevel >= 1
      ? Math.floor(seenLevel)
      : null;
  const levelUp = validSeen !== null && currentLevel > validSeen;

  if (!grandSlam && !levelUp) return null;

  const items: MilestoneBannerItem[] = [];
  if (grandSlam) {
    items.push({
      kind: 'grand_slam',
      title: '今日大满贯 · 四栏全部达成',
      subtitle: '+50 XP 已入账',
    });
  }
  if (levelUp) {
    items.push({
      kind: 'level',
      title: `升级到 Lv.${currentLevel}`,
      subtitle: '持续复利，稳步推进',
    });
  }

  const sigParts = [
    dashboard.date || 'unknown',
    ...(grandSlam ? ['grand_slam'] : []),
    ...(levelUp ? [`lv${currentLevel}`] : []),
  ];

  return {
    signature: sigParts.join(':'),
    grandSlam,
    levelUp,
    level: currentLevel,
    items,
  };
}

/**
 * 从卡片池随机（或按确定性种子）抽取一张未在本轮抽过的盲盒卡片。
 * 池为空或已全部抽完时返回 null（调用方可据此重置 excludeIds）。
 */
export function pickBlindBoxCard(
  pool: readonly KnowledgeCard[],
  excludeIds: readonly string[] = [],
  seed?: number,
): KnowledgeCard | null {
  if (!Array.isArray(pool) || pool.length === 0) return null;
  const excluded = new Set(excludeIds);
  const candidates = pool.filter((card) => !excluded.has(card.id));
  if (candidates.length === 0) return null;

  if (typeof seed === 'number' && Number.isFinite(seed)) {
    const idx = Math.abs(Math.floor(seed)) % candidates.length;
    return candidates[idx] ?? null;
  }

  const idx = Math.floor(Math.random() * candidates.length);
  return candidates[idx] ?? null;
}

export interface DayReplaySummary {
  count: number;
  totalMinutes: number;
  totalXp: number;
  pillarCounts: Record<Pillar, number>;
  microCount: number;
}

/**
 * 汇总某日回看的条数、专注分钟、XP 与各支柱分布。
 */
export function summarizeDayReplay(
  items: readonly VaultItem[] | null | undefined,
  sessions: readonly FocusSessionRecord[] | null | undefined,
): DayReplaySummary {
  const pillarCounts: Record<Pillar, number> = {
    english: 0,
    coding: 0,
    reading: 0,
    thinking: 0,
    fitness: 0,
  };

  let totalXp = 0;
  let microCount = 0;
  const safeItems = Array.isArray(items) ? items : [];
  for (const item of safeItems) {
    const p = item?.pillar;
    if (p && p in pillarCounts) {
      pillarCounts[p as Pillar] += 1;
    }
    totalXp += Math.max(0, Math.round(Number(item?.xp_earned) || 0));
    if (item?.is_micro_log) microCount += 1;
  }

  let totalMinutes = 0;
  const safeSessions = Array.isArray(sessions) ? sessions : [];
  for (const session of safeSessions) {
    totalMinutes += Math.max(0, Math.round(Number(session?.duration_minutes) || 0));
  }

  return {
    count: safeItems.length,
    totalMinutes,
    totalXp,
    pillarCounts,
    microCount,
  };
}

/**
 * 将 ISO 时间戳格式化为 24 小时制 HH:mm；非法时间戳返回 "--:--"。
 */
export function formatClockTime(
  iso: string | null | undefined,
  timeZone?: string,
): string {
  if (!iso || typeof iso !== 'string') return '--:--';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '--:--';
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      ...(timeZone ? { timeZone } : {}),
    }).formatToParts(dt);
    const hh = parts.find((p) => p.type === 'hour')?.value ?? '';
    const mm = parts.find((p) => p.type === 'minute')?.value ?? '';
    if (hh && mm) return `${hh === '24' ? '00' : hh}:${mm}`;
  } catch {
    // fallback below
  }
  const hh = String(dt.getHours()).padStart(2, '0');
  const mm = String(dt.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export type QuickAskMode = 'quick' | 'reading' | 'coding' | 'english';

export interface QuickAskPromptContext {
  bookTitle?: string | null;
  page?: number | null;
  totalPages?: number | null;
  nodePhase?: string | null;
  nodeTitle?: string | null;
  words?: ReadonlyArray<{ word: string; meaning?: string | null }>;
  siteUrl?: string | null;
}

/**
 * 为全局 AI 四合一抽屉构造简洁、直接、中文克制的系统提示词。
 */
export function buildQuickAskPrompt(
  mode: QuickAskMode,
  ctx?: QuickAskPromptContext,
): string {
  if (mode === 'reading') {
    const title = ctx?.bookTitle?.trim();
    const pageInfo =
      typeof ctx?.page === 'number' && ctx.page > 0
        ? typeof ctx?.totalPages === 'number' && ctx.totalPages > 0
          ? `第 ${ctx.page} / ${ctx.totalPages} 页`
          : `第 ${ctx.page} 页`
        : '';
    const bookLine = title
      ? `用户当前在读书籍：《${title}》${pageInfo ? `（${pageInfo}）` : ''}。`
      : '用户暂未登记在读书籍，请结合用户提问进行深度阅读陪练。';
    return [
      '你是克制、直击本质的阅读伴读教练。',
      bookLine,
      '回答请用简明中文分段给出：核心机制、一个生活类比或反例，以及一个留给用户自己思考的反问。不要编造书中未提到的章号或情节。',
    ].join('\n');
  }

  if (mode === 'coding') {
    const phase = ctx?.nodePhase?.trim();
    const title = ctx?.nodeTitle?.trim();
    const nodeLine =
      phase || title
        ? `用户当前编程路线图节点：${[phase, title].filter(Boolean).join(' · ')}。`
        : '用户正在推进编程学习与项目开发。';
    return [
      '你是务实的全栈工程导师，专注定位卡点与澄清概念。',
      nodeLine,
      '请先给直接结论，再给最小可验证步骤与常见坑点；避免泛泛而谈。',
    ].join('\n');
  }

  if (mode === 'english') {
    const list = (ctx?.words ?? [])
      .filter((w) => w.word?.trim())
      .slice(0, 8)
      .map((w) => (w.meaning?.trim() ? `${w.word.trim()}（${w.meaning.trim()}）` : w.word.trim()));
    const wordsLine =
      list.length > 0
        ? `用户今日待练词卡：${list.join('、')}。`
        : '用户正在练习英语造句与地道表达。';
    const siteLine = ctx?.siteUrl?.trim() ? `配套练习站：${ctx.siteUrl.trim()}。` : '';
    return [
      '你是直接、细致的英语写作与造句教练。',
      wordsLine,
      siteLine,
      '请针对用户提交的英文句子：1) 指出语法、时态或搭配问题（没有就明确说明自然）；2) 给出 1 句更地道的改写；3) 如有机会顺带点拨如何用上今日词卡里的 1 个表达。中文讲解，简洁清晰。',
    ]
      .filter(Boolean)
      .join('\n');
  }

  return [
    '你是直接、克制的个人学习助手。',
    '用户会随手丢来一个概念、对比或困惑。请用简明中文讲清核心区别或底层原理，举一个具体例子，避免客套与冗余铺垫。',
  ].join('\n');
}

/**
 * 安全提取 URL 的 host（用于状态标签），非法地址返回 null。
 */
export function extractUrlHost(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).host || null;
  } catch {
    return null;
  }
}
