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
    <div className="mt-2">
      <span id="v2-mood-label" className="sr-only">
        今日状态
      </span>
      <div
        role="group"
        aria-labelledby="v2-mood-label"
        className="grid grid-cols-4 gap-1.5"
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
              className="group inline-flex min-h-11 min-w-11 w-full items-center justify-center rounded-full transition-colors"
            >
              <span
                className={cx(
                  'inline-flex h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-1.5 text-[12px] leading-none transition-colors',
                  selected
                    ? 'bg-v2-accent-soft font-medium text-v2-accent-ink ring-1 ring-v2-accent'
                    : 'bg-v2-well text-v2-ink-2 group-hover:brightness-[0.97]',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cx('h-2 w-2 shrink-0 rounded-full', option.dotClass)}
                />
                <span>{option.label}</span>
              </span>
            </button>
          );
        })}
      </div>
      {selectedMood !== null && (
        <p
          role="status"
          aria-live="polite"
          className="mt-0.5 text-[11.5px] leading-4 text-v2-ink-3"
        >
          已轻记
        </p>
      )}
    </div>
  );
}
