import type {
  BookItem,
  BookStatus,
  BookTocChapter,
  BookTocMetaMap,
  DailyLogRecord,
  Pillar,
  ReadingInboxItem,
  ReadingInboxSourceType,
} from '@/types/compound';
import {
  BOOK_TOC_DRAFT_KEY,
  extractChapterNumberFromLabel,
  getBookIdStorageKey,
  normalizeBookTocKey,
  parseChineseNumeral,
} from '@/lib/book-toc';
import { sanitizeBookChaptersRecord } from '@/lib/storage-hygiene';

export {
  BOOK_TOC_DRAFT_KEY,
  extractChapterNumberFromLabel,
  getBookIdStorageKey,
  parseChineseNumeral,
};

// ============================================================================
// Reading & Thinking V2.0 Shared Domain Types (Within Allowed Boundary)
// ============================================================================

export interface MentalModelCard {
  id: string;
  log_date: string;
  pillar: Extract<Pillar, 'reading' | 'thinking'>;
  title: string;
  /** 一句核心精髓（优先 loot_summary，兜底第一条 takeaway） */
  essence: string;
  takeaways: string[];
  action_scenario: string;
  /** 从 full_notes 提炼的反例与适用边界片段（若存在） */
  counterexample: string | null;
  review_question: string;
  tags: string[];
  source_type: string;
  full_notes: string;
  xp_earned: number;
  notion_url: string | null;
  doc_ref: string | null;
  created_at: string;
}

export interface BookChapterSnapshot {
  book_title: string;
  chapter: string;
  summary: string;
  updated_at: string;
  log_id?: string;
}

export interface ReadingOverviewResponse {
  ok: true;
  books: BookItem[];
  inbox: ReadingInboxItem[];
  unprocessed_inbox_count: number;
  processed_inbox_count: number;
  models: MentalModelCard[];
  /** 由 daily_logs 推导出的每本书最近章节与核心收获（零 schema 变更，按标准化书名索引） */
  book_chapters?: Record<string, BookChapterSnapshot>;
  configured?: boolean;
  warning?: string | null;
}

export interface PatchBookExtendedResponse {
  ok: true;
  book: BookItem;
  xp_earned?: number;
  total_xp?: number;
  delta_pages: number;
  progress_percent: number;
  just_finished: boolean;
  grand_slam_triggered?: boolean;
}

export interface CreateReadingInboxExtendedResponse {
  ok: true;
  item: ReadingInboxItem;
  xp_earned: number;
  total_xp?: number;
}

export interface GetReadingInboxExtendedResponse {
  ok: true;
  items: ReadingInboxItem[];
  unprocessed_count: number;
  processed_count: number;
}

// ============================================================================
// Constants & Pure Domain Helpers
// ============================================================================

export const BOOK_CATEGORY_PRESETS = [
  '心理学',
  '经济学',
  '投资学',
  '商业传记',
  '哲学思维',
  '技术架构',
  '历史社科',
  '文学经典',
] as const;

export const BOOK_STATUS_META: Record<
  BookStatus,
  {
    label: string;
    badgeClass: string;
  }
> = {
  reading: {
    label: '在读',
    badgeClass:
      'border border-amber-accent/35 bg-amber-accent/15 text-amber-ink',
  },
  finished: {
    label: '已完读',
    badgeClass:
      'border border-mint-accent/35 bg-mint-accent/15 text-mint-ink',
  },
  wishlist: {
    label: '想读',
    badgeClass:
      'border border-sky-accent/30 bg-sky-accent/12 text-sky-ink',
  },
};

export interface BookCoverTheme {
  id: 'coral' | 'sky' | 'mint' | 'violet' | 'mango';
  coverBg: string;
  borderColor: string;
  bandColor: string;
  inkColor: string;
  subInkColor: string;
}

const BOOK_COVER_THEMES: readonly BookCoverTheme[] = [
  {
    id: 'coral',
    coverBg: 'linear-gradient(155deg, #b83741 0%, #8f222c 62%, #681720 100%)',
    borderColor: 'rgba(255, 168, 174, 0.34)',
    bandColor: 'rgba(255, 198, 130, 0.5)',
    inkColor: '#fff7f2',
    subInkColor: 'rgba(255, 228, 224, 0.82)',
  },
  {
    id: 'sky',
    coverBg: 'linear-gradient(155deg, #2768b8 0%, #1c4c8c 62%, #133463 100%)',
    borderColor: 'rgba(154, 210, 255, 0.34)',
    bandColor: 'rgba(130, 202, 255, 0.5)',
    inkColor: '#f2f8ff',
    subInkColor: 'rgba(212, 234, 255, 0.82)',
  },
  {
    id: 'mint',
    coverBg: 'linear-gradient(155deg, #178269 0%, #116250 62%, #0c4539 100%)',
    borderColor: 'rgba(148, 245, 218, 0.34)',
    bandColor: 'rgba(100, 232, 196, 0.48)',
    inkColor: '#f0fffb',
    subInkColor: 'rgba(206, 250, 238, 0.82)',
  },
  {
    id: 'violet',
    coverBg: 'linear-gradient(155deg, #6545b0 0%, #4b318a 62%, #352166 100%)',
    borderColor: 'rgba(204, 186, 255, 0.34)',
    bandColor: 'rgba(192, 170, 255, 0.5)',
    inkColor: '#f8f5ff',
    subInkColor: 'rgba(232, 222, 255, 0.82)',
  },
  {
    id: 'mango',
    coverBg: 'linear-gradient(155deg, #b87414 0%, #8f570d 62%, #663d08 100%)',
    borderColor: 'rgba(255, 222, 148, 0.36)',
    bandColor: 'rgba(255, 210, 117, 0.55)',
    inkColor: '#fffaf0',
    subInkColor: 'rgba(255, 238, 204, 0.84)',
  },
] as const;

/**
 * Deterministic tactile bookcloth cover palette keyed by book title.
 */
export function getBookCoverTheme(title: string): BookCoverTheme {
  const clean = title.trim();
  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return BOOK_COVER_THEMES[hash % BOOK_COVER_THEMES.length] ?? BOOK_COVER_THEMES[0];
}

export const INBOX_SOURCE_META: Record<
  ReadingInboxSourceType,
  {
    label: string;
    placeholderTitle: string;
    pillActiveClass: string;
    badgeClass: string;
  }
> = {
  book: {
    label: '书籍',
    placeholderTitle: '选填书名（如：思考，快与慢）',
    pillActiveClass:
      'border border-amber-accent/45 bg-amber-accent/18 text-amber-ink dark:shadow-[inset_0_1px_0_rgba(255,236,184,0.22)]',
    badgeClass:
      'border border-amber-accent/32 bg-amber-accent/14 text-amber-ink',
  },
  tweet: {
    label: '推文',
    placeholderTitle: '选填作者或主题（如：@naval / 复利）',
    pillActiveClass:
      'border border-sky-accent/45 bg-sky-accent/18 text-sky-ink dark:shadow-[inset_0_1px_0_rgba(194,228,255,0.22)]',
    badgeClass:
      'border border-sky-accent/32 bg-sky-accent/14 text-sky-ink',
  },
  idea: {
    label: '灵感',
    placeholderTitle: '选填灵感主题（如：决策偏误）',
    pillActiveClass:
      'border border-coral-accent/45 bg-coral-accent/18 text-coral-ink dark:shadow-[inset_0_1px_0_rgba(255,204,204,0.22)]',
    badgeClass:
      'border border-coral-accent/32 bg-coral-accent/14 text-coral-ink',
  },
};

export const BOOK_PROGRESS_XP = 20;
export const BOOK_FINISHED_BONUS_XP = 50;
export const INBOX_CAPTURE_XP = 5;

const INTERNAL_MICRO_LOG_SOURCES = new Set([
  'book_progress',
  'book_finished',
  'reading_inbox_capture',
]);

/**
 * 计算书籍阅读进度百分比：
 * - 0 页为 0%
 * - 达到 totalPages 为 100%
 * - 中间页数严格落在 1%~99%，避免 499/500 误判为 100% 完读
 */
export function computeBookProgressPercent(
  currentPage: number,
  totalPages: number,
): number {
  const safeTotal = Math.max(1, Math.round(totalPages));
  const safeCurrent = Math.max(0, Math.min(safeTotal, Math.round(currentPage)));
  if (safeCurrent === 0) return 0;
  if (safeCurrent >= safeTotal) return 100;
  const raw = Math.round((safeCurrent / safeTotal) * 100);
  return Math.max(1, Math.min(99, raw));
}

/**
 * 书架排序：在读置顶 -> 想读 -> 已完读，同组内按 updated_at 倒序
 */
export function sortBookshelf(books: BookItem[]): BookItem[] {
  const rank: Record<BookStatus, number> = {
    reading: 0,
    wishlist: 1,
    finished: 2,
  };
  return [...books].sort((a, b) => {
    const rankDiff = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
    if (rankDiff !== 0) return rankDiff;
    const timeA = Date.parse(a.updated_at) || 0;
    const timeB = Date.parse(b.updated_at) || 0;
    return timeB - timeA;
  });
}

/**
 * 判断一条 daily_logs 是否为系统内部微打卡（如书架推进进度日志），
 * 以避免污染「思维模型陈列墙」。
 */
export function isInternalReadingMicroLog(log: DailyLogRecord): boolean {
  const raw =
    log.raw_payload && typeof log.raw_payload === 'object'
      ? (log.raw_payload as Record<string, unknown>)
      : null;

  if (raw) {
    const source = raw.source;
    if (typeof source === 'string' && INTERNAL_MICRO_LOG_SOURCES.has(source)) {
      return true;
    }
  }

  // 兜底识别历史书架自动推进流水（如 `推进《xxx》至 40% (+20页)` 且无多条提纯结论）
  const title = (log.title ?? '').trim();
  const hasMultipleTakeaways =
    raw && Array.isArray(raw.takeaways) && raw.takeaways.length >= 2;
  if (
    !hasMultipleTakeaways &&
    /^(?:推进|完读)《.+》.*\+\d+\s*页/.test(title)
  ) {
    return true;
  }

  return false;
}

function normalizeForSimilarity(text: string): string {
  return text
    .replace(/[《》「」『』""''（）()【】[\]\s·\-—–:：,，.。!！?？/]+/g, '')
    .toLowerCase();
}

/**
 * 消除卡片标题与摘要完全相同或近乎重复的视觉噪音。
 * 若 essence 与 title 高度重合，返回 null 避免重复渲染两遍。
 */
export function getNonRedundantEssence(
  title: string,
  essence: string | null | undefined,
): string | null {
  const cleanEssence = (essence ?? '').trim();
  if (!cleanEssence) return null;
  const normTitle = normalizeForSimilarity(title);
  const normEssence = normalizeForSimilarity(cleanEssence);
  if (!normEssence || normEssence === normTitle) return null;
  if (
    normTitle.length >= 4 &&
    normEssence.includes(normTitle) &&
    normEssence.length - normTitle.length <= 10
  ) {
    return null;
  }
  return cleanEssence;
}

/**
 * 区分「真正沉淀的思维模型卡片」与「快速阅读日志 / 页码进度流水」。
 * 快速阅读日志应单独归入轻量阅读流水，绝不伪装成思维模型卡片塞入陈列墙。
 */
export function isQuickReadingLogCard(card: MentalModelCard): boolean {
  if (
    card.source_type === 'quick_loot' ||
    card.source_type === 'book_progress' ||
    card.source_type === 'book_finished'
  ) {
    return true;
  }

  const takeaways = Array.isArray(card.takeaways) ? card.takeaways : [];
  const fullNotes = typeof card.full_notes === 'string' ? card.full_notes : '';
  const tags = Array.isArray(card.tags) ? card.tags : [];
  const title = typeof card.title === 'string' ? card.title : '';
  const essence = typeof card.essence === 'string' ? card.essence : '';

  const hasRichStructure =
    takeaways.length >= 2 ||
    Boolean(card.counterexample) ||
    fullNotes.trim().length >= 160;

  if (hasRichStructure) {
    return false;
  }

  const combined = `${title} ${essence}`;
  const looksLikePageProgress =
    /^(?:推进|完读)《.+》/.test(title) ||
    /(?:读到|看到|进度|第)\s*\d+\s*[页pP%]/.test(combined) ||
    /\+\d+\s*页/.test(combined) ||
    /\b[pP]\.?\s*\d+(?:\s*[-~至到]\s*[pP]?\.?\s*\d+)?\b/.test(combined);

  if (looksLikePageProgress) {
    return true;
  }

  const hasChapterTag = tags.some(
    (t) => typeof t === 'string' && (t.toLowerCase().startsWith('chapter:') || t === '阅读进度'),
  );
  if (hasChapterTag && !hasRichStructure) {
    return true;
  }

  const hasGenericQuickAction =
    !card.action_scenario ||
    card.action_scenario.includes('快速回想本次极速记录');
  const essenceDuplicatesTitle =
    getNonRedundantEssence(title, essence) === null;

  if (takeaways.length <= 1 && hasGenericQuickAction && essenceDuplicatesTitle) {
    return true;
  }

  return false;
}

// ============================================================================
// Book Chapter Memory Helpers (Backward-Compatible Without DB Schema Changes)
// ============================================================================

const LOCAL_BOOK_CHAPTERS_KEY = 'compoundos_book_chapters_v1';

export function normalizeBookKey(title: string): string {
  return normalizeBookTocKey(title);
}

/**
 * 优先按 book.id 主键（`id:<bookId>`）读取书籍目录，兼容历史按标准化书名索引的旧条目。
 */
export function resolveBookTocChapters(
  tocMap: Record<string, BookTocChapter[]> | undefined,
  bookOrTitle: Pick<BookItem, 'id' | 'title'> | string | null | undefined,
): BookTocChapter[] {
  if (!tocMap || !bookOrTitle) return [];
  if (typeof bookOrTitle === 'string') {
    const titleKey = normalizeBookKey(bookOrTitle);
    return titleKey ? (tocMap[titleKey] ?? []) : [];
  }
  const idKey = getBookIdStorageKey(bookOrTitle.id);
  if (idKey && tocMap[idKey] && tocMap[idKey].length > 0) {
    return tocMap[idKey];
  }
  const titleKey = normalizeBookKey(bookOrTitle.title);
  if (titleKey && tocMap[titleKey] && tocMap[titleKey].length > 0) {
    return tocMap[titleKey];
  }
  return [];
}

/**
 * 优先按 book.id 主键（`id:<bookId>`）读取书籍当前章节快照，兼容历史书名键。
 */
export function resolveBookChapterSnapshot(
  chaptersMap: Record<string, BookChapterSnapshot> | undefined,
  bookOrTitle: Pick<BookItem, 'id' | 'title'> | string | null | undefined,
): BookChapterSnapshot | null {
  if (!chaptersMap || !bookOrTitle) return null;
  if (typeof bookOrTitle === 'string') {
    const titleKey = normalizeBookKey(bookOrTitle);
    return titleKey ? (chaptersMap[titleKey] ?? null) : null;
  }
  const idKey = getBookIdStorageKey(bookOrTitle.id);
  const byId = idKey ? chaptersMap[idKey] : undefined;
  const titleKey = normalizeBookKey(bookOrTitle.title);
  const byTitle = titleKey ? chaptersMap[titleKey] : undefined;
  if (byId && byTitle) {
    const idTs = Date.parse(byId.updated_at) || 0;
    const titleTs = Date.parse(byTitle.updated_at) || 0;
    return idTs >= titleTs ? byId : byTitle;
  }
  return byId ?? byTitle ?? null;
}

/**
 * 书籍改名时原子迁移目录地图与同步元数据：
 * 将旧书名键（或已有 `id:<bookId>` 键）收敛至 `id:<bookId>`，并清理旧书名键（加墓碑防多端回流）。
 */
export function migrateBookTocOnRename(
  tocMap: Record<string, BookTocChapter[]>,
  metaMap: BookTocMetaMap,
  params: {
    bookId: string;
    oldTitle: string;
    newTitle: string;
    nowIso?: string;
  },
): {
  toc: Record<string, BookTocChapter[]>;
  meta: BookTocMetaMap;
  migrated: boolean;
} {
  const idKey = getBookIdStorageKey(params.bookId);
  const oldTitleKey = normalizeBookKey(params.oldTitle);
  const newTitleKey = normalizeBookKey(params.newTitle);
  const nowIso = params.nowIso ?? new Date().toISOString();

  if (!idKey) {
    return { toc: { ...tocMap }, meta: { ...metaMap }, migrated: false };
  }

  const nextToc: Record<string, BookTocChapter[]> = { ...tocMap };
  const nextMeta: BookTocMetaMap = { ...metaMap };

  const existingChapters =
    (nextToc[idKey] && nextToc[idKey].length > 0 ? nextToc[idKey] : undefined) ??
    (oldTitleKey && nextToc[oldTitleKey]?.length ? nextToc[oldTitleKey] : undefined) ??
    (newTitleKey && nextToc[newTitleKey]?.length ? nextToc[newTitleKey] : undefined);

  let migrated = false;

  if (existingChapters && existingChapters.length > 0) {
    if (!nextToc[idKey] || nextToc[idKey].length === 0) {
      nextToc[idKey] = existingChapters.slice(0, 200);
      nextMeta[idKey] = { updatedAt: nowIso };
      migrated = true;
    }
  }

  for (const legacyKey of [oldTitleKey, newTitleKey]) {
    if (legacyKey && legacyKey !== idKey && legacyKey in nextToc) {
      delete nextToc[legacyKey];
      nextMeta[legacyKey] = { updatedAt: nowIso, deleted: true };
      migrated = true;
    }
  }

  return { toc: nextToc, meta: nextMeta, migrated };
}

/**
 * 书籍改名时原子迁移当前章节快照：收敛到 `id:<bookId>` 并同步更新 `book_title`，同时删除旧书名键。
 */
export function migrateBookChapterOnRename(
  chaptersMap: Record<string, BookChapterSnapshot>,
  params: {
    bookId: string;
    oldTitle: string;
    newTitle: string;
  },
): {
  chapters: Record<string, BookChapterSnapshot>;
  migrated: boolean;
} {
  const idKey = getBookIdStorageKey(params.bookId);
  const oldTitleKey = normalizeBookKey(params.oldTitle);
  const newTitleKey = normalizeBookKey(params.newTitle);
  const cleanNewTitle = params.newTitle.trim() || params.oldTitle.trim();

  if (!idKey) {
    return { chapters: { ...chaptersMap }, migrated: false };
  }

  const next: Record<string, BookChapterSnapshot> = { ...chaptersMap };
  const candidates = [
    next[idKey],
    oldTitleKey ? next[oldTitleKey] : undefined,
    newTitleKey ? next[newTitleKey] : undefined,
  ].filter((item): item is BookChapterSnapshot => Boolean(item));

  if (candidates.length === 0) {
    return { chapters: next, migrated: false };
  }

  candidates.sort(
    (a, b) => (Date.parse(b.updated_at) || 0) - (Date.parse(a.updated_at) || 0),
  );
  const latest = candidates[0]!;
  let migrated = false;

  const updatedSnapshot: BookChapterSnapshot = {
    ...latest,
    book_title: cleanNewTitle,
  };

  if (
    !next[idKey] ||
    next[idKey].book_title !== cleanNewTitle ||
    next[idKey].chapter !== updatedSnapshot.chapter
  ) {
    next[idKey] = updatedSnapshot;
    migrated = true;
  }

  for (const legacyKey of [oldTitleKey, newTitleKey]) {
    if (legacyKey && legacyKey !== idKey && legacyKey in next) {
      delete next[legacyKey];
      migrated = true;
    }
  }

  return { chapters: next, migrated };
}

/**
 * 智能递增章节名：如「第 3 章 承诺与一致」->「第 4 章」、「第四章」->「第 5 章」、
 * 「第十二章」->「第 13 章」、「Ch 2」->「Ch 3」，无记录则默认「第 1 章」。
 */
export function suggestNextChapterLabel(
  currentChapter: string | null | undefined,
): string {
  const clean = (currentChapter ?? '').trim();
  if (!clean) return '第 1 章';

  const cnMatch = clean.match(
    /^(第\s*)([0-9一二三四五六七八九十百千零〇两]+)(\s*[章节讲回篇部])/,
  );
  if (cnMatch && cnMatch[2]) {
    const currentNum = parseChineseNumeral(cnMatch[2]);
    if (currentNum !== null) {
      const unit = (cnMatch[3] ?? '章').trim();
      return `第 ${currentNum + 1} ${unit}`;
    }
  }

  const enMatch = clean.match(/^(ch(?:apter)?\.?\s*)(\d+)/i);
  if (enMatch && enMatch[2]) {
    const nextNum = Number(enMatch[2]) + 1;
    return `${enMatch[1]}${nextNum}`;
  }

  const extracted = extractChapterNumberFromLabel(clean);
  if (extracted !== null) {
    return `第 ${extracted + 1} 章`;
  }

  return '第 1 章';
}

/**
 * 从 daily_logs（已按 created_at 倒序）自动推导每本书最近记录的章节与核心收获。
 * 支持 tags 里的 `book:<书名>` / `chapter:<章节>`、raw_payload.source_name / chapter，
 * 以及标题中的《书名》+ 章节模式。
 */
export function extractBookChaptersFromLogs(
  logs: readonly DailyLogRecord[],
  books?: readonly Pick<BookItem, 'id' | 'title'>[],
): Record<string, BookChapterSnapshot> {
  const map: Record<string, BookChapterSnapshot> = {};
  const bookIdByTitleKey = new Map<string, string>();
  if (books) {
    for (const book of books) {
      const tk = normalizeBookKey(book.title);
      const ik = getBookIdStorageKey(book.id);
      if (tk && ik) bookIdByTitleKey.set(tk, ik);
    }
  }

  for (const log of logs) {
    const raw =
      log.raw_payload && typeof log.raw_payload === 'object'
        ? (log.raw_payload as Record<string, unknown>)
        : {};
    const tags = asStringArray(raw.tags);

    let bookTitle = '';
    let chapter = '';

    for (const tag of tags) {
      if (!bookTitle && /^book[:：]/i.test(tag)) {
        bookTitle = tag.replace(/^book[:：]\s*/i, '').trim();
      } else if (!chapter && /^chapter[:：]/i.test(tag)) {
        chapter = tag.replace(/^chapter[:：]\s*/i, '').trim();
      }
    }

    if (!bookTitle && typeof raw.book_title === 'string') {
      bookTitle = raw.book_title.trim();
    }
    if (!bookTitle && typeof raw.source_name === 'string') {
      bookTitle = raw.source_name.trim();
    }
    if (!chapter && typeof raw.chapter === 'string') {
      chapter = raw.chapter.trim();
    }

    const titleText = (log.title ?? '').trim();
    if (!bookTitle) {
      const bookBracket = titleText.match(/《([^》]+)》/);
      if (bookBracket?.[1]) {
        bookTitle = bookBracket[1].trim();
      }
    }

    if (!chapter) {
      const afterBook = titleText.replace(/^《[^》]+》\s*[·\-—:：]?\s*/, '').trim();
      const chapterInTitle = afterBook.match(
        /^((?:第\s*[0-9一二三四五六七八九十百千零〇两]+\s*[章节讲回篇部]|ch(?:apter)?\.?\s*\d+)[^\n]{0,28})/i,
      );
      if (chapterInTitle?.[1]) {
        chapter = chapterInTitle[1].trim();
      }
    }

    if (!bookTitle || !chapter) continue;

    const titleKey = normalizeBookKey(bookTitle);
    const key = (titleKey ? bookIdByTitleKey.get(titleKey) : undefined) ?? titleKey;
    if (!key || map[key]) continue; // logs 已按最新倒序排列

    map[key] = {
      book_title: bookTitle,
      chapter,
      summary: (log.loot_summary ?? '').trim(),
      updated_at: log.created_at,
      log_id: log.id,
    };
  }

  return map;
}

export function loadLocalBookChapters(): Record<string, BookChapterSnapshot> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_BOOK_CHAPTERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    const { map, dirty } = sanitizeBookChaptersRecord(parsed);
    if (dirty) {
      try {
        if (Object.keys(map).length === 0) {
          window.localStorage.removeItem(LOCAL_BOOK_CHAPTERS_KEY);
        } else {
          window.localStorage.setItem(LOCAL_BOOK_CHAPTERS_KEY, JSON.stringify(map));
        }
      } catch {
        // ignore cleanup errors
      }
    }
    return map;
  } catch {
    try {
      window.localStorage.removeItem(LOCAL_BOOK_CHAPTERS_KEY);
    } catch {
      // ignore
    }
    return {};
  }
}

export function saveLocalBookChaptersMap(
  map: Record<string, BookChapterSnapshot>,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_BOOK_CHAPTERS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function saveLocalBookChapter(
  snapshot: BookChapterSnapshot,
  bookId?: string | null,
): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = loadLocalBookChapters();
    const idKey = bookId ? getBookIdStorageKey(bookId) : '';
    const titleKey = normalizeBookKey(snapshot.book_title);
    const primaryKey = idKey || titleKey;
    if (!primaryKey) return;
    existing[primaryKey] = snapshot;
    if (idKey && titleKey && titleKey !== idKey && titleKey in existing) {
      delete existing[titleKey];
    }
    window.localStorage.setItem(LOCAL_BOOK_CHAPTERS_KEY, JSON.stringify(existing));
  } catch {
    // Ignore storage errors
  }
}

export function mergeBookChapterMaps(
  serverMap: Record<string, BookChapterSnapshot> | undefined,
  localMap: Record<string, BookChapterSnapshot>,
): Record<string, BookChapterSnapshot> {
  const merged: Record<string, BookChapterSnapshot> = { ...(serverMap ?? {}) };
  for (const [key, localItem] of Object.entries(localMap)) {
    const serverItem = merged[key];
    if (!serverItem) {
      merged[key] = localItem;
    } else {
      const localTs = Date.parse(localItem.updated_at) || 0;
      const serverTs = Date.parse(serverItem.updated_at) || 0;
      if (localTs >= serverTs) {
        merged[key] = localItem;
      }
    }
  }
  return merged;
}

/**
 * 从 Markdown full_notes 中智能提取「反例 / 失效条件 / 适用边界」段落
 */
function extractCounterexampleFromNotes(fullNotes: string): string | null {
  const trimmed = fullNotes.trim();
  if (!trimmed) return null;

  const lines = trimmed.split(/\r?\n/);
  const headingPattern =
    /^(?:#{1,4}\s*|\*{2}\s*|[-*•]\s*)(?:.*?(?:反例|边界|失效|局限|误区|前提|反面)).*$/;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]?.trim() ?? '';
    if (!line) continue;

    if (headingPattern.test(line)) {
      // 如果同一行冒号后面已经有正文，直接收集同行 + 后续相关行
      const inlineColonMatch = line.match(/[：:]\s*(.+)$/);
      const collected: string[] = [];
      if (inlineColonMatch && inlineColonMatch[1]) {
        const cleanedInline = inlineColonMatch[1].replace(/\*{2}/g, '').trim();
        if (cleanedInline.length > 4) {
          collected.push(cleanedInline);
        }
      }

      for (let j = i + 1; j < lines.length && collected.length < 4; j += 1) {
        const nextLine = lines[j]?.trim() ?? '';
        if (!nextLine) {
          if (collected.length > 0) break;
          continue;
        }
        // 遇到下一个 Markdown 标题即停止
        if (/^#{1,4}\s+/.test(nextLine)) break;
        collected.push(nextLine.replace(/^[-*•]\s*/, '').replace(/\*{2}/g, ''));
      }

      if (collected.length > 0) {
        return collected.join('\n').slice(0, 420);
      }
    }
  }

  return null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
}

/**
 * 将 daily_logs 记录标准化为思维模型卡片数据结构
 */
export function extractMentalModelFromLog(log: DailyLogRecord): MentalModelCard {
  const raw =
    log.raw_payload && typeof log.raw_payload === 'object'
      ? (log.raw_payload as Record<string, unknown>)
      : {};

  const takeaways = asStringArray(raw.takeaways);
  const actionScenario = asString(raw.action_scenario);
  const reviewQuestion = asString(raw.review_question);
  const fullNotes = asString(raw.full_notes);
  const sourceType =
    asString(raw.source_type) ||
    (log.pillar === 'thinking' ? 'tweet' : 'reading');

  const rawTags = asStringArray(raw.tags).filter(
    (tag) => tag.toLowerCase() !== 'quick_loot',
  );
  const dedupedTags = [...new Set(rawTags)].slice(0, 6);

  const cleanSummary = log.loot_summary?.trim() || '';
  const essence = cleanSummary || takeaways[0] || log.title;
  const finalTakeaways =
    takeaways.length > 0
      ? takeaways
      : cleanSummary
        ? [cleanSummary]
        : [];

  const counterexample = extractCounterexampleFromNotes(fullNotes);

  return {
    id: log.id,
    log_date: log.log_date,
    pillar: log.pillar === 'thinking' ? 'thinking' : 'reading',
    title: log.title?.trim() || '未命名思维模型',
    essence,
    takeaways: finalTakeaways,
    action_scenario: actionScenario,
    counterexample,
    review_question: reviewQuestion,
    tags: dedupedTags,
    source_type: sourceType,
    full_notes: fullNotes,
    xp_earned: log.xp_earned ?? 0,
    notion_url: log.notion_url ?? null,
    doc_ref: log.doc_ref ?? null,
    created_at: log.created_at,
  };
}

const COMPACT_TS_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Singapore',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const COMPACT_TS_TIME_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Singapore',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatCompactTimestamp(isoStr: string): string {
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return '';
  const datePart = COMPACT_TS_DATE_FMT.format(dt);
  const todayPart = COMPACT_TS_DATE_FMT.format(new Date());
  const rawTime = COMPACT_TS_TIME_FMT.format(dt);
  const hhmm = rawTime.startsWith('24:') ? `00:${rawTime.slice(3)}` : rawTime;
  if (datePart === todayPart) {
    return `今天 ${hhmm}`;
  }
  const [, mm, dd] = datePart.split('-');
  return `${Number(mm)}/${Number(dd)} ${hhmm}`;
}
