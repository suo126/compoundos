import type { KnowledgeCard } from './output';

// ============================================================================
// CompoundOS v2.6 (A2) — 知识卡片「关联回声」与双向手动锁定纯函数模块
// 零 React / DOM / 第三方分词依赖，Node 与浏览器共用。
// ============================================================================

export interface CardLink {
  a: string;
  b: string;
  createdAt: string;
}

export const CARD_LINKS_SETTING_KEY = 'card_links_v1';
export const CARD_LINKS_STORAGE_KEY = 'compoundos_v2_card_links_v1';
export const MAX_CARD_LINKS = 1000;
export const CARD_ECHO_LIMIT = 3;
export const CARD_ECHO_DF_THRESHOLD = 0.35;
export const CARD_ECHO_MIN_CORPUS_FOR_DF = 5;

export const MAX_CARD_ID_LENGTH = 120;
export const MAX_CREATED_AT_LENGTH = 60;

export interface EchoCardInput {
  id?: string;
  title?: string;
  core?: string;
  original?: string;
  correction?: string;
  review_question?: string;
  tags?: string[];
  source?: string;
  ref?: string | null;
  date?: string;
  created_at?: string;
}

export interface EchoCorpus {
  N: number;
  df: ReadonlyMap<string, number>;
  overCap: ReadonlySet<string>;
  idf: (term: string) => number;
}

export interface CardEchoItem {
  card: KnowledgeCard;
  linked: boolean;
  score: number;
  sharedTags: string[];
}

// ----------------------------------------------------------------------------
// 1. 双向边归一化（强制 a < b、去重、封顶 1000、确定性排序）
// ----------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function compareAsc(x: string, y: string): number {
  return x < y ? -1 : x > y ? 1 : 0;
}

export function isSelfLoopLink(a: string, b: string): boolean {
  const s1 = typeof a === 'string' ? a.trim() : '';
  const s2 = typeof b === 'string' ? b.trim() : '';
  return s1.length > 0 && s1 === s2;
}

export function hasSelfLoopLinkItems(
  items: readonly { a: string; b: string }[],
): boolean {
  if (!Array.isArray(items)) return false;
  return items.some((item) => Boolean(item) && isSelfLoopLink(item.a, item.b));
}

export function isValidCardLinkCreatedAt(value: string): boolean {
  if (typeof value !== 'string') return false;
  const ts = value.trim();
  return (
    ts.length > 0 &&
    ts.length <= MAX_CREATED_AT_LENGTH &&
    Number.isFinite(Date.parse(ts))
  );
}

function canonicalPair(id1: string, id2: string): [string, string] | null {
  const s1 = typeof id1 === 'string' ? id1.trim() : '';
  const s2 = typeof id2 === 'string' ? id2.trim() : '';
  if (!s1 || !s2 || s1 === s2) return null;
  if (s1.length > MAX_CARD_ID_LENGTH || s2.length > MAX_CARD_ID_LENGTH) return null;
  return s1 < s2 ? [s1, s2] : [s2, s1];
}

export function makeCardLink(
  id1: string,
  id2: string,
  createdAt?: string,
): CardLink | null {
  const pair = canonicalPair(id1, id2);
  if (!pair) return null;
  const rawTs = createdAt === undefined ? new Date().toISOString() : createdAt;
  if (!isValidCardLinkCreatedAt(rawTs)) return null;
  return { a: pair[0], b: pair[1], createdAt: rawTs.trim() };
}

export function normalizeCardLinks(input: unknown): CardLink[] {
  if (!Array.isArray(input)) return [];

  const dedup = new Map<string, { link: CardLink; ts: number }>();

  for (const item of input) {
    if (!isRecord(item)) continue;
    if (
      typeof item.a !== 'string' ||
      typeof item.b !== 'string' ||
      typeof item.createdAt !== 'string'
    ) {
      continue;
    }
    const pair = canonicalPair(item.a, item.b);
    if (!pair) continue;
    if (!isValidCardLinkCreatedAt(item.createdAt)) continue;
    const createdAt = item.createdAt.trim();
    const ts = Date.parse(createdAt);

    const key = `${pair[0]}\0${pair[1]}`;
    const existing = dedup.get(key);
    if (!existing || ts < existing.ts) {
      dedup.set(key, {
        link: { a: pair[0], b: pair[1], createdAt },
        ts,
      });
    }
  }

  const list = Array.from(dedup.values());
  list.sort((x, y) => {
    if (y.ts !== x.ts) return y.ts - x.ts;
    const createdCmp = compareAsc(y.link.createdAt, x.link.createdAt);
    if (createdCmp !== 0) return createdCmp;
    const aCmp = compareAsc(x.link.a, y.link.a);
    if (aCmp !== 0) return aCmp;
    return compareAsc(x.link.b, y.link.b);
  });

  return list.slice(0, MAX_CARD_LINKS).map((entry) => entry.link);
}

export function isCardLinked(
  links: readonly CardLink[],
  id1: string,
  id2: string,
): boolean {
  const pair = canonicalPair(id1, id2);
  if (!pair || !Array.isArray(links)) return false;
  for (const item of links) {
    const p = canonicalPair(item.a, item.b);
    if (p && p[0] === pair[0] && p[1] === pair[1]) return true;
  }
  return false;
}

export function addCardLink(
  links: readonly CardLink[],
  id1: string,
  id2: string,
  createdAt?: string,
): CardLink[] {
  const normalized = normalizeCardLinks(links);
  if (isCardLinked(normalized, id1, id2)) return normalized;
  const link = makeCardLink(id1, id2, createdAt);
  if (!link) return normalized;
  return normalizeCardLinks([...normalized, link]);
}

export function removeCardLink(
  links: readonly CardLink[],
  id1: string,
  id2: string,
): CardLink[] {
  const pair = canonicalPair(id1, id2);
  const normalized = normalizeCardLinks(links);
  if (!pair) return normalized;
  return normalized.filter((item) => !(item.a === pair[0] && item.b === pair[1]));
}

export function toggleCardLink(
  links: readonly CardLink[],
  id1: string,
  id2: string,
  createdAt?: string,
): { links: CardLink[]; linked: boolean } {
  const normalized = normalizeCardLinks(links);
  const pair = canonicalPair(id1, id2);
  if (!pair) return { links: normalized, linked: false };

  if (isCardLinked(normalized, pair[0], pair[1])) {
    return {
      links: removeCardLink(normalized, pair[0], pair[1]),
      linked: false,
    };
  }
  const link = makeCardLink(pair[0], pair[1], createdAt);
  if (!link) return { links: normalized, linked: false };
  return {
    links: normalizeCardLinks([...normalized, link]),
    linked: true,
  };
}

export function mergeCardLinks(
  remote: readonly CardLink[],
  local: readonly CardLink[],
): CardLink[] {
  return normalizeCardLinks([...(remote ?? []), ...(local ?? [])]);
}

export function getLinkedIds(
  links: readonly CardLink[],
  id: string,
): Set<string> {
  const out = new Set<string>();
  const target = typeof id === 'string' ? id.trim() : '';
  if (!target || target.length > MAX_CARD_ID_LENGTH || !Array.isArray(links)) return out;
  for (const item of links) {
    const pair = canonicalPair(item.a, item.b);
    if (!pair) continue;
    if (pair[0] === target) out.add(pair[1]);
    else if (pair[1] === target) out.add(pair[0]);
  }
  return out;
}

// ----------------------------------------------------------------------------
// 2. 零依赖分词、停用词与细粒度标签过滤
// ----------------------------------------------------------------------------

export const CARD_ECHO_STOPWORDS: ReadonlySet<string> = new Set([
  // 中文高频学习与口语虚词
  '学习', '觉得', '感觉', '问题', '方法', '思考', '总结', '今天',
  '其实', '应该', '需要', '可以', '比较', '非常', '内容', '笔记',
  '复盘', '东西', '然后', '如果', '因为', '所以', '这个', '那个',
  '自己', '时候', '我们', '你们', '他们', '什么', '怎么', '为什么',
  '一个', '一种', '一些', '不是', '就是', '可能', '还是', '但是',
  '而且', '以及', '或者', '已经', '正在', '没有', '知道', '理解',
  '比如', '例如', '地方', '事情', '方面', '部分', '过程', '结果',
  '原因', '认为', '发现', '开始', '进行', '通过', '关于', '对于',
  '这种', '那种', '这些', '那些', '这里', '那里', '这样', '那样',
  '一样', '不同', '很多', '许多', '更多', '起来', '出来', '下来',
  '过去', '现在', '以后', '之前', '之后', '每次', '一次', '有点',
  '一点', '说明', '表示', '主要', '一般', '直接', '具体', '实际上',
  '基本上', '也就是说', '比如说', '每个', '所有', '其它', '其他',
  // 常用英文停用词
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are',
  'was', 'were', 'have', 'has', 'had', 'not', 'but', 'you',
  'your', 'they', 'them', 'then', 'than', 'into', 'out', 'of',
  'to', 'in', 'on', 'at', 'is', 'it', 'as', 'be',
  'by', 'or', 'an', 'can', 'will', 'shall', 'may',
]);

export const BROAD_TAGS: ReadonlySet<string> = new Set([
  '编程',
  '阅读',
  '英语',
  '健身',
  '思考',
  '其他',
  '书',
  'gemini',
  'x',
  '演示',
  '旧版卡片',
  '学习',
  '通用',
]);

export function getFineTags(tags?: readonly string[]): string[] {
  if (!Array.isArray(tags) || tags.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const norm = raw.trim().toLowerCase();
    if (!norm || seen.has(norm) || BROAD_TAGS.has(norm)) continue;
    seen.add(norm);
    out.push(norm);
  }
  return out;
}

const CJK_CHAR_RE = /[\u4e00-\u9fff]/;
const CJK_RUN_RE = /[\u4e00-\u9fff]{2,}/g;
const TECH_TOKEN_RE = /[a-zA-Z0-9_+#.-]{2,}/g;
const TECH_ONLY_RE = /^[a-z0-9_+#.-]+$/;
const DIGITS_ONLY_RE = /^\d+$/;

let cachedSegmenter: Intl.Segmenter | null | undefined;

function getZhSegmenter(): Intl.Segmenter | null {
  if (cachedSegmenter !== undefined) return cachedSegmenter;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
      cachedSegmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
      return cachedSegmenter;
    }
  } catch {
    // ignore unsupported locale/runtime
  }
  cachedSegmenter = null;
  return null;
}

export function tokenizeText(
  raw: string,
  opts?: { disableSegmenter?: boolean },
): string[] {
  if (typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const tokens = new Set<string>();

  // 1) 中文词抽取：优先 Intl.Segmenter('zh-CN')，禁用或不可用时安全降级为 CJK 2-gram
  const segmenter = opts?.disableSegmenter === true ? null : getZhSegmenter();
  let usedSegmenter = false;

  if (segmenter) {
    try {
      for (const seg of segmenter.segment(trimmed)) {
        if (!seg.isWordLike) continue;
        const word = seg.segment.trim().toLowerCase();
        if (!word || !CJK_CHAR_RE.test(word)) continue;
        if (Array.from(word).length < 2) continue;
        if (CARD_ECHO_STOPWORDS.has(word)) continue;
        tokens.add(word);
      }
      usedSegmenter = true;
    } catch {
      usedSegmenter = false;
    }
  }

  if (!usedSegmenter) {
    const runs = trimmed.match(CJK_RUN_RE);
    if (runs) {
      for (const run of runs) {
        for (let i = 0; i < run.length - 1; i += 1) {
          const gram = run.slice(i, i + 2);
          if (!CARD_ECHO_STOPWORDS.has(gram)) {
            tokens.add(gram);
          }
        }
      }
    }
  }

  // 2) 英文 / 代码术语抽取（保留 FSRS / R2 / JSON / useEffect / Next.js / RAG / LLM 等）
  const techMatches = trimmed.match(TECH_TOKEN_RE);
  if (techMatches) {
    for (const m of techMatches) {
      const cleaned = m.toLowerCase().replace(/^[._#-]+|[._#-]+$/g, '');
      if (cleaned.length < 2) continue;
      if (DIGITS_ONLY_RE.test(cleaned)) continue;
      if (CARD_ECHO_STOPWORDS.has(cleaned)) continue;
      tokens.add(cleaned);
    }
  }

  return Array.from(tokens);
}

// ----------------------------------------------------------------------------
// 3. 动态文档频率封顶（DF > 35%）与 IDF 语料构建
// ----------------------------------------------------------------------------

function cardFullText(card: EchoCardInput): string {
  return [
    card.title,
    card.core,
    card.original,
    card.correction,
    card.review_question,
    card.ref,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join('\n');
}

export function buildEchoCorpus(cards: readonly EchoCardInput[]): EchoCorpus {
  const list = Array.isArray(cards) ? cards : [];
  const N = list.length;
  const df = new Map<string, number>();

  for (const card of list) {
    const terms = tokenizeText(cardFullText(card));
    for (const term of terms) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const overCap = new Set<string>();
  if (N >= CARD_ECHO_MIN_CORPUS_FOR_DF) {
    for (const [term, count] of df.entries()) {
      if (count / N > CARD_ECHO_DF_THRESHOLD) {
        overCap.add(term);
      }
    }
  }

  const idf = (term: string): number => {
    if (N <= 0) return 0;
    const count = Math.max(1, df.get(term) ?? 1);
    return Math.log(1 + N / count);
  };

  return { N, df, overCap, idf };
}

export function isTermOverCap(corpus: EchoCorpus, term: string): boolean {
  return corpus.overCap.has(term);
}

// ----------------------------------------------------------------------------
// 4. 分权打分 + 宁缺毋滥硬门槛 + 已连置顶
// ----------------------------------------------------------------------------

function isTechToken(token: string): boolean {
  return TECH_ONLY_RE.test(token);
}

function compareCardRecencyDesc(a: KnowledgeCard, b: KnowledgeCard): number {
  const createdCmp = compareAsc(b.created_at ?? '', a.created_at ?? '');
  if (createdCmp !== 0) return createdCmp;
  const dateCmp = compareAsc(b.date ?? '', a.date ?? '');
  if (dateCmp !== 0) return dateCmp;
  return compareAsc(a.id, b.id);
}

export function findCardEcho(
  target: EchoCardInput,
  cards: readonly KnowledgeCard[],
  links: readonly CardLink[] = [],
  limit = CARD_ECHO_LIMIT,
): CardEchoItem[] {
  if (!Array.isArray(cards) || cards.length === 0 || limit <= 0) return [];

  const targetId = target.id?.trim() || undefined;
  const candidates = cards.filter(
    (c) => Boolean(c && typeof c.id === 'string') && !(targetId && c.id.trim() === targetId),
  );
  if (candidates.length === 0) return [];

  const normalizedLinks = normalizeCardLinks(links);
  const linkedIdSet = targetId ? getLinkedIds(normalizedLinks, targetId) : new Set<string>();

  const corpus = buildEchoCorpus(candidates);
  const targetFineTags = new Set(getFineTags(target.tags));
  const targetTitleTokens = new Set(
    tokenizeText(target.title ?? '').filter((t) => !corpus.overCap.has(t)),
  );
  const targetTokens = new Set(
    tokenizeText(cardFullText(target)).filter((t) => !corpus.overCap.has(t)),
  );

  const linkedItems: CardEchoItem[] = [];
  const autoItems: CardEchoItem[] = [];

  for (const card of candidates) {
    const cardFineTags = getFineTags(card.tags);
    const sharedTags = cardFineTags.filter((t) => targetFineTags.has(t));

    const cardTitleTokens = new Set(
      tokenizeText(card.title).filter((t) => !corpus.overCap.has(t)),
    );
    const cardTokens = new Set(
      tokenizeText(cardFullText(card)).filter((t) => !corpus.overCap.has(t)),
    );

    let score = sharedTags.length * 3.0;
    let sharedTokenCount = 0;

    if (targetTokens.size > 0 && cardTokens.size > 0) {
      for (const tok of targetTokens) {
        if (!cardTokens.has(tok)) continue;
        sharedTokenCount += 1;
        if (targetTitleTokens.has(tok) || cardTitleTokens.has(tok) || isTechToken(tok)) {
          score += 2.5;
        } else {
          score += 1.0 * corpus.idf(tok);
        }
      }
    }

    const isLinked = linkedIdSet.has(card.id.trim());
    if (isLinked) {
      linkedItems.push({ card, linked: true, score, sharedTags });
      continue;
    }

    const meetsThreshold =
      sharedTags.length >= 1 || (sharedTokenCount >= 2 && score >= 3.5);
    if (meetsThreshold) {
      autoItems.push({ card, linked: false, score, sharedTags });
    }
  }

  linkedItems.sort((x, y) => compareCardRecencyDesc(x.card, y.card));
  autoItems.sort((x, y) => {
    if (y.score !== x.score) return y.score - x.score;
    return compareCardRecencyDesc(x.card, y.card);
  });

  return [...linkedItems, ...autoItems].slice(0, limit);
}
