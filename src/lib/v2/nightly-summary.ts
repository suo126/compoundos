import type { BookItem, DailyCorePillar, DashboardData } from '@/types/compound';
import type { KnowledgeCard } from './output';

// ============================================================================
// CompoundOS v2.12 — 今日 8 行夜结（Nightly Wrap）纯函数模块
// 零 React / DOM / fetch 依赖；绝不调用 new Date() 作为日期键。
// ============================================================================

export const MAX_NIGHTLY_LINES = 8;
export const NIGHTLY_EMPTY_LINE = '今天还没动笔，点上方说一句就行';

export const NIGHTLY_MOOD_STORAGE_KEY = 'compoundos_v2_mood_v1';
export const NIGHTLY_MOOD_CHANGE_EVENT = 'compoundos:mood-change';

export const NIGHTLY_MOOD_LABELS: Readonly<Record<string, string>> = {
  clear: '通透',
  steady: '平稳',
  tired: '累',
  spark: '灵感',
};

const FOCUS_PILLAR_ORDER: readonly DailyCorePillar[] = [
  'reading',
  'coding',
  'english',
  'fitness',
];

const FOCUS_PILLAR_LABELS: Record<DailyCorePillar, string> = {
  reading: '读书',
  coding: '编程',
  english: '英语',
  fitness: '健身',
};

export interface NightlyFitnessLogLike {
  id?: string;
  log_date: string;
  exercise_name: string;
  sets?: number | null;
}

export interface NightlyFitnessOverviewLike {
  today_logs?: readonly NightlyFitnessLogLike[] | null;
  recent_logs?: readonly NightlyFitnessLogLike[] | null;
  exerciseHistoryMap?: Record<
    string,
    {
      exercise_name: string;
      last?: {
        log_id?: string;
        log_date: string;
        sets?: number | null;
      } | null;
    }
  > | null;
}

export interface NightlyReadingBook {
  title: string;
  note?: string | null;
}

export interface NightlySummaryInput {
  /** 必须由调用方从 data.today / dashboard.date 传入（YYYY-MM-DD） */
  today: string;
  cards?: readonly KnowledgeCard[] | null;
  reviewedCount?: number | null;
  dueCount?: number | null;
  dashboard?: Pick<DashboardData, 'pillars'> | null;
  fitnessLines?: readonly string[] | null;
  fitnessLogs?: readonly NightlyFitnessLogLike[] | null;
  fitnessOverview?: NightlyFitnessOverviewLike | null;
  moodLabel?: string | null;
  readingBook?: NightlyReadingBook | null;
}

export interface NightlySummaryResult {
  today: string;
  lines: string[];
  markdown: string;
  isEmpty: boolean;
  stats: {
    outputCount: number;
    reviewedCount: number;
    dueCount: number;
    focusedMinutes: number;
    fitnessCount: number;
    hasMood: boolean;
    hasBook: boolean;
  };
}

function cleanSingleLine(raw: string): string {
  return raw.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function truncateText(raw: string, maxChars: number): string {
  const chars = Array.from(raw);
  if (chars.length <= maxChars) return raw;
  return `${chars.slice(0, Math.max(1, maxChars - 1)).join('')}…`;
}

function wrapBookTitle(raw: string): string {
  const cleaned = cleanSingleLine(raw);
  if (!cleaned) return '';
  if (cleaned.startsWith('《') && cleaned.endsWith('》')) return cleaned;
  return `《${cleaned}》`;
}

function safeNonNegInt(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

/**
 * 格式化夜结导出文件名：`夜结-YYYY-MM-DD.md`
 */
export function formatNightlyFilename(today: string): string {
  const safeDate = cleanSingleLine(today) || 'today';
  return `夜结-${safeDate}.md`;
}

/**
 * 从 localStorage（compoundos_v2_mood_v1）读取指定日期的状态中文标签。
 */
export function readMoodLabelForDate(
  date: string,
  storage?: Pick<Storage, 'getItem'> | null,
): string | null {
  const key = cleanSingleLine(date);
  if (!key) return null;
  const store =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? (() => {
            try {
              return window.localStorage;
            } catch {
              return null;
            }
          })()
        : null;
  if (!store) return null;

  try {
    const raw = store.getItem(NIGHTLY_MOOD_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const moodId = (parsed as Record<string, unknown>)[key];
    if (typeof moodId !== 'string') return null;
    return NIGHTLY_MOOD_LABELS[moodId] ?? null;
  } catch {
    return null;
  }
}

/**
 * 将今日健身日志按动作聚合为「动作名 N 组」短语列表（仅统计 log_date === today）。
 */
export function summarizeTodayFitnessLogs(
  logs: readonly NightlyFitnessLogLike[] | null | undefined,
  today: string,
): string[] {
  if (!logs || logs.length === 0 || !today) return [];
  const counts = new Map<string, number>();

  for (const log of logs) {
    if (!log || log.log_date !== today) continue;
    const name = cleanSingleLine(log.exercise_name ?? '');
    if (!name) continue;
    const sets =
      typeof log.sets === 'number' && Number.isFinite(log.sets) && log.sets > 0
        ? Math.round(log.sets)
        : 1;
    counts.set(name, (counts.get(name) ?? 0) + sets);
  }

  return Array.from(counts.entries()).map(([name, sets]) => `${name} ${sets} 组`);
}

/**
 * 从 FitnessOverview（today_logs / recent_logs / exerciseHistoryMap）提取今日训练摘要。
 */
export function summarizeFitnessOverviewForDay(
  overview: NightlyFitnessOverviewLike | null | undefined,
  today: string,
): string[] {
  if (!overview || !today) return [];

  const fromToday = (overview.today_logs ?? []).filter(
    (log): log is NightlyFitnessLogLike => Boolean(log && log.log_date === today),
  );
  const fromRecent = (overview.recent_logs ?? []).filter(
    (log): log is NightlyFitnessLogLike => Boolean(log && log.log_date === today),
  );

  const merged: NightlyFitnessLogLike[] = [];
  if (fromToday.length > 0) {
    const seenIds = new Set<string>();
    for (const item of fromToday) {
      merged.push(item);
      if (item.id) seenIds.add(item.id);
    }
    for (const item of fromRecent) {
      if (item.id && !seenIds.has(item.id)) {
        seenIds.add(item.id);
        merged.push(item);
      }
    }
  } else if (fromRecent.length > 0) {
    merged.push(...fromRecent);
  } else if (overview.exerciseHistoryMap) {
    for (const entry of Object.values(overview.exerciseHistoryMap)) {
      if (!entry || !entry.last || entry.last.log_date !== today) continue;
      const name = cleanSingleLine(entry.exercise_name ?? '');
      if (!name) continue;
      merged.push({
        id: entry.last.log_id,
        log_date: today,
        exercise_name: name,
        sets: entry.last.sets,
      });
    }
  }

  return summarizeTodayFitnessLogs(merged, today);
}

/**
 * 从书架列表中挑出最近更新的一本在读书籍。
 */
export function pickCurrentReadingBook(
  books: readonly BookItem[] | null | undefined,
): NightlyReadingBook | null {
  if (!books || books.length === 0) return null;
  const reading = books
    .map((book, index) => ({ book, index }))
    .filter(({ book }) => book && book.status === 'reading' && cleanSingleLine(book.title).length > 0);
  if (reading.length === 0) return null;

  reading.sort((a, b) => {
    const ta = Date.parse(a.book.updated_at || a.book.created_at || '');
    const tb = Date.parse(b.book.updated_at || b.book.created_at || '');
    const validA = Number.isFinite(ta);
    const validB = Number.isFinite(tb);
    if (validA !== validB) return validA ? -1 : 1;
    if (validA && validB && tb !== ta) return tb - ta;
    return a.index - b.index;
  });

  const picked = reading[0]!.book;
  const title = cleanSingleLine(picked.title);
  let note: string | undefined;
  if (picked.total_pages > 0 && picked.current_page > 0) {
    note = `第 ${picked.current_page}/${picked.total_pages} 页`;
  } else if (picked.current_page > 0) {
    note = `第 ${picked.current_page} 页`;
  }
  return { title, note };
}

function pickTomorrowFirstLine(todayCards: readonly KnowledgeCard[]): string | null {
  if (todayCards.length === 0) return null;

  const sorted = todayCards
    .map((card, index) => ({ card, index }))
    .sort((a, b) => {
      const ta = Date.parse(a.card.created_at || '');
      const tb = Date.parse(b.card.created_at || '');
      const validA = Number.isFinite(ta);
      const validB = Number.isFinite(tb);
      if (validA !== validB) return validA ? -1 : 1;
      if (validA && validB && tb !== ta) return tb - ta;
      return a.index - b.index;
    });

  for (const { card } of sorted) {
    const q = cleanSingleLine(card.review_question ?? '');
    if (q) return truncateText(q, 42);
  }
  const latest = sorted[0]!.card;
  const core = cleanSingleLine(latest.core ?? '');
  if (core) return truncateText(core, 42);
  const title = cleanSingleLine(latest.title ?? '');
  return title ? truncateText(title, 42) : null;
}

/**
 * 构建「今日 8 行夜结」结构化结果（严格 <= 8 行，空日单行提示，仅选状态不伪造输出）。
 */
export function buildNightlySummary(input: NightlySummaryInput): NightlySummaryResult {
  const today = cleanSingleLine(input.today);
  const todayCards = (input.cards ?? []).filter(
    (card): card is KnowledgeCard => Boolean(card && card.date === today && !card.legacy),
  );
  const reviewedCount = safeNonNegInt(input.reviewedCount);
  const dueCount = safeNonNegInt(input.dueCount);
  const moodLabel = input.moodLabel ? cleanSingleLine(input.moodLabel) || null : null;

  const focusParts: string[] = [];
  let focusedMinutes = 0;
  if (input.dashboard?.pillars) {
    for (const pillar of FOCUS_PILLAR_ORDER) {
      const progress = input.dashboard.pillars[pillar];
      const mins = safeNonNegInt(progress?.focused_minutes);
      if (mins > 0) {
        focusedMinutes += mins;
        focusParts.push(`${FOCUS_PILLAR_LABELS[pillar]} ${mins} 分`);
      }
    }
  }

  let fitnessItems: string[] = [];
  if (input.fitnessLines && input.fitnessLines.length > 0) {
    fitnessItems = input.fitnessLines.map(cleanSingleLine).filter(Boolean);
  } else if (input.fitnessLogs && input.fitnessLogs.length > 0) {
    fitnessItems = summarizeTodayFitnessLogs(input.fitnessLogs, today);
  } else if (input.fitnessOverview) {
    fitnessItems = summarizeFitnessOverviewForDay(input.fitnessOverview, today);
  }

  const bookTitle = input.readingBook?.title ? cleanSingleLine(input.readingBook.title) : '';
  const bookNote = input.readingBook?.note ? cleanSingleLine(input.readingBook.note) : '';
  const hasBook = bookTitle.length > 0;

  const hasOutputs = todayCards.length > 0;
  const hasReviews = reviewedCount > 0;
  const hasFocus = focusParts.length > 0;
  const hasFitness = fitnessItems.length > 0;
  const hasMood = Boolean(moodLabel);

  // 空日规则：无输出、无复习、无专注、无健身、且无状态 -> 仅返回单行轻提示
  if (!hasOutputs && !hasReviews && !hasFocus && !hasFitness && !hasMood) {
    return {
      today,
      lines: [NIGHTLY_EMPTY_LINE],
      markdown: NIGHTLY_EMPTY_LINE,
      isEmpty: true,
      stats: {
        outputCount: 0,
        reviewedCount: 0,
        dueCount,
        focusedMinutes: 0,
        fitnessCount: 0,
        hasMood: false,
        hasBook,
      },
    };
  }

  const lines: string[] = [];
  lines.push(`## ${today} 夜结`);

  if (moodLabel) {
    lines.push(`- 状态：${moodLabel}`);
  }

  if (hasOutputs) {
    const visibleTitles = todayCards
      .slice(0, 3)
      .map((card) => wrapBookTitle(truncateText(cleanSingleLine(card.title || '未命名'), 18)))
      .filter(Boolean);
    const suffix = todayCards.length > 3 ? '…' : '';
    const titlePart = visibleTitles.length > 0 ? ` — ${visibleTitles.join('')}${suffix}` : '';
    lines.push(`- 输出：${todayCards.length} 条${titlePart}`);
  }

  if (hasReviews) {
    lines.push(`- 复习：今日复习 ${reviewedCount} 张 · 还有 ${dueCount} 张到期`);
  }

  if (hasFocus) {
    lines.push(`- 专注：${focusParts.join(' · ')}`);
  }

  if (hasFitness) {
    const visible = fitnessItems.slice(0, 3).join(' · ');
    const fitnessSuffix = fitnessItems.length > 3 ? ` 等 ${fitnessItems.length} 项` : '';
    lines.push(`- 健身：${visible}${fitnessSuffix}`);
  }

  if (hasBook) {
    const formattedBook = wrapBookTitle(truncateText(bookTitle, 22));
    const notePart = bookNote ? `（${truncateText(bookNote, 24)}）` : '';
    lines.push(`- 书：在读${formattedBook}${notePart}`);
  }

  if (lines.length < MAX_NIGHTLY_LINES && hasOutputs) {
    const tomorrowLine = pickTomorrowFirstLine(todayCards);
    if (tomorrowLine) {
      lines.push(`- 明日第一句：${tomorrowLine}`);
    }
  }

  const cappedLines = lines
    .map(cleanSingleLine)
    .filter(Boolean)
    .slice(0, MAX_NIGHTLY_LINES);

  return {
    today,
    lines: cappedLines,
    markdown: cappedLines.join('\n'),
    isEmpty: false,
    stats: {
      outputCount: todayCards.length,
      reviewedCount,
      dueCount,
      focusedMinutes,
      fitnessCount: fitnessItems.length,
      hasMood,
      hasBook,
    },
  };
}
