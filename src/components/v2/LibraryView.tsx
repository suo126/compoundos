'use client';

import { useEffect, useState } from 'react';
import { useV2 } from './context';
import { cx } from './ui';
import { CardsSection } from './library/CardsSection';
import { BooksSection } from './library/BooksSection';
import { CodingSection } from './library/CodingSection';
import { EnglishSection } from './library/EnglishSection';
import { WeeklySection } from './library/WeeklySection';

export type LibrarySectionId = 'cards' | 'books' | 'coding' | 'english' | 'weekly';

const SECTIONS: ReadonlyArray<{ id: LibrarySectionId; label: string }> = [
  { id: 'cards', label: '卡片' },
  { id: 'books', label: '书架' },
  { id: 'coding', label: '编程' },
  { id: 'english', label: '英语' },
  { id: 'weekly', label: '复盘' },
];

function isLibrarySection(val: string | null): val is LibrarySectionId {
  return val === 'cards' || val === 'books' || val === 'coding' || val === 'english' || val === 'weekly';
}

export function LibraryView() {
  const { targetSection, clearTargetSection } = useV2();
  const [section, setSection] = useState<LibrarySectionId>(() =>
    isLibrarySection(targetSection) ? targetSection : 'cards',
  );

  useEffect(() => {
    if (!targetSection) return;
    if (isLibrarySection(targetSection)) {
      const next = targetSection;
      const t = window.setTimeout(() => {
        setSection(next);
        clearTargetSection();
      }, 0);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [targetSection, clearTargetSection]);

  function selectSection(next: LibrarySectionId) {
    setSection(next);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', 'library');
      if (next === 'cards') url.searchParams.delete('section');
      else url.searchParams.set('section', next);
      try {
        window.history.replaceState({ tab: 'library', section: next }, '', `${url.pathname}${url.search}`);
      } catch {
        // ignore
      }
    }
  }

  return (
    <div className="max-w-[860px] pt-1">
      <div
        role="tablist"
        aria-label="知识库分区"
        className="v2-scroll-x -mx-4 mb-6 flex gap-2 border-b border-v2-line px-4 pb-3 sm:mx-0 sm:px-0"
      >
        {SECTIONS.map((item) => {
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectSection(item.id)}
              className={cx(
                'v2-tactile-btn inline-flex h-11 shrink-0 items-center rounded-full border px-4 text-[14px] font-medium',
                active
                  ? 'border-transparent bg-v2-ink text-v2-bg'
                  : 'border-v2-line bg-v2-surface text-v2-ink-2 hover:border-v2-line-strong hover:text-v2-ink',
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <div key={section} className="v2-spring-in">
        {section === 'cards' && <CardsSection />}
        {section === 'books' && <BooksSection />}
        {section === 'coding' && <CodingSection />}
        {section === 'english' && <EnglishSection />}
        {section === 'weekly' && <WeeklySection />}
      </div>
    </div>
  );
}
