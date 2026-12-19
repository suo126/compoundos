'use client';

import { useMemo, useState, type ReactNode } from 'react';
import {
  BookOpenCheck,
  Check,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  HelpCircle,
  Loader2,
  ReceiptText,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Target,
  Upload,
  X,
} from 'lucide-react';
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

/**
 * 安全的轻量 Markdown 代码/复盘渲染器（零 dangerouslySetInnerHTML，防横向溢出）。
 */
function renderFormattedNotes(markdown: string): ReactNode[] {
  const normalized = markdown.replace(/\r\n/g, '\n').trim();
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
            className="mt-3 text-xs font-semibold text-[#f2f3f5]"
          >
            {renderInlineCode(line.slice(4))}
          </h4>,
        );
      } else if (line.startsWith('## ') || line.startsWith('# ')) {
        blocks.push(
          <h3
            key={`h2-${blockKey}`}
            className="mt-3.5 text-sm font-semibold text-[#f2f3f5]"
          >
            {renderInlineCode(line.replace(/^#+\s+/, ''))}
          </h3>,
        );
      } else if (/^[-*•]\s+/.test(line)) {
        blocks.push(
          <div
            key={`li-${blockKey}`}
            className="flex items-start gap-2 text-xs leading-relaxed text-[#a1a6b0]"
          >
            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#6c727f]" />
            <span className="min-w-0 flex-1 break-words">
              {renderInlineCode(line.replace(/^[-*•]\s+/, ''))}
            </span>
          </div>,
        );
      } else {
        blocks.push(
          <p
            key={`p-${blockKey}`}
            className="break-words text-xs leading-relaxed text-[#a1a6b0]"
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
        className="my-2.5 max-w-full overflow-hidden rounded-lg bg-[#0c0d0f] ring-1 ring-white/[0.06]"
      >
        <div className="flex items-center justify-between border-b border-white/[0.06] bg-[#141518] px-3 py-1 font-mono text-[10px] text-[#6c727f]">
          <span>{lang}</span>
        </div>
        <pre className="max-w-full overflow-x-auto p-3 font-mono text-[11px] leading-relaxed text-[#e4e6eb]">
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
          className="mx-0.5 rounded bg-[#1c1e22] px-1.5 py-0.5 font-mono text-[11px] text-[#d99b43]"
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
  const [copiedNotes, setCopiedNotes] = useState(false);

  const tagPills = useMemo(() => {
    const presetSet = new Set(PITFALL_PRESET_TAGS.map((t) => t.toLowerCase()));
    const dynamicExtras = availableTags
      .filter((item) => !presetSet.has(item.tag.toLowerCase()))
      .slice(0, 12);

    return {
      presets: PITFALL_PRESET_TAGS,
      extras: dynamicExtras,
    };
  }, [availableTags]);

  const hasActiveFilter =
    Boolean(searchQuery.trim()) || (selectedTag !== '' && selectedTag !== '全部');

  async function handleCopyCardNotes(card: CodingKnowledgeCard) {
    const text = [
      `# ${card.title}`,
      `日期：${card.log_date}`,
      `标签：${card.tags.join(', ')}`,
      '',
      '## 核心收获',
      ...card.takeaways.map((t, idx) => `${idx + 1}. ${t}`),
      '',
      card.action_scenario ? `## 实战迁移场景\n${card.action_scenario}\n` : '',
      `## 完整复盘\n${card.full_notes}`,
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
    <section className="surface-card min-w-0 rounded-xl p-5 sm:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#f2f3f5] sm:text-base">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#d99b43]" />
            <span>代码踩坑博物馆</span>
            <span className="text-xs font-normal tabular-nums text-[#6c727f]">
              {hasActiveFilter
                ? `${cards.length} / ${totalCardsCount}`
                : `${totalCardsCount} 张`}
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-[#8a8f98]">
            沉淀过的编程知识点与排坑结论，按关键词或标签秒查
          </p>
        </div>
      </div>

      {/* Minimal Search Bar + Horizontal Tag Pills */}
      <div className="mt-4 space-y-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6c727f]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="搜索报错关键词、底层原理、JSON、Python、n8n..."
            aria-label="搜索代码踩坑博物馆"
            className="h-10 w-full rounded-lg bg-[#0c0d0f] pl-9 pr-9 text-xs text-[#f2f3f5] placeholder:text-[#6c727f] ring-1 ring-white/[0.06] focus:ring-[#d99b43]/50 focus:outline-none"
          />
          <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
            {loading && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#d99b43]" />
            )}
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchQueryChange('')}
                aria-label="清空搜索"
                className="flex h-6 w-6 items-center justify-center rounded-md text-[#6c727f] hover:bg-[#1c1e22] hover:text-[#f2f3f5]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Horizontal Scrollable Tag Filter Bar */}
        <div
          role="tablist"
          aria-label="高频标签筛选"
          className="min-w-0 overflow-x-auto pb-1"
        >
          <div className="flex w-max items-center gap-1.5">
            {tagPills.presets.map((tag) => {
              const active =
                (tag === '全部' && (!selectedTag || selectedTag === '全部')) ||
                selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectTag(tag === '全部' ? '' : tag)}
                  className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition ${
                    active
                      ? 'bg-[#252830] text-[#f2f3f5] ring-1 ring-white/[0.1]'
                      : 'bg-[#0c0d0f] text-[#8a8f98] hover:bg-[#1c1e22] hover:text-[#f2f3f5]'
                  }`}
                >
                  {tag !== '全部' && <Tag className="h-3 w-3 opacity-70" />}
                  <span>{tag}</span>
                </button>
              );
            })}

            {tagPills.extras.map(({ tag, count }) => {
              const active = selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onSelectTag(active ? '' : tag)}
                  className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2.5 text-xs font-medium transition ${
                    active
                      ? 'bg-[#d99b43]/15 text-[#d99b43]'
                      : 'bg-[#0c0d0f] text-[#8a8f98] hover:bg-[#1c1e22] hover:text-[#f2f3f5]'
                  }`}
                >
                  <span>#{tag}</span>
                  <span className="text-[10px] tabular-nums opacity-65">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Cards Grid or Empty States */}
      {loading && cards.length === 0 && totalCardsCount === 0 ? (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-36 animate-pulse rounded-xl bg-[#0c0d0f]"
            />
          ))}
        </div>
      ) : cards.length === 0 ? (
        <div className="mt-4 rounded-xl bg-[#0c0d0f] px-4 py-8 text-center">
          {hasActiveFilter ? (
            <>
              <p className="text-sm font-medium text-[#f2f3f5]">
                没有找到匹配的踩坑知识卡片
              </p>
              <p className="mt-1 text-xs text-[#6c727f]">
                试试换一个关键词，或切回「全部」查看全部沉淀。
              </p>
              <button
                type="button"
                onClick={() => {
                  onSearchQueryChange('');
                  onSelectTag('');
                }}
                className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#1c1e22] px-3 text-xs font-medium text-[#e4e6eb] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重置筛选</span>
              </button>
            </>
          ) : (
            <>
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#1c1e22] text-[#8a8f98]">
                <Code2 className="h-4 w-4" />
              </div>
              <p className="text-sm font-medium text-[#f2f3f5]">
                代码踩坑博物馆还没有卡片
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#6c727f]">
                一键把旧 Gemini 对话导入成可随时秒查的卡片，或发起今日编程结账。
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onOpenHistoryImport}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#f2f3f5] px-3.5 text-xs font-semibold text-[#0c0d0f] transition hover:bg-white"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>批量导入旧聊天</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenCheckout}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1c1e22] px-3.5 text-xs font-medium text-[#d1d5db] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
                >
                  <ReceiptText className="h-3.5 w-3.5 text-[#8a8f98]" />
                  <span>编程结账入库</span>
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {cards.map((card) => (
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
              className="group flex min-w-0 cursor-pointer flex-col justify-between rounded-xl bg-[#0c0d0f] p-4 transition hover:bg-[#1c1e22]/85 active:scale-[0.995]"
            >
              <div className="min-w-0">
                {/* Meta Row */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="text-[11px] tabular-nums text-[#6c727f]">
                      {card.log_date}
                    </span>
                    <span className="rounded bg-[#1c1e22] px-1.5 py-0.5 text-[10px] font-medium text-[#8a8f98]">
                      {card.imported_from === 'historical_coding'
                        ? '历史补录'
                        : card.source_type === 'milestone'
                          ? '路线图笔记'
                          : '结账沉淀'}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {card.notion_url && (
                      <span
                        title="已同步 Notion"
                        className="text-[10px] text-[#6c727f]"
                      >
                        Notion
                      </span>
                    )}
                    {card.xp_earned > 0 && (
                      <span className="text-[11px] font-medium tabular-nums text-[#d99b43]">
                        +{card.xp_earned} XP
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Title */}
                <h3 className="mt-2 line-clamp-2 break-words text-sm font-semibold leading-snug text-[#f2f3f5]">
                  {card.title}
                </h3>

                {/* Highlighted Pitfall Conclusion */}
                <p className="mt-2 line-clamp-2 break-words rounded-lg bg-[#141518] px-2.5 py-1.5 text-xs leading-relaxed text-[#a1a6b0]">
                  {card.loot_summary}
                </p>

                {/* Takeaways Preview */}
                {card.takeaways.length > 0 && (
                  <ul className="mt-2.5 space-y-1">
                    {card.takeaways.slice(0, 2).map((point, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-1.5 text-[11px] text-[#8a8f98]"
                      >
                        <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#6c727f]" />
                        <span className="line-clamp-1 min-w-0 flex-1 break-words">
                          {point}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Footer Tags + Open Hint */}
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  {card.tags.slice(0, 3).map((tag) => (
                    <span
                      key={tag}
                      className="max-w-[110px] truncate rounded bg-[#141518] px-1.5 py-0.5 text-[10px] text-[#8a8f98]"
                    >
                      #{tag}
                    </span>
                  ))}
                  {card.tags.length > 3 && (
                    <span className="text-[10px] tabular-nums text-[#6c727f]">
                      +{card.tags.length - 3}
                    </span>
                  )}
                </div>

                <span className="shrink-0 text-[11px] font-medium text-[#8a8f98] transition group-hover:text-[#f2f3f5]">
                  展开复盘
                </span>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Card Detail Modal */}
      {activeCard && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`知识卡片详情：${activeCard.title}`}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveCard(null);
          }}
        >
          <div className="surface-elevated flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl ring-1 ring-white/[0.08] sm:rounded-xl">
            {/* Modal Header */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] tabular-nums text-[#6c727f]">
                    {activeCard.log_date}
                  </span>
                  {activeCard.xp_earned > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums text-[#d99b43]">
                      <Sparkles className="h-3 w-3" />+{activeCard.xp_earned} XP
                    </span>
                  )}
                  {activeCard.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded bg-[#1c1e22] px-1.5 py-0.5 text-[10px] text-[#a1a6b0]"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
                <h3 className="mt-1.5 break-words text-base font-semibold leading-snug text-[#f2f3f5]">
                  {activeCard.title}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setActiveCard(null)}
                aria-label="关闭详情"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#1c1e22] text-[#8a8f98] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 pb-safe">
              {/* External Links Bar */}
              {(activeCard.notion_url || activeCard.doc_ref) && (
                <div className="flex flex-wrap items-center gap-2">
                  {activeCard.notion_url && isValidHttpUrl(activeCard.notion_url) && (
                    <a
                      href={activeCard.notion_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1c1e22] px-3 py-1.5 text-xs font-medium text-[#e4e6eb] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-[#8a8f98]" />
                      <span>在 Notion 查看卡片</span>
                    </a>
                  )}
                  {activeCard.doc_ref && isValidHttpUrl(activeCard.doc_ref) && (
                    <a
                      href={activeCard.doc_ref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1c1e22] px-3 py-1.5 text-xs font-medium text-[#e4e6eb] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
                    >
                      <FileText className="h-3.5 w-3.5 text-[#8a8f98]" />
                      <span>打开 Google Docs 冷存档</span>
                    </a>
                  )}
                </div>
              )}

              {/* Loot Summary */}
              <div className="rounded-xl bg-[#d99b43]/10 p-3.5">
                <p className="text-[11px] font-medium text-[#d99b43]">
                  一句话踩坑核心结论
                </p>
                <p className="mt-1 break-words text-xs leading-relaxed text-[#f2f3f5]">
                  {activeCard.loot_summary}
                </p>
              </div>

              {/* Takeaways */}
              {activeCard.takeaways.length > 0 && (
                <div className="rounded-xl bg-[#0c0d0f] p-3.5">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[#f2f3f5]">
                    <BookOpenCheck className="h-3.5 w-3.5 text-[#8a8f98]" />
                    <span>核心收获（{activeCard.takeaways.length} 条）</span>
                  </h4>
                  <ol className="mt-2 space-y-1.5">
                    {activeCard.takeaways.map((item, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 text-xs leading-relaxed text-[#d1d5db]"
                      >
                        <span className="mt-0.5 text-[11px] font-semibold tabular-nums text-[#6c727f]">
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
                <div className="rounded-xl bg-[#0c0d0f] p-3.5">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[#f2f3f5]">
                    <Target className="h-3.5 w-3.5 text-[#8a8f98]" />
                    <span>实战迁移场景</span>
                  </h4>
                  <p className="mt-1.5 break-words text-xs leading-relaxed text-[#a1a6b0]">
                    {activeCard.action_scenario}
                  </p>
                </div>
              )}

              {/* Review Question */}
              {activeCard.review_question && (
                <div className="rounded-xl bg-[#0c0d0f] p-3.5">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[#f2f3f5]">
                    <HelpCircle className="h-3.5 w-3.5 text-[#d99b43]" />
                    <span>主动回忆自测题</span>
                  </h4>
                  <p className="mt-1.5 break-words text-xs leading-relaxed text-[#e4e6eb]">
                    {activeCard.review_question}
                  </p>
                </div>
              )}

              {/* Full Notes & Code Takeaways */}
              <div className="min-w-0 rounded-xl bg-[#0c0d0f] p-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-[#f2f3f5]">
                    完整复盘与代码要点
                  </h4>
                  <button
                    type="button"
                    onClick={() => void handleCopyCardNotes(activeCard)}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-[#1c1e22] px-2.5 text-[11px] font-medium text-[#d1d5db] transition hover:bg-[#252830] hover:text-[#f2f3f5]"
                  >
                    {copiedNotes ? (
                      <>
                        <Check className="h-3 w-3 text-[#d99b43]" />
                        <span>已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3 text-[#8a8f98]" />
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
