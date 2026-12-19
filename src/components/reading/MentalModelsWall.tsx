'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  BrainCircuit,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  HelpCircle,
  Layers,
  Search,
  Target,
  X,
} from 'lucide-react';
import type { Pillar } from '@/types/compound';
import { isValidHttpUrl } from '@/components/ui-meta';
import {
  getNonRedundantEssence,
  isQuickReadingLogCard,
  type MentalModelCard,
} from './types';

type ModelPillarFilter = 'all' | 'reading' | 'thinking';

interface MentalModelsWallProps {
  models: MentalModelCard[];
  loading: boolean;
  onOpenCheckout: (pillar: Pillar) => void;
}

// ============================================================================
// Single Mental Model Asset Card (Marginalia-style Restraint, Zero Duplication)
// ============================================================================

interface MentalModelTileProps {
  card: MentalModelCard;
  expanded: boolean;
  onToggle: () => void;
}

function MentalModelTile({ card, expanded, onToggle }: MentalModelTileProps) {
  const [showFullNotes, setShowFullNotes] = useState(false);

  const isThinking = card.pillar === 'thinking';
  const hasNotionLink = Boolean(
    card.notion_url && isValidHttpUrl(card.notion_url),
  );
  const cleanEssence = getNonRedundantEssence(card.title, card.essence);

  return (
    <article
      className={`surface-glass group flex flex-col rounded-2xl transition ${
        expanded ? 'border-white/[0.16]' : 'hover:border-white/[0.14]'
      }`}
    >
      {/* Clickable Summary Face */}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="w-full p-4 text-left focus:outline-none sm:p-5"
      >
        {/* Subtle Meta Row */}
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#9aa0ad]">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor: isThinking ? '#e5b15c' : '#38bdf8',
              }}
              aria-hidden="true"
            />
            {isThinking ? (
              <BrainCircuit className="h-3 w-3 text-[#8e95a2]" />
            ) : (
              <BookOpen className="h-3 w-3 text-[#8e95a2]" />
            )}
            <span>{isThinking ? '思维 / 推文' : '书籍深读'}</span>
          </span>

          <span className="font-mono text-[11px] tabular-nums text-[#8e95a2]">
            {card.log_date}
          </span>
        </div>

        {/* Title */}
        <h3 className="text-[15px] font-semibold leading-snug tracking-tight text-[#f2f3f5]">
          {card.title}
        </h3>

        {/* Non-Redundant One-Sentence Core Essence (never duplicates title!) */}
        {cleanEssence && (
          <p
            className={`mt-2 text-xs leading-relaxed text-[#bcc2ce] sm:text-[13px] ${
              expanded ? '' : 'line-clamp-3'
            }`}
          >
            {cleanEssence}
          </p>
        )}

        {/* Tags */}
        {card.tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {card.tags.slice(0, expanded ? 6 : 4).map((tag) => (
              <span
                key={tag}
                className="rounded-md border border-white/[0.07] bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-[#bcc2ce]"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}

        {/* Expand Hint Footer */}
        <div className="mt-3.5 flex items-center justify-between border-t border-white/[0.07] pt-2.5 text-[11px]">
          <span className="text-[#8e95a2] transition group-hover:text-[#f2f3f5]">
            {expanded
              ? '收起详情'
              : `展开 ${Math.max(1, card.takeaways.length)} 条核心结论与反例场景`}
          </span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 text-[#e5b15c]" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-[#8e95a2] transition group-hover:text-[#f2f3f5]" />
          )}
        </div>
      </button>

      {/* Expanded Rich Knowledge Body */}
      {expanded && (
        <div className="space-y-3 border-t border-white/[0.07] px-4 pb-4 pt-3.5 sm:px-5 sm:pb-5">
          {card.takeaways.length > 0 && (
            <div className="rounded-xl border border-white/[0.07] bg-[#0e1014] p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#f2f3f5]">
                  核心结论（{card.takeaways.length} 条）
                </span>
              </div>
              <ul className="space-y-2">
                {card.takeaways.map((point, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 text-xs leading-relaxed text-[#e6e8ec] sm:text-[13px]"
                  >
                    <span className="mt-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#e5b15c]">
                      {idx + 1}.
                    </span>
                    <span className="break-words">{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {card.counterexample && (
            <div className="rounded-xl border border-white/[0.07] bg-[#0e1014] p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#fca5a5]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>反例与失效边界</span>
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#bcc2ce]">
                {card.counterexample}
              </p>
            </div>
          )}

          {card.action_scenario && (
            <div className="rounded-xl border border-white/[0.07] bg-[#0e1014] p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#7dd3fc]">
                <Target className="h-3.5 w-3.5 shrink-0" />
                <span>反例检验 / 迁移应用场景</span>
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#bcc2ce]">
                {card.action_scenario}
              </p>
            </div>
          )}

          {card.review_question && (
            <div className="rounded-xl border border-white/[0.07] bg-[#0e1014] p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[#9aa0ad]">
                <HelpCircle className="h-3.5 w-3.5 shrink-0 text-[#e5b15c]" />
                <span>主动回忆自测题</span>
              </div>
              <p className="text-xs leading-relaxed text-[#e6e8ec]">
                {card.review_question}
              </p>
            </div>
          )}

          {(card.full_notes || hasNotionLink) && (
            <div className="space-y-2 pt-0.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {card.full_notes ? (
                  <button
                    type="button"
                    onClick={() => setShowFullNotes((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9aa0ad] transition hover:text-[#f2f3f5]"
                  >
                    <FileText className="h-3 w-3" />
                    <span>
                      {showFullNotes ? '收起完整复盘笔记' : '查看完整复盘笔记'}
                    </span>
                  </button>
                ) : (
                  <span />
                )}

                {hasNotionLink && card.notion_url && (
                  <a
                    href={card.notion_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#e5b15c] transition hover:text-[#f7dca8]"
                  >
                    <span>Notion 原卡</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {showFullNotes && card.full_notes && (
                <div className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-white/[0.07] bg-[#0e1014] p-3 font-mono text-[11px] leading-relaxed text-[#bcc2ce]">
                  {card.full_notes}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

// ============================================================================
// Mental Models Wall + Cleanly Separated Quick Reading Logs Ledger
// ============================================================================

export function MentalModelsWall({
  models,
  loading,
  onOpenCheckout,
}: MentalModelsWallProps) {
  const [pillarFilter, setPillarFilter] = useState<ModelPillarFilter>('all');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<string[]>([]);
  const [showAllQuickLogs, setShowAllQuickLogs] = useState(false);

  // Separate real distilled mental-model cards from raw quick reading-log entries
  const { distilledModels, quickReadingLogs } = useMemo(() => {
    const distilled: MentalModelCard[] = [];
    const quick: MentalModelCard[] = [];
    for (const item of models) {
      if (isQuickReadingLogCard(item)) {
        quick.push(item);
      } else {
        distilled.push(item);
      }
    }
    return { distilledModels: distilled, quickReadingLogs: quick };
  }, [models]);

  const readingCount = useMemo(
    () => distilledModels.filter((m) => m.pillar === 'reading').length,
    [distilledModels],
  );
  const thinkingCount = useMemo(
    () => distilledModels.filter((m) => m.pillar === 'thinking').length,
    [distilledModels],
  );

  const topTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of distilledModels) {
      for (const tag of m.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([tag, count]) => ({ tag, count }));
  }, [distilledModels]);

  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return distilledModels.filter((m) => {
      if (pillarFilter !== 'all' && m.pillar !== pillarFilter) {
        return false;
      }
      if (selectedTag && !m.tags.includes(selectedTag)) {
        return false;
      }
      if (q) {
        const haystack = [
          m.title,
          m.essence,
          ...m.tags,
          ...m.takeaways,
          m.action_scenario,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [distilledModels, pillarFilter, selectedTag, searchQuery]);

  // Collapse unused filter pills when count is low
  const showPillarFilters =
    distilledModels.length >= 3 && readingCount > 0 && thinkingCount > 0;
  const showTagFilters = distilledModels.length >= 3 && topTags.length >= 2;
  const showSearch = distilledModels.length >= 4;

  function toggleCardExpanded(id: string) {
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  const visibleQuickLogs = showAllQuickLogs
    ? quickReadingLogs
    : quickReadingLogs.slice(0, 5);

  return (
    <div className="space-y-6">
      <section aria-label="思维模型陈列墙" className="space-y-3.5">
        {/* Section Header */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-0.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Layers className="h-4 w-4 shrink-0 text-[#9aa0ad]" />
              <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5] sm:text-[15px]">
                思维模型陈列墙
              </h2>
              {distilledModels.length > 0 && (
                <span className="font-mono text-xs tabular-nums text-[#e5b15c]">
                  已沉淀 {distilledModels.length} 枚
                </span>
              )}
            </div>
            {distilledModels.length > 0 && (
              <p className="mt-0.5 text-xs text-[#9aa0ad]">
                从书籍与推文中提纯的核心洞见 · 点击卡片展开完整结论与反例边界
              </p>
            )}
          </div>

          {/* Pillar Filter Tabs — collapsed when count or diversity is low */}
          {showPillarFilters && (
            <div className="flex items-center gap-1 rounded-xl border border-white/[0.08] bg-[#141518] p-1">
              {(
                [
                  { id: 'all', label: '全部', count: distilledModels.length },
                  { id: 'reading', label: '书籍', count: readingCount },
                  { id: 'thinking', label: '推文/思维', count: thinkingCount },
                ] as const
              ).map((tab) => {
                const active = pillarFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPillarFilter(tab.id)}
                    className={`inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-medium transition sm:h-7 ${
                      active
                        ? 'bg-white/[0.1] text-[#f2f3f5] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                        : 'text-[#9aa0ad] hover:text-[#f2f3f5]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono text-[11px] tabular-nums opacity-75">
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Tag Slice & Search Row — only rendered when meaningful */}
        {(showTagFilters || showSearch) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {showTagFilters ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {topTags.map(({ tag, count }) => {
                  const active = selectedTag === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setSelectedTag(active ? null : tag)}
                      className={`inline-flex h-9 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition sm:h-7 ${
                        active
                          ? 'border-[#d99b43]/45 bg-[#d99b43]/16 text-[#f7dca8]'
                          : 'border-white/[0.08] bg-white/[0.03] text-[#9aa0ad] hover:border-white/[0.14] hover:text-[#f2f3f5]'
                      }`}
                    >
                      <span>#{tag}</span>
                      <span className="font-mono text-[10px] tabular-nums opacity-75">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <span />
            )}

            {showSearch && (
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#8e95a2]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="检索思维模型或关键词…"
                  aria-label="检索思维模型"
                  className="input-obsidian h-9 w-full rounded-lg pl-8 pr-7 text-xs sm:h-8"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    title="清空搜索"
                    aria-label="清空搜索"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#8e95a2] hover:text-[#f2f3f5]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Loading Skeleton */}
        {loading ? (
          <div className="h-16 animate-pulse rounded-xl bg-white/[0.04]" />
        ) : distilledModels.length === 0 ? (
          /* Tight Compact 1-Row Empty State */
          <div className="flex flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#141518] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.04] text-[#9aa0ad]">
                <BrainCircuit className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#f2f3f5]">
                  思维模型陈列墙正等待第一枚硬核洞见
                </p>
                <p className="mt-0.5 text-xs text-[#9aa0ad]">
                  在上方闪记箱打包金句发给 Gemini 深度拷问后，点击「沉淀思维模型」粘贴 JSON 永久入库。
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenCheckout('thinking')}
              className="btn-secondary inline-flex h-10 shrink-0 items-center justify-center gap-1.5 px-3 text-xs font-medium transition sm:h-8"
            >
              <Layers className="h-3.5 w-3.5 text-[#e5b15c]" />
              <span>沉淀思维模型</span>
            </button>
          </div>
        ) : filteredModels.length === 0 ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#141518] px-4 py-3.5">
            <p className="text-xs text-[#9aa0ad]">没有符合当前筛选条件的思维模型</p>
            <button
              type="button"
              onClick={() => {
                setPillarFilter('all');
                setSelectedTag(null);
                setSearchQuery('');
              }}
              className="btn-tertiary px-2.5 py-1 text-xs font-medium text-[#e5b15c]"
            >
              重置筛选
            </button>
          </div>
        ) : (
          /* 2-Col / 3-Col Aligned Card Wall */
          <div className="grid grid-cols-1 items-start gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {filteredModels.map((card) => (
              <MentalModelTile
                key={card.id}
                card={card}
                expanded={expandedIds.includes(card.id)}
                onToggle={() => toggleCardExpanded(card.id)}
              />
            ))}
          </div>
        )}
      </section>

      {/* Cleanly Separated Compact Reading Log Entries (Zero Duplicate Title/Subtitle) */}
      {quickReadingLogs.length > 0 && (
        <section
          aria-label="近期阅读快记"
          className="border-t border-white/[0.07] pt-5"
        >
          <div className="mb-2.5 flex items-baseline justify-between gap-2 px-0.5">
            <div className="flex items-baseline gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9aa0ad]">
                近期阅读快记
              </h3>
              <span className="font-mono text-[11px] tabular-nums text-[#8e95a2]">
                {quickReadingLogs.length} 条
              </span>
            </div>

            {quickReadingLogs.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAllQuickLogs((v) => !v)}
                className="btn-tertiary px-2 py-0.5 text-[11px]"
              >
                {showAllQuickLogs ? '收起' : `查看全部 ${quickReadingLogs.length} 条`}
              </button>
            )}
          </div>

          <ul className="divide-y divide-white/[0.06] border-y border-white/[0.07]">
            {visibleQuickLogs.map((entry) => {
              const extraNote = getNonRedundantEssence(entry.title, entry.essence);
              return (
                <li
                  key={entry.id}
                  className="flex items-baseline justify-between gap-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-medium text-[#e6e8ec]">
                      {entry.title}
                    </span>
                    {extraNote && (
                      <span className="ml-2 text-[#8e95a2]">{extraNote}</span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-baseline gap-2.5 font-mono text-[11px] tabular-nums">
                    <span className="text-[#8e95a2]">{entry.log_date}</span>
                    {entry.xp_earned > 0 && (
                      <span className="text-[#e5b15c]">+{entry.xp_earned}</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
