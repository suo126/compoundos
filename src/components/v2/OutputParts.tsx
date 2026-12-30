'use client';

import type { KnowledgeCard } from '@/lib/v2/output';
import { cx, relativeDay } from './ui';

export function RelatedCardsList({
  cards,
  today,
  onOpen,
}: {
  cards: KnowledgeCard[];
  today: string | null;
  onOpen: (id: string) => void;
}) {
  if (cards.length === 0) return null;
  return (
    <div className="mt-6 border-t border-v2-line pt-4">
      <h3 className="text-[13px] font-semibold text-v2-ink-3">之前你也记过相关的</h3>
      <ul className="mt-1 divide-y divide-v2-line">
        {cards.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => onOpen(c.id)}
              className="flex h-11 w-full items-center justify-between gap-3 text-left"
            >
              <span className="v2-serif-title min-w-0 flex-1 truncate text-[14px] text-v2-ink hover:text-v2-accent">
                {c.title}
              </span>
              {today && (
                <span className="shrink-0 text-[12px] text-v2-ink-3">{relativeDay(c.date, today)}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function EditField({
  label,
  value,
  onChange,
  max,
  multiline,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  max: number;
  multiline?: boolean;
}) {
  const cls =
    'mt-1 block w-full rounded-[10px] border border-v2-line bg-v2-well px-3 py-2 leading-[1.55] text-v2-ink outline-none focus:border-v2-accent';
  return (
    <label className="block">
      <span className="text-[13px] font-semibold text-v2-ink-3">{label}</span>
      {multiline ? (
        <textarea value={value} maxLength={max} rows={3} onChange={(e) => onChange(e.target.value)} className={cx(cls, 'v2-serif resize-none')} />
      ) : (
        <input value={value} maxLength={max} onChange={(e) => onChange(e.target.value)} className={cx(cls, 'h-11')} />
      )}
    </label>
  );
}
