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
        className="my-2.5 max-w-full overflow-hidden rounded-xl border border-white/[0.07] bg-[#080a0f]/90"
      >
        <div className="flex items-center justify-between border-b border-white/[0.06] bg-white/[0.03] px-3 py-1 font-mono text-[10px] text-[#646e82]">
          <span>{lang}</span>
        </div>
        <pre className="max-w-full overflow-x-auto p-3 font-mono text-[11px] leading-relaxed text-[#e2e6f0]">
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
          className="mx-0.5 rounded bg-[#5e72eb]/15 px-1.5 py-0.5 font-mono text-[11px] text-[#a5b4fc]"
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
    <section className="min-w-0 border-t border-white/[0.06] pt-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#f7f8fb] sm:text-base">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#38bdf8]" />
            <span>代码踩坑博物馆</span>
            <span className="font-mono text-xs font-normal tabular-nums text-[#646e82]">
              {hasActiveFilter
                ? `${cards.length} / ${totalCardsCount}`
                : `${totalCardsCount} 张`}
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-[#7b859a]">
            沉淀过的编程知识点与排坑结论，按关键词或标签秒查
          </p>
        </div>
      </div>

      {/* Minimal Search Bar + Horizontal Tag Pills */}
      <div className="mt-4 space-y-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#646e82]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="搜索报错关键词、底层原理、JSON、Python、n8n..."
            aria-label="搜索代码踩坑博物馆"
            className="input-obsidian h-10 w-full rounded-lg pl-9 pr-9 text-xs placeholder:text-[#525b6e]"
          />
          <div className="absolute right-2.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
            {loading && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#8ba0ff]" />
            )}
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchQueryChange('')}
                aria-label="清空搜索"
                className="flex h-6 w-6 items-center justify-center rounded-md text-[#646e82] hover:bg-white/[0.06] hover:text-[#f7f8fb]"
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
                      ? 'border border-[#6e85ff]/40 bg-[#5e72eb]/16 text-[#f7f8fb]'
                      : 'border border-white/[0.06] bg-white/[0.025] text-[#8e97aa] hover:bg-white/[0.05] hover:text-[#f7f8fb]'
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
                      ? 'border border-[#6e85ff]/40 bg-[#5e72eb]/16 text-[#c7d2fe]'
                      : 'border border-white/[0.06] bg-white/[0.025] text-[#8e97aa] hover:bg-white/[0.05] hover:text-[#f7f8fb]'
                  }`}
                >
                  <span>#{tag}</span>
                  <span className="font-mono text-[10px] tabular-nums opacity-65">{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Cards Grid or Empty States */}
      {loading && cards.length === 0 && totalCardsCount === 0 ? (
        <div className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-36 animate-pulse rounded-2xl bg-white/[0.03]"
            />
          ))}
        </div>
      ) : cards.length === 0 ? (
        <div className="mt-4 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-4 py-8 text-center">
          {hasActiveFilter ? (
            <>
              <p className="text-sm font-medium text-[#f7f8fb]">
                没有找到匹配的踩坑知识卡片
              </p>
              <p className="mt-1 text-xs text-[#646e82]">
                试试换一个关键词，或切回「全部」查看全部沉淀。
              </p>
              <button
                type="button"
                onClick={() => {
                  onSearchQueryChange('');
                  onSelectTag('');
                }}
                className="btn-secondary mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重置筛选</span>
              </button>
            </>
          ) : (
            <>
              <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04] text-[#8ba0ff]">
                <Code2 className="h-4 w-4" />
              </div>
              <p className="text-sm font-medium text-[#f7f8fb]">
                代码踩坑博物馆还没有卡片
              </p>
              <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-[#646e82]">
                一键把旧 Gemini 对话导入成可随时秒查的卡片，或发起今日编程结账。
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={onOpenHistoryImport}
                  className="btn-primary inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>批量导入旧聊天</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenCheckout}
                  className="btn-secondary inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-medium transition"
                >
                  <ReceiptText className="h-3.5 w-3.5 text-[#8e97aa]" />
                  <span>编程结账入库</span>
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 gap-3.5 md:grid-cols-2">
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
              className="surface-glass group flex min-w-0 cursor-pointer flex-col justify-between rounded-2xl p-4 transition hover:border-[#6e85ff]/35 active:scale-[0.995]"
            >
              <div className="min-w-0">
                {/* Meta Row */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="font-mono text-[11px] tabular-nums text-[#646e82]">
                      {card.log_date}
                    </span>
                    <span className="rounded bg-white/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-[#9aa3b5]">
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
                        className="text-[10px] text-[#646e82]"
                      >
                        Notion
                      </span>
                    )}
                    {card.xp_earned > 0 && (
                      <span className="font-mono text-[11px] font-medium tabular-nums text-[#8ba0ff]">
                        +{card.xp_earned} XP
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Title */}
                <h3 className="mt-2 line-clamp-2 break-words text-sm font-semibold leading-snug text-[#f7f8fb] transition group-hover:text-white">
                  {card.title}
                </h3>

                {/* Highlighted Pitfall Conclusion */}
                <p className="mt-2 line-clamp-2 break-words rounded-lg border border-white/[0.05] bg-[#080a0f]/75 px-3 py-2 text-xs leading-relaxed text-[#9aa3b5]">
                  {card.loot_summary}
                </p>

                {/* Takeaways Preview */}
                {card.takeaways.length > 0 && (
                  <ul className="mt-2.5 space-y-1">
                    {card.takeaways.slice(0, 2).map((point, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-1.5 text-[11px] text-[#7b859a]"
                      >
                        <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[#6e85ff]" />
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
                      className="max-w-[110px] truncate rounded bg-white/[0.04] px-1.5 py-0.5 text-[10px] text-[#8e97aa]"
                    >
                      #{tag}
                    </span>
                  ))}
                  {card.tags.length > 3 && (
                    <span className="font-mono text-[10px] tabular-nums text-[#646e82]">
                      +{card.tags.length - 3}
                    </span>
                  )}
                </div>

                <span className="shrink-0 text-[11px] font-medium text-[#7b859a] transition group-hover:text-[#a5b4fc]">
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
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-md sm:items-center sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveCard(null);
          }}
        >
          <div className="surface-elevated flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl">
            {/* Modal Header */}
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11px] tabular-nums text-[#646e82]">
                    {activeCard.log_date}
                  </span>
                  {activeCard.xp_earned > 0 && (
                    <span className="inline-flex items-center gap-0.5 font-mono text-[11px] font-medium tabular-nums text-[#8ba0ff]">
                      <Sparkles className="h-3 w-3" />+{activeCard.xp_earned} XP
                    </span>
                  )}
                  {activeCard.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-[#9aa3b5]"
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
                <h3 className="mt-1.5 break-words text-base font-semibold leading-snug text-[#f7f8fb]">
                  {activeCard.title}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setActiveCard(null)}
                aria-label="关闭详情"
                className="btn-secondary flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition"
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
                      className="btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-[#8ba0ff]" />
                      <span>在 Notion 查看卡片</span>
                    </a>
                  )}
                  {activeCard.doc_ref && isValidHttpUrl(activeCard.doc_ref) && (
                    <a
                      href={activeCard.doc_ref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition"
                    >
                      <FileText className="h-3.5 w-3.5 text-[#8ba0ff]" />
                      <span>打开 Google Docs 冷存档</span>
                    </a>
                  )}
                </div>
              )}

              {/* Loot Summary */}
              <div className="rounded-xl border border-[#6e85ff]/25 bg-[#5e72eb]/10 p-3.5">
                <p className="text-[11px] font-medium text-[#a5b4fc]">
                  一句话踩坑核心结论
                </p>
                <p className="mt-1 break-words text-xs leading-relaxed text-[#f7f8fb]">
                  {activeCard.loot_summary}
                </p>
              </div>

              {/* Takeaways */}
              {activeCard.takeaways.length > 0 && (
                <div className="rounded-xl border border-white/[0.06] bg-[#080a0f]/75 p-3.5">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[#f7f8fb]">
                    <BookOpenCheck className="h-3.5 w-3.5 text-[#8ba0ff]" />
                    <span>核心收获（{activeCard.takeaways.length} 条）</span>
                  </h4>
                  <ol className="mt-2 space-y-1.5">
                    {activeCard.takeaways.map((item, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 text-xs leading-relaxed text-[#dce1ec]"
                      >
                        <span className="mt-0.5 font-mono text-[11px] font-semibold tabular-nums text-[#646e82]">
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
                <div className="rounded-xl border border-white/[0.06] bg-[#080a0f]/75 p-3.5">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[#f7f8fb]">
                    <Target className="h-3.5 w-3.5 text-[#7dd3fc]" />
                    <span>实战迁移场景</span>
                  </h4>
                  <p className="mt-1.5 break-words text-xs leading-relaxed text-[#9aa3b5]">
                    {activeCard.action_scenario}
                  </p>
                </div>
              )}

              {/* Review Question */}
              {activeCard.review_question && (
                <div className="rounded-xl border border-white/[0.06] bg-[#080a0f]/75 p-3.5">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-[#f7f8fb]">
                    <HelpCircle className="h-3.5 w-3.5 text-[#8ba0ff]" />
                    <span>主动回忆自测题</span>
                  </h4>
                  <p className="mt-1.5 break-words text-xs leading-relaxed text-[#e2e6f0]">
                    {activeCard.review_question}
                  </p>
                </div>
              )}

              {/* Full Notes & Code Takeaways */}
              <div className="min-w-0 rounded-xl border border-white/[0.06] bg-[#080a0f]/75 p-4">
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-[#f7f8fb]">
                    完整复盘与代码要点
                  </h4>
                  <button
                    type="button"
                    onClick={() => void handleCopyCardNotes(activeCard)}
                    className="btn-secondary inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px] font-medium transition"
                  >
                    {copiedNotes ? (
                      <>
                        <Check className="h-3 w-3 text-[#8ba0ff]" />
                        <span>已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3 text-[#8e97aa]" />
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
