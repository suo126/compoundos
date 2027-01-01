// ============================================================================
// CompoundOS v2.12 — 碎片时间「自由抽练」纯函数模块
// 纯本地随机抽卡与队列状态机：不读写后端、不改动 FSRS 排程。
// 零 React / DOM 依赖，Node 单测与浏览器共用。
// ============================================================================

export const DEFAULT_FREE_PRACTICE_COUNT = 6;

export type FreePracticeAction = 'remembered' | 'again';

export interface FreePracticeSession<T extends { id: string }> {
  /** 当前本地待练队列，队首 queue[0] 为正在练习的卡片 */
  queue: T[];
  /** 本轮抽取的卡片总数 */
  total: number;
  /** 本轮已点击「记住了」的卡片数 */
  completed: number;
  /** 本轮点击「再看看」放回队尾的次数 */
  requeuedCount: number;
  /** 推进步数（单张剩余再次放回队尾时用于区分翻面周期） */
  step: number;
  /** 本轮是否已全部过完（total > 0 且 queue 为空） */
  finished: boolean;
}

export type FreePracticeKeyAction = 'reveal' | 'again' | 'remembered' | null;

export interface FreePracticeKeyContext {
  key: string;
  revealed: boolean;
  editable: boolean;
  onControl: boolean;
  dialogOpen: boolean;
  ctrlOrMeta: boolean;
  alt: boolean;
}

function normalizeRngValue(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value >= 1) return 1 - Number.EPSILON;
  return value;
}

/**
 * 使用 Fisher-Yates 洗牌从卡片池随机抽取不重复子集。
 * - 支持注入 rng（默认 Math.random），固定随机源时结果完全确定；
 * - 按 id 去重，且不修改入参数组；
 * - 空数组、小数组或非法 count 均安全降级。
 */
export function pickFreePracticeCards<T extends { id: string }>(
  cards: readonly T[],
  count: number = DEFAULT_FREE_PRACTICE_COUNT,
  rng: () => number = Math.random,
): T[] {
  if (!Array.isArray(cards) || cards.length === 0) return [];
  const cap = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  if (cap === 0) return [];

  const seen = new Set<string>();
  const pool: T[] = [];
  for (const card of cards) {
    if (!card || typeof card.id !== 'string' || !card.id || seen.has(card.id)) {
      continue;
    }
    seen.add(card.id);
    pool.push(card);
  }
  if (pool.length === 0) return [];

  for (let i = pool.length - 1; i > 0; i -= 1) {
    const r = normalizeRngValue(rng());
    const j = Math.floor(r * (i + 1));
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  return pool.slice(0, Math.min(cap, pool.length));
}

/** 创建一轮新的自由练习本地会话 */
export function createFreePracticeSession<T extends { id: string }>(
  cards: readonly T[],
  count: number = DEFAULT_FREE_PRACTICE_COUNT,
  rng: () => number = Math.random,
): FreePracticeSession<T> {
  const picked = pickFreePracticeCards(cards, count, rng);
  return {
    queue: picked,
    total: picked.length,
    completed: 0,
    requeuedCount: 0,
    step: 0,
    finished: false,
  };
}

/** 获取当前待练卡片（队首）；队列为空时返回 null */
export function getCurrentFreePracticeCard<T extends { id: string }>(
  session: FreePracticeSession<T>,
): T | null {
  return session.queue.length > 0 ? session.queue[0] : null;
}

/**
 * 推进自由练习本地队列：
 * - 'remembered': 移出队首，completed + 1；若队列清空则标记 finished = true
 * - 'again': 将队首放回队尾（仅剩 1 张时保持在队首并递增 step，不重复、不丢失）
 */
export function advanceFreePractice<T extends { id: string }>(
  session: FreePracticeSession<T>,
  action: FreePracticeAction,
): FreePracticeSession<T> {
  if (session.queue.length === 0) {
    return session;
  }

  const [head, ...rest] = session.queue;

  if (action === 'remembered') {
    const nextCompleted = session.completed + 1;
    const finished = rest.length === 0 && session.total > 0;
    return {
      queue: rest,
      total: session.total,
      completed: nextCompleted,
      requeuedCount: session.requeuedCount,
      step: session.step + 1,
      finished,
    };
  }

  // 'again'：放回本轮本地队尾（单张剩余时仍为 [head]，不会重复）
  return {
    queue: [...rest, head],
    total: session.total,
    completed: session.completed,
    requeuedCount: session.requeuedCount + 1,
    step: session.step + 1,
    finished: false,
  };
}

/** 自由练习桌面端快捷键解析：未翻面按 Space 翻面；已翻面按 1 再看看、2 记住了 */
export function resolveFreePracticeKey(
  ctx: FreePracticeKeyContext,
): FreePracticeKeyAction {
  if (ctx.dialogOpen || ctx.alt || ctx.ctrlOrMeta) return null;

  if (!ctx.revealed) {
    if (ctx.key === ' ' || ctx.key === 'Spacebar') {
      if (ctx.editable || ctx.onControl) return null;
      return 'reveal';
    }
    return null;
  }

  if (ctx.editable) return null;
  if (ctx.key === '1') return 'again';
  if (ctx.key === '2') return 'remembered';
  return null;
}
