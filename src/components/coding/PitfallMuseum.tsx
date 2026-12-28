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
import { ModalShell } from '@/components/ModalShell';
import { PitfallBadgeSvg } from '@/components/TactileIcons';
import { V12EmptyStateCard } from '@/components/page-chrome/PastelBentoGrid';
import { V12_ASSETS } from '@/lib/page-registry';
import { copyTextToClipboard, isValidHttpUrl } from '@/lib/ui-meta';
import type { ToastTone } from '@/types/compound';
import {
  PITFALL_PRESET_TAGS,
  type CodingKnowledgeCard,
  type TagCountItem,
} from '@/lib/coding-utils';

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
  onToast: (msg: string, xp?: number, tone?: ToastTone) => void;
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
  mango: 'bg-amber-accent',
  sky: 'bg-sky-accent',
  mint: 'bg-mint-accent',
  coral: 'bg-coral-accent',
};

const TONE_ACTIVE_PILL_CLASS: Record<PitfallTone, string> = {
  mango:
    'border-[#ffe6a8]/45 dark:border-b-[#8c5a06] bg-gradient-to-b from-[#ffc247] to-[#eea010] text-[var(--ink-dark)]',
  sky: 'border-[#c4e5ff]/45 dark:border-b-[#1c5ba1] bg-gradient-to-b from-sky-accent to-[var(--sky-deep)] text-[var(--ink-dark)]',
  mint: 'border-[#b9ffec]/45 dark:border-b-[#12785d] bg-gradient-to-b from-[#39dfb4] to-[#24be95] text-[var(--ink-dark)]',
  coral:
    'border-[#E07A5F]/45 dark:border-b-[#7A2F1D] bg-[#C4573B] dark:bg-gradient-to-b dark:from-[#C4573B] dark:to-[#AD472E] text-white',
};

const TONE_CHIP_CLASS: Record<PitfallTone, string> = {
  mango: 'border-amber-accent/30 bg-amber-accent/15 text-amber-ink',
  sky: 'border-sky-accent/30 bg-sky-accent/15 text-sky-ink',
  mint: 'border-mint-accent/30 bg-mint-accent/15 text-mint-ink',
  coral: 'border-coral-accent/32 bg-coral-accent/16 text-coral-ink',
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
            className="mt-3 text-xs font-bold text-ink"
          >
            {renderInlineCode(line.slice(4))}
          </h4>,
        );
      } else if (line.startsWith('## ') || line.startsWith('# ')) {
        blocks.push(
          <h3
            key={`h2-${blockKey}`}
            className="mt-3.5 text-sm font-bold text-ink"
          >
            {renderInlineCode(line.replace(/^#+\s+/, ''))}
          </h3>,
        );
      } else if (/^[-*•]\s+/.test(line)) {
        blocks.push(
          <div
            key={`li-${blockKey}`}
            className="flex items-start gap-2 text-xs leading-relaxed text-ink-2"
          >
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-mint-accent" />
            <span className="min-w-0 flex-1 break-words">
              {renderInlineCode(line.replace(/^[-*•]\s+/, ''))}
            </span>
          </div>,
        );
      } else {
        blocks.push(
          <p
            key={`p-${blockKey}`}
            className="break-words text-xs leading-relaxed text-ink-2"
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
        <div className="flex items-center justify-between border-b border-hairline bg-[var(--surface-tint-soft)] px-3 py-1 font-mono text-[10px] font-semibold text-ink-muted">
          <span>{lang}</span>
        </div>
        <pre className="max-w-full overflow-x-auto p-3 font-mono text-[11px] leading-relaxed text-ink">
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
          className="mx-0.5 rounded bg-amber-accent/15 px-1.5 py-0.5 font-mono text-[11px] text-amber-ink"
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
  onOpenHistoryImport,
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
          <h2 className="text-[15px] font-extrabold tracking-tight text-ink">
            代码踩坑图鉴
          </h2>
          {totalCardsCount > 0 && (
            <span className="rounded-full border border-hairline bg-surface-raised px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums text-ink-2">
              {hasActiveFilter
                ? `${cards.length} / ${totalCardsCount}`
                : `${totalCardsCount} 张图鉴`}
            </span>
          )}
        </div>

        {(totalCardsCount > 0 || hasActiveFilter) && (
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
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
                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-ink" />
              )}
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchQueryChange('')}
                  title="清空搜索"
                  aria-label="清空搜索"
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full text-ink-muted hover:bg-[var(--surface-tint-hover)] hover:text-ink sm:min-h-0 sm:min-w-0 sm:h-7 sm:w-7"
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
                    : 'border-hairline dark:border-b-black/45 bg-surface-raised text-ink-2 hover:bg-surface-hover hover:text-ink'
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
                    : 'border-hairline dark:border-b-black/45 bg-surface-raised text-ink-2 hover:bg-surface-hover hover:text-ink'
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
              <p className="text-sm font-bold text-ink">
                没有找到匹配的排雷图鉴
              </p>
              <p className="mt-0.5 text-xs text-ink-2">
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
              <RotateCcw className="h-3.5 w-3.5 text-amber-ink" />
              <span>重置筛选</span>
            </button>
          </div>
        ) : (
          <V12EmptyStateCard
            iconSrc={V12_ASSETS.iconPitfallShield}
            tone="sage"
            title="尚无排雷图鉴卡片"
            description="完成编程复盘粘贴 JSON 入库或导入历史记录后，此处将自动收集为可秒查的排雷图鉴。"
            actions={
              <>
                <button
                  type="button"
                  onClick={onOpenHistoryImport}
                  className="btn-secondary inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3.5 text-xs sm:h-9 sm:min-h-0"
                >
                  <Sparkles className="h-3.5 w-3.5 text-mint-ink" />
                  <span>导入历史记录</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenCheckout}
                  className="btn-mango inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3.5 text-xs font-extrabold sm:h-9 sm:min-h-0"
                >
                  <ReceiptText className="h-3.5 w-3.5" />
                  <span>粘贴结账入库</span>
                </button>
              </>
            }
          />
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
                className="tactile-card group flex min-w-0 cursor-pointer flex-col gap-3 rounded-2xl p-4 transition-colors hover:border-hairline-strong"
              >
                {/* Top Row: Collectible SVG Badge + Title + Tag Pill */}
                <div className="flex min-w-0 items-start gap-3">
                  <PitfallBadgeSvg tag={primaryTag} className="h-9 w-9" />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="line-clamp-2 min-w-0 flex-1 break-words text-[13.5px] font-extrabold leading-snug text-ink group-hover:text-ink">
                        {card.title}
                      </h3>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${TONE_CHIP_CLASS[tone]}`}
                      >
                        {primaryTag}
                      </span>
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-ink-muted">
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
                        <span className="font-mono font-bold tabular-nums text-amber-ink">
                          +{card.xp_earned} XP
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Crisp Mint 排雷结论 Highlight Capsule */}
                <div className="flex items-start gap-2 rounded-xl border border-mint-accent/28 bg-mint-accent/[0.08] px-3 py-2.5">
                  <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md bg-mint-accent/18 px-1.5 py-0.5 text-[10.5px] font-extrabold text-mint-ink">
                    <Check className="h-3 w-3 stroke-[2.8]" />
                    <span>排雷结论</span>
                  </span>
                  <p className="line-clamp-2 min-w-0 flex-1 break-words text-xs leading-relaxed text-ink">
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
                    className="tactile-well min-w-0 flex-1 truncate rounded-lg px-2.5 py-2 font-mono text-[11px] text-ink"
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
                        <Copy className="h-3.5 w-3.5 text-ink-2" />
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
      <ModalShell
        open={Boolean(activeCard)}
        onClose={() => setActiveCard(null)}
        ariaLabel={activeCard ? `知识卡片详情：${activeCard.title}` : '知识卡片详情'}
        panelClassName="surface-elevated flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl"
      >
        {activeCard && (
          <>
            {/* Modal Header */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-hairline px-5 py-4">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <PitfallBadgeSvg
                  tag={activeCard.tags[0] ?? '编程'}
                  className="mt-0.5 h-10 w-10"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                      {activeCard.log_date}
                    </span>
                    {activeCard.xp_earned > 0 && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-accent/15 px-2 py-0.5 font-mono text-[11px] font-bold tabular-nums text-amber-ink">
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
                  <h3 className="mt-1.5 break-words text-base font-extrabold leading-snug text-ink">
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
                        <ExternalLink className="h-3.5 w-3.5 text-sky-ink" />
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
                      <FileText className="h-3.5 w-3.5 text-mint-ink" />
                      <span>打开 Google Docs 冷存档</span>
                    </a>
                  )}
                </div>
              )}

              {/* Mint 排雷结论 Highlight */}
              <div className="rounded-xl border border-mint-accent/30 bg-mint-accent/[0.09] p-3.5">
                <p className="inline-flex items-center gap-1 text-[11px] font-extrabold text-mint-ink">
                  <Check className="h-3.5 w-3.5 stroke-[2.8]" />
                  <span>排雷核心结论</span>
                </p>
                <p className="mt-1.5 break-words text-xs leading-relaxed text-ink">
                  {activeCard.loot_summary}
                </p>
              </div>

              {/* Takeaways */}
              {activeCard.takeaways.length > 0 && (
                <div className="tactile-well rounded-xl p-3.5">
                  <h4 className="flex items-center gap-1.5 text-xs font-bold text-ink">
                    <BookOpenCheck className="h-3.5 w-3.5 text-amber-ink" />
                    <span>核心收获（{activeCard.takeaways.length} 条）</span>
                  </h4>
                  <ol className="mt-2 space-y-1.5">
                    {activeCard.takeaways.map((item, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 text-xs leading-relaxed text-ink"
                      >
                        <span className="mt-0.5 font-mono text-[11px] font-bold tabular-nums text-amber-ink">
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
                  <h4 className="flex items-center gap-1.5 text-xs font-bold text-ink">
                    <Target className="h-3.5 w-3.5 text-sky-ink" />
                    <span>实战迁移场景</span>
                  </h4>
                  <p className="mt-1.5 break-words text-xs leading-relaxed text-ink-2">
                    {activeCard.action_scenario}
                  </p>
                </div>
              )}

              {/* Review Question */}
              {activeCard.review_question && (
                <div className="tactile-well rounded-xl p-3.5">
                  <h4 className="flex items-center gap-1.5 text-xs font-bold text-ink">
                    <HelpCircle className="h-3.5 w-3.5 text-amber-ink" />
                    <span>主动回忆自测题</span>
                  </h4>
                  <p className="mt-1.5 break-words text-xs leading-relaxed text-ink">
                    {activeCard.review_question}
                  </p>
                </div>
              )}

              {/* Full Notes & Code Takeaways */}
              <div className="tactile-well min-w-0 rounded-xl p-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-ink">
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
                        <Copy className="h-3 w-3 text-ink-2" />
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
          </>
        )}
      </ModalShell>
    </section>
  );
}
