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
  cards: VocabCard[];
  due_count: number;
  total_count: number;
  mastered_count: number;
  filtered_count: number;
  configured?: boolean;
  warning?: string;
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
}

export interface PostVocabReviewSessionResponse {
  ok: true;
  xp_earned: number;
  total_xp: number;
  level: number;
  grand_slam_triggered: boolean;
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

/**
 * 兼容解析多种常见词表格式：
 * 1. `word - meaning` / `word — meaning` / `word: meaning`（可带 `| example`）
 * 2. `word /phonetic/ meaning` 或 `word [phonetic] meaning`
 * 3. `word, meaning, example`（支持标准 CSV 引号转义，以及 `word, /phonetic/, meaning, example`）
 * 4. Tab 分隔（从 Anki / Excel / Notion / 四级网站表格直接复制）
 * 5. 纯单词列表（每行一个单词，或逗号/分号分隔纯词表）
 */
export function parseVocabCardsRawText(rawText: string): ParsedVocabCardInput[] {
  const labParsed = parseLabVocabJsonOrMarkdown(rawText);
  if (labParsed && labParsed.length > 0) {
    return labParsed;
  }

  const normalized = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  const lines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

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

    // Extract optional pipe example suffix: `... | Example sentence`
    let corePart = line;
    let pipeExample: string | null = null;
    const pipeMatch = line.match(/^(.+?)\s*\|\|?\s*(.+)$/);
    if (pipeMatch && pipeMatch[1]?.trim() && pipeMatch[2]?.trim()) {
      corePart = pipeMatch[1].trim();
      pipeExample = pipeMatch[2].trim();
    }

    // 2) `word /phonetic/ meaning` or `word [phonetic] - meaning`
    const phoneticInlineMatch = corePart.match(
      /^(.+?)\s+(\/[^/]{1,60}\/|\[[^\]]{1,60}\])\s*(?:(?:—|–|-|:|：)\s*)?(.*)$/,
    );
    if (phoneticInlineMatch && phoneticInlineMatch[1]?.trim()) {
      const rest = (phoneticInlineMatch[3] ?? '').trim();
      pushCard({
        word: unquoteCell(phoneticInlineMatch[1]),
        phonetic: phoneticInlineMatch[2]?.trim() || null,
        meaning: rest || null,
        example: pipeExample,
      });
      continue;
    }

    // 3) `word - meaning` / `word — meaning` / `word – meaning` / `word: meaning` / `word：meaning`
    const dashOrColonMatch = corePart.match(
      /^([^—–:：\t]+?)\s*(?:—|–|\s-\s|:|：)\s*(.+)$/,
    );
    if (
      dashOrColonMatch &&
      dashOrColonMatch[1]?.trim() &&
      dashOrColonMatch[2]?.trim() &&
      !corePart.includes(',')
    ) {
      pushCard({
        word: unquoteCell(dashOrColonMatch[1]),
        meaning: unquoteCell(dashOrColonMatch[2]),
        example: pipeExample,
      });
      continue;
    }

    // 3b) Compact `word-中文释义` without spaces
    const compactCjkDashMatch = corePart.match(
      /^([A-Za-z][A-Za-z0-9\s'’./()-]{0,80}?)-([\u4e00-\u9fff].+)$/,
    );
    if (compactCjkDashMatch && compactCjkDashMatch[1]?.trim()) {
      pushCard({
        word: compactCjkDashMatch[1].trim(),
        meaning: compactCjkDashMatch[2]?.trim() || null,
        example: pipeExample,
      });
      continue;
    }

    // 4) Comma / CSV row: `word, meaning, example` vs `word1, word2, word3`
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

      if (allBareWords) {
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
        const innerDash = part.match(/^(.+?)\s*(?:—|–|\s-\s|:|：)\s*(.+)$/);
        if (innerDash) {
          pushCard({
            word: unquoteCell(innerDash[1] ?? ''),
            meaning: unquoteCell(innerDash[2] ?? ''),
          });
        } else {
          pushCard({ word: unquoteCell(part) });
        }
      }
      continue;
    }

    // 6) Pure single word / phrase line (or `word 中文释义` space-separated with CJK)
    const spaceCjkMatch = corePart.match(
      /^([A-Za-z][A-Za-z0-9\s'’./()-]{0,80}?)\s+([\u4e00-\u9fff].+)$/,
    );
    if (spaceCjkMatch && spaceCjkMatch[1]?.trim()) {
      pushCard({
        word: spaceCjkMatch[1].trim(),
        meaning: spaceCjkMatch[2]?.trim() || null,
        example: pipeExample,
      });
      continue;
    }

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
