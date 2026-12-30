'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { BookTocChapter, BookTocMetaMap } from '@/types/compound';
import { normalizeBookTocKey } from '@/lib/book-toc';
import {
  mergeBookTocState,
  normalizeBookTocMap,
  normalizeBookTocMeta,
  type BookTocMap,
} from '@/lib/learning-loop-sync';
import { DEMO_MODE, fetchLearningLoop, patchLearningLoop } from '@/lib/v2/client';

const BOOK_TOC_STORAGE_KEY = 'compoundos_v8_book_toc_v1';
const BOOK_TOC_META_STORAGE_KEY = 'compoundos_v8_book_toc_meta_v1';
const PATCH_DEBOUNCE_MS = 300;

function readLocalToc(): BookTocMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(BOOK_TOC_STORAGE_KEY);
    if (!raw) return {};
    return normalizeBookTocMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

function readLocalTocMeta(): BookTocMetaMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(BOOK_TOC_META_STORAGE_KEY);
    if (!raw) return {};
    return normalizeBookTocMeta(JSON.parse(raw));
  } catch {
    return {};
  }
}

function writeLocalToc(next: BookTocMap, nextMeta: BookTocMetaMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(BOOK_TOC_STORAGE_KEY, JSON.stringify(normalizeBookTocMap(next)));
    window.localStorage.setItem(
      BOOK_TOC_META_STORAGE_KEY,
      JSON.stringify(normalizeBookTocMeta(nextMeta)),
    );
  } catch {
    // 忽略配额或隐私模式写入失败
  }
}

/**
 * v2 书籍章节目录持久化 Hook：
 * - 与 v1 共用 localStorage 键（compoundos_v8_book_toc_v1 / _meta_v1）保持数据互通
 * - DEMO_MODE 仅读写 localStorage，零网络请求，避免演示构建触发 503
 * - 非 DEMO 时挂载拉取 /api/learning-loop 合并一次，改动按 300ms 防抖 PATCH 同步
 */
export function useV2BookTocStore() {
  const [bookTocMap, setBookTocMap] = useState<BookTocMap>({});
  const patchTimerRef = useRef<number | null>(null);

  const scheduleRemotePatch = useCallback((toc: BookTocMap, meta: BookTocMetaMap) => {
    if (DEMO_MODE || typeof window === 'undefined') return;
    if (patchTimerRef.current !== null) {
      window.clearTimeout(patchTimerRef.current);
    }
    patchTimerRef.current = window.setTimeout(() => {
      patchTimerRef.current = null;
      void patchLearningLoop({ book_toc: toc, book_toc_meta: meta }).catch(() => {
        // 静默忽略远端同步失败，本地已保存
      });
    }, PATCH_DEBOUNCE_MS);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    let cancelled = false;
    const initTimer = window.setTimeout(() => {
      if (cancelled) return;
      const localToc = readLocalToc();
      setBookTocMap(localToc);

      if (DEMO_MODE) return;

      void fetchLearningLoop()
        .then((res) => {
          if (cancelled || !res.ok || res.data.configured === false) return;
          const merged = mergeBookTocState(
            { toc: readLocalToc(), meta: readLocalTocMeta() },
            { toc: res.data.book_toc ?? {}, meta: res.data.book_toc_meta ?? {} },
          );
          writeLocalToc(merged.toc, merged.meta);
          setBookTocMap(merged.toc);
          if (merged.changedFromRemote) {
            scheduleRemotePatch(merged.toc, merged.meta);
          }
        })
        .catch(() => {
          // 离线或接口异常时静默保留本地数据
        });
    }, 0);

    const onStorage = (e: StorageEvent) => {
      if (e.key === BOOK_TOC_STORAGE_KEY || e.key === BOOK_TOC_META_STORAGE_KEY) {
        setBookTocMap(readLocalToc());
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      cancelled = true;
      window.clearTimeout(initTimer);
      window.removeEventListener('storage', onStorage);
      if (patchTimerRef.current !== null) {
        window.clearTimeout(patchTimerRef.current);
        patchTimerRef.current = null;
      }
    };
  }, [scheduleRemotePatch]);

  const saveBookToc = useCallback(
    (
      bookKey: string,
      chapters: BookTocChapter[],
      legacyTitleKeyToClear?: string | null,
    ) => {
      const cleanKey = normalizeBookTocKey(bookKey);
      if (!cleanKey) return;

      const nowIso = new Date().toISOString();
      const current = readLocalToc();
      const currentMeta = readLocalTocMeta();
      const next: BookTocMap = { ...current };
      const nextMeta: BookTocMetaMap = { ...currentMeta };

      if (chapters.length === 0) {
        delete next[cleanKey];
        nextMeta[cleanKey] = { updatedAt: nowIso, deleted: true };
      } else {
        next[cleanKey] = chapters.slice(0, 200);
        nextMeta[cleanKey] = { updatedAt: nowIso };
      }

      const cleanLegacy = legacyTitleKeyToClear
        ? normalizeBookTocKey(legacyTitleKeyToClear)
        : '';
      if (cleanLegacy && cleanLegacy !== cleanKey && cleanLegacy in next) {
        delete next[cleanLegacy];
        nextMeta[cleanLegacy] = { updatedAt: nowIso, deleted: true };
      }

      const normalizedNext = normalizeBookTocMap(next);
      const normalizedMeta = normalizeBookTocMeta(nextMeta);
      writeLocalToc(normalizedNext, normalizedMeta);
      setBookTocMap(normalizedNext);

      if (!DEMO_MODE) {
        scheduleRemotePatch(normalizedNext, normalizedMeta);
      }
    },
    [scheduleRemotePatch],
  );

  return { bookTocMap, saveBookToc };
}
