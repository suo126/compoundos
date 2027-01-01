'use client';

import { Pause, Play, Square, Timer } from 'lucide-react';
import {
  formatElapsedClockMs,
  usePomodoroElapsedMs,
  usePomodoroRemainingMs,
  type PomodoroState,
} from '@/lib/pomodoro-store';
import { TIMER_KINDS, timerLabelForPillar } from '@/lib/v2/output';
import { useV2 } from './context';
import { Button, Chip, Sheet, cx } from './ui';

const PRESETS = [25, 45, 60] as const;

function useClock(state: PomodoroState, active = true): string {
  const remaining = usePomodoroRemainingMs(state, active && state.mode === 'countdown');
  const elapsed = usePomodoroElapsedMs(state, active && state.mode === 'stopwatch');
  return formatElapsedClockMs(state.mode === 'countdown' ? remaining + 999 : elapsed);
}

/** 顶栏 / 侧栏里的计时胶囊：空闲时是入口，运行时显示实时读数；当 DynamicPill 已显示计时时可 hideClock 去重 */
export function TimerPill({
  variant,
  hideClock = false,
}: {
  variant: 'header' | 'rail';
  hideClock?: boolean;
}) {
  const { pomodoro, openTimer } = useV2();
  const { state } = pomodoro;
  const label = timerLabelForPillar(state.pillar);
  const isActive = state.status === 'running' || state.status === 'paused';
  const done = state.status === 'completed';
  const clock = useClock(state, !(hideClock && isActive));

  if (variant === 'rail') {
    if (hideClock && isActive) {
      return (
        <button
          type="button"
          onClick={openTimer}
          aria-label="打开计时器"
          className="v2-tactile-btn flex h-14 items-center gap-3 rounded-[18px] bg-v2-surface px-3.5 text-left shadow-[var(--v2-shadow-subtle)] transition-colors hover:bg-v2-well"
        >
          <Timer aria-hidden className="h-[18px] w-[18px] text-v2-terra" strokeWidth={1.8} />
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] text-v2-ink-3">
              {state.status === 'paused' ? `${label} · 已暂停` : `${label} · 计时中`}
            </span>
            <span className="block text-[15px] font-semibold text-v2-ink">打开计时器</span>
          </span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={openTimer}
        className={cx(
          'flex h-14 items-center gap-3 rounded-[18px] px-3.5 text-left transition-colors',
          isActive || done
            ? 'bg-v2-surface shadow-[var(--v2-shadow-subtle)]'
            : 'border border-dashed border-v2-line bg-v2-well text-v2-ink-2 hover:text-v2-ink',
        )}
      >
        <Timer
          aria-hidden
          className={cx(
            'h-[18px] w-[18px]',
            isActive ? 'text-v2-terra' : done ? 'text-v2-forest' : 'text-v2-ink-3',
          )}
          strokeWidth={1.8}
        />
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] text-v2-ink-3">
            {isActive ? (state.status === 'paused' ? `${label} · 已暂停` : label) : done ? `${label} · 完成` : '计时'}
          </span>
          <span className="v2-num block text-[16px] font-semibold text-v2-ink">
            {isActive || done ? clock : '读书 / 单词 / 编程'}
          </span>
        </span>
      </button>
    );
  }

  if (hideClock && isActive) {
    return (
      <button
        type="button"
        onClick={openTimer}
        aria-label="打开计时器"
        title="打开计时器"
        className="v2-tactile-btn inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-v2-well text-v2-ink-2 hover:text-v2-ink"
      >
        <Timer aria-hidden className="h-4 w-4" strokeWidth={1.8} />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={openTimer}
      aria-label={isActive ? `${label}计时 ${clock}，打开计时器` : '打开计时器'}
      className={cx(
        'inline-flex h-11 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-medium transition-colors',
        isActive
          ? 'bg-v2-terra-soft text-v2-accent-ink'
          : done
            ? 'bg-v2-forest-soft text-v2-forest'
            : 'bg-v2-well text-v2-ink-2 hover:text-v2-ink',
      )}
    >
      {isActive ? (
        <>
          <span aria-hidden className={cx('h-1.5 w-1.5 rounded-full bg-v2-terra', state.status === 'running' && 'animate-pulse')} />
          <span>{label}</span>
          <span className="v2-num font-semibold">{clock}</span>
        </>
      ) : done ? (
        <span>{label}完成</span>
      ) : (
        <>
          <Timer aria-hidden className="h-4 w-4" strokeWidth={1.8} />
          计时
        </>
      )}
    </button>
  );
}

export function TimerSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { pomodoro, navigate } = useV2();
  const { state } = pomodoro;
  const clock = useClock(state, open);
  const idle = state.status === 'idle';
  const running = state.status === 'running';
  const paused = state.status === 'paused';
  const done = state.status === 'completed';
  const label = timerLabelForPillar(state.pillar);
  const completedMinutes = Math.max(1, Math.round(state.elapsedMs / 60_000));

  return (
    <Sheet open={open} onClose={onClose} title="计时">
      <div className="flex flex-col gap-6 pt-2">
        <div role="radiogroup" aria-label="在学什么" className="grid grid-cols-3 gap-1.5 rounded-full bg-v2-well p-1">
          {TIMER_KINDS.map((k) => {
            const selected = state.pillar === k.pillar;
            return (
              <button
                key={k.pillar}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={!idle}
                onClick={() => pomodoro.setPillar(k.pillar)}
                className={cx(
                  'h-11 rounded-full text-[15px] font-medium transition-colors disabled:cursor-not-allowed',
                  selected ? 'bg-v2-surface text-v2-ink shadow-[var(--v2-shadow-subtle)]' : 'text-v2-ink-2',
                  !idle && !selected && 'opacity-40',
                )}
              >
                {k.label}
              </button>
            );
          })}
        </div>

        <div className="text-center">
          <div
            className={cx(
              'v2-num text-[64px] font-semibold leading-none tracking-[-0.03em]',
              done ? 'text-v2-forest' : running ? 'text-v2-terra' : 'text-v2-ink',
            )}
          >
            {clock}
          </div>
          <p className="mt-3 text-[14px] text-v2-ink-3">
            {idle && (state.mode === 'stopwatch' ? '正计时，学完点结束' : `${state.durationMinutes} 分钟倒计时`)}
            {running && `${label}中`}
            {paused && '已暂停'}
            {done &&
              (pomodoro.syncError
                ? '本次时长还没同步上去'
                : pomodoro.settling
                  ? '正在记录时长…'
                  : `${label} ${completedMinutes} 分钟，已记入本周时长`)}
          </p>
        </div>

        {idle && (
          <div className="flex flex-wrap justify-center gap-2">
            {PRESETS.map((m) => (
              <Chip
                key={m}
                selected={state.mode === 'countdown' && state.durationMinutes === m}
                onClick={() => {
                  if (state.mode === 'stopwatch') pomodoro.setMode('countdown');
                  pomodoro.setDuration(m);
                }}
              >
                {m} 分
              </Chip>
            ))}
            <Chip selected={state.mode === 'stopwatch'} onClick={() => pomodoro.setMode('stopwatch')}>
              正计时
            </Chip>
          </div>
        )}

        <div className="flex gap-3">
          {idle && (
            <Button size="lg" block icon={<Play className="h-4 w-4" />} onClick={() => pomodoro.start()}>
              开始
            </Button>
          )}
          {(running || paused) && (
            <>
              <Button
                size="lg"
                variant="secondary"
                block
                icon={running ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                onClick={() => (running ? pomodoro.pause() : pomodoro.start())}
              >
                {running ? '暂停' : '继续'}
              </Button>
              <Button size="lg" block icon={<Square className="h-4 w-4" />} onClick={() => pomodoro.finishEarly()}>
                结束
              </Button>
            </>
          )}
          {done && (
            <>
              {pomodoro.syncError ? (
                <Button size="lg" variant="secondary" block loading={pomodoro.settling} onClick={() => void pomodoro.retrySettlement()}>
                  重试同步
                </Button>
              ) : (
                <Button
                  size="lg"
                  variant="secondary"
                  block
                  onClick={() => {
                    pomodoro.dismissCompleted();
                    onClose();
                  }}
                >
                  好
                </Button>
              )}
              <Button
                size="lg"
                block
                onClick={() => {
                  if (!pomodoro.syncError) pomodoro.dismissCompleted();
                  onClose();
                  navigate('output');
                }}
              >
                写一条输出
              </Button>
            </>
          )}
        </div>
        {(running || paused) && (
          <p className="-mt-2 text-center text-[13px] text-v2-ink-3">不到 1 分钟结束不计时</p>
        )}
      </div>
    </Sheet>
  );
}
