'use client';

import { useEffect, useMemo, useState } from 'react';
import { CalendarCheck2, CalendarOff, MessageSquare, Search, Sparkles, Trash2, X } from 'lucide-react';
import { analyzeOutput, deleteCard, updateCard } from '@/lib/v2/client';
import {
  OUTPUT_SOURCES,
  OUTPUT_SOURCE_LABELS,
  findRelatedCards,
  formatMinutes,
  type KnowledgeCard,
  type OutputSource,
} from '@/lib/v2/output';
import { V24_ASSETS } from '@/lib/v2/v24';
import { useV2 } from '../context';
import { Heatmap } from '../Progress';
import { DayReplaySheet } from '../DayReplaySheet';
import { AiInterrogatorSheet } from '../AiInterrogatorSheet';
import { AssetIcon } from '../V2Media';
import { Button, Chip, SectionLabel, Sheet, Tag, cx, relativeDay } from '../ui';

function matches(card: KnowledgeCard, q: string): boolean {
  if (!q) return true;
  const hay = [card.title, card.core, card.original, card.correction, card.review_question, card.ref ?? '', ...card.tags]
    .join('\n')
    .toLowerCase();
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((t) => hay.includes(t));
}

export function CardsSection() {
  const { data, loading, focusCardId, setFocusCardId, navigate } = useV2();
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<OutputSource | 'all'>('all');
  const [tag, setTag] = useState<string | null>(null);
  const [replayDate, setReplayDate] = useState<string | null>(null);

  const cards = useMemo(() => data?.cards ?? [], [data?.cards]);
  const today = data?.today ?? '';
  const stats = data?.stats ?? null;

  const sourceCounts = useMemo(() => {
    const m = new Map<OutputSource, number>();
    for (const c of cards) m.set(c.source, (m.get(c.source) ?? 0) + 1);
    return m;
  }, [cards]);

  const topTags = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of cards) for (const t of c.tags) m.set(t, (m.get(t) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([t]) => t);
  }, [cards]);

  const filtered = useMemo(
    () =>
      cards.filter(
        (c) => (source === 'all' || c.source === source) && (!tag || c.tags.includes(tag)) && matches(c, query.trim()),
      ),
    [cards, source, tag, query],
  );

  const selected = focusCardId ? cards.find((c) => c.id === focusCardId) ?? null : null;

  if (loading && !data) {
    return (
      <div aria-hidden className="space-y-3">
        <div className="v2-skeleton h-11 w-full" />
        <div className="v2-skeleton h-16 w-full" />
        <div className="v2-skeleton h-16 w-full" />
      </div>
    );
  }

  return (
    <div>
      {/* 顶部安静的一行统计 + 24 周热力图 */}
      {stats && (
        <section aria-label="输出记录统计" className="mb-6 border-b border-v2-line pb-5">
          <p className="v2-num text-[14px] text-v2-ink-2">
            连续 <span className="font-semibold text-v2-ink">{stats.streak_days}</span> 天
            <span aria-hidden="true" className="mx-2 text-v2-ink-3">·</span>
            本周 <span className="font-semibold text-v2-ink">{stats.week_outputs}</span> 条
            <span aria-hidden="true" className="mx-2 text-v2-ink-3">·</span>
            <span className="font-semibold text-v2-ink">{formatMinutes(stats.week_minutes)}</span>
          </p>
          <div className="mt-4">
            <Heatmap
              stats={stats}
              today={today || null}
              weeks={24}
              onSelectDate={setReplayDate}
              selectedDate={replayDate}
            />
          </div>
        </section>
      )}

      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-v2-ink-3" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`搜索 ${cards.length} 张卡片`}
          aria-label="搜索卡片"
          className="h-11 w-full rounded-[12px] border border-v2-line bg-v2-surface pl-10 pr-10 text-v2-ink outline-none placeholder:text-v2-ink-3 focus:border-v2-accent"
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

      <div className="v2-scroll-x -mx-4 mt-3 flex gap-2 px-4 sm:mx-0 sm:flex-wrap sm:px-0">
        <Chip selected={source === 'all'} onClick={() => setSource('all')}>
          全部
        </Chip>
        {OUTPUT_SOURCES.filter((s) => sourceCounts.has(s)).map((s) => (
          <Chip key={s} selected={source === s} onClick={() => setSource(source === s ? 'all' : s)}>
            {OUTPUT_SOURCE_LABELS[s]}
            <span className={cx('v2-num text-[12px]', source === s ? 'opacity-70' : 'text-v2-ink-3')}>{sourceCounts.get(s)}</span>
          </Chip>
        ))}
      </div>
      {topTags.length > 0 && (
        <div className="v2-scroll-x -mx-4 mt-2 flex gap-1.5 px-4 sm:mx-0 sm:flex-wrap sm:px-0">
          {topTags.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tag === t}
              onClick={() => setTag(tag === t ? null : t)}
              className={cx(
                'h-11 shrink-0 rounded-full px-3.5 text-[13px] font-medium transition-colors',
                tag === t ? 'bg-v2-accent text-v2-on-accent' : 'text-v2-ink-2 hover:bg-v2-well',
              )}
            >
              #{t}
            </button>
          ))}
        </div>
      )}

      {cards.length === 0 ? (
        <div className="pt-12">
          <AssetIcon src={V24_ASSETS.vaultBox} size={56} className="mb-3 rounded-[14px]" />
          <h2 className="text-[18px] font-semibold text-v2-ink">知识库还是空的</h2>
          <p className="mt-2 text-[15px] text-v2-ink-2">每写一条输出，这里就多一张可检索的知识卡片。</p>
          <Button className="mt-6" onClick={() => navigate('output')}>
            写第一条
          </Button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex items-center gap-3 pt-12">
          <AssetIcon src={V24_ASSETS.vaultSearch} size={44} className="rounded-[10px]" />
          <p className="text-[15px] text-v2-ink-2">没有符合条件的卡片。</p>
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-v2-line border-t border-v2-line">
          {filtered.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => setFocusCardId(c.id)}
                className="group block w-full py-4 text-left"
              >
                <div className="flex items-baseline gap-3">
                  <h3 className="v2-serif-title min-w-0 flex-1 truncate text-[16px] text-v2-ink group-hover:underline group-hover:underline-offset-4">
                    {c.title}
                  </h3>
                  <span className="shrink-0 text-[12px] text-v2-ink-3">{relativeDay(c.date, today)}</span>
                </div>
                <p className="v2-serif mt-1 line-clamp-2 text-[14px] text-v2-ink-2">{c.core}</p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Tag>{OUTPUT_SOURCE_LABELS[c.source]}</Tag>
                  {c.legacy && <Tag>旧版卡片</Tag>}
                  {c.ai_status === 'pending' && <Tag tone="warn">待 AI 整理</Tag>}
                  {c.srs.is_due && <Tag tone="accent">今天复习</Tag>}
                  {c.tags.slice(0, 3).map((t) => (
                    <span key={t} className="text-[12px] text-v2-ink-3">
                      #{t}
                    </span>
                  ))}
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}

      <CardDetailSheet
        card={selected}
        allCards={cards}
        today={today}
        onSelectCard={(id) => setFocusCardId(id)}
        onClose={() => setFocusCardId(null)}
      />
      <DayReplaySheet date={replayDate} onClose={() => setReplayDate(null)} />
    </div>
  );
}

function CardDetailSheet({
  card,
  allCards,
  today,
  onSelectCard,
  onClose,
}: {
  card: KnowledgeCard | null;
  allCards: KnowledgeCard[];
  today: string;
  onSelectCard: (id: string) => void;
  onClose: () => void;
}) {
  const { refresh, toast } = useV2();
  const [busy, setBusy] = useState<'ai' | 'delete' | 'srs' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [interrogateOpen, setInterrogateOpen] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setConfirmDelete(false);
      setInterrogateOpen(false);
    }, 0);
    return () => window.clearTimeout(t);
  }, [card?.id]);

  const related = useMemo(() => {
    if (!card) return [];
    return findRelatedCards(
      {
        id: card.id,
        title: card.title,
        text: `${card.core}\n${card.original}`,
        tags: card.tags,
        source: card.source,
      },
      allCards,
      2,
    );
  }, [card, allCards]);

  if (!card) return null;

  async function enrich() {
    if (!card) return;
    setBusy('ai');
    const res = await analyzeOutput({
      text: card.original,
      source: card.source,
      mode: 'fast',
      ...(card.ref ? { ref: card.ref } : {}),
      ...(card.minutes ? { minutes: card.minutes } : {}),
    });
    if (!res.ok) {
      setBusy(null);
      toast(`AI 还是用不了：${res.error}`, 'error');
      return;
    }
    const upd = await updateCard({
      id: card.id,
      title: res.data.card.title,
      core: res.data.card.core,
      correction: res.data.card.correction,
      review_question: res.data.card.review_question,
      tags: res.data.card.tags,
      verdict: res.data.verdict,
      ...(res.data.followup ? { followup: { question: res.data.followup } } : {}),
      ai_status: 'done',
    });
    setBusy(null);
    if (!upd.ok) {
      toast(`更新失败：${upd.error}`, 'error');
      return;
    }
    toast('AI 整理好了', 'success');
    void refresh();
  }

  async function toggleEnrollment() {
    if (!card || card.legacy) return;
    const nextEnrolled = !card.srs.enrolled;
    setBusy('srs');
    const res = await updateCard({ id: card.id, enqueue_review: nextEnrolled });
    setBusy(null);
    if (!res.ok) {
      toast(`更新排程失败：${res.error}`, 'error');
      return;
    }
    toast(nextEnrolled ? '已加入复习排程' : '已移出复习排程', 'success');
    void refresh();
  }

  async function remove() {
    if (!card) return;
    setBusy('delete');
    const res = await deleteCard(card.id);
    setBusy(null);
    if (!res.ok) {
      toast(`删除失败：${res.error}`, 'error');
      return;
    }
    onClose();
    toast('已删除');
    void refresh();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={card.title}
      wide
      footer={
        <div className="flex flex-wrap items-center gap-2">
          {!card.legacy &&
            (confirmDelete ? (
              <>
                <Button variant="danger" loading={busy === 'delete'} onClick={() => void remove()}>
                  确认删除
                </Button>
                <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
                  算了
                </Button>
              </>
            ) : (
              <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} onClick={() => setConfirmDelete(true)}>
                删除
              </Button>
            ))}
          <Button
            variant="secondary"
            icon={<MessageSquare className="h-4 w-4" />}
            onClick={() => setInterrogateOpen(true)}
            className={card.legacy ? 'ml-auto' : undefined}
          >
            多轮拷问
          </Button>
          {!card.legacy && (
            <Button
              variant="secondary"
              loading={busy === 'srs'}
              icon={card.srs.enrolled ? <CalendarOff className="h-4 w-4" /> : <CalendarCheck2 className="h-4 w-4" />}
              onClick={() => void toggleEnrollment()}
              className="ml-auto"
            >
              {card.srs.enrolled ? '移出复习排程' : '加入复习排程'}
            </Button>
          )}
          {card.ai_status === 'pending' && (
            <Button
              icon={<Sparkles className="h-4 w-4" />}
              loading={busy === 'ai'}
              onClick={() => void enrich()}
            >
              补 AI 整理
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-6 pt-1">
        {card.legacy && (
          <div>
            <Tag>旧版卡片</Tag>
          </div>
        )}

        <p className="v2-serif text-[16px] text-v2-ink">{card.core}</p>

        {card.correction && (
          <div>
            <SectionLabel>AI 纠正</SectionLabel>
            <p className="v2-serif mt-1 text-[15px] text-v2-ink-2">{card.correction}</p>
          </div>
        )}

        <div>
          <SectionLabel>你的原话</SectionLabel>
          <p className="v2-serif mt-1 whitespace-pre-wrap text-[15px] text-v2-ink-2">{card.original}</p>
        </div>

        {card.verdict && card.verdict.gaps.length > 0 && (
          <div>
            <SectionLabel>当时的漏洞</SectionLabel>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-[15px] leading-[1.6] text-v2-ink-2 marker:text-v2-warn">
              {card.verdict.gaps.map((g, i) => (
                <li key={i}>{g}</li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <SectionLabel>复习题</SectionLabel>
          <p className="v2-serif mt-1 text-[15px] text-v2-ink-2">{card.review_question}</p>
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-v2-line pt-4 text-[14px]">
          <div>
            <dt className="text-v2-ink-3">来源</dt>
            <dd className="mt-0.5 break-words text-v2-ink">
              {OUTPUT_SOURCE_LABELS[card.source]}
              {card.ref ? ` · ${card.ref}` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-v2-ink-3">记录于</dt>
            <dd className="mt-0.5 text-v2-ink">{relativeDay(card.date, today)}</dd>
          </div>
          {card.minutes > 0 && (
            <div>
              <dt className="text-v2-ink-3">学习时长</dt>
              <dd className="mt-0.5 text-v2-ink">{formatMinutes(card.minutes)}</dd>
            </div>
          )}
          <div>
            <dt className="text-v2-ink-3">下次复习</dt>
            <dd className="mt-0.5 text-v2-ink">
              {!card.srs.enrolled ? (
                <span className="text-v2-ink-3">未加入排程</span>
              ) : (
                <>
                  {card.srs.is_due ? '今天' : relativeDay(card.srs.next_review_date, today)}
                  <span className="text-v2-ink-3"> · 已复习 {card.srs.review_count} 次</span>
                </>
              )}
            </dd>
          </div>
        </dl>

        {card.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {card.tags.map((t) => (
              <Tag key={t} tone="accent">
                {t}
              </Tag>
            ))}
          </div>
        )}

        {related.length > 0 && (
          <div className="border-t border-v2-line pt-4">
            <SectionLabel>之前你也记过相关的</SectionLabel>
            <ul className="mt-1 divide-y divide-v2-line">
              {related.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => onSelectCard(r.id)}
                    className="flex h-11 w-full items-center justify-between gap-3 text-left"
                  >
                    <span className="v2-serif-title min-w-0 flex-1 truncate text-[14px] text-v2-ink hover:text-v2-accent">
                      {r.title}
                    </span>
                    <span className="shrink-0 text-[12px] text-v2-ink-3">{relativeDay(r.date, today)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <AiInterrogatorSheet
        open={interrogateOpen}
        onClose={() => setInterrogateOpen(false)}
        onSentToOutput={onClose}
        seedText={`${card.core}\n\n${card.original}`}
        initialSource={card.source}
        initialRef={card.ref}
        initialTopic={card.title}
      />
    </Sheet>
  );
}
