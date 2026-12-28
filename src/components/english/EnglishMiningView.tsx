'use client';

import type { Dispatch, RefObject, SetStateAction } from 'react';
import {
  Download,
  Loader2,
  PackagePlus,
  Search,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import type { TabCommonProps, VocabCard, VocabDeckKey } from '@/types/compound';
import { V12_ASSETS } from '@/lib/page-registry';
import {
  VOCAB_DECK_META,
  getVocabStageLabel,
  type VocabDeckSummary,
} from '@/lib/vocab-utils';
import { VocabDeckEmblemSvg } from '@/components/TactileIcons';
import { V12EmptyStateCard } from '@/components/page-chrome/PastelBentoGrid';
import { MultiDeckPromptBuilder } from './MultiDeckPromptBuilder';
import {
  DECK_SELECTED_BORDER,
  FEATURED_STARTER_DECKS,
  SRS_STAGE_BUCKETS,
  STARTER_VOCAB_PACK_META,
  type EnglishMiningPanel,
  type SrsStageBucketId,
  type SrsStageBucketMeta,
  type SrsTelemetry,
} from './english-constants';

export interface EnglishMiningViewProps {
  miningPanel: EnglishMiningPanel;
  setMiningPanel: Dispatch<SetStateAction<EnglishMiningPanel>>;
  loading: boolean;
  hasDecksData: boolean;
  today: string;
  allCards: VocabCard[];
  deckSummaries: VocabDeckSummary[];
  totalVocabCount: number;
  totalMasteredCount: number;
  totalDueCount: number;
  defaultDrawCount: 4 | 6 | 8;
  loadingStarterKey: VocabDeckKey | 'bundle' | null;
  onLoadStarterPack: (target: VocabDeckKey | 'bundle') => Promise<void>;
  exportingDeck: VocabDeckKey | 'all' | null;
  onExportAnki: (deckKey: VocabDeckKey | 'all') => Promise<void>;
  onStartFlashcards: (deckKey: VocabDeckKey | 'all') => void;
  onOpenImportModal: (deck: VocabDeckKey) => void;
  srsTelemetry: SrsTelemetry;
  activeStageBucket: SrsStageBucketId | null;
  setActiveStageBucket: Dispatch<SetStateAction<SrsStageBucketId | null>>;
  activeStageMeta: SrsStageBucketMeta | null;
  onStageBucketSelect: (bucketId: SrsStageBucketId) => void;
  wordTableRef: RefObject<HTMLElement | null>;
  onScrollToWordTable: () => void;
  activeListDeck: VocabDeckKey | 'all';
  setActiveListDeck: Dispatch<SetStateAction<VocabDeckKey | 'all'>>;
  searchQuery: string;
  setSearchQuery: Dispatch<SetStateAction<string>>;
  listDueOnly: boolean;
  setListDueOnly: Dispatch<SetStateAction<boolean>>;
  visibleListCards: VocabCard[];
  vocabListLimit: number;
  setVocabListLimit: Dispatch<SetStateAction<number>>;
  confirmDeleteId: string | null;
  setConfirmDeleteId: Dispatch<SetStateAction<string | null>>;
  deletingId: string | null;
  onDeleteCard: (card: VocabCard) => Promise<void>;
  onOpenCheckout: TabCommonProps['onOpenCheckout'];
  onToast: (msg: string, xp?: number) => void;
}

export function EnglishMiningView({
  miningPanel,
  setMiningPanel,
  loading,
  hasDecksData,
  today,
  allCards,
  deckSummaries,
  totalVocabCount,
  totalMasteredCount,
  totalDueCount,
  defaultDrawCount,
  loadingStarterKey,
  onLoadStarterPack,
  exportingDeck,
  onExportAnki,
  onStartFlashcards,
  onOpenImportModal,
  srsTelemetry,
  activeStageBucket,
  setActiveStageBucket,
  activeStageMeta,
  onStageBucketSelect,
  wordTableRef,
  onScrollToWordTable,
  activeListDeck,
  setActiveListDeck,
  searchQuery,
  setSearchQuery,
  listDueOnly,
  setListDueOnly,
  visibleListCards,
  vocabListLimit,
  setVocabListLimit,
  confirmDeleteId,
  setConfirmDeleteId,
  deletingId,
  onDeleteCard,
  onOpenCheckout,
  onToast,
}: EnglishMiningViewProps) {
  return (
    <div
      role="tabpanel"
      id="english-view-panel-mining"
      aria-labelledby="english-view-tab-mining"
      className="min-w-0 space-y-3.5"
    >
      {/* Compact 3-Section Inner Switcher */}
      <div
        role="group"
        aria-label="语境挖句分区切换"
        className="tactile-well grid grid-cols-3 gap-1 rounded-xl p-1 sm:inline-flex"
      >
        {(
          [
            {
              id: 'decks' as const,
              label: '词库与阶梯',
              shortLabel: '词库',
              badge: totalDueCount > 0 ? `${totalDueCount}待` : '4库',
            },
            {
              id: 'builder' as const,
              label: '跨词库造句',
              shortLabel: '造句机',
              badge: `${defaultDrawCount}词`,
            },
            {
              id: 'table' as const,
              label: '词表管理',
              shortLabel: '词表',
              badge: `${totalVocabCount}`,
            },
          ] as const
        ).map((item) => {
          const active = miningPanel === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => setMiningPanel(item.id)}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2 text-[11.5px] font-bold transition sm:h-8 sm:min-h-0 sm:px-3 sm:text-xs ${
                active
                  ? 'border border-amber-accent/40 bg-surface-raised text-ink dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <span className="sm:hidden">{item.shortLabel}</span>
              <span className="hidden sm:inline">{item.label}</span>
              <span className="rounded-full bg-[var(--surface-tint-badge)] px-1.5 py-0.5 font-mono text-[9.5px] font-extrabold leading-none tabular-nums text-ink-2">
                {item.badge}
              </span>
            </button>
          );
        })}
      </div>

      {miningPanel === 'decks' && (
        <div className="space-y-3.5">
          {/* Starter Pack One-Tap Loader (when totalVocabCount === 0) */}
          {!loading && totalVocabCount === 0 && (
            <section
              aria-label="精选词包一键载入"
              className="tactile-card space-y-3 rounded-2xl p-3.5 sm:p-4"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h2 className="text-sm font-extrabold tracking-tight text-ink">
                    1 秒载入精选词包 (36 词)
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-2">
                    内置音标、释义与地道例句，零整理即刻解锁翻卡与跨词库造句
                  </p>
                </div>

                <button
                  type="button"
                  disabled={loadingStarterKey !== null}
                  onClick={() => void onLoadStarterPack('bundle')}
                  className="btn-primary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-xs disabled:opacity-50 sm:h-9 sm:min-h-0"
                >
                  {loadingStarterKey === 'bundle' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <PackagePlus className="h-3.5 w-3.5" />
                  )}
                  <span>一键全装 (36 词)</span>
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {FEATURED_STARTER_DECKS.map((deckKey) => {
                  const pack = STARTER_VOCAB_PACK_META[deckKey];
                  const isBusy = loadingStarterKey === deckKey;
                  return (
                    <div
                      key={deckKey}
                      className="tactile-well flex min-w-0 flex-col justify-between gap-2.5 rounded-xl p-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className={`h-2 w-2 shrink-0 rounded-full ${pack.accentDot}`}
                          />
                          <h3 className="truncate text-xs font-extrabold text-ink">
                            {pack.label}
                          </h3>
                        </div>
                        <p className="mt-0.5 truncate font-mono text-[10.5px] text-ink-muted">
                          {pack.preview}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={loadingStarterKey !== null}
                        onClick={() => void onLoadStarterPack(deckKey)}
                        className={`${pack.btnClass} inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:h-8 sm:min-h-0`}
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Zap className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {isBusy ? '正在装入…' : `载入 ${pack.shortLabel}`}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 4 主题卡包词库 (2×2 Tactile Deck Grid) */}
          <section aria-label="4 主题卡包词库" className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2.5">
                <h2 className="text-sm font-extrabold tracking-tight text-ink">
                  4 主题卡包词库
                </h2>
                <span className="font-mono text-xs tabular-nums text-ink-2">
                  总词量{' '}
                  <strong className="font-bold text-ink">
                    {totalVocabCount}
                  </strong>{' '}
                  · 掌握{' '}
                  <strong className="font-bold text-mint-ink">
                    {totalMasteredCount}
                  </strong>
                </span>
              </div>

              {totalDueCount > 0 && (
                <button
                  type="button"
                  onClick={() => onStartFlashcards('all')}
                  className="btn-mango inline-flex min-h-[38px] items-center justify-center gap-1.5 px-3 text-xs tabular-nums sm:hidden"
                >
                  <Zap className="h-3.5 w-3.5 fill-current" />
                  <span>全库联刷 ({totalDueCount})</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {deckSummaries.map((deck) => {
                const meta = VOCAB_DECK_META[deck.key];
                const isExporting = exportingDeck === deck.key;
                const hasDue = deck.due > 0;
                const isFiltered = activeListDeck === deck.key;
                const learningPct =
                  deck.total > 0
                    ? Math.min(
                        100 - deck.mastery_percent,
                        Math.round((deck.learning / deck.total) * 100),
                      )
                    : 0;

                return (
                  <article
                    key={deck.key}
                    className={`tactile-card flex min-w-0 flex-col justify-between gap-3 rounded-2xl p-3.5 transition-colors sm:p-4 ${
                      isFiltered
                        ? `${DECK_SELECTED_BORDER[deck.key]} bg-surface-raised`
                        : 'hover:border-hairline-strong'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (deck.total > 0) {
                          setActiveListDeck(deck.key);
                          setMiningPanel('table');
                          onScrollToWordTable();
                        } else {
                          onOpenImportModal(deck.key);
                        }
                      }}
                      title={
                        deck.total > 0
                          ? `在下方词表筛选「${deck.name}」`
                          : `点击导入词条至「${deck.name}」`
                      }
                      className="group flex min-h-[40px] w-full items-start gap-3 text-left"
                    >
                      <VocabDeckEmblemSvg
                        deckKey={deck.key}
                        className="h-11 w-11 shrink-0"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="truncate text-[13.5px] font-extrabold text-ink group-hover:text-ink">
                            {deck.name}
                          </h3>

                          {hasDue ? (
                            <span className="shrink-0 rounded-full border border-coral-accent/32 bg-coral-accent/16 px-2 py-0.5 font-mono text-[10.5px] font-extrabold tabular-nums text-coral-ink">
                              {deck.due} 待刷
                            </span>
                          ) : deck.total > 0 ? (
                            <span className="shrink-0 rounded-full border border-mint-accent/32 bg-mint-accent/15 px-2 py-0.5 text-[10.5px] font-extrabold text-mint-ink">
                              已清空
                            </span>
                          ) : (
                            <span className="shrink-0 rounded-full border border-hairline bg-well px-2 py-0.5 text-[10.5px] font-semibold text-ink-muted">
                              空卡包
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex items-center justify-between gap-2 text-xs tabular-nums text-ink-2">
                          <span>
                            <strong className="font-extrabold text-ink">
                              {deck.total}
                            </strong>{' '}
                            词 · 掌握 {deck.mastered}
                          </span>
                          <span className="font-mono text-[11px] font-bold text-ink-2">
                            {deck.mastery_percent}%
                          </span>
                        </div>

                        <div
                          role="progressbar"
                          aria-label={`${deck.name}掌握度`}
                          aria-valuenow={deck.mastery_percent}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className="tactile-well mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full"
                        >
                          {deck.mastery_percent > 0 && (
                            <div
                              className={`h-full rounded-full transition-[width] duration-500 ${meta.barColor}`}
                              style={{ width: `${deck.mastery_percent}%` }}
                            />
                          )}
                          {learningPct > 0 && (
                            <div
                              className="h-full bg-white/20 transition-[width] duration-500"
                              style={{ width: `${learningPct}%` }}
                            />
                          )}
                        </div>
                      </div>
                    </button>

                    {deck.total === 0 ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={loadingStarterKey !== null}
                          onClick={() => void onLoadStarterPack(deck.key)}
                          className={`${STARTER_VOCAB_PACK_META[deck.key].btnClass} flex min-h-[38px] flex-1 items-center justify-center gap-1.5 px-3 text-xs disabled:opacity-50 sm:h-8 sm:min-h-0`}
                        >
                          {loadingStarterKey === deck.key ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <PackagePlus className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span className="truncate">
                            {loadingStarterKey === deck.key
                              ? '正在装入…'
                              : '一键载入 12 词'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenImportModal(deck.key)}
                          className="btn-secondary inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1 px-3 text-xs sm:h-8 sm:min-h-0"
                        >
                          <Upload className="h-3.5 w-3.5 text-sky-ink" />
                          <span>导入</span>
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onStartFlashcards(deck.key)}
                          className={`flex min-h-[38px] flex-1 items-center justify-center gap-1.5 px-3 text-xs sm:h-8 sm:min-h-0 ${
                            hasDue ? 'btn-mint' : 'btn-secondary'
                          }`}
                        >
                          <Zap className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">
                            {hasDue ? '开刷闪卡' : '提前刷卡'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => onOpenImportModal(deck.key)}
                          className="btn-secondary inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1 px-3 text-xs sm:h-8 sm:min-h-0"
                        >
                          <Upload className="h-3.5 w-3.5 text-ink-2" />
                          <span>导入</span>
                        </button>

                        <button
                          type="button"
                          disabled={isExporting}
                          onClick={() => void onExportAnki(deck.key)}
                          title={`导出「${deck.name}」为 Anki CSV`}
                          aria-label={`导出${deck.name}为 Anki CSV`}
                          className="btn-tertiary flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-lg disabled:opacity-40 sm:h-8 sm:w-8 sm:min-h-0 sm:min-w-0"
                        >
                          {isExporting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>

          {/* SRS 5-Stage Memory Ladder Visualization */}
          <section
            aria-label="SRS 5 阶记忆阶梯"
            className="tactile-card space-y-3 rounded-2xl p-3.5 sm:p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="text-sm font-extrabold tracking-tight text-ink">
                  SRS 记忆阶梯
                </h2>
                <span className="rounded-full border border-mint-accent/30 bg-mint-accent/14 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-mint-ink">
                  掌握率 {srsTelemetry.masteryPercent}%
                </span>
                <span className="hidden rounded-full border border-hairline bg-well px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-ink-2 sm:inline">
                  留存指数 {srsTelemetry.retentionIndexPercent}%
                </span>
                {totalDueCount > 0 && (
                  <span className="rounded-full border border-coral-accent/32 bg-coral-accent/16 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-coral-ink">
                    {totalDueCount} 待复习
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeStageMeta && (
                  <button
                    type="button"
                    onClick={() => setActiveStageBucket(null)}
                    className="btn-secondary inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2.5 text-xs sm:h-7 sm:min-h-0"
                  >
                    <X className="h-3 w-3 text-amber-ink" />
                    <span>清除筛选</span>
                  </button>
                )}
                {totalVocabCount === 0 && (
                  <button
                    type="button"
                    disabled={loadingStarterKey !== null}
                    onClick={() => void onLoadStarterPack('cet4')}
                    className="btn-mango inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-8"
                  >
                    {loadingStarterKey === 'cet4' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <PackagePlus className="h-3.5 w-3.5" />
                    )}
                    <span>一键装入四级 12 词</span>
                  </button>
                )}
              </div>
            </div>

            {/* Multi-Segment Proportional Stacked Bar */}
            <div
              aria-label="5阶记忆比例分布条"
              className="tactile-well flex h-2.5 w-full overflow-hidden rounded-full p-0.5"
            >
              {totalVocabCount > 0 ? (
                <div className="flex h-full w-full overflow-hidden rounded-full">
                  {SRS_STAGE_BUCKETS.map((bucket) => {
                    const count = srsTelemetry.counts[bucket.id];
                    if (count <= 0) return null;
                    const pct = (count / totalVocabCount) * 100;
                    return (
                      <div
                        key={bucket.id}
                        title={`${bucket.label} (${bucket.intervalLabel}): ${count} 词 (${Math.round(pct)}%)`}
                        className={`h-full transition-[width] duration-500 ${bucket.segmentClass}`}
                        style={{ width: `${pct}%` }}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="grid h-full w-full grid-cols-5 gap-1 overflow-hidden rounded-full">
                  {SRS_STAGE_BUCKETS.map((bucket) => (
                    <div
                      key={bucket.id}
                      className={`h-full rounded-full opacity-25 ${bucket.segmentClass}`}
                    />
                  ))}
                </div>
              )}
            </div>

            {/* 5-Column Interactive Stage Grid */}
            <div
              role="group"
              aria-label="5 阶艾宾浩斯遗忘曲线分布"
              className="grid grid-cols-5 gap-1.5 sm:gap-2"
            >
              {SRS_STAGE_BUCKETS.map((bucket) => {
                const count = srsTelemetry.counts[bucket.id];
                const dueInBucket = srsTelemetry.dueCounts[bucket.id];
                const isSelected = activeStageBucket === bucket.id;
                const hasCards = totalVocabCount > 0;
                const barHeightPct =
                  count > 0
                    ? Math.max(
                        16,
                        Math.round((count / srsTelemetry.maxStageCount) * 100),
                      )
                    : 0;
                const sharePct = hasCards
                  ? Math.round((count / totalVocabCount) * 100)
                  : 0;

                return (
                  <button
                    key={bucket.id}
                    type="button"
                    disabled={!hasCards}
                    aria-pressed={isSelected}
                    onClick={() => onStageBucketSelect(bucket.id)}
                    title={
                      hasCards
                        ? `${bucket.label}（${bucket.intervalLabel}）：${count} 词${dueInBucket > 0 ? ` · ${dueInBucket} 词待复习` : ''}，点击${isSelected ? '取消筛选' : '跳转词表筛选'}`
                        : `${bucket.label}（${bucket.intervalLabel}）— 载入词包后点亮`
                    }
                    className={`group relative flex min-h-[86px] min-w-[40px] flex-col items-center justify-between rounded-xl border border-b-2 px-1 py-2 text-center transition disabled:cursor-default sm:min-h-[96px] sm:px-2.5 sm:py-2.5 ${
                      hasCards ? 'active:translate-y-[1px]' : 'opacity-85'
                    } ${
                      isSelected
                        ? `${bucket.activeColumnClass} dark:border-b-black/60`
                        : 'border-hairline bg-well hover:border-hairline-strong hover:bg-well disabled:hover:border-hairline disabled:hover:bg-well dark:border-b-black/45'
                    }`}
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span
                        className={`font-mono text-xs font-extrabold tabular-nums sm:text-sm ${
                          count > 0 ? bucket.textClass : 'text-ink-muted'
                        }`}
                      >
                        {count}
                      </span>
                      {dueInBucket > 0 && (
                        <span
                          title={`${dueInBucket} 词今日待复习`}
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-coral-accent"
                        />
                      )}
                    </div>

                    <div className="my-1 flex h-8 w-3 items-end overflow-hidden rounded-full border border-hairline bg-well p-0.5 sm:h-9 sm:w-4">
                      {barHeightPct > 0 ? (
                        <div
                          className={`w-full rounded-full transition-[height] duration-500 ${bucket.verticalBarClass}`}
                          style={{ height: `${barHeightPct}%` }}
                        />
                      ) : (
                        <div className="h-1 w-full rounded-full bg-[var(--surface-tint-soft)]" />
                      )}
                    </div>

                    <div className="w-full min-w-0 space-y-0.5">
                      <div className="truncate text-[10.5px] font-bold text-ink sm:hidden">
                        {bucket.mobileLabel}
                      </div>
                      <div className="hidden truncate text-[11.5px] font-bold text-ink sm:block">
                        {bucket.label}
                      </div>
                      <div className="truncate font-mono text-[10px] font-medium tabular-nums text-ink-muted">
                        {hasCards
                          ? dueInBucket > 0
                            ? `${dueInBucket}待`
                            : `${sharePct}%`
                          : bucket.intervalLabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {totalVocabCount === 0 && (
              <p className="text-center text-[11.5px] text-ink-2 sm:text-left">
                一键载入精选词包或导入词条后自动点亮 5 阶艾宾浩斯遗忘分布，点击任意阶梯可联动筛选词表。
              </p>
            )}
          </section>
        </div>
      )}

      {/* B1. 跨词库抽词造句机 */}
      {miningPanel === 'builder' && (
        <MultiDeckPromptBuilder
          cards={allCards}
          today={today}
          defaultTargetCount={defaultDrawCount}
          onOpenCheckout={onOpenCheckout}
          onToast={onToast}
        />
      )}

      {/* B2. Word Explorer Table (`词表管理`) */}
      {miningPanel === 'table' && (
        <section
          ref={wordTableRef}
          aria-label="词库词表明细"
          className="tactile-card rounded-2xl p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-[15px] font-extrabold text-ink">
                  词表管理
                </h2>
                {totalVocabCount > 0 && (
                  <span className="rounded-full border border-hairline bg-well px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-ink-2">
                    {visibleListCards.length}/{totalVocabCount}
                  </span>
                )}
              </div>
              {totalVocabCount > 0 && (
                <p className="mt-0.5 text-xs text-ink-2">
                  按卡包、记忆阶梯或到期状态秒查词条，清理误录词或一键导出 Anki CSV
                </p>
              )}
            </div>

            {totalVocabCount > 0 && (
              <button
                type="button"
                disabled={exportingDeck === 'all'}
                onClick={() => void onExportAnki('all')}
                title="导出全部词库为 Anki CSV (UTF-8 BOM)"
                className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 px-3 text-xs disabled:cursor-not-allowed sm:min-h-0 sm:min-w-0 sm:h-8"
              >
                {exportingDeck === 'all' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5 text-sky-ink" />
                )}
                <span>导出全库 Anki</span>
              </button>
            )}
          </div>

          {/* Search & Filter Controls */}
          {totalVocabCount > 0 && (
            <div className="mt-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveListDeck('all')}
                  className={`min-h-[40px] min-w-[40px] rounded-full border border-b-[2.5px] px-3 text-xs font-bold tabular-nums transition sm:min-h-0 sm:min-w-0 sm:h-8 ${
                    activeListDeck === 'all'
                      ? 'btn-mango'
                      : 'border-hairline bg-surface-raised text-ink-2 hover:text-ink dark:border-b-black/45'
                  }`}
                >
                  全部 ({totalVocabCount})
                </button>
                {deckSummaries
                  .filter((d) => d.total > 0 || activeListDeck === d.key)
                  .map((d) => {
                    const meta = VOCAB_DECK_META[d.key];
                    const isActive = activeListDeck === d.key;
                    return (
                      <button
                        key={d.key}
                        type="button"
                        onClick={() => setActiveListDeck(d.key)}
                        className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-full border border-b-[2.5px] px-3 text-xs font-bold transition sm:min-h-0 sm:min-w-0 sm:h-8 ${
                          isActive
                            ? `${meta.accentBorder} ${meta.accentBg} ${meta.accentText} dark:border-b-black/50`
                            : 'border-hairline bg-surface-raised text-ink-2 hover:text-ink dark:border-b-black/45'
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${meta.dotColor}`}
                        />
                        <span>{d.name}</span>
                        <span className="font-mono text-[10px] tabular-nums opacity-80">
                          {d.total}
                        </span>
                      </button>
                    );
                  })}

                {activeStageMeta && (
                  <button
                    type="button"
                    onClick={() => setActiveStageBucket(null)}
                    title="点击移除记忆阶梯筛选"
                    className={`inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-full border border-b-[2.5px] px-3 text-xs font-bold transition dark:border-b-black/50 sm:min-h-0 sm:min-w-0 sm:h-8 ${activeStageMeta.chipClass}`}
                  >
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${activeStageMeta.dotClass}`}
                    />
                    <span>
                      阶梯: {activeStageMeta.label} (
                      {srsTelemetry.counts[activeStageMeta.id]})
                    </span>
                    <X className="h-3 w-3 shrink-0" />
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜索单词、释义或例句…"
                    className="input-obsidian h-10 min-h-[40px] min-w-[40px] w-full rounded-full pl-9 pr-3 text-xs sm:h-9 sm:min-h-0"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setListDueOnly((v) => !v)}
                  className={`inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-[11px] px-3.5 text-xs font-bold transition sm:min-h-0 sm:min-w-0 sm:h-9 ${
                    listDueOnly ? 'btn-mango' : 'btn-secondary text-ink-2'
                  }`}
                >
                  仅看今日待复习
                </button>
              </div>
            </div>
          )}

          {/* Word Rows inside Tactile Well */}
          <div className="mt-3.5">
            {loading && !hasDecksData ? (
              <div className="tactile-well flex min-h-[76px] items-center justify-center gap-2 rounded-xl text-xs text-ink-muted">
                <Loader2 className="h-4 w-4 animate-spin text-amber-ink" />
                <span>正在加载词库…</span>
              </div>
            ) : visibleListCards.length === 0 ? (
              totalVocabCount === 0 ? (
                <V12EmptyStateCard
                  compact
                  iconSrc={V12_ASSETS.iconLabFlask}
                  tone="sky"
                  title="词表还是空的"
                  description="粘贴词表 / CSV 或一键载入精选四级 12 词，即可在此检索、管理与导出 Anki。"
                  actions={
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenImportModal('cet4')}
                        className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:h-8 sm:min-h-0"
                      >
                        <Upload className="h-3.5 w-3.5 text-sky-ink" />
                        <span>导入词条</span>
                      </button>
                      <button
                        type="button"
                        disabled={loadingStarterKey !== null}
                        onClick={() => void onLoadStarterPack('cet4')}
                        className="btn-mango inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs font-extrabold disabled:opacity-50 sm:h-8 sm:min-h-0"
                      >
                        <PackagePlus className="h-3.5 w-3.5" />
                        <span>载入四级 12 词</span>
                      </button>
                    </>
                  }
                />
              ) : (
                <div className="tactile-well rounded-xl px-4 py-4 text-xs text-ink-2">
                  当前筛选条件下没有匹配词条，可切换卡包或清除上方记忆阶梯筛选。
                </div>
              )
            ) : (
              <div className="tactile-well divide-y divide-hairline rounded-xl px-3.5">
                {visibleListCards.slice(0, vocabListLimit).map((card) => {
                  const meta = VOCAB_DECK_META[card.deck];
                  const isDue =
                    !card.next_review_date || card.next_review_date <= today;
                  const isConfirming = confirmDeleteId === card.id;
                  const isDeleting = deletingId === card.id;

                  return (
                    <div
                      key={card.id}
                      className="flex items-start justify-between gap-3 py-3 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="inline-flex items-center gap-2">
                            <span
                              className={`h-2 w-2 rounded-full ${meta.dotColor}`}
                            />
                            <span className="break-words text-[13.5px] font-extrabold text-ink">
                              {card.word}
                            </span>
                          </span>
                          {card.phonetic && (
                            <span className="font-mono text-[11px] text-sky-ink">
                              {card.phonetic}
                            </span>
                          )}
                          <span className="rounded-md bg-[var(--surface-tint-soft)] px-1.5 py-0.5 text-[10.5px] font-semibold text-ink-2">
                            {getVocabStageLabel(card.stage)}
                          </span>
                          {isDue ? (
                            <span className="rounded-full bg-coral-accent/16 px-2 py-0.5 text-[10.5px] font-bold text-coral-ink">
                              待复习
                            </span>
                          ) : (
                            <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                              {card.next_review_date}
                            </span>
                          )}
                        </div>

                        {card.meaning && (
                          <p className="break-words pl-4 text-xs text-ink-2">
                            {card.meaning}
                          </p>
                        )}
                        {card.example && (
                          <p className="break-words pl-4 text-[11px] text-ink-muted">
                            {card.example}
                          </p>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isConfirming ? (
                          <>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => void onDeleteCard(card)}
                              className="btn-primary inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg px-3 text-xs disabled:opacity-50 sm:min-h-0 sm:min-w-0 sm:h-7 sm:px-2.5 sm:text-[11px]"
                            >
                              {isDeleting ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                '删除'
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteId(null)}
                              className="btn-secondary inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-7 sm:px-2.5 sm:text-[11px]"
                            >
                              取消
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(card.id)}
                            aria-label={`删除 ${card.word}`}
                            title="删除误录词条"
                            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-ink-muted transition hover:bg-coral-accent/15 hover:text-coral-ink sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {visibleListCards.length > vocabListLimit && (
                  <div className="flex flex-wrap items-center justify-center gap-2 py-3 text-center">
                    <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                      已展示 {vocabListLimit} / {visibleListCards.length} 词
                    </span>
                    <button
                      type="button"
                      onClick={() => setVocabListLimit((n) => n + 20)}
                      className="btn-secondary min-h-[38px] rounded-lg px-3 text-[11px] font-semibold sm:min-h-[34px]"
                    >
                      加载更多 +20
                    </button>
                    {visibleListCards.length <= 1000 && (
                      <button
                        type="button"
                        onClick={() =>
                          setVocabListLimit(visibleListCards.length)
                        }
                        className="btn-tertiary min-h-[38px] rounded-lg px-2.5 text-[11px] sm:min-h-[34px]"
                      >
                        全部展开
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
