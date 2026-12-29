import { z } from 'zod';
import type { DailyLogRecord, Pillar, VaultItem } from '@/types/compound';
import { extractVaultItem } from '@/lib/local-srs';

// ============================================================================
// CompoundOS v2 — 输出闭环（我 → AI → 知识库）纯逻辑
// 浏览器、Workers、Node 单测共用：不依赖 next/*，不读环境变量。
// 知识卡片复用 daily_logs 表：结构化内容放在 raw_payload（source = 'v2_output'），
// 排程复用 raw_payload._srs + FSRS（lib/local-srs.computeUpdatedSrsPayload），无需迁移。
// ============================================================================

export const OUTPUT_SOURCES = ['gemini', 'x', 'book', 'coding', 'english', 'other'] as const;
export type OutputSource = (typeof OUTPUT_SOURCES)[number];

export const OUTPUT_SOURCE_LABELS: Record<OutputSource, string> = {
  gemini: 'Gemini',
  x: 'X',
  book: '书',
  coding: '编程',
  english: '英语',
  other: '其他',
};

/** 来源 → 旧 5 支柱（daily_logs.pillar 有 CHECK 约束，只能落在这 5 个值） */
export function pillarForSource(source: OutputSource): Pillar {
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

/** 计时器分类（复用番茄钟 pillar） */
export const TIMER_KINDS = [
  { pillar: 'reading', label: '读书', source: 'book' },
  { pillar: 'english', label: '单词', source: 'english' },
  { pillar: 'coding', label: '编程', source: 'coding' },
] as const satisfies ReadonlyArray<{ pillar: Pillar; label: string; source: OutputSource }>;

export function timerLabelForPillar(pillar: Pillar): string {
  return TIMER_KINDS.find((k) => k.pillar === pillar)?.label ?? '专注';
}

export function sourceForTimerPillar(pillar: Pillar): OutputSource {
  return TIMER_KINDS.find((k) => k.pillar === pillar)?.source ?? 'other';
}

export const V2_OUTPUT_SOURCE_TAG = 'v2_output';

// ----------------------------------------------------------------------------
// 1. API 输入输出 Schema
// ----------------------------------------------------------------------------

const sourceSchema = z.enum(OUTPUT_SOURCES);

export const analyzeRequestSchema = z.object({
  text: z.string().trim().min(4, '多写几个字再提交').max(4000, '一次最多 4000 字'),
  source: sourceSchema,
  ref: z.string().trim().max(300).optional(),
  minutes: z.number().int().min(0).max(600).optional(),
  mode: z.enum(['fast', 'reasoning']).optional(),
  followup: z
    .object({
      question: z.string().trim().min(1).max(300),
      answer: z.string().trim().min(1).max(1500),
    })
    .optional(),
});
export type AnalyzeRequest = z.infer<typeof analyzeRequestSchema>;

const shortLine = z.string().trim().min(1).max(160);

export const analyzeOutputSchema = z.object({
  verdict: z.object({
    right: z.array(shortLine).max(3),
    gaps: z.array(shortLine).max(3),
  }),
  followup: z.string().trim().max(200).nullable().optional(),
  card: z.object({
    title: z.string().trim().min(1).max(40),
    core: z.string().trim().min(1).max(160),
    correction: z.string().trim().max(400),
    review_question: z.string().trim().min(1).max(200),
    tags: z.array(z.string().trim().min(1).max(16)).max(4),
  }),
});
export type AnalyzeResult = z.infer<typeof analyzeOutputSchema>;

export const recallRequestSchema = z.object({
  question: z.string().trim().min(1).max(300),
  core: z.string().trim().min(1).max(400),
  correction: z.string().trim().max(600).optional(),
  answer: z.string().trim().min(1).max(1500),
});
export type RecallRequest = z.infer<typeof recallRequestSchema>;

export const recallOutputSchema = z.object({
  comment: z.string().trim().min(1).max(140),
  suggested: z.enum(['remembered', 'hard', 'forgot']),
});
export type RecallResult = z.infer<typeof recallOutputSchema>;

const cardFieldsSchema = z.object({
  title: z.string().trim().min(1).max(60),
  core: z.string().trim().min(1).max(300),
  original: z.string().trim().min(1).max(4000),
  correction: z.string().trim().max(600).optional().default(''),
  review_question: z.string().trim().min(1).max(300),
  tags: z.array(z.string().trim().min(1).max(20)).max(6).optional().default([]),
  source: sourceSchema,
  ref: z.string().trim().max(300).optional(),
  minutes: z.number().int().min(0).max(600).optional(),
  minutes_from_timer: z.boolean().optional(),
  verdict: z
    .object({
      right: z.array(z.string().max(200)).max(3),
      gaps: z.array(z.string().max(200)).max(3),
    })
    .optional(),
  followup: z
    .object({
      question: z.string().max(300),
      answer: z.string().max(1500).optional(),
    })
    .optional(),
  ai_status: z.enum(['done', 'pending']),
});

export const createCardSchema = cardFieldsSchema.extend({
  idempotency_key: z.string().trim().min(8).max(120).optional(),
  enqueue_review: z.boolean().optional(),
});
export type CreateCardInput = z.infer<typeof createCardSchema>;

export const updateCardSchema = cardFieldsSchema.partial().extend({
  id: z.string().uuid(),
  enqueue_review: z.boolean().optional(),
});
export type UpdateCardInput = z.infer<typeof updateCardSchema>;

// ----------------------------------------------------------------------------
// 2. 知识卡片模型
// ----------------------------------------------------------------------------

export interface KnowledgeCard {
  id: string;
  date: string;
  created_at: string;
  title: string;
  core: string;
  original: string;
  correction: string;
  review_question: string;
  tags: string[];
  source: OutputSource;
  ref: string | null;
  minutes: number;
  minutes_from_timer: boolean;
  verdict: { right: string[]; gaps: string[] } | null;
  followup: { question: string; answer?: string } | null;
  ai_status: 'done' | 'pending';
  /** 旧版复利库卡片（非 v2 输出），只读展示 */
  legacy: boolean;
  srs: {
    stage: number;
    next_review_date: string;
    review_count: number;
    is_due: boolean;
    enrolled: boolean;
  };
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val !== null && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function str(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function strArray(val: unknown): string[] {
  return Array.isArray(val)
    ? val.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim())
    : [];
}

function isOutputSource(val: unknown): val is OutputSource {
  return typeof val === 'string' && (OUTPUT_SOURCES as readonly string[]).includes(val);
}

function legacySourceForPillar(pillar: Pillar): OutputSource {
  if (pillar === 'reading') return 'book';
  if (pillar === 'coding') return 'coding';
  if (pillar === 'english') return 'english';
  return 'other';
}

export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

/** daily_logs 行 → 知识卡片；微日志（健身组、读书页码等）返回 null */
export function rowToKnowledgeCard(row: DailyLogRecord, today: string): KnowledgeCard | null {
  const item: VaultItem = extractVaultItem(row, today);
  if (item.is_micro_log) return null;
  const raw = asRecord(row.raw_payload) ?? {};
  const v2 = asRecord(raw.v2);
  const isV2 = raw.source === V2_OUTPUT_SOURCE_TAG && v2 !== null;

  const rawSrs = asRecord(raw._srs);
  const v2Enrolled = rawSrs !== null && rawSrs.suspended !== true;

  if (isV2 && v2) {
    const verdictRaw = asRecord(v2.verdict);
    const followRaw = asRecord(v2.followup);
    const minutes = Number(v2.minutes);
    const srs = {
      stage: item.srs.stage,
      next_review_date: item.srs.next_review_date,
      review_count: item.srs.review_count,
      is_due: v2Enrolled ? item.srs.is_due : false,
      enrolled: v2Enrolled,
    };
    return {
      id: item.id,
      date: item.log_date,
      created_at: item.created_at,
      title: item.title,
      core: str(v2.core) || item.loot_summary,
      original: str(v2.original) || item.full_notes,
      correction: str(v2.correction),
      review_question: item.review_question,
      tags: item.tags,
      source: isOutputSource(v2.source_key) ? v2.source_key : legacySourceForPillar(item.pillar),
      ref: str(v2.ref) || item.source_name,
      minutes: Number.isFinite(minutes) && minutes > 0 ? Math.round(minutes) : 0,
      minutes_from_timer: v2.minutes_from_timer === true,
      verdict: verdictRaw
        ? { right: strArray(verdictRaw.right), gaps: strArray(verdictRaw.gaps) }
        : null,
      followup:
        followRaw && str(followRaw.question)
          ? {
              question: str(followRaw.question),
              ...(str(followRaw.answer) ? { answer: str(followRaw.answer) } : {}),
            }
          : null,
      ai_status: v2.ai_status === 'pending' ? 'pending' : 'done',
      legacy: false,
      srs,
    };
  }

  const legacySrs = {
    stage: item.srs.stage,
    next_review_date: item.srs.next_review_date,
    review_count: item.srs.review_count,
    is_due: item.srs.is_due,
    enrolled: item.srs.eligible,
  };

  return {
    id: item.id,
    date: item.log_date,
    created_at: item.created_at,
    title: item.title,
    core: item.takeaways[0] ?? item.loot_summary,
    original: item.full_notes || item.takeaways.join('\n') || item.loot_summary,
    correction: '',
    review_question: item.review_question,
    tags: item.tags,
    source: legacySourceForPillar(item.pillar),
    ref: item.source_name,
    minutes: 0,
    minutes_from_timer: false,
    verdict: null,
    followup: null,
    ai_status: 'done',
    legacy: true,
    srs: legacySrs,
  };
}

/** 新卡片 → daily_logs 插入行（raw_payload 同时写入旧 vault 字段，旧界面也能读） */
export function buildCardInsertRow(input: CreateCardInput, today: string) {
  const tags = Array.from(new Set((input.tags ?? []).map((t) => t.trim()).filter(Boolean))).slice(0, 6);
  const ref = input.ref?.trim() || null;
  const correction = input.correction?.trim() ?? '';
  const rawPayload: Record<string, unknown> = {
    source: V2_OUTPUT_SOURCE_TAG,
    schema: 'v2_card@1',
    source_type: input.source,
    source_name: ref,
    takeaways: [input.core.trim()],
    review_question: input.review_question.trim(),
    action_scenario: '',
    tags,
    full_notes: input.original.trim(),
    v2: {
      source_key: input.source,
      core: input.core.trim(),
      original: input.original.trim(),
      correction,
      ref,
      minutes: input.minutes ?? 0,
      minutes_from_timer: input.minutes_from_timer === true,
      verdict: input.verdict ?? null,
      followup: input.followup ?? null,
      ai_status: input.ai_status,
    },
  };
  if (input.enqueue_review === true) {
    rawPayload._srs = {
      stage: 0,
      next_review_date: addDays(today, 1),
      review_count: 0,
      last_reviewed_at: null,
    };
  }
  return {
    log_date: today,
    pillar: pillarForSource(input.source),
    title: input.title.trim(),
    loot_summary: input.core.trim(),
    xp_earned: 0,
    raw_payload: rawPayload,
  };
}

/** 合并更新：保留 _srs 与其它字段，只改传入的内容；支持按 enqueue_review 入队/移出复习排程 */
export function mergeCardUpdate(
  existing: { title: string; loot_summary: string; raw_payload: unknown },
  patch: UpdateCardInput,
  today?: string,
): { title: string; loot_summary: string; raw_payload: Record<string, unknown> } {
  const raw = { ...(asRecord(existing.raw_payload) ?? {}) };
  const v2 = { ...(asRecord(raw.v2) ?? {}) };
  if (patch.core !== undefined) {
    v2.core = patch.core;
    raw.takeaways = [patch.core];
  }
  if (patch.original !== undefined) {
    v2.original = patch.original;
    raw.full_notes = patch.original;
  }
  if (patch.correction !== undefined) v2.correction = patch.correction;
  if (patch.review_question !== undefined) raw.review_question = patch.review_question;
  if (patch.tags !== undefined) raw.tags = patch.tags;
  if (patch.source !== undefined) {
    v2.source_key = patch.source;
    raw.source_type = patch.source;
  }
  if (patch.ref !== undefined) {
    v2.ref = patch.ref || null;
    raw.source_name = patch.ref || null;
  }
  if (patch.minutes !== undefined) v2.minutes = patch.minutes;
  if (patch.minutes_from_timer !== undefined) v2.minutes_from_timer = patch.minutes_from_timer;
  if (patch.verdict !== undefined) v2.verdict = patch.verdict;
  if (patch.followup !== undefined) v2.followup = patch.followup;
  if (patch.ai_status !== undefined) v2.ai_status = patch.ai_status;

  if (patch.enqueue_review !== undefined) {
    const effectiveToday = today ?? new Date().toISOString().slice(0, 10);
    const prevSrs = asRecord(raw._srs);
    if (patch.enqueue_review === true) {
      if (!prevSrs) {
        raw._srs = {
          stage: 0,
          next_review_date: addDays(effectiveToday, 1),
          review_count: 0,
          last_reviewed_at: null,
        };
      } else {
        const nextSrs = { ...prevSrs };
        delete nextSrs.suspended;
        raw._srs = nextSrs;
      }
    } else {
      if (prevSrs) {
        raw._srs = { ...prevSrs, suspended: true };
      } else {
        raw._srs = {
          stage: 0,
          next_review_date: addDays(effectiveToday, 1),
          review_count: 0,
          last_reviewed_at: null,
          suspended: true,
        };
      }
    }
  }

  raw.source = V2_OUTPUT_SOURCE_TAG;
  raw.v2 = v2;
  return {
    title: patch.title ?? existing.title,
    loot_summary: patch.core ?? existing.loot_summary,
    raw_payload: raw,
  };
}

function extractKeywords(text: string): Set<string> {
  const tokens = new Set<string>();
  const trimmed = text.trim();
  if (!trimmed) return tokens;

  const asciiMatches = trimmed.toLowerCase().match(/[a-z0-9]{3,}/g);
  if (asciiMatches) {
    for (const w of asciiMatches) tokens.add(w);
  }

  const cjkRuns = trimmed.match(/[\u4e00-\u9fff]{2,}/g);
  if (cjkRuns) {
    for (const run of cjkRuns) {
      for (let i = 0; i < run.length - 1; i += 1) {
        tokens.add(run.slice(i, i + 2));
      }
    }
  }

  return tokens;
}

/**
 * 查找与当前内容/卡片相关的旧卡（纯函数，零依赖）。
 * 规则：共享标签每个 +3；标题+文本关键词（ASCII ≥3 字符词 / CJK 2-gram）不重复命中每个 +1；
 * 同来源仅作排序加分 +0.5，不单独触发；基础分 >= 3 才入选。
 */
export function findRelatedCards(
  target: {
    id?: string;
    title?: string;
    text?: string;
    tags?: string[];
    source?: OutputSource;
  },
  cards: readonly KnowledgeCard[],
  limit = 2,
): KnowledgeCard[] {
  if (!Array.isArray(cards) || cards.length === 0 || limit <= 0) return [];

  const targetTags = new Set(
    (target.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean),
  );
  const targetText = [target.title ?? '', target.text ?? ''].join(' ').trim();
  const targetKeywords = targetText.length >= 2 ? extractKeywords(targetText) : new Set<string>();

  if (targetTags.size === 0 && targetKeywords.size === 0) return [];

  const scored: Array<{ card: KnowledgeCard; score: number }> = [];

  for (const card of cards) {
    if (target.id && card.id === target.id) continue;

    let baseScore = 0;
    if (targetTags.size > 0 && card.tags.length > 0) {
      const seenTags = new Set<string>();
      for (const rawTag of card.tags) {
        const norm = rawTag.trim().toLowerCase();
        if (!norm || seenTags.has(norm)) continue;
        seenTags.add(norm);
        if (targetTags.has(norm)) baseScore += 3;
      }
    }

    if (targetKeywords.size > 0) {
      const cardKeywords = extractKeywords([card.title, card.core, card.original].join(' '));
      for (const kw of targetKeywords) {
        if (cardKeywords.has(kw)) baseScore += 1;
      }
    }

    if (baseScore < 3) continue;

    const bonus = target.source && card.source === target.source ? 0.5 : 0;
    scored.push({ card, score: baseScore + bonus });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.card.created_at.localeCompare(a.card.created_at);
  });

  return scored.slice(0, limit).map((entry) => entry.card);
}

/** 书架页码边界收敛（0..totalPages） */
export function clampBookPage(currentPage: number, totalPages: number): number {
  const safeTotal =
    Number.isFinite(totalPages) && totalPages >= 1 ? Math.floor(totalPages) : 1;
  if (!Number.isFinite(currentPage)) return 0;
  return Math.max(0, Math.min(safeTotal, Math.round(currentPage)));
}

/** AI 不可用时：直接用原话生成可复习的卡片 */
export function buildFallbackCard(text: string): AnalyzeResult['card'] {
  const clean = text.replace(/\s+/g, ' ').trim();
  const firstSentence = clean.split(/(?<=[。！？!?.])\s*/)[0] ?? clean;
  const title = Array.from(firstSentence).slice(0, 18).join('') + (Array.from(firstSentence).length > 18 ? '…' : '');
  const core = Array.from(firstSentence).slice(0, 120).join('');
  return {
    title: title || '未命名输出',
    core: core || clean.slice(0, 120),
    correction: '',
    review_question: '不看卡片，用你自己的话把这件事再讲一遍？',
    tags: [],
  };
}

// ----------------------------------------------------------------------------
// 3. 提示词
// ----------------------------------------------------------------------------

export function buildAnalyzePrompt(input: AnalyzeRequest): { system: string; user: string } {
  const system = [
    '你是一位直接、克制的学习教练。用户刚学了一样东西，用自己的话写下了理解。你的工作：',
    '1) 判断理解：哪里对（right，0~3 条）、哪里有漏洞或错误（gaps，0~3 条）。每条一句话，40 字内，具体，不客套，不重复用户原话。若用户说错了，直接指出并给正确说法。',
    '2) 追问（followup）：提一个最能暴露理解漏洞的问题，让用户用一句话补答；30 字内。若已收到用户对追问的回答，followup 输出 null。',
    '3) 生成知识卡片 card：title（16 字内名词短语）、core（一句话核心，60 字内，准确）、correction（对用户理解的纠正或补充，没有可纠正的就写空字符串，120 字内）、review_question（1 道主动回忆题，不含答案，40 字内）、tags（1~3 个中文短标签）。',
    '保留用户原意，不编造来源中没有的事实；不确定的地方说「可能」。全部使用简体中文；专业术语可保留英文。',
    '只输出严格合法的 JSON，不要 markdown 代码块和任何解释。结构必须是：',
    '{"verdict":{"right":["..."],"gaps":["..."]},"followup":"..."|null,"card":{"title":"...","core":"...","correction":"...","review_question":"...","tags":["..."]}}',
  ].join('\n');

  const lines = [
    `来源：${OUTPUT_SOURCE_LABELS[input.source]}${input.ref ? `（${input.ref}）` : ''}`,
    input.minutes ? `学习时长：${input.minutes} 分钟` : '',
    `用户的理解：\n${input.text}`,
  ];
  if (input.followup) {
    lines.push(`你之前的追问：${input.followup.question}`);
    lines.push(`用户的补答：${input.followup.answer}`);
    lines.push('请结合补答更新判断和卡片（补答说对了就把对应漏洞去掉），followup 输出 null。');
  }
  lines.push('只输出 JSON。');
  return { system, user: lines.filter(Boolean).join('\n') };
}

export function buildRecallPrompt(input: RecallRequest): { system: string; user: string } {
  const system = [
    '你是复习教练。用户凭记忆回答了一道复习题。对照卡片内容，用一句话（60 字内）点评：说中了什么、漏了或错了什么。直接、具体、不客套。',
    '再给出建议评分 suggested：基本答对 remembered；方向对但关键点缺失 hard；答错或答不出 forgot。',
    '只输出严格合法的 JSON：{"comment":"...","suggested":"remembered"|"hard"|"forgot"}',
  ].join('\n');
  const user = [
    `复习题：${input.question}`,
    `卡片核心：${input.core}`,
    input.correction ? `卡片纠正：${input.correction}` : '',
    `用户的回答：${input.answer}`,
    '只输出 JSON。',
  ]
    .filter(Boolean)
    .join('\n');
  return { system, user };
}

// ----------------------------------------------------------------------------
// 4. 进度统计（连续输出天数 / 本周输出 / 本周时长 / 热力图）
// ----------------------------------------------------------------------------

export interface OutputStats {
  streak_days: number;
  week_outputs: number;
  week_minutes: number;
  today_outputs: number;
  due_count: number;
  /** 最近 HEATMAP_WEEKS 周，按日期升序；从某个周一开始 */
  heatmap: Array<{ date: string; count: number }>;
}

export const HEATMAP_WEEKS = 24;

/** ISO 周一 */
export function startOfWeek(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  const dow = (dt.getUTCDay() + 6) % 7; // 0 = 周一
  return addDays(dateStr, -dow);
}

export function computeOutputStats(params: {
  today: string;
  outputDates: Array<{ date: string; minutes?: number; minutes_from_timer?: boolean }>;
  focusSessions: Array<{ date: string; minutes: number }>;
  dueCount: number;
}): OutputStats {
  const { today, outputDates, focusSessions, dueCount } = params;
  const counts = new Map<string, number>();
  for (const o of outputDates) counts.set(o.date, (counts.get(o.date) ?? 0) + 1);

  // 连续天数：今天还没输出时，从昨天开始数（不在一天开始时就把连续清零）
  let streak = 0;
  let cursor = counts.has(today) ? today : addDays(today, -1);
  while (counts.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }

  const weekStart = startOfWeek(today);
  let weekOutputs = 0;
  let manualMinutes = 0;
  for (const o of outputDates) {
    if (o.date >= weekStart && o.date <= today) {
      weekOutputs += 1;
      if (!o.minutes_from_timer && o.minutes) manualMinutes += o.minutes;
    }
  }
  let sessionMinutes = 0;
  for (const s of focusSessions) {
    if (s.date >= weekStart && s.date <= today) sessionMinutes += Math.max(0, s.minutes);
  }

  const heatStart = addDays(weekStart, -7 * (HEATMAP_WEEKS - 1));
  const heatmap: OutputStats['heatmap'] = [];
  for (let i = 0; i < HEATMAP_WEEKS * 7; i += 1) {
    const date = addDays(heatStart, i);
    if (date > today) break;
    heatmap.push({ date, count: counts.get(date) ?? 0 });
  }

  return {
    streak_days: streak,
    week_outputs: weekOutputs,
    week_minutes: sessionMinutes + manualMinutes,
    today_outputs: counts.get(today) ?? 0,
    due_count: dueCount,
    heatmap,
  };
}

export interface CardsResponse {
  ok: true;
  today: string;
  cards: KnowledgeCard[];
  stats: OutputStats;
  configured: boolean;
  warning?: string | null;
}

export function formatMinutes(total: number): string {
  if (total < 60) return `${total} 分钟`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${h} 小时` : `${h} 小时 ${m} 分`;
}
