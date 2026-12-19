'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BookA,
  CheckCircle2,
  Download,
  Loader2,
  Play,
  ReceiptText,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import type {
  ApiErrorResponse,
  DeleteVocabCardResponse,
  TabCommonProps,
  VocabCard,
  VocabDeckKey,
} from '@/types/compound';
import { isValidHttpUrl } from '@/components/ui-meta';
import { FlashcardModal } from '@/components/english/FlashcardModal';
import { MultiDeckPromptBuilder } from '@/components/english/MultiDeckPromptBuilder';
import { VocabImportModal } from '@/components/english/VocabImportModal';
import {
  MASTERED_STAGE_THRESHOLD,
  VOCAB_DECK_META,
  VOCAB_DECK_ORDER,
  getVocabStageLabel,
  type GetVocabDecksResponse,
  type VocabDeckSummary,
} from '@/components/english/vocab-utils';

function extractHostname(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

export function EnglishTab({
  dashboard,
  onRefresh,
  onStartFocus,
  onOpenCheckout,
  onToast,
}: TabCommonProps) {
  const [decksData, setDecksData] = useState<GetVocabDecksResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exportingDeck, setExportingDeck] = useState<VocabDeckKey | 'all' | null>(null);

  // Flashcard review modal state
  const [flashcardState, setFlashcardState] = useState<{
    open: boolean;
    sessionId: number;
    deckKey: VocabDeckKey | 'all';
    cards: VocabCard[];
    isPracticeAhead: boolean;
  }>({
    open: false,
    sessionId: 0,
    deckKey: 'cet4',
    cards: [],
    isPracticeAhead: false,
  });

  // Bulk import drawer/modal state
  const [importState, setImportState] = useState<{
    open: boolean;
    sessionId: number;
    deck: VocabDeckKey;
  }>({
    open: false,
    sessionId: 0,
    deck: 'cet4',
  });

  // Word table explorer state
  const [activeListDeck, setActiveListDeck] = useState<VocabDeckKey | 'all'>('all');
  const [listDueOnly, setListDueOnly] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // ==========================================================================
  // Fetch Decks & Cards
  // ==========================================================================

  const fetchDecks = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/vocab/decks?deck=all&limit=1000', {
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => null)) as
        | GetVocabDecksResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        setLoadError(
          data && !data.ok && data.error
            ? data.error
            : `词库加载失败（HTTP ${res.status}）`,
        );
        return;
      }

      setDecksData(data);
      setLoadError(null);
    } catch {
      setLoadError('网络连接异常，暂无法读取英语分池词库');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function initLoad() {
      try {
        const res = await fetch('/api/vocab/decks?deck=all&limit=1000', {
          cache: 'no-store',
        });
        if (cancelled) return;
        const data = (await res.json().catch(() => null)) as
          | GetVocabDecksResponse
          | ApiErrorResponse
          | null;
        if (cancelled) return;

        if (!res.ok || !data || !data.ok) {
          setLoadError(
            data && !data.ok && data.error
              ? data.error
              : `词库加载失败（HTTP ${res.status}）`,
          );
          return;
        }

        setDecksData(data);
        setLoadError(null);
      } catch {
        if (!cancelled) {
          setLoadError('网络连接异常，暂无法读取英语分池词库');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void initLoad();
    return () => {
      cancelled = true;
    };
  }, []);

  // ==========================================================================
  // Derived Telemetry
  // ==========================================================================

  const progress = dashboard?.pillars.english;
  const focusedMinutes = progress?.focused_minutes ?? 0;
  const targetMinutes = progress?.target_minutes ?? 60;
  const focusPercent = Math.max(
    0,
    Math.min(100, Math.round(progress?.completion_percent ?? 0)),
  );
  const focusCompleted = Boolean(progress?.completed);

  const englishSiteUrl = dashboard?.english_site_url?.trim() ?? '';
  const hasEnglishUrl = isValidHttpUrl(englishSiteUrl);
  const englishSiteHost = hasEnglishUrl ? extractHostname(englishSiteUrl) : null;

  const today = decksData?.today ?? dashboard?.date ?? new Date().toISOString().slice(0, 10);
  const allCards = useMemo(() => decksData?.cards ?? [], [decksData]);

  const deckSummaries: VocabDeckSummary[] = useMemo(() => {
    if (decksData?.decks) return decksData.decks;
    return VOCAB_DECK_ORDER.map((key) => {
      const meta = VOCAB_DECK_META[key];
      return {
        key,
        name: meta.name,
        full_name: meta.fullName,
        badge: meta.badge,
        description: meta.description,
        total: 0,
        due: 0,
        mastered: 0,
        learning: 0,
        mastery_percent: 0,
      };
    });
  }, [decksData]);

  const totalVocabCount = decksData?.total_count ?? 0;
  const totalDueCount = decksData?.due_count ?? 0;
  const totalMasteredCount = decksData?.mastered_count ?? 0;

  const visibleListCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allCards.filter((card) => {
      if (activeListDeck !== 'all' && card.deck !== activeListDeck) {
        return false;
      }
      if (listDueOnly && card.next_review_date && card.next_review_date > today) {
        return false;
      }
      if (q) {
        const hay = `${card.word} ${card.phonetic ?? ''} ${card.meaning ?? ''} ${card.example ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeListDeck, allCards, listDueOnly, searchQuery, today]);

  // ==========================================================================
  // Handlers
  // ==========================================================================

  function handleOpenEnglishSite() {
    if (!hasEnglishUrl) {
      onToast('尚未配置四级刷词网址，请点击「设置」图标填入英语学习网站 URL');
      return;
    }
    window.open(englishSiteUrl, '_blank', 'noopener,noreferrer');
  }

  function openImportModal(deck: VocabDeckKey) {
    setImportState((prev) => ({
      open: true,
      sessionId: prev.sessionId + 1,
      deck,
    }));
  }

  function handleStartFlashcards(deckKey: VocabDeckKey | 'all') {
    const pool =
      deckKey === 'all'
        ? allCards
        : allCards.filter((card) => card.deck === deckKey);

    if (pool.length === 0) {
      if (deckKey !== 'all') {
        openImportModal(deckKey);
        onToast(`「${VOCAB_DECK_META[deckKey].name}」暂无词条，先粘贴导入一批吧`);
      } else {
        openImportModal('cet4');
        onToast('词库尚未录入词汇，先粘贴导入一批吧');
      }
      return;
    }

    const dueCards = pool.filter(
      (card) => !card.next_review_date || card.next_review_date <= today,
    );

    if (dueCards.length > 0) {
      setFlashcardState((prev) => ({
        open: true,
        sessionId: prev.sessionId + 1,
        deckKey,
        cards: dueCards,
        isPracticeAhead: false,
      }));
    } else {
      // Allow immediate practice-ahead with up to 15 lowest-stage cards
      const practiceCards = [...pool]
        .sort((a, b) => a.stage - b.stage)
        .slice(0, 15);
      setFlashcardState((prev) => ({
        open: true,
        sessionId: prev.sessionId + 1,
        deckKey,
        cards: practiceCards,
        isPracticeAhead: true,
      }));
    }
  }

  const handleCardReviewed = useCallback((updatedCard: VocabCard) => {
      // Optimistically update local decks state for instant feedback
      setDecksData((prev) => {
        if (!prev) return prev;
        const nextCards = prev.cards.map((c) =>
          c.id === updatedCard.id ? updatedCard : c,
        );

        const counters: Record<
          VocabDeckKey,
          { total: number; due: number; mastered: number; learning: number }
        > = {
          cet4: { total: 0, due: 0, mastered: 0, learning: 0 },
          coding: { total: 0, due: 0, mastered: 0, learning: 0 },
          tweet: { total: 0, due: 0, mastered: 0, learning: 0 },
          daily: { total: 0, due: 0, mastered: 0, learning: 0 },
        };

        let globalDue = 0;
        let globalMastered = 0;

        for (const card of nextCards) {
          const stat = counters[card.deck];
          stat.total += 1;
          if (!card.next_review_date || card.next_review_date <= prev.today) {
            stat.due += 1;
            globalDue += 1;
          }
          if (card.stage >= MASTERED_STAGE_THRESHOLD) {
            stat.mastered += 1;
            globalMastered += 1;
          } else if (card.stage > 0) {
            stat.learning += 1;
          }
        }

        const nextDecks = prev.decks.map((d) => {
          const c = counters[d.key];
          return {
            ...d,
            total: c.total,
            due: c.due,
            mastered: c.mastered,
            learning: c.learning,
            mastery_percent:
              c.total > 0 ? Math.round((c.mastered / c.total) * 100) : 0,
          };
        });

        return {
          ...prev,
          decks: nextDecks,
          deck_stats: counters,
          cards: nextCards,
          due_count: globalDue,
          total_count: nextCards.length,
          mastered_count: globalMastered,
          filtered_count: nextCards.length,
        };
      });
    },
    [],
  );

  const handleSessionComplete = useCallback(() => {
    void Promise.all([fetchDecks(true), onRefresh()]);
  }, [fetchDecks, onRefresh]);

  const handleCloseFlashcards = useCallback(
    (hadReviews: boolean) => {
      setFlashcardState((prev) => ({ ...prev, open: false }));
      if (hadReviews) {
        void Promise.all([fetchDecks(true), onRefresh()]);
      }
    },
    [fetchDecks, onRefresh],
  );

  async function handleExportAnki(deckKey: VocabDeckKey | 'all') {
    if (exportingDeck) return;
    setExportingDeck(deckKey);

    try {
      const res = await fetch(`/api/vocab/export?deck=${encodeURIComponent(deckKey)}`, {
        cache: 'no-store',
      });

      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as
          | ApiErrorResponse
          | null;
        onToast(errData?.error || '导出 Anki CSV 失败，请稍后重试');
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const filenameMatch = disposition.match(/filename="?([^"]+)"?/i);
      const filename =
        filenameMatch?.[1] ?? `compoundos-anki-${deckKey}-${today}.csv`;

      const downloadUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = downloadUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(downloadUrl);

      const label =
        deckKey === 'all' ? '全部词库' : VOCAB_DECK_META[deckKey].name;
      onToast(`已导出「${label}」Anki CSV（UTF-8 BOM），可直接导入 Anki`);
    } catch {
      onToast('网络异常，导出 Anki 失败');
    } finally {
      setExportingDeck(null);
    }
  }

  async function handleDeleteCard(card: VocabCard) {
    if (deletingId) return;
    setDeletingId(card.id);
    try {
      const res = await fetch(
        `/api/vocab/cards?id=${encodeURIComponent(card.id)}`,
        { method: 'DELETE' },
      );
      const data = (await res.json().catch(() => null)) as
        | DeleteVocabCardResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error
            ? data.error
            : '删除词条失败，请稍后重试',
        );
        return;
      }

      setConfirmDeleteId(null);
      onToast(`已删除误录词条「${card.word}」`);
      await fetchDecks(true);
    } catch {
      onToast('网络异常，未能删除词条');
    } finally {
      setDeletingId(null);
    }
  }

  // ==========================================================================
  // Render
  // ==========================================================================

  return (
    <div className="space-y-4 lg:space-y-5">
      {/* ==================================================================== */}
      {/* 1. 顶部英语指挥条                                                     */}
      {/* ==================================================================== */}
      <section
        aria-label="英语实战指挥条"
        className="surface-card rounded-2xl border border-sky-500/25 p-4 sm:p-5"
      >
        {/* Top Row: Identity + Focus Progress Pill */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/14 text-sky-400">
              <BookA className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight text-zinc-100 sm:text-lg">
                  英语实战工作台
                </h1>
                {focusCompleted && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    今日已达标
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-zinc-400">
                四级刷词 → 分池词库 SRS → 1 分钟滑卡 → 跨词库造句结账
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="rounded-xl bg-zinc-950/80 px-3 py-1.5 text-right font-mono tabular-nums">
              <div className="text-sm font-bold text-sky-300">
                {focusedMinutes}
                <span className="text-xs font-normal text-zinc-500">
                  {' '}
                  / {targetMinutes}m
                </span>
              </div>
              <div className="text-[10px] text-zinc-500">
                今日英语专注 · {focusPercent}%
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                void Promise.all([fetchDecks(), onRefresh()]);
                onToast('已刷新英语词库与专注数据');
              }}
              disabled={loading}
              aria-label="刷新英语工作台"
              title="刷新数据"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 active:scale-95 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Slim Today English Progress Track */}
        <div className="mt-3.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              focusCompleted
                ? 'bg-gradient-to-r from-emerald-500 to-emerald-300'
                : 'bg-gradient-to-r from-sky-500 to-sky-300'
            }`}
            style={{ width: `${focusPercent}%` }}
          />
        </div>

        {/* Primary Command Actions */}
        <div className="mt-4 grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={handleOpenEnglishSite}
            className={`inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold transition active:scale-[0.98] sm:w-auto ${
              hasEnglishUrl
                ? 'bg-sky-500 text-zinc-950 shadow-[0_8px_22px_-8px_rgba(14,165,233,0.6)] hover:bg-sky-400'
                : 'border border-amber-500/35 bg-amber-500/12 text-amber-200 hover:bg-amber-500/18'
            }`}
          >
            <span>去四级网站刷词</span>
            <ArrowUpRight className="h-4 w-4 shrink-0" />
            {englishSiteHost && (
              <span className="hidden rounded bg-zinc-950/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold sm:inline">
                {englishSiteHost}
              </span>
            )}
          </button>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <button
              type="button"
              onClick={() => onStartFocus('english', 25)}
              className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-amber-500/14 px-3.5 text-xs font-semibold text-amber-200 ring-1 ring-inset ring-amber-500/30 transition hover:bg-amber-500/22 active:scale-[0.98]"
            >
              <Play className="h-3.5 w-3.5 shrink-0 fill-amber-400/50 text-amber-400" />
              <span className="truncate">开始 25m 英语专注</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenCheckout('english')}
              className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-zinc-900 px-3.5 text-xs font-semibold text-zinc-100 ring-1 ring-inset ring-zinc-800 transition hover:bg-zinc-800 active:scale-[0.98]"
            >
              <ReceiptText className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span className="truncate">英语结账</span>
            </button>
          </div>
        </div>

        {/* Clear inline reminder if English site URL is missing */}
        {!hasEnglishUrl && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
            <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              尚未配置四级刷词网站链接，请点击侧边栏/右上角「设置」填入你的英语刷词网址。
            </span>
          </div>
        )}
      </section>

      {/* Warning / Error Banner if Supabase unconfigured or migration missing */}
      {(loadError || decksData?.warning) && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <p className="leading-relaxed">{loadError || decksData?.warning}</p>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 2. 分池词库网络（2×2 精致卡片网格，手机端双列紧凑排布）                 */}
      {/* ==================================================================== */}
      <section aria-label="分池词库网络" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-zinc-100 sm:text-base">
              分池词库网络
            </h2>
            <span className="rounded-full bg-zinc-900 px-2 py-0.5 font-mono text-[11px] tabular-nums text-zinc-400">
              共 {totalVocabCount} 词 · 掌握 {totalMasteredCount}
            </span>
          </div>

          {totalDueCount > 0 && (
            <button
              type="button"
              onClick={() => handleStartFlashcards('all')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-amber-500/15 px-3.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/22 active:scale-[0.98]"
            >
              <Zap className="h-3.5 w-3.5 text-amber-400" />
              <span>全库联刷 ({totalDueCount} 待复习)</span>
            </button>
          )}
        </div>

        {/* Strict 2x2 Grid on Mobile (375px) & Desktop */}
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5">
          {deckSummaries.map((deck) => {
            const meta = VOCAB_DECK_META[deck.key];
            const isExporting = exportingDeck === deck.key;
            const hasDue = deck.due > 0;
            const isUrgentDue = deck.due >= 10;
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
                className="surface-card flex min-w-0 flex-col justify-between rounded-2xl border border-zinc-800/85 p-3 transition hover:border-zinc-700/90 sm:p-4"
              >
                {/* Deck Header (clickable to focus word list below) */}
                <div>
                  <button
                    type="button"
                    onClick={() => setActiveListDeck(deck.key)}
                    className="group w-full text-left"
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${meta.dotColor}`}
                        />
                        <h3 className="truncate text-xs font-semibold text-zinc-100 group-hover:text-white sm:text-sm">
                          {deck.name}
                        </h3>
                      </div>

                      {/* Due Red / Amber Badge */}
                      {hasDue ? (
                        <span
                          className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums sm:px-2 ${
                            isUrgentDue
                              ? 'bg-rose-500/18 text-rose-300'
                              : 'bg-amber-500/18 text-amber-300'
                          }`}
                        >
                          {deck.due}待刷
                        </span>
                      ) : deck.total > 0 ? (
                        <span className="shrink-0 rounded-full bg-emerald-500/14 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300 sm:px-2">
                          已清
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-full bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 sm:px-2">
                          空库
                        </span>
                      )}
                    </div>

                    <p className="mt-1 hidden truncate text-[11px] text-zinc-500 sm:block">
                      {deck.description}
                    </p>

                    {/* Counts + Mastery Bar */}
                    <div className="mt-2.5 sm:mt-3">
                      <div className="flex items-baseline justify-between gap-1 font-mono text-[11px] tabular-nums">
                        <span className="truncate text-zinc-300">
                          <strong className="text-sm text-zinc-100 sm:text-base">
                            {deck.total}
                          </strong>
                          <span className="ml-0.5 text-[10px] text-zinc-500">词</span>
                        </span>
                        <span className="shrink-0 text-[10px] text-zinc-400">
                          掌握 {deck.mastered}
                          <span className="hidden sm:inline">
                            {' '}
                            ({deck.mastery_percent}%)
                          </span>
                        </span>
                      </div>

                      <div
                        title={`已掌握 ${deck.mastered} 词 · 巩固中 ${deck.learning} 词 · 总计 ${deck.total} 词`}
                        className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-zinc-900"
                      >
                        {deck.mastery_percent > 0 && (
                          <div
                            className="h-full bg-emerald-400 transition-all duration-500"
                            style={{ width: `${deck.mastery_percent}%` }}
                          />
                        )}
                        {learningPct > 0 && (
                          <div
                            className={`h-full opacity-50 transition-all duration-500 ${meta.barColor}`}
                            style={{ width: `${learningPct}%` }}
                          />
                        )}
                      </div>
                    </div>
                  </button>
                </div>

                {/* Actions: >= 44px touch targets even at 375px 2-col layout */}
                <div className="mt-3 space-y-1.5 sm:mt-3.5">
                  <button
                    type="button"
                    onClick={() => handleStartFlashcards(deck.key)}
                    className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-semibold transition active:scale-[0.97] ${
                      hasDue
                        ? `${meta.accentBg} ${meta.accentText} ring-1 ring-inset ${meta.accentBorder} hover:brightness-110`
                        : 'bg-zinc-900 text-zinc-200 hover:bg-zinc-800'
                    }`}
                  >
                    <Zap className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">
                      {hasDue ? '开始刷卡' : deck.total > 0 ? '提前刷卡' : '开始刷卡'}
                    </span>
                  </button>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => openImportModal(deck.key)}
                      title={`批量导入至${deck.name}`}
                      className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-zinc-900/90 px-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100 active:scale-[0.97] sm:text-xs"
                    >
                      <Upload className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                      <span className="truncate sm:hidden">导入</span>
                      <span className="hidden truncate sm:inline">批量导入</span>
                    </button>

                    <button
                      type="button"
                      disabled={isExporting || deck.total === 0}
                      onClick={() => void handleExportAnki(deck.key)}
                      title={`导出${deck.name}为 Anki CSV`}
                      className="flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-zinc-900/90 px-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 sm:text-xs"
                    >
                      {isExporting ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-400" />
                      ) : (
                        <Download className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                      )}
                      <span className="truncate sm:hidden">导出</span>
                      <span className="hidden truncate sm:inline">导出 Anki</span>
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* ==================================================================== */}
      {/* 3. 跨词库实战提示词拼装器                                             */}
      {/* ==================================================================== */}
      <MultiDeckPromptBuilder
        cards={allCards}
        today={today}
        onOpenCheckout={onOpenCheckout}
        onToast={onToast}
      />

      {/* ==================================================================== */}
      {/* 4. 词库词表管理（检索 / 仅待复习筛选 / 删除误录词条 / 全库导出）          */}
      {/* ==================================================================== */}
      <section
        aria-label="词库词表明细"
        className="surface-card rounded-2xl border border-zinc-800/85 p-4 sm:p-5"
      >
        {/* Header & Global Export */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100 sm:text-base">
              词表管理与纠错
            </h2>
            <p className="text-[11px] text-zinc-500">
              支持按词库或到期状态筛选，随时清理误录词条或全量导出 Anki
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                openImportModal(activeListDeck === 'all' ? 'cet4' : activeListDeck)
              }
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-sky-500/14 px-3.5 text-xs font-semibold text-sky-300 transition hover:bg-sky-500/22 active:scale-[0.98]"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>导入词条</span>
            </button>

            <button
              type="button"
              disabled={exportingDeck === 'all' || totalVocabCount === 0}
              onClick={() => void handleExportAnki('all')}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-zinc-900 px-3.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {exportingDeck === 'all' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
              ) : (
                <Download className="h-3.5 w-3.5 text-emerald-400" />
              )}
              <span>导出全库</span>
            </button>
          </div>
        </div>

        {/* Filter Bar: Deck Pills + Search + DueOnly */}
        <div className="mt-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveListDeck('all')}
              className={`min-h-[44px] rounded-xl px-3 text-xs font-semibold transition ${
                activeListDeck === 'all'
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              全部 ({totalVocabCount})
            </button>
            {deckSummaries.map((d) => {
              const meta = VOCAB_DECK_META[d.key];
              const isActive = activeListDeck === d.key;
              return (
                <button
                  key={d.key}
                  type="button"
                  onClick={() => setActiveListDeck(d.key)}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition ${
                    isActive
                      ? `${meta.accentBg} ${meta.accentText}`
                      : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${meta.dotColor}`} />
                  <span>{d.name}</span>
                  <span className="font-mono text-[10px] opacity-75">
                    {d.total}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜索单词、释义或例句…"
                className="h-11 w-full rounded-xl border border-zinc-800/90 bg-zinc-950/80 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500/60 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => setListDueOnly((v) => !v)}
              className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold transition ${
                listDueOnly
                  ? 'bg-amber-500/18 text-amber-300'
                  : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <span>仅看今日待复习</span>
            </button>
          </div>
        </div>

        {/* Word Rows */}
        <div className="mt-3">
          {loading && !decksData ? (
            <div className="flex min-h-[120px] items-center justify-center gap-2 text-xs text-zinc-500">
              <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
              <span>正在加载词库卡片…</span>
            </div>
          ) : visibleListCards.length === 0 ? (
            <div className="flex min-h-[130px] flex-col items-center justify-center rounded-xl bg-zinc-950/50 px-4 py-6 text-center">
              <Sparkles className="mb-2 h-5 w-5 text-zinc-600" />
              <p className="text-xs font-medium text-zinc-300">
                {totalVocabCount === 0
                  ? '词库还是空的，粘贴第一批生词开始积累复利'
                  : '当前筛选条件下没有匹配的词条'}
              </p>
              {totalVocabCount === 0 && (
                <button
                  type="button"
                  onClick={() => openImportModal('cet4')}
                  className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-sky-500 px-4 text-xs font-semibold text-zinc-950 transition hover:bg-sky-400"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>批量粘贴导入首批词汇</span>
                </button>
              )}
            </div>
          ) : (
            <div className="max-h-[420px] divide-y divide-zinc-800/60 overflow-y-auto pr-1">
              {visibleListCards.slice(0, 120).map((card) => {
                const meta = VOCAB_DECK_META[card.deck];
                const isDue = !card.next_review_date || card.next_review_date <= today;
                const isConfirming = confirmDeleteId === card.id;
                const isDeleting = deletingId === card.id;

                return (
                  <div
                    key={card.id}
                    className="flex items-start justify-between gap-3 py-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="break-words text-sm font-semibold text-zinc-100">
                          {card.word}
                        </span>
                        {card.phonetic && (
                          <span className="font-mono text-[11px] text-zinc-500">
                            {card.phonetic}
                          </span>
                        )}
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-medium ${meta.accentBg} ${meta.accentText}`}
                        >
                          {meta.badge}
                        </span>
                        <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                          {getVocabStageLabel(card.stage)}
                        </span>
                        {isDue ? (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                            今日待复习
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] text-zinc-500">
                            下次 {card.next_review_date}
                          </span>
                        )}
                      </div>

                      {card.meaning && (
                        <p className="text-xs leading-relaxed text-zinc-300">
                          {card.meaning}
                        </p>
                      )}
                      {card.example && (
                        <p className="text-[11px] leading-relaxed text-zinc-500">
                          例句：{card.example}
                        </p>
                      )}
                    </div>

                    {/* Delete mistaken word button (2-step inline confirm) */}
                    <div className="flex shrink-0 items-center gap-1">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDeleteCard(card)}
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-rose-500 px-3 text-xs font-semibold text-zinc-950 transition hover:bg-rose-400 disabled:opacity-50"
                          >
                            {isDeleting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <span>确认删</span>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="inline-flex min-h-[44px] items-center rounded-xl bg-zinc-900 px-2.5 text-xs text-zinc-400 transition hover:text-zinc-200"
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
                          className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-500 transition hover:bg-rose-500/12 hover:text-rose-300 active:scale-95"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {visibleListCards.length > 120 && (
                <div className="py-3 text-center font-mono text-[11px] text-zinc-500">
                  当前展示前 120 词，共 {visibleListCards.length} 词（可用搜索框快速定位）
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* ==================================================================== */}
      {/* MODALS: 1-Min Flashcard Review + Bulk Paste Import Drawer             */}
      {/* ==================================================================== */}
      {flashcardState.open && (
        <FlashcardModal
          key={flashcardState.sessionId}
          open={flashcardState.open}
          deckKey={flashcardState.deckKey}
          initialCards={flashcardState.cards}
          isPracticeAhead={flashcardState.isPracticeAhead}
          onClose={handleCloseFlashcards}
          onCardReviewed={handleCardReviewed}
          onSessionComplete={handleSessionComplete}
          onToast={onToast}
        />
      )}

      {importState.open && (
        <VocabImportModal
          key={importState.sessionId}
          open={importState.open}
          initialDeck={importState.deck}
          onClose={() => setImportState((prev) => ({ ...prev, open: false }))}
          onImported={async () => {
            await fetchDecks(true);
          }}
          onToast={onToast}
        />
      )}
    </div>
  );
}
