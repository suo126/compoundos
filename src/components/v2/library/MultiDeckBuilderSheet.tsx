'use client';

import { useMemo, useState } from 'react';
import { ArrowRight, Copy, Shuffle } from 'lucide-react';
import type { VocabCard, VocabDeckKey } from '@/types/compound';
import { buildEnglishMultiDeckPrompt } from '@/lib/prompts';
import { selectMultiDeckWords } from '@/lib/v2/v22';
import { useV2 } from '../context';
import { Button, Chip, SectionLabel, Sheet, Tag, cx } from '../ui';

const DECK_OPTIONS: ReadonlyArray<{ key: VocabDeckKey; label: string }> = [
  { key: 'cet4', label: '四级' },
  { key: 'coding', label: '编程' },
  { key: 'tweet', label: '推文' },
  { key: 'daily', label: '日常' },
];

const DECK_LABELS: Record<VocabDeckKey, string> = {
  cet4: '四级',
  coding: '编程',
  tweet: '推文',
  daily: '日常',
};

const COUNT_OPTIONS = [4, 6, 8] as const;

export function MultiDeckBuilderSheet({
  open,
  cards,
  today,
  onClose,
}: {
  open: boolean;
  cards: VocabCard[];
  today: string;
  onClose: () => void;
}) {
  const { navigate, setOutputPreset, toast } = useV2();
  const [selectedDecks, setSelectedDecks] = useState<VocabDeckKey[]>([
    'cet4',
    'coding',
    'tweet',
    'daily',
  ]);
  const [count, setCount] = useState<4 | 6 | 8>(6);
  const [dueOnly, setDueOnly] = useState(false);
  const [seed, setSeed] = useState(1);
  const [fallbackCopy, setFallbackCopy] = useState<string | null>(null);

  const drawnWords = useMemo(
    () =>
      selectMultiDeckWords(cards, {
        decks: selectedDecks,
        count,
        dueOnly,
        today,
        seed,
      }),
    [cards, selectedDecks, count, dueOnly, today, seed],
  );

  const grouped = useMemo(() => {
    const map = new Map<VocabDeckKey, VocabCard[]>();
    for (const c of drawnWords) {
      const list = map.get(c.deck) ?? [];
      list.push(c);
      map.set(c.deck, list);
    }
    return [...map.entries()];
  }, [drawnWords]);

  const prompt = useMemo(
    () =>
      buildEnglishMultiDeckPrompt(
        drawnWords.map((w) => ({
          word: w.word,
          meaning: w.meaning ?? undefined,
          deck: w.deck,
        })),
      ),
    [drawnWords],
  );

  function toggleDeck(key: VocabDeckKey) {
    setSelectedDecks((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) {
          toast('至少保留 1 个词库');
          return prev;
        }
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  }

  async function handleCopy() {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(prompt);
        toast('已复制多词库造句提示词', 'success');
        return;
      }
    } catch {
      // 降级展示文本框
    }
    setFallbackCopy(prompt);
    toast('浏览器未开放剪贴板，已展开文本供全选复制');
  }

  function handleSendToOutput() {
    setOutputPreset({
      text: prompt,
      source: 'english',
      ref: '多词库联合造句',
    });
    onClose();
    navigate('output');
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="多词库联合造句"
      wide
      footer={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="md"
            variant="secondary"
            icon={<Copy className="h-4 w-4" />}
            onClick={() => void handleCopy()}
          >
            复制提示词
          </Button>
          <Button
            size="md"
            icon={<ArrowRight className="h-4 w-4" />}
            onClick={handleSendToOutput}
            className="ml-auto"
          >
            带去输出
          </Button>
        </div>
      }
    >
      <div className="space-y-5 pt-1">
        {/* 选择词库 */}
        <section aria-label="选择词库" className="space-y-2">
          <SectionLabel>参与词库（可多选）</SectionLabel>
          <div className="flex flex-wrap gap-2">
            {DECK_OPTIONS.map((opt) => (
              <Chip
                key={opt.key}
                selected={selectedDecks.includes(opt.key)}
                onClick={() => toggleDeck(opt.key)}
              >
                {opt.label}
              </Chip>
            ))}
          </div>
        </section>

        {/* 抽词数量 + 只看今天到期 + 换一批 */}
        <section aria-label="抽词设置" className="space-y-3 border-t border-v2-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="text-[13px] font-semibold text-v2-ink-3">抽取数量</span>
              {COUNT_OPTIONS.map((n) => (
                <Chip key={n} selected={count === n} onClick={() => setCount(n)} className="v2-num">
                  {n} 词
                </Chip>
              ))}
            </div>
            <Button
              size="md"
              variant="secondary"
              icon={<Shuffle className="h-4 w-4" />}
              onClick={() => setSeed((s) => s + 1)}
            >
              换一批
            </Button>
          </div>

          <div className="flex min-h-[44px] items-center justify-between gap-3">
            <span className="text-[14px] font-medium text-v2-ink">只看今天到期</span>
            <button
              type="button"
              role="switch"
              aria-checked={dueOnly}
              aria-label="只看今天到期"
              onClick={() => setDueOnly((v) => !v)}
              className="inline-flex h-11 w-12 shrink-0 items-center justify-center rounded-full"
            >
              <span
                className={cx(
                  'relative block h-6 w-10 rounded-full transition-colors',
                  dueOnly ? 'bg-v2-accent' : 'bg-v2-line-strong',
                )}
              >
                <span
                  className={cx(
                    'absolute top-0.5 h-5 w-5 rounded-full bg-v2-surface shadow transition-[left] duration-200',
                    dueOnly ? 'left-[18px]' : 'left-0.5',
                  )}
                />
              </span>
            </button>
          </div>
        </section>

        {/* 本批抽词预览 */}
        <section aria-label="抽取词预览" className="space-y-2.5 border-t border-v2-line pt-4">
          <SectionLabel>
            已抽 <span className="v2-num">{drawnWords.length}</span> 词
          </SectionLabel>
          {drawnWords.length === 0 ? (
            <p className="text-[14px] text-v2-ink-3">
              {dueOnly ? '所选词库今天没有到期词，关闭「只看今天到期」试试。' : '所选词库还没有词，先导入单词或载入预置词包。'}
            </p>
          ) : (
            <div className="space-y-3">
              {grouped.map(([deckKey, list]) => (
                <div key={deckKey} className="space-y-1.5">
                  <Tag>{DECK_LABELS[deckKey]}</Tag>
                  <ul className="divide-y divide-v2-line border-t border-v2-line">
                    {list.map((c) => (
                      <li key={c.id} className="flex items-baseline justify-between gap-3 py-2">
                        <span className="shrink-0 text-[15px] font-semibold text-v2-ink">{c.word}</span>
                        <span className="v2-serif min-w-0 truncate text-[13px] text-v2-ink-2">
                          {c.meaning ?? '暂无释义'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* 生成的提示词 */}
        <section aria-label="造句提示词" className="space-y-2 border-t border-v2-line pt-4">
          <SectionLabel>提示词预览</SectionLabel>
          <div className="v2-serif max-h-44 overflow-y-auto whitespace-pre-wrap rounded-[12px] bg-v2-well p-3.5 text-[13px] text-v2-ink-2">
            {prompt}
          </div>
          {fallbackCopy && (
            <div className="space-y-2">
              <textarea
                readOnly
                value={fallbackCopy}
                rows={4}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="多词库造句提示词文本"
                className="block w-full rounded-[12px] border border-v2-line-strong bg-v2-well p-3 text-v2-ink outline-none"
              />
              <Button size="md" variant="ghost" onClick={() => setFallbackCopy(null)}>
                收起
              </Button>
            </div>
          )}
        </section>
      </div>
    </Sheet>
  );
}
