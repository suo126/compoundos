'use client';

import { useCallback, useEffect, useState } from 'react';
import type { NavTab } from '@/types/compound';
import {
  DEFAULT_SUBTABS,
  readSavedSubTabs,
  readUrlViewForTab,
  resolveInitialSubTab,
  saveSubTabPreference,
  syncSubTabToUrl,
  type SubTabMap,
} from '@/lib/subtab-memory';

/**
 * Remember last active sub-tab per top-level pillar in localStorage (`compoundos_v10_subtab_v1`),
 * while strictly prioritizing URL deep links (`?tab=<tab>&view=<subtab>`).
 */
export function useRememberedSubTab<K extends NavTab>(
  tab: K,
  options?: {
    fallback?: SubTabMap[K];
    /** Optional explicit override (e.g. Vault initialView / initialDate / searchFocus) */
    override?: SubTabMap[K] | null;
    /** Skip persisting on initial mount until explicit user interaction or override */
    syncUrl?: boolean;
  },
): [SubTabMap[K], (next: SubTabMap[K]) => void] {
  const fallback = options?.fallback ?? DEFAULT_SUBTABS[tab];
  const override = options?.override ?? null;
  const syncUrl = options?.syncUrl ?? true;

  const [value, setValue] = useState<SubTabMap[K]>(() => {
    if (override) return override;
    if (typeof window === 'undefined') return fallback;
    const urlView = readUrlViewForTab(window.location.search, tab);
    const savedMap = readSavedSubTabs();
    return resolveInitialSubTab({ tab, urlView, savedMap, fallback });
  });

  // Keep browser Back/Forward (?tab=&view=) in sync
  useEffect(() => {
    const onPopState = () => {
      const urlView = readUrlViewForTab(window.location.search, tab);
      if (urlView) {
        setValue(urlView);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [tab]);

  const setSubTab = useCallback(
    (next: SubTabMap[K]) => {
      setValue(next);
      saveSubTabPreference(tab, next);
      if (syncUrl) {
        syncSubTabToUrl(tab, next);
      }
    },
    [syncUrl, tab],
  );

  return [value, setSubTab];
}
