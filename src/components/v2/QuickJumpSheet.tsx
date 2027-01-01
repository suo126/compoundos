'use client';

import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import {
  ArrowUpRight,
  BookMarked,
  BookOpenCheck,
  Dices,
  Dumbbell,
  Library,
  Moon,
  PenLine,
  Search,
  Settings2,
  Sparkles,
  Timer,
} from 'lucide-react';
import { ModalShell } from '@/components/ModalShell';
import {
  buildQuickJumpCardItem,
  filterQuickJumpItems,
  recentQuickJumpCards,
  stepQuickJumpIndex,
  type QuickJumpItem,
} from '@/lib/v2/quick-jump';
import { useV2 } from './context';
import { cx } from './ui';

const TAB_NAV_TARGETS: readonly QuickJumpItem[] = [
  {
    id: 'nav:output',
    kind: 'nav',
    title: '输出',
    subtitle: '写一条输出',
    tab: 'output',
    keywords: 'write output 首页',
  },
  {
    id: 'nav:review',
    kind: 'nav',
    title: '复习',
    subtitle: '今日到期卡片',
    tab: 'review',
    keywords: 'review 复习卡片',
  },
  {
    id: 'nav:library',
    kind: 'nav',
    title: '知识库',
    subtitle: '卡片 · 书架 · 编程 · 英语 · 复盘',
    tab: 'library',
    keywords: 'library knowledge',
  },
  {
    id: 'nav:fitness',
    kind: 'nav',
    title: '健身',
    subtitle: '训练记录与 PR',
    tab: 'fitness',
    keywords: 'fitness 锻炼 训练',
  },
];

const LIBRARY_SECTION_TARGETS: readonly QuickJumpItem[] = [
  {
    id: 'nav:library:cards',
    kind: 'nav',
    title: '知识库 · 卡片',
    tab: 'library',
    section: 'cards',
    keywords: 'cards 卡片',
  },
  {
    id: 'nav:library:books',
    kind: 'nav',
    title: '知识库 · 书架',
    tab: 'library',
    section: 'books',
    keywords: 'books 读书 阅读 书',
  },
  {
    id: 'nav:library:coding',
    kind: 'nav',
    title: '知识库 · 编程',
    tab: 'library',
    section: 'coding',
    keywords: 'coding 代码 编程',
  },
  {
    id: 'nav:library:english',
    kind: 'nav',
    title: '知识库 · 英语',
    tab: 'library',
    section: 'english',
    keywords: 'english 单词 英语',
  },
  {
    id: 'nav:library:weekly',
    kind: 'nav',
    title: '知识库 · 复盘',
    tab: 'library',
    section: 'weekly',
    keywords: 'weekly 周复盘 复盘',
  },
];

const ACTION_TARGETS: readonly QuickJumpItem[] = [
  {
    id: 'action:ai',
    kind: 'action',
    title: 'AI 助手',
    action: 'ai',
    keywords: 'ai 提问 快问 sparkles',
  },
  {
    id: 'action:timer',
    kind: 'action',
    title: '计时',
    action: 'timer',
    keywords: 'timer 番茄钟 专注',
  },
  {
    id: 'action:blindbox',
    kind: 'action',
    title: '盲盒',
    subtitle: '抽一张复习',
    action: 'blindbox',
    keywords: 'blindbox 盲盒 随机 抽卡',
  },
  {
    id: 'action:nightly',
    kind: 'action',
    title: '今日 8 行夜结',
    subtitle: '今日摘要 · 复制或导出',
    action: 'nightly',
    keywords: 'nightly wrap summary 夜结 总结 日报 8行',
  },
  {
    id: 'action:settings',
    kind: 'action',
    title: '设置',
    subtitle: '外观 · 主题 · 数据',
    action: 'settings',
    keywords: 'settings 主题 外观 数据',
  },
];

const STATIC_TARGETS: readonly QuickJumpItem[] = [
  ...TAB_NAV_TARGETS,
  ...LIBRARY_SECTION_TARGETS,
  ...ACTION_TARGETS,
];

const COMMON_TARGETS: readonly QuickJumpItem[] = [...TAB_NAV_TARGETS, ...ACTION_TARGETS];

interface QuickJumpProps {
  open: boolean;
  onClose: () => void;
  onOpenAi: () => void;
  onOpenTimer: () => void;
  onOpenBlindBox: () => void;
  onOpenNightly: () => void;
  onOpenSettings: () => void;
}

interface FlatEntry {
  item: QuickJumpItem;
  groupHeading?: string;
}

function ItemIcon({ item }: { item: QuickJumpItem }) {
  const cls = 'h-4 w-4 shrink-0 text-v2-ink-3';
  if (item.kind === 'card') {
    return <BookMarked aria-hidden className={cls} strokeWidth={1.8} />;
  }
  if (item.kind === 'action') {
    switch (item.action) {
      case 'ai':
        return <Sparkles aria-hidden className={cls} strokeWidth={1.8} />;
      case 'timer':
        return <Timer aria-hidden className={cls} strokeWidth={1.8} />;
      case 'blindbox':
        return <Dices aria-hidden className={cls} strokeWidth={1.8} />;
      case 'nightly':
        return <Moon aria-hidden className={cls} strokeWidth={1.8} />;
      case 'settings':
        return <Settings2 aria-hidden className={cls} strokeWidth={1.8} />;
      default:
        return <ArrowUpRight aria-hidden className={cls} strokeWidth={1.8} />;
    }
  }
  if (item.section) {
    return <ArrowUpRight aria-hidden className={cls} strokeWidth={1.8} />;
  }
  switch (item.tab) {
    case 'output':
      return <PenLine aria-hidden className={cls} strokeWidth={1.8} />;
    case 'review':
      return <BookOpenCheck aria-hidden className={cls} strokeWidth={1.8} />;
    case 'library':
      return <Library aria-hidden className={cls} strokeWidth={1.8} />;
    case 'fitness':
      return <Dumbbell aria-hidden className={cls} strokeWidth={1.8} />;
    default:
      return <ArrowUpRight aria-hidden className={cls} strokeWidth={1.8} />;
  }
}

export function QuickJumpSheet(props: QuickJumpProps) {
  if (!props.open) return null;
  return <QuickJumpInner {...props} />;
}

function QuickJumpInner({
  onClose,
  onOpenAi,
  onOpenTimer,
  onOpenBlindBox,
  onOpenNightly,
  onOpenSettings,
}: QuickJumpProps) {
  const { data, navigate } = useV2();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const cardItems = useMemo(
    () => (data?.cards ?? []).map((card) => buildQuickJumpCardItem(card)),
    [data?.cards],
  );

  const recentItems = useMemo(
    () => recentQuickJumpCards(data?.cards ?? [], 5).map((card) => buildQuickJumpCardItem(card)),
    [data?.cards],
  );

  const trimmedQuery = query.trim();

  const entries = useMemo<FlatEntry[]>(() => {
    if (!trimmedQuery) {
      const list: FlatEntry[] = [];
      COMMON_TARGETS.forEach((item, i) => {
        list.push({ item, groupHeading: i === 0 ? '常用直达' : undefined });
      });
      LIBRARY_SECTION_TARGETS.forEach((item, i) => {
        list.push({ item, groupHeading: i === 0 ? '知识库分区' : undefined });
      });
      recentItems.forEach((item, i) => {
        list.push({ item, groupHeading: i === 0 ? '最近卡片' : undefined });
      });
      return list;
    }

    const matched = filterQuickJumpItems([...STATIC_TARGETS, ...cardItems], query, 20);
    return matched.map((item, i) => ({
      item,
      groupHeading: i === 0 ? '结果' : undefined,
    }));
  }, [trimmedQuery, recentItems, cardItems, query]);

  const safeActiveIndex =
    entries.length === 0 ? -1 : Math.min(Math.max(activeIndex, 0), entries.length - 1);
  const activeId = safeActiveIndex >= 0 ? `v2-quick-jump-opt-${safeActiveIndex}` : undefined;

  useEffect(() => {
    if (!activeId) return;
    document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  function runItem(item: QuickJumpItem) {
    onClose();
    if (item.action === 'ai') {
      onOpenAi();
      return;
    }
    if (item.action === 'timer') {
      onOpenTimer();
      return;
    }
    if (item.action === 'blindbox') {
      onOpenBlindBox();
      return;
    }
    if (item.action === 'nightly') {
      onOpenNightly();
      return;
    }
    if (item.action === 'settings') {
      onOpenSettings();
      return;
    }
    if (item.kind === 'card' && item.cardId) {
      navigate('library', { cardId: item.cardId });
      return;
    }
    if (item.kind === 'nav') {
      navigate(item.tab ?? 'output', item.section ? { section: item.section } : undefined);
    }
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => stepQuickJumpIndex(i, 1, entries.length));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => stepQuickJumpIndex(i, -1, entries.length));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = safeActiveIndex >= 0 ? entries[safeActiveIndex] : undefined;
      if (chosen) runItem(chosen.item);
    }
  }

  return (
    <ModalShell
      open
      onClose={onClose}
      ariaLabel="快寻"
      backdropClassName="fixed inset-0 z-50 flex items-start justify-center bg-[var(--v2-scrim)] px-4 pt-[12vh] backdrop-blur-[2px]"
      panelClassName="flex max-h-[min(72dvh,560px)] w-full max-w-[560px] flex-col overflow-hidden rounded-[24px] border border-v2-line bg-v2-surface shadow-[var(--v2-shadow-pop)]"
    >
      <div className="flex items-center gap-2.5 px-4">
        <Search aria-hidden className="h-[18px] w-[18px] shrink-0 text-v2-ink-3" strokeWidth={1.8} />
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={handleKeyDown}
          placeholder="搜卡片、页面或操作…"
          aria-label="快寻"
          role="combobox"
          aria-expanded="true"
          aria-controls="v2-quick-jump-list"
          aria-activedescendant={activeId}
          autoComplete="off"
          spellCheck={false}
          className="h-12 min-w-0 flex-1 bg-transparent text-[16px] text-v2-ink outline-none placeholder:text-v2-ink-3"
        />
      </div>

      <div
        id="v2-quick-jump-list"
        role="listbox"
        aria-label="快寻结果"
        className="max-h-[min(52dvh,420px)] overflow-y-auto overscroll-contain border-t border-v2-line px-2 pb-2"
      >
        {entries.length === 0 ? (
          <p className="px-2 py-6 text-center text-[13px] text-v2-ink-3">
            没有找到「{trimmedQuery}」——试试卡片标题、标签，或「复习」「书架」这样的页面名。
          </p>
        ) : (
          entries.map((entry, idx) => {
            const { item, groupHeading } = entry;
            const active = idx === safeActiveIndex;
            const optionId = `v2-quick-jump-opt-${idx}`;
            return (
              <div key={item.id}>
                {groupHeading && (
                  <div className="px-2 pb-1 pt-3 text-[12px] font-semibold text-v2-ink-3">
                    {groupHeading}
                  </div>
                )}
                <button
                  type="button"
                  role="option"
                  id={optionId}
                  aria-selected={active}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => runItem(item)}
                  className={cx(
                    'flex min-h-11 w-full items-center gap-2.5 rounded-[12px] px-3 py-1.5 text-left transition-colors',
                    active ? 'bg-v2-well text-v2-ink' : 'text-v2-ink-2',
                  )}
                >
                  <ItemIcon item={item} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[14px] font-medium">{item.title}</div>
                    {item.subtitle && (
                      <div className="truncate text-[12px] text-v2-ink-3">{item.subtitle}</div>
                    )}
                  </div>
                  {item.kind === 'card' && item.tags && item.tags.length > 0 && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.tags.slice(0, 2).map((tag) => (
                        <span key={tag} className="text-[11px] text-v2-ink-3">
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="hidden items-center justify-between border-t border-v2-line px-3 py-2 text-[12px] text-v2-ink-3 sm:flex">
        <span>↑↓ 选择 · Enter 打开 · Esc 关闭</span>
      </div>
    </ModalShell>
  );
}
