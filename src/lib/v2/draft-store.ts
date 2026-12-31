import type { Pillar, ReadingInboxSourceType } from '@/types/compound';
import type { InterrogationPillar } from '@/lib/prompts';
import { OUTPUT_SOURCES, type AnalyzeResult, type OutputSource } from './output';
import type { InterrogatorMessage } from './v22';

// ============================================================================
// CompoundOS v2.5 (A1) — 统一本地草稿存储纯函数模块
// 零 React / DOM 全局依赖；存储通过 StorageLike 参数注入，所有读写内部 try/catch。
// ============================================================================

export const DRAFT_STORE_VERSION = 2;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface DraftEnvelope<T> {
  v: number;
  updatedAt: number;
  data: T;
}

export const DRAFT_KEY_OUTPUT = 'compoundos_v2_draft';
export const DRAFT_KEY_AI_SESSION = 'compoundos_v2_ai_session_v1';
export const DRAFT_KEY_SHARE_PENDING = 'compoundos_v2_share_pending_v1';
export const DRAFT_KEY_INTERROGATOR = 'compoundos_v2_interrogator_v1';
export const DRAFT_KEY_PASTE_JSON = 'compoundos_v2_paste_json_v1';
export const DRAFT_KEY_READING_INBOX = 'compoundos_v2_reading_inbox_v1';

export type ParseDraftResult<T> =
  | { ok: true; updatedAt: number | null; legacy: boolean; data: T }
  | { ok: false; reason: 'empty' | 'invalid' | 'version' | 'shape' };

export interface OutputDraft {
  text: string;
  source: OutputSource;
  ref: string;
}

export interface AiSessionDraft {
  rawInput: string;
  aiQuestion: string | null;
  userReply: string;
  linkedTimerContext: { pillar: Pillar; minutes: number } | null;
  updatedAt: number;
  source: OutputSource;
  ref: string;
  minutes: number;
  deepMode: boolean;
  analysis: AnalyzeResult | null;
  card: AnalyzeResult['card'] | null;
  followDone: { question: string; answer?: string } | null;
  followAnswer: string;
}

export interface ShareIntentDraft {
  raw: string;
  source: OutputSource | null;
  updatedAt: number;
}

export interface PasteJsonDraft {
  rawText: string;
  durationInput: string;
  durationEdited: boolean;
}

export interface ReadingInboxDraft {
  sourceType: ReadingInboxSourceType;
  sourceTitle: string;
  content: string;
}

export interface InterrogatorPillarDraft {
  messages: InterrogatorMessage[];
  draft: string;
  updatedAt?: number;
}

export type InterrogatorDraftMap = Partial<Record<InterrogationPillar, InterrogatorPillarDraft>>;

const VALID_PILLARS: readonly Pillar[] = ['english', 'coding', 'reading', 'thinking', 'fitness'];
const VALID_INBOX_SOURCES: readonly ReadingInboxSourceType[] = ['book', 'tweet', 'idea'];
const VALID_INTERROGATOR_PILLARS: readonly InterrogationPillar[] = [
  'reading',
  'coding',
  'english',
  'thinking',
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isOutputSource(value: unknown): value is OutputSource {
  return typeof value === 'string' && (OUTPUT_SOURCES as readonly string[]).includes(value);
}

function isPillar(value: unknown): value is Pillar {
  return typeof value === 'string' && (VALID_PILLARS as readonly string[]).includes(value);
}

function isReadingInboxSourceType(value: unknown): value is ReadingInboxSourceType {
  return typeof value === 'string' && (VALID_INBOX_SOURCES as readonly string[]).includes(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function serializeDraft<T>(data: T, now = Date.now()): string {
  const safeNow = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  const envelope: DraftEnvelope<T> = {
    v: DRAFT_STORE_VERSION,
    updatedAt: safeNow,
    data,
  };
  return JSON.stringify(envelope);
}

export function parseDraft<T>(
  raw: string | null,
  opts?: { version?: number; validate?: (data: unknown) => boolean },
): ParseDraftResult<T> {
  if (raw === null || raw === undefined || raw.trim() === '') {
    return { ok: false, reason: 'empty' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (!isRecord(parsed)) {
    return { ok: false, reason: 'invalid' };
  }

  let legacy = false;
  let updatedAt: number | null = null;
  let candidate: unknown;

  if (!('v' in parsed)) {
    legacy = true;
    updatedAt = null;
    candidate = parsed;
  } else {
    const expectedVersion = opts?.version ?? DRAFT_STORE_VERSION;
    if (typeof parsed.v !== 'number' || !Number.isFinite(parsed.v) || parsed.v !== expectedVersion) {
      return { ok: false, reason: 'version' };
    }
    if (!('data' in parsed)) {
      return { ok: false, reason: 'invalid' };
    }
    updatedAt =
      typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt)
        ? parsed.updatedAt
        : null;
    candidate = parsed.data;
  }

  if (opts?.validate) {
    try {
      if (!opts.validate(candidate)) {
        return { ok: false, reason: 'shape' };
      }
    } catch {
      return { ok: false, reason: 'shape' };
    }
  }

  return { ok: true, updatedAt, legacy, data: candidate as T };
}

export function readDraft<T>(
  storage: StorageLike | null | undefined,
  key: string,
  opts?: { version?: number; validate?: (data: unknown) => boolean },
): ParseDraftResult<T> {
  if (!storage) return { ok: false, reason: 'empty' };
  try {
    const raw = storage.getItem(key);
    return parseDraft<T>(raw, opts);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}

export function writeDraft<T>(
  storage: StorageLike | null | undefined,
  key: string,
  data: T,
  now = Date.now(),
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, serializeDraft(data, now));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(storage: StorageLike | null | undefined, key: string): void {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

/**
 * 将草稿写入时间戳格式化为中文相对时间：
 * <60s / 空 / 非法 / 负数 → 刚刚；<60min → X 分钟前；<24h → X 小时前；否则 X 天前（向下取整）。
 */
export function formatDraftAge(updatedAt: number | null | undefined, now = Date.now()): string {
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt) || updatedAt <= 0) {
    return '刚刚';
  }
  const safeNow = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  const diffMs = safeNow - updatedAt;
  if (!Number.isFinite(diffMs) || diffMs < 60_000) {
    return '刚刚';
  }
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) {
    return `${mins} 分钟前`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    return `${hours} 小时前`;
  }
  const days = Math.floor(hours / 24);
  return `${days} 天前`;
}

export function guessSourceFromShareText(text: string): OutputSource | null {
  if (/x\.com|twitter\.com/i.test(text)) return 'x';
  if (/gemini\.google/i.test(text)) return 'gemini';
  if (/github\.com|stackoverflow/i.test(text)) return 'coding';
  return null;
}

export function captureShareIntent(search: string, now = Date.now()): ShareIntentDraft | null {
  if (typeof search !== 'string' || !search.trim()) return null;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return null;
  }
  const parts = [params.get('share_title'), params.get('share_text'), params.get('share_url')]
    .map((v) => v?.trim() ?? '')
    .filter(Boolean);
  if (parts.length === 0) return null;
  const raw = parts.join('\n');
  const safeNow = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  return {
    raw,
    source: guessSourceFromShareText(raw),
    updatedAt: safeNow,
  };
}

export function normalizeShareIntentDraft(data: unknown): ShareIntentDraft | null {
  if (!isRecord(data)) return null;
  const raw = typeof data.raw === 'string' ? data.raw.trim() : '';
  if (!raw) return null;
  const source = isOutputSource(data.source) ? data.source : guessSourceFromShareText(raw);
  const updatedAt =
    typeof data.updatedAt === 'number' && Number.isFinite(data.updatedAt) ? data.updatedAt : Date.now();
  return { raw, source, updatedAt };
}

export function normalizeOutputDraft(data: unknown): OutputDraft | null {
  if (!isRecord(data)) return null;
  const text = typeof data.text === 'string' ? data.text : '';
  const ref = typeof data.ref === 'string' ? data.ref : '';
  if (!text.trim() && !ref.trim()) return null;
  const source: OutputSource = isOutputSource(data.source) ? data.source : 'gemini';
  return { text, source, ref };
}

function isCardShape(value: unknown): value is AnalyzeResult['card'] {
  if (!isRecord(value)) return false;
  return (
    typeof value.title === 'string' &&
    value.title.trim().length > 0 &&
    typeof value.core === 'string' &&
    value.core.trim().length > 0 &&
    typeof value.correction === 'string' &&
    typeof value.review_question === 'string' &&
    value.review_question.trim().length > 0 &&
    isStringArray(value.tags)
  );
}

function isAnalysisShape(value: unknown): value is AnalyzeResult {
  if (!isRecord(value)) return false;
  if (!isRecord(value.verdict)) return false;
  if (!isStringArray(value.verdict.right) || !isStringArray(value.verdict.gaps)) return false;
  if (value.followup !== undefined && value.followup !== null && typeof value.followup !== 'string') {
    return false;
  }
  return isCardShape(value.card);
}

export function isAiSessionDraft(data: unknown): data is AiSessionDraft {
  if (!isRecord(data)) return false;
  if (typeof data.rawInput !== 'string' || data.rawInput.trim().length === 0) return false;
  if (typeof data.updatedAt !== 'number' || !Number.isFinite(data.updatedAt)) return false;
  if (data.aiQuestion !== null && typeof data.aiQuestion !== 'string') return false;
  if (typeof data.userReply !== 'string') return false;

  if (data.linkedTimerContext !== null) {
    if (!isRecord(data.linkedTimerContext)) return false;
    if (!isPillar(data.linkedTimerContext.pillar)) return false;
    if (
      typeof data.linkedTimerContext.minutes !== 'number' ||
      !Number.isFinite(data.linkedTimerContext.minutes) ||
      data.linkedTimerContext.minutes < 0
    ) {
      return false;
    }
  }

  if (!isOutputSource(data.source)) return false;
  if (typeof data.ref !== 'string') return false;
  if (typeof data.minutes !== 'number' || !Number.isFinite(data.minutes) || data.minutes < 0) {
    return false;
  }
  if (typeof data.deepMode !== 'boolean') return false;
  if (typeof data.followAnswer !== 'string') return false;

  if (data.analysis !== null && !isRecord(data.analysis)) return false;
  if (data.card !== null && !isRecord(data.card)) return false;

  if (data.followDone !== null) {
    if (!isRecord(data.followDone)) return false;
    if (typeof data.followDone.question !== 'string') return false;
    if (data.followDone.answer !== undefined && typeof data.followDone.answer !== 'string') {
      return false;
    }
  }

  return true;
}

export function hasCompleteAiSessionAnalysis(
  draft: AiSessionDraft,
): draft is AiSessionDraft & { analysis: AnalyzeResult; card: AnalyzeResult['card'] } {
  return isAnalysisShape(draft.analysis) && isCardShape(draft.card);
}

export function normalizePasteJsonDraft(data: unknown): PasteJsonDraft | null {
  if (!isRecord(data)) return null;
  const rawText = typeof data.rawText === 'string' ? data.rawText : '';
  if (!rawText.trim()) return null;
  const durationInput = typeof data.durationInput === 'string' ? data.durationInput : '';
  const durationEdited = data.durationEdited === true;
  return { rawText, durationInput, durationEdited };
}

export function normalizeReadingInboxDraft(data: unknown): ReadingInboxDraft | null {
  if (!isRecord(data)) return null;
  const content = typeof data.content === 'string' ? data.content : '';
  if (!content.trim()) return null;
  const sourceType: ReadingInboxSourceType = isReadingInboxSourceType(data.sourceType)
    ? data.sourceType
    : 'book';
  const sourceTitle = typeof data.sourceTitle === 'string' ? data.sourceTitle : '';
  return { sourceType, sourceTitle, content };
}

function normalizeInterrogatorMessages(raw: unknown): InterrogatorMessage[] {
  if (!Array.isArray(raw)) return [];
  const out: InterrogatorMessage[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (item.role !== 'user' && item.role !== 'assistant') continue;
    if (typeof item.content !== 'string' || !item.content.trim()) continue;
    out.push({ role: item.role, content: item.content });
  }
  return out;
}

export function normalizeInterrogatorDraftMap(data: unknown): InterrogatorDraftMap | null {
  if (!isRecord(data)) return null;
  const out: InterrogatorDraftMap = {};
  let hasAny = false;
  for (const pillar of VALID_INTERROGATOR_PILLARS) {
    const rawEntry = data[pillar];
    if (!isRecord(rawEntry)) continue;
    const entryObj = 'v' in rawEntry && isRecord(rawEntry.data) ? rawEntry.data : rawEntry;
    const messages = normalizeInterrogatorMessages(entryObj.messages);
    const draft = typeof entryObj.draft === 'string' ? entryObj.draft : '';
    const updatedAt =
      typeof rawEntry.updatedAt === 'number' && Number.isFinite(rawEntry.updatedAt)
        ? rawEntry.updatedAt
        : typeof entryObj.updatedAt === 'number' && Number.isFinite(entryObj.updatedAt)
          ? entryObj.updatedAt
          : undefined;
    if (messages.length > 0 || draft.trim().length > 0) {
      out[pillar] = updatedAt !== undefined ? { messages, draft, updatedAt } : { messages, draft };
      hasAny = true;
    }
  }
  return hasAny ? out : null;
}
