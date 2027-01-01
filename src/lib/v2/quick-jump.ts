// ============================================================================
// CompoundOS v2.10 (A6) — 全站快寻（Quick Jump）纯函数模块
// 零 React / DOM / fetch 依赖，Node 与浏览器共用。
// ============================================================================

export interface QuickJumpItem {
  id: string;
  kind: 'card' | 'nav' | 'action';
  title: string;
  subtitle?: string;
  tags?: readonly string[];
  keywords?: string;
  cardId?: string;
  tab?: 'output' | 'review' | 'library' | 'fitness';
  section?: string;
  action?: 'ai' | 'timer' | 'blindbox' | 'settings' | 'nightly';
}

export const NIGHTLY_QUICK_JUMP_ITEM: QuickJumpItem = {
  id: 'action:nightly',
  kind: 'action',
  title: '今日 8 行夜结',
  subtitle: '今日摘要 · 复制或导出',
  action: 'nightly',
  keywords: 'nightly wrap summary 夜结 总结 日报 8行',
};

export function normalizeQuickJumpQuery(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ');
}

function scoreSingleToken(token: string, item: QuickJumpItem): number {
  const title = item.title.toLowerCase();
  if (title.startsWith(token)) return 100;
  if (title.includes(token)) return 80;

  if (item.tags && item.tags.length > 0) {
    let tagContains = false;
    for (const rawTag of item.tags) {
      const tag = rawTag.toLowerCase();
      if (tag === token) return 65;
      if (tag.includes(token)) tagContains = true;
    }
    if (tagContains) return 55;
  }

  if (item.subtitle && item.subtitle.toLowerCase().includes(token)) return 35;
  if (item.keywords && item.keywords.toLowerCase().includes(token)) return 30;
  return 0;
}

export function scoreQuickJumpItem(query: string, item: QuickJumpItem): number {
  const normalized = normalizeQuickJumpQuery(query);
  if (!normalized) return 0;

  const tokens = normalized.split(' ');
  if (tokens.length === 1) {
    return scoreSingleToken(tokens[0]!, item);
  }

  let minTokenScore = Infinity;
  for (const token of tokens) {
    const score = scoreSingleToken(token, item);
    if (score === 0) return 0;
    if (score < minTokenScore) minTokenScore = score;
  }
  const fullScore = scoreSingleToken(normalized, item);
  return Math.max(fullScore, minTokenScore);
}

export function filterQuickJumpItems(
  items: readonly QuickJumpItem[],
  query: string,
  limit = 20,
): QuickJumpItem[] {
  const cap = Math.max(0, limit);
  if (cap === 0) return [];

  const normalized = normalizeQuickJumpQuery(query);
  if (!normalized) {
    return items.slice(0, cap);
  }

  const scored: Array<{ item: QuickJumpItem; score: number; index: number }> = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    const score = scoreQuickJumpItem(normalized, item);
    if (score > 0) {
      scored.push({ item, score, index: i });
    }
  }

  scored.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.index - b.index));
  return scored.slice(0, cap).map((entry) => entry.item);
}

export function recentQuickJumpCards<T extends { id: string; created_at: string }>(
  cards: readonly T[],
  limit = 5,
): T[] {
  const cap = Math.max(0, limit);
  if (cap === 0) return [];

  const entries: Array<{ card: T; ts: number; valid: boolean; index: number }> = [];
  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i]!;
    if (!card.id || !card.id.trim()) continue;
    const ts = Date.parse(card.created_at);
    const valid = Number.isFinite(ts);
    entries.push({ card, ts: valid ? ts : -Infinity, valid, index: i });
  }

  entries.sort((a, b) => {
    if (a.valid !== b.valid) return a.valid ? -1 : 1;
    if (a.valid && b.valid && b.ts !== a.ts) return b.ts - a.ts;
    return a.index - b.index;
  });

  return entries.slice(0, cap).map((entry) => entry.card);
}

export function stepQuickJumpIndex(current: number, delta: number, total: number): number {
  if (total <= 0) return -1;
  return (((current + delta) % total) + total) % total;
}

export function isQuickJumpShortcut(e: {
  key: string;
  code?: string;
  ctrlOrMeta: boolean;
  alt?: boolean;
  shift?: boolean;
  isComposing?: boolean;
}): boolean {
  if (!e.ctrlOrMeta || e.alt || e.shift || e.isComposing) return false;
  return e.key.toLowerCase() === 'k' || e.code === 'KeyK';
}

export function buildQuickJumpCardItem(card: {
  id: string;
  title: string;
  core: string;
  tags: readonly string[];
}): QuickJumpItem {
  return {
    id: `card:${card.id}`,
    kind: 'card',
    title: card.title,
    subtitle: card.core,
    tags: card.tags,
    cardId: card.id,
  };
}
