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
      className={`surface-card group flex flex-col rounded-2xl border transition-all ${
        expanded
          ? isThinking
            ? 'border-rose-400/40 bg-zinc-950/90 shadow-[0_10px_32px_-16px_rgba(244,63,94,0.35)]'
            : 'border-amber-400/40 bg-zinc-950/90 shadow-[0_10px_32px_-16px_rgba(245,158,11,0.35)]'
          : 'border-zinc-800/90 hover:border-zinc-700/90'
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
          <span
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
              isThinking
                ? 'border-rose-500/25 bg-rose-500/10 text-rose-300'
                : 'border-amber-500/25 bg-amber-500/10 text-amber-300'
            }`}
          >
            {isThinking ? (
              <BrainCircuit className="h-3 w-3" />
            ) : (
              <BookOpen className="h-3 w-3" />
            )}
            <span>{isThinking ? '思维 / 推文' : '书籍深读'}</span>
          </span>

          <span className="font-mono text-[10px] tabular-nums text-zinc-500">
            {card.log_date}
          </span>
        </div>

        {/* Title */}
        <h3 className="text-[15px] font-semibold leading-snug tracking-tight text-zinc-100 transition group-hover:text-amber-200">
          {card.title}
        </h3>

        {/* One-Sentence Core Essence */}
        <p
          className={`mt-2 text-xs leading-relaxed text-zinc-400 sm:text-[13px] ${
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
                className="rounded-md border border-zinc-800/90 bg-zinc-900/90 px-2 py-0.5 text-[10px] font-medium text-zinc-400"
              >
                #{tag}
              </span>
            ))}
          </div>
        )}

        {/* Expand Hint Footer */}
        <div className="mt-3.5 flex items-center justify-between border-t border-zinc-800/70 pt-2.5 text-[11px]">
          <span className="text-zinc-500 transition group-hover:text-zinc-300">
            {expanded
              ? '收起详情'
              : `展开 ${Math.max(1, card.takeaways.length)} 条核心结论与反例场景`}
          </span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 text-amber-400" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-zinc-500 transition group-hover:text-amber-400" />
          )}
        </div>
      </button>

      {/* Expanded Rich Knowledge Body */}
      {expanded && (
        <div className="space-y-3 border-t border-zinc-800/80 px-4 pb-4 pt-3.5 sm:px-5 sm:pb-5">
          {/* Core Takeaways (3~5 points) */}
          {card.takeaways.length > 0 && (
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/[0.04] p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wide text-emerald-400">
                  核心结论（{card.takeaways.length} 条）
                </span>
              </div>
              <ul className="space-y-2">
                {card.takeaways.map((point, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 text-xs leading-relaxed text-zinc-200 sm:text-[13px]"
                  >
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 font-mono text-[10px] font-semibold text-emerald-300">
                      {idx + 1}
                    </span>
                    <span className="break-words">{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Counterexample / Failure Boundary (If Extracted from Notes) */}
          {card.counterexample && (
            <div className="rounded-xl border border-rose-500/20 bg-rose-500/[0.05] p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-rose-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>反例与失效边界</span>
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-300">
                {card.counterexample}
              </p>
            </div>
          )}

          {/* Action / Transfer Scenario */}
          {card.action_scenario && (
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.05] p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
                <Target className="h-3.5 w-3.5 shrink-0" />
                <span>反例检验 / 迁移应用场景</span>
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-zinc-300">
                {card.action_scenario}
              </p>
            </div>
          )}

          {/* Active Recall Question */}
          {card.review_question && (
            <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/60 p-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-zinc-400">
                <HelpCircle className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                <span>主动回忆自测题</span>
              </div>
              <p className="text-xs leading-relaxed text-zinc-300">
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
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-400 transition hover:text-zinc-200"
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
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300/90 transition hover:text-amber-200"
                  >
                    <span>Notion 原卡</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {showFullNotes && card.full_notes && (
                <div className="max-h-60 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950/90 p-3 font-mono text-[11px] leading-relaxed text-zinc-300 whitespace-pre-wrap break-words">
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
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
            <Layers className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-zinc-100 sm:text-base">
                思维模型陈列墙
              </h2>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-emerald-300">
                已沉淀 {models.length} 枚知识资产
              </span>
            </div>
            <p className="text-[11px] text-zinc-500">
              从书籍与推文中提纯的核心洞见 · 点击任意卡片展开完整结论与反例边界
            </p>
          </div>
        </div>

        {/* Pillar Filter Tabs */}
        {models.length > 0 && (
          <div className="flex items-center gap-1 rounded-xl border border-zinc-800/80 bg-zinc-950/80 p-1">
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
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? 'bg-zinc-800 text-zinc-100 shadow-sm'
                      : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className="font-mono text-[10px] tabular-nums opacity-75">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Tag Slice & Search Row (Only When Enough Cards Exist) */}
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
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                      active
                        ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                        : 'border-zinc-800/90 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    <span>#{tag}</span>
                    <span className="font-mono text-[10px] opacity-65">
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
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="检索思维模型或关键词…"
                aria-label="检索思维模型"
                className="h-8 w-full rounded-xl border border-zinc-800 bg-zinc-950/85 pl-8 pr-7 text-xs text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/50 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="清空搜索"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-300"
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
              className="h-44 animate-pulse rounded-2xl border border-zinc-800/80 bg-zinc-900/50"
            />
          ))}
        </div>
      ) : models.length === 0 ? (
        /* Inspiring Empty Asset Vault State */
        <div className="surface-card flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 px-5 py-9 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-400">
            <BrainCircuit className="h-5 w-5" />
          </div>
          <h3 className="text-sm font-semibold text-zinc-200">
            你的思维模型陈列墙正等待第一枚硬核洞见
          </h3>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-500">
            在上方闪记箱打包金句发给 Gemini 深度拷问后，点击「阅读/推文结账」粘贴 JSON 入库，每一枚沉淀下来的心理学、经济学与投资学模型都会永久陈列在这里。
          </p>
          <button
            type="button"
            onClick={() => onOpenCheckout('thinking')}
            className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/12 px-4 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20"
          >
            <ReceiptText className="h-3.5 w-3.5" />
            <span>结账沉淀第一枚思维模型</span>
          </button>
        </div>
      ) : filteredModels.length === 0 ? (
        <div className="surface-card rounded-2xl border border-zinc-800/80 px-5 py-7 text-center">
          <p className="text-xs text-zinc-400">没有符合当前筛选条件的思维模型</p>
          <button
            type="button"
            onClick={() => {
              setPillarFilter('all');
              setSelectedTag(null);
              setSearchQuery('');
            }}
            className="mt-2.5 text-xs font-medium text-amber-400 hover:text-amber-300"
          >
            重置筛选条件
          </button>
        </div>
      ) : (
        /* 2-Col / 3-Col Masonry-Like Aligned Card Wall */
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
