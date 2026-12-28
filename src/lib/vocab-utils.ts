import {
  VOCAB_DECK_KEYS,
  type VocabCard,
  type VocabDeckKey,
  type VocabDeckStats,
} from '@/types/compound';
import { parseLabVocabJsonOrMarkdown } from '@/lib/english-lab';

// ============================================================================
// 1. Constants & Deck Metadata
// ============================================================================

/** 轻量 SRS 遗忘间隔阶梯（天）：stage 0 -> 1天, 1 -> 3天, 2 -> 7天, 3 -> 14天, 4+ -> 30天 */
export const SRS_INTERVAL_DAYS = [1, 3, 7, 14, 30] as const;

/** 达到 D+30 肌肉记忆阶段（stage >= 4）视为已掌握 */
export const MASTERED_STAGE_THRESHOLD = 4;

export type VocabReviewRating = 'know' | 'fuzzy' | 'forgot';

export interface VocabDeckMeta {
  key: VocabDeckKey;
  name: string;
  fullName: string;
  badge: string;
  description: string;
  sampleLines: string;
  accentText: string;
  accentBg: string;
  accentBorder: string;
  barColor: string;
  dotColor: string;
  activeRing: string;
}

export const VOCAB_DECK_ORDER: readonly VocabDeckKey[] = VOCAB_DECK_KEYS;

export const VOCAB_DECK_META: Record<VocabDeckKey, VocabDeckMeta> = {
  cet4: {
    key: 'cet4',
    name: '四级错词库',
    fullName: '四级核心/错词库',
    badge: 'CET-4',
    description: '四级高频错词与真题核心表达',
    sampleLines: [
      'ubiquitous /juːˈbɪk.wɪ.təs/ - adj. 无处不在的 | Smartphones have become ubiquitous in daily life.',
      'inevitable, adj. 不可避免的, Some delays are inevitable during peak season.',
      'compromise - v./n. 妥协，折中',
    ].join('\n'),
    accentText: 'text-amber-ink',
    accentBg: 'bg-amber-accent/15',
    accentBorder: 'border-amber-accent/35',
    barColor: 'bg-gradient-to-r from-[#f3a112] to-[#ffc854]',
    dotColor: 'bg-amber-accent',
    activeRing: 'ring-amber-accent/45',
  },
  coding: {
    key: 'coding',
    name: '编程专业词库',
    fullName: '编程专业词库',
    badge: 'CODING',
    description: '源码、RFC、文档与技术沟通高频词',
    sampleLines: [
      'idempotent /ˌaɪ.dɛmˈpoʊ.tənt/ - adj. 幂等的 | Payment retry APIs must be idempotent.',
      'deprecate, v. 弃用，不推荐使用, This endpoint will be deprecated in v3.',
      'bottleneck - n. 性能瓶颈',
    ].join('\n'),
    accentText: 'text-sky-ink',
    accentBg: 'bg-sky-accent/15',
    accentBorder: 'border-sky-accent/35',
    barColor: 'bg-gradient-to-r from-[#328be6] to-[#6ec0ff]',
    dotColor: 'bg-sky-accent',
    activeRing: 'ring-sky-accent/45',
  },
  tweet: {
    key: 'tweet',
    name: '推文表达库',
    fullName: '推文与地道表达库',
    badge: 'TWEET',
    description: 'X 推文短句、习语与母语地道替换',
    sampleLines: [
      'ship fast - 快速上线迭代 | Great small teams ship fast and learn from real users.',
      'skin in the game, 利益绑定/亲身入局, Always listen to builders with skin in the game.',
      'low-hanging fruit - 容易摘到的果子（低成本高回报项）',
    ].join('\n'),
    accentText: 'text-coral-ink',
    accentBg: 'bg-coral-accent/16',
    accentBorder: 'border-coral-accent/35',
    barColor: 'bg-gradient-to-r from-[#e84850] to-[#ff9966]',
    dotColor: 'bg-coral-accent',
    activeRing: 'ring-coral-accent/45',
  },
  daily: {
    key: 'daily',
    name: '日常高频库',
    fullName: '日常高频词库',
    badge: 'DAILY',
    description: '口语交流、播客与日常泛读高频词',
    sampleLines: [
      'resilient /rɪˈzɪl.jənt/ - adj. 有韧性的 | Daily habits make your mindset more resilient.',
      'figure out, 弄明白，想出办法, Give me ten minutes to figure out the schedule.',
      'straightforward - adj. 直截了当的，简单明了的',
    ].join('\n'),
    accentText: 'text-mint-ink',
    accentBg: 'bg-mint-accent/15',
    accentBorder: 'border-mint-accent/35',
    barColor: 'bg-gradient-to-r from-[#1eb88f] to-[#5de7c0]',
    dotColor: 'bg-mint-accent',
    activeRing: 'ring-mint-accent/45',
  },
};

export function isVocabDeckKey(value: string): value is VocabDeckKey {
  return (VOCAB_DECK_KEYS as readonly string[]).includes(value);
}

// ============================================================================
// 2. Shared API Response Types (Aligned with src/types/compound.ts)
// ============================================================================

export type VocabStageBucketId = 0 | 1 | 2 | 3 | 4;
export type VocabStageCounts = Record<VocabStageBucketId, number>;

export interface VocabDeckSummary extends VocabDeckStats {
  key: VocabDeckKey;
  name: string;
  full_name: string;
  badge: string;
  description: string;
  mastered: number;
  learning: number;
  mastery_percent: number;
}

export interface GetVocabDecksResponse {
  ok: true;
  today: string;
  decks: VocabDeckSummary[];
  deck_stats: Record<VocabDeckKey, VocabDeckStats & { mastered: number; learning: number }>;
  /** 全量词库精确 5 阶分布计数（不受 limit 截断影响） */
  stage_counts?: VocabStageCounts;
  /** 全量词库各阶段今日到期计数（不受 limit 截断影响） */
  stage_due_counts?: VocabStageCounts;
  /** 当前 cards 列表是否因 limit 发生截断 */
  cards_truncated?: boolean;
  cards: VocabCard[];
  due_count: number;
  total_count: number;
  mastered_count: number;
  filtered_count: number;
  configured?: boolean;
  warning?: string;
}

export function getVocabStageBucket(stage: number): VocabStageBucketId {
  if (!Number.isFinite(stage) || stage <= 0) return 0;
  if (stage >= 4) return 4;
  return Math.floor(stage) as VocabStageBucketId;
}

export function createEmptyStageCounts(): VocabStageCounts {
  return { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 };
}

/**
 * 基于全量 vocab_cards 精确聚合分池统计与 5 阶 SRS 分布（供服务端与前端共享，不受 limit 截断）。
 */
export function aggregateVocabDecksTelemetry(
  allCards: readonly VocabCard[],
  today: string,
): {
  decks: VocabDeckSummary[];
  deck_stats: Record<VocabDeckKey, VocabDeckStats & { mastered: number; learning: number }>;
  stage_counts: VocabStageCounts;
  stage_due_counts: VocabStageCounts;
  due_count: number;
  total_count: number;
  mastered_count: number;
} {
  const counters: Record<
    VocabDeckKey,
    { total: number; due: number; mastered: number; learning: number }
  > = {
    cet4: { total: 0, due: 0, mastered: 0, learning: 0 },
    coding: { total: 0, due: 0, mastered: 0, learning: 0 },
    tweet: { total: 0, due: 0, mastered: 0, learning: 0 },
    daily: { total: 0, due: 0, mastered: 0, learning: 0 },
  };
  const stage_counts = createEmptyStageCounts();
  const stage_due_counts = createEmptyStageCounts();

  let globalDue = 0;
  let globalMastered = 0;

  for (const card of allCards) {
    const stat = counters[card.deck];
    stat.total += 1;

    const bucket = getVocabStageBucket(card.stage);
    stage_counts[bucket] += 1;

    const isDue = !card.next_review_date || card.next_review_date <= today;
    if (isDue) {
      stat.due += 1;
      stage_due_counts[bucket] += 1;
      globalDue += 1;
    }

    if (card.stage >= MASTERED_STAGE_THRESHOLD) {
      stat.mastered += 1;
      globalMastered += 1;
    } else if (card.stage > 0) {
      stat.learning += 1;
    }
  }

  const decks: VocabDeckSummary[] = VOCAB_DECK_ORDER.map((key) => {
    const meta = VOCAB_DECK_META[key];
    const c = counters[key];
    const masteryPercent =
      c.total > 0 ? Math.round((c.mastered / c.total) * 100) : 0;
    return {
      key,
      name: meta.name,
      full_name: meta.fullName,
      badge: meta.badge,
      description: meta.description,
      total: c.total,
      due: c.due,
      mastered: c.mastered,
      learning: c.learning,
      mastery_percent: masteryPercent,
    };
  });

  return {
    decks,
    deck_stats: counters,
    stage_counts,
    stage_due_counts,
    due_count: globalDue,
    total_count: allCards.length,
    mastered_count: globalMastered,
  };
}

/**
 * 复习单张词卡后的增量乐观更新：基于 prevCard -> updatedCard 差量更新全量聚合计数，
 * 避免在词库 >1000 词截断态下用 `prev.cards.length` 覆写 `total_count` 或归零 S4+ 计数。
 */
export function applyReviewedCardToDecksResponse(
  prev: GetVocabDecksResponse,
  updatedCard: VocabCard,
): GetVocabDecksResponse {
  const prevCard = prev.cards.find((c) => c.id === updatedCard.id);
  const nextCards = prevCard
    ? prev.cards.map((c) => (c.id === updatedCard.id ? updatedCard : c))
    : prev.cards;

  // 若未截断，直接重算绝对精确；若已截断（total_count > prev.cards.length），按差量更新保留全量计数
  if (!prev.cards_truncated && prev.total_count <= prev.cards.length) {
    const agg = aggregateVocabDecksTelemetry(nextCards, prev.today);
    return {
      ...prev,
      ...agg,
      cards: nextCards,
      filtered_count: nextCards.length,
    };
  }

  if (!prevCard) {
    return { ...prev, cards: nextCards };
  }

  const wasDue = !prevCard.next_review_date || prevCard.next_review_date <= prev.today;
  const isDue = !updatedCard.next_review_date || updatedCard.next_review_date <= prev.today;
  const dueDelta = (isDue ? 1 : 0) - (wasDue ? 1 : 0);

  const wasMastered = prevCard.stage >= MASTERED_STAGE_THRESHOLD;
  const isMastered = updatedCard.stage >= MASTERED_STAGE_THRESHOLD;
  const masteredDelta = (isMastered ? 1 : 0) - (wasMastered ? 1 : 0);

  const wasLearning = !wasMastered && prevCard.stage > 0;
  const isLearning = !isMastered && updatedCard.stage > 0;
  const learningDelta = (isLearning ? 1 : 0) - (wasLearning ? 1 : 0);

  const prevBucket = getVocabStageBucket(prevCard.stage);
  const nextBucket = getVocabStageBucket(updatedCard.stage);

  const nextDeckStats: GetVocabDecksResponse['deck_stats'] = {
    cet4: { ...prev.deck_stats.cet4 },
    coding: { ...prev.deck_stats.coding },
    tweet: { ...prev.deck_stats.tweet },
    daily: { ...prev.deck_stats.daily },
  };
  const dStat = nextDeckStats[updatedCard.deck];
  dStat.due = Math.max(0, dStat.due + dueDelta);
  dStat.mastered = Math.max(0, dStat.mastered + masteredDelta);
  dStat.learning = Math.max(0, dStat.learning + learningDelta);

  const nextDecks = prev.decks.map((d) => {
    if (d.key !== updatedCard.deck) return d;
    return {
      ...d,
      due: dStat.due,
      mastered: dStat.mastered,
      learning: dStat.learning,
      mastery_percent:
        d.total > 0 ? Math.round((dStat.mastered / d.total) * 100) : 0,
    };
  });

  const nextStageCounts = prev.stage_counts
    ? { ...prev.stage_counts }
    : undefined;
  if (nextStageCounts && prevBucket !== nextBucket) {
    nextStageCounts[prevBucket] = Math.max(0, nextStageCounts[prevBucket] - 1);
    nextStageCounts[nextBucket] = nextStageCounts[nextBucket] + 1;
  }

  const nextStageDueCounts = prev.stage_due_counts
    ? { ...prev.stage_due_counts }
    : undefined;
  if (nextStageDueCounts) {
    if (wasDue) {
      nextStageDueCounts[prevBucket] = Math.max(0, nextStageDueCounts[prevBucket] - 1);
    }
    if (isDue) {
      nextStageDueCounts[nextBucket] = nextStageDueCounts[nextBucket] + 1;
    }
  }

  return {
    ...prev,
    decks: nextDecks,
    deck_stats: nextDeckStats,
    stage_counts: nextStageCounts,
    stage_due_counts: nextStageDueCounts,
    cards: nextCards,
    due_count: Math.max(0, prev.due_count + dueDelta),
    mastered_count: Math.max(0, prev.mastered_count + masteredDelta),
  };
}

export interface PatchVocabReviewResponse {
  ok: true;
  card: VocabCard;
  rating: VocabReviewRating;
  previous_stage: number;
  new_stage: number;
  interval_days: number;
  next_review_date: string;
  xp_earned: number;
  total_xp: number;
  level?: number;
  grand_slam_triggered?: boolean;
  shield_consumed?: boolean;
  shield_remaining?: number;
  level_up?: boolean;
  previous_level?: number;
}

export interface PostVocabReviewSessionResponse {
  ok: true;
  xp_earned: number;
  total_xp: number;
  level: number;
  grand_slam_triggered: boolean;
  shield_consumed?: boolean;
  shield_remaining?: number;
  level_up?: boolean;
  previous_level?: number;
}

// ============================================================================
// 3. Lightweight SRS Calculation
// ============================================================================

export function computeNextSrsStep(
  rating: VocabReviewRating,
  currentStage: number,
): { newStage: number; intervalDays: number } {
  const safeStage =
    Number.isFinite(currentStage) && currentStage >= 0
      ? Math.floor(currentStage)
      : 0;

  if (rating === 'forgot') {
    return { newStage: 0, intervalDays: SRS_INTERVAL_DAYS[0] };
  }

  if (rating === 'fuzzy') {
    return { newStage: safeStage, intervalDays: SRS_INTERVAL_DAYS[0] };
  }

  const newStage = safeStage + 1;
  const ladderIndex = Math.min(newStage, SRS_INTERVAL_DAYS.length - 1);
  const intervalDays = SRS_INTERVAL_DAYS[ladderIndex] ?? 30;
  return { newStage, intervalDays };
}

export function getVocabStageLabel(stage: number): string {
  if (stage <= 0) return '新词 · D+1';
  if (stage === 1) return '初识 · D+3';
  if (stage === 2) return '巩固 · D+7';
  if (stage === 3) return '沉淀 · D+14';
  return '已掌握 · D+30+';
}

// ============================================================================
// 4. Multi-Format Bulk Vocab Paste Parser (Client & Server Shared)
// ============================================================================

export interface ParsedVocabCardInput {
  word: string;
  phonetic: string | null;
  meaning: string | null;
  example: string | null;
}

function unquoteCell(cell: string): string {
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

/**
 * 标准 RFC 4180 CSV 状态机解析器：
 * 完整支持多行引号字段、双引号转义 `""`、逗号内嵌与 `\r\n`/`\n` 行尾，
 * 绝不因先按 `\n` 分行导致 Anki 导出 CSV（Front/Back 多行引号）碎裂。
 */
export function parseRfc4180Csv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const len = text.length;

  while (i < len) {
    const ch = text[i]!;

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
      i += 1;
      continue;
    }

    if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      row.push(field);
      field = '';
      if (row.some((c) => c.trim().length > 0)) {
        records.push(row);
      }
      row = [];
      if (ch === '\r' && text[i + 1] === '\n') {
        i += 2;
      } else {
        i += 1;
      }
      continue;
    }

    field += ch;
    i += 1;
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim().length > 0)) {
      records.push(row);
    }
  }

  return records;
}

function splitCsvRow(line: string): string[] {
  const cells: string[] = [];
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
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells.map(unquoteCell);
}

function looksLikePhonetic(value: string): boolean {
  const s = value.trim();
  if (s.length < 2 || s.length > 64) return false;
  return (
    (s.startsWith('/') && s.endsWith('/')) ||
    (s.startsWith('[') && s.endsWith(']'))
  );
}

function cleanWordPrefix(raw: string): string {
  return raw
    .replace(/^\s*(?:[-*•·]+|\d+[.)、])\s+/, '')
    .trim();
}

function isHeaderRow(first: string, second?: string | null): boolean {
  const f = first.trim().toLowerCase();
  const s = (second ?? '').trim().toLowerCase();
  const wordHeaders = new Set([
    'word',
    'words',
    'vocab',
    'vocabulary',
    'front',
    'term',
    '单词',
    '生词',
    '词汇',
  ]);
  const meaningHeaders = new Set([
    '',
    'meaning',
    'definition',
    'translation',
    'note',
    'notes',
    'back',
    'phonetic',
    'example',
    '释义',
    '中文',
    '音标',
    '例句',
    '备注',
  ]);
  return wordHeaders.has(f) && meaningHeaders.has(s);
}

function extractInlinePhonetic(wordAndPhonetic: string): {
  word: string;
  phonetic: string | null;
} {
  const trimmed = wordAndPhonetic.trim();
  const match = trimmed.match(/^(.+?)\s+(\/[^/]{1,60}\/|\[[^\]]{1,60}\])$/);
  if (match && match[1]?.trim()) {
    return {
      word: match[1].trim(),
      phonetic: match[2]?.trim() || null,
    };
  }
  return { word: trimmed, phonetic: null };
}

function isSingleBareEnglishWord(value: string): boolean {
  const trimmed = value.trim();
  return /^[A-Za-z][A-Za-z0-9'-]{0,30}$/.test(trimmed);
}

const POS_PREFIX_RE = /^(?:n|v|vt|vi|adj|adv|prep|conj|pron|interj|abbr|pl|aux)\.\s*/i;

function isBareEnglishWordOrPhrase(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 56) return false;
  if (POS_PREFIX_RE.test(trimmed)) return false;
  if (/[\u4e00-\u9fff]/.test(trimmed)) return false;
  if (/[.?!;,:：—–|]/.test(trimmed)) return false;
  if (!/^[A-Za-z][A-Za-z0-9\s'’-]{0,55}$/.test(trimmed)) return false;
  const wordCount = trimmed.split(/\s+/).filter(Boolean).length;
  return wordCount >= 1 && wordCount <= 5;
}

function unescapeAnkiFormulaGuard(value: string): string {
  // Reverse OWASP leading single-quote guard if exported by buildAnkiCsv
  return value.replace(/^'(?=[=+\-@\t])/, '');
}

function parseAnkiFrontBackRow(
  frontRaw: string,
  backRaw: string,
): {
  word: string;
  phonetic: string | null;
  meaning: string | null;
  example: string | null;
} | null {
  const front = unescapeAnkiFormulaGuard(frontRaw).replace(/\r\n/g, '\n').trim();
  if (!front) return null;

  const frontLines = front
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  let word = frontLines[0] ?? '';
  let phonetic: string | null = null;

  if (frontLines.length >= 2 && looksLikePhonetic(frontLines[1]!)) {
    phonetic = frontLines[1]!;
  } else {
    const inline = extractInlinePhonetic(word);
    word = inline.word;
    phonetic = inline.phonetic;
  }

  const back = unescapeAnkiFormulaGuard(backRaw).replace(/\r\n/g, '\n').trim();
  let meaning: string | null = null;
  let example: string | null = null;

  if (back) {
    const exampleMatch = back.match(/(?:^|\n)\s*(?:例句|Example)\s*[:：]\s*([\s\S]+)$/i);
    if (exampleMatch && exampleMatch.index !== undefined) {
      const before = back.slice(0, exampleMatch.index).trim();
      meaning = before || null;
      example = (exampleMatch[1] ?? '').trim() || null;
    } else {
      meaning = back;
    }
  }

  return { word, phonetic, meaning, example };
}

function looksLikeStructuredRfc4180Csv(normalized: string): boolean {
  const records = parseRfc4180Csv(normalized);
  if (records.length === 0) return false;
  const first = records[0]!;
  // 1) Explicit Anki `Front,Back(,Tags)` header
  if (
    first.length >= 2 &&
    first[0]!.trim().toLowerCase() === 'front' &&
    first[1]!.trim().toLowerCase() === 'back'
  ) {
    return true;
  }
  // 2) Explicit CSV header row (`word,meaning,...`)
  if (first.length >= 2 && isHeaderRow(first[0] ?? '', first[1] ?? '')) {
    return true;
  }
  // 3) Contains genuine multi-line quoted CSV records (quoted field containing \n)
  const hasQuotedMultilineCell = records.some(
    (r) => r.length >= 2 && r.some((cell) => cell.includes('\n')),
  );
  return hasQuotedMultilineCell;
}

function parseSingleLineCoreWithoutPipe(
  corePart: string,
): {
  word: string;
  phonetic?: string | null;
  meaning?: string | null;
  matchedStructured: boolean;
} | null {
  // 1) `word /phonetic/ meaning` or `word [phonetic] - meaning`
  const phoneticInlineMatch = corePart.match(
    /^(.+?)\s+(\/[^/]{1,60}\/|\[[^\]]{1,60}\])\s*(?:(?:—|–|-|:|：)\s*)?(.*)$/,
  );
  if (phoneticInlineMatch && phoneticInlineMatch[1]?.trim()) {
    const rest = (phoneticInlineMatch[3] ?? '').trim();
    return {
      word: unquoteCell(phoneticInlineMatch[1]),
      phonetic: phoneticInlineMatch[2]?.trim() || null,
      meaning: rest || null,
      matchedStructured: true,
    };
  }

  // 2) `word - meaning` / `word — meaning` / `word – meaning` / `word: meaning` / `word：meaning`
  //    Allows commas/Chinese commas inside `meaning` (e.g. `mitigate - v. 缓解, 减轻`)!
  if (!corePart.startsWith('"')) {
    const dashOrColonMatch = corePart.match(
      /^([^,，—–:：\t]+?)\s*(?:—|–|\s-\s|:|：)\s*(.+)$/,
    );
    if (dashOrColonMatch && dashOrColonMatch[1]?.trim() && dashOrColonMatch[2]?.trim()) {
      return {
        word: unquoteCell(dashOrColonMatch[1]),
        meaning: unquoteCell(dashOrColonMatch[2]),
        matchedStructured: true,
      };
    }

    // 2b) Compact `word-中文释义` without spaces
    const compactCjkDashMatch = corePart.match(
      /^([A-Za-z][A-Za-z0-9\s'’./()-]{0,80}?)-([\u4e00-\u9fff].+)$/,
    );
    if (compactCjkDashMatch && compactCjkDashMatch[1]?.trim()) {
      return {
        word: compactCjkDashMatch[1].trim(),
        meaning: compactCjkDashMatch[2]?.trim() || null,
        matchedStructured: true,
      };
    }

    // 3) `word 中文释义` (e.g. `1. bolster 加强，支撑`) — checked BEFORE bare comma/CSV split!
    const spaceCjkMatch = corePart.match(
      /^([A-Za-z][A-Za-z0-9\s'’./()-]{0,80}?)\s+([\u4e00-\u9fff].+)$/,
    );
    if (
      spaceCjkMatch &&
      spaceCjkMatch[1]?.trim() &&
      !spaceCjkMatch[1].includes(',') &&
      !spaceCjkMatch[1].includes('，')
    ) {
      return {
        word: spaceCjkMatch[1].trim(),
        meaning: spaceCjkMatch[2]?.trim() || null,
        matchedStructured: true,
      };
    }
  }

  return null;
}

/**
 * 兼容解析多种常见词表格式：
 * 1. JSON 数组 / 包裹对象 / 单对象 JSON / Markdown 表格
 * 2. 标准 RFC 4180 CSV（完整支持自家导出 Anki `Front,Back,Tags` 多行引号无损回导与带表头 CSV）
 * 3. `word | meaning | example` / `word || meaning || example` 2~4 段竖线格式
 * 4. `word - meaning` / `word — meaning` / `word: meaning`（支持释义含中英文逗号及 `| example`）
 * 5. `word /phonetic/ meaning` 与 `1. bolster 加强，支撑`
 * 6. Tab 分隔、逗号 CSV 行、英文单词/短语列表（如 `take for granted, play it by ear`）与分号列表
 */
export function parseVocabCardsRawText(rawText: string): ParsedVocabCardInput[] {
  const labParsed = parseLabVocabJsonOrMarkdown(rawText);
  if (labParsed && labParsed.length > 0) {
    return labParsed;
  }

  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const result: ParsedVocabCardInput[] = [];
  const seen = new Set<string>();

  const pushCard = (input: {
    word: string;
    phonetic?: string | null;
    meaning?: string | null;
    example?: string | null;
  }) => {
    const cleanedWord = cleanWordPrefix(input.word).slice(0, 160);
    if (!cleanedWord) return;
    if (isHeaderRow(cleanedWord, input.meaning ?? input.phonetic ?? '')) return;

    const extracted =
      !input.phonetic ? extractInlinePhonetic(cleanedWord) : { word: cleanedWord, phonetic: input.phonetic };
    const finalWord = extracted.word.trim();
    if (!finalWord) return;

    const dedupeKey = finalWord.toLowerCase();
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);

    result.push({
      word: finalWord,
      phonetic: extracted.phonetic?.trim().slice(0, 120) || null,
      meaning: input.meaning?.trim().slice(0, 500) || null,
      example: input.example?.trim().slice(0, 600) || null,
    });
  };

  // 0) Full RFC 4180 CSV document (Anki `Front,Back,Tags`, headered CSV, or multi-line quoted CSV)
  if (looksLikeStructuredRfc4180Csv(normalized)) {
    const records = parseRfc4180Csv(normalized);
    if (records.length > 0) {
      const header = records[0]!;
      const h0 = (header[0] ?? '').trim().toLowerCase();
      const h1 = (header[1] ?? '').trim().toLowerCase();
      const isAnkiFrontBack = h0 === 'front' && h1 === 'back';

      if (isAnkiFrontBack) {
        for (let r = 1; r < records.length; r += 1) {
          const row = records[r]!;
          const parsedAnki = parseAnkiFrontBackRow(row[0] ?? '', row[1] ?? '');
          if (parsedAnki) {
            pushCard(parsedAnki);
          }
        }
        if (result.length > 0) return result;
      } else {
        const hasHeader = isHeaderRow(header[0] ?? '', header[1] ?? '');
        const startIdx = hasHeader ? 1 : 0;

        let wordCol = 0;
        let phoneticCol = -1;
        let meaningCol = 1;
        let exampleCol = 2;

        if (hasHeader) {
          const normH = header.map((c) => c.trim().toLowerCase());
          const foundWord = normH.findIndex((c) =>
            /^(word|words|vocab|vocabulary|front|term|单词|生词|词汇)$/.test(c),
          );
          const foundPhonetic = normH.findIndex((c) =>
            /^(phonetic|ipa|音标)$/.test(c),
          );
          const foundMeaning = normH.findIndex((c) =>
            /^(meaning|definition|translation|back|note|notes|释义|中文|备注)$/.test(c),
          );
          const foundExample = normH.findIndex((c) =>
            /^(example|sentence|context|例句)$/.test(c),
          );
          if (foundWord !== -1) wordCol = foundWord;
          phoneticCol = foundPhonetic;
          if (foundMeaning !== -1) meaningCol = foundMeaning;
          if (foundExample !== -1) exampleCol = foundExample;
        }

        for (let r = startIdx; r < records.length; r += 1) {
          const cols = records[r]!.map((c) => c.trim());
          if (cols.every((c) => !c)) continue;
          if (hasHeader) {
            pushCard({
              word: cols[wordCol] ?? '',
              phonetic: phoneticCol !== -1 ? cols[phoneticCol] || null : null,
              meaning: cols[meaningCol] || null,
              example: exampleCol !== -1 ? cols[exampleCol] || null : null,
            });
          } else if (cols.length >= 3 && looksLikePhonetic(cols[1] ?? '')) {
            pushCard({
              word: cols[0] ?? '',
              phonetic: cols[1] ?? null,
              meaning: cols[2] ?? null,
              example: cols.slice(3).join(', ').trim() || null,
            });
          } else if (
            cols.length >= 2 &&
            (cols[0]!.includes('\n') || /(?:^|\n)\s*(?:例句|Example)\s*[:：]/i.test(cols[1]!))
          ) {
            const parsedAnki = parseAnkiFrontBackRow(cols[0] ?? '', cols[1] ?? '');
            if (parsedAnki) pushCard(parsedAnki);
          } else {
            pushCard({
              word: cols[0] ?? '',
              meaning: cols[1] || null,
              example: cols.slice(2).join(', ').trim() || null,
            });
          }
        }
        if (result.length > 0) return result;
      }
    }
  }

  const lines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  for (const rawLine of lines) {
    const line = cleanWordPrefix(rawLine);
    if (!line) continue;

    // 1) Tab-separated (Excel / Notion / Anki / CET-4 exports)
    if (line.includes('\t')) {
      const cols = line.split('\t').map(unquoteCell);
      const word = cols[0] ?? '';
      if (cols.length >= 4 && looksLikePhonetic(cols[1] ?? '')) {
        pushCard({
          word,
          phonetic: cols[1],
          meaning: cols[2],
          example: cols.slice(3).join(' ').trim() || null,
        });
      } else if (cols.length === 3 && looksLikePhonetic(cols[1] ?? '')) {
        pushCard({
          word,
          phonetic: cols[1],
          meaning: cols[2],
        });
      } else {
        pushCard({
          word,
          meaning: cols[1] ?? null,
          example: cols.slice(2).join(' ').trim() || null,
        });
      }
      continue;
    }

    // 2) Pipe-delimited (`|` or `||`): supports 2, 3, or 4 segments
    //    e.g. `word | meaning | example`, `word || meaning || example`,
    //    `word /ipa/ - meaning | example`, `word | /ipa/ | meaning | example`
    let corePart = line;
    let pipeExample: string | null = null;
    if (line.includes('|')) {
      const segments = line
        .split(/\s*\|\|?\s*/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);

      if (segments.length >= 4 && looksLikePhonetic(segments[1] ?? '')) {
        pushCard({
          word: unquoteCell(segments[0]!),
          phonetic: segments[1]!,
          meaning: unquoteCell(segments[2]!),
          example: segments.slice(3).join(' | ').trim() || null,
        });
        continue;
      }

      if (segments.length >= 3) {
        if (looksLikePhonetic(segments[1] ?? '')) {
          pushCard({
            word: unquoteCell(segments[0]!),
            phonetic: segments[1]!,
            meaning: unquoteCell(segments[2]!),
            example: segments.slice(3).join(' | ').trim() || null,
          });
        } else {
          pushCard({
            word: unquoteCell(segments[0]!),
            meaning: unquoteCell(segments[1]!),
            example: segments.slice(2).join(' | ').trim() || null,
          });
        }
        continue;
      }

      if (segments.length === 2) {
        const leftParsed = parseSingleLineCoreWithoutPipe(segments[0]!);
        if (leftParsed) {
          pushCard({
            word: leftParsed.word,
            phonetic: leftParsed.phonetic,
            meaning: leftParsed.meaning,
            example: unquoteCell(segments[1]!),
          });
          continue;
        }
        const right = unquoteCell(segments[1]!);
        const rightLooksLikeSentence =
          !/[\u4e00-\u9fff]/.test(right) &&
          !POS_PREFIX_RE.test(right) &&
          /[.?!]$/.test(right) &&
          right.split(/\s+/).length >= 4;
        if (rightLooksLikeSentence) {
          corePart = segments[0]!;
          pipeExample = right;
        } else {
          pushCard({
            word: unquoteCell(segments[0]!),
            meaning: right,
          });
          continue;
        }
      }
    }

    // 3) Structured non-comma forms: inline phonetic, `word - meaning`, `word-中文`, `word 中文释义`
    const structured = parseSingleLineCoreWithoutPipe(corePart);
    if (structured) {
      pushCard({
        word: structured.word,
        phonetic: structured.phonetic,
        meaning: structured.meaning,
        example: pipeExample,
      });
      continue;
    }

    // 4) Comma / CSV row: `word, meaning, example` vs word/phrase list (`take for granted, play it by ear`)
    if (corePart.includes(',') || corePart.includes('，')) {
      const cells = splitCsvRow(corePart).filter((c) => c.length > 0);
      if (cells.length === 0) continue;

      if (isHeaderRow(cells[0] ?? '', cells[1] ?? '')) {
        continue;
      }

      const hasQuotes = corePart.includes('"');
      const allBareWords =
        !hasQuotes &&
        !pipeExample &&
        cells.length >= 2 &&
        cells.every(isSingleBareEnglishWord);

      const allBarePhrases =
        !hasQuotes &&
        !pipeExample &&
        cells.length >= 2 &&
        cells.every(isBareEnglishWordOrPhrase) &&
        (cells.length >= 3 ||
          cells.every((c) => c.trim().split(/\s+/).length >= 2));

      if (allBareWords || allBarePhrases) {
        for (const w of cells) {
          pushCard({ word: w });
        }
        continue;
      }

      if (cells.length >= 3 && looksLikePhonetic(cells[1] ?? '')) {
        pushCard({
          word: cells[0] ?? '',
          phonetic: cells[1] ?? null,
          meaning: cells[2] ?? null,
          example: pipeExample ?? (cells.slice(3).join(', ').trim() || null),
        });
      } else if (cells.length === 2 && looksLikePhonetic(cells[1] ?? '')) {
        pushCard({
          word: cells[0] ?? '',
          phonetic: cells[1] ?? null,
          meaning: null,
          example: pipeExample,
        });
      } else {
        pushCard({
          word: cells[0] ?? '',
          meaning: cells[1] ?? null,
          example: pipeExample ?? (cells.slice(2).join(', ').trim() || null),
        });
      }
      continue;
    }

    // 5) Semicolon-separated list
    if (corePart.includes(';') || corePart.includes('；')) {
      for (const part of corePart.split(/[;；]+/)) {
        const innerStructured = parseSingleLineCoreWithoutPipe(part.trim());
        if (innerStructured) {
          pushCard({
            word: innerStructured.word,
            phonetic: innerStructured.phonetic,
            meaning: innerStructured.meaning,
          });
        } else {
          pushCard({ word: unquoteCell(part) });
        }
      }
      continue;
    }

    // 6) Pure single word / phrase line
    pushCard({
      word: unquoteCell(corePart),
      example: pipeExample,
    });
  }

  return result;
}

// ============================================================================
// 5. Anki Standard CSV Builder (UTF-8 BOM + Front,Back,Tags)
// ============================================================================

function escapeCsvField(value: string): string {
  let normalized = value.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Prevent CSV/Excel formula injection (OWASP CSV Injection)
  if (/^[=+\-@\t]/.test(normalized)) {
    normalized = `'${normalized}`;
  }
  if (/[",\n]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

export function buildAnkiCsv(cards: readonly VocabCard[]): string {
  const rows: string[] = ['Front,Back,Tags'];

  for (const card of cards) {
    const frontParts = [card.word.trim()];
    if (card.phonetic?.trim()) {
      frontParts.push(card.phonetic.trim());
    }
    const front = frontParts.join('\n');

    const backParts: string[] = [];
    if (card.meaning?.trim()) {
      backParts.push(card.meaning.trim());
    }
    if (card.example?.trim()) {
      backParts.push(`例句: ${card.example.trim()}`);
    }
    const back = backParts.join('\n\n');

    const tags = [
      'compoundos',
      `deck_${card.deck}`,
      card.stage >= MASTERED_STAGE_THRESHOLD ? 'mastered' : `stage_${card.stage}`,
    ].join(' ');

    rows.push(
      [escapeCsvField(front), escapeCsvField(back), escapeCsvField(tags)].join(','),
    );
  }

  // UTF-8 BOM (\uFEFF) ensures seamless import into Anki and Excel on Windows/macOS
  return `\uFEFF${rows.join('\r\n')}\r\n`;
}
