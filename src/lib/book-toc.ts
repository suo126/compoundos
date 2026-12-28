import type { BookTocChapter } from '@/types/compound';
import { CHECKOUT_PROTOCOL_BLOCK } from '@/lib/prompts';

// ============================================================================
// CompoundOS V8 — Book Chapter Map (TOC) Parser, Matcher & Socratic Builder
// Pure module: zero server/Node/Supabase imports.
// ============================================================================

/**
 * 空书架尚未输入书名时，行内目录编辑框的草稿占位键（防止未填书名时输入被吞字清空）
 */
export const BOOK_TOC_DRAFT_KEY = '__draft__';

/**
 * 统一生成以书籍主键 book.id 为核心的目录 / 章节索引键，避免改书名导致数据孤儿化。
 */
export function getBookIdStorageKey(bookId: string): string {
  const cleanId = bookId.trim().toLowerCase();
  return cleanId ? `id:${cleanId}` : '';
}

/**
 * 统一标准化书籍目录地图键名（读写两端共用，剥离书名号、折叠空白并转小写）
 */
export function normalizeBookTocKey(rawKey: string): string {
  return rawKey
    .replace(/[《》]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, 120);
}

const CHINESE_DIGIT_MAP: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

const CHINESE_UNIT_MAP: Record<string, number> = {
  十: 10,
  百: 100,
  千: 1000,
};

/**
 * 共用中文数字 / 阿拉伯数字解析器（支持 "四"->4、"十"->10、"十二"->12、"二十三"->23、"一百零五"->105、"12"->12）
 */
export function parseChineseNumeral(raw: string | null | undefined): number | null {
  const clean = (raw ?? '').trim();
  if (!clean) return null;

  if (/^\d{1,5}$/.test(clean)) {
    const num = Number(clean);
    return Number.isFinite(num) && num > 0 ? num : null;
  }

  let total = 0;
  let currentDigit: number | null = null;
  let hasAnyToken = false;

  for (const ch of clean) {
    if (ch in CHINESE_DIGIT_MAP) {
      const val = CHINESE_DIGIT_MAP[ch]!;
      hasAnyToken = true;
      if (val === 0) {
        currentDigit = null;
      } else {
        currentDigit = currentDigit === null ? val : currentDigit * 10 + val;
      }
      continue;
    }

    if (ch in CHINESE_UNIT_MAP) {
      const unit = CHINESE_UNIT_MAP[ch]!;
      hasAnyToken = true;
      const multiplier = currentDigit === null ? 1 : currentDigit;
      total += multiplier * unit;
      currentDigit = null;
      continue;
    }

    return null;
  }

  if (currentDigit !== null) {
    total += currentDigit;
  }

  if (!hasAnyToken || !Number.isFinite(total) || total <= 0) {
    return null;
  }
  return total;
}

/**
 * 从真正的章节标签中提取正整数章节号（仅识别「第 N 章/节/讲/回/篇/部」、中文数字、「Ch/Chapter N」）。
 * 页码标签（「第 261 页」、「261页」、「p.261」）与纯阿拉伯数字（「261」）严格返回 null，绝不误判为章号。
 */
export function extractChapterNumberFromLabel(
  label: string | null | undefined,
): number | null {
  const clean = (label ?? '').trim();
  if (!clean) return null;

  const cnMatch = clean.match(
    /第\s*([0-9一二三四五六七八九十百千零〇两]+)\s*[章节讲回篇部]/,
  );
  if (cnMatch?.[1]) {
    const parsed = parseChineseNumeral(cnMatch[1]);
    if (parsed !== null) return parsed;
  }

  const enMatch = clean.match(/\bch(?:apter)?\.?\s*(\d{1,4})\b/i);
  if (enMatch?.[1]) {
    const num = Number(enMatch[1]);
    if (Number.isFinite(num) && num > 0) return num;
  }

  // 仅纯中文数字（如「四」「十二」）允许作为章节序号兜底；拒绝页码与纯阿拉伯数字
  if (/^[一二三四五六七八九十百千零〇两]+$/.test(clean)) {
    return parseChineseNumeral(clean);
  }

  return null;
}

function isLikelyYear(num: number): boolean {
  return Number.isInteger(num) && num >= 1800 && num <= 2100;
}

function normalizeKeywords(input: unknown): string[] {
  const rawList: string[] = Array.isArray(input)
    ? input.filter((x): x is string => typeof x === 'string')
    : typeof input === 'string'
      ? input.split(/[、,，;；/]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawList) {
    const cleaned = item.trim().slice(0, 40);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 10) break;
  }
  return out;
}

function toPositivePage(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.min(5000, Math.round(num));
}

function stripJsonCodeFence(raw: string): string {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced?.[1] ?? raw;
  return body.replace(/,\s*([}\]])/g, '$1').trim();
}

function finalizeTocRanges(chapters: BookTocChapter[]): BookTocChapter[] {
  const cloned = chapters.map((ch) => ({
    ...ch,
    keywords: [...ch.keywords],
  }));

  for (let i = 0; i < cloned.length; i += 1) {
    const current = cloned[i]!;
    if (
      current.startPage !== null &&
      current.endPage === null &&
      i + 1 < cloned.length
    ) {
      const nextStart = cloned[i + 1]!.startPage;
      if (nextStart !== null && nextStart > current.startPage) {
        current.endPage = nextStart - 1;
      }
    }
    if (
      current.startPage !== null &&
      current.endPage !== null &&
      current.endPage < current.startPage
    ) {
      const tmp = current.startPage;
      current.startPage = current.endPage;
      current.endPage = tmp;
    }
  }

  return cloned;
}

/**
 * 解析用户粘贴的书籍目录（兼容 JSON 数组 / 代码围栏 / 尾随逗号 / 中文与英文目录文本）
 */
export function parseBookTocInput(rawText: string): BookTocChapter[] {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  // 1) Try JSON array (or object wrapping { chapters / toc })
  const jsonCandidate = stripJsonCodeFence(trimmed);
  if (jsonCandidate.startsWith('[') || jsonCandidate.startsWith('{')) {
    try {
      const parsed = JSON.parse(jsonCandidate) as unknown;
      const arr = Array.isArray(parsed)
        ? parsed
        : parsed &&
            typeof parsed === 'object' &&
            Array.isArray((parsed as { chapters?: unknown[] }).chapters)
          ? (parsed as { chapters: unknown[] }).chapters
          : parsed &&
              typeof parsed === 'object' &&
              Array.isArray((parsed as { toc?: unknown[] }).toc)
            ? (parsed as { toc: unknown[] }).toc
            : null;

      if (arr) {
        const items: BookTocChapter[] = [];
        arr.forEach((entry, idx) => {
          if (!entry || typeof entry !== 'object') return;
          const obj = entry as Record<string, unknown>;
          const rawTitle =
            typeof obj.title === 'string' && obj.title.trim()
              ? obj.title.trim()
              : typeof obj.name === 'string' && obj.name.trim()
                ? obj.name.trim()
                : '';
          const rawChapter =
            typeof obj.chapter === 'string' && obj.chapter.trim()
              ? obj.chapter.trim()
              : `第 ${idx + 1} 章`;
          const finalTitle = rawTitle || rawChapter;
          items.push({
            chapter: rawChapter.slice(0, 60),
            startPage: toPositivePage(obj.startPage ?? obj.start_page ?? obj.page),
            endPage: toPositivePage(obj.endPage ?? obj.end_page),
            title: finalTitle.slice(0, 160),
            keywords: normalizeKeywords(obj.keywords ?? obj.concepts ?? obj.tags),
          });
        });
        return finalizeTocRanges(items).slice(0, 200);
      }
    } catch {
      // Fall through to line-by-line text parser
    }
  }

  // 2) Line-by-line TOC parser:
  // Examples:
  // - 第 2 章 习惯塑造身份 p.35-62 | 身份投票、四定律
  // - Chapter 3: How to Build Better Habits 80-120页 | cue, craving
  // - 2. 复利效应 45
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*[-*•]\s+/, '').trim())
    .filter(Boolean);

  const items: BookTocChapter[] = [];

  for (const line of lines) {
    let mainPart = line;
    let keywords: string[] = [];

    const pipeIdx = line.indexOf('|');
    if (pipeIdx !== -1) {
      mainPart = line.slice(0, pipeIdx).trim();
      keywords = normalizeKeywords(line.slice(pipeIdx + 1));
    }

    // Extract page range or single trailing page
    let startPage: number | null = null;
    let endPage: number | null = null;

    const rangeMatch = mainPart.match(
      /([pP]\.?\s*|第\s*)?(\d{1,4})\s*(?:[-~–—]|到|至)\s*([pP]\.?\s*)?(\d{1,4})(\s*页)?\s*$/,
    );
    const hasExplicitRangeMarker = Boolean(
      rangeMatch && (rangeMatch[1] || rangeMatch[3] || rangeMatch[5]),
    );
    const rangeN1 = rangeMatch?.[2] ? Number(rangeMatch[2]) : NaN;
    const rangeN2 = rangeMatch?.[4] ? Number(rangeMatch[4]) : NaN;
    const rangeIsYearSpan =
      Boolean(rangeMatch) &&
      !hasExplicitRangeMarker &&
      isLikelyYear(rangeN1) &&
      isLikelyYear(rangeN2);

    if (rangeMatch && rangeMatch[2] && rangeMatch[4] && !rangeIsYearSpan) {
      startPage = toPositivePage(rangeMatch[2]);
      endPage = toPositivePage(rangeMatch[4]);
      mainPart = mainPart.slice(0, rangeMatch.index).trim();
    } else if (!rangeIsYearSpan) {
      const singlePageMatch = mainPart.match(
        /(?:[pP]\.?\s*(\d{1,4})|(?:第\s*)?(\d{1,4})\s*页|\s+(\d{1,4}))\s*$/,
      );
      if (singlePageMatch) {
        const hasExplicitSingleMarker = Boolean(
          singlePageMatch[1] || singlePageMatch[2],
        );
        const pageDigits =
          singlePageMatch[1] ?? singlePageMatch[2] ?? singlePageMatch[3];
        const bareNum = pageDigits ? Number(pageDigits) : NaN;
        const isBareYear = !hasExplicitSingleMarker && isLikelyYear(bareNum);
        // Avoid treating bare "第 2 章" or trailing 4-digit years (1800..2100) as page numbers
        const before = mainPart.slice(0, singlePageMatch.index).trim();
        if (before.length > 0 && pageDigits && !isBareYear) {
          startPage = toPositivePage(pageDigits);
          mainPart = before;
        }
      }
    }

    // Extract chapter label
    let chapterLabel = '';
    let title = mainPart.replace(/[\s·—–:：-]+$/, '').trim();

    const cnChapterMatch = title.match(
      /^(第\s*[0-9一二三四五六七八九十百千零〇两]+\s*[章节讲回篇部])\s*[·\-—:：\s]*(.*)$/,
    );
    const enChapterMatch = title.match(
      /^(ch(?:apter)?\.?\s*\d+)\s*[·\-—:：\s]*(.*)$/i,
    );
    const numPrefixMatch = title.match(/^(\d{1,3})[.)、]\s*(.+)$/);

    if (cnChapterMatch && cnChapterMatch[1]) {
      chapterLabel = cnChapterMatch[1].replace(/\s+/g, ' ').trim();
      title = (cnChapterMatch[2] ?? '').trim() || chapterLabel;
    } else if (enChapterMatch && enChapterMatch[1]) {
      chapterLabel = enChapterMatch[1].trim();
      title = (enChapterMatch[2] ?? '').trim() || chapterLabel;
    } else if (numPrefixMatch && numPrefixMatch[1] && numPrefixMatch[2]) {
      chapterLabel = `第 ${numPrefixMatch[1]} 章`;
      title = numPrefixMatch[2].trim();
    } else {
      chapterLabel = `第 ${items.length + 1} 章`;
    }

    if (!title) continue;
    items.push({
      chapter: chapterLabel.slice(0, 60),
      startPage,
      endPage,
      title: title.slice(0, 160),
      keywords,
    });
  }

  return finalizeTocRanges(items).slice(0, 200);
}

export interface ParsedProgressQuery {
  startPage: number | null;
  endPage: number | null;
  chapterNumber: number | null;
  rawText: string;
}

/**
 * 解析阅读进度查询（如 "80 到 120 页"、"p.80-120"、"第 2 章"、"95"）
 */
export function parseReadingProgressQuery(input: string): ParsedProgressQuery {
  const rawText = input.trim();
  if (!rawText) {
    return { startPage: null, endPage: null, chapterNumber: null, rawText: '' };
  }

  let startPage: number | null = null;
  let endPage: number | null = null;
  let chapterNumber: number | null = null;

  const chapterMatch = rawText.match(
    /(?:第\s*([0-9一二三四五六七八九十百千零〇两]+)\s*[章节讲回篇部]|ch(?:apter)?\.?\s*(\d{1,3}))/i,
  );
  if (chapterMatch) {
    const token = chapterMatch[1] ?? chapterMatch[2];
    const num = token ? parseChineseNumeral(token) : null;
    if (num !== null && num > 0) chapterNumber = num;
  }

  const rangeMatch = rawText.match(
    /([pP]\.?\s*|第\s*)?(\d{1,4})\s*(?:[-~–—]|到|至)\s*([pP]\.?\s*)?(\d{1,4})(\s*页)?/,
  );
  const hasExplicitRangeMarker = Boolean(
    rangeMatch && (rangeMatch[1] || rangeMatch[3] || rangeMatch[5]),
  );
  const rangeA = rangeMatch?.[2] ? Number(rangeMatch[2]) : NaN;
  const rangeB = rangeMatch?.[4] ? Number(rangeMatch[4]) : NaN;
  const rangeIsYearSpan =
    Boolean(rangeMatch) &&
    !hasExplicitRangeMarker &&
    isLikelyYear(rangeA) &&
    isLikelyYear(rangeB);

  if (rangeMatch && rangeMatch[2] && rangeMatch[4] && !rangeIsYearSpan) {
    const a = toPositivePage(rangeMatch[2]);
    const b = toPositivePage(rangeMatch[4]);
    if (a !== null && b !== null) {
      startPage = Math.min(a, b);
      endPage = Math.max(a, b);
    }
  } else {
    // Explicit page markers (p.45 / 第 45 页 / 45页) are parsed even when chapterNumber is also present
    const explicitSinglePage = rawText.match(
      /(?:[pP]\.?\s*(\d{1,4})|(?:第\s*)?(\d{1,4})\s*页)/,
    );
    const explicitDigits = explicitSinglePage?.[1] ?? explicitSinglePage?.[2];
    if (explicitDigits) {
      startPage = toPositivePage(explicitDigits);
      endPage = startPage;
    } else if (chapterNumber === null && !rangeIsYearSpan) {
      const bareSingleMatch = rawText.match(/(\d{1,4})/);
      if (bareSingleMatch?.[1]) {
        const bareNum = Number(bareSingleMatch[1]);
        const isPureNumberInput = /^\d{1,4}$/.test(rawText);
        if (isPureNumberInput || !isLikelyYear(bareNum)) {
          startPage = toPositivePage(bareSingleMatch[1]);
          endPage = startPage;
        }
      }
    }
  }

  return { startPage, endPage, chapterNumber, rawText };
}

export interface MatchChapterByProgressOptions {
  /** 书籍总页数；末章未指定 endPage 时作为上界（缺省或小于末章起始页时取 Infinity） */
  totalPages?: number | null;
}

/**
 * 根据页码区间或章节标签，自动命中书籍目录地图里的对应章节
 */
export function matchChapterByProgress(
  toc: readonly BookTocChapter[] | undefined,
  query: string | { startPage?: number | null; endPage?: number | null; chapter?: string | null },
  options?: MatchChapterByProgressOptions,
): BookTocChapter[] {
  if (!toc || toc.length === 0) return [];

  const parsed: ParsedProgressQuery =
    typeof query === 'string'
      ? parseReadingProgressQuery(query)
      : {
          startPage: toPositivePage(query.startPage),
          endPage: toPositivePage(query.endPage ?? query.startPage),
          chapterNumber: query.chapter
            ? extractChapterNumberFromLabel(query.chapter)
            : null,
          rawText: (query.chapter ?? '').trim(),
        };

  // 1) Page range overlap matching
  if (parsed.startPage !== null) {
    const qStart = parsed.startPage;
    const qEnd = parsed.endPage ?? qStart;
    const totalPagesUpper = toPositivePage(options?.totalPages);
    const overlaps = toc.filter((ch, idx) => {
      if (ch.startPage === null) return false;
      const cStart = ch.startPage;
      let cEnd: number;
      if (ch.endPage !== null) {
        cEnd = ch.endPage;
      } else if (idx === toc.length - 1) {
        cEnd =
          totalPagesUpper !== null && totalPagesUpper >= cStart
            ? totalPagesUpper
            : Infinity;
      } else {
        const nextStart = toc[idx + 1]?.startPage ?? null;
        cEnd = nextStart !== null && nextStart > cStart ? nextStart - 1 : cStart;
      }
      return cStart <= qEnd && cEnd >= qStart;
    });
    if (overlaps.length > 0) return overlaps;
  }

  // 2) Chapter number matching (cross-matches Arabic & Chinese numerals)
  if (parsed.chapterNumber !== null) {
    const byNum = toc.filter(
      (ch) => extractChapterNumberFromLabel(ch.chapter) === parsed.chapterNumber,
    );
    if (byNum.length > 0) return byNum;
  }

  // 3) Keyword / title substring matching
  const needle = parsed.rawText.toLowerCase();
  if (needle.length >= 2) {
    const byText = toc.filter(
      (ch) =>
        ch.chapter.toLowerCase().includes(needle) ||
        ch.title.toLowerCase().includes(needle) ||
        needle.includes(ch.title.toLowerCase()) ||
        ch.keywords.some((kw) => kw.toLowerCase().includes(needle)),
    );
    if (byText.length > 0) return byText;
  }

  return [];
}

/**
 * 一键预热提示词：让 AI 先帮我梳理某本书的结构化 JSON 目录地图
 */
export function buildBookTocWarmupPrompt(
  bookTitle: string,
  author?: string | null,
): string {
  const cleanTitle = bookTitle.trim() || '这本书';
  const authorPart = author?.trim() ? `（作者：${author.trim()}）` : '';

  return `请帮我梳理《${cleanTitle}》${authorPart}的章节目录地图，以便导入 CompoundOS 进行分章苏格拉底拷问。

【输出要求】
1. 仅输出一个纯 JSON 数组代码块（用 \`\`\`json 与 \`\`\` 包裹），不要输出多余寒暄。
2. 每个元素严格包含以下字段：
   - \`chapter\`: 章节编号（如 "第 1 章"）
   - \`startPage\`: 起始页码整数（不确定填 null）
   - \`endPage\`: 结束页码整数（不确定填 null）
   - \`title\`: 章节标题
   - \`keywords\`: 本章最核心的 2~4 个概念/机制关键词数组
3. 请尽量覆盖全书主要章节，禁止编造不存在的章节。

\`\`\`json
[
  {
    "chapter": "第 1 章",
    "startPage": 1,
    "endPage": 28,
    "title": "示例章节标题",
    "keywords": ["核心概念A", "核心概念B"]
  }
]
\`\`\``.trim();
}

export interface ChapterSocraticPromptInput {
  bookTitle: string;
  matchedChapters?: readonly BookTocChapter[];
  chapterLabel?: string | null;
  pageRangeLabel?: string | null;
  keywords?: readonly string[];
  rawThoughts?: string | null;
  confusion?: string | null;
}

/**
 * 生成高度贴合当前章节内容的苏格拉底拷问提示词
 */
export function buildChapterSocraticPrompt(
  input: ChapterSocraticPromptInput,
): string {
  const bookTitle = input.bookTitle.trim() || '当前在读书籍';
  const matched = input.matchedChapters ?? [];

  const chapterHeader =
    matched.length > 0
      ? matched.map((m) => `${m.chapter}《${m.title}》`).join(' / ')
      : input.chapterLabel?.trim() || '本次阅读小节';

  const mergedKeywords = Array.from(
    new Set([
      ...matched.flatMap((m) => m.keywords),
      ...(input.keywords ?? []).map((k) => k.trim()).filter(Boolean),
    ]),
  ).slice(0, 12);

  const pageLabel = input.pageRangeLabel?.trim() || '';
  const thoughts = input.rawThoughts?.trim() || '';
  const confusion = input.confusion?.trim() || '';

  const contextLines = [
    `- 书名：《${bookTitle}》`,
    `- 命中章节：${chapterHeader}`,
    pageLabel ? `- 页码区间：${pageLabel}` : null,
    mergedKeywords.length > 0 ? `- 本章核心关键词：${mergedKeywords.join('、')}` : null,
    thoughts ? `- 我先丢出的原始想法/摘录：${thoughts}` : null,
    confusion ? `- 我觉得反直觉/困惑的地方：${confusion}` : null,
  ].filter(Boolean);

  const body = `你现在是我的苏格拉底式深度阅读拷问官（CompoundOS V8 章节定制模式）。看懂文字不等于内化；请严格围绕下面这一章的真实内容向我发难，**严禁直接替我写章节摘要**。

【本次阅读精准上下文】
${contextLines.join('\n')}

【强制拷问四步闭环】
1. **第一步（脱稿机制复述）**：先让我不看书，用「如果 X 发生，通过 Y 机制，导致 Z 结果」的因果句式，结合本章关键词${mergedKeywords.length > 0 ? `（重点检查：${mergedKeywords.slice(0, 4).join('、')}）` : ''}复述这一章最硬核的底层机制。如果我只是复读金句或泛泛而谈，立刻打回重写。
2. **第二步（本章反例与失效边界）**：针对${chapterHeader}的核心论点${confusion ? `，并结合我提出的困惑「${confusion}」` : ''}，主动抛出至少 1~2 个强反例或历史/现实翻车场景，逼我界定该理论在什么前提下会失效。
3. **第三步（7 天真实迁移）**：逼我把这一章绑定到未来 7 天内我真实会遇到的 1 个工作、学习或生活决策场景，写清「触发信号 → 旧本能 → 新动作 → 验收标准」。
4. **第四步（标准结账入库）**：当我回复「结账」时，严格仅输出纯 JSON 代码块（\`pillar\` 填 \`"reading"\`，\`source_type\` 填 \`"reading"\`，\`source_name\` 填 \`"${bookTitle}"\`，\`chapter\` 填 \`"${chapterHeader}"\`）。

现在请直接开问，先抛出针对「${chapterHeader}」的第一道脱稿机制拷问题（一次最多 1~2 个尖锐问题）。`;

  return `${body.trim()}\n\n${CHECKOUT_PROTOCOL_BLOCK}`;
}
