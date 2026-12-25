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
// 3.5 智能容错解析器（严格 JSON 优先 + 任意普通文本/Markdown 自动拆解）
// ============================================================================

export type SmartCheckoutParseMode = 'json' | 'smart_text';

export type ParseSmartCheckoutResult =
  | {
      ok: true;
      mode: SmartCheckoutParseMode;
      data: CheckoutPayload;
      warnings: string[];
      extractedDurationMinutes?: number;
      extractedChapter?: string;
      extractedSourceName?: string;
    }
  | { ok: false; error: string; details?: unknown };

const DEFAULT_SMART_TAGS_BY_PILLAR: Record<Pillar, readonly string[]> = {
  english: ['英语实战', '语感沉淀'],
  coding: ['编程复盘', '工程实战'],
  reading: ['深度阅读', '知识提纯'],
  fitness: ['体能训练', '习惯复利'],
  thinking: ['思维卡片', '灵感拆解'],
};

const DEFAULT_SMART_ACTION_BY_PILLAR: Record<Pillar, string> = {
  english: '在下次英文对话或写作中，主动用今天提炼的表达造 1~2 个真实场景句。',
  coding: '下次在项目中遇到同类需求或报错时，先复述本卡根因再动手修改代码。',
  reading: '在未来 7 天的工作或决策中，找一个具体案例套用本次阅读的核心观点。',
  fitness: '在下次同部位训练前复盘本次动作体感与负荷安排，保持渐进超负荷。',
  thinking: '下次遇到类似决策或信息噪音时，先用本卡核心结论做一次快速检验。',
};

const PREAMBLE_LINE_RE =
  /^(?:好的|没问题|当然|太棒了|很好|明白|收到|下面|以下|这里|为你整理|帮我|这是|总结如下|复盘如下|sure|certainly|great|awesome|of course|here(?:'s| is| are))\b/i;

const ACTION_LABEL_RE =
  /^(?:行动建议|迁移场景|行动迁移(?:场景)?|应用场景|下一步(?:行动)?|实践建议|action(?:\s*scenario)?|next\s*step)\s*[:：]\s*(.+)$/i;

const QUESTION_LABEL_RE =
  /^(?:自测题|主动回忆(?:自测题)?|复盘问题|复习问题|思考题|回忆考题|review\s*question|question|q)\s*[:：]\s*(.+)$/i;

const SUMMARY_LABEL_RE =
  /^(?:一句话摘要|摘要|核心总结|总结|战利品摘要|summary|tl;?dr)\s*[:：]\s*(.+)$/i;

const TITLE_LABEL_RE = /^(?:标题|主题|课题|title|topic)\s*[:：]\s*(.+)$/i;

const PILLAR_LABEL_RE = /^(?:支柱|分类|领域|pillar|category)\s*[:：]\s*(.+)$/i;

const HASHTAG_TOKEN_RE =
  /(?:^|[\s,，;；(（])#([\u4e00-\u9fa5a-zA-Z][\u4e00-\u9fa5a-zA-Z0-9_-]{1,23})/g;

const HEX_COLOR_TAG_RE = /^[0-9a-f]{3}(?:[0-9a-f]{3})?$/i;

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>+\s*/, '')
    .replace(/^\s*(?:[-*•·+▪▸])\s+/, '')
    .replace(/^\s*(?:\d{1,2}[.)、]|[一二三四五六七八九十]+[、.])\s+/, '')
    .replace(/(\*\*|__|~~)(.*?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripEdgeHashtags(text: string): string {
  const withoutLeading = text.replace(
    /^(?:#[\u4e00-\u9fa5a-zA-Z][\u4e00-\u9fa5a-zA-Z0-9_-]{1,23}\s+)+/g,
    '',
  );
  return withoutLeading
    .replace(/(?:\s+#[\u4e00-\u9fa5a-zA-Z][\u4e00-\u9fa5a-zA-Z0-9_-]{1,23})+\s*$/g, '')
    .replace(/^#[\u4e00-\u9fa5a-zA-Z][\u4e00-\u9fa5a-zA-Z0-9_-]{1,23}\s*$/g, '')
    .trim();
}

function cleanSentenceFragment(text: string): string {
  return stripEdgeHashtags(stripInlineMarkdown(text))
    .replace(/^["'“”‘’「」『』《》:：\-—–\s]+/, '')
    .replace(/[:：,，;；\s]+$/, '')
    .trim();
}

function isPureSyntaxOrDividerLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  if (/^```/.test(t)) return true;
  if (/^[-*_—=]{3,}$/.test(t)) return true;
  if (/^[{}\[\],`"'\\]+$/.test(t)) return true;
  return false;
}

function isHashtagOnlyLine(line: string): boolean {
  const stripped = line
    .trim()
    .replace(/#[\u4e00-\u9fa5a-zA-Z][\u4e00-\u9fa5a-zA-Z0-9_-]{1,23}/g, '')
    .replace(/[,，;；/|\s]+/g, '');
  return stripped.length === 0;
}

function extractHashtags(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(HASHTAG_TOKEN_RE)) {
    const token = match[1]?.trim();
    if (!token) continue;
    if (HEX_COLOR_TAG_RE.test(token)) continue;
    found.push(token);
  }
  return dedupeStrings(found).slice(0, 5);
}

function extractDurationFromPlainText(text: string): number | undefined {
  const minuteMatch = text.match(
    /(?:^|[\s·,，(（:：])(?:耗时|时长|专注|学习|训练|用时|坚持|约|共)?\s*(\d{1,3})\s*(?:分钟|mins?)(?![a-zA-Z\u4e00-\u9fa5])/i,
  );
  if (minuteMatch) {
    const mins = Number(minuteMatch[1]);
    if (Number.isFinite(mins) && mins >= 1 && mins <= 600) {
      return Math.round(mins);
    }
  }

  const compactMinMatch = text.match(
    /(?:耗时|时长|专注|学习|训练|用时|坚持|·)\s*(\d{1,3})\s*m(?![a-zA-Z\u4e00-\u9fa5])/i,
  );
  if (compactMinMatch) {
    const mins = Number(compactMinMatch[1]);
    if (Number.isFinite(mins) && mins >= 1 && mins <= 600) {
      return Math.round(mins);
    }
  }

  const hourMatch = text.match(
    /(?:耗时|时长|专注|学习|训练|用时|坚持|约|共)\s*(\d(?:\.\d)?)\s*(?:小时|hours?|hrs?|h)(?![a-zA-Z\u4e00-\u9fa5])/i,
  );
  if (hourMatch) {
    const mins = Math.round(Number(hourMatch[1]) * 60);
    if (Number.isFinite(mins) && mins >= 1 && mins <= 600) {
      return mins;
    }
  }

  return undefined;
}

function extractFirstSentence(text: string): string {
  const clean = cleanSentenceFragment(text);
  if (!clean) return '';
  const match = clean.match(/^(.+?)(?:[。！？!?]|(?<=\S)\.\s|$)/);
  return (match?.[1] ?? clean).trim();
}

function splitProseIntoSentences(text: string): string[] {
  const parts = text
    .split(/(?:[。！？!?；;]+|\n+|(?<=[.!?])\s+)/)
    .map((segment) => cleanSentenceFragment(segment))
    .filter((segment) => segment.length >= 4);
  return dedupeStrings(parts);
}

/**
 * 智能容错结账解析器：
 * 1) 优先调用严格 `parseCheckoutText`（命中则返回 `mode: 'json'`，与现有逻辑 100% 兼容）；
 * 2) 若非严格 JSON 且文本长度 >= 4，则将任意普通笔记、列表或 Gemini 常规 Markdown 回复
 *    智能拆解为合法的 `CheckoutPayload`（`mode: 'smart_text'`），并在 `full_notes` 完整保留原文。
 */
export function parseSmartCheckoutText(
  rawInput: string,
  options?: ParseCheckoutOptions,
): ParseSmartCheckoutResult {
  if (typeof rawInput !== 'string') {
    return {
      ok: false,
      error: '请粘贴 Gemini 回复、学习笔记或任意灵感文本。',
    };
  }

  const trimmed = rawInput.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return {
      ok: false,
      error: '请粘贴 Gemini 回复、学习笔记或任意灵感文本。',
    };
  }

  // 1) 优先尝试严格 JSON 解析（100% 兼容现有 Gemini JSON 契约）
  const strictResult = parseCheckoutText(trimmed, options);
  if (strictResult.ok) {
    return {
      ...strictResult,
      mode: 'json',
    };
  }

  // 2) 非 JSON 文本：长度至少 4 个字符即进入自由文本智能拆解
  if (trimmed.length < 4) {
    return {
      ok: false,
      error: '内容少于 4 个字符，请再补充一句核心收获即可自动拆解。',
    };
  }

  const normalizedNewlines = trimmed.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  // 剥离代码围栏块用于提取正文结构（若全文都是代码块则退回原文本）
  const proseWithoutCodeBlocks = normalizedNewlines
    .replace(/```[\s\S]*?```/g, '\n')
    .trim();
  const analysisSource =
    proseWithoutCodeBlocks.length >= 4 ? proseWithoutCodeBlocks : normalizedNewlines;

  const rawLines = analysisSource
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => !isPureSyntaxOrDividerLine(line));

  let pillar: Pillar = options?.defaultPillar ?? 'thinking';
  let explicitTitle: string | null = null;
  let explicitSummary: string | null = null;
  let explicitAction: string | null = null;
  let explicitQuestion: string | null = null;
  let firstHeading: string | null = null;

  const bulletCandidates: string[] = [];
  const proseCandidates: string[] = [];

  for (const line of rawLines) {
    if (isHashtagOnlyLine(line)) continue;

    // 兼容半截/断裂 JSON 里的 "title": "..." 片段（含单行 `{ "title": "..."`）
    const brokenJsonTitle = line.match(/^\{?\s*"?title"?\s*:\s*"([^"]{2,80})"/i);
    if (brokenJsonTitle && !explicitTitle) {
      explicitTitle = cleanSentenceFragment(brokenJsonTitle[1] ?? '');
      const takeawaysMatch = line.match(/"takeaways"\s*:\s*\[([^\]]*)/i);
      const rawItemsSlice = takeawaysMatch?.[1];
      if (rawItemsSlice) {
        for (const itemMatch of rawItemsSlice.matchAll(/"([^"]{2,160})(?:"|$)/g)) {
          const itemText = cleanSentenceFragment(itemMatch[1] ?? '');
          if (itemText.length >= 2) {
            bulletCandidates.push(itemText);
          }
        }
      }
      continue;
    }

    const cleanedNoMarkdown = stripInlineMarkdown(line);

    const pillarMatch = cleanedNoMarkdown.match(PILLAR_LABEL_RE);
    if (pillarMatch) {
      pillar = normalizePillar(pillarMatch[1], pillar);
      continue;
    }

    const titleMatch = cleanedNoMarkdown.match(TITLE_LABEL_RE);
    if (titleMatch && !explicitTitle) {
      explicitTitle = cleanSentenceFragment(titleMatch[1] ?? '');
      continue;
    }

    const summaryMatch = cleanedNoMarkdown.match(SUMMARY_LABEL_RE);
    if (summaryMatch && !explicitSummary) {
      explicitSummary = cleanSentenceFragment(summaryMatch[1] ?? '');
      continue;
    }

    const actionMatch = cleanedNoMarkdown.match(ACTION_LABEL_RE);
    if (actionMatch && !explicitAction) {
      explicitAction = cleanSentenceFragment(actionMatch[1] ?? '');
      continue;
    }

    const questionMatch = cleanedNoMarkdown.match(QUESTION_LABEL_RE);
    if (questionMatch && !explicitQuestion) {
      explicitQuestion = cleanSentenceFragment(questionMatch[1] ?? '');
      continue;
    }

    // Markdown 标题行优先作为候选标题
    if (/^#{1,6}\s+/.test(line)) {
      const headingText = cleanSentenceFragment(line);
      if (headingText.length >= 2 && !firstHeading) {
        firstHeading = headingText;
      }
      if (headingText.length >= 4) {
        proseCandidates.push(headingText);
      }
      continue;
    }

    // 显式无序/有序列表项
    const isBulletLine =
      /^(?:[-*•·+▪▸])\s+/.test(line) ||
      /^(?:\d{1,2}[.)、]|[一二三四五六七八九十]+[、.])\s+/.test(line);

    const cleanedContent = cleanSentenceFragment(line);
    if (cleanedContent.length < 2) continue;

    if (isBulletLine) {
      bulletCandidates.push(cleanedContent);
    } else {
      proseCandidates.push(cleanedContent);
    }
  }

  // 选择最优标题：显式标题 > 首个 Markdown 标题 > 首个非寒暄实质行 > 兜底首句
  const substantiveProse = proseCandidates.filter(
    (line) =>
      !(PREAMBLE_LINE_RE.test(line) && (firstHeading || bulletCandidates.length > 0 || proseCandidates.length > 1)),
  );

  const rawTitleSource =
    explicitTitle ||
    firstHeading ||
    substantiveProse[0] ||
    bulletCandidates[0] ||
    proseCandidates[0] ||
    cleanSentenceFragment(trimmed);

  const titleSentence = extractFirstSentence(rawTitleSource) || rawTitleSource;
  const title = truncateText(titleSentence.trim() || '自由笔记复利卡片', 40);

  // 提取 1~5 条核心结论：优先列表项，否则拆解正文句子
  let takeaways: string[] = [];
  if (bulletCandidates.length > 0) {
    takeaways = dedupeStrings(
      bulletCandidates
        .map((item) => truncateText(item, 160))
        .filter((item) => item.length >= 2),
    ).slice(0, 5);
  } else {
    const sentencePool = splitProseIntoSentences(
      (substantiveProse.length > 0 ? substantiveProse : proseCandidates).join('\n'),
    );
    const normalizedTitleKey = title.replace(/…$/, '').toLowerCase();
    const nonTitleSentences = sentencePool.filter(
      (s) => s.toLowerCase() !== normalizedTitleKey,
    );
    const chosen = nonTitleSentences.length > 0 ? nonTitleSentences : sentencePool;
    takeaways = dedupeStrings(
      chosen.map((item) => truncateText(item, 160)),
    ).slice(0, 5);
  }

  if (takeaways.length === 0) {
    takeaways = [truncateText(explicitSummary || cleanSentenceFragment(trimmed) || title, 120)];
  }

  // 若正文未显式标注自测题，尝试抓取文末问句作为主动回忆考题
  if (!explicitQuestion) {
    const questionLine = proseCandidates.find(
      (line) =>
        line.length >= 6 &&
        line.length <= 120 &&
        /[?？]$/.test(line) &&
        !PREAMBLE_LINE_RE.test(line),
    );
    if (questionLine) {
      explicitQuestion = questionLine;
    }
  }

  const extractedTags = extractHashtags(normalizedNewlines);
  const tags =
    extractedTags.length > 0
      ? extractedTags
      : [...DEFAULT_SMART_TAGS_BY_PILLAR[pillar]];

  const primaryTakeaway =
    takeaways.find((item) => item.toLowerCase() !== title.toLowerCase()) ??
    takeaways[0] ??
    title;
  const loot_summary = truncateText(explicitSummary || primaryTakeaway, 80);

  const action_scenario =
    explicitAction || DEFAULT_SMART_ACTION_BY_PILLAR[pillar];

  const review_question =
    explicitQuestion ||
    `不看笔记，用自己的话复述「${title}」最核心的要点与适用边界？`;

  const extractedDurationMinutes = extractDurationFromPlainText(normalizedNewlines);

  const candidate: CheckoutPayload = {
    title,
    pillar,
    takeaways,
    action_scenario,
    review_question,
    loot_summary,
    tags,
    source_type: defaultSourceTypeForPillar(pillar),
    full_notes: trimmed,
  };

  const finalCheck = checkoutPayloadSchema.safeParse(candidate);
  if (!finalCheck.success) {
    return {
      ok: false,
      error: '自由文本智能拆解结果未通过结构校验，请补充标题或摘要后重试。',
      details: z.flattenError(finalCheck.error),
    };
  }

  return {
    ok: true,
    mode: 'smart_text',
    data: finalCheck.data,
    warnings: ['已由自由文本自动拆解为结构化卡片，原文已完整保留至笔记'],
    extractedDurationMinutes,
  };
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
