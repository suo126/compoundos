'use client';

import { useMemo } from 'react';
import {
  CARD_ECHO_LIMIT,
  findCardEcho,
  type EchoCardInput,
} from '@/lib/v2/card-echo';
import { useV2 } from './context';
import { useCardLinks } from './useCardLinks';
import { cx, relativeDay } from './ui';

/**
 * 知识卡片「关联回声」轻量区块：
 * - 无达标旧卡且无已连卡片时整块静默隐藏（return null）
 * - 已手动关联卡片置顶，支持单次点击「连起来」/「已连」双向切换
 */
export function CardEchoSection({
  target,
  onOpen,
  className,
  heading,
}: {
  target: EchoCardInput;
  onOpen?: (id: string) => void;
  className?: string;
  heading?: string;
}) {
  const { data, navigate, toast } = useV2();
  const { links, saving, toggle } = useCardLinks(toast);

  const cards = useMemo(() => data?.cards ?? [], [data?.cards]);
  const today = data?.today ?? null;

  const items = useMemo(
    () => findCardEcho(target, cards, links, CARD_ECHO_LIMIT),
    [target, cards, links],
  );

  if (items.length === 0) return null;

  const targetId = target.id?.trim() || null;
  const openCard = onOpen ?? ((id: string) => navigate('library', { cardId: id, section: 'cards' }));

  return (
    <section
      aria-label="关联回声"
      className={cx('mt-6 border-t border-v2-line pt-4', className)}
    >
      <h3 className="text-[13px] font-semibold text-v2-ink-3">
        {heading ?? '关联回声'}
      </h3>
      <ul className="mt-1 divide-y divide-v2-line">
        {items.map(({ card, linked }) => (
          <li key={card.id} className="flex min-h-11 items-center gap-2 py-0.5">
            <button
              type="button"
              onClick={() => openCard(card.id)}
              className="v2-serif-title flex h-11 min-h-11 min-w-0 flex-1 items-center justify-between gap-2 text-left text-[14px] text-v2-ink transition-colors hover:text-v2-accent"
            >
              <span className="min-w-0 flex-1 truncate">{card.title}</span>
              {today && (
                <span className="v2-ui v2-num shrink-0 whitespace-nowrap text-[12px] font-normal text-v2-ink-3">
                  {relativeDay(card.date, today)}
                </span>
              )}
            </button>
            {targetId && targetId !== card.id.trim() && (
              <button
                type="button"
                aria-pressed={linked}
                aria-label={
                  linked
                    ? `解除与「${card.title}」的关联`
                    : `连起来：${card.title}`
                }
                disabled={saving}
                onClick={() => void toggle(targetId, card.id)}
                className={cx(
                  'inline-flex h-11 min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full px-3 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-55',
                  linked
                    ? 'bg-v2-accent-soft text-v2-accent-ink hover:brightness-[0.97]'
                    : 'border border-v2-line text-v2-ink-2 hover:bg-v2-well hover:text-v2-ink',
                )}
              >
                {linked ? '已连' : '连起来'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
