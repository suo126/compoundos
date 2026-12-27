'use client';

import { useMemo, useState, type ReactNode } from 'react';
import {
  BookOpenCheck,
  Check,
  Copy,
  ExternalLink,
  FileText,
  HelpCircle,
  Loader2,
  ReceiptText,
  RotateCcw,
  Search,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { PitfallBadgeSvg } from '@/components/TactileIcons';
import { copyTextToClipboard, isValidHttpUrl } from '@/components/ui-meta';
import {
  PITFALL_PRESET_TAGS,
  type CodingKnowledgeCard,
  type TagCountItem,
} from './coding-utils';

interface PitfallMuseumProps {
  cards: CodingKnowledgeCard[];
  totalCardsCount: number;
  availableTags: TagCountItem[];
  searchQuery: string;
  selectedTag: string;
  loading: boolean;
  onSearchQueryChange: (value: string) => void;
  onSelectTag: (tag: string) => void;
  onOpenHistoryImport: () => void;
  onOpenCheckout: () => void;
  onToast: (msg: string) => void;
}

type PitfallTone = 'mango' | 'sky' | 'mint' | 'coral';

function getPitfallTone(tag: string): PitfallTone {
  const normalized = tag.trim().toLowerCase();
  if (!normalized || normalized === '全部') return 'mango';
  if (
    normalized.includes('sql') ||
    normalized.includes('rls') ||
    normalized.includes('db') ||
    normalized.includes('json') ||
    normalized.includes('supabase')
  ) {
    return 'mint';
  }
  if (
    normalized.includes('python') ||
    normalized.includes('async') ||
    normalized.includes('py')
  ) {
    return 'mango';
  }
  if (
    normalized.includes('n8n') ||
    normalized.includes('webhook') ||
    normalized.includes('报错') ||
    normalized.includes('排查') ||
    normalized.includes('bug') ||
    normalized.includes('error')
  ) {
    return 'coral';
  }
  return 'sky';
}

const TONE_DOT_CLASS: Record<PitfallTone, string> = {
  mango: 'bg-[#ffb627]',
  sky: 'bg-[#4da6ff]',
  mint: 'bg-[#2dd4a8]',
  coral: 'bg-[#ff5c5c]',
};

const TONE_ACTIVE_PILL_CLASS: Record<PitfallTone, string> = {
  mango:
    'border-[#ffe6a8]/45 border-b-[#8c5a06] bg-gradient-to-b from-[#ffc247] to-[#eea010] text-[#16120a]',
  sky: 'border-[#c4e5ff]/45 border-b-[#1c5ba1] bg-gradient-to-b from-[#62b3ff] to-[#3d94ee] text-[#081524]',
  mint: 'border-[#b9ffec]/45 border-b-[#12785d] bg-gradient-to-b from-[#39dfb4] to-[#24be95] text-[#091d17]',
  coral:
    'border-[#ffb2b4]/40 border-b-[#841b24] bg-gradient-to-b from-[#e2434c] to-[#c42c37] text-white',
};

const TONE_CHIP_CLASS: Record<PitfallTone, string> = {
  mango: 'border-[#ffb627]/30 bg-[#ffb627]/15 text-[#ffd170]',
  sky: 'border-[#4da6ff]/30 bg-[#4da6ff]/15 text-[#8ac6ff]',
  mint: 'border-[#2dd4a8]/30 bg-[#2dd4a8]/15 text-[#74edd0]',
  coral: 'border-[#ff5c5c]/32 bg-[#ff5c5c]/16 text-[#ff9494]',
};

function extractSnippetPreview(card: CodingKnowledgeCard): {
  text: string;
  isCode: boolean;
} {
  const fullNotes = typeof card.full_notes === 'string' ? card.full_notes : '';
  const fenceMatch = fullNotes.match(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/);
  if (fenceMatch && fenceMatch[1]) {
    const firstNonEmpty = fenceMatch[1]
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.length > 0 && !line.startsWith('#') && !line.startsWith('//'));
    if (firstNonEmpty) {
      return { text: firstNonEmpty, isCode: true };
    }
  }
  const takeaways = Array.isArray(card.takeaways) ? card.takeaways : [];
  const takeaway = takeaways.find((t) => typeof t === 'string' && t.trim().length > 0);
  if (takeaway) {
    return { text: takeaway.trim(), isCode: false };
  }
  return {
    text: card.action_scenario || card.loot_summary || card.title || '',
    isCode: false,
  };
}

/**
 * 安全的轻量 Markdown 代码/复盘渲染器（零 dangerouslySetInnerHTML，防横向溢出）。
 */
function renderFormattedNotes(markdown: string | null | undefined): ReactNode[] {
  const normalized = (typeof markdown === 'string' ? markdown : '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!normalized) return [];

  const blocks: ReactNode[] = [];
  const fenceRegex = /```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g;
  let lastIndex = 0;
  let blockKey = 0;

  const pushTextChunk = (chunk: string) => {
    const lines = chunk.split('\n');
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      blockKey += 1;

      if (line.startsWith('### ')) {
        blocks.push(
          <h4
            key={`h3-${blockKey}`}
            className="mt-3 text-xs font-bold text-[#f7f8fc]"
          >
            {renderInlineCode(line.slice(4))}
          </h4>,
        );
      } else if (line.startsWith('## ') || line.startsWith('# ')) {
        blocks.push(
          <h3
            key={`h2-${blockKey}`}
            className="mt-3.5 text-sm font-bold text-[#f7f8fc]"
          >
            {renderInlineCode(line.replace(/^#+\s+/, ''))}
          </h3>,
        );
      } else if (/^[-*•]\s+/.test(line)) {
        blocks.push(
          <div
            key={`li-${blockKey}`}
            className="flex items-start gap-2 text-xs leading-relaxed text-[#c4cbe0]"
          >
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#2dd4a8]" />
            <span className="min-w-0 flex-1 break-words">
              {renderInlineCode(line.replace(/^[-*•]\s+/, ''))}
            </span>
          </div>,
        );
      } else {
        blocks.push(
          <p
            key={`p-${blockKey}`}
            className="break-words text-xs leading-relaxed text-[#c4cbe0]"
          >
            {renderInlineCode(line)}
          </p>,
        );
      }
    }
  };

  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(normalized)) !== null) {
    if (match.index > lastIndex) {
      pushTextChunk(normalized.slice(lastIndex, match.index));
    }
    blockKey += 1;
    const lang = match[1]?.trim() || 'code';
    const codeContent = (match[2] ?? '').replace(/\n$/, '');
    blocks.push(
      <div
        key={`code-${blockKey}`}
        className="tactile-well my-2.5 max-w-full overflow-hidden rounded-xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.07] bg-white/[0.03] px-3 py-1 font-mono text-[10px] font-semibold text-[#98a2be]">
          <span>{lang}</span>
        </div>
        <pre className="max-w-full overflow-x-auto p-3 font-mono text-[11px] leading-relaxed text-[#e6ebf8]">
          <code>{codeContent}</code>
        </pre>
      </div>,
    );
    lastIndex = fenceRegex.lastIndex;
  }

  if (lastIndex < normalized.length) {
    pushTextChunk(normalized.slice(lastIndex));
  }

  return blocks;
}

function renderInlineCode(text: string): ReactNode[] {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          className="mx-0.5 rounded bg-[#ffb627]/15 px-1.5 py-0.5 font-mono text-[11px] text-[#ffd88a]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function PitfallMuseum({
  cards,
  totalCardsCount,
  availableTags,
  searchQuery,
  selectedTag,
  loading,
  onSearchQueryChange,
  onSelectTag,
  onOpenCheckout,
  onToast,
}: PitfallMuseumProps) {
  const [activeCard, setActiveCard] = useState<CodingKnowledgeCard | null>(null);
  const [copiedCardId, setCopiedCardId] = useState<string | null>(null);
  const [copiedNotes, setCopiedNotes] = useState(false);

  const tagPills = useMemo(() => {
    const presetSet = new Set(PITFALL_PRESET_TAGS.map((t) => t.toLowerCase()));
    const dynamicExtras = availableTags
      .filter((item) => !presetSet.has(item.tag.toLowerCase()))
      .slice(0, 10);

    return {
      presets: PITFALL_PRESET_TAGS,
      extras: dynamicExtras,
    };
  }, [availableTags]);

  const hasActiveFilter =
    Boolean(searchQuery.trim()) || (selectedTag !== '' && selectedTag !== '全部');

  async function handleQuickCopyCard(
    card: CodingKnowledgeCard,
    snippet: string,
  ) {
    const payload = snippet.trim() || card.loot_summary;
    const ok = await copyTextToClipboard(payload);
    if (ok) {
      setCopiedCardId(card.id);
      onToast(`已复制「${card.title}」排雷要点`);
      window.setTimeout(() => {
        setCopiedCardId((prev) => (prev === card.id ? null : prev));
      }, 1600);
    }
  }

  async function handleCopyCardNotes(card: CodingKnowledgeCard) {
    const takeaways = Array.isArray(card.takeaways) ? card.takeaways : [];
    const tags = Array.isArray(card.tags) ? card.tags : [];
    const fullNotes = typeof card.full_notes === 'string' ? card.full_notes : '';
    const text = [
      `# ${card.title}`,
      `日期：${card.log_date}`,
      `标签：${tags.join(', ')}`,
      '',
      '## 核心收获',
      ...takeaways.map((t, idx) => `${idx + 1}. ${t}`),
      '',
      card.action_scenario ? `## 实战迁移场景\n${card.action_scenario}\n` : '',
      fullNotes ? `## 完整复盘\n${fullNotes}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedNotes(true);
      onToast('已复制该知识卡片完整复盘');
      window.setTimeout(() => setCopiedNotes(false), 1800);
    }
  }

  return (
    <section className="min-w-0 space-y-3.5 pt-2">
      {/* Gallery Header + Tactile Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <h2 className="text-[15px] font-extrabold tracking-tight text-[#f7f8fc]">
            代码踩坑图鉴
          </h2>
          {totalCardsCount > 0 && (
            <span className="rounded-full border border-white/[0.1] bg-[#252a3d] px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#c4cbe0]">
              {hasActiveFilter
                ? `${cards.length} / ${totalCardsCount}`
                : `${totalCardsCount} 张图鉴`}
            </span>
          )}
        </div>

        {(totalCardsCount > 0 || hasActiveFilter) && (
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#98a2be]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="搜索报错关键词、排雷结论、Python..."
              aria-label="搜索代码踩坑图鉴"
              className="input-obsidian h-10 w-full rounded-full pl-9 pr-9 text-xs sm:h-9"
            />
            <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
              {loading && (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#ffb627]" />
              )}
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchQueryChange('')}
                  title="清空搜索"
                  aria-label="清空搜索"
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-[#98a2be] hover:bg-white/[0.08] hover:text-[#f7f8fc] sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Colorful Flex-Wrap Tactile Filter Pills */}
      {(totalCardsCount > 0 || hasActiveFilter) && (
        <div
          role="tablist"
          aria-label="高频标签筛选"
          className="flex flex-wrap items-center gap-2"
        >
          {tagPills.presets.map((tag) => {
            const active =
              (tag === '全部' && (!selectedTag || selectedTag === '全部')) ||
              selectedTag === tag;
            const tone = getPitfallTone(tag);
            return (
              <button
                key={tag}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectTag(tag === '全部' ? '' : tag)}
                className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full border border-b-[2.5px] px-3 text-xs font-bold transition active:translate-y-[1.5px] sm:min-h-0 sm:h-8 ${
                  active
                    ? TONE_ACTIVE_PILL_CLASS[tone]
                    : 'border-white/[0.1] border-b-black/45 bg-[#212536] text-[#aeb6cc] hover:bg-[#282d42] hover:text-[#f7f8fc]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    active ? 'bg-current opacity-75' : TONE_DOT_CLASS[tone]
                  }`}
                />
                <span>{tag}</span>
              </button>
            );
          })}

          {tagPills.extras.map(({ tag, count }) => {
            const active = selectedTag === tag;
            const tone = getPitfallTone(tag);
            return (
              <button
                key={tag}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectTag(active ? '' : tag)}
                className={`inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-full border border-b-[2.5px] px-3 text-xs font-bold transition active:translate-y-[1.5px] sm:min-h-0 sm:h-8 ${
                  active
                    ? TONE_ACTIVE_PILL_CLASS[tone]
                    : 'border-white/[0.1] border-b-black/45 bg-[#212536] text-[#aeb6cc] hover:bg-[#282d42] hover:text-[#f7f8fc]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${
                    active ? 'bg-current opacity-75' : TONE_DOT_CLASS[tone]
                  }`}
                />
                <span>{tag}</span>
                <span className="font-mono text-[10px] tabular-nums opacity-75">
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Cards Grid or Empty States */}
      {loading && cards.length === 0 && totalCardsCount === 0 ? (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {[0, 1].map((i) => (
            <div
              key={i}
              className="tactile-card h-44 animate-pulse rounded-2xl p-4"
            />
          ))}
        </div>
      ) : cards.length === 0 ? (
        hasActiveFilter ? (
          <div className="tactile-card flex flex-col items-start justify-between gap-3 rounded-2xl px-4 py-4 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <p className="text-sm font-bold text-[#f7f8fc]">
                没有找到匹配的排雷图鉴
              </p>
              <p className="mt-0.5 text-xs text-[#aeb6cc]">
                试试换一个关键词，或重置筛选查看全部沉淀。
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onSearchQueryChange('');
                onSelectTag('');
              }}
              className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center gap-1.5 px-3.5 text-xs sm:min-h-0 sm:h-9"
            >
              <RotateCcw className="h-3.5 w-3.5 text-[#ffb627]" />
              <span>重置筛选</span>
            </button>
          </div>
        ) : (
          <div className="tactile-card flex flex-col gap-3 rounded-2xl px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <PitfallBadgeSvg tag="Next.js" className="h-10 w-10" />
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#f7f8fc]">
                  尚无排雷图鉴卡片
                </p>
                <p className="mt-0.5 text-xs text-[#aeb6cc]">
                  完成编程复盘粘贴 JSON 入库后，此处将自动收集为可秒查的排雷图鉴。
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onOpenCheckout}
              className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3.5 text-xs sm:min-h-0 sm:h-9"
            >
              <ReceiptText className="h-3.5 w-3.5 text-[#ffb627]" />
              <span>粘贴结账入库</span>
            </button>
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {cards.map((card) => {
            const primaryTag = card.tags[0] ?? '编程';
            const tone = getPitfallTone(primaryTag);
            const snippet = extractSnippetPreview(card);
            const isCopied = copiedCardId === card.id;

            return (
              <article
                key={card.id}
                role="button"
                tabIndex={0}
                onClick={() => setActiveCard(card)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveCard(card);
                  }
                }}
                className="tactile-card group flex min-w-0 cursor-pointer flex-col gap-3 rounded-2xl p-4 transition-colors hover:border-white/[0.16]"
              >
                {/* Top Row: Collectible SVG Badge + Title + Tag Pill */}
                <div className="flex min-w-0 items-start gap-3">
                  <PitfallBadgeSvg tag={primaryTag} className="h-9 w-9" />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="line-clamp-2 min-w-0 flex-1 break-words text-[13.5px] font-extrabold leading-snug text-[#f7f8fc] group-hover:text-white">
                        {card.title}
                      </h3>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${TONE_CHIP_CLASS[tone]}`}
                      >
                        {primaryTag}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#98a2be]">
                      <span className="font-mono tabular-nums">{card.log_date}</span>
                      <span>·</span>
                      <span>
                        {card.imported_from === 'historical_coding'
                          ? '历史补录'
                          : card.source_type === 'milestone'
                            ? '路线图笔记'
                            : '结账沉淀'}
                      </span>
                      {card.xp_earned > 0 && (
                        <span className="font-mono font-bold tabular-nums text-[#ffb627]">
                          +{card.xp_earned} XP
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Crisp Mint 排雷结论 Highlight Capsule */}
                <div className="flex items-start gap-2 rounded-xl border border-[#2dd4a8]/28 bg-[#2dd4a8]/[0.08] px-3 py-2.5">
                  <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md bg-[#2dd4a8]/18 px-1.5 py-0.5 text-[10.5px] font-extrabold text-[#74edd0]">
                    <Check className="h-3 w-3 stroke-[2.8]" />
                    <span>排雷结论</span>
                  </span>
                  <p className="line-clamp-2 min-w-0 flex-1 break-words text-xs leading-relaxed text-[#e6ebf8]">
                    {card.loot_summary}
                  </p>
                </div>

                {/* Mono Code / Takeaway Strip + One-Click Copy Button */}
                <div
                  className="mt-auto flex items-center justify-between gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <code
                    title={snippet.text}
                    className="tactile-well min-w-0 flex-1 truncate rounded-lg px-2.5 py-2 font-mono text-[11px] text-[#cbd5f0]"
                  >
                    {snippet.text}
                  </code>

                  <button
                    type="button"
                    onClick={() => void handleQuickCopyCard(card, snippet.text)}
                    className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 px-3 text-[11.5px] sm:min-h-0 sm:h-8 sm:px-2.5 ${
                      isCopied ? 'btn-mint' : 'btn-secondary'
                    }`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 stroke-[2.6]" />
                        <span>已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[#aeb6cc]" />
                        <span>{snippet.isCode ? '复制代码' : '复制要点'}</span>
                      </>
                    )}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Card Detail Modal */}
      {activeCard && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`知识卡片详情：${activeCard.title}`}
          className="fixed inset-0 z-50 flex items-end justify-center bg-[#090b12]/82 p-0 sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveCard(null);
          }}
        >
          <div className="surface-elevated flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl">
            {/* Modal Header */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <PitfallBadgeSvg
                  tag={activeCard.tags[0] ?? '编程'}
                  className="mt-0.5 h-10 w-10"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[11px] tabular-nums text-[#98a2be]">
                      {activeCard.log_date}
                    </span>
                    {activeCard.xp_earned > 0 && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-[#ffb627]/15 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-[#ffd170]">
                        <Sparkles className="h-3 w-3" />+{activeCard.xp_earned} XP
                      </span>
                    )}
                    {activeCard.tags.map((tag) => {
                      const tone = getPitfallTone(tag);
                      return (
                        <span
                          key={tag}
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${TONE_CHIP_CLASS[tone]}`}
                        >
                          #{tag}
                        </span>
                      );
                    })}
                  </div>
                  <h3 className="mt-1.5 break-words text-base font-extrabold leading-snug text-[#f7f8fc]">
                    {activeCard.title}
                  </h3>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setActiveCard(null)}
                aria-label="关闭详情"
                className="btn-secondary flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl sm:min-h-0 sm:min-w-0 sm:h-8 sm:w-8"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 pb-safe">
              {/* External Links */}
              {(activeCard.notion_url || activeCard.doc_ref) && (
                <div className="flex flex-wrap items-center gap-2">
                  {activeCard.notion_url &&
                    isValidHttpUrl(activeCard.notion_url) && (
                      <a
                        href={activeCard.notion_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-8"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-[#4da6ff]" />
                        <span>在 Notion 查看卡片</span>
                      </a>
                    )}
                  {activeCard.doc_ref && isValidHttpUrl(activeCard.doc_ref) && (
                    <a
                      href={activeCard.doc_ref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-secondary inline-flex min-h-[40px] items-center gap-1.5 px-3 text-xs sm:min-h-0 sm:h-8"
                    >
                      <FileText className="h-3.5 w-3.5 text-[#2dd4a8]" />
                      <span>打开 Google Docs 冷存档</span>
                    </a>
                  )}
                </div>
              )}

              {/* Mint 排雷结论 Highlight */}
              <div className="rounded-xl border border-[#2dd4a8]/30 bg-[#2dd4a8]/[0.09] p-3.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#74edd0]">
                  <Check className="h-3.5 w-3.5 stroke-[2.8]" />
                  <span>排雷核心结论</span>
                </p>
                <p className="mt-1.5 break-words text-xs leading-relaxed text-[#f7f8fc]">
                  {activeCard.loot_summary}
                </p>
              </div>

              {/* Takeaways */}
              {activeCard.takeaways.length > 0 && (
                <div className="tactile-well rounded-xl p-3.5">
                  <h4 className="flex items-center gap-1.5 text-xs font-bold text-[#f7f8fc]">
                    <BookOpenCheck className="h-3.5 w-3.5 text-[#ffb627]" />
                    <span>核心收获（{activeCard.takeaways.length} 条）</span>
                  </h4>
                  <ol className="mt-2 space-y-1.5">
                    {activeCard.takeaways.map((item, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 text-xs leading-relaxed text-[#dce1ec]"
                      >
                        <span className="mt-0.5 font-mono text-[11px] font-bold tabular-nums text-[#ffb627]">
                          {idx + 1}.
                        </span>
                        <span className="min-w-0 flex-1 break-words">{item}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {/* Action Scenario */}
              {activeCard.action_scenario && (
                <div className="tactile-well rounded-xl p-3.5">
                  <h4 className="flex items-center gap-1.5 text-xs font-bold text-[#f7f8fc]">
                    <Target className="h-3.5 w-3.5 text-[#4da6ff]" />
                    <span>实战迁移场景</span>
                  </h4>
                  <p className="mt-1.5 break-words text-xs leading-relaxed text-[#c4cbe0]">
                    {activeCard.action_scenario}
                  </p>
                </div>
              )}

              {/* Review Question */}
              {activeCard.review_question && (
                <div className="tactile-well rounded-xl p-3.5">
                  <h4 className="flex items-center gap-1.5 text-xs font-bold text-[#f7f8fc]">
                    <HelpCircle className="h-3.5 w-3.5 text-[#ffb627]" />
                    <span>主动回忆自测题</span>
                  </h4>
                  <p className="mt-1.5 break-words text-xs leading-relaxed text-[#e6ebf8]">
                    {activeCard.review_question}
                  </p>
                </div>
              )}

              {/* Full Notes & Code Takeaways */}
              <div className="tactile-well min-w-0 rounded-xl p-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-[#f7f8fc]">
                    完整复盘与代码要点
                  </h4>
                  <button
                    type="button"
                    onClick={() => void handleCopyCardNotes(activeCard)}
                    className={`inline-flex min-h-[40px] items-center gap-1 px-3 text-[11px] sm:min-h-0 sm:h-7 sm:px-2.5 ${
                      copiedNotes ? 'btn-mint' : 'btn-secondary'
                    }`}
                  >
                    {copiedNotes ? (
                      <>
                        <Check className="h-3 w-3 stroke-[2.8]" />
                        <span>已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3 text-[#aeb6cc]" />
                        <span>复制全文</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="min-w-0 space-y-2">
                  {renderFormattedNotes(activeCard.full_notes)}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
