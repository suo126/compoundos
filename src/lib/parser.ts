import { z } from 'zod';
import {
  ALL_PILLARS,
  CHECKOUT_SOURCE_TYPES,
  type CheckoutPayload,
  type CheckoutSourceType,
  type Pillar,
  type VocabImportItem,
} from '@/types/compound';

// ============================================================================
// 1. 枚举归一化辅助
// ============================================================================

const PILLAR_SET = new Set<string>(ALL_PILLARS);
const SOURCE_TYPE_SET = new Set<string>(CHECKOUT_SOURCE_TYPES);

const PILLAR_ALIASES: Record<string, Pillar> = {
  english: 'english',
  en: 'english',
  vocab: 'english',
  英语: 'english',
  coding: 'coding',
  code: 'coding',
  programming: 'coding',
  tech: 'coding',
  dev: 'coding',
  编程: 'coding',
  reading: 'reading',
  book: 'reading',
  books: 'reading',
  阅读: 'reading',
  thinking: 'thinking',
  tweet: 'thinking',
  tweets: 'thinking',
  thought: 'thinking',
  idea: 'thinking',
  mind: 'thinking',
  思维: 'thinking',
  推文: 'thinking',
  fitness: 'fitness',
  workout: 'fitness',
  exercise: 'fitness',
  sport: 'fitness',
  gym: 'fitness',
  健身: 'fitness',
};

const SOURCE_TYPE_ALIASES: Record<string, CheckoutSourceType> = {
  english: 'english',
  coding: 'coding',
  reading: 'reading',
  tweet: 'tweet',
  thinking: 'tweet',
  twitter: 'tweet',
  x: 'tweet',
  fitness: 'fitness',
  workout: 'fitness',
  quick_loot: 'quick_loot',
  quickloot: 'quick_loot',
  quick: 'quick_loot',
  other: 'other',
};

function normalizePillar(value: unknown, defaultPillar: Pillar = 'thinking'): Pillar {
  if (typeof value === 'string') {
    const key = value.trim().toLowerCase();
    if (PILLAR_SET.has(key)) return key as Pillar;
    if (PILLAR_ALIASES[key]) return PILLAR_ALIASES[key];
  }
  return defaultPillar;
}

function defaultSourceTypeForPillar(pillar: Pillar): CheckoutSourceType {
  if (pillar === 'thinking') return 'tweet';
  if (SOURCE_TYPE_SET.has(pillar)) return pillar as CheckoutSourceType;
  return 'other';
}

function normalizeSourceType(value: unknown, pillar: Pillar): CheckoutSourceType {
  if (typeof value === 'string') {
    const key = value.trim().toLowerCase();
    if (SOURCE_TYPE_SET.has(key)) return key as CheckoutSourceType;
    if (SOURCE_TYPE_ALIASES[key]) return SOURCE_TYPE_ALIASES[key];
  }
  return defaultSourceTypeForPillar(pillar);
}

function normalizeStringArray(value: unknown, splitByComma = false): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => (typeof item === 'string' ? item.trim() : String(item ?? '').trim()))
      .filter((item) => item.length > 0);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    const splitter = splitByComma ? /[\n,，、;；]+/ : /\n+/;
    return trimmed
      .split(splitter)
      .map((item) => item.replace(/^[-*•\d.)、\s]+/, '').trim())
      .filter((item) => item.length > 0);
  }
  return [];
}

function dedupeStrings(items: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result;
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

// ============================================================================
// 2. Zod 校验 Schema（严格契约 + 非核心字段自动补默认值）
// ============================================================================

const rawCheckoutInputSchema = z
  .object({
    title: z
      .string({ error: '缺少核心字段 title（本次学习/复利卡片标题）' })
      .transform((s) => s.trim())
      .refine((s) => s.length > 0, {
        message: '核心字段 title 不能为空，请提供 8~40 字的精炼标题',
      }),
    pillar: z.unknown().optional(),
    takeaways: z.unknown().optional(),
    action_scenario: z.unknown().optional(),
    review_question: z.unknown().optional(),
    loot_summary: z.unknown().optional(),
    tags: z.unknown().optional(),
    source_type: z.unknown().optional(),
    full_notes: z.unknown().optional(),
    // 扩展可选字段（绝不因多余字段导致校验失败）
    duration_minutes: z.unknown().optional(),
    chapter: z.unknown().optional(),
    source_name: z.unknown().optional(),
  })
  .passthrough();

export const checkoutPayloadSchema: z.ZodType<CheckoutPayload> = z.object({
  title: z.string().min(1),
  pillar: z.enum(['english', 'coding', 'reading', 'thinking', 'fitness']),
  takeaways: z.array(z.string().min(1)).min(1),
  action_scenario: z.string().min(1),
  review_question: z.string().min(1),
  loot_summary: z.string().min(1),
  tags: z.array(z.string().min(1)),
  source_type: z.enum([
    'english',
    'coding',
    'reading',
    'tweet',
    'fitness',
    'quick_loot',
    'other',
  ]),
  full_notes: z.string().min(1),
});

export type ParseCheckoutResult =
  | {
      ok: true;
      data: CheckoutPayload;
      warnings: string[];
      extractedDurationMinutes?: number;
      extractedChapter?: string;
      extractedSourceName?: string;
    }
  | { ok: false; error: string; details?: unknown };

// ============================================================================
// 3. 容错 JSON 提取器（剥离 Markdown 围栏 + 首 `{` 到尾 `}` 切片）
// ============================================================================

/**
 * 自动剥离 Markdown 代码围栏与前后解释文字，优先提取最后一个包含 JSON 对象的围栏块，
 * 兜底切片第一个 `{` 到最后一个 `}` 之间的 JSON 片段。
 */
export function extractJsonObjectSlice(rawText: string): string | null {
  let cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return null;

  // 若存在完整的代码围栏块（如 ```json ... ```），优先从最后一个块往前寻找含 JSON 对象的块
  const fencedMatches = [...cleaned.matchAll(/```(?:json|jsonc|javascript|js)?\s*([\s\S]*?)```/gi)];
  if (fencedMatches.length > 0) {
    for (let i = fencedMatches.length - 1; i >= 0; i -= 1) {
      const inner = fencedMatches[i]?.[1]?.trim() ?? '';
      const firstBrace = inner.indexOf('{');
      const lastBrace = inner.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace > firstBrace) {
        return inner.slice(firstBrace, lastBrace + 1);
      }
    }
    // 兜底剥离所有围栏标记
    cleaned = cleaned.replace(/```[a-zA-Z]*\s*/g, '').replace(/```/g, '').trim();
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  return cleaned.slice(firstBrace, lastBrace + 1);
}

/**
 * 解析可能带有轻微尾随逗号等 LLM 常见瑕疵的 JSON 字符串。
 */
function parseJsonLenient(jsonSlice: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(jsonSlice) };
  } catch (firstErr) {
    // 二次兜底：清理对象/数组末尾多余的尾随逗号（例如 `, }` 或 `, ]`）以及零宽字符
    const sanitized = jsonSlice
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/,\s*([}\]])/g, '$1');
    try {
      return { ok: true, value: JSON.parse(sanitized) };
    } catch {
      const message =
        firstErr instanceof Error ? firstErr.message : '未知的 JSON 语法错误';
      return {
        ok: false,
        error: `JSON 语法解析失败，请检查引号、逗号或花括号是否完整后直接在下方修改（${message}）。`,
      };
    }
  }
}

export interface ParseCheckoutOptions {
  defaultPillar?: Pillar;
}

/**
 * 将任意已解析对象校验并标准化为严格的 CheckoutPayload，缺失非核心字段自动补全默认值。
 */
export function normalizeCheckoutPayload(
  input: unknown,
  options?: ParseCheckoutOptions,
): ParseCheckoutResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      ok: false,
      error: '结账内容必须是一个 JSON 对象（形如 { "title": "...", ... }）。',
    };
  }

  const parsedRaw = rawCheckoutInputSchema.safeParse(input);
  if (!parsedRaw.success) {
    const flattened = z.flattenError(parsedRaw.error);
    const firstFieldError = Object.values(flattened.fieldErrors).flat()[0];
    const firstFormError = flattened.formErrors[0];
    return {
      ok: false,
      error: firstFieldError || firstFormError || '结账 JSON 缺少必要核心字段（title）。',
      details: flattened,
    };
  }

  const raw = parsedRaw.data;
  const warnings: string[] = [];

  const title = raw.title;
  const pillar = normalizePillar(raw.pillar, options?.defaultPillar ?? 'thinking');
  if (raw.pillar === undefined || raw.pillar === null || String(raw.pillar).trim() === '') {
    warnings.push(`未提供 pillar，已默认归类为 "${pillar}"`);
  }

  const source_type = normalizeSourceType(raw.source_type, pillar);

  const rawLoot = typeof raw.loot_summary === 'string' ? raw.loot_summary.trim() : '';
  let takeaways = dedupeStrings(normalizeStringArray(raw.takeaways, false));
  if (takeaways.length === 0) {
    takeaways = [rawLoot || title];
    warnings.push('未提供 takeaways，已自动使用摘要/标题补全');
  }

  const loot_summary = rawLoot || truncateText(takeaways[0] ?? title, 80);

  const rawAction = typeof raw.action_scenario === 'string' ? raw.action_scenario.trim() : '';
  const action_scenario =
    rawAction || '在下次遇到同类场景时，先口述本卡核心结论再动手执行。';
  if (!rawAction) {
    warnings.push('未提供 action_scenario，已自动补默认迁移场景');
  }

  const rawQuestion = typeof raw.review_question === 'string' ? raw.review_question.trim() : '';
  const review_question =
    rawQuestion || `请不看笔记，用自己的话复述「${title}」的核心机制与适用边界？`;
  if (!rawQuestion) {
    warnings.push('未提供 review_question，已自动生成默认回忆考题');
  }

  const extractedChapter =
    typeof raw.chapter === 'string' && raw.chapter.trim().length > 0
      ? raw.chapter.trim().slice(0, 80)
      : undefined;
  const extractedSourceName =
    typeof raw.source_name === 'string' && raw.source_name.trim().length > 0
      ? raw.source_name.trim().slice(0, 100)
      : undefined;

  let extractedDurationMinutes: number | undefined;
  if (raw.duration_minutes !== undefined && raw.duration_minutes !== null && raw.duration_minutes !== '') {
    const parsedDur = Number(raw.duration_minutes);
    if (Number.isFinite(parsedDur) && parsedDur >= 1) {
      extractedDurationMinutes = Math.min(600, Math.round(parsedDur));
    }
  }

  const extraTags: string[] = [];
  if (extractedSourceName) {
    extraTags.push(
      pillar === 'reading' ? `book:${extractedSourceName}` : extractedSourceName,
    );
  }
  if (extractedChapter) {
    extraTags.push(`chapter:${extractedChapter}`);
  }

  let tags = dedupeStrings([
    ...normalizeStringArray(raw.tags, true).map((t) => t.replace(/,/g, ' ').trim()),
    ...extraTags,
  ]);
  if (tags.length === 0) {
    tags = [pillar];
  }

  const rawNotes = typeof raw.full_notes === 'string' ? raw.full_notes.trim() : '';
  const metaHeaderParts = [
    extractedSourceName ? `来源：${extractedSourceName}` : null,
    extractedChapter ? `章节：${extractedChapter}` : null,
  ].filter(Boolean);
  const metaPrefix =
    metaHeaderParts.length > 0 ? `> ${metaHeaderParts.join(' · ')}\n\n` : '';

  const baseFullNotes =
    rawNotes ||
    [
      `## ${title}`,
      '',
      '### 核心收获',
      ...takeaways.map((t) => `- ${t}`),
      '',
      '### 行动迁移场景',
      action_scenario,
      '',
      '### 主动回忆自测题',
      review_question,
    ].join('\n');

  const full_notes =
    metaPrefix &&
    (!extractedSourceName || !baseFullNotes.includes(extractedSourceName)) &&
    (!extractedChapter || !baseFullNotes.includes(extractedChapter))
      ? `${metaPrefix}${baseFullNotes}`
      : baseFullNotes;

  const candidate: CheckoutPayload = {
    title,
    pillar,
    takeaways,
    action_scenario,
    review_question,
    loot_summary,
    tags,
    source_type,
    full_notes,
  };

  const finalCheck = checkoutPayloadSchema.safeParse(candidate);
  if (!finalCheck.success) {
    return {
      ok: false,
      error: '标准化后的结账数据未通过契约校验。',
      details: z.flattenError(finalCheck.error),
    };
  }

  return {
    ok: true,
    data: finalCheck.data,
    warnings,
    extractedDurationMinutes,
    extractedChapter,
    extractedSourceName,
  };
}

/**
 * 容错结账解析主入口：
 * 接收用户从 Gemini 粘贴的任意文本（可包含前后寒暄语、```json 代码块围栏），
 * 自动提取 JSON 对象并完成 Zod 契约校验与默认值补全。
 */
export function parseCheckoutText(
  rawText: string,
  options?: ParseCheckoutOptions,
): ParseCheckoutResult {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return {
      ok: false,
      error: '请粘贴 Gemini 输出的结账 JSON 文本后再提交。',
    };
  }

  const slice = extractJsonObjectSlice(rawText);
  if (!slice) {
    return {
      ok: false,
      error: '未在粘贴文本中检测到有效的 JSON 对象（未找到成对的 `{` 与 `}`）。',
    };
  }

  const parsed = parseJsonLenient(slice);
  if (!parsed.ok) {
    return {
      ok: false,
      error: parsed.error,
    };
  }

  return normalizeCheckoutPayload(parsed.value, options);
}

// ============================================================================
// 4. 生词批量文本/CSV 解析器（供 /api/vocab/import 使用）
// ============================================================================

function unquoteCsvCell(cell: string): string {
  const trimmed = cell.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).replace(/""/g, '"').trim();
  }
  return trimmed;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if ((ch === ',' || ch === '，') && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result.map(unquoteCsvCell);
}

/**
 * 支持粘贴按行、逗号、分号、制表符或 CSV（`word,note` / `word - 释义`）格式的生词批量解析。
 */
export function parseVocabRawText(rawText: string): VocabImportItem[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const rawLines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const items: VocabImportItem[] = [];
  const seen = new Set<string>();

  const pushItem = (wordRaw: string, noteRaw?: string | null) => {
    const word = wordRaw
      .replace(/^[-*•\d.)、\s]+/, '')
      .trim();
    if (!word) return;
    // 跳过常见 CSV 表头
    const lower = word.toLowerCase();
    if (
      (lower === 'word' || lower === 'words' || lower === 'vocabulary' || lower === '生词' || lower === '单词') &&
      (!noteRaw || /^(note|notes|meaning|definition|translation|备注|释义)$/i.test(noteRaw.trim()))
    ) {
      return;
    }
    if (seen.has(lower)) return;
    seen.add(lower);
    const cleanNote = noteRaw?.trim() || null;
    items.push({ word, note: cleanNote });
  };

  for (const line of rawLines) {
    // 1) Tab 分隔（常见从 Excel/Notion/Anki 复制）
    if (line.includes('\t')) {
      const [word, ...rest] = line.split('\t').map(unquoteCsvCell);
      pushItem(word ?? '', rest.join(' ').trim() || null);
      continue;
    }

    // 2) `word - note` / `word — note` / `word: note` / `word：note`
    const delimMatch = line.match(/^([^,:：—–\t]+?)\s*(?:—|–|\s-\s|:|：)\s*(.+)$/);
    if (delimMatch && !line.includes(',') && !line.includes('，')) {
      pushItem(unquoteCsvCell(delimMatch[1] ?? ''), unquoteCsvCell(delimMatch[2] ?? ''));
      continue;
    }

    // 3) 逗号/CSV 行：判断是「单词列表」还是「CSV word,note 两列」
    if (line.includes(',') || line.includes('，')) {
      const cells = splitCsvLine(line).filter((c) => c.length > 0);
      if (cells.length === 2) {
        const second = cells[1] ?? '';
        // 如果第二列包含中文、空格超过 2 个词，或当前存在多行 CSV，则视为 word,note
        const looksLikeNote =
          /[\u4e00-\u9fff]/.test(second) ||
          second.split(/\s+/).length >= 3 ||
          (rawLines.length >= 2 && /^(note|notes|meaning|definition|备注|释义)$/i.test(second));
        if (looksLikeNote) {
          pushItem(cells[0] ?? '', second);
          continue;
        }
      }
      for (const cell of cells) {
        // 允许逗号项内部带 `word - note`
        const innerMatch = cell.match(/^(.+?)\s*(?:—|–|\s-\s|:|：)\s*(.+)$/);
        if (innerMatch) {
          pushItem(innerMatch[1] ?? '', innerMatch[2] ?? '');
        } else {
          pushItem(cell, null);
        }
      }
      continue;
    }

    // 4) 分号分隔列表
    if (line.includes(';') || line.includes('；')) {
      for (const part of line.split(/[;；]+/)) {
        pushItem(unquoteCsvCell(part), null);
      }
      continue;
    }

    // 5) 纯单行词条
    pushItem(unquoteCsvCell(line), null);
  }

  return items;
}
