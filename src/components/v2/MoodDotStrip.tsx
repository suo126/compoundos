'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
  MOOD_CHANGE_EVENT,
  MOOD_OPTIONS,
  MOOD_STORAGE_KEY,
  getMood,
  toggleMood,
  type MoodId,
} from '@/lib/v2/mood';
import { cx } from './ui';

function subscribeMood(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handleCustom = () => onStoreChange();
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === MOOD_STORAGE_KEY) {
      onStoreChange();
    }
  };
  window.addEventListener(MOOD_CHANGE_EVENT, handleCustom);
  window.addEventListener('storage', handleStorage);
  return () => {
    window.removeEventListener(MOOD_CHANGE_EVENT, handleCustom);
    window.removeEventListener('storage', handleStorage);
  };
}

function getServerMood(): MoodId | null {
  return null;
}

/**
 * 零内疚微记录：今日状态 / 精力色块行。
 * 极轻可选、单选可再点取消、无额外边框盒、触控目标 ≥44×44px、零硬编码色值。
 */
export function MoodDotStrip({ today }: { today: string }) {
  const getSnapshot = useCallback(() => getMood(today), [today]);
  const selectedMood = useSyncExternalStore(subscribeMood, getSnapshot, getServerMood);

  const handleToggle = (id: MoodId) => {
    toggleMood(today, id);
  };

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-0.5 gap-y-0.5">
      <span
        id="v2-mood-label"
        className="mr-1 text-[12px] font-medium leading-4 text-v2-ink-3"
      >
        今日状态
      </span>
      <div
        role="group"
        aria-labelledby="v2-mood-label"
        className="flex flex-wrap items-center gap-x-0.5 gap-y-0.5"
      >
        {MOOD_OPTIONS.map((option) => {
          const selected = selectedMood === option.id;
          return (
            <button
              key={option.id}
              type="button"
              aria-pressed={selected}
              aria-label={option.aria}
              onClick={() => handleToggle(option.id)}
              className="group inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full px-0.5 transition-colors"
            >
              <span
                className={cx(
                  'inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] leading-none transition-colors',
                  selected
                    ? 'bg-v2-accent-soft font-medium text-v2-accent-ink ring-1 ring-v2-accent'
                    : 'text-v2-ink-3 group-hover:bg-v2-well group-hover:text-v2-ink-2',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cx('h-2.5 w-2.5 shrink-0 rounded-full', option.dotClass)}
                />
                <span>{option.label}</span>
              </span>
            </button>
          );
        })}
      </div>
      {selectedMood !== null && (
        <span
          role="status"
          aria-live="polite"
          className="ml-1 text-[12px] leading-4 text-v2-ink-3"
        >
          已轻记
        </span>
      )}
    </div>
  );
}
