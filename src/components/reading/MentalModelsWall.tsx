'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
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
// Custom Small Geometric SVG Glyphs for Mental Model Cards
// ============================================================================

const MODEL_TAG_STYLES = [
  'border-[#ffb627]/30 bg-[#ffb627]/12 text-[#ffd275]',
  'border-[#a78bfa]/30 bg-[#a78bfa]/14 text-[#cbb8ff]',
  'border-[#4da6ff]/30 bg-[#4da6ff]/12 text-[#8ec8ff]',
] as const;

function hashString(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i += 1) {
    h = (h * 31 + input.charCodeAt(i)) >>> 0;
  }
  return h;
}

function MentalModelGlyphSvg({
  seed,
  pillar,
}: {
  seed: string;
  pillar: 'reading' | 'thinking';
}) {
  const variant = hashString(`${pillar}:${seed}`) % 4;

  if (variant === 0) {
    // Violet / Mango Faceted Prism (First Principles)
    return (
      <span
        className="inline-grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border border-[#a78bfa]/32 border-b-[2px] border-b-[#2c1f59] bg-gradient-to-b from-[#2b244b] to-[#1d1936] shadow-[inset_0_1px_0_rgba(220,206,255,0.2)]"
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none">
          <polygon
            points="12,3 20.5,18.5 3.5,18.5"
            fill="#a78bfa"
            fillOpacity="0.24"
            stroke="#c4b2ff"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M12 3V18.5M7.8 12.2L16.2 12.2"
            stroke="#ffb627"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }

  if (variant === 1) {
    // Mango / Sky Interlocking Lens (Cross-Disciplinary Synthesis)
    return (
      <span
        className="inline-grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border border-[#ffb627]/32 border-b-[2px] border-b-[#543705] bg-gradient-to-b from-[#3d2d14] to-[#281e0e] shadow-[inset_0_1px_0_rgba(255,228,165,0.2)]"
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none">
          <circle
            cx="9.5"
            cy="12"
            r="5.5"
            fill="#ffb627"
            fillOpacity="0.26"
            stroke="#ffc857"
            strokeWidth="1.6"
          />
          <circle
            cx="14.5"
            cy="12"
            r="5.5"
            fill="#4da6ff"
            fillOpacity="0.2"
            stroke="#7ec0ff"
            strokeWidth="1.6"
          />
        </svg>
      </span>
    );
  }

  if (variant === 2) {
    // Sky / Mint Feedback Orbit (Compounding Loops)
    return (
      <span
        className="inline-grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border border-[#4da6ff]/32 border-b-[2px] border-b-[#143157] bg-gradient-to-b from-[#1d304d] to-[#142238] shadow-[inset_0_1px_0_rgba(182,222,255,0.2)]"
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none">
          <circle
            cx="12"
            cy="12"
            r="7"
            stroke="#62b3ff"
            strokeWidth="1.5"
            strokeDasharray="3.2 2.4"
          />
          <circle cx="12" cy="12" r="2.6" fill="#2dd4a8" />
          <circle cx="17.2" cy="7.2" r="1.7" fill="#ffb627" />
        </svg>
      </span>
    );
  }

  // Coral / Mango Fulcrum Balance (Asymmetric Leverage)
  return (
    <span
      className="inline-grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border border-[#ff5c5c]/32 border-b-[2px] border-b-[#59151d] bg-gradient-to-b from-[#3f1c23] to-[#291319] shadow-[inset_0_1px_0_rgba(255,192,196,0.2)]"
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none">
        <path
          d="M4.5 13.5L19.5 8.5"
          stroke="#ffd275"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <polygon
          points="12,11.5 15.8,19 8.2,19"
          fill="#ff5c5c"
          fillOpacity="0.34"
          stroke="#ff8585"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <circle cx="18.2" cy="8.9" r="2.1" fill="#ffb627" />
      </svg>
    </span>
  );
}

// ============================================================================
// Single Tactile Mental Model Card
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
      className={`tactile-card group flex flex-col rounded-2xl transition ${
        expanded
          ? 'border-[#ffb627]/45 ring-1 ring-[#ffb627]/18'
          : 'hover:border-white/[0.16]'
      }`}
    >
      {/* Clickable Summary Face */}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className="w-full p-4 text-left focus:outline-none sm:p-5"
      >
        {/* Top Row: Geometric Glyph + Source Attribution + Date */}
        <div className="mb-3 flex items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <MentalModelGlyphSvg seed={card.id || card.title} pillar={card.pillar} />
            <div className="min-w-0">
              <span
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                  isThinking
                    ? 'border-[#a78bfa]/35 bg-[#a78bfa]/14 text-[#cbb8ff]'
                    : 'border-[#ffb627]/35 bg-[#ffb627]/14 text-[#ffd275]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isThinking ? 'bg-[#a78bfa]' : 'bg-[#ffb627]'
                  }`}
                  aria-hidden="true"
                />
                <span>{isThinking ? '思维 / 推文' : '书籍深读'}</span>
              </span>
            </div>
          </div>

          <span className="shrink-0 font-mono text-[11px] tabular-nums text-[#98a2be]">
            {card.log_date}
          </span>
        </div>

        {/* Title */}
        <h3 className="text-[15px] font-bold leading-snug tracking-tight text-[#f7f8fc] sm:text-base">
          {card.title}
        </h3>

        {/* Non-Redundant Core Mechanism / Quote Body */}
        {cleanEssence && (
          <p
            className={`mt-2 text-xs leading-relaxed text-[#c4cbe0] sm:text-[13px] ${
              expanded ? '' : 'line-clamp-3'
            }`}
          >
            {cleanEssence}
          </p>
        )}

        {/* Mango / Violet / Sky Tags */}
        {card.tags.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {card.tags.slice(0, expanded ? 6 : 4).map((tag, idx) => (
              <span
                key={tag}
                className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                  MODEL_TAG_STYLES[idx % MODEL_TAG_STYLES.length]
                }`}
              >
                #{tag}
              </span>
            ))}
          </div>
        )}

        {/* Expand Hint Footer */}
        <div className="mt-3.5 flex items-center justify-between border-t border-white/[0.08] pt-2.5 text-xs">
          <span className="font-medium text-[#98a2be] transition group-hover:text-[#f7f8fc]">
            {expanded
              ? '收起详情'
              : `展开 ${Math.max(1, card.takeaways.length)} 条核心结论与反例边界`}
          </span>
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-[#ffb627]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[#98a2be] transition group-hover:text-[#f7f8fc]" />
          )}
        </div>
      </button>

      {/* Expanded Rich Knowledge Body */}
      {expanded && (
        <div className="space-y-3 border-t border-white/[0.08] px-4 pb-4 pt-3.5 sm:px-5 sm:pb-5">
          {card.takeaways.length > 0 && (
            <div className="tactile-well rounded-xl p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-bold text-[#f7f8fc]">
                  核心结论（{card.takeaways.length} 条）
                </span>
              </div>
              <ul className="space-y-2">
                {card.takeaways.map((point, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2 text-xs leading-relaxed text-[#f7f8fc] sm:text-[13px]"
                  >
                    <span className="mt-0.5 font-mono text-[11px] font-bold tabular-nums text-[#ffb627]">
                      {idx + 1}.
                    </span>
                    <span className="break-words">{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {card.counterexample && (
            <div className="tactile-well rounded-xl border-[#ff5c5c]/25 p-3">
              <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#ff9b9b]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#ff5c5c]" />
                <span>反例与失效边界</span>
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#c4cbe0]">
                {card.counterexample}
              </p>
            </div>
          )}

          {card.action_scenario && (
            <div className="tactile-well rounded-xl border-[#4da6ff]/25 p-3">
              <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#8ec8ff]">
                <Target className="h-3.5 w-3.5 shrink-0 text-[#4da6ff]" />
                <span>反例检验 / 迁移应用场景</span>
              </div>
              <p className="whitespace-pre-wrap text-xs leading-relaxed text-[#c4cbe0]">
                {card.action_scenario}
              </p>
            </div>
          )}

          {card.review_question && (
            <div className="tactile-well rounded-xl border-[#a78bfa]/25 p-3">
              <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[#cbb8ff]">
                <HelpCircle className="h-3.5 w-3.5 shrink-0 text-[#a78bfa]" />
                <span>主动回忆自测题</span>
              </div>
              <p className="text-xs leading-relaxed text-[#f7f8fc]">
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
                    className="btn-tertiary inline-flex min-h-[40px] items-center gap-1.5 px-2 text-xs sm:min-h-0 sm:h-7"
                  >
                    <FileText className="h-3.5 w-3.5 text-[#98a2be]" />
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
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[#ffd275] transition hover:bg-[#ffb627]/12 hover:text-[#ffe19e] sm:min-h-0 sm:h-7"
                  >
                    <span>Notion 原卡</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {showFullNotes && card.full_notes && (
                <div className="tactile-well max-h-60 overflow-y-auto whitespace-pre-wrap break-words rounded-xl p-3 font-mono text-[11px] leading-relaxed text-[#c4cbe0]">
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
              <Layers className="h-4 w-4 shrink-0 text-[#a78bfa]" />
              <h2 className="text-[15px] font-bold tracking-tight text-[#f7f8fc]">
                思维模型陈列墙
              </h2>
              {distilledModels.length > 0 && (
                <span className="rounded-md border border-[#ffb627]/30 bg-[#ffb627]/14 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#ffd275]">
                  已沉淀 {distilledModels.length} 枚
                </span>
              )}
            </div>
            {distilledModels.length > 0 && (
              <p className="mt-0.5 text-xs text-[#98a2be]">
                从书籍与推文中提纯的核心洞见 · 点击卡片展开完整结论与反例边界
              </p>
            )}
          </div>

          {/* Pillar Filter Tabs */}
          {showPillarFilters && (
            <div className="tactile-well flex items-center gap-1 rounded-xl p-1">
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
                    className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-3 text-xs font-semibold transition sm:min-h-0 sm:h-7 sm:px-2.5 ${
                      active
                        ? 'bg-[#252a3d] text-[#f7f8fc] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
                        : 'text-[#98a2be] hover:text-[#f7f8fc]'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className="font-mono text-[11px] tabular-nums opacity-80">
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Tag Slice & Search Row */}
        {(showTagFilters || showSearch) && (
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {showTagFilters ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {topTags.map(({ tag, count }, idx) => {
                  const active = selectedTag === tag;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setSelectedTag(active ? null : tag)}
                      className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition sm:min-h-0 sm:h-7 ${
                        active
                          ? MODEL_TAG_STYLES[idx % MODEL_TAG_STYLES.length]
                          : 'border-white/[0.09] bg-[#1d202e] text-[#98a2be] hover:border-white/[0.18] hover:text-[#f7f8fc]'
                      }`}
                    >
                      <span>#{tag}</span>
                      <span className="font-mono text-[10px] tabular-nums opacity-80">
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
              <div className="relative w-full sm:w-60">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#98a2be]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="检索思维模型或关键词…"
                  aria-label="检索思维模型"
                  className="input-obsidian h-10 w-full rounded-xl pl-8 pr-10 text-xs sm:h-8 sm:pr-7"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    title="清空搜索"
                    aria-label="清空搜索"
                    className="absolute right-0 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center text-[#98a2be] hover:text-[#f7f8fc] sm:right-1 sm:h-7 sm:w-7"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Loading Skeleton */}
        {loading ? (
          <div className="h-24 animate-pulse rounded-2xl bg-white/[0.04]" />
        ) : distilledModels.length === 0 ? (
          <div className="tactile-card flex flex-col gap-3.5 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
            <div className="flex min-w-0 items-center gap-3">
              <MentalModelGlyphSvg seed="empty-prism" pillar="thinking" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#f7f8fc] sm:text-sm">
                  思维模型陈列墙正等待第一枚硬核洞见
                </p>
                <p className="mt-0.5 text-xs text-[#98a2be]">
                  在上方闪记箱打包金句发给 Gemini 深度拷问后，点击右侧粘贴 JSON 永久入库。
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenCheckout('thinking')}
              className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3.5 text-xs sm:min-h-0 sm:h-9"
            >
              <Layers className="h-3.5 w-3.5 text-[#a78bfa]" />
              <span>沉淀思维模型</span>
            </button>
          </div>
        ) : filteredModels.length === 0 ? (
          <div className="tactile-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3.5">
            <p className="text-xs text-[#c4cbe0]">没有符合当前筛选条件的思维模型</p>
            <button
              type="button"
              onClick={() => {
                setPillarFilter('all');
                setSelectedTag(null);
                setSearchQuery('');
              }}
              className="btn-secondary min-h-[40px] px-3 text-xs text-[#ffd275] sm:min-h-0 sm:h-8"
            >
              重置筛选
            </button>
          </div>
        ) : (
          /* Tactile 2-Column Masonry-Feel Model Cards */
          <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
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

      {/* Cleanly Separated Compact Reading Log Entries (Zero Eyebrow, Zero Duplication) */}
      {quickReadingLogs.length > 0 && (
        <section aria-label="近期阅读快记" className="space-y-2.5 pt-2">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold tracking-tight text-[#f7f8fc]">
                近期阅读快记
              </h3>
              <span className="font-mono text-xs tabular-nums text-[#98a2be]">
                {quickReadingLogs.length} 条
              </span>
            </div>

            {quickReadingLogs.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAllQuickLogs((v) => !v)}
                className="btn-tertiary min-h-[40px] px-2.5 text-xs sm:min-h-0 sm:h-7"
              >
                {showAllQuickLogs ? '收起' : `查看全部 ${quickReadingLogs.length} 条`}
              </button>
            )}
          </div>

          <ul className="tactile-card divide-y divide-white/[0.07] rounded-2xl px-4">
            {visibleQuickLogs.map((entry) => {
              const extraNote = getNonRedundantEssence(entry.title, entry.essence);
              return (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-[#f7f8fc]">
                      {entry.title}
                    </span>
                    {extraNote && (
                      <span className="ml-2 text-[#98a2be]">{extraNote}</span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums">
                    <span className="text-[#98a2be]">{entry.log_date}</span>
                    {entry.xp_earned > 0 && (
                      <span className="rounded-md bg-[#ffb627]/14 px-1.5 py-0.5 font-semibold text-[#ffd275]">
                        +{entry.xp_earned} XP
                      </span>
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
