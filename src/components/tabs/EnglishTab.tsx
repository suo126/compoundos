'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  BookCheck,
  Check,
  ClipboardPaste,
  Download,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import { buildInterrogationPrompt } from '@/lib/prompts';
import type {
  ApiErrorResponse,
  CheckoutResponse,
  DeleteVocabCardResponse,
  SyncStatus,
  TabCommonProps,
  VocabCard,
  VocabDeckKey,
} from '@/types/compound';
import { SyncStatusBadges } from '@/components/SyncStatusBadges';
import { copyTextToClipboard, isValidHttpUrl } from '@/components/ui-meta';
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

  // 「不背单词」1-line quick-log & forced-output state
  const [bbdcWords, setBbdcWords] = useState<string>('30');
  const [bbdcMinutes, setBbdcMinutes] = useState<string>('20');
  const [submittingBbdc, setSubmittingBbdc] = useState<boolean>(false);
  const [bbdcSyncStatus, setBbdcSyncStatus] = useState<SyncStatus | null>(null);
  const [copiedInterrogationPrompt, setCopiedInterrogationPrompt] =
    useState<boolean>(false);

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

  async function handleQuickLogBbdc(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submittingBbdc) return;

    const words = Math.round(Number(bbdcWords));
    const minutes = Math.round(Number(bbdcMinutes));
    if (!Number.isFinite(words) || words < 1 || words > 5000) {
      onToast('请输入有效的背词数量（1 ~ 5000 词）');
      return;
    }
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 300) {
      onToast('请输入有效的学习时长（1 ~ 300 分钟）');
      return;
    }

    setSubmittingBbdc(true);
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'quick_loot',
          pillar: 'english',
          title: `不背单词 ${words} 词`,
          loot_summary: `「不背单词」完成 ${words} 词复习，专注 ${minutes} 分钟`,
          duration_minutes: minutes,
          tags: ['不背单词', '背单词'],
        }),
      });

      if (res.status === 401) {
        onToast('访问会话已失效，请重新输入 PIN 解锁');
        void onRefresh();
        return;
      }

      const data = (await res.json().catch(() => null)) as
        | CheckoutResponse
        | ApiErrorResponse
        | null;

      if (!res.ok || !data || !data.ok) {
        onToast(
          data && !data.ok && data.error
            ? data.error
            : '快记打卡失败，请稍后重试',
        );
        return;
      }

      setBbdcSyncStatus(data.sync_status);
      await Promise.resolve(onRefresh());
      onToast(`已记录「不背单词」${words} 词 · ${minutes}m`, data.xp_earned);
    } catch {
      onToast('网络异常，未能提交「不背单词」快记');
    } finally {
      setSubmittingBbdc(false);
    }
  }

  async function handleCopyEnglishInterrogationPrompt() {
    const dueWords = allCards
      .filter((c) => !c.next_review_date || c.next_review_date <= today)
      .slice(0, 8)
      .map((c) => c.word);
    const fallbackWords =
      dueWords.length > 0 ? dueWords : allCards.slice(0, 8).map((c) => c.word);

    const prompt = buildInterrogationPrompt('english', {
      sourceName: '不背单词',
      vocabWords: fallbackWords,
    });
    const ok = await copyTextToClipboard(prompt);
    if (ok) {
      setCopiedInterrogationPrompt(true);
      onToast(
        fallbackWords.length > 0
          ? `已复制「英语用法/搭配拷问」提示词（含 ${fallbackWords.length} 词），拷问完发送「结账」粘贴入库`
          : '已复制「不背单词用法/搭配拷问」提示词，粘贴到 Gemini 拷问后发送「结账」入库',
      );
      window.setTimeout(() => setCopiedInterrogationPrompt(false), 1800);
    }
  }

  // ==========================================================================
  // Render
  // ==========================================================================

  return (
    <div className="min-w-0 space-y-5">
      {/* ==================================================================== */}
      {/* 1. OPEN EDITORIAL HEADER — STRICT 3-TIER + SINGLE IMPORT ACTION      */}
      {/* ==================================================================== */}
      <section
        aria-label="英语实战指挥条"
        className="border-b border-white/[0.08] pb-5"
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#60a5fa]" />
              <h1 className="text-xl font-semibold tracking-[-0.025em] text-[#f2f3f5] sm:text-2xl">
                英语实战
              </h1>
              {focusCompleted && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#34d399]">
                  <Check className="h-3.5 w-3.5 stroke-[2.5]" />
                  今日已达标
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[#9aa0ad]">
              外部 App 快记打卡 · 分池词库 SRS · 1 分钟滑卡 · 造句结账
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <div className="text-right tabular-nums">
              <div className="font-mono text-lg font-semibold leading-none text-[#f2f3f5] sm:text-xl">
                {focusedMinutes}
                <span className="ml-0.5 text-xs font-normal text-[#8e95a2]">
                  /{targetMinutes}m
                </span>
              </div>
              <div className="mt-1 text-[11px] text-[#8e95a2]">
                今日专注 {focusPercent}%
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
              title="刷新英语词库与专注数据"
              className="btn-tertiary inline-flex h-10 items-center justify-center gap-1.5 px-2.5 text-xs font-medium transition active:scale-95 disabled:opacity-50 sm:h-8"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">刷新</span>
            </button>
          </div>
        </div>

        {/* Slim Warm-Amber Progress Hairline */}
        <div className="mt-4 h-[3px] w-full overflow-hidden rounded-full bg-white/[0.07]">
          <div
            className="progress-fill h-full rounded-full transition-all duration-500"
            style={{ width: `${focusPercent}%` }}
          />
        </div>

        {/* Strict 3-Tier Command Bar with ONE Unified Import CTA */}
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={handleOpenEnglishSite}
            className="btn-primary inline-flex h-10 w-full items-center justify-center gap-2 px-4 text-xs font-semibold transition active:scale-[0.98] sm:h-9 sm:w-auto"
          >
            <span>去四级网站刷词</span>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
            {englishSiteHost && (
              <span className="hidden rounded bg-black/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#22252c] sm:inline">
                {englishSiteHost}
              </span>
            )}
          </button>

          <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center">
            <button
              type="button"
              onClick={() => onStartFocus('english', 25)}
              className="btn-secondary inline-flex h-10 items-center justify-center gap-1.5 px-3.5 text-xs font-medium transition active:scale-[0.98] sm:h-9"
            >
              <Play className="h-3.5 w-3.5 shrink-0 text-[#e5b15c]" />
              <span className="truncate">25m 英语专注</span>
            </button>

            <button
              type="button"
              onClick={() =>
                openImportModal(activeListDeck === 'all' ? 'cet4' : activeListDeck)
              }
              className="btn-secondary inline-flex h-10 items-center justify-center gap-1.5 px-3.5 text-xs font-medium transition active:scale-[0.98] sm:h-9"
            >
              <Upload className="h-3.5 w-3.5 shrink-0 text-[#9aa0ad]" />
              <span className="truncate">导入词条</span>
            </button>
          </div>
        </div>

        {!hasEnglishUrl && (
          <div className="mt-3 flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#141518] px-3 py-2 text-[11px] text-[#bcc2ce]">
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-[#e5b15c]" />
            <span>
              尚未配置四级刷词网站链接，请在「设置」中填入网址。
            </span>
          </div>
        )}
      </section>

      {/* ==================================================================== */}
      {/* 1.5 FRICTIONLESS 「不背单词」今日快记 + 强制输出闭环                    */}
      {/* ==================================================================== */}
      <div className="space-y-2.5">
        <form
          onSubmit={(e) => void handleQuickLogBbdc(e)}
          aria-label="不背单词今日快记"
          className="surface-glass flex flex-col gap-3 rounded-xl px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <BookCheck className="h-4 w-4 shrink-0 text-[#e5b15c]" />
            <div className="min-w-0">
              <span className="text-xs font-semibold text-[#f2f3f5]">
                「不背单词」今日快记
              </span>
              <span className="ml-2 hidden text-xs text-[#9aa0ad] md:inline">
                外部刷词 App 完赛后 3 秒记入英语支柱并同步三路知识库
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            <label className="input-obsidian inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs sm:h-8">
              <span className="text-[#8e95a2]">词数</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={5000}
                value={bbdcWords}
                onChange={(e) => setBbdcWords(e.target.value)}
                aria-label="不背单词今日背词数"
                className="w-12 bg-transparent text-right font-mono font-semibold tabular-nums text-[#f2f3f5] focus:outline-none"
              />
              <span className="text-[11px] text-[#8e95a2]">词</span>
            </label>

            <label className="input-obsidian inline-flex h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs sm:h-8">
              <span className="text-[#8e95a2]">时长</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={300}
                value={bbdcMinutes}
                onChange={(e) => setBbdcMinutes(e.target.value)}
                aria-label="不背单词学习分钟数"
                className="w-11 bg-transparent text-right font-mono font-semibold tabular-nums text-[#f2f3f5] focus:outline-none"
              />
              <span className="text-[11px] text-[#8e95a2]">分</span>
            </label>

            <button
              type="submit"
              disabled={submittingBbdc}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#d99b43]/45 bg-[#d99b43]/16 px-3.5 text-xs font-semibold text-[#f7dca8] transition hover:bg-[#d99b43]/26 active:scale-[0.98] disabled:opacity-50 sm:h-8"
            >
              {submittingBbdc ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5 stroke-[2.5]" />
              )}
              <span>打卡入账</span>
            </button>
          </div>
        </form>

        {bbdcSyncStatus && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#141518] px-3.5 py-2">
            <span className="text-[11px] text-[#9aa0ad]">
              「不背单词」同步回执
            </span>
            <SyncStatusBadges syncStatus={bbdcSyncStatus} variant="compact" />
          </div>
        )}

        {/* Forced-Output Loop Ribbon: Copy Gemini Interrogation Prompt -> Paste JSON & Sync */}
        <div className="flex flex-col gap-2.5 rounded-xl border border-white/[0.08] bg-[#141518] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#f2f3f5]">
              强制输出闭环 · 背完词立刻用 Gemini 拷问用法与搭配
            </p>
            <p className="mt-0.5 text-[11px] text-[#8e95a2]">
              造句纠偏 + 地道替换 → 粘贴 JSON 一键同步 Notion · Sheets · Docs
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyEnglishInterrogationPrompt()}
              className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-medium transition active:scale-[0.98] sm:h-8 ${
                copiedInterrogationPrompt
                  ? 'border border-[#34d399]/40 bg-[#34d399]/14 text-[#6ee7b7]'
                  : 'border border-[#d99b43]/40 bg-[#d99b43]/14 text-[#f7dca8] hover:bg-[#d99b43]/22'
              }`}
            >
              {copiedInterrogationPrompt ? (
                <Check className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#e5b15c]" />
              )}
              <span>
                {copiedInterrogationPrompt
                  ? '已复制拷问提示词'
                  : '复制 Gemini 拷问提示词'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onOpenCheckout('english')}
              className="btn-secondary inline-flex h-9 items-center justify-center gap-1.5 px-3 text-xs font-medium transition active:scale-[0.98] sm:h-8"
            >
              <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-[#9aa0ad]" />
              <span>粘贴 JSON 入库并同步</span>
            </button>
          </div>
        </div>
      </div>

      {(loadError || decksData?.warning) && (
        <div className="flex items-start gap-2.5 rounded-xl border border-white/[0.09] bg-[#141518] px-4 py-3 text-xs text-[#bcc2ce]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#e5b15c]" />
          <p className="leading-relaxed">{loadError || decksData?.warning}</p>
        </div>
      )}

      {/* ==================================================================== */}
      {/* 2. UNIFIED 2×2 VOCAB DECKS MATRIX (ZERO DUPLICATE IMPORT BUTTONS)    */}
      {/* ==================================================================== */}
      <section aria-label="分池词库网络" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5]">
              分池词库
            </h2>
            {totalVocabCount > 0 ? (
              <span className="font-mono text-xs tabular-nums text-[#8e95a2]">
                共 {totalVocabCount} 词 · 掌握 {totalMasteredCount}
              </span>
            ) : (
              <span className="text-xs text-[#8e95a2]">
                点击任意词库或顶部「导入词条」开始积累
              </span>
            )}
          </div>

          {totalDueCount > 0 && (
            <button
              type="button"
              onClick={() => handleStartFlashcards('all')}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#d99b43]/40 bg-[#d99b43]/14 px-3 text-xs font-medium text-[#f7dca8] transition hover:bg-[#d99b43]/22 active:scale-[0.98] sm:h-8"
            >
              <Zap className="h-3.5 w-3.5 text-[#e5b15c]" />
              <span>全库联刷 ({totalDueCount})</span>
            </button>
          )}
        </div>

        <div className="surface-glass overflow-hidden rounded-2xl">
          <div className="grid grid-cols-2">
            {deckSummaries.map((deck, idx) => {
              const meta = VOCAB_DECK_META[deck.key];
              const isExporting = exportingDeck === deck.key;
              const hasDue = deck.due > 0;
              const learningPct =
                deck.total > 0
                  ? Math.min(
                      100 - deck.mastery_percent,
                      Math.round((deck.learning / deck.total) * 100),
                    )
                  : 0;

              const borderClass = [
                idx >= 2 ? 'border-t border-white/[0.07]' : '',
                idx % 2 === 1 ? 'border-l border-white/[0.07]' : '',
              ].join(' ');

              return (
                <article
                  key={deck.key}
                  className={`flex min-w-0 flex-col justify-between p-3.5 transition-colors hover:bg-white/[0.025] sm:p-5 ${borderClass}`}
                >
                  <div>
                    <button
                      type="button"
                      onClick={() =>
                        deck.total > 0
                          ? setActiveListDeck(deck.key)
                          : openImportModal(deck.key)
                      }
                      title={
                        deck.total > 0
                          ? `在下方词表筛选「${deck.name}」`
                          : `点击导入词条至「${deck.name}」`
                      }
                      className="group w-full text-left"
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotColor}`}
                          />
                          <h3 className="truncate text-[13px] font-semibold text-[#f2f3f5] sm:text-sm">
                            {deck.name}
                          </h3>
                        </div>

                        {hasDue ? (
                          <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-[#e5b15c]">
                            {deck.due} 待刷
                          </span>
                        ) : deck.total > 0 ? (
                          <span className="shrink-0 text-[11px] text-[#34d399]">
                            已清
                          </span>
                        ) : (
                          <span className="shrink-0 text-[11px] text-[#8e95a2] transition group-hover:text-[#f2f3f5]">
                            空库
                          </span>
                        )}
                      </div>

                      <p className="mt-1 hidden truncate text-xs text-[#8e95a2] sm:block">
                        {deck.description}
                      </p>

                      {deck.total > 0 ? (
                        <div className="mt-3 sm:mt-3.5">
                          <div className="flex items-baseline justify-between gap-1 tabular-nums">
                            <div>
                              <strong className="text-xl font-semibold tracking-tight text-[#f2f3f5] sm:text-2xl">
                                {deck.total}
                              </strong>
                              <span className="ml-1 text-xs text-[#8e95a2]">
                                词
                              </span>
                            </div>
                            <span className="shrink-0 font-mono text-[11px] text-[#9aa0ad]">
                              <span className="hidden sm:inline">掌握 {deck.mastered} (</span>
                              {deck.mastery_percent}%
                              <span className="hidden sm:inline">)</span>
                            </span>
                          </div>

                          <div
                            title={`已掌握 ${deck.mastered} 词 · 巩固中 ${deck.learning} 词 · 总计 ${deck.total} 词`}
                            className="mt-2 flex h-[3px] w-full overflow-hidden rounded-full bg-white/[0.07] sm:mt-2.5"
                          >
                            {deck.mastery_percent > 0 && (
                              <div
                                className="progress-fill h-full transition-all duration-500"
                                style={{ width: `${deck.mastery_percent}%` }}
                              />
                            )}
                            {learningPct > 0 && (
                              <div
                                className="h-full bg-[#d99b43]/35 transition-all duration-500"
                                style={{ width: `${learningPct}%` }}
                              />
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2.5 flex items-baseline justify-between gap-2 text-xs text-[#8e95a2]">
                          <span className="font-mono tabular-nums">0 词</span>
                          <span className="text-[11px] text-[#8e95a2] opacity-80 transition group-hover:text-[#e5b15c] group-hover:opacity-100">
                            点击录入 →
                          </span>
                        </div>
                      )}
                    </button>
                  </div>

                  {/* Only show action buttons on populated decks — eliminates 4 duplicate import buttons! */}
                  {deck.total > 0 && (
                    <div className="mt-3 flex items-center gap-1.5 sm:mt-4 sm:gap-2">
                      <button
                        type="button"
                        onClick={() => handleStartFlashcards(deck.key)}
                        className={`flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition active:scale-[0.98] sm:h-9 sm:px-3 ${
                          hasDue
                            ? 'btn-secondary text-[#f2f3f5]'
                            : 'btn-tertiary border border-white/[0.07] text-[#9aa0ad] hover:text-[#f2f3f5]'
                        }`}
                      >
                        <Zap
                          className={`h-3.5 w-3.5 shrink-0 ${
                            hasDue ? 'text-[#e5b15c]' : 'text-[#8e95a2]'
                          }`}
                        />
                        <span className="truncate">
                          {hasDue ? '开始刷卡' : '提前刷卡'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={isExporting}
                        onClick={() => void handleExportAnki(deck.key)}
                        title={`导出「${deck.name}」为 Anki CSV`}
                        className="btn-tertiary hidden h-9 items-center justify-center gap-1 px-2 text-[11px] font-medium transition active:scale-[0.98] disabled:cursor-not-allowed sm:inline-flex"
                      >
                        {isExporting ? (
                          <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                        ) : (
                          <Download className="h-3 w-3 shrink-0" />
                        )}
                        <span>导出</span>
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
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
      {/* 4. OPEN CANVAS VOCAB TABLE (COLLAPSED QUIETLY WHEN EMPTY)             */}
      {/* ==================================================================== */}
      <section
        aria-label="词库词表明细"
        className="border-t border-white/[0.08] pt-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h2 className="text-sm font-semibold text-[#f2f3f5]">
              词表管理
            </h2>
            {totalVocabCount > 0 && (
              <p className="mt-0.5 text-xs text-[#9aa0ad]">
                按词库或到期状态筛选，清理误录词条或全量导出 Anki
              </p>
            )}
          </div>

          {totalVocabCount > 0 && (
            <button
              type="button"
              disabled={exportingDeck === 'all'}
              onClick={() => void handleExportAnki('all')}
              title="导出全部词库为 Anki CSV (UTF-8 BOM)"
              className="btn-secondary inline-flex h-10 items-center gap-1.5 px-3 text-xs font-medium transition active:scale-[0.98] disabled:cursor-not-allowed sm:h-8"
            >
              {exportingDeck === 'all' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>导出全库</span>
            </button>
          )}
        </div>

        {/* Hide dead search & deck filter controls when deck is empty */}
        {totalVocabCount > 0 && (
          <div className="mt-4 space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveListDeck('all')}
                className={`h-10 rounded-lg px-3 text-xs font-medium transition sm:h-8 sm:px-2.5 ${
                  activeListDeck === 'all'
                    ? 'border border-[#d99b43]/45 bg-[#d99b43]/16 text-[#f2f3f5]'
                    : 'border border-white/[0.08] bg-white/[0.03] text-[#9aa0ad] hover:bg-white/[0.06] hover:text-[#f2f3f5]'
                }`}
              >
                全部 ({totalVocabCount})
              </button>
              {deckSummaries
                .filter((d) => d.total > 0)
                .map((d) => {
                  const meta = VOCAB_DECK_META[d.key];
                  const isActive = activeListDeck === d.key;
                  return (
                    <button
                      key={d.key}
                      type="button"
                      onClick={() => setActiveListDeck(d.key)}
                      className={`inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition sm:h-8 sm:px-2.5 ${
                        isActive
                          ? 'border border-[#d99b43]/45 bg-[#d99b43]/16 text-[#f2f3f5]'
                          : 'border border-white/[0.08] bg-white/[0.03] text-[#9aa0ad] hover:bg-white/[0.06] hover:text-[#f2f3f5]'
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotColor}`} />
                      <span>{d.name}</span>
                      <span className="font-mono text-[10px] tabular-nums opacity-75">
                        {d.total}
                      </span>
                    </button>
                  );
                })}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8e95a2]" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索单词、释义或例句…"
                  className="input-obsidian h-10 w-full rounded-lg pl-8 pr-3 text-xs sm:h-9"
                />
              </div>

              <button
                type="button"
                onClick={() => setListDueOnly((v) => !v)}
                className={`inline-flex h-10 shrink-0 items-center justify-center rounded-lg px-3 text-xs font-medium transition sm:h-9 ${
                  listDueOnly
                    ? 'border border-[#d99b43]/45 bg-[#d99b43]/16 text-[#f7dca8]'
                    : 'btn-secondary text-[#9aa0ad]'
                }`}
              >
                仅看今日待复习
              </button>
            </div>
          </div>
        )}

        {/* Word Rows */}
        <div className="mt-3">
          {loading && !decksData ? (
            <div className="flex min-h-[72px] items-center justify-center gap-2 text-xs text-[#8e95a2]">
              <Loader2 className="h-4 w-4 animate-spin text-[#e5b15c]" />
              <span>正在加载词库…</span>
            </div>
          ) : visibleListCards.length === 0 ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#141518] px-4 py-3.5 text-xs text-[#9aa0ad]">
              {totalVocabCount === 0
                ? '词表为空 — 点击顶部「导入词条」粘贴词表或 CSV 后，即可在此检索、管理与导出 Anki。'
                : '当前筛选条件下没有匹配词条。'}
            </div>
          ) : (
            <div className="max-h-[420px] divide-y divide-white/[0.05] overflow-y-auto border-y border-white/[0.07] pr-1">
              {visibleListCards.slice(0, 120).map((card) => {
                const meta = VOCAB_DECK_META[card.deck];
                const isDue = !card.next_review_date || card.next_review_date <= today;
                const isConfirming = confirmDeleteId === card.id;
                const isDeleting = deletingId === card.id;

                return (
                  <div
                    key={card.id}
                    className="flex items-start justify-between gap-3 py-3 transition-colors hover:bg-white/[0.02]"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <span className="inline-flex items-center gap-2">
                          <span className={`h-1.5 w-1.5 rounded-full ${meta.dotColor}`} />
                          <span className="break-words text-[13.5px] font-semibold text-[#f2f3f5]">
                            {card.word}
                          </span>
                        </span>
                        {card.phonetic && (
                          <span className="font-mono text-[11px] text-[#8e95a2]">
                            {card.phonetic}
                          </span>
                        )}
                        <span className="text-[11px] text-[#8e95a2]">
                          {getVocabStageLabel(card.stage)}
                        </span>
                        {isDue ? (
                          <span className="text-[11px] font-medium text-[#e5b15c]">
                            待复习
                          </span>
                        ) : (
                          <span className="font-mono text-[11px] tabular-nums text-[#8e95a2]">
                            {card.next_review_date}
                          </span>
                        )}
                      </div>

                      {card.meaning && (
                        <p className="break-words pl-3.5 text-xs text-[#bcc2ce]">
                          {card.meaning}
                        </p>
                      )}
                      {card.example && (
                        <p className="break-words pl-3.5 text-[11px] text-[#8e95a2]">
                          {card.example}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => void handleDeleteCard(card)}
                            className="inline-flex h-10 items-center rounded-lg bg-[#ef4444] px-3 text-xs font-semibold text-white transition hover:bg-[#f87171] disabled:opacity-50 sm:h-7 sm:rounded-md sm:px-2.5 sm:text-[11px]"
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
                            className="btn-secondary inline-flex h-10 items-center rounded-lg px-3 text-xs sm:h-7 sm:rounded-md sm:px-2 sm:text-[11px]"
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
                          className="flex h-10 w-10 items-center justify-center rounded-lg text-[#8e95a2] transition hover:bg-[#f87171]/15 hover:text-[#fca5a5] sm:h-8 sm:w-8 sm:rounded-md"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {visibleListCards.length > 120 && (
                <div className="py-3 text-center font-mono text-[11px] tabular-nums text-[#8e95a2]">
                  展示前 120 词，共 {visibleListCards.length} 词
                </div>
              )}
            </div>
          )}
        </div>
      </section>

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
