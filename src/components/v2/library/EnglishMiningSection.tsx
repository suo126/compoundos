'use client';

import { useMemo, useState } from 'react';
import { Download, Search, Trash2, Upload, X } from 'lucide-react';
import type { VocabDeckKey } from '@/types/compound';
import { getVocabStageLabel, type GetVocabDecksResponse } from '@/lib/vocab-utils';
import { deleteVocabCard } from '@/lib/v2/client';
import { buildWordSentencePreset } from '@/lib/v2/preset';
import { useV2 } from '../context';
import { Button, Chip, SectionLabel, Tag, cx } from '../ui';
import { StarterVocabPacksBlock } from './StarterVocabPacksBlock';

const DECK_LABELS: Record<VocabDeckKey, string> = {
  cet4: '四级',
  coding: '编程',
  tweet: '推文',
  daily: '日常',
};

const PAGE_SIZE = 50;

export function EnglishMiningSection({
  decksData,
  loading,
  error,
  onReload,
  onOpenImport,
  onExport,
}: {
  decksData: GetVocabDecksResponse | null;
  loading: boolean;
  error: string | null;
  onReload: () => void;
  onOpenImport: (deck?: VocabDeckKey) => void;
  onExport: (deck: VocabDeckKey | 'all') => void;
}) {
  const { toast, navigate, setOutputPreset } = useV2();
  const [selectedDeck, setSelectedDeck] = useState<VocabDeckKey | 'all'>('all');
  const [query, setQuery] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const today = decksData?.today ?? '';

  const filtered = useMemo(() => {
    const all = decksData?.cards ?? [];
    const q = query.trim().toLowerCase();
    return all.filter((c) => {
      if (selectedDeck !== 'all' && c.deck !== selectedDeck) return false;
      if (dueOnly && c.next_review_date && c.next_review_date > today) return false;
      if (q) {
        const hay = `${c.word} ${c.meaning ?? ''} ${c.phonetic ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [decksData?.cards, selectedDeck, dueOnly, today, query]);

  const visibleCards = useMemo(
    () => filtered.slice(0, visibleLimit),
    [filtered, visibleLimit],
  );

  async function handleDelete(id: string) {
    if (deletingId) return;
    setDeletingId(id);
    const res = await deleteVocabCard(id);
    setDeletingId(null);
    if (!res.ok) {
      toast(`删除词条失败：${res.error}`, 'error');
      return;
    }
    setConfirmDeleteId(null);
    toast('已删除词条');
    onReload();
  }

  if (loading && !decksData) {
    return (
      <div aria-hidden className="space-y-3">
        <div className="v2-skeleton h-11 w-full" />
        <div className="v2-skeleton h-20 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-7">
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-[12px] bg-v2-warn-soft px-4 py-3 text-[14px] text-v2-warn"
        >
          <span>词库加载失败：{error}</span>
          <button type="button" onClick={onReload} className="font-semibold underline underline-offset-4">
            重试
          </button>
        </div>
      )}

      {/* 词库分布行 */}
      {decksData && (
        <section aria-label="词库分布">
          <SectionLabel>按词库筛选</SectionLabel>
          <ul className="mt-2 divide-y divide-v2-line border-y border-v2-line">
            {decksData.decks.map((d) => {
              const active = selectedDeck === d.key;
              return (
                <li key={d.key}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDeck(active ? 'all' : d.key);
                      setVisibleLimit(PAGE_SIZE);
                    }}
                    className={cx(
                      'block w-full py-3 text-left transition-colors',
                      active && 'text-v2-accent-ink',
                    )}
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[15px] font-medium">
                        {d.name}
                        {active && <span className="ml-2 text-[12px] text-v2-accent-ink">已筛选</span>}
                      </span>
                      <span className="v2-num text-[13px] text-v2-ink-2">
                        共 {d.total} · 待复习 {d.due} · 已掌握 {d.mastered}
                      </span>
                    </div>
                    <div className="mt-1.5 h-[3px] w-full overflow-hidden rounded-full bg-v2-well" aria-hidden>
                      <div className="h-full rounded-full bg-v2-forest" style={{ width: `${d.mastery_percent}%` }} />
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* 动作行 */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="md"
          variant="secondary"
          icon={<Upload className="h-4 w-4" />}
          onClick={() => onOpenImport(selectedDeck === 'all' ? 'cet4' : selectedDeck)}
        >
          导入单词
        </Button>
        <Button
          size="md"
          variant="secondary"
          icon={<Download className="h-4 w-4" />}
          onClick={() => onExport(selectedDeck)}
        >
          导出 Anki CSV
        </Button>
      </div>

      {/* 预置词包区块（动态加载） */}
      <StarterVocabPacksBlock onImported={onReload} />

      {/* 单词表检索与管理 */}
      <section aria-label="单词表" className="space-y-3 border-t border-v2-line pt-6">
        <SectionLabel>
          单词表（<span className="v2-num">{filtered.length}</span>）
        </SectionLabel>

        <div className="relative">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-v2-ink-3"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleLimit(PAGE_SIZE);
            }}
            placeholder="搜索单词或释义"
            aria-label="搜索单词或释义"
            className="h-11 w-full rounded-full border border-v2-line bg-v2-surface pl-10 pr-10 text-v2-ink shadow-[var(--v2-shadow-subtle)] outline-none placeholder:text-v2-ink-3 focus:border-v2-terra"
          />
          {query && (
            <button
              type="button"
              aria-label="清空搜索"
              onClick={() => setQuery('')}
              className="absolute right-0 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-v2-ink-3 hover:bg-v2-well"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="v2-scroll-x flex min-w-0 max-w-full gap-2 pr-4 sm:pr-0">
            <Chip
              selected={selectedDeck === 'all'}
              onClick={() => {
                setSelectedDeck('all');
                setVisibleLimit(PAGE_SIZE);
              }}
            >
              全部
            </Chip>
            {(['cet4', 'coding', 'tweet', 'daily'] as const).map((k) => (
              <Chip
                key={k}
                selected={selectedDeck === k}
                onClick={() => {
                  setSelectedDeck(selectedDeck === k ? 'all' : k);
                  setVisibleLimit(PAGE_SIZE);
                }}
              >
                {DECK_LABELS[k]}
              </Chip>
            ))}
            <span aria-hidden="true" className="w-2 shrink-0 sm:hidden" />
          </div>

          <div className="flex min-h-[44px] items-center gap-2">
            <span className="text-[13px] font-medium text-v2-ink-2">只看到期</span>
            <button
              type="button"
              role="switch"
              aria-checked={dueOnly}
              aria-label="只看到期词条"
              onClick={() => {
                setDueOnly((v) => !v);
                setVisibleLimit(PAGE_SIZE);
              }}
              className="inline-flex h-11 w-12 shrink-0 items-center justify-center rounded-full"
            >
              <span
                className={cx(
                  'relative block h-6 w-10 rounded-full transition-colors',
                  dueOnly ? 'bg-v2-terra' : 'bg-v2-well',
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
        </div>

        {filtered.length === 0 ? (
          <p className="pt-4 text-[14px] text-v2-ink-3">没有符合条件的单词。</p>
        ) : (
          <>
            <ul className="divide-y divide-v2-line border-t border-v2-line">
              {visibleCards.map((c) => {
                const isConfirming = confirmDeleteId === c.id;
                const isDue = !c.next_review_date || c.next_review_date <= today;
                return (
                  <li key={c.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        <span className="text-[15px] font-semibold text-v2-ink">{c.word}</span>
                        {c.phonetic && (
                          <span className="text-[13px] text-v2-ink-3">{c.phonetic}</span>
                        )}
                        <Tag tone={isDue ? 'accent' : 'neutral'}>
                          {getVocabStageLabel(c.stage)}
                        </Tag>
                      </div>
                      <p className="v2-serif mt-0.5 truncate text-[13px] text-v2-ink-2">
                        {c.meaning ?? '暂无释义'}
                      </p>
                      <p className="v2-num mt-0.5 text-[12px] text-v2-ink-3">
                        {DECK_LABELS[c.deck]} · 下次复习 {c.next_review_date || today}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        size="md"
                        variant="ghost"
                        onClick={() => {
                          const preset = buildWordSentencePreset(c.word, c.meaning);
                          setOutputPreset(preset);
                          navigate('output');
                          toast('已带到输出页，写下你的句子', 'success');
                        }}
                        className="whitespace-nowrap"
                      >
                        造句
                      </Button>
                      {isConfirming ? (
                        <>
                          <Button
                            size="md"
                            variant="danger"
                            loading={deletingId === c.id}
                            onClick={() => void handleDelete(c.id)}
                          >
                            确认删除
                          </Button>
                          <Button size="md" variant="ghost" onClick={() => setConfirmDeleteId(null)}>
                            算了
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="md"
                          variant="danger"
                          icon={<Trash2 className="h-4 w-4" />}
                          onClick={() => setConfirmDeleteId(c.id)}
                        >
                          删除
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>

            {visibleCards.length < filtered.length && (
              <Button
                size="md"
                variant="secondary"
                block
                onClick={() => setVisibleLimit((n) => n + PAGE_SIZE)}
              >
                显示更多（剩余 {filtered.length - visibleCards.length} 条）
              </Button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
