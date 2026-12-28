// ============================================================================
// Pure Weekly Commitment ISO-Week Helpers (Zero React / Node / Supabase imports)
// ============================================================================

export type CommitmentWeekTarget = 'current' | 'next';

export interface CommitmentWeekContext {
  todayIso: string;
  dayOfWeek: number; // 0 = Sun, 1 = Mon ... 6 = Sat
  isWeekend: boolean;
  currentWeekKey: string;
  nextWeekKey: string;
  prevWeekKey: string;
  recommendedTarget: CommitmentWeekTarget;
  recommendedWeekKey: string;
}

export const ISO_WEEK_KEY_RE = /^\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3])$/;

export function isValidIsoWeekKey(value: string | null | undefined): boolean {
  return typeof value === 'string' && ISO_WEEK_KEY_RE.test(value.trim());
}

function addDaysUtc(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/**
 * 纯日历 ISO 周键计算（如 2026-W52 / 2027-W01），与服务端 supabase.ts getIsoWeekKey 算法严格一致。
 */
export function computeIsoWeekKey(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  const dayNum = date.getUTCDay() || 7; // Mon=1 .. Sun=7
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(
    ((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7,
  );
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

/**
 * 计算今日所属的本周 / 下周 / 上周 ISO 周键与周末推荐策略：
 * - 周六（6）与周日（0）做周复盘时，默认推荐钉选至「下周」（周一清晨即自然生效，不会归零）
 * - 周一至周五默认归属「本周」
 */
export function getCommitmentWeekContext(todayIso: string): CommitmentWeekContext {
  const [y, m, d] = todayIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  const dayOfWeek = dt.getUTCDay(); // 0 = Sun, 6 = Sat
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

  const currentWeekKey = computeIsoWeekKey(todayIso);
  const nextWeekKey = computeIsoWeekKey(addDaysUtc(todayIso, 7));
  const prevWeekKey = computeIsoWeekKey(addDaysUtc(todayIso, -7));
  const recommendedTarget: CommitmentWeekTarget = isWeekend ? 'next' : 'current';
  const recommendedWeekKey = isWeekend ? nextWeekKey : currentWeekKey;

  return {
    todayIso,
    dayOfWeek,
    isWeekend,
    currentWeekKey,
    nextWeekKey,
    prevWeekKey,
    recommendedTarget,
    recommendedWeekKey,
  };
}

export function filterCommitmentsByWeek<T extends { week_key: string }>(
  items: readonly T[],
  weekKey: string,
): T[] {
  return items.filter((item) => item.week_key === weekKey);
}
