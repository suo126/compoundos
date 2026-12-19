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
  ReceiptText,
  Search,
  Target,
  X,
} from 'lucide-react';
import type { Pillar } from '@/types/compound';
import { isValidHttpUrl } from '@/components/ui-meta';
import type { MentalModelCard } from './types';

type ModelPillarFilter = 'all' | 'reading' | 'thinking';

interface MentalModelsWallProps {
  models: MentalModelCard[];
  loading: boolean;
  onOpenCheckout: (pillar: Pillar) => void;
}

// ============================================================================
// Single Mental Model Asset Card (Compact Face -> Click to Expand Full Details)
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

  return (
    <article
      className={`surface-card group flex flex-col rounded-xl transition ${
        expanded ? 'ring-1 ring-white/[0.1]' : 'hover:bg-[#1c1e22]/75'
      }`}
    >
      {/* Clickable Summary Face: Only Title, Tags & One-Sentence Core Essence */}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="w-full p-4 text-left focus:outline-none sm:p-5"
      >
        {/* Subtle Meta Row */}
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#8a8f98]">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor: isThinking ? '#bf838e' : '#d99b43',
              }}
              aria-hidden="true"
            />
            {isThinking ? (
              <BrainCircuit className="h-3 w-3 text-[#6c727f]" />
            ) : (
              <BookOpen className="h-3 w-3 text-[#6c727f]" />
            )}
            <span>{isThinking ? '思维 / 推文' : '书籍深读'}</span>
          </span>

          <span className="text-[11px] tabular-nums text-[#6c727f]">
            {card.log_date}
          </span>
        </div>

        {/* Title */}
        <h3 className="text-[15px] font-semibold leading-snug tracking-tight text-[#f2f3f5]">
          {card.title}
        </h3>

        {/* One-Sentence Core Essence */}
        <p
          className={`mt-2 text-xs leading-relaxed text-[#a1a6b0] sm:text-[13px] ${
            expanded ? '' : 'line-clamp-3'
          }`}
        >
          {card.essence}
        </p>

        {/* Tags */}
        {card.tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {card.tags.slice(0, expanded ? 6 : 4).map((tag) => (
              <span
                key={tag}
                className="rounded bg-[#0c0d0f] px-2 py-0.5 text-[10px] font-medium text-[#8a8f98]"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}

        {/* Expand Hint Footer */}
        <div className="mt-3.5 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px]">
          <span className="text-[#6c727f] transition group-hover:text-[#d1d5db]">
            {expanded
              ? '收起详情'
              : `展开 ${Math.max(1, card.takeaways.length)} 条核心结论与反例场景`}
          </span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 text-[#d99b43]" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-[#6c727f] transition group-hover:text-[#f2f3f5]" />
          )}
        </div>
      </button>

      {/* Expanded Rich Knowledge Body */}
      {expanded && (
        <div className="space-y-3 border-t border-white/[0.06] px-4 pb-4 pt-3.5 sm:px-5 sm:pb-5">
          {/* Core Takeaways (3~5 points) */}
          {card.takeaways.length > 0 && (
            <div className="rounded-lg bg-[#0c0d0f] p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#f2f3f5]">
                  核心结论（{card.takeaways.length} 条）
                </span>
              </div>
              <ul className="space-y-2">
                {card.takeaways.map((point, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 text-xs leading-relaxed text-[#d1d5db] sm:text-[13px]"
                  >
                    <span className="mt-0.5 text-[11px] font-semibold tabular-nums text-[#6c727f]">
                      {idx + 1}.
                    </span>
                    <span className="break-words">{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Counterexample / Failure Boundary */}
          {card.counterexample && (
            <div className="rounded-lg bg-[#0c0d0f] p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#e29797]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>反例与失效边界</span>
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#a1a6b0]">
                {card.counterexample}
              </p>
            </div>
          )}

          {/* Action / Transfer Scenario */}
          {card.action_scenario && (
            <div className="rounded-lg bg-[#0c0d0f] p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#d99b43]">
                <Target className="h-3.5 w-3.5 shrink-0" />
                <span>反例检验 / 迁移应用场景</span>
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#a1a6b0]">
                {card.action_scenario}
              </p>
            </div>
          )}

          {/* Active Recall Question */}
          {card.review_question && (
            <div className="rounded-lg bg-[#0c0d0f] p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[#8a8f98]">
                <HelpCircle className="h-3.5 w-3.5 shrink-0 text-[#8a8f98]" />
                <span>主动回忆自测题</span>
              </div>
              <p className="text-xs leading-relaxed text-[#e4e6eb]">
                {card.review_question}
              </p>
            </div>
          )}

          {/* Optional Full Markdown Notes Preview & Notion External Link */}
          {(card.full_notes || hasNotionLink) && (
            <div className="space-y-2 pt-0.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {card.full_notes ? (
                  <button
                    type="button"
                    onClick={() => setShowFullNotes((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8a8f98] transition hover:text-[#f2f3f5]"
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
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#d99b43] transition hover:text-[#e5ad5b]"
                  >
                    <span>Notion 原卡</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {showFullNotes && card.full_notes && (
                <div className="max-h-60 overflow-y-auto rounded-lg bg-[#0c0d0f] p-3 font-mono text-[11px] leading-relaxed text-[#a1a6b0] whitespace-pre-wrap break-words">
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
// Mental Models Wall Section Container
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

  const readingCount = useMemo(
    () => models.filter((m) => m.pillar === 'reading').length,
    [models],
  );
  const thinkingCount = useMemo(
    () => models.filter((m) => m.pillar === 'thinking').length,
    [models],
  );

  // 汇总高频标签（按出现次数倒序取前 8 个，便于按心理学/经济学/投资学等主题切片）
  const topTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of models) {
      for (const tag of m.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([tag, count]) => ({ tag, count }));
  }, [models]);

  const filteredModels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return models.filter((m) => {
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
  }, [models, pillarFilter, selectedTag, searchQuery]);

  function toggleCardExpanded(id: string) {
    setExpandedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  return (
    <section aria-label="思维模型陈列墙" className="space-y-3.5">
      {/* Section Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-0.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="h-4 w-4 shrink-0 text-[#8a8f98]" />
            <h2 className="text-sm font-semibold tracking-tight text-[#f2f3f5] sm:text-base">
              思维模型陈列墙
            </h2>
            <span className="text-xs tabular-nums text-[#d99b43]">
              已沉淀 {models.length} 枚
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#6c727f]">
            从书籍与推文中提纯的核心洞见 · 点击任意卡片展开完整结论与反例边界
          </p>
        </div>

        {/* Pillar Filter Tabs */}
        {models.length > 0 && (
          <div className="flex items-center gap-1 rounded-lg bg-[#141518] p-1">
            {(
              [
                { id: 'all', label: '全部', count: models.length },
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
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-[#252830] text-[#f2f3f5]'
                      : 'text-[#8a8f98] hover:text-[#d1d5db]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="text-[11px] tabular-nums opacity-70">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Tag Slice & Search Row */}
      {models.length > 0 && (topTags.length > 0 || models.length >= 4) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {topTags.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {topTags.map(({ tag, count }) => {
                const active = selectedTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setSelectedTag(active ? null : tag)}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? 'bg-[#252830] text-[#f2f3f5] ring-1 ring-white/[0.1]'
                        : 'bg-[#141518] text-[#8a8f98] hover:bg-[#1c1e22] hover:text-[#f2f3f5]'
                    }`}
                  >
                    <span>#{tag}</span>
                    <span className="text-[10px] tabular-nums opacity-65">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <span />
          )}

          {models.length >= 4 && (
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6c727f]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="检索思维模型或关键词…"
                aria-label="检索思维模型"
                className="h-8 w-full rounded-lg bg-[#141518] pl-8 pr-7 text-xs text-[#f2f3f5] placeholder:text-[#6c727f] ring-1 ring-white/[0.06] focus:ring-[#d99b43]/50 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="清空搜索"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#6c727f] hover:text-[#f2f3f5]"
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
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-xl bg-[#141518]"
            />
          ))}
        </div>
      ) : models.length === 0 ? (
        /* Empty Asset Vault State */
        <div className="surface-card flex flex-col items-center justify-center rounded-xl px-5 py-9 text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#1c1e22] text-[#8a8f98]">
            <BrainCircuit className="h-4 w-4" />
          </div>
          <h3 className="text-sm font-medium text-[#f2f3f5]">
            思维模型陈列墙正等待第一枚硬核洞见
          </h3>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#6c727f]">
            在上方闪记箱打包金句发给 Gemini 深度拷问后，点击「阅读 / 推文结账」粘贴 JSON 入库，沉淀下来的模型将永久陈列于此。
          </p>
          <button
            type="button"
            onClick={() => onOpenCheckout('thinking')}
            className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1c1e22] px-4 text-xs font-medium text-[#f2f3f5] transition hover:bg-[#252830]"
          >
            <ReceiptText className="h-3.5 w-3.5 text-[#8a8f98]" />
            <span>结账沉淀第一枚思维模型</span>
          </button>
        </div>
      ) : filteredModels.length === 0 ? (
        <div className="surface-card rounded-xl px-5 py-7 text-center">
          <p className="text-xs text-[#8a8f98]">没有符合当前筛选条件的思维模型</p>
          <button
            type="button"
            onClick={() => {
              setPillarFilter('all');
              setSelectedTag(null);
              setSearchQuery('');
            }}
            className="mt-2.5 text-xs font-medium text-[#d99b43] hover:text-[#e5ad5b]"
          >
            重置筛选条件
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
  );
}
