import type { CardLink } from './card-echo';

// ============================================================================
// CompoundOS v2.8 (A4) — 知识库「已连」关系网纯函数模块
// 零 React / DOM 依赖，Node 与浏览器共用。
// ============================================================================

export function buildCardLinkDegrees(
  links: readonly CardLink[],
): Record<string, number> {
  const degrees: Record<string, number> = {};
  if (!Array.isArray(links) || links.length === 0) return degrees;

  const seen = new Set<string>();
  for (const link of links) {
    if (!link || typeof link.a !== 'string' || typeof link.b !== 'string') continue;
    const a = link.a.trim();
    const b = link.b.trim();
    if (!a || !b || a === b) continue;
    const key = a < b ? `${a}\0${b}` : `${b}\0${a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    degrees[a] = (degrees[a] ?? 0) + 1;
    degrees[b] = (degrees[b] ?? 0) + 1;
  }

  return degrees;
}

export function cardLinkDegreeFor(
  id: string,
  degrees: Readonly<Record<string, number>>,
): number {
  if (typeof id !== 'string' || !degrees) return 0;
  const key = id.trim();
  if (!key) return 0;
  const value = degrees[key];
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : 0;
}

export function countLinkedCards(
  cards: readonly { id: string }[],
  degrees: Readonly<Record<string, number>>,
): number {
  if (!Array.isArray(cards) || cards.length === 0) return 0;
  const seen = new Set<string>();
  let count = 0;
  for (const card of cards) {
    if (!card || typeof card.id !== 'string') continue;
    const key = card.id.trim();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (cardLinkDegreeFor(key, degrees) > 0) count += 1;
  }
  return count;
}

export function filterCardsByLinked<T extends { id: string }>(
  cards: readonly T[],
  degrees: Readonly<Record<string, number>>,
  linkedOnly: boolean,
): T[] {
  if (!Array.isArray(cards)) return [];
  if (!linkedOnly) return cards.slice();
  return cards.filter((card) => Boolean(card) && cardLinkDegreeFor(card.id, degrees) > 0);
}
