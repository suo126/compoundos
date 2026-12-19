'use client';

import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ReceiptText,
  Shuffle,
  Sparkles,
  Wand2,
} from 'lucide-react';
import { buildEnglishMultiDeckPrompt } from '@/lib/prompts';
import type { Pillar, VocabCard, VocabDeckKey } from '@/types/compound';
import { copyTextToClipboard } from '@/components/ui-meta';
import { VOCAB_DECK_META, VOCAB_DECK_ORDER } from './vocab-utils';

interface MultiDeckPromptBuilderProps {
  cards: VocabCard[];
  today: string;
  onOpenCheckout: (pillar: Pillar, presetText?: string) => void;
  onToast: (msg: string, xp?: number) => void;
}

const TARGET_COUNT_OPTIONS = [4, 6, 8] as const;

function seededOffset<T>(list: readonly T[], seed: number): T[] {
  if (list.length <= 1 || seed === 0) return [...list];
  const copy = [...list];
  // Deterministic Fisher-Yates shuffle driven by seed
  let s = (seed * 1664525 + 1013904223) >>> 0;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export function MultiDeckPromptBuilder({
  cards,
  today,
  onOpenCheckout,
  onToast,
}: MultiDeckPromptBuilderProps) {
  const [selectedDecks, setSelectedDecks] = useState<VocabDeckKey[]>([
    'cet4',
    'coding',
    'tweet',
    'daily',
  ]);
  const [targetCount, setTargetCount] = useState<number>(6);
  const [dueOnly, setDueOnly] = useState<boolean>(false);
  const [shuffleSeed, setShuffleSeed] = useState<number>(0);
  const [copied, setCopied] = useState<boolean>(false);
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);

  const deckCounts = useMemo(() => {
    const map: Record<VocabDeckKey, { total: number; due: number }> = {
      cet4: { total: 0, due: 0 },
      coding: { total: 0, due: 0 },
      tweet: { total: 0, due: 0 },
      daily: { total: 0, due: 0 },
    };
    for (const card of cards) {
      map[card.deck].total += 1;
      if (!card.next_review_date || card.next_review_date <= today) {
        map[card.deck].due += 1;
      }
    }
    return map;
  }, [cards, today]);

  const { drawnWords, dueDrawnCount } = useMemo(() => {
    const activeDecks = VOCAB_DECK_ORDER.filter((k) => selectedDecks.includes(k));
    const dueQueues = new Map<VocabDeckKey, VocabCard[]>();
    const restQueues = new Map<VocabDeckKey, VocabCard[]>();

    for (const dk of activeDecks) {
      const inDeck = cards.filter((c) => c.deck === dk);
      const due = inDeck.filter((c) => !c.next_review_date || c.next_review_date <= today);
      const rest = inDeck
        .filter((c) => c.next_review_date && c.next_review_date > today)
        .sort((a, b) => a.stage - b.stage);

      dueQueues.set(dk, seededOffset(due, shuffleSeed));
      restQueues.set(dk, seededOffset(rest, shuffleSeed + 7));
    }

    const picked: VocabCard[] = [];
    const pickedIds = new Set<string>();

    // Phase 1: Round-robin from today's due words across selected decks
    let progress = true;
    while (picked.length < targetCount && progress) {
      progress = false;
      for (const dk of activeDecks) {
        if (picked.length >= targetCount) break;
        const q = dueQueues.get(dk);
        if (q && q.length > 0) {
          const next = q.shift();
          if (next && !pickedIds.has(next.id)) {
            picked.push(next);
            pickedIds.add(next.id);
            progress = true;
          }
        }
      }
    }

    const dueCount = picked.length;

    // Phase 2: If fewer than targetCount due today (and dueOnly is off), round-robin top up
    if (!dueOnly && picked.length < targetCount) {
      progress = true;
      while (picked.length < targetCount && progress) {
        progress = false;
        for (const dk of activeDecks) {
          if (picked.length >= targetCount) break;
          const q = restQueues.get(dk);
          if (q && q.length > 0) {
            const next = q.shift();
            if (next && !pickedIds.has(next.id)) {
              picked.push(next);
              pickedIds.add(next.id);
              progress = true;
            }
          }
        }
      }
    }

    return { drawnWords: picked, dueDrawnCount: dueCount };
  }, [cards, dueOnly, selectedDecks, shuffleSeed, targetCount, today]);

  const builtPrompt = useMemo(
    () =>
      buildEnglishMultiDeckPrompt(
        drawnWords.map((card) => ({
          word: card.word,
          meaning: card.meaning ?? undefined,
          deck: card.deck,
        })),
      ),
    [drawnWords],
  );

  function toggleDeck(deckKey: VocabDeckKey) {
    setSelectedDecks((prev) => {
      if (prev.includes(deckKey)) {
        if (prev.length === 1) {
          onToast('至少保留勾选 1 个词库');
          return prev;
        }
        return prev.filter((k) => k !== deckKey);
      }
      return [...prev, deckKey];
    });
  }

  async function handleCopyPrompt() {
    const ok = await copyTextToClipboard(builtPrompt);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
      onToast(
        drawnWords.length > 0
          ? `已复制跨词库造句提示词（注入 ${drawnWords.length} 词），直接发给 Gemini 开练`
          : '已复制英语造句提示词（当前词库为空，已启用自由输入模式）',
      );
    } else {
      onToast('剪贴板写入失败，请检查浏览器权限');
    }
  }

  return (
    <section
      aria-label="跨词库实战提示词拼装器"
      className="surface-card rounded-2xl border border-zinc-800/85 p-4 sm:p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/12 text-amber-400">
            <Wand2 className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-zinc-100 sm:text-base">
                跨词库实战提示词拼装器
              </h2>
              <span className="rounded-full bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                {selectedDecks.length} 词库 · 抽 {drawnWords.length} 词
              </span>
            </div>
            <p className="text-[11px] text-zinc-500">
              默认优先抽取今日待复习的 6 个词，一键发给 Gemini 强制造句纠错
            </p>
          </div>
        </div>

        {/* Count + Due Filter Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center rounded-xl bg-zinc-900/90 p-0.5">
            {TARGET_COUNT_OPTIONS.map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => setTargetCount(num)}
                className={`min-h-[44px] min-w-[44px] rounded-lg px-2.5 font-mono text-xs font-semibold transition ${
                  targetCount === num
                    ? 'bg-zinc-800 text-amber-300'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {num}词
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setDueOnly((v) => !v)}
            className={`min-h-[44px] rounded-xl px-3 text-xs font-medium transition ${
              dueOnly
                ? 'bg-amber-500/15 text-amber-300'
                : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {dueOnly ? '仅今日待复习' : '优先待复习'}
          </button>
        </div>
      </div>

      {/* 1~4 Deck Checkboxes */}
      <div className="mt-3.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {VOCAB_DECK_ORDER.map((key) => {
          const meta = VOCAB_DECK_META[key];
          const checked = selectedDecks.includes(key);
          const stat = deckCounts[key];
          return (
            <button
              key={key}
              type="button"
              role="checkbox"
              aria-checked={checked}
              onClick={() => toggleDeck(key)}
              className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition active:scale-[0.98] ${
                checked
                  ? `${meta.accentBorder} ${meta.accentBg}`
                  : 'border-zinc-800/80 bg-zinc-950/60 opacity-60 hover:opacity-90'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition ${
                    checked
                      ? 'border-transparent bg-zinc-100 text-zinc-950'
                      : 'border-zinc-700 bg-zinc-900'
                  }`}
                >
                  {checked && <Check className="h-3 w-3 stroke-[3]" />}
                </span>
                <span className="truncate text-xs font-semibold text-zinc-100">
                  {meta.name}
                </span>
              </span>
              <span
                className={`shrink-0 font-mono text-[10px] tabular-nums ${
                  stat.due > 0 ? meta.accentText : 'text-zinc-500'
                }`}
              >
                {stat.due > 0 ? `${stat.due}待` : `${stat.total}`}
              </span>
            </button>
          );
        })}
      </div>

      {/* Drawn Words Strip */}
      <div className="mt-3.5 rounded-xl bg-zinc-950/70 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-zinc-400">
            本次抽取造句词（{drawnWords.length} 词
            {dueDrawnCount > 0 ? ` · 含 ${dueDrawnCount} 个今日待复习` : ''}）
          </span>
          <button
            type="button"
            disabled={cards.length === 0}
            onClick={() => setShuffleSeed((s) => s + 1)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-zinc-900 px-3 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100 active:scale-95 disabled:opacity-40"
          >
            <Shuffle className="h-3.5 w-3.5 text-sky-400" />
            <span>换一批</span>
          </button>
        </div>

        {drawnWords.length === 0 ? (
          <p className="py-2 text-xs text-zinc-500">
            所选词库暂无可抽取词条。点击上方任一词库的「导入」添加词汇后，将自动抽词拼装。
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {drawnWords.map((card) => {
              const meta = VOCAB_DECK_META[card.deck];
              return (
                <span
                  key={card.id}
                  title={card.meaning ?? undefined}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-zinc-900/95 px-2.5 py-1.5 text-xs"
                >
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotColor}`} />
                  <span className="truncate font-semibold text-zinc-100">
                    {card.word}
                  </span>
                  {card.meaning && (
                    <span className="max-w-[140px] truncate text-[11px] text-zinc-500">
                      {card.meaning}
                    </span>
                  )}
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Primary Action Row */}
      <div className="mt-3.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={() => void handleCopyPrompt()}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-500 to-sky-400 px-5 text-xs font-bold text-zinc-950 shadow-[0_8px_22px_-8px_rgba(245,158,11,0.5)] transition hover:brightness-105 active:scale-[0.98] sm:w-auto"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 stroke-[2.6]" />
                <span>已复制，去 Gemini 造句</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                <span>一键复制多词库造句提示词</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onOpenCheckout('english')}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-zinc-900 px-4 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800 active:scale-[0.98] sm:w-auto"
          >
            <ReceiptText className="h-3.5 w-3.5 text-emerald-400" />
            <span>练完回填结账</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setPreviewOpen((v) => !v)}
          className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl px-3 text-[11px] font-medium text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-200 sm:justify-end"
        >
          <Sparkles className="h-3.5 w-3.5 text-amber-400" />
          <span>{previewOpen ? '收起提示词预览' : '预览提示词'}</span>
          {previewOpen ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {/* Collapsible Prompt Preview */}
      {previewOpen && (
        <pre className="mt-3 max-h-60 overflow-auto rounded-xl bg-zinc-950/90 p-3.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-zinc-300">
          {builtPrompt}
        </pre>
      )}
    </section>
  );
}
