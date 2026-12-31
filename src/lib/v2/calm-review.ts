// ============================================================================
// CompoundOS v2.7 (A3) — 复习队列「清零减压感」纯函数模块
// 仅做客户端单轮分组展示，绝不改写未复习卡片的真实 FSRS 排程。
// 零 React / DOM 依赖，Node 与浏览器共用。
// ============================================================================

export const CALM_REVIEW_ROUND_SIZE = 8;

export type CalmRoundStatus = 'in-progress' | 'calm-round-done' | 'all-done';

/** 当待复习卡片超过 8 张时返回温和提示；≤8 张返回 null（保持原界面零噪音） */
export function calmRoundHeadline(totalDue: number): string | null {
  if (!Number.isFinite(totalDue) || totalDue <= CALM_REVIEW_ROUND_SIZE) {
    return null;
  }
  return `今日先看前 ${CALM_REVIEW_ROUND_SIZE} 张（共 ${Math.floor(totalDue)} 张到期）`;
}

/** 按原顺序跳过已完成 ID，选出本轮最多 limit 张卡片 ID */
export function pickCalmRoundIds(
  dueIds: readonly string[],
  doneIds: ReadonlySet<string> | readonly string[],
  limit = CALM_REVIEW_ROUND_SIZE,
): string[] {
  if (!Array.isArray(dueIds) || dueIds.length === 0) return [];
  const cap = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 0;
  if (cap === 0) return [];

  const doneSet =
    doneIds instanceof Set
      ? doneIds
      : new Set(Array.isArray(doneIds) ? doneIds : []);
  const seen = new Set<string>();
  const out: string[] = [];

  for (const id of dueIds) {
    if (typeof id !== 'string' || !id || doneSet.has(id) || seen.has(id)) {
      continue;
    }
    seen.add(id);
    out.push(id);
    if (out.length >= cap) break;
  }
  return out;
}

/** 根据本轮卡片数、本轮已完成数与剩余待复习数判断当前阶段 */
export function summarizeRound(
  roundSize: number,
  doneCount: number,
  remainingDue: number,
): CalmRoundStatus {
  const safeRound = Number.isFinite(roundSize) ? Math.max(0, Math.floor(roundSize)) : 0;
  const safeDone = Number.isFinite(doneCount) ? Math.max(0, Math.floor(doneCount)) : 0;
  const safeRemaining = Number.isFinite(remainingDue) ? Math.max(0, Math.floor(remainingDue)) : 0;

  if (safeRound > 0 && safeDone < safeRound) return 'in-progress';
  if (safeRound > 0 && safeDone >= safeRound && safeRemaining > 0) {
    return 'calm-round-done';
  }
  return 'all-done';
}
