'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DEMO_MODE, fetchCardLinks, saveCardLinks } from '@/lib/v2/client';
import {
  CARD_LINKS_STORAGE_KEY,
  makeCardLink,
  mergeCardLinks,
  normalizeCardLinks,
  toggleCardLink,
  type CardLink,
} from '@/lib/v2/card-echo';
import { useSubmitLock } from '@/hooks/useSubmitLock';
import type { ToastTone } from './context';

function readLocalCardLinks(): CardLink[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CARD_LINKS_STORAGE_KEY);
    if (!raw) return [];
    return normalizeCardLinks(JSON.parse(raw));
  } catch {
    return [];
  }
}

function writeLocalCardLinks(links: CardLink[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CARD_LINKS_STORAGE_KEY,
      JSON.stringify(normalizeCardLinks(links)),
    );
  } catch {
    // ignore storage quota errors
  }
}

let sharedLinks: CardLink[] | null = null;
let hasLoadedRemote = false;
let pendingRemoteSync = false;
const subscribers = new Set<(links: CardLink[]) => void>();

function publishLinks(next: CardLink[]): void {
  sharedLinks = next;
  for (const listener of subscribers) {
    try {
      listener(next);
    } catch {
      // isolate listener errors
    }
  }
}

/**
 * 知识卡片双向手动关联 Hook：
 * - 初次挂载先同步读 localStorage 镜像避免闪烁，再拉取远端并与本地镜像合并
 * - 切换关联先乐观更新，断网时保留乐观态并写本地镜像，联网后自动回写云端
 */
export function useCardLinks(toast?: (message: string, tone?: ToastTone) => void) {
  const [links, setLinks] = useState<CardLink[]>(() =>
    sharedLinks !== null ? sharedLinks : readLocalCardLinks(),
  );
  const [saving, setSaving] = useState(false);
  const lock = useSubmitLock();
  const linksRef = useRef(links);

  useEffect(() => {
    linksRef.current = links;
  }, [links]);

  useEffect(() => {
    const listener = (next: CardLink[]) => setLinks(next);
    subscribers.add(listener);
    return () => {
      subscribers.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (hasLoadedRemote) return;
    hasLoadedRemote = true;
    let cancelled = false;
    void fetchCardLinks().then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        const local = readLocalCardLinks();
        publishLinks(local);
        return;
      }
      const local = readLocalCardLinks();
      const merged = mergeCardLinks(res.data.links, local);
      publishLinks(merged);
      writeLocalCardLinks(merged);
      if (
        !DEMO_MODE &&
        res.data.configured !== false &&
        (pendingRemoteSync || merged.length > res.data.links.length)
      ) {
        void saveCardLinks(merged).then((syncRes) => {
          if (cancelled) return;
          if (syncRes.ok) {
            pendingRemoteSync = false;
            publishLinks(syncRes.data.links);
            writeLocalCardLinks(syncRes.data.links);
          }
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (DEMO_MODE) return;
    const onOnline = () => {
      if (!pendingRemoteSync) return;
      const latest = sharedLinks ?? readLocalCardLinks();
      void saveCardLinks(latest).then((res) => {
        if (res.ok) {
          pendingRemoteSync = false;
          publishLinks(res.data.links);
          writeLocalCardLinks(res.data.links);
        }
      });
    };
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const toggle = useCallback(
    async (id1: string, id2: string) => {
      if (makeCardLink(id1, id2) === null) return;
      if (!lock.tryLock()) return;
      const prev = linksRef.current;
      const { links: next } = toggleCardLink(prev, id1, id2);
      setSaving(true);
      publishLinks(next);
      try {
        const res = await saveCardLinks(next);
        if (res.ok) {
          pendingRemoteSync = false;
          publishLinks(res.data.links);
          writeLocalCardLinks(res.data.links);
          return;
        }
        if (res.code === 'NETWORK' || res.status === 0) {
          pendingRemoteSync = true;
          writeLocalCardLinks(next);
          toast?.('已存本机，稍后同步', 'neutral');
          return;
        }
        publishLinks(prev);
        writeLocalCardLinks(prev);
        toast?.(`保存关联失败：${res.error}`, 'error');
      } finally {
        setSaving(false);
        lock.release();
      }
    },
    [lock, toast],
  );

  return { links, saving, toggle };
}
