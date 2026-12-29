'use client';

import type { Dispatch, FormEvent, SetStateAction } from 'react';
import {
  AlertCircle,
  Check,
  Clock3,
  Eye,
  Flame,
  Loader2,
  Maximize2,
  Minus,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Volume2,
  Zap,
} from 'lucide-react';
import type {
  Pillar,
  StartFocusOptions,
  SyncStatus,
  TabCommonProps,
  VocabCard,
  VocabDeckKey,
} from '@/types/compound';
import type { ResolvedTabBadge } from '@/lib/pillar-badges';
import type { EnglishSubTab } from '@/lib/subtab-memory';
import { V12_PAGE_BENTO_BLUEPRINTS } from '@/lib/page-registry';
import {
  VOCAB_DECK_META,
  computeNextSrsStep,
  getVocabStageLabel,
} from '@/lib/vocab-utils';
import { AiLaunchBar } from '@/components/AiLaunchBar';
import { SyncStatusBadges } from '@/components/SyncStatusBadges';
import { PastelBentoGrid } from '@/components/page-chrome/PastelBentoGrid';
import { stepNumericField, type EnglishMiningPanel } from './english-constants';

export interface SprintUnsettledBatch {
  reviewed: number;
  know: number;
  forgot: number;
}

export interface EnglishWarmupViewProps {
  allCardsCount: number;
  sentenceWarmupCards: VocabCard[];
  sentenceWarmupPrompt: string;
  currentSprintCard: VocabCard | null;
  sprintRemainingCount: number;
  sprintFlipped: boolean;
  setSprintFlipped: Dispatch<SetStateAction<boolean>>;
  sprintSubmitting: 'know' | 'forgot' | null;
  sprintSettling: boolean;
  sprintSettleError: string | null;
  sprintCombo: number;
  sprintMaxCombo: number;
  sprintSessionReviewed: number;
  sprintSessionXp: number;
  sprintUnsettled: SprintUnsettledBatch;
  onSettleInlineSprint: (
    batch: SprintUnsettledBatch,
    extraCardXp?: number,
    comboSnapshot?: number,
  ) => Promise<number | void>;
  onStartFlashcards: (deckKey: VocabDeckKey | 'all') => void;
  onSpeakWord: (text: string) => void;
  onRateInlineSprint: (rating: 'know' | 'forgot') => Promise<void>;
  onRestartInlineSprint: () => void;
  bbdcWords: string;
  setBbdcWordsDraft: Dispatch<SetStateAction<string | null>>;
  bbdcMinutes: string;
  setBbdcMinutesDraft: Dispatch<SetStateAction<string | null>>;
  defaultQuickWords: number;
  defaultQuickMinutes: number;
  defaultDrawCount: number;
  submittingBbdc: boolean;
  bbdcSyncStatus: SyncStatus | null;
  onQuickLogBbdc: (e: FormEvent<HTMLFormElement>) => Promise<void>;
  totalVocabCount: number;
  totalMasteredCount: number;
  totalDueCount: number;
  labTabBadge: ResolvedTabBadge;
  onSelectMiningPanel: (panel: EnglishMiningPanel) => void;
  onSelectSubView: (view: EnglishSubTab) => void;
  onStartFocus: (
    pillar: Pillar,
    minutes?: number,
    options?: StartFocusOptions,
  ) => void;
  onOpenCheckout: TabCommonProps['onOpenCheckout'];
  onToast: TabCommonProps['onToast'];
}

export function EnglishWarmupView({
  allCardsCount,
  sentenceWarmupCards,
  sentenceWarmupPrompt,
  currentSprintCard,
  sprintRemainingCount,
  sprintFlipped,
  setSprintFlipped,
  sprintSubmitting,
  sprintSettling,
  sprintSettleError,
  sprintCombo,
  sprintMaxCombo,
  sprintSessionReviewed,
  sprintSessionXp,
  sprintUnsettled,
  onSettleInlineSprint,
  onStartFlashcards,
  onSpeakWord,
  onRateInlineSprint,
  onRestartInlineSprint,
  bbdcWords,
  setBbdcWordsDraft,
  bbdcMinutes,
  setBbdcMinutesDraft,
  defaultQuickWords,
  defaultQuickMinutes,
  defaultDrawCount,
  submittingBbdc,
  bbdcSyncStatus,
  onQuickLogBbdc,
  totalVocabCount,
  totalMasteredCount,
  totalDueCount,
  labTabBadge,
  onSelectMiningPanel,
  onSelectSubView,
  onStartFocus,
  onOpenCheckout,
  onToast,
}: EnglishWarmupViewProps) {
  return (
    <div
      role="tabpanel"
      id="english-view-panel-warmup"
      aria-labelledby="english-view-tab-warmup"
      className="min-w-0 space-y-2 wide:space-y-3"
    >
      {/* Warmup Card + Inline 1-Minute Sprint (side-by-side on xl when cards exist) */}
      <div
        className={
          allCardsCount > 0
            ? 'grid grid-cols-1 gap-3 xl:grid-cols-2 xl:items-stretch'
            : 'space-y-2.5'
        }
      >
        {/* Sentence Mining + Shadowing 2-Min Warmup Card */}
        <section
          aria-label="今日 2 分钟语境热身"
          className="tactile-hero-card flex min-w-0 flex-col justify-between gap-2.5 rounded-[20px] p-3 wide:gap-3 wide:p-3"
        >
          <div className="space-y-1.5 wide:space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 shrink-0 text-amber-ink" />
                <h2 className="text-sm font-bold text-ink">
                  今日 2 分钟语境热身
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onStartFocus('english', 2)}
                className="btn-mango inline-flex min-h-[40px] items-center gap-1 whitespace-nowrap rounded-lg px-3 text-[11px] font-extrabold sm:min-h-[30px]"
              >
                <Play className="h-2.5 w-2.5 fill-current" />
                <span>2m 破冰</span>
              </button>
            </div>
            <p className="text-xs text-ink-2">
              从原句/听力挖 3–5 个高价值表达并开口造句，直接发给 AI 纠偏结账。
            </p>
            {sentenceWarmupCards.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {sentenceWarmupCards.map((c) => (
                  <span
                    key={c.id}
                    title={c.example || c.meaning || c.word}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                      c.example
                        ? 'bg-mint-accent/14 text-mint-ink'
                        : 'bg-[var(--v13-tonal-well)] text-ink-2'
                    }`}
                  >
                    <span>{c.word}</span>
                    {c.example && (
                      <span className="text-[10px] font-normal text-mint-ink">
                        含原句
                      </span>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>

          <AiLaunchBar
            prompt={sentenceWarmupPrompt}
            pillar="english"
            label="语境造句拷问提示词"
            headerText="选择 AI 平台一键复制提示词并开口造句"
            compact
            onOpenCheckout={onOpenCheckout}
            onToast={onToast}
            checkoutLabel="粘回 JSON 结账"
          />
        </section>

        {/* Inline 1-Minute Sprint Flashcard Widget (when allCardsCount > 0) */}
        {allCardsCount > 0 && (
          <section
            aria-label="1 分钟即时翻卡冲刺"
            className="tactile-card flex flex-col justify-between gap-2.5 rounded-[20px] p-3 wide:gap-3 wide:p-3"
          >
            {/* Widget Header: Title + Live Combo Badge + Session XP + Fullscreen Trigger */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="text-sm font-extrabold tracking-tight text-ink">
                  1 分钟即时翻卡
                </h2>
                <span
                  key={`inline-combo-${sprintCombo}`}
                  className={`inline-flex items-center gap-1 rounded-full border border-amber-accent/40 bg-amber-accent/15 px-2 py-0.5 font-mono text-[11px] font-extrabold tabular-nums text-amber-ink ${
                    sprintCombo > 0 ? 'animate-xp-pop' : ''
                  }`}
                >
                  <Flame className="h-3 w-3 text-amber-ink" />
                  <span>×{sprintCombo}</span>
                </span>

                {sprintSessionXp > 0 && (
                  <span className="rounded-full border border-mint-accent/35 bg-mint-accent/14 px-2 py-0.5 font-mono text-[11px] font-extrabold tabular-nums text-mint-ink">
                    +{sprintSessionXp} XP
                  </span>
                )}

                {sprintRemainingCount > 0 && (
                  <span className="font-mono text-[11px] font-semibold tabular-nums text-ink-muted">
                    余 {sprintRemainingCount} 词
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1">
                {sprintUnsettled.reviewed > 0 && (
                  <button
                    type="button"
                    disabled={sprintSettling}
                    onClick={() =>
                      void onSettleInlineSprint(sprintUnsettled, 0, sprintCombo)
                    }
                    className={`${
                      sprintSettleError ? 'btn-mango' : 'btn-mint'
                    } inline-flex min-h-[40px] items-center justify-center gap-1 px-2.5 text-[11px] disabled:opacity-50 sm:min-h-[30px]`}
                  >
                    {sprintSettling ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : sprintSettleError ? (
                      <RotateCcw className="h-3 w-3 stroke-[2.4]" />
                    ) : (
                      <Check className="h-3 w-3 stroke-[2.6]" />
                    )}
                    <span>
                      {sprintSettleError
                        ? `重试 ${sprintUnsettled.reviewed}词`
                        : `结算 ${sprintUnsettled.reviewed}词`}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onStartFlashcards('all')}
                  title="打开全屏闪卡竞技场（Space / 1 / 2 / 3）"
                  className="btn-tertiary inline-flex min-h-[40px] items-center justify-center gap-1 px-2 text-[11px] sm:min-h-[30px]"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                  <span>全屏</span>
                </button>
              </div>
            </div>

            {sprintSettleError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-amber-accent/40 bg-amber-accent/12 px-3 py-2 text-xs text-amber-ink"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-ink" />
                <span>{sprintSettleError}</span>
              </div>
            )}

            {currentSprintCard ? (
              <div className="space-y-2.5">
                <div
                  key={currentSprintCard.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSprintFlipped((v) => !v)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSprintFlipped((v) => !v);
                    }
                  }}
                  aria-label={
                    sprintFlipped
                      ? '点击翻回单词正面'
                      : '点击翻开查看释义与例句'
                  }
                  className={`animate-card-enter tactile-well group cursor-pointer select-none rounded-lg border p-3 transition active:translate-y-[1px] ${
                    sprintFlipped
                      ? 'border-mint-accent/45 bg-tint-sky'
                      : 'border-hairline hover:border-sky-accent/45'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${VOCAB_DECK_META[currentSprintCard.deck].accentBorder} ${VOCAB_DECK_META[currentSprintCard.deck].accentBg} ${VOCAB_DECK_META[currentSprintCard.deck].accentText}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${VOCAB_DECK_META[currentSprintCard.deck].dotColor}`}
                        />
                        <span>
                          {VOCAB_DECK_META[currentSprintCard.deck].name}
                        </span>
                      </span>
                      <span className="rounded-md bg-[var(--surface-tint-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-ink-2">
                        {getVocabStageLabel(currentSprintCard.stage)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSpeakWord(currentSprintCard.word);
                      }}
                      aria-label={`朗读 ${currentSprintCard.word}`}
                      title="朗读发音"
                      className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-sky-ink sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
                    <div className="min-w-0">
                      <div className="break-words text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
                        {currentSprintCard.word}
                      </div>
                      {currentSprintCard.phonetic && (
                        <div className="mt-0.5 font-mono text-xs text-sky-ink">
                          {currentSprintCard.phonetic}
                        </div>
                      )}
                    </div>

                    {!sprintFlipped && (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-accent/30 bg-sky-accent/12 px-2 py-0.5 text-[11px] font-bold text-sky-ink">
                        <Eye className="h-3 w-3" />
                        <span>点开释义</span>
                      </span>
                    )}
                  </div>

                  {sprintFlipped && (
                    <div className="mt-2.5 space-y-1.5 border-t border-hairline pt-2.5">
                      <p className="text-sm font-extrabold leading-relaxed text-mint-ink">
                        {currentSprintCard.meaning ||
                          '暂未录入中文释义（可直接造句回忆）'}
                      </p>
                      {currentSprintCard.example ? (
                        <div className="flex items-start justify-between gap-2 rounded-lg border border-sky-accent/28 bg-well px-2.5 py-1.5">
                          <p className="min-w-0 flex-1 text-xs leading-relaxed text-ink">
                            {currentSprintCard.example}
                          </p>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSpeakWord(currentSprintCard.example!);
                            }}
                            aria-label="跟读原句发音"
                            className="btn-secondary inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] text-sky-ink"
                          >
                            <Volume2 className="h-3 w-3" />
                            <span>跟读</span>
                          </button>
                        </div>
                      ) : (
                        <p className="text-[11px] text-ink-muted">
                          暂无原句 — 可用左侧语境造句拷问补充真实语境。
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={sprintSubmitting !== null || sprintSettling}
                    onClick={() => void onRateInlineSprint('forgot')}
                    className="btn-secondary flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs text-coral-ink disabled:opacity-50 sm:h-9"
                  >
                    {sprintSubmitting === 'forgot' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5 text-coral-ink" />
                    )}
                    <span>再记一次</span>
                  </button>

                  <button
                    type="button"
                    disabled={sprintSubmitting !== null || sprintSettling}
                    onClick={() => void onRateInlineSprint('know')}
                    className="btn-mint flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs disabled:opacity-50 sm:h-9"
                  >
                    {sprintSubmitting === 'know' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5 stroke-[2.8]" />
                    )}
                    <span className="truncate">
                      {`记住了 (+${computeNextSrsStep('know', currentSprintCard.stage).intervalDays}天)`}
                    </span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="tactile-well flex flex-wrap items-center justify-between gap-2.5 rounded-xl px-3.5 py-3">
                <p className="text-xs font-extrabold text-mint-ink">
                  本轮 {sprintSessionReviewed} 词完成 · 最高连击 ×
                  {sprintMaxCombo}
                </p>
                <button
                  type="button"
                  onClick={onRestartInlineSprint}
                  className="btn-mango inline-flex min-h-[36px] shrink-0 items-center gap-1 px-3 text-xs"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>再来一轮</span>
                </button>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Compact 「不背单词 · 3秒速记打卡」 Bar */}
      <div className="space-y-2">
        <form
          onSubmit={(e) => void onQuickLogBbdc(e)}
          aria-label="不背单词今日快记"
          className="tactile-card flex flex-col gap-2.5 rounded-[20px] p-3 lg:flex-row lg:items-center lg:justify-between wide:gap-3 wide:p-3"
        >
          <div className="flex min-w-0 items-center gap-2.5 wide:gap-3">
            <span
              aria-hidden="true"
              className="inline-grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-tint-amber"
            >
              <Clock3 className="h-4 w-4 text-amber-ink" />
            </span>
            <div className="min-w-0">
              <h2 className="text-xs font-bold text-ink sm:text-sm">
                不背单词 · 3 秒速记打卡
              </h2>
              <p className="truncate text-[11px] text-ink-muted">
                外部刷词完赛后一键入账英语支柱
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center lg:shrink-0">
            <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
              {/* Words Stepper */}
              <div
                role="group"
                aria-label="背词数量调整"
                className="tactile-well inline-flex items-center justify-between gap-1 rounded-xl p-1"
              >
                <button
                  type="button"
                  aria-label="减少词数"
                  onClick={() =>
                    setBbdcWordsDraft(
                      stepNumericField(
                        bbdcWords,
                        -5,
                        5,
                        5000,
                        defaultQuickWords,
                      ),
                    )
                  }
                  className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg bg-surface text-ink shadow-[0_1px_2px_rgba(29,62,66,0.06)] transition hover:bg-surface-hover dark:bg-surface-raised sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <label className="inline-flex min-h-[40px] items-center gap-0.5 px-1 sm:min-h-0">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={5000}
                    value={bbdcWords}
                    onChange={(e) => setBbdcWordsDraft(e.target.value)}
                    aria-label="不背单词今日背词数"
                    className="min-h-[40px] w-11 bg-transparent text-center font-mono text-xs font-extrabold tabular-nums text-ink focus:outline-none sm:min-h-0 sm:h-7 sm:w-10"
                  />
                  <span className="text-[11px] font-semibold text-ink-2">
                    词
                  </span>
                </label>
                <button
                  type="button"
                  aria-label="增加词数"
                  onClick={() =>
                    setBbdcWordsDraft(
                      stepNumericField(
                        bbdcWords,
                        5,
                        5,
                        5000,
                        defaultQuickWords,
                      ),
                    )
                  }
                  className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg bg-surface text-ink shadow-[0_1px_2px_rgba(29,62,66,0.06)] transition hover:bg-surface-hover dark:bg-surface-raised sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Minutes Stepper */}
              <div
                role="group"
                aria-label="学习分钟调整"
                className="tactile-well inline-flex items-center justify-between gap-1 rounded-xl p-1"
              >
                <button
                  type="button"
                  aria-label="减少分钟"
                  onClick={() =>
                    setBbdcMinutesDraft(
                      stepNumericField(
                        bbdcMinutes,
                        -5,
                        5,
                        300,
                        defaultQuickMinutes,
                      ),
                    )
                  }
                  className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg bg-surface text-ink shadow-[0_1px_2px_rgba(29,62,66,0.06)] transition hover:bg-surface-hover dark:bg-surface-raised sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <label className="inline-flex min-h-[40px] items-center gap-0.5 px-1 sm:min-h-0">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={300}
                    value={bbdcMinutes}
                    onChange={(e) => setBbdcMinutesDraft(e.target.value)}
                    aria-label="不背单词学习分钟数"
                    className="min-h-[40px] w-10 bg-transparent text-center font-mono text-xs font-extrabold tabular-nums text-ink focus:outline-none sm:min-h-0 sm:h-7 sm:w-9"
                  />
                  <span className="text-[11px] font-semibold text-ink-2">
                    分
                  </span>
                </label>
                <button
                  type="button"
                  aria-label="增加分钟"
                  onClick={() =>
                    setBbdcMinutesDraft(
                      stepNumericField(
                        bbdcMinutes,
                        5,
                        5,
                        300,
                        defaultQuickMinutes,
                      ),
                    )
                  }
                  className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg bg-surface text-ink shadow-[0_1px_2px_rgba(29,62,66,0.06)] transition hover:bg-surface-hover dark:bg-surface-raised sm:h-7 sm:w-7 sm:min-h-0 sm:min-w-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submittingBbdc}
              className="btn-primary inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg px-4 text-xs disabled:opacity-50 sm:h-9 sm:min-h-[36px] sm:w-auto"
            >
              {submittingBbdc ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5 fill-[var(--tone-amber-bright)] text-amber-ink" />
              )}
              <span>打卡入账</span>
            </button>
          </div>
        </form>

        {bbdcSyncStatus && (
          <div className="tactile-card flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2">
            <span className="text-[11px] font-semibold text-ink-2">
              「不背单词」同步回执
            </span>
            <SyncStatusBadges syncStatus={bbdcSyncStatus} variant="compact" />
          </div>
        )}
      </div>

      {/* Pastel 3D Bento Matrix */}
      <PastelBentoGrid
        ariaLabel="英语工作台其他功能直达"
        columns={4}
        items={[
          {
            id: V12_PAGE_BENTO_BLUEPRINTS.english[0].id,
            title: V12_PAGE_BENTO_BLUEPRINTS.english[0].title,
            subtitle:
              totalVocabCount > 0
                ? `掌握 ${totalMasteredCount}/${totalVocabCount} 词 · 5 阶遗忘阶梯`
                : '一键载入 36 词精选包解锁翻卡',
            badge: totalVocabCount > 0 ? `${totalVocabCount} 词` : '36 词包',
            badgeTone: totalDueCount > 0 ? 'alert' : 'default',
            tone: V12_PAGE_BENTO_BLUEPRINTS.english[0].tone,
            iconSrc: V12_PAGE_BENTO_BLUEPRINTS.english[0].iconSrc,
            onClick: () => {
              onSelectMiningPanel('decks');
              onSelectSubView('mining');
            },
          },
          {
            id: V12_PAGE_BENTO_BLUEPRINTS.english[1].id,
            title: V12_PAGE_BENTO_BLUEPRINTS.english[1].title,
            subtitle: V12_PAGE_BENTO_BLUEPRINTS.english[1].defaultSubtitle,
            badge: labTabBadge.text,
            badgeTone: labTabBadge.tone,
            tone: V12_PAGE_BENTO_BLUEPRINTS.english[1].tone,
            iconSrc: V12_PAGE_BENTO_BLUEPRINTS.english[1].iconSrc,
            onClick: () => onSelectSubView('lab'),
          },
          {
            id: V12_PAGE_BENTO_BLUEPRINTS.english[2].id,
            title: V12_PAGE_BENTO_BLUEPRINTS.english[2].title,
            subtitle: V12_PAGE_BENTO_BLUEPRINTS.english[2].defaultSubtitle,
            badge: `抽 ${defaultDrawCount} 词`,
            badgeTone: 'amber',
            tone: V12_PAGE_BENTO_BLUEPRINTS.english[2].tone,
            iconSrc: V12_PAGE_BENTO_BLUEPRINTS.english[2].iconSrc,
            onClick: () => {
              onSelectMiningPanel('builder');
              onSelectSubView('mining');
            },
          },
          {
            id: V12_PAGE_BENTO_BLUEPRINTS.english[3].id,
            title: V12_PAGE_BENTO_BLUEPRINTS.english[3].title,
            subtitle: V12_PAGE_BENTO_BLUEPRINTS.english[3].defaultSubtitle,
            badge: totalVocabCount > 0 ? `${totalVocabCount} 条` : 'Anki',
            badgeTone: 'mint',
            tone: V12_PAGE_BENTO_BLUEPRINTS.english[3].tone,
            iconSrc: V12_PAGE_BENTO_BLUEPRINTS.english[3].iconSrc,
            onClick: () => {
              onSelectMiningPanel('table');
              onSelectSubView('mining');
            },
          },
        ]}
      />
    </div>
  );
}
