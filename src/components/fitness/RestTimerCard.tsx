'use client';

import { memo, useEffect, useId, useRef } from 'react';
import {
  BellRing,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { useWorkbenchPreferences } from '@/lib/preferences';
import { testTimerChime } from '@/lib/ui-meta';
import { formatRestClockMs } from '@/lib/fitness-meta';
import {
  consumeGlobalRestTrigger,
  syncGlobalRestRecommendedSeconds,
  useGlobalRestTimer,
  type RestTimerTrigger,
} from '@/lib/rest-timer-store';

export type { RestTimerTrigger };

const REST_PRESETS_SECONDS = [60, 90, 120, 180] as const;

const DIAL_CENTER = 100;
const DIAL_ARC_RADIUS = 74;
const DIAL_ARC_CIRCUMFERENCE = 2 * Math.PI * DIAL_ARC_RADIUS;

interface DialTick {
  index: number;
  isMajor: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const CHRONOGRAPH_TICKS: readonly DialTick[] = Array.from({ length: 60 }, (_, index) => {
  const isMajor = index % 5 === 0;
  const angleRad = ((index * 6 - 90) * Math.PI) / 180;
  const rInner = isMajor ? 81.5 : 85.5;
  const rOuter = 91;
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return {
    index,
    isMajor,
    x1: Math.round((DIAL_CENTER + cos * rInner) * 100) / 100,
    y1: Math.round((DIAL_CENTER + sin * rInner) * 100) / 100,
    x2: Math.round((DIAL_CENTER + cos * rOuter) * 100) / 100,
    y2: Math.round((DIAL_CENTER + sin * rOuter) * 100) / 100,
  };
});

interface RestTimerCardProps {
  externalTrigger?: RestTimerTrigger | null;
  recommendedSeconds?: number | null;
  recommendedExerciseName?: string | null;
  autoRestAfterLog: boolean;
  compact?: boolean;
  /** 手机端 (< lg) 由 AppShell 顶层单一活动位 GlobalMobileRestBar 承载，桌面端呈现完整 60 刻度表盘 */
  mobileStickyBar?: boolean;
  /** 是否在弹窗中渲染（供 GlobalMobileRestBar 展开完整表盘使用） */
  inModal?: boolean;
  onCloseModal?: () => void;
  onToggleAutoRest: () => void;
  onRestFinished?: () => void;
}

export const RestTimerCard = memo(function RestTimerCard({
  externalTrigger,
  recommendedSeconds = null,
  recommendedExerciseName = null,
  autoRestAfterLog,
  compact = false,
  mobileStickyBar = false,
  inModal = false,
  onCloseModal,
  onToggleAutoRest,
  onRestFinished,
}: RestTimerCardProps) {
  const prefs = useWorkbenchPreferences();
  const defaultRestSeconds = Math.max(
    15,
    Math.min(600, Math.round(prefs.fitness_default_rest_seconds || 90)),
  );

  const uid = useId().replace(/:/g, '');
  const coralGradId = `chrono-coral-${uid}`;
  const mintGradId = `chrono-mint-${uid}`;
  const mangoGradId = `chrono-mango-${uid}`;

  const {
    state,
    togglePauseResume: handlePauseOrResume,
    reset: handleReset,
    adjustSeconds: handleAdjustSeconds,
    selectPreset: handleSelectPreset,
    toggleMute: handleToggleMute,
  } = useGlobalRestTimer({ onFinished: onRestFinished });

  const lastSyncedRecRef = useRef<string | null>(null);

  useEffect(() => {
    if (!externalTrigger) return;
    consumeGlobalRestTrigger(externalTrigger);
  }, [externalTrigger]);

  // 切换动作时，同步该动作推荐休息秒数到全局 Store（运行/暂停态不打断当前倒计时）
  useEffect(() => {
    const syncKey = recommendedSeconds
      ? `rec::${recommendedExerciseName ?? ''}::${recommendedSeconds}`
      : `default::${defaultRestSeconds}`;
    if (lastSyncedRecRef.current === syncKey) return;
    lastSyncedRecRef.current = syncKey;
    syncGlobalRestRecommendedSeconds(
      recommendedSeconds,
      recommendedExerciseName,
      defaultRestSeconds,
    );
  }, [recommendedSeconds, recommendedExerciseName, defaultRestSeconds]);

  const totalMs = Math.max(1000, state.totalSeconds * 1000);
  const isRunning = state.status === 'running';
  const isPaused = state.status === 'paused';
  const isDone = state.status === 'done';
  const isFinalTenSeconds = isRunning && state.remainingMs <= 10_000;

  // Remaining-time sweep: full Coral arc when ready, sweeps smoothly down while running,
  // locks to full celebratory Mint arc when completed.
  const dialFraction = isDone
    ? 1
    : state.status === 'idle'
      ? 1
      : Math.max(0.015, Math.min(1, state.remainingMs / totalMs));

  const dashOffset =
    Math.round(DIAL_ARC_CIRCUMFERENCE * (1 - dialFraction) * 100) / 100;

  const activeStrokeUrl = isDone
    ? `url(#${mintGradId})`
    : isFinalTenSeconds
      ? `url(#${mangoGradId})`
      : `url(#${coralGradId})`;

  const litTickCount = Math.round(dialFraction * 60);

  const renderFullCard = (inModal = false) => (
    <section
      aria-label="组间休息倒计时"
      className={`${inModal ? '' : 'tactile-card rounded-[20px]'} relative transition ${
        inModal
          ? 'p-4 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))]'
          : compact
            ? 'p-2.5 wide:p-3'
            : 'p-4 sm:p-5'
      } ${
        !inModal && isDone
          ? 'ring-1 ring-mint-accent/60'
          : !inModal && isFinalTenSeconds
            ? 'ring-1 ring-amber-accent/60'
            : ''
      }`}
    >
      {/* Compact Tactile Top Bar (Always 1 line in compact mode) */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <h2 className="shrink-0 text-sm font-bold tracking-tight text-ink">
            组间休息
          </h2>

          {isRunning ? (
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                isFinalTenSeconds
                  ? 'bg-amber-accent/14 text-amber-ink'
                  : 'bg-coral-accent/14 text-coral-ink'
              }`}
            >
              <span
                className={`live-pulse-dot h-1.5 w-1.5 rounded-full ${
                  isFinalTenSeconds
                    ? 'bg-amber-accent text-amber-ink'
                    : 'bg-coral-accent text-coral-ink'
                }`}
              />
              {isFinalTenSeconds ? '10s' : '计时'}
            </span>
          ) : isDone ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-mint-accent/16 px-2 py-0.5 text-[10.5px] font-bold text-mint-ink">
              开下一组
            </span>
          ) : isPaused ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-accent/12 px-2 py-0.5 text-[10.5px] font-semibold text-amber-ink">
              暂停
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-ink-muted">
              <span className="h-1.5 w-1.5 rounded-full bg-mint-accent/75" />
              待命
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => testTimerChime()}
            aria-label="试听提示音"
            title="试听提示音（同步解锁 iOS 音频）"
            className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11px] font-semibold text-ink sm:h-8 sm:min-h-0 sm:min-w-0"
          >
            <BellRing className="h-3.5 w-3.5 text-amber-ink" />
            <span className="hidden sm:inline">试听</span>
          </button>

          <button
            type="button"
            onClick={onToggleAutoRest}
            aria-pressed={autoRestAfterLog}
            title="记完一组后自动启动组间倒计时"
            className={`inline-flex min-h-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11px] font-semibold transition active:translate-y-[1px] sm:h-8 sm:min-h-0 ${
              autoRestAfterLog
                ? 'bg-amber-accent/16 text-amber-ink ring-1 ring-amber-accent/45'
                : 'btn-secondary text-ink-2'
            }`}
          >
            <Zap className="h-3 w-3" />
            <span>自启</span>
          </button>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={state.muted ? '开启提示音' : '静音提示音'}
            title={
              state.muted
                ? '提示音已静音（点击开启）· iPhone 侧边静音拨片会静音网页提示音'
                : '提示音已开启（点击静音）· 锁屏零丢秒'
            }
            className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11px] font-semibold sm:h-8 sm:min-h-0 sm:min-w-0"
          >
            {state.muted ? (
              <VolumeX className="h-3.5 w-3.5 text-ink-muted" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 text-mint-ink" />
            )}
            <span className="hidden sm:inline">
              {state.muted ? '静音' : '铃声'}
            </span>
          </button>

          {inModal && onCloseModal && (
            <button
              type="button"
              onClick={onCloseModal}
              aria-label="关闭组间休息表盘"
              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-ink-2 hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Bespoke 60-Tick Circular Chronograph Dial (Click dial to Start / Pause) */}
      <div className={compact && !inModal ? 'mt-1.5 flex justify-center wide:mt-2' : 'mt-3 flex justify-center'}>
        <button
          type="button"
          onClick={handlePauseOrResume}
          aria-label={
            isRunning
              ? '暂停组间休息倒计时'
              : isPaused
                ? '继续组间休息倒计时'
                : `开始 ${state.presetSeconds} 秒组间休息倒计时`
          }
          title={isRunning ? '点击表盘暂停' : '点击表盘开始计时'}
          className={`group relative flex cursor-pointer items-center justify-center rounded-full bg-well p-1 shadow-[inset_0_2px_6px_rgba(29,62,66,0.07)] ring-1 ring-hairline transition hover:ring-hairline-strong active:scale-[0.985] dark:shadow-[inset_0_3px_10px_rgba(0,0,0,0.58),0_1px_0_rgba(255,255,255,0.08)] dark:ring-white/[0.08] ${
            compact && !inModal
              ? 'h-[88px] w-[88px] wide:h-[104px] wide:w-[104px]'
              : inModal
                ? 'h-[172px] w-[172px]'
                : 'h-[196px] w-[196px]'
          }`}
        >
          <svg
            viewBox="0 0 200 200"
            className={`select-none ${
              compact && !inModal
                ? 'h-[80px] w-[80px] wide:h-[96px] wide:w-[96px]'
                : inModal
                  ? 'h-[164px] w-[164px]'
                  : 'h-[188px] w-[188px]'
            }`}
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={coralGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#E07A5F" />
                <stop offset="100%" stopColor="#C96045" />
              </linearGradient>
              <linearGradient id={mintGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#4B8B73" />
                <stop offset="100%" stopColor="#3E7F68" />
              </linearGradient>
              <linearGradient id={mangoGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#F0BC68" />
                <stop offset="100%" stopColor="#E6A94D" />
              </linearGradient>
            </defs>

            {/* Recessed Dial Well Background */}
            <circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={96}
              fill="var(--bg-well)"
              stroke="var(--border-subtle)"
              strokeWidth="1"
            />

            {/* Subtle Ambient Core Sheen */}
            <circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={62}
              fill={
                isDone
                  ? 'rgba(75, 139, 115, 0.1)'
                  : isRunning
                    ? isFinalTenSeconds
                      ? 'rgba(230, 169, 77, 0.12)'
                      : 'rgba(224, 122, 95, 0.1)'
                    : 'rgba(29, 62, 66, 0.03)'
              }
            />

            {/* 60 Radial Chronograph Tick Marks (Major ticks every 5) */}
            <g>
              {CHRONOGRAPH_TICKS.map((tick) => {
                const isLit = isDone || tick.index < litTickCount;
                const strokeColor = isDone
                  ? tick.isMajor
                    ? 'var(--tone-mint)'
                    : 'rgba(75, 139, 115, 0.45)'
                  : isLit
                    ? isFinalTenSeconds
                      ? tick.isMajor
                        ? 'var(--tone-amber)'
                        : 'rgba(230, 169, 77, 0.48)'
                      : tick.isMajor
                        ? 'var(--tone-coral)'
                        : 'rgba(130, 148, 152, 0.42)'
                    : tick.isMajor
                      ? 'rgba(120, 138, 144, 0.36)'
                      : 'rgba(120, 138, 144, 0.16)';

                return (
                  <line
                    key={tick.index}
                    x1={tick.x1}
                    y1={tick.y1}
                    x2={tick.x2}
                    y2={tick.y2}
                    stroke={strokeColor}
                    strokeWidth={tick.isMajor ? 2 : 1.15}
                    strokeLinecap="round"
                  />
                );
              })}
            </g>

            {/* Recessed Progress Track */}
            <circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={DIAL_ARC_RADIUS}
              fill="none"
              stroke="var(--border-subtle)"
              strokeWidth="6.5"
            />

            {/* Sweeping Rounded-Cap Chronograph Arc */}
            <circle
              cx={DIAL_CENTER}
              cy={DIAL_CENTER}
              r={DIAL_ARC_RADIUS}
              fill="none"
              stroke={activeStrokeUrl}
              strokeWidth="6.5"
              strokeLinecap="round"
              strokeDasharray={DIAL_ARC_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              transform={`rotate(-90 ${DIAL_CENTER} ${DIAL_CENTER})`}
              className="transition-[stroke-dashoffset] duration-200 ease-linear"
            />
          </svg>

          {/* Centered Countdown Readout & Exercise Telemetry (≥8px clearance inside arc) */}
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
            <span
              className={`font-mono font-bold leading-none tracking-[-0.03em] tabular-nums transition-colors ${
                compact && !inModal
                  ? 'text-[15.5px] wide:text-[18px]'
                  : 'text-[30px]'
              } ${
                isDone
                  ? 'text-mint-ink'
                  : isFinalTenSeconds
                    ? 'text-amber-ink'
                    : 'text-ink'
              }`}
            >
              {formatRestClockMs(state.remainingMs)}
            </span>

            <span
              className={`max-w-[76px] truncate font-mono font-semibold tracking-tight tabular-nums text-ink-2 ${
                compact && !inModal ? 'mt-1 text-[9px] wide:text-[9.5px]' : 'mt-1.5 max-w-[112px] text-[10px]'
              }`}
            >
              {compact && !inModal ? (
                recommendedSeconds ? (
                  <span className="text-amber-ink">推 {recommendedSeconds}s</span>
                ) : (
                  <span>目标 {state.totalSeconds}s</span>
                )
              ) : (
                <>
                  目标 {state.totalSeconds}s
                  {recommendedSeconds ? (
                    <span className="text-amber-ink"> · 推 {recommendedSeconds}s</span>
                  ) : (
                    <span className="text-ink-muted"> · 默 {defaultRestSeconds}s</span>
                  )}
                </>
              )}
            </span>

            {(!compact || inModal) && (
              <span className="mt-0.5 max-w-[114px] truncate text-[9.5px] font-medium text-ink-muted">
                {isDone
                  ? '组休完成 · 点击重开'
                  : isRunning
                    ? '点击表盘暂停'
                    : isPaused
                      ? '已暂停 · 点击继续'
                      : recommendedExerciseName
                        ? `${recommendedExerciseName} · 点击开始`
                        : '点击表盘开始'}
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Tactile 4-Preset Row */}
      <div className={compact ? 'mt-1.5 grid grid-cols-4 gap-1.5 wide:mt-2' : 'mt-3.5 grid grid-cols-4 gap-2'}>
        {REST_PRESETS_SECONDS.map((sec) => {
          const isSelectedPreset = state.presetSeconds === sec;
          const isRecommended = recommendedSeconds === sec;
          return (
            <button
              key={sec}
              type="button"
              onClick={() => handleSelectPreset(sec)}
              aria-pressed={isSelectedPreset}
              title={
                isRecommended
                  ? `当前动作推荐组休 ${sec} 秒`
                  : `设定组间休息为 ${sec} 秒`
              }
              className={`relative flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-lg font-mono text-xs font-bold tabular-nums transition active:translate-y-[1px] sm:min-h-0 sm:min-w-0 ${
                compact ? 'sm:h-8 wide:h-9' : 'sm:h-9'
              } ${
                isSelectedPreset
                  ? 'bg-amber-accent/16 text-amber-ink ring-1 ring-amber-accent/45 dark:shadow-[inset_0_1px_0_rgba(255,235,180,0.18)]'
                  : 'btn-secondary text-ink-2'
              }`}
            >
              <span>{sec}s</span>
              {isRecommended && (
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-coral-accent"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* 3D-Lip Playback & Fine-Tune Keycaps (-15s / Start-Pause / +15s / Reset) */}
      <div className={compact ? 'mt-1.5 flex items-center gap-1.5 wide:mt-2' : 'mt-2.5 flex items-center gap-1.5'}>
        <button
          type="button"
          onClick={() => handleAdjustSeconds(-15)}
          disabled={state.status === 'idle' || state.status === 'done'}
          aria-label="减少 15 秒"
          title="减少 15 秒"
          className={`btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-0.5 whitespace-nowrap rounded-lg px-2.5 font-mono text-xs font-bold tabular-nums sm:min-h-0 sm:min-w-0 ${compact ? 'sm:h-8 wide:h-9' : 'sm:h-10'}`}
        >
          <Minus className="h-3 w-3" />
          <span>15s</span>
        </button>

        <button
          type="button"
          onClick={handlePauseOrResume}
          className={`inline-flex min-h-[40px] min-w-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-bold sm:min-h-0 sm:min-w-0 ${compact ? 'sm:h-8 wide:h-9' : 'sm:h-10'} ${
            isRunning ? 'btn-mint' : 'btn-primary'
          }`}
        >
          {isRunning ? (
            <>
              <Pause className="h-3.5 w-3.5 fill-current" />
              <span>暂停</span>
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>{isPaused ? '继续' : '开始'}</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleAdjustSeconds(15)}
          aria-label="增加 15 秒"
          title="增加 15 秒"
          className={`btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-0.5 whitespace-nowrap rounded-lg px-2.5 font-mono text-xs font-bold tabular-nums sm:min-h-0 sm:min-w-0 ${compact ? 'sm:h-8 wide:h-9' : 'sm:h-10'}`}
        >
          <Plus className="h-3 w-3" />
          <span>15s</span>
        </button>

        <button
          type="button"
          onClick={handleReset}
          aria-label="重置倒计时"
          title="重置归零"
          className={`btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold text-ink-2 sm:min-h-0 sm:min-w-0 ${compact ? 'sm:h-8 wide:h-9' : 'sm:h-10'}`}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>归零</span>
        </button>
      </div>

      {(!compact || inModal) && (
        <p className="mt-3 text-center text-[11px] leading-relaxed text-ink-muted">
          {!prefs.timer_sound_enabled && !prefs.timer_vibration_enabled
            ? '提示音与震动已在设置中关闭 · 锁屏零丢秒'
            : !prefs.timer_sound_enabled
              ? '提示音已在设置中关闭 · 震动提醒已开启 · 锁屏零丢秒'
              : 'iPhone 开启侧边静音拨片时网页音会被静音 · 锁屏零丢秒'}
        </p>
      )}
    </section>
  );

  if (mobileStickyBar) {
    return <div className="hidden lg:block">{renderFullCard(false)}</div>;
  }

  return renderFullCard(inModal);
});
