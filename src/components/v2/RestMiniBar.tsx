'use client';

import { Pause, Play, X } from 'lucide-react';
import { useGlobalRestTimer } from '@/lib/rest-timer-store';
import { cx } from './ui';

export function formatRest(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** 不在健身页时，组间休息还在走：在底部导航上方给一条细条，不打断当前页面 */
export function RestMiniBar({ onOpen }: { onOpen: () => void }) {
  const rest = useGlobalRestTimer();
  const { state } = rest;
  if (state.status === 'idle') return null;
  const done = state.status === 'done';

  return (
    <div className="v2-above-tabbar v2-rise fixed inset-x-4 z-30 mx-auto max-w-[420px] lg:left-auto lg:right-8 lg:mx-0 lg:w-[320px]">
      <div
        className={cx(
          'flex h-14 items-center gap-2 rounded-[16px] pl-4 pr-1.5 shadow-[var(--v2-shadow-pop)] ring-1 ring-v2-line',
          done ? 'bg-v2-accent text-v2-on-accent' : 'bg-v2-surface text-v2-ink',
        )}
      >
        <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          <span className={cx('text-[13px]', done ? '' : 'text-v2-ink-3')}>{done ? '休息结束' : '组间休息'}</span>
          {!done && <span className="v2-num text-[18px] font-semibold">{formatRest(state.remainingMs)}</span>}
          {state.exerciseName && (
            <span className={cx('truncate text-[13px]', done ? '' : 'text-v2-ink-2')}>
              {done ? `下一组 ${state.exerciseName}` : state.exerciseName}
            </span>
          )}
        </button>
        {!done && (
          <button
            type="button"
            aria-label={state.status === 'running' ? '暂停休息' : '继续休息'}
            onClick={rest.togglePauseResume}
            className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-v2-well"
          >
            {state.status === 'running' ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
          </button>
        )}
        <button
          type="button"
          aria-label="结束休息"
          onClick={rest.reset}
          className={cx('flex h-11 w-11 items-center justify-center rounded-full', done ? 'hover:bg-black/10' : 'hover:bg-v2-well')}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
