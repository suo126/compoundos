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
      className={`surface-glass group flex flex-col rounded-2xl transition ${
        expanded ? 'border-white/[0.15]' : 'hover:border-white/[0.13]'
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
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#9aa3b5]">
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor: isThinking ? '#a78bfa' : '#38bdf8',
              }}
              aria-hidden="true"
            />
            {isThinking ? (
              <BrainCircuit className="h-3 w-3 text-[#646e82]" />
            ) : (
              <BookOpen className="h-3 w-3 text-[#646e82]" />
            )}
            <span>{isThinking ? '思维 / 推文' : '书籍深读'}</span>
          </span>

          <span className="text-[11px] tabular-nums text-[#646e82]">
            {card.log_date}
          </span>
        </div>

        {/* Title */}
        <h3 className="text-[15px] font-semibold leading-snug tracking-tight text-[#f7f8fb]">
          {card.title}
        </h3>

        {/* One-Sentence Core Essence */}
        <p
          className={`mt-2 text-xs leading-relaxed text-[#9aa3b5] sm:text-[13px] ${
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
                className="rounded-md border border-white/[0.06] bg-white/[0.03] px-2 py-0.5 text-[10px] font-medium text-[#9aa3b5]"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}

        {/* Expand Hint Footer */}
        <div className="mt-3.5 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px]">
          <span className="text-[#646e82] transition group-hover:text-[#e2e6f0]">
            {expanded
              ? '收起详情'
              : `展开 ${Math.max(1, card.takeaways.length)} 条核心结论与反例场景`}
          </span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 text-[#8ba0ff]" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-[#646e82] transition group-hover:text-[#f7f8fb]" />
          )}
        </div>
      </button>

      {/* Expanded Rich Knowledge Body */}
      {expanded && (
        <div className="space-y-3 border-t border-white/[0.06] px-4 pb-4 pt-3.5 sm:px-5 sm:pb-5">
          {/* Core Takeaways (3~5 points) */}
          {card.takeaways.length > 0 && (
            <div className="rounded-xl border border-white/[0.05] bg-[#080a0f]/75 p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#f7f8fb]">
                  核心结论（{card.takeaways.length} 条）
                </span>
              </div>
              <ul className="space-y-2">
                {card.takeaways.map((point, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 text-xs leading-relaxed text-[#e2e6f0] sm:text-[13px]"
                  >
                    <span className="mt-0.5 text-[11px] font-semibold tabular-nums text-[#8ba0ff]">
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
            <div className="rounded-xl border border-white/[0.05] bg-[#080a0f]/75 p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#fca5a5]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>反例与失效边界</span>
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#9aa3b5]">
                {card.counterexample}
              </p>
            </div>
          )}

          {/* Action / Transfer Scenario */}
          {card.action_scenario && (
            <div className="rounded-xl border border-white/[0.05] bg-[#080a0f]/75 p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-[#7dd3fc]">
                <Target className="h-3.5 w-3.5 shrink-0" />
                <span>反例检验 / 迁移应用场景</span>
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#9aa3b5]">
                {card.action_scenario}
              </p>
            </div>
          )}

          {/* Active Recall Question */}
          {card.review_question && (
            <div className="rounded-xl border border-white/[0.05] bg-[#080a0f]/75 p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-[#9aa3b5]">
                <HelpCircle className="h-3.5 w-3.5 shrink-0 text-[#8ba0ff]" />
                <span>主动回忆自测题</span>
              </div>
              <p className="text-xs leading-relaxed text-[#e2e6f0]">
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
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#9aa3b5] transition hover:text-[#f7f8fb]"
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
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#8ba0ff] transition hover:text-[#b4c4ff]"
                  >
                    <span>Notion 原卡</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {showFullNotes && card.full_notes && (
                <div className="max-h-60 overflow-y-auto rounded-xl border border-white/[0.05] bg-[#080a0f]/80 p-3 font-mono text-[11px] leading-relaxed text-[#9aa3b5] whitespace-pre-wrap break-words">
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
            <Layers className="h-4 w-4 shrink-0 text-[#9aa3b5]" />
            <h2 className="text-sm font-semibold tracking-tight text-[#f7f8fb] sm:text-[15px]">
              思维模型陈列墙
            </h2>
            <span className="text-xs tabular-nums text-[#8ba0ff]">
              已沉淀 {models.length} 枚
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#646e82]">
            从书籍与推文中提纯的核心洞见 · 点击任意卡片展开完整结论与反例边界
          </p>
        </div>

        {/* Pillar Filter Tabs */}
        {models.length > 0 && (
          <div className="flex items-center gap-1 rounded-xl border border-white/[0.06] bg-white/[0.025] p-1">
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
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-white/[0.1] text-[#f7f8fb] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                      : 'text-[#9aa3b5] hover:text-[#e2e6f0]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="text-[11px] tabular-nums opacity-65">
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
                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                      active
                        ? 'border-[#6e85ff]/40 bg-[#5e72eb]/18 text-[#b4c4ff]'
                        : 'border-white/[0.06] bg-white/[0.025] text-[#9aa3b5] hover:border-white/[0.1] hover:text-[#f7f8fb]'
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
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#646e82]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="检索思维模型或关键词…"
                aria-label="检索思维模型"
                className="input-obsidian h-8 w-full rounded-lg pl-8 pr-7 text-xs placeholder:text-[#646e82]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="清空搜索"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-[#646e82] hover:text-[#f7f8fb]"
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
              className="surface-glass h-44 animate-pulse rounded-2xl"
            />
          ))}
        </div>
      ) : models.length === 0 ? (
        /* Empty Asset Vault State */
        <div className="surface-glass flex flex-col items-center justify-center rounded-2xl px-5 py-9 text-center">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-[#9aa3b5]">
            <BrainCircuit className="h-4 w-4" />
          </div>
          <h3 className="text-sm font-medium text-[#f7f8fb]">
            思维模型陈列墙正等待第一枚硬核洞见
          </h3>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#646e82]">
            在上方闪记箱打包金句发给 Gemini 深度拷问后，点击「阅读 / 推文结账」粘贴 JSON 入库，沉淀下来的模型将永久陈列于此。
          </p>
          <button
            type="button"
            onClick={() => onOpenCheckout('thinking')}
            className="btn-secondary mt-4 inline-flex h-10 items-center gap-1.5 rounded-lg px-4 text-xs font-medium text-[#f7f8fb] transition sm:h-9"
          >
            <ReceiptText className="h-3.5 w-3.5 text-[#9aa3b5]" />
            <span>结账沉淀第一枚思维模型</span>
          </button>
        </div>
      ) : filteredModels.length === 0 ? (
        <div className="surface-glass rounded-2xl px-5 py-7 text-center">
          <p className="text-xs text-[#9aa3b5]">没有符合当前筛选条件的思维模型</p>
          <button
            type="button"
            onClick={() => {
              setPillarFilter('all');
              setSelectedTag(null);
              setSearchQuery('');
            }}
            className="mt-2.5 text-xs font-medium text-[#8ba0ff] hover:text-[#b4c4ff]"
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
