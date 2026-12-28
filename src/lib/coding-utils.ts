import type {
  BatchCodingImportItemResult,
  BatchCodingImportResponse,
  CheckoutPayload,
  CodingMilestone,
  CodingMilestonesSummary,
  DailyLogRecord,
  GetCodingMilestonesResponse,
  HistoricalCodingExtractItem,
  PatchCodingMilestoneResponse,
  SyncChannelResult,
} from '@/types/compound';

// ============================================================================
// 1. 编程栏目扩展数据结构（严格兼容并扩展 src/types/compound.ts 契约）
// ============================================================================

export interface CodingKnowledgeCard {
  id: string;
  log_date: string;
  title: string;
  loot_summary: string;
  takeaways: string[];
  action_scenario: string;
  review_question: string;
  tags: string[];
  full_notes: string;
  source_type: string;
  imported_from: string | null;
  xp_earned: number;
  notion_url: string | null;
  doc_ref: string | null;
  created_at: string;
}

export interface TagCountItem {
  tag: string;
  count: number;
}

export interface GetCodingRoadmapResponse extends GetCodingMilestonesResponse {
  knowledge_cards: CodingKnowledgeCard[];
  total_cards_count: number;
  available_tags: TagCountItem[];
  configured?: boolean;
  warning?: string | null;
}

export interface PatchCodingRoadmapResponse extends PatchCodingMilestoneResponse {
  is_first_completion?: boolean;
  is_backfill?: boolean;
}

export type HistoricalImportChannelKey =
  | 'supabase'
  | 'notion'
  | 'sheets'
  | 'docs'
  | 'roadmap';

export interface HistoricalImportChannelCounts {
  ok: number;
  skipped: number;
  error: number;
}

export type HistoricalImportChannelSummary = Record<
  HistoricalImportChannelKey,
  HistoricalImportChannelCounts
>;

export interface HistoricalImportItemResult extends BatchCodingImportItemResult {
  doc_ref?: string | null;
  milestone_id?: string | null;
  channels: Record<HistoricalImportChannelKey, SyncChannelResult>;
}

export interface HistoricalImportResponse extends BatchCodingImportResponse {
  importedCount: number;
  failedCount: number;
  roadmap_synced_count: number;
  grand_slam_triggered?: boolean;
  channel_summary: HistoricalImportChannelSummary;
  results: HistoricalImportItemResult[];
}

export interface NormalizedHistoricalCodingItem extends HistoricalCodingExtractItem {
  pillar: 'coding';
  warnings: string[];
}

// ============================================================================
// 2. 踩坑博物馆预设标签与检索逻辑
// ============================================================================

export const PITFALL_PRESET_TAGS = [
  '全部',
  '报错排查',
  'JSON',
  'Python',
  'n8n',
  '前端',
] as const;

const PRESET_TAG_PATTERNS: Record<string, RegExp> = {
  报错排查: /(报错|排查|踩坑|debug|bug|error|exception|崩溃|异常|故障|排雷|坑)/i,
  JSON: /(\bjson\b|序列化|反序列化|schema|zod|解析)/i,
  Python: /(\bpython\b|\bpy\b|pip|venv|fastapi|django|flask|pandas|pydantic)/i,
  n8n: /(\bn8n\b|webhook|workflow|自动化工作流)/i,
  前端: /(前端|frontend|react|next\.?js|typescript|\bts\b|tailwind|css|html|vue|dom|浏览器|组件|水合|hydration)/i,
};

function normalizeStringList(value: unknown, splitByComma = false): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === 'string' ? item.trim() : String(item ?? '').trim(),
      )
      .filter((item) => item.length > 0);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return [];
    const splitter = splitByComma ? /[\n,，、;；]+/ : /\n+/;
    return trimmed
      .split(splitter)
      .map((line) => line.replace(/^[-*•\d.)、\s]+/, '').trim())
      .filter((line) => line.length > 0);
  }
  return [];
}

function dedupeStrings(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
    }
  }
  return out;
}

function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

/**
 * 将 Supabase daily_logs（pillar='coding'）记录转换为踩坑博物馆知识卡片。
 * 若该条记录仅为无核心笔记的里程碑勾选流水，则返回 null 以保持踩坑博物馆高信噪比。
 */
export function extractDailyLogToCodingCard(
  log: DailyLogRecord,
): CodingKnowledgeCard | null {
  const raw =
    log.raw_payload && typeof log.raw_payload === 'object' && !Array.isArray(log.raw_payload)
      ? (log.raw_payload as Record<string, unknown>)
      : null;

  const sourceFlag = typeof raw?.source === 'string' ? raw.source : null;
  const rawKeyTakeaway =
    typeof raw?.key_takeaway === 'string' ? raw.key_takeaway.trim() : '';

  // 过滤纯「点亮里程碑」且未写复盘笔记的流水条目
  if (sourceFlag === 'coding_milestone' && !rawKeyTakeaway) {
    return null;
  }

  const takeawaysFromPayload = dedupeStrings(normalizeStringList(raw?.takeaways, false));
  const takeaways =
    takeawaysFromPayload.length > 0
      ? takeawaysFromPayload
      : rawKeyTakeaway
        ? normalizeStringList(rawKeyTakeaway, false)
        : [log.loot_summary];

  const tags = dedupeStrings(
    normalizeStringList(raw?.tags, true).map((t) => t.replace(/,/g, ' ').trim()),
  );

  const actionScenario =
    typeof raw?.action_scenario === 'string' && raw.action_scenario.trim()
      ? raw.action_scenario.trim()
      : '';

  const reviewQuestion =
    typeof raw?.review_question === 'string' && raw.review_question.trim()
      ? raw.review_question.trim()
      : '';

  const fullNotes =
    typeof raw?.full_notes === 'string' && raw.full_notes.trim()
      ? raw.full_notes.trim()
      : rawKeyTakeaway || log.loot_summary;

  const sourceType =
    typeof raw?.source_type === 'string' && raw.source_type.trim()
      ? raw.source_type.trim()
      : sourceFlag === 'coding_milestone'
        ? 'milestone'
        : 'coding';

  const importedFrom =
    typeof raw?.imported_from === 'string' && raw.imported_from.trim()
      ? raw.imported_from.trim()
      : null;

  return {
    id: log.id,
    log_date: log.log_date,
    title: log.title,
    loot_summary: log.loot_summary,
    takeaways,
    action_scenario: actionScenario,
    review_question: reviewQuestion,
    tags,
    full_notes: fullNotes,
    source_type: sourceType,
    imported_from: importedFrom,
    xp_earned: log.xp_earned,
    notion_url: log.notion_url,
    doc_ref: log.doc_ref,
    created_at: log.created_at,
  };
}

export function matchesPitfallTag(card: CodingKnowledgeCard, rawTag: string): boolean {
  const tag = rawTag.trim();
  if (!tag || tag === '全部' || tag.toLowerCase() === 'all') return true;

  const lower = tag.toLowerCase();
  if (card.tags.some((t) => t.toLowerCase() === lower || t.toLowerCase().includes(lower))) {
    return true;
  }

  const semanticPattern = PRESET_TAG_PATTERNS[tag];
  if (semanticPattern) {
    const searchable = [
      card.title,
      card.loot_summary,
      card.tags.join(' '),
      card.takeaways.join(' '),
      card.full_notes,
    ].join('\n');
    return semanticPattern.test(searchable);
  }

  return false;
}

export function matchesPitfallQuery(card: CodingKnowledgeCard, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;

  const terms = query.split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;

  const haystack = [
    card.title,
    card.loot_summary,
    card.takeaways.join('\n'),
    card.action_scenario,
    card.review_question,
    card.tags.join(' '),
    card.full_notes,
    card.log_date,
  ]
    .join('\n')
    .toLowerCase();

  return terms.every((term) => haystack.includes(term));
}

export function computeAvailableTags(cards: CodingKnowledgeCard[]): TagCountItem[] {
  const counts = new Map<string, { label: string; count: number }>();
  for (const card of cards) {
    const seenInCard = new Set<string>();
    for (const rawTag of card.tags) {
      const clean = rawTag.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seenInCard.has(key)) continue;
      seenInCard.add(key);

      const existing = counts.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(key, { label: clean, count: 1 });
      }
    }
  }

  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 24)
    .map((entry) => ({ tag: entry.label, count: entry.count }));
}

export function computeRoadmapSummary(
  milestones: readonly CodingMilestone[],
): CodingMilestonesSummary {
  const total = milestones.length;
  let done = 0;
  let in_progress = 0;
  let todo = 0;

  for (const item of milestones) {
    if (item.status === 'done') done += 1;
    else if (item.status === 'in_progress') in_progress += 1;
    else todo += 1;
  }

  const completion_percent = total > 0 ? Math.round((done / total) * 100) : 0;

  return {
    total,
    done,
    in_progress,
    todo,
    completion_percent,
  };
}

// ============================================================================
// 3. 历史课程批量 JSON 容错提取与标准化器（前后端共享）
// ============================================================================

function parseJsonLenient(
  slice: string,
): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(slice) };
  } catch (firstErr) {
    const cleaned = slice
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/^\uFEFF/, '')
      .trim();
    try {
      return { ok: true, value: JSON.parse(cleaned) };
    } catch {
      const message =
        firstErr instanceof Error ? firstErr.message : '未知 JSON 语法错误';
      return {
        ok: false,
        error: `JSON 语法解析失败，请检查引号或括号是否完整（${message}）。`,
      };
    }
  }
}

/**
 * 从粘贴文本中剥离 Markdown 围栏，容错提取 JSON 数组或单个 JSON 对象片段。
 * 支持：多个 ```json 块、纯数组 `[...]`、单条对象 `{...}`、包裹对象 `{ items: [...] }`。
 */
export function extractHistoricalCodingCandidates(
  rawText: string,
): { ok: true; candidates: unknown[] } | { ok: false; error: string } {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return { ok: false, error: '请先粘贴 AI 提取出的历史编程课程 JSON 文本。' };
  }

  const unwrapParsedValue = (value: unknown): unknown[] => {
    if (Array.isArray(value)) return value;
    if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>;
      for (const containerKey of ['items', 'lessons', 'cards', 'data', 'courses']) {
        if (Array.isArray(record[containerKey])) {
          return record[containerKey] as unknown[];
        }
      }
      return [value];
    }
    return [];
  };

  // 1) 若存在一个或多个 Markdown 代码围栏块，逐块提取并合并
  const fencedMatches = [
    ...cleaned.matchAll(/```(?:json|jsonc|javascript|js)?\s*([\s\S]*?)```/gi),
  ];
  if (fencedMatches.length > 0) {
    const collected: unknown[] = [];
    let lastError: string | null = null;

    for (const match of fencedMatches) {
      const inner = (match[1] ?? '').trim();
      if (!inner) continue;
      const sliced = sliceOuterJsonContainer(inner);
      if (!sliced) continue;
      const parsed = parseJsonLenient(sliced);
      if (parsed.ok) {
        collected.push(...unwrapParsedValue(parsed.value));
      } else {
        lastError = parsed.error;
      }
    }

    if (collected.length > 0) {
      return { ok: true, candidates: collected };
    }
    if (lastError) {
      return { ok: false, error: lastError };
    }
  }

  // 2) 剥离残缺围栏标记后，根据首个 `[` 与 `{` 的相对位置切片
  const stripped = cleaned
    .replace(/```[a-zA-Z]*\s*/g, '')
    .replace(/```/g, '')
    .trim();

  const outerSlice = sliceOuterJsonContainer(stripped);
  if (!outerSlice) {
    return {
      ok: false,
      error: '未检测到有效的 JSON 数组 `[...]` 或 JSON 对象 `{...}`，请确认已完整复制 AI 输出。',
    };
  }

  const parsed = parseJsonLenient(outerSlice);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }

  const candidates = unwrapParsedValue(parsed.value);
  if (candidates.length === 0) {
    return { ok: false, error: '解析结果为空数组，未找到任何课程知识点。' };
  }

  return { ok: true, candidates };
}

function sliceOuterJsonContainer(text: string): string | null {
  const firstArr = text.indexOf('[');
  const lastArr = text.lastIndexOf(']');
  const firstObj = text.indexOf('{');
  const lastObj = text.lastIndexOf('}');

  const hasValidArr = firstArr !== -1 && lastArr > firstArr;
  const hasValidObj = firstObj !== -1 && lastObj > firstObj;

  if (hasValidArr && hasValidObj) {
    // 若 `[` 出现在 `{` 之前且能成对闭合，优先按数组提取；否则按对象提取
    if (firstArr < firstObj) {
      return text.slice(firstArr, lastArr + 1);
    }
    return text.slice(firstObj, lastObj + 1);
  }
  if (hasValidArr) {
    return text.slice(firstArr, lastArr + 1);
  }
  if (hasValidObj) {
    return text.slice(firstObj, lastObj + 1);
  }
  return null;
}

export function normalizeHistoricalCodingItem(
  input: unknown,
  index = 0,
):
  | { ok: true; item: NormalizedHistoricalCodingItem }
  | { ok: false; label: string; error: string } {
  const fallbackLabel = `第 ${index + 1} 条记录`;
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      ok: false,
      label: fallbackLabel,
      error: '单条课程必须是 JSON 对象结构。',
    };
  }

  const raw = input as Record<string, unknown>;
  const warnings: string[] = [];

  const titleCandidate =
    typeof raw.lesson_title === 'string' && raw.lesson_title.trim()
      ? raw.lesson_title.trim()
      : typeof raw.title === 'string' && raw.title.trim()
        ? raw.title.trim()
        : '';

  if (!titleCandidate) {
    return {
      ok: false,
      label: fallbackLabel,
      error: '缺少课程标题字段 lesson_title（或 title）。',
    };
  }

  const rawLoot =
    typeof raw.loot_summary === 'string' ? raw.loot_summary.trim() : '';

  let takeaways = dedupeStrings(normalizeStringList(raw.takeaways, false));
  if (takeaways.length === 0) {
    takeaways = [rawLoot || titleCandidate];
    warnings.push('缺少 takeaways，已自动用摘要/标题补全');
  }

  const loot_summary = rawLoot || truncateText(takeaways[0] ?? titleCandidate, 80);

  const rawAction =
    typeof raw.action_scenario === 'string' ? raw.action_scenario.trim() : '';
  const action_scenario =
    rawAction || '下次遇到同类编码或排障场景时，先口述本节核心机制再动手实现。';
  if (!rawAction) {
    warnings.push('缺少 action_scenario，已补默认实战场景');
  }

  const rawQuestion =
    typeof raw.review_question === 'string' ? raw.review_question.trim() : '';
  const review_question =
    rawQuestion || `请不看笔记，口述「${titleCandidate}」的底层根因与常见踩坑边界？`;
  if (!rawQuestion) {
    warnings.push('缺少 review_question，已自动生成默认回忆考题');
  }

  let tags = dedupeStrings(
    normalizeStringList(raw.tags, true).map((t) => t.replace(/,/g, ' ').trim()),
  );
  if (tags.length === 0) {
    tags = ['编程', '历史补录'];
  }

  const rawNotes =
    typeof raw.full_notes === 'string' ? raw.full_notes.trim() : '';
  const full_notes =
    rawNotes ||
    [
      `## ${titleCandidate}`,
      '',
      '### 核心收获与踩坑结论',
      ...takeaways.map((t) => `- ${t}`),
      '',
      '### 实战迁移场景',
      action_scenario,
      '',
      '### 主动回忆自测题',
      review_question,
    ].join('\n');

  return {
    ok: true,
    item: {
      lesson_title: titleCandidate,
      pillar: 'coding',
      takeaways,
      action_scenario,
      review_question,
      loot_summary,
      tags,
      full_notes,
      warnings,
    },
  };
}

export interface ParsedHistoricalBatchPreview {
  ok: true;
  items: NormalizedHistoricalCodingItem[];
  invalidItems: Array<{ index: number; label: string; error: string }>;
}

export function parseHistoricalCodingText(
  rawText: string,
): ParsedHistoricalBatchPreview | { ok: false; error: string } {
  const extracted = extractHistoricalCodingCandidates(rawText);
  if (!extracted.ok) {
    return extracted;
  }

  const items: NormalizedHistoricalCodingItem[] = [];
  const invalidItems: Array<{ index: number; label: string; error: string }> = [];

  extracted.candidates.forEach((candidate, index) => {
    const normalized = normalizeHistoricalCodingItem(candidate, index);
    if (normalized.ok) {
      items.push(normalized.item);
    } else {
      invalidItems.push({
        index,
        label: normalized.label,
        error: normalized.error,
      });
    }
  });

  if (items.length === 0) {
    const firstErr = invalidItems[0]?.error ?? '未解析出有效的课程卡片。';
    return { ok: false, error: firstErr };
  }

  return {
    ok: true,
    items,
    invalidItems,
  };
}

export function toCodingCheckoutPayload(
  item: NormalizedHistoricalCodingItem,
): CheckoutPayload {
  return {
    title: item.lesson_title,
    pillar: 'coding',
    takeaways: item.takeaways,
    action_scenario: item.action_scenario,
    review_question: item.review_question,
    loot_summary: item.loot_summary,
    tags: item.tags,
    source_type: 'coding',
    full_notes: item.full_notes,
  };
}

// ============================================================================
// 4. 通用格式辅助
// ============================================================================

const MILESTONE_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Singapore',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function formatMilestoneDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
  return MILESTONE_DATE_FMT.format(dt);
}

export function normalizeHttpUrlOrNull(raw?: string | null): {
  ok: boolean;
  value: string | null;
} {
  if (raw === undefined || raw === null) {
    return { ok: true, value: null };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, value: null };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, value: null };
  }
}
