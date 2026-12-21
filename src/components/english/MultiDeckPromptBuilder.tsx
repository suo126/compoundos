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
  defaultTargetCount?: 4 | 6 | 8;
  onOpenCheckout: (pillar: Pillar, presetText?: string) => void;
  onToast: (msg: string, xp?: number) => void;
}

const TARGET_COUNT_OPTIONS = [4, 6, 8] as const;

const TOKEN_SELECTED_STYLES: Record<VocabDeckKey, string> = {
  cet4: 'border-[#ffb627]/44 border-b-black/55 bg-gradient-to-b from-[#3d311c] to-[#2c2314] text-[#ffe09e]',
  coding:
    'border-[#4da6ff]/44 border-b-black/55 bg-gradient-to-b from-[#1f3352] to-[#17253d] text-[#a8d6ff]',
  tweet:
    'border-[#ff5c5c]/44 border-b-black/55 bg-gradient-to-b from-[#42222c] to-[#2e171f] text-[#ffaaaa]',
  daily:
    'border-[#2dd4a8]/44 border-b-black/55 bg-gradient-to-b from-[#1b3d38] to-[#132b28] text-[#93f5da]',
};

function seededOffset<T>(list: readonly T[], seed: number): T[] {
  if (list.length <= 1 || seed === 0) return [...list];
  const copy = [...list];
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
  defaultTargetCount,
  onOpenCheckout,
  onToast,
}: MultiDeckPromptBuilderProps) {
  const [selectedDecks, setSelectedDecks] = useState<VocabDeckKey[]>([
    'cet4',
    'coding',
    'tweet',
    'daily',
  ]);
  const [targetOverride, setTargetOverride] = useState<{
    forDefault: 4 | 6 | 8 | undefined;
    count: 4 | 6 | 8;
  } | null>(null);
  const targetCount: 4 | 6 | 8 =
    targetOverride && targetOverride.forDefault === defaultTargetCount
      ? targetOverride.count
      : (defaultTargetCount ?? 6);

  const [dueOnly, setDueOnly] = useState<boolean>(false);
  const [shuffleSeed, setShuffleSeed] = useState<number>(0);
  const [deselectedIds, setDeselectedIds] = useState<Set<string>>(() => new Set());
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

  const activeWords = useMemo(
    () => drawnWords.filter((card) => !deselectedIds.has(card.id)),
    [deselectedIds, drawnWords],
  );

  const builtPrompt = useMemo(
    () =>
      buildEnglishMultiDeckPrompt(
        activeWords.map((card) => ({
          word: card.word,
          meaning: card.meaning ?? undefined,
          deck: card.deck,
        })),
      ),
    [activeWords],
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
    setDeselectedIds(new Set());
  }

  function toggleWordToken(cardId: string) {
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(cardId)) {
        next.delete(cardId);
      } else {
        next.add(cardId);
      }
      return next;
    });
  }

  async function handleCopyPrompt() {
    if (activeWords.length === 0) return;
    const ok = await copyTextToClipboard(builtPrompt);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      onToast(
        `已复制跨词库造句提示词（注入 ${activeWords.length} 词），直接发给 Gemini 开练`,
      );
    } else {
      onToast('剪贴板写入失败，请检查浏览器权限');
    }
  }

  if (cards.length === 0) {
    return (
      <section
        aria-label="跨词库抽词造句机"
        className="tactile-card flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-extrabold text-[#f7f8fc]">
              跨词库抽词造句机
            </h2>
            <span className="rounded-full border border-[#4da6ff]/30 bg-[#4da6ff]/14 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#8ac6ff]">
              预设 {targetCount} 词 · 4/6/8词
            </span>
          </div>
          <p className="mt-1 text-xs text-[#aeb6cc]">
            导入词条后自动解锁跨卡包混抽词块与 Gemini 造句纠偏提示词拼装。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <button
            type="button"
            disabled
            className="btn-sky inline-flex min-h-[40px] min-w-[40px] shrink-0 cursor-not-allowed items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-xs opacity-45 sm:min-h-0 sm:min-w-0 sm:h-9"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>复制 Gemini 造句词</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenCheckout('english')}
            className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-9"
          >
            <ReceiptText className="h-3.5 w-3.5 text-[#ffb627]" />
            <span>练完结账</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="跨词库抽词造句机"
      className="tactile-card rounded-2xl p-4 sm:p-5"
    >
      {/* Header + 4/6/8 Count Pill Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-extrabold tracking-tight text-[#f7f8fc]">
              跨词库抽词造句机
            </h2>
            <span className="rounded-full border border-[#4da6ff]/30 bg-[#4da6ff]/14 px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#8ac6ff]">
              已选 {activeWords.length}/{drawnWords.length} 词
            </span>
          </div>
          <p className="mt-1 text-xs text-[#aeb6cc]">
            优先抽取今日待复习词条，点击下方词块可按需增减后一键复制发给 Gemini
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="抽词数量"
            className="tactile-well inline-flex items-center gap-1 rounded-full p-1"
          >
            {TARGET_COUNT_OPTIONS.map((num) => {
              const active = targetCount === num;
              return (
                <button
                  key={num}
                  type="button"
                  disabled={drawnWords.length === 0}
                  onClick={() => {
                    setTargetOverride({
                      forDefault: defaultTargetCount,
                      count: num,
                    });
                    setDeselectedIds(new Set());
                  }}
                  className={`min-h-[40px] min-w-[44px] whitespace-nowrap rounded-full px-2.5 font-mono text-xs font-bold tabular-nums transition disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-0 sm:h-7 sm:min-w-[42px] ${
                    active
                      ? 'bg-gradient-to-b from-[#62b3ff] to-[#3d94ee] text-[#081524] shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]'
                      : 'text-[#aeb6cc] hover:text-[#f7f8fc]'
                  }`}
                >
                  {num}词
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              setDueOnly((v) => !v);
              setDeselectedIds(new Set());
            }}
            className={`min-h-[40px] min-w-[40px] shrink-0 whitespace-nowrap rounded-[11px] px-3 text-xs font-bold transition sm:min-h-0 sm:min-w-0 sm:h-9 ${
              dueOnly ? 'btn-mango' : 'btn-secondary text-[#c4cbe0]'
            }`}
          >
            {dueOnly ? '仅今日待复习' : '优先待复习'}
          </button>
        </div>
      </div>

      {/* 1~4 Deck Filter Toggles */}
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
              className={`flex min-h-[40px] min-w-[40px] items-center justify-between gap-2 rounded-xl border border-b-[2.5px] px-3 text-left transition active:translate-y-[1px] sm:min-h-0 sm:min-w-0 sm:h-9 ${
                checked
                  ? `${meta.accentBorder} ${meta.accentBg} border-b-black/45 text-[#f7f8fc]`
                  : 'border-white/[0.08] border-b-black/35 bg-[#191c29] text-[#98a2be] hover:bg-[#222638] hover:text-[#c4cbe0]'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-md transition ${
                    checked
                      ? `${meta.dotColor} text-[#0b1019]`
                      : 'border border-white/[0.18] bg-[#131621]'
                  }`}
                >
                  {checked && <Check className="h-2.5 w-2.5 stroke-[3.2]" />}
                </span>
                <span className="truncate text-xs font-bold">{meta.name}</span>
              </span>
              <span
                className={`shrink-0 font-mono text-[11px] font-bold tabular-nums ${
                  stat.due > 0 ? 'text-[#ff9494]' : 'text-[#98a2be]'
                }`}
              >
                {stat.due > 0 ? `${stat.due}待` : stat.total}
              </span>
            </button>
          );
        })}
      </div>

      {/* Recessed Tactile Word Token Tray (Selectable Deck-Coded Tokens) */}
      <div className="tactile-well mt-3.5 rounded-xl p-3">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11.5px] font-semibold tabular-nums text-[#aeb6cc]">
            点击词块切换选中（共 {drawnWords.length} 词
            {dueDrawnCount > 0 ? ` · ${dueDrawnCount} 待复习` : ''}）
          </span>
          <span className="text-[11px] font-bold text-[#8ac6ff]">
            {selectedDecks.length} 池混抽
          </span>
        </div>

        {drawnWords.length === 0 ? (
          <p className="py-2 text-xs text-[#98a2be]">
            所选词库当前无待抽取词条，可切换词库或关闭「仅今日待复习」。
          </p>
        ) : (
          <div className="flex flex-wrap gap-2" role="group" aria-label="抽出的英语词块">
            {drawnWords.map((card) => {
              const meta = VOCAB_DECK_META[card.deck];
              const isSelected = !deselectedIds.has(card.id);
              return (
                <button
                  key={card.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => toggleWordToken(card.id)}
                  title={card.meaning ? `${card.word} · ${card.meaning}` : card.word}
                  className={`inline-flex min-h-[40px] min-w-[40px] max-w-full items-center justify-center gap-1.5 rounded-[10px] border px-3 text-xs font-bold transition active:translate-y-[1px] sm:min-h-0 sm:min-w-0 sm:h-8 sm:px-2.5 ${
                    isSelected
                      ? `${TOKEN_SELECTED_STYLES[card.deck]} border-b-[2.5px]`
                      : 'border-white/[0.08] border-b border-b-black/40 bg-[#1a1d2a] text-[#aeb6cc] opacity-75 hover:opacity-100'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotColor}`}
                  />
                  <span className="truncate">{card.word}</span>
                  {card.meaning && (
                    <span className="hidden max-w-[120px] truncate text-[10.5px] font-medium opacity-80 sm:inline">
                      {card.meaning}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Compact Prompt Preview Strip */}
      <div className="mt-3 rounded-xl border border-white/[0.08] bg-[#171a27] px-3.5 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <p className="line-clamp-2 min-w-0 flex-1 text-xs leading-relaxed text-[#aeb6cc]">
            {activeWords.length > 0 ? (
              <>
                <strong className="font-bold text-[#f7f8fc]">Gemini 预览：</strong>
                用 {activeWords.map((c) => c.word).join('、')} 进行跨词库串联造句、母语地道替换与纠偏追问。
              </>
            ) : (
              <>
                <strong className="font-bold text-[#f7f8fc]">提示：</strong>
                至少点选 1 个词块即可解锁 Gemini 造句指令复制。
              </>
            )}
          </p>

          <button
            type="button"
            onClick={() => setPreviewOpen((v) => !v)}
            className="btn-tertiary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 whitespace-nowrap px-2 text-[11px] sm:min-h-0 sm:min-w-0 sm:h-7"
          >
            <span>{previewOpen ? '收起原文' : '完整提示词'}</span>
            {previewOpen ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {previewOpen && (
          <pre className="tactile-well mt-2.5 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-xl p-3 font-mono text-[11px] leading-relaxed text-[#c4cbe0]">
            {builtPrompt}
          </pre>
        )}
      </div>

      {/* Tactile Action Row: Reroll + Copy Sky CTA + Checkout */}
      <div className="mt-3.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <button
            type="button"
            disabled={drawnWords.length === 0}
            onClick={() => {
              setShuffleSeed((s) => s + 1);
              setDeselectedIds(new Set());
            }}
            className="btn-secondary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3.5 text-xs sm:min-h-0 sm:min-w-0 sm:h-9"
          >
            <Shuffle className="h-3.5 w-3.5 text-[#ffb627]" />
            <span>换一批</span>
          </button>

          <button
            type="button"
            disabled={activeWords.length === 0}
            onClick={() => void handleCopyPrompt()}
            className={`inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-4 text-xs disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-0 sm:min-w-0 sm:h-9 ${
              copied ? 'btn-mint' : 'btn-sky'
            }`}
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 stroke-[2.8]" />
                <span>已复制（{activeWords.length}词）</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                <span>复制 Gemini 造句词</span>
              </>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => onOpenCheckout('english')}
          className="btn-tertiary inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap px-3 text-xs sm:min-h-0 sm:min-w-0 sm:h-9"
        >
          <ReceiptText className="h-3.5 w-3.5 text-[#ffb627]" />
          <span>练完结账入库</span>
        </button>
      </div>
    </section>
  );
}
