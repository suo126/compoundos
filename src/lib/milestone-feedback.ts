import type { MilestoneFeedbackPayload } from '@/types/compound';

export const MILESTONE_EVENT_NAME = 'compoundos:milestone';

export type MilestoneFeedbackKind =
  | 'grand_slam'
  | 'shield_consumed'
  | 'level_up';

export interface MilestoneFeedbackItem {
  kind: MilestoneFeedbackKind;
  title: string;
  detail: string;
  badge: string;
}

/**
 * Map server milestone flags (grand_slam_triggered, shield_consumed, level_up)
 * into structured user-facing celebration/feedback cards.
 * Pure function (zero React/DOM imports) for deterministic unit testing.
 */
export function buildMilestoneFeedback(
  result: MilestoneFeedbackPayload | null | undefined,
): MilestoneFeedbackItem[] {
  if (!result || typeof result !== 'object') return [];

  const items: MilestoneFeedbackItem[] = [];

  if (result.grand_slam_triggered === true) {
    items.push({
      kind: 'grand_slam',
      title: '全满贯 +50 XP',
      detail: '今日四大核心支柱全部达成，已发放全满贯额外奖励 +50 XP',
      badge: '+50 XP',
    });
  }

  if (result.shield_consumed === true) {
    const remaining =
      typeof result.shield_remaining === 'number' &&
      Number.isFinite(result.shield_remaining)
        ? Math.max(0, Math.round(result.shield_remaining))
        : 0;
    const before = remaining + 1;
    items.push({
      kind: 'shield_consumed',
      title: `护盾已消耗 ${before}→${remaining}`,
      detail: `连胜护盾自动生效保住了当前连胜纪录（剩余护盾 ${remaining} 枚）`,
      badge: `${before}→${remaining}`,
    });
  }

  if (result.level_up === true) {
    const nextLevel =
      typeof result.level === 'number' &&
      Number.isFinite(result.level) &&
      result.level >= 2
        ? Math.round(result.level)
        : null;
    const prevLevel =
      typeof result.previous_level === 'number' &&
      Number.isFinite(result.previous_level) &&
      result.previous_level >= 1
        ? Math.round(result.previous_level)
        : nextLevel !== null
          ? Math.max(1, nextLevel - 1)
          : null;

    const levelTransition =
      prevLevel !== null && nextLevel !== null
        ? `Lv.${prevLevel}→Lv.${nextLevel}`
        : nextLevel !== null
          ? `Lv.${nextLevel}`
          : '等级提升';

    items.push({
      kind: 'level_up',
      title: `升级 ${levelTransition}`,
      detail:
        nextLevel !== null
          ? `复利经验突破门槛，已晋升至 Lv.${nextLevel}`
          : '复利经验突破门槛，解锁全新等级',
      badge: levelTransition,
    });
  }

  return items;
}

/**
 * Notify AppShell's centralized milestone feedback presenter from any business Tab.
 * Safe no-op during SSR or when no milestone flags are active.
 */
export function emitMilestoneFeedback(
  result: MilestoneFeedbackPayload | null | undefined,
): MilestoneFeedbackItem[] {
  const items = buildMilestoneFeedback(result);
  if (items.length > 0 && typeof window !== 'undefined') {
    try {
      window.dispatchEvent(
        new CustomEvent<MilestoneFeedbackPayload>(MILESTONE_EVENT_NAME, {
          detail: result ?? {},
        }),
      );
    } catch {
      // Ignore restricted environments
    }
  }
  return items;
}
