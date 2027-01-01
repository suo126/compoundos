import type {
  BookItem,
  BookStatus,
  CodingMicroNote,
  CodingMicroNoteTag,
  CodingMilestone,
  CodingMilestoneStatus,
  CodingStudyMode,
  LearningLoopPayload,
  ReadingInboxItem,
  ReadingInboxSourceType,
  WeeklyInsightsResponse,
} from '@/types/compound';
import type { ReadingOverviewResponse } from '@/lib/reading-domain';
import type { CardLink } from './card-echo';
import { OUTPUT_SOURCE_LABELS, type KnowledgeCard } from './output';

// ============================================================================
// CompoundOS v2.12 — 知识库 Markdown 导出与免依赖 Store-Only ZIP 打包纯逻辑
// 零 React / DOM / 第三方压缩库依赖，浏览器与 Node 单测共用。
// ============================================================================

export interface MarkdownExportInput {
  /** 导出日期 YYYY-MM-DD（未传时按当前 UTC 日期兜底） */
  exportedDate?: string;
  /** 知识卡片列表 */
  cards: readonly KnowledgeCard[];
  /** 卡片双向手动关联 */
  links?: readonly Pick<CardLink, 'a' | 'b'>[];
  /** 书架书籍 */
  books?: readonly BookItem[];
  /** 阅读总览（含闪记箱 / 章节快照 / 书架兜底） */
  readingOverview?: ReadingOverviewResponse | null;
  /** 学习闭环（含书目 TOC 与编程伴学微笔记） */
  learningLoop?: LearningLoopPayload | null;
  /** 编程路线图里程碑 */
  codingMilestones?: readonly CodingMilestone[];
  /** 周复盘与近期输出数据 */
  weeklyInsights?: WeeklyInsightsResponse | null;
  /** 可选：今日晚间总结 Markdown（用于写入 ZIP 内 LOG.md） */
  nightlyMarkdown?: string | null;
}

export interface MarkdownExportStats {
  cardCount: number;
  linkCount: number;
  bookCount: number;
  inboxCount: number;
  milestoneCount: number;
  codingNoteCount: number;
}

export interface ZipEntry {
  /** ZIP 内 UTF-8 相对路径，如 README.md、cards/example.md */
  name: string;
  /** UTF-8 文本或原始字节 */
  data: string | Uint8Array;
}

export interface MarkdownCardFile {
  cardId: string;
  slug: string;
  path: string;
  content: string;
}

export interface MarkdownPackageFiles {
  'README.md': string;
  'inbox.md': string;
  'books.md': string;
  'LOG.md': string;
  cards: MarkdownCardFile[];
}

const BOOK_STATUS_LABELS: Record<BookStatus, string> = {
  reading: '在读',
  finished: '已完读',
  wishlist: '想读',
};

const BOOK_STATUS_ORDER: Record<BookStatus, number> = {
  reading: 0,
  finished: 1,
  wishlist: 2,
};

const INBOX_SOURCE_LABELS: Record<ReadingInboxSourceType, string> = {
  book: '书摘',
  tweet: '推文',
  idea: '灵感',
};

const MILESTONE_STATUS_MARK: Record<CodingMilestoneStatus, string> = {
  done: 'x',
  in_progress: '-',
  todo: ' ',
};

const CODING_NOTE_TAG_LABELS: Record<CodingMicroNoteTag, string> = {
  blocker: '卡点',
  error: '报错',
  api: 'API',
  insight: '洞察',
};

const CODING_MODE_LABELS: Record<CodingStudyMode, string> = {
  book: '啃书',
  video: '看课',
  project: '项目',
  debug: '排错',
};

function compareAsc(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareDesc(a: string, b: string): number {
  return a > b ? -1 : a < b ? 1 : 0;
}

function normalizeDate(exportedDate?: string): string {
  const trimmed = typeof exportedDate === 'string' ? exportedDate.trim() : '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  return new Date().toISOString().slice(0, 10);
}

function sanitizeInline(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function formatWikilink(title: string): string {
  const clean = sanitizeInline(title).replace(/\[\[|\]\]/g, '');
  return `[[${clean || '未命名卡片'}]]`;
}

function yamlQuote(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t');
  return `"${escaped}"`;
}

function formatSrsSummary(srs: KnowledgeCard['srs']): string {
  const base = `阶段 ${srs.stage} · 已复习 ${srs.review_count} 次`;
  if (!srs.enrolled) return `未加入排程（${base}）`;
  return `已入队（${base} · 下次 ${srs.next_review_date}）`;
}

/** 卡片确定性排序：date 降序，再 id 升序 */
export function sortCardsDeterministic(cards: readonly KnowledgeCard[]): KnowledgeCard[] {
  return [...cards].sort((a, b) => {
    const d = compareDesc(a.date, b.date);
    if (d !== 0) return d;
    return compareAsc(a.id, b.id);
  });
}

function resolveBooks(input: MarkdownExportInput): BookItem[] {
  const source =
    input.books && input.books.length > 0
      ? input.books
      : (input.readingOverview?.books ?? []);
  const byId = new Map<string, BookItem>();
  for (const book of source) {
    if (book && typeof book.id === 'string' && !byId.has(book.id)) {
      byId.set(book.id, book);
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    const statusCmp =
      (BOOK_STATUS_ORDER[a.status] ?? 9) - (BOOK_STATUS_ORDER[b.status] ?? 9);
    if (statusCmp !== 0) return statusCmp;
    const updCmp = compareDesc(a.updated_at || '', b.updated_at || '');
    if (updCmp !== 0) return updCmp;
    return compareAsc(a.id, b.id);
  });
}

interface ResolvedLinks {
  pairs: Array<{ a: KnowledgeCard; b: KnowledgeCard }>;
  neighborsById: Map<string, KnowledgeCard[]>;
}

function resolveActiveLinks(
  sortedCards: readonly KnowledgeCard[],
  links?: readonly Pick<CardLink, 'a' | 'b'>[],
): ResolvedLinks {
  const cardById = new Map<string, KnowledgeCard>();
  const rankById = new Map<string, number>();
  sortedCards.forEach((card, idx) => {
    cardById.set(card.id, card);
    rankById.set(card.id, idx);
  });

  const seenEdges = new Set<string>();
  const neighborIds = new Map<string, Set<string>>();
  const pairs: Array<{ a: KnowledgeCard; b: KnowledgeCard }> = [];

  for (const edge of links ?? []) {
    if (!edge || typeof edge.a !== 'string' || typeof edge.b !== 'string') continue;
    const idA = edge.a.trim();
    const idB = edge.b.trim();
    if (!idA || !idB || idA === idB) continue;
    const cardA = cardById.get(idA);
    const cardB = cardById.get(idB);
    if (!cardA || !cardB) continue;

    const key = idA < idB ? `${idA}\0${idB}` : `${idB}\0${idA}`;
    if (seenEdges.has(key)) continue;
    seenEdges.add(key);

    const rankA = rankById.get(idA) ?? 0;
    const rankB = rankById.get(idB) ?? 0;
    const first = rankA <= rankB ? cardA : cardB;
    const second = rankA <= rankB ? cardB : cardA;
    pairs.push({ a: first, b: second });

    if (!neighborIds.has(idA)) neighborIds.set(idA, new Set());
    if (!neighborIds.has(idB)) neighborIds.set(idB, new Set());
    neighborIds.get(idA)!.add(idB);
    neighborIds.get(idB)!.add(idA);
  }

  pairs.sort((x, y) => {
    const firstCmp = (rankById.get(x.a.id) ?? 0) - (rankById.get(y.a.id) ?? 0);
    if (firstCmp !== 0) return firstCmp;
    return (rankById.get(x.b.id) ?? 0) - (rankById.get(y.b.id) ?? 0);
  });

  const neighborsById = new Map<string, KnowledgeCard[]>();
  for (const [id, set] of neighborIds.entries()) {
    const list = Array.from(set)
      .map((otherId) => cardById.get(otherId)!)
      .sort((x, y) => (rankById.get(x.id) ?? 0) - (rankById.get(y.id) ?? 0));
    neighborsById.set(id, list);
  }

  return { pairs, neighborsById };
}

/** 统计当前导出数据规模（供预览面板与文档头共用） */
export function computeMarkdownExportStats(input: MarkdownExportInput): MarkdownExportStats {
  const sortedCards = sortCardsDeterministic(input.cards);
  const { pairs } = resolveActiveLinks(sortedCards, input.links);
  const books = resolveBooks(input);
  return {
    cardCount: sortedCards.length,
    linkCount: pairs.length,
    bookCount: books.length,
    inboxCount: input.readingOverview?.inbox?.length ?? 0,
    milestoneCount: input.codingMilestones?.length ?? 0,
    codingNoteCount: input.learningLoop?.coding_companion?.notes?.length ?? 0,
  };
}

/** 卡片标题 → 安全、可读、确定性文件名 slug（保留中文与字母数字） */
export function slugifyCardTitle(title: string, fallbackId?: string): string {
  const cleaned = title
    .normalize('NFKC')
    .trim()
    .replace(/[\\/:*?"<>|#[\]^`~]+/g, ' ')
    .replace(/[^\p{L}\p{N}_-]+/gu, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();

  const clipped = Array.from(cleaned).slice(0, 60).join('').replace(/-+$/g, '');
  if (clipped.length > 0) return clipped;

  const safeId = (fallbackId ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '')
    .slice(0, 12);
  return safeId ? `card-${safeId}` : 'card';
}

/** 为卡片列表生成确定性且大小写不敏感去重的文件名 slug 映射（cardId -> slug） */
export function buildCardSlugMap(cards: readonly KnowledgeCard[]): Map<string, string> {
  const sorted = sortCardsDeterministic(cards);
  const used = new Set<string>();
  const map = new Map<string, string>();

  for (const card of sorted) {
    const base = slugifyCardTitle(card.title, card.id);
    let candidate = base;
    if (used.has(candidate.toLowerCase())) {
      const shortId = card.id.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 8);
      if (shortId && !used.has(`${base}-${shortId}`)) {
        candidate = `${base}-${shortId}`;
      } else {
        let seq = 2;
        while (used.has(`${base}-${seq}`)) seq += 1;
        candidate = `${base}-${seq}`;
      }
    }
    used.add(candidate.toLowerCase());
    map.set(card.id, candidate);
  }

  return map;
}

function renderCardBodyInSingleFile(
  card: KnowledgeCard,
  neighbors: readonly KnowledgeCard[],
): string {
  const sourceLabel = OUTPUT_SOURCE_LABELS[card.source] ?? card.source;
  const metaParts: string[] = [card.date, `来源：${sourceLabel}`];
  if (card.ref) metaParts.push(`参考：${sanitizeInline(card.ref)}`);
  if (card.tags.length > 0) {
    metaParts.push(`标签：${card.tags.map((t) => `#${sanitizeInline(t)}`).join(' ')}`);
  }
  if (card.minutes > 0) metaParts.push(`时长：${card.minutes} 分钟`);
  metaParts.push(`复习：${formatSrsSummary(card.srs)}`);

  const lines: string[] = [
    `### ${sanitizeInline(card.title) || '未命名卡片'}`,
    '',
    `> ${metaParts.join(' · ')}`,
    '',
    `**核心**：${card.core.trim()}`,
  ];

  if (card.original.trim()) {
    lines.push('', '**原话**：', '', card.original.trim());
  }

  if (card.correction.trim()) {
    lines.push('', `**AI 纠正**：${card.correction.trim()}`);
  }

  if (card.review_question.trim()) {
    lines.push('', `**复习题**：${card.review_question.trim()}`);
  }

  if (card.followup?.question?.trim()) {
    lines.push('', `**追问**：${card.followup.question.trim()}`);
    if (card.followup.answer?.trim()) {
      lines.push(`- 补答：${card.followup.answer.trim()}`);
    }
  }

  if (
    card.verdict &&
    (card.verdict.right.length > 0 || card.verdict.gaps.length > 0)
  ) {
    lines.push('', '**结论**：');
    for (const r of card.verdict.right) {
      if (r.trim()) lines.push(`- 对的部分：${r.trim()}`);
    }
    for (const g of card.verdict.gaps) {
      if (g.trim()) lines.push(`- 待补漏洞：${g.trim()}`);
    }
  }

  if (neighbors.length > 0) {
    lines.push('', '**关联卡片**：');
    for (const target of neighbors) {
      lines.push(`- ${formatWikilink(target.title)}`);
    }
  }

  return lines.join('\n');
}

function renderBooksLines(
  books: readonly BookItem[],
  readingOverview?: ReadingOverviewResponse | null,
  learningLoop?: LearningLoopPayload | null,
): string[] {
  if (books.length === 0) return ['_暂无书单记录。_'];

  const chaptersMap = readingOverview?.book_chapters ?? {};
  const tocMap = learningLoop?.book_toc ?? {};
  const lines: string[] = [];

  for (const book of books) {
    const statusLabel = BOOK_STATUS_LABELS[book.status] ?? book.status;
    const pct =
      book.total_pages > 0
        ? Math.min(100, Math.round((book.current_page / book.total_pages) * 100))
        : 0;
    const parts: string[] = [`**${sanitizeInline(book.title)}**`];
    if (book.author) parts.push(sanitizeInline(book.author));
    if (book.category) parts.push(sanitizeInline(book.category));
    parts.push(statusLabel);
    if (book.total_pages > 0) {
      parts.push(`${book.current_page}/${book.total_pages} 页（${pct}%）`);
    }
    lines.push(`- ${parts.join(' · ')}`);

    const normalizedKey = book.title.trim().toLowerCase();
    const snap =
      chaptersMap[normalizedKey] ??
      chaptersMap[book.title.trim()] ??
      Object.values(chaptersMap).find(
        (c) => c.book_title.trim().toLowerCase() === normalizedKey,
      );
    if (snap && (snap.chapter || snap.summary)) {
      lines.push(
        `  - 最近章节：${[snap.chapter, snap.summary].filter(Boolean).join(' — ')}`,
      );
    }

    const tocEntries = tocMap[book.id] ?? tocMap[normalizedKey] ?? tocMap[book.title.trim()];
    if (tocEntries && tocEntries.length > 0) {
      lines.push(`  - 已录目录：${tocEntries.length} 章`);
    }
  }

  return lines;
}

function sortInboxItems(items: readonly ReadingInboxItem[]): ReadingInboxItem[] {
  return [...items].sort((a, b) => {
    const tsCmp = compareDesc(a.created_at || '', b.created_at || '');
    if (tsCmp !== 0) return tsCmp;
    return compareAsc(a.id, b.id);
  });
}

function sortMilestones(items: readonly CodingMilestone[]): CodingMilestone[] {
  return [...items].sort((a, b) => {
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return compareAsc(a.id, b.id);
  });
}

function sortCodingNotes(items: readonly CodingMicroNote[]): CodingMicroNote[] {
  return [...items].sort((a, b) => {
    const tsCmp = compareDesc(a.createdAt || '', b.createdAt || '');
    if (tsCmp !== 0) return tsCmp;
    return compareAsc(a.id, b.id);
  });
}

function renderLearningRecordsLines(input: MarkdownExportInput): string[] {
  const sections: string[] = [];

  const inbox = sortInboxItems(input.readingOverview?.inbox ?? []);
  if (inbox.length > 0) {
    const lines = ['### 灵感收件箱', ''];
    for (const item of inbox) {
      const mark = item.processed ? 'x' : ' ';
      const src = INBOX_SOURCE_LABELS[item.source_type] ?? item.source_type;
      const titlePart = item.source_title ? `《${sanitizeInline(item.source_title)}》 ` : '';
      lines.push(`- [${mark}] [${src}] ${titlePart}${sanitizeInline(item.content)}`);
    }
    sections.push(lines.join('\n'));
  }

  const milestones = sortMilestones(input.codingMilestones ?? []);
  if (milestones.length > 0) {
    const lines = ['### 编程路线图', ''];
    for (const m of milestones) {
      const mark = MILESTONE_STATUS_MARK[m.status] ?? ' ';
      const takeaway = m.key_takeaway ? ` — ${sanitizeInline(m.key_takeaway)}` : '';
      lines.push(`- [${mark}] ${sanitizeInline(m.phase)} · ${sanitizeInline(m.title)}${takeaway}`);
    }
    sections.push(lines.join('\n'));
  }

  const codingNotes = sortCodingNotes(input.learningLoop?.coding_companion?.notes ?? []);
  if (codingNotes.length > 0) {
    const lines = ['### 编程伴学微笔记', ''];
    for (const note of codingNotes) {
      const tagLabel = CODING_NOTE_TAG_LABELS[note.tag] ?? note.tag;
      const modeLabel = CODING_MODE_LABELS[note.mode] ?? note.mode;
      const topicPart = note.topic ? ` · ${sanitizeInline(note.topic)}` : '';
      lines.push(`- [${tagLabel}/${modeLabel}${topicPart}] ${sanitizeInline(note.content)}`);
    }
    sections.push(lines.join('\n'));
  }

  const tocEntries = Object.entries(input.learningLoop?.book_toc ?? {})
    .filter(([, chapters]) => Array.isArray(chapters) && chapters.length > 0)
    .sort(([a], [b]) => compareAsc(a, b));
  if (tocEntries.length > 0) {
    const lines = ['### 书目章节目录', ''];
    for (const [bookKey, chapters] of tocEntries) {
      const preview = chapters
        .slice(0, 6)
        .map((ch) => [ch.chapter, ch.title].filter(Boolean).join(' '))
        .join(' / ');
      const suffix = chapters.length > 6 ? ` 等 ${chapters.length} 章` : '';
      lines.push(`- **${sanitizeInline(bookKey)}**：${preview}${suffix}`);
    }
    sections.push(lines.join('\n'));
  }

  if (sections.length === 0) return ['_暂无额外学习记录。_'];
  return [sections.join('\n\n')];
}

function renderRecentOutputsLines(
  sortedCards: readonly KnowledgeCard[],
  weeklyInsights?: WeeklyInsightsResponse | null,
): string[] {
  const blocks: string[] = [];

  if (weeklyInsights) {
    const { window: w, summary: s, diagnosis: d } = weeklyInsights;
    const summaryLines = [
      `- 周期：${w.current_start} ~ ${w.current_end}`,
      `- 汇总：专注 ${s.current_minutes} 分钟 · 输出 ${s.current_logs} 条 · 活跃 ${s.active_days} 天 · 连续 ${s.current_streak} 天`,
    ];
    if (d.headline) summaryLines.push(`- 观察：${sanitizeInline(d.headline)}`);
    if (d.suggestion) summaryLines.push(`- 建议：${sanitizeInline(d.suggestion)}`);
    blocks.push(summaryLines.join('\n'));

    const highlights = [...weeklyInsights.highlights].sort((a, b) => {
      const dateCmp = compareDesc(a.log_date, b.log_date);
      if (dateCmp !== 0) return dateCmp;
      return compareAsc(a.id, b.id);
    });
    if (highlights.length > 0) {
      const hlLines = highlights.map(
        (h) => `- ${h.log_date} · **${sanitizeInline(h.title)}** — ${sanitizeInline(h.loot_summary)}`,
      );
      blocks.push(hlLines.join('\n'));
    }
  }

  if (sortedCards.length > 0 && blocks.length === 0) {
    const recent = sortedCards.slice(0, 10);
    blocks.push(
      recent
        .map((c) => `- ${c.date} · ${formatWikilink(c.title)} — ${sanitizeInline(c.core)}`)
        .join('\n'),
    );
  }

  if (blocks.length === 0) return ['_暂无近期输出记录。_'];
  return [blocks.join('\n\n')];
}

/** 生成单文件确定性 Markdown 合集 */
export function buildSingleMarkdown(input: MarkdownExportInput): string {
  const exportedDate = normalizeDate(input.exportedDate);
  const sortedCards = sortCardsDeterministic(input.cards);
  const books = resolveBooks(input);
  const { pairs, neighborsById } = resolveActiveLinks(sortedCards, input.links);
  const stats = computeMarkdownExportStats(input);

  const lines: string[] = [
    '# CompoundOS 知识库导出',
    '',
    `- 导出日期：${exportedDate}`,
    `- 概览：共 ${stats.cardCount} 张卡片 · ${stats.linkCount} 条双向关联 · 书单 ${stats.bookCount} 本`,
    '',
    '## 卡片',
    '',
  ];

  if (sortedCards.length === 0) {
    lines.push('_暂无知识卡片。_');
  } else {
    lines.push(
      sortedCards
        .map((card) => renderCardBodyInSingleFile(card, neighborsById.get(card.id) ?? []))
        .join('\n\n---\n\n'),
    );
  }

  if (pairs.length > 0) {
    lines.push(
      '',
      '## 关联卡片',
      '',
      ...pairs.map(({ a, b }) => `- ${formatWikilink(a.title)} ↔ ${formatWikilink(b.title)}`),
    );
  }

  lines.push(
    '',
    '## 书单',
    '',
    ...renderBooksLines(books, input.readingOverview, input.learningLoop),
    '',
    '## 学习记录',
    '',
    ...renderLearningRecordsLines(input),
    '',
    '## 近期输出',
    '',
    ...renderRecentOutputsLines(sortedCards, input.weeklyInsights),
    '',
  );

  return lines.join('\n');
}

function renderObsidianCardFile(
  card: KnowledgeCard,
  neighbors: readonly KnowledgeCard[],
): string {
  const sourceLabel = OUTPUT_SOURCE_LABELS[card.source] ?? card.source;
  const fm: string[] = [
    '---',
    `id: ${yamlQuote(card.id)}`,
    `title: ${yamlQuote(sanitizeInline(card.title) || '未命名卡片')}`,
    `date: ${card.date}`,
    `source: ${yamlQuote(sourceLabel)}`,
    `source_key: ${yamlQuote(card.source)}`,
  ];
  if (card.ref) fm.push(`ref: ${yamlQuote(sanitizeInline(card.ref))}`);
  if (card.minutes > 0) fm.push(`minutes: ${card.minutes}`);
  if (card.tags.length > 0) {
    fm.push('tags:');
    for (const tag of card.tags) {
      fm.push(`  - ${yamlQuote(sanitizeInline(tag))}`);
    }
  } else {
    fm.push('tags: []');
  }
  fm.push(
    `ai_status: ${yamlQuote(card.ai_status)}`,
    `legacy: ${card.legacy ? 'true' : 'false'}`,
    `srs_enrolled: ${card.srs.enrolled ? 'true' : 'false'}`,
    `srs_stage: ${card.srs.stage}`,
    `srs_review_count: ${card.srs.review_count}`,
    `srs_next_review_date: ${card.srs.next_review_date}`,
    '---',
    '',
    `# ${sanitizeInline(card.title) || '未命名卡片'}`,
    '',
    '## 核心',
    '',
    card.core.trim(),
  );

  if (card.original.trim()) {
    fm.push('', '## 原话', '', card.original.trim());
  }

  if (card.correction.trim()) {
    fm.push('', '## AI 纠正', '', card.correction.trim());
  }

  if (card.review_question.trim()) {
    fm.push('', '## 复习题', '', card.review_question.trim());
  }

  if (card.followup?.question?.trim()) {
    fm.push('', '## 追问', '', `- 问题：${card.followup.question.trim()}`);
    if (card.followup.answer?.trim()) {
      fm.push(`- 补答：${card.followup.answer.trim()}`);
    }
  }

  if (
    card.verdict &&
    (card.verdict.right.length > 0 || card.verdict.gaps.length > 0)
  ) {
    fm.push('', '## 结论', '');
    for (const r of card.verdict.right) {
      if (r.trim()) fm.push(`- 对的部分：${r.trim()}`);
    }
    for (const g of card.verdict.gaps) {
      if (g.trim()) fm.push(`- 待补漏洞：${g.trim()}`);
    }
  }

  if (neighbors.length > 0) {
    fm.push('', '## 关联卡片', '');
    for (const target of neighbors) {
      fm.push(`- ${formatWikilink(target.title)}`);
    }
  }

  fm.push('');
  return fm.join('\n');
}

/** 生成 ZIP 知识库包内的所有 Markdown 文件 */
export function buildMarkdownPackageFiles(input: MarkdownExportInput): MarkdownPackageFiles {
  const exportedDate = normalizeDate(input.exportedDate);
  const sortedCards = sortCardsDeterministic(input.cards);
  const books = resolveBooks(input);
  const { pairs, neighborsById } = resolveActiveLinks(sortedCards, input.links);
  const slugMap = buildCardSlugMap(sortedCards);
  const stats = computeMarkdownExportStats(input);

  const cardFiles: MarkdownCardFile[] = sortedCards.map((card) => {
    const slug = slugMap.get(card.id) ?? slugifyCardTitle(card.title, card.id);
    return {
      cardId: card.id,
      slug,
      path: `cards/${slug}.md`,
      content: renderObsidianCardFile(card, neighborsById.get(card.id) ?? []),
    };
  });

  const readmeLines: string[] = [
    '# CompoundOS 知识库导出',
    '',
    `- 导出日期：${exportedDate}`,
    `- 统计：共 ${stats.cardCount} 张卡片 · ${stats.linkCount} 条双向关联 · 书单 ${stats.bookCount} 本`,
    '',
    '> 解压后可直接作为 Obsidian Vault 打开：每张卡片已含 YAML frontmatter 与 `[[卡片标题]]` 双向链接。',
    '',
    '## 目录说明',
    '',
    '- `cards/` — 知识卡片（每张独立 `.md` 文件）',
    '- `books.md` — 书单与阅读进度',
    '- `inbox.md` — 灵感收件箱',
    '- `LOG.md` — 晚间总结、编程记录与近期输出',
    '',
    '## 卡片索引',
    '',
  ];

  if (sortedCards.length === 0) {
    readmeLines.push('_暂无知识卡片。_');
  } else {
    for (const card of sortedCards) {
      const src = OUTPUT_SOURCE_LABELS[card.source] ?? card.source;
      readmeLines.push(`- ${card.date} · ${formatWikilink(card.title)}（${src}）`);
    }
  }

  if (pairs.length > 0) {
    readmeLines.push(
      '',
      '## 关联卡片',
      '',
      ...pairs.map(({ a, b }) => `- ${formatWikilink(a.title)} ↔ ${formatWikilink(b.title)}`),
    );
  }
  readmeLines.push('');

  const inboxItems = sortInboxItems(input.readingOverview?.inbox ?? []);
  const pendingInbox = inboxItems.filter((item) => !item.processed);
  const doneInbox = inboxItems.filter((item) => item.processed);
  const inboxLines: string[] = [
    '# 灵感收件箱',
    '',
    `- 导出日期：${exportedDate}`,
    `- 共 ${inboxItems.length} 条（待整理 ${pendingInbox.length} · 已处理 ${doneInbox.length}）`,
    '',
  ];
  if (inboxItems.length === 0) {
    inboxLines.push('_暂无灵感收件箱记录。_', '');
  } else {
    if (pendingInbox.length > 0) {
      inboxLines.push('## 待整理', '');
      for (const item of pendingInbox) {
        const src = INBOX_SOURCE_LABELS[item.source_type] ?? item.source_type;
        const titlePart = item.source_title ? `《${sanitizeInline(item.source_title)}》 ` : '';
        inboxLines.push(`- [ ] [${src}] ${titlePart}${sanitizeInline(item.content)}`);
      }
      inboxLines.push('');
    }
    if (doneInbox.length > 0) {
      inboxLines.push('## 已处理', '');
      for (const item of doneInbox) {
        const src = INBOX_SOURCE_LABELS[item.source_type] ?? item.source_type;
        const titlePart = item.source_title ? `《${sanitizeInline(item.source_title)}》 ` : '';
        inboxLines.push(`- [x] [${src}] ${titlePart}${sanitizeInline(item.content)}`);
      }
      inboxLines.push('');
    }
  }

  const booksLines: string[] = [
    '# 书单',
    '',
    `- 导出日期：${exportedDate}`,
    `- 共 ${books.length} 本`,
    '',
    ...renderBooksLines(books, input.readingOverview, input.learningLoop),
    '',
  ];

  const nightly = typeof input.nightlyMarkdown === 'string' ? input.nightlyMarkdown.trim() : '';
  const logLines: string[] = [
    '# CompoundOS 导出日志',
    '',
    `- 导出日期：${exportedDate}`,
    `- 统计：共 ${stats.cardCount} 张卡片 · ${stats.linkCount} 条双向关联 · 书单 ${stats.bookCount} 本`,
    '',
  ];
  if (nightly) {
    logLines.push('## 今日晚间总结', '', nightly, '');
  }
  logLines.push(
    '## 学习记录',
    '',
    ...renderLearningRecordsLines(input),
    '',
    '## 近期输出',
    '',
    ...renderRecentOutputsLines(sortedCards, input.weeklyInsights),
    '',
  );

  return {
    'README.md': readmeLines.join('\n'),
    'inbox.md': inboxLines.join('\n'),
    'books.md': booksLines.join('\n'),
    'LOG.md': logLines.join('\n'),
    cards: cardFiles,
  };
}

// ============================================================================
// 免依赖 Store-Only ZIP 打包器（Method 0 + IEEE CRC32 + UTF-8 Flag Bit 11）
// ============================================================================

const UTF8_ENCODER = new TextEncoder();

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/** 计算标准 IEEE 802.3 CRC-32 校验值（无符号 32 位整数） */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateFromIso(dateStr?: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr ?? '');
  const year = match ? Math.max(1980, Math.min(2107, Number(match[1]))) : 2026;
  const month = match ? Math.max(1, Math.min(12, Number(match[2]))) : 1;
  const day = match ? Math.max(1, Math.min(31, Number(match[3]))) : 1;
  return ((year - 1980) << 9) | (month << 5) | day;
}

/**
 * 构建无压缩（Store / Method 0）ZIP 二进制包。
 * 设置通用位标志 0x0800（Bit 11）以正确支持 UTF-8 中文路径。
 */
export function buildStoreZip(
  entries: readonly ZipEntry[],
  exportedDate?: string,
): Uint8Array<ArrayBuffer> {
  const dosDate = dosDateFromIso(exportedDate);
  const dosTime = 0;
  const prepared = entries.map((entry) => {
    const nameBytes = UTF8_ENCODER.encode(entry.name);
    const dataBytes =
      typeof entry.data === 'string' ? UTF8_ENCODER.encode(entry.data) : entry.data;
    return {
      nameBytes,
      dataBytes,
      crc: crc32(dataBytes),
      offset: 0,
    };
  });

  let localSize = 0;
  let centralSize = 0;
  for (const item of prepared) {
    item.offset = localSize;
    localSize += 30 + item.nameBytes.length + item.dataBytes.length;
    centralSize += 46 + item.nameBytes.length;
  }

  const totalSize = localSize + centralSize + 22;
  const out = new Uint8Array(new ArrayBuffer(totalSize));
  const view = new DataView(out.buffer);
  let pos = 0;

  for (const item of prepared) {
    view.setUint32(pos, 0x04034b50, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 0x0800, true);
    view.setUint16(pos + 8, 0, true);
    view.setUint16(pos + 10, dosTime, true);
    view.setUint16(pos + 12, dosDate, true);
    view.setUint32(pos + 14, item.crc, true);
    view.setUint32(pos + 18, item.dataBytes.length, true);
    view.setUint32(pos + 22, item.dataBytes.length, true);
    view.setUint16(pos + 26, item.nameBytes.length, true);
    view.setUint16(pos + 28, 0, true);
    pos += 30;
    out.set(item.nameBytes, pos);
    pos += item.nameBytes.length;
    out.set(item.dataBytes, pos);
    pos += item.dataBytes.length;
  }

  const centralOffset = pos;
  for (const item of prepared) {
    view.setUint32(pos, 0x02014b50, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 20, true);
    view.setUint16(pos + 8, 0x0800, true);
    view.setUint16(pos + 10, 0, true);
    view.setUint16(pos + 12, dosTime, true);
    view.setUint16(pos + 14, dosDate, true);
    view.setUint32(pos + 16, item.crc, true);
    view.setUint32(pos + 20, item.dataBytes.length, true);
    view.setUint32(pos + 24, item.dataBytes.length, true);
    view.setUint16(pos + 28, item.nameBytes.length, true);
    view.setUint16(pos + 30, 0, true);
    view.setUint16(pos + 32, 0, true);
    view.setUint16(pos + 34, 0, true);
    view.setUint16(pos + 36, 0, true);
    view.setUint32(pos + 38, 0, true);
    view.setUint32(pos + 42, item.offset, true);
    pos += 46;
    out.set(item.nameBytes, pos);
    pos += item.nameBytes.length;
  }

  view.setUint32(pos, 0x06054b50, true);
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(pos + 8, prepared.length, true);
  view.setUint16(pos + 10, prepared.length, true);
  view.setUint32(pos + 12, centralSize, true);
  view.setUint32(pos + 16, centralOffset, true);
  view.setUint16(pos + 20, 0, true);

  return out;
}

/** 一键打包整个 CompoundOS Markdown 知识库为 Store-Only ZIP */
export function buildMarkdownZip(input: MarkdownExportInput): Uint8Array<ArrayBuffer> {
  const exportedDate = normalizeDate(input.exportedDate);
  const pkg = buildMarkdownPackageFiles({ ...input, exportedDate });
  const entries: ZipEntry[] = [
    { name: 'README.md', data: pkg['README.md'] },
    { name: 'books.md', data: pkg['books.md'] },
    { name: 'inbox.md', data: pkg['inbox.md'] },
    { name: 'LOG.md', data: pkg['LOG.md'] },
    ...pkg.cards.map((card) => ({ name: card.path, data: card.content })),
  ];
  return buildStoreZip(entries, exportedDate);
}
