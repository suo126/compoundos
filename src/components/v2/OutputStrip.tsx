'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, Check, Timer } from 'lucide-react';
import type { BookItem, CodingMilestone } from '@/types/compound';
import {
  fetchBooks,
  fetchCodingRoadmap,
  fetchVocabDecks,
  updateMilestone,
} from '@/lib/v2/client';
import { CET4_SITE_URL } from '@/lib/v2/extended';
import { clampBookPage } from '@/lib/v2/output';
import { clayForPillar } from '@/lib/v2/clay';
import { PillarEmblemSvg } from '@/components/TactileIcons';
import { useV2 } from './context';
import { BookProgressSheet } from './BookProgressSheet';
import { ClayIcon } from './ClayIcon';
import { Button, IconButton } from './ui';

export function OutputStrip() {
  const { navigate, pomodoro, openTimer, toast } = useV2();

  const [vocabDue, setVocabDue] = useState<number | null>(null);
  const [vocabLoaded, setVocabLoaded] = useState(false);

  const [milestone, setMilestone] = useState<CodingMilestone | null>(null);
  const [codingLoaded, setCodingLoaded] = useState(false);
  const [completingMilestone, setCompletingMilestone] = useState(false);

  const [book, setBook] = useState<BookItem | null>(null);
  const [booksLoaded, setBooksLoaded] = useState(false);
  const [progressBook, setProgressBook] = useState<BookItem | null>(null);

  const loadVocab = useCallback(async () => {
    try {
      const res = await fetchVocabDecks({ limit: 1 });
      if (res.ok) setVocabDue(res.data.due_count);
    } catch {
      // 静默失败
    } finally {
      setVocabLoaded(true);
    }
  }, []);

  const loadCoding = useCallback(async () => {
    try {
      const res = await fetchCodingRoadmap();
      if (res.ok) {
        const sorted = [...res.data.milestones].sort((a, b) => a.sort_order - b.sort_order);
        const active =
          sorted.find((m) => m.status === 'in_progress') ??
          sorted.find((m) => m.status === 'todo') ??
          null;
        setMilestone(active);
      }
    } catch {
      // 静默失败
    } finally {
      setCodingLoaded(true);
    }
  }, []);

  const loadBooks = useCallback(async () => {
    try {
      const res = await fetchBooks();
      if (res.ok) {
        const reading = res.data.books
          .filter((b) => b.status === 'reading')
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        setBook(reading[0] ?? null);
      }
    } catch {
      // 静默失败
    } finally {
      setBooksLoaded(true);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadVocab();
      void loadCoding();
      void loadBooks();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadVocab, loadCoding, loadBooks]);

  async function completeMilestone() {
    if (!milestone || completingMilestone) return;
    setCompletingMilestone(true);
    const res = await updateMilestone({ id: milestone.id, status: 'done' });
    setCompletingMilestone(false);
    if (!res.ok) {
      toast(`标记完成失败：${res.error}`, 'error');
      return;
    }
    toast('已完成，继续下一个', 'success');
    void loadCoding();
  }

  const bookPct = book
    ? Math.round((clampBookPage(book.current_page, book.total_pages) / Math.max(1, book.total_pages)) * 100)
    : 0;

  return (
    <section aria-label="接着上次" className="mb-5">
      <h2 className="px-1 text-[12px] font-medium text-v2-ink-3">接着上次</h2>
      <ul className="mt-1 divide-y divide-v2-line">
        {/* 英语行 */}
        <li className="flex min-h-[56px] items-center gap-3.5 py-2.5">
          <span className="inline-flex shrink-0 items-center">
            <ClayIcon name={clayForPillar('english')} size={38} />
            <span className="sr-only">英语</span>
          </span>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <a
              href={CET4_SITE_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 max-w-full items-center gap-1 text-[15.5px] font-semibold leading-snug text-v2-ink transition-colors hover:text-v2-accent-ink"
            >
              <span className="truncate">四级刷题</span>
              <ArrowUpRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-v2-ink-3" />
            </a>
            {vocabLoaded && vocabDue !== null && (
              <button
                type="button"
                onClick={() => navigate('library', { section: 'english' })}
                className="group inline-flex min-h-11 items-center"
              >
                <span className="v2-num inline-flex items-center gap-1 rounded-full bg-v2-well px-2 py-0.5 text-[11px] font-medium text-v2-ink-3 transition-colors group-hover:bg-v2-accent-soft group-hover:text-v2-accent-ink">
                  <PillarEmblemSvg pillar="english" className="h-3 w-3 rounded-[3px]" />
                  <span>{vocabDue > 0 ? `词卡 ${vocabDue} 待复习` : '词卡'}</span>
                </span>
              </button>
            )}
          </div>
          <IconButton
            label="英语计时"
            onClick={() => {
              pomodoro.setPillar('english');
              openTimer();
            }}
            className="-mr-1.5 min-h-11 min-w-11 text-v2-ink-3 hover:text-v2-ink"
          >
            <Timer className="h-4 w-4" strokeWidth={1.8} />
          </IconButton>
        </li>

        {/* 编程行 */}
        <li className="flex min-h-[56px] items-center gap-3.5 py-2.5">
          <span className="inline-flex shrink-0 items-center">
            <ClayIcon name={clayForPillar('coding')} size={38} />
            <span className="sr-only">编程</span>
          </span>
          {!codingLoaded ? (
            <div className="flex-1 py-2">
              <div className="v2-skeleton h-4 w-40" />
            </div>
          ) : milestone ? (
            <>
              <button
                type="button"
                onClick={() => navigate('library', { section: 'coding' })}
                className="flex min-h-11 min-w-0 flex-1 flex-col justify-center py-0.5 text-left"
              >
                <span className="block truncate text-[15.5px] font-semibold leading-snug text-v2-ink">
                  {milestone.title}
                </span>
                <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12px] text-v2-ink-3">
                  <PillarEmblemSvg pillar="coding" className="h-3 w-3 rounded-[3px]" />
                  <span className="truncate">{milestone.phase}</span>
                </span>
              </button>
              <IconButton
                label="标记完成"
                disabled={completingMilestone}
                onClick={() => void completeMilestone()}
                className="-mr-1.5 min-h-11 min-w-11 text-v2-ink-3 hover:text-v2-ink"
              >
                <Check className="h-4 w-4" strokeWidth={2} />
              </IconButton>
            </>
          ) : (
            <button
              type="button"
              onClick={() => navigate('library', { section: 'coding' })}
              className="flex min-h-11 min-w-0 flex-1 items-center text-left text-[14px] text-v2-ink-3 hover:text-v2-ink"
            >
              路线图还是空的 · 去编程
            </button>
          )}
        </li>

        {/* 阅读行 */}
        <li className="flex min-h-[56px] items-center gap-3.5 py-2.5">
          <span className="inline-flex shrink-0 items-center">
            <ClayIcon name={clayForPillar('reading')} size={38} />
            <span className="sr-only">阅读</span>
          </span>
          {!booksLoaded ? (
            <div className="flex-1 py-2">
              <div className="v2-skeleton h-4 w-44" />
            </div>
          ) : book ? (
            <>
              <button
                type="button"
                onClick={() => navigate('library', { section: 'books' })}
                className="flex min-h-11 min-w-0 flex-1 flex-col justify-center py-0.5 text-left"
              >
                <div className="flex items-baseline gap-2">
                  <span className="min-w-0 truncate text-[15.5px] font-semibold leading-snug text-v2-ink">
                    《{book.title}》
                  </span>
                  <span className="v2-num shrink-0 text-[12px] text-v2-ink-3">
                    {book.current_page}/{book.total_pages} 页
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <span className="v2-num inline-flex shrink-0 items-center gap-1 rounded-full bg-v2-well px-2 py-0.5 text-[11px] font-medium text-v2-ink-3">
                    <PillarEmblemSvg pillar="reading" className="h-3 w-3 rounded-[3px]" />
                    <span>进度 {bookPct}%</span>
                  </span>
                  <div className="h-[2px] flex-1 overflow-hidden rounded-full bg-v2-well" aria-hidden="true">
                    <div
                      className="v2-bar-elastic h-full rounded-full bg-v2-terra"
                      style={{ width: `${bookPct}%` }}
                    />
                  </div>
                </div>
              </button>
              <Button
                size="md"
                variant="ghost"
                onClick={() => setProgressBook(book)}
                className="-mr-1.5 min-h-11 min-w-11 shrink-0 px-2.5 text-v2-accent-ink"
              >
                +页
              </Button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => navigate('library', { section: 'books' })}
              className="flex min-h-11 min-w-0 flex-1 items-center text-left text-[14px] text-v2-ink-3 hover:text-v2-ink"
            >
              书架还没有在读的书 · 去书架
            </button>
          )}
        </li>
      </ul>

      <BookProgressSheet
        book={progressBook}
        onClose={() => setProgressBook(null)}
        onSaved={(_updated, page) => {
          toast(`已更新到第 ${page} 页`, 'success');
          void loadBooks();
        }}
        onError={(msg) => toast(msg, 'error')}
      />
    </section>
  );
}
