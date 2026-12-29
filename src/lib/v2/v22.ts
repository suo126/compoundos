import type {
  BookTocChapter,
  CheckoutPayload,
  CheckoutSourceType,
  Pillar,
  ReadingInboxSourceType,
  VocabCard,
  VocabDeckKey,
} from '@/types/compound';
import { parseCheckoutText } from '@/lib/parser';
import type { InterrogationPillar } from '@/lib/prompts';
import type { MentalModelCard } from '@/lib/reading-domain';
import { VOCAB_DECK_ORDER } from '@/lib/vocab-utils';
import { computeIsoWeekKey, isValidIsoWeekKey } from '@/lib/weekly-commitments';
import type { OutputSource } from './output';

// ============================================================================
// CompoundOS v2.2 — 纯函数集合（浏览器、Node 单测共用，零 React/Next 依赖）
// ============================================================================

export const LOCAL_COMMITMENTS_STORAGE_KEY = 'compoundos_weekly_commitments_local_v1';

export interface WeeklyCommitmentRecord {
  id: string;
  week_key: string;
  pillar: Pillar | null;
  trigger_if: string;
  action_then: string;
  completed: boolean;
  completed_at: string | null;
  created_at: string;
}

export const PILLAR_CN_LABELS: Record<Pillar, string> = {
  english: '英语',
  coding: '编程',
  reading: '阅读',
  thinking: '思考',
  fitness: '健身',
};

export const CHECKOUT_SOURCE_CN_LABELS: Record<CheckoutSourceType, string> = {
  english: '英语',
  coding: '编程',
  reading: '阅读',
  tweet: '推文',
  fitness: '健身',
  quick_loot: '速记',
  other: '其他',
};

// ----------------------------------------------------------------------------
// 1. 阅读 - 目录序列化
// ----------------------------------------------------------------------------

export function serializeBookTocChapters(chapters: readonly BookTocChapter[]): string {
  return chapters
    .map((ch) => {
      const pagePart =
        ch.startPage !== null
          ? ch.endPage !== null && ch.endPage !== ch.startPage
            ? ` p.${ch.startPage}-${ch.endPage}`
            : ` p.${ch.startPage}`
          : '';
      const kwPart = ch.keywords.length > 0 ? ` | ${ch.keywords.join('、')}` : '';
      return `${ch.chapter} ${ch.title}${pagePart}${kwPart}`;
    })
    .join('\n');
}

// ----------------------------------------------------------------------------
// 2. 阅读 - 灵感收件箱来源映射
// ----------------------------------------------------------------------------

export function mapInboxSourceToOutputSource(
  sourceType: ReadingInboxSourceType,
): OutputSource {
  switch (sourceType) {
    case 'book':
      return 'book';
    case 'tweet':
      return 'x';
    case 'idea':
    default:
      return 'other';
  }
}

// ----------------------------------------------------------------------------
// 3. 阅读 - 思维模型墙筛选与高频标签
// ----------------------------------------------------------------------------

export interface MentalModelFilterOptions {
  query?: string;
  pillar?: 'all' | 'reading' | 'thinking';
  tag?: string | null;
}

export function filterMentalModels(
  models: readonly MentalModelCard[],
  options: MentalModelFilterOptions = {},
): MentalModelCard[] {
  const pillar = options.pillar ?? 'all';
  const tag = options.tag?.trim().toLowerCase() ?? '';
  const terms = (options.query ?? '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  return models.filter((model) => {
    if (pillar !== 'all' && model.pillar !== pillar) return false;
    if (tag) {
      const hasTag = model.tags.some((t) => t.trim().toLowerCase() === tag);
      if (!hasTag) return false;
    }
    if (terms.length > 0) {
      const haystack = [
        model.title,
        model.essence,
        model.tags.join(' '),
        model.takeaways.join('\n'),
        model.action_scenario,
        model.counterexample ?? '',
        model.review_question,
      ]
        .join('\n')
        .toLowerCase();
      if (!terms.every((t) => haystack.includes(t))) return false;
    }
    return true;
  });
}

export function getTopModelTags(
  models: readonly MentalModelCard[],
  limit = 8,
): Array<{ tag: string; count: number }> {
  const counts = new Map<string, { tag: string; count: number }>();
  for (const model of models) {
    const seen = new Set<string>();
    for (const raw of model.tags) {
      const clean = raw.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      const prev = counts.get(key);
      if (prev) prev.count += 1;
      else counts.set(key, { tag: clean, count: 1 });
    }
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
    .slice(0, Math.max(0, limit));
}

// ----------------------------------------------------------------------------
// 4. 英语 - 多词库确定性抽词
// ----------------------------------------------------------------------------

function seededShuffle<T>(items: readonly T[], seed: number): T[] {
  const copy = [...items];
  if (copy.length <= 1) return copy;
  let state = ((seed | 0) * 1664525 + 1013904223) >>> 0;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    const j = state % (i + 1);
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return copy;
}

export interface SelectMultiDeckWordsOptions {
  decks: readonly VocabDeckKey[];
  count: number;
  dueOnly: boolean;
  today: string;
  seed?: number;
}

/**
 * 从多个选定词库按确定性种子轮询抽取 N 个词：
 * 优先抽取今日到期词；当 dueOnly=false 且数量不足时，从非到期词（按 stage 升序后洗牌）补足。
 */
export function selectMultiDeckWords(
  cards: readonly VocabCard[],
  options: SelectMultiDeckWordsOptions,
): VocabCard[] {
  const targetCount = Math.max(0, Math.floor(options.count));
  if (targetCount === 0 || cards.length === 0 || options.decks.length === 0) {
    return [];
  }

  const deckSet = new Set(options.decks);
  const activeDecks = VOCAB_DECK_ORDER.filter((d) => deckSet.has(d));
  if (activeDecks.length === 0) return [];

  const seed = options.seed ?? 0;
  const dueQueues = new Map<VocabDeckKey, VocabCard[]>();
  const restQueues = new Map<VocabDeckKey, VocabCard[]>();

  for (const dk of activeDecks) {
    const inDeck = cards.filter((c) => c.deck === dk);
    const due = inDeck.filter((c) => !c.next_review_date || c.next_review_date <= options.today);
    const rest = inDeck
      .filter((c) => c.next_review_date && c.next_review_date > options.today)
      .sort((a, b) => a.stage - b.stage || a.word.localeCompare(b.word));

    dueQueues.set(dk, seed === 0 ? due : seededShuffle(due, seed + dk.length));
    restQueues.set(dk, seed === 0 ? rest : seededShuffle(rest, seed + 17 + dk.length));
  }

  const picked: VocabCard[] = [];
  const pickedIds = new Set<string>();

  const drainRoundRobin = (queues: Map<VocabDeckKey, VocabCard[]>) => {
    let progressed = true;
    while (picked.length < targetCount && progressed) {
      progressed = false;
      for (const dk of activeDecks) {
        if (picked.length >= targetCount) break;
        const queue = queues.get(dk);
        if (!queue || queue.length === 0) continue;
        const next = queue.shift();
        if (next && !pickedIds.has(next.id)) {
          picked.push(next);
          pickedIds.add(next.id);
          progressed = true;
        }
      }
    }
  };

  drainRoundRobin(dueQueues);
  if (!options.dueOnly && picked.length < targetCount) {
    drainRoundRobin(restQueues);
  }

  return picked;
}

// ----------------------------------------------------------------------------
// 5. 编程 - 历史批量导入分块（每批最多 10 条）
// ----------------------------------------------------------------------------

export function chunkImportItems<T>(items: readonly T[], size = 10): T[][] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const safeSize = Number.isFinite(size) && size >= 1 ? Math.floor(size) : 10;
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

// ----------------------------------------------------------------------------
// 6. 通用 - 本周 If-Then 承诺本地存储与周键计算
// ----------------------------------------------------------------------------

const ALLOWED_PILLAR_SET = new Set<string>(['english', 'coding', 'reading', 'thinking', 'fitness']);

/** 根据 YYYY-Www 周键偏移 N 周，返回新的 ISO 周键 */
export function shiftIsoWeekKey(weekKey: string, deltaWeeks: number): string {
  if (!isValidIsoWeekKey(weekKey)) return weekKey;
  const [yearStr, weekStr] = weekKey.split('-W');
  const year = Number(yearStr);
  const week = Number(weekStr);
  if (!Number.isFinite(year) || !Number.isFinite(week)) return weekKey;

  // ISO week 1 always contains Jan 4; compute Monday of ISO week 1
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Dow = jan4.getUTCDay() || 7; // Mon=1..Sun=7
  const week1MonMs = jan4.getTime() - (jan4Dow - 1) * 86_400_000;
  const targetMon = new Date(week1MonMs + (week - 1 + deltaWeeks) * 7 * 86_400_000);
  return computeIsoWeekKey(targetMon.toISOString().slice(0, 10));
}

export function sanitizeLocalCommitmentsList(raw: unknown): WeeklyCommitmentRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: WeeklyCommitmentRecord[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
    const weekKey = typeof obj.week_key === 'string' && isValidIsoWeekKey(obj.week_key)
      ? obj.week_key.trim()
      : '';
    const triggerIf = typeof obj.trigger_if === 'string' ? obj.trigger_if.trim().slice(0, 200) : '';
    const actionThen = typeof obj.action_then === 'string' ? obj.action_then.trim().slice(0, 300) : '';
    if (!id || !weekKey || !triggerIf || !actionThen || seen.has(id)) continue;
    seen.add(id);
    const pillar: Pillar | null =
      typeof obj.pillar === 'string' && ALLOWED_PILLAR_SET.has(obj.pillar)
        ? (obj.pillar as Pillar)
        : null;
    const completed = obj.completed === true;
    out.push({
      id,
      week_key: weekKey,
      pillar,
      trigger_if: triggerIf,
      action_then: actionThen,
      completed,
      completed_at: completed && typeof obj.completed_at === 'string' ? obj.completed_at : null,
      created_at:
        typeof obj.created_at === 'string' && obj.created_at.trim()
          ? obj.created_at
          : new Date().toISOString(),
    });
    if (out.length >= 40) break;
  }
  return out;
}

export type LocalCommitmentAction =
  | { type: 'create'; item: WeeklyCommitmentRecord }
  | {
      type: 'update';
      id: string;
      patch: { completed?: boolean; trigger_if?: string; action_then?: string; week_key?: string };
      nowIso?: string;
    }
  | { type: 'delete'; id: string };

export function applyLocalCommitmentMutation(
  items: readonly WeeklyCommitmentRecord[],
  action: LocalCommitmentAction,
): WeeklyCommitmentRecord[] {
  if (action.type === 'create') {
    return [action.item, ...items.filter((i) => i.id !== action.item.id)].slice(0, 40);
  }
  if (action.type === 'delete') {
    return items.filter((i) => i.id !== action.id);
  }
  const nowIso = action.nowIso ?? new Date().toISOString();
  return items.map((item) => {
    if (item.id !== action.id) return item;
    const nextCompleted =
      action.patch.completed !== undefined ? action.patch.completed : item.completed;
    return {
      ...item,
      ...(action.patch.week_key !== undefined ? { week_key: action.patch.week_key } : {}),
      ...(action.patch.trigger_if !== undefined ? { trigger_if: action.patch.trigger_if } : {}),
      ...(action.patch.action_then !== undefined ? { action_then: action.patch.action_then } : {}),
      completed: nextCompleted,
      completed_at:
        action.patch.completed !== undefined
          ? nextCompleted
            ? nowIso
            : null
          : item.completed_at,
    };
  });
}

// ----------------------------------------------------------------------------
// 7. 通用 - 贴 JSON 结账预览与摘要
// ----------------------------------------------------------------------------

export interface CheckoutPayloadSummary {
  pillar: Pillar;
  pillarLabel: string;
  title: string;
  lootSummary: string;
  takeaways: string[];
  actionScenario: string;
  reviewQuestion: string;
  tags: string[];
  sourceType: CheckoutSourceType;
  sourceTypeLabel: string;
  sourceName: string | null;
  chapter: string | null;
  durationMinutes: number | null;
}

export function summarizeCheckoutPayload(
  payload: CheckoutPayload,
  extra?: {
    sourceName?: string | null;
    chapter?: string | null;
    durationMinutes?: number | null;
  },
): CheckoutPayloadSummary {
  const pillarLabel = PILLAR_CN_LABELS[payload.pillar] ?? '其他';
  const sourceTypeLabel = CHECKOUT_SOURCE_CN_LABELS[payload.source_type] ?? '其他';
  return {
    pillar: payload.pillar,
    pillarLabel,
    title: payload.title,
    lootSummary: payload.loot_summary,
    takeaways: payload.takeaways.filter(Boolean),
    actionScenario: payload.action_scenario,
    reviewQuestion: payload.review_question,
    tags: payload.tags.filter(Boolean).slice(0, 6),
    sourceType: payload.source_type,
    sourceTypeLabel,
    sourceName: extra?.sourceName?.trim() || null,
    chapter: extra?.chapter?.trim() || null,
    durationMinutes:
      typeof extra?.durationMinutes === 'number' && Number.isFinite(extra.durationMinutes)
        ? Math.max(1, Math.min(600, Math.round(extra.durationMinutes)))
        : null,
  };
}

export type CheckoutPreviewResult =
  | {
      ok: true;
      data: CheckoutPayload;
      summary: CheckoutPayloadSummary;
      warnings: string[];
      extractedDurationMinutes?: number;
      extractedChapter?: string;
      extractedSourceName?: string;
    }
  | { ok: false; error: string };

export function parseCheckoutPreview(rawText: string): CheckoutPreviewResult {
  const parsed = parseCheckoutText(rawText);
  if (!parsed.ok) {
    return { ok: false, error: parsed.error };
  }
  return {
    ok: true,
    data: parsed.data,
    summary: summarizeCheckoutPayload(parsed.data, {
      sourceName: parsed.extractedSourceName,
      chapter: parsed.extractedChapter,
      durationMinutes: parsed.extractedDurationMinutes,
    }),
    warnings: parsed.warnings,
    extractedDurationMinutes: parsed.extractedDurationMinutes,
    extractedChapter: parsed.extractedChapter,
    extractedSourceName: parsed.extractedSourceName,
  };
}

// ----------------------------------------------------------------------------
// 8. 通用 - 多轮 AI 拷问辅助与草稿生成
// ----------------------------------------------------------------------------

export interface InterrogatorMessage {
  role: 'user' | 'assistant';
  content: string;
}

export function mapOutputSourceToInterrogationPillar(
  source?: OutputSource | null,
): InterrogationPillar {
  switch (source) {
    case 'book':
      return 'reading';
    case 'coding':
      return 'coding';
    case 'english':
      return 'english';
    default:
      return 'thinking';
  }
}

export function mapInterrogationPillarToOutputSource(
  pillar: InterrogationPillar,
): OutputSource {
  switch (pillar) {
    case 'reading':
      return 'book';
    case 'coding':
      return 'coding';
    case 'english':
      return 'english';
    case 'thinking':
    default:
      return 'other';
  }
}

/**
 * 裁剪发送给 /api/ai/interrogate 的消息列表（服务端上限 24 条），
 * 从最早的成对轮次开始裁剪，并保证首条为 user（若存在 user 消息）。
 */
export function trimInterrogatorMessages(
  messages: readonly InterrogatorMessage[],
  maxCount = 24,
): InterrogatorMessage[] {
  const safeMax = Math.max(1, Math.floor(maxCount));
  const cleaned = messages
    .map((m) => ({ role: m.role, content: m.content.trim() }))
    .filter((m) => m.content.length > 0);
  if (cleaned.length <= safeMax) {
    const firstUser = cleaned.findIndex((m) => m.role === 'user');
    return firstUser > 0 ? cleaned.slice(firstUser) : cleaned;
  }

  let sliced = cleaned.slice(cleaned.length - safeMax);
  const firstUser = sliced.findIndex((m) => m.role === 'user');
  if (firstUser > 0) {
    sliced = sliced.slice(firstUser);
  }
  return sliced;
}

export interface InterrogatorDraftContext {
  pillar?: InterrogationPillar;
  topic?: string | null;
  source?: OutputSource | null;
  ref?: string | null;
}

export interface InterrogatorDraftResult {
  original: string;
  core: string;
  ref: string;
  source: OutputSource;
  text: string;
}

/**
 * 将多轮拷问对话提纯为可带入输出页的草稿（不强制入复习排程）。
 * 空对话安全返回空草稿，绝不抛错。
 */
export function buildInterrogatorDraft(
  messages: readonly InterrogatorMessage[],
  context?: InterrogatorDraftContext,
): InterrogatorDraftResult {
  const userTurns = messages
    .filter((m) => m.role === 'user' && m.content.trim().length > 0)
    .map((m) => m.content.trim());
  const assistantTurns = messages
    .filter((m) => m.role === 'assistant' && m.content.trim().length > 0)
    .map((m) => m.content.trim());

  const original = userTurns.join('\n\n');
  const lastAssistant = assistantTurns[assistantTurns.length - 1] ?? '';
  const core =
    Array.from(lastAssistant).length > 500
      ? `${Array.from(lastAssistant).slice(0, 499).join('')}…`
      : lastAssistant;

  const firstUserPreview = Array.from((userTurns[0] ?? '').replace(/\s+/g, ' ').trim())
    .slice(0, 24)
    .join('');

  const ref =
    context?.ref?.trim() ||
    context?.topic?.trim() ||
    firstUserPreview ||
    '';

  const source: OutputSource =
    context?.source ??
    mapInterrogationPillarToOutputSource(context?.pillar ?? 'thinking');

  const parts: string[] = [];
  if (original) parts.push(original);
  if (core) parts.push(`【AI 追问要点】\n${core}`);

  return {
    original,
    core,
    ref,
    source,
    text: parts.join('\n\n').slice(0, 4000),
  };
}
