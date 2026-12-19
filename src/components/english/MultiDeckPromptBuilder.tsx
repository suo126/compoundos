'use client';

import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ReceiptText,
  Shuffle,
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

  if (cards.length === 0) {
    return (
      <section
        aria-label="跨词库实战提示词拼装器"
        className="flex flex-col gap-2 rounded-xl border border-white/[0.08] bg-[#141518] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="min-w-0">
          <h2 className="text-xs font-semibold text-[#f2f3f5]">
            跨词库造句提示词
          </h2>
          <p className="mt-0.5 text-xs text-[#9aa0ad]">
            导入词条后自动解锁 4/6/8 词抽签与 Gemini 造句纠偏提示词拼装。
          </p>
        </div>
        <button
          type="button"
          onClick={() => onOpenCheckout('english')}
          className="btn-tertiary inline-flex h-9 shrink-0 items-center gap-1.5 px-2.5 text-xs font-medium"
        >
          <ReceiptText className="h-3.5 w-3.5" />
          <span>练完结账</span>
        </button>
      </section>
    );
  }

  return (
    <section
      aria-label="跨词库实战提示词拼装器"
      className="surface-glass rounded-2xl p-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div>
          <div className="flex flex-wrap items-baseline gap-2">
            <h2 className="text-sm font-semibold text-[#f2f3f5]">
              跨词库造句提示词
            </h2>
            <span className="font-mono text-xs tabular-nums text-[#8e95a2]">
              {selectedDecks.length} 词库 · 抽 {drawnWords.length} 词
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#9aa0ad]">
            优先抽取今日待复习词条，复制发给 Gemini 造句纠偏
          </p>
        </div>

        {/* Count + Due Filter Controls (Dimmed when drawn pool is empty) */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center rounded-lg border border-white/[0.08] bg-[#0e1014] p-0.5">
            {TARGET_COUNT_OPTIONS.map((num) => (
              <button
                key={num}
                type="button"
                disabled={drawnWords.length === 0}
                onClick={() => setTargetCount(num)}
                className={`h-10 min-w-[42px] rounded-md px-2 font-mono text-xs font-medium tabular-nums transition disabled:cursor-not-allowed disabled:opacity-40 sm:h-8 sm:min-w-[40px] ${
                  targetCount === num
                    ? 'bg-white/[0.1] text-[#f2f3f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                    : 'text-[#8e95a2] hover:text-[#f2f3f5]'
                }`}
              >
                {num}词
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setDueOnly((v) => !v)}
            className={`h-10 rounded-lg px-3 text-xs font-medium transition sm:h-9 ${
              dueOnly
                ? 'border border-[#d99b43]/45 bg-[#d99b43]/16 text-[#f7dca8]'
                : 'btn-secondary text-[#9aa0ad]'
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
              className={`flex h-10 items-center justify-between gap-2 rounded-lg border px-3 text-left transition active:scale-[0.98] ${
                checked
                  ? 'border-white/[0.12] bg-white/[0.05] text-[#f2f3f5]'
                  : 'border-white/[0.06] bg-white/[0.02] text-[#8e95a2] hover:bg-white/[0.04] hover:text-[#bcc2ce]'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded transition ${
                    checked
                      ? 'bg-[#e5b15c] text-[#0d0e11]'
                      : 'border border-white/[0.18] bg-[#0e1014]'
                  }`}
                >
                  {checked && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                </span>
                <span className="truncate text-xs font-medium">{meta.name}</span>
              </span>
              <span
                className={`shrink-0 font-mono text-[11px] tabular-nums ${
                  stat.due > 0 ? 'text-[#e5b15c]' : 'text-[#8e95a2]'
                }`}
              >
                {stat.due > 0 ? `${stat.due}待` : stat.total}
              </span>
            </button>
          );
        })}
      </div>

      {/* Drawn Words Strip */}
      <div className="mt-3 rounded-xl border border-white/[0.07] bg-[#0e1014] p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] text-[#9aa0ad]">
            本次抽取（{drawnWords.length} 词
            {dueDrawnCount > 0 ? ` · ${dueDrawnCount} 待复习` : ''}）
          </span>
          <button
            type="button"
            disabled={drawnWords.length === 0}
            onClick={() => setShuffleSeed((s) => s + 1)}
            className="btn-secondary inline-flex h-10 items-center gap-1.5 px-3 text-xs font-medium transition active:scale-95 disabled:cursor-not-allowed sm:h-7 sm:rounded-md sm:px-2.5 sm:text-[11px]"
          >
            <Shuffle className="h-3 w-3 text-[#e5b15c]" />
            <span>换一批</span>
          </button>
        </div>

        {drawnWords.length === 0 ? (
          <p className="py-1.5 text-xs text-[#8e95a2]">
            所选词库当前无待抽取词条，可切换词库或关闭「仅今日待复习」。
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {drawnWords.map((card) => {
              const meta = VOCAB_DECK_META[card.deck];
              return (
                <span
                  key={card.id}
                  title={card.meaning ?? undefined}
                  className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-xs"
                >
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotColor}`} />
                  <span className="truncate font-medium text-[#f2f3f5]">
                    {card.word}
                  </span>
                  {card.meaning && (
                    <span className="max-w-[140px] truncate text-[11px] text-[#9aa0ad]">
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
            disabled={drawnWords.length === 0}
            onClick={() => void handleCopyPrompt()}
            className="btn-secondary inline-flex h-10 w-full items-center justify-center gap-2 px-4 text-xs font-medium transition active:scale-[0.98] disabled:cursor-not-allowed sm:h-9 sm:w-auto"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 stroke-[2.5] text-[#34d399]" />
                <span>已复制，去 Gemini 造句</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5 text-[#e5b15c]" />
                <span>复制多词库造句提示词</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => onOpenCheckout('english')}
            className="btn-tertiary inline-flex h-10 w-full items-center justify-center gap-1.5 px-3 text-xs font-medium transition active:scale-[0.98] sm:h-9 sm:w-auto"
          >
            <ReceiptText className="h-3.5 w-3.5" />
            <span>练完结账</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => setPreviewOpen((v) => !v)}
          className="btn-tertiary inline-flex h-10 items-center justify-center gap-1 px-2.5 text-xs font-medium sm:h-8 sm:justify-end sm:text-[11px]"
        >
          <span>{previewOpen ? '收起预览' : '预览提示词'}</span>
          {previewOpen ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {previewOpen && (
        <pre className="mt-3 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-white/[0.08] bg-[#0e1014] p-3.5 font-mono text-[11px] leading-relaxed text-[#bcc2ce]">
          {builtPrompt}
        </pre>
      )}
    </section>
  );
}
