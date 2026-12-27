import type { NavTab } from '@/types/compound';

// ============================================================================
// CompoundOS V10 — Sub-Tab Persistence & URL Deep-Link Resolution
// Pure helpers (zero React / server imports) for clean unit testing & hydration.
// ============================================================================

export const SUBTAB_STORAGE_KEY = 'compoundos_v10_subtab_v1';

export type TodaySubTab = 'action' | 'stats';
export type EnglishSubTab = 'warmup' | 'mining' | 'lab';
export type CodingSubTab = 'companion' | 'notes' | 'roadmap' | 'museum';
export type ReadingSubTab = 'today' | 'toc' | 'shelf';
export type FitnessSubTab = 'workout' | 'library' | 'report';
export type VaultSubTab = 'due' | 'archive' | 'weekly';

export interface SubTabMap {
  today: TodaySubTab;
  english: EnglishSubTab;
  coding: CodingSubTab;
  reading: ReadingSubTab;
  fitness: FitnessSubTab;
  vault: VaultSubTab;
}

export const DEFAULT_SUBTABS: SubTabMap = {
  today: 'action',
  english: 'warmup',
  coding: 'companion',
  reading: 'today',
  fitness: 'workout',
  vault: 'due',
};

export const VALID_SUBTABS: { [K in NavTab]: readonly SubTabMap[K][] } = {
  today: ['action', 'stats'],
  english: ['warmup', 'mining', 'lab'],
  coding: ['companion', 'notes', 'roadmap', 'museum'],
  reading: ['today', 'toc', 'shelf'],
  fitness: ['workout', 'library', 'report'],
  vault: ['due', 'archive', 'weekly'],
};

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export function isValidSubTab<K extends NavTab>(
  tab: K,
  value: unknown,
): value is SubTabMap[K] {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return (VALID_SUBTABS[tab] as readonly string[]).includes(trimmed);
}

export function normalizeSavedSubTabs(
  raw: unknown,
): Partial<SubTabMap> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  const result: Partial<SubTabMap> = {};
  (Object.keys(VALID_SUBTABS) as NavTab[]).forEach((tab) => {
    const candidate = obj[tab];
    if (typeof candidate === 'string') {
      const normalized = candidate.trim();
      if (isValidSubTab(tab, normalized)) {
        (result as Record<string, string>)[tab] = normalized;
      }
    }
  });
  return result;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readSavedSubTabs(
  storage: StorageLike | null = getDefaultStorage(),
): Partial<SubTabMap> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(SUBTAB_STORAGE_KEY);
    if (!raw) return {};
    return normalizeSavedSubTabs(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function saveSubTabPreference<K extends NavTab>(
  tab: K,
  subTab: SubTabMap[K],
  storage: StorageLike | null = getDefaultStorage(),
): Partial<SubTabMap> {
  const current = readSavedSubTabs(storage);
  if (!isValidSubTab(tab, subTab)) return current;
  const next: Partial<SubTabMap> = {
    ...current,
    [tab]: subTab,
  };
  if (storage) {
    try {
      storage.setItem(SUBTAB_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors in restricted browsing contexts
    }
  }
  return next;
}

/**
 * Resolve initial sub-tab with strict precedence:
 * 1. Explicit URL `?view=` param (if valid for `tab`)
 * 2. Persisted user preference in localStorage (`compoundos_v10_subtab_v1`)
 * 3. Default sub-tab for `tab`
 */
export function resolveInitialSubTab<K extends NavTab>(params: {
  tab: K;
  urlView?: string | null;
  savedMap?: Partial<SubTabMap>;
  fallback?: SubTabMap[K];
}): SubTabMap[K] {
  const { tab, urlView, savedMap, fallback } = params;
  if (typeof urlView === 'string') {
    const cleanUrlView = urlView.trim().toLowerCase();
    if (isValidSubTab(tab, cleanUrlView)) {
      return cleanUrlView;
    }
  }
  const saved = savedMap?.[tab];
  if (saved && isValidSubTab(tab, saved)) {
    return saved;
  }
  return fallback ?? DEFAULT_SUBTABS[tab];
}

/**
 * Read `?view=` from a query string (e.g. `window.location.search`) only when
 * the URL targets `expectedTab` (or omits `tab` when `expectedTab === 'today'`).
 */
export function readUrlViewForTab<K extends NavTab>(
  search: string,
  expectedTab: K,
): SubTabMap[K] | null {
  try {
    const params = new URLSearchParams(search);
    const rawTab = (params.get('tab') ?? '').trim().toLowerCase();
    const rawDate = (params.get('date') ?? '').trim();
    const inferredTab: NavTab = rawTab
      ? ((Object.keys(VALID_SUBTABS) as NavTab[]).includes(rawTab as NavTab)
          ? (rawTab as NavTab)
          : 'today')
      : /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? 'vault'
        : 'today';

    if (inferredTab !== expectedTab) return null;
    const rawView = (params.get('view') ?? '').trim().toLowerCase();
    return isValidSubTab(expectedTab, rawView) ? rawView : null;
  } catch {
    return null;
  }
}

/**
 * Synchronize `?view=` into the browser URL without losing `?tab=` or `?date=`.
 * Keeps default sub-tab URLs tidy by omitting `?view=` when on the default view.
 */
export function syncSubTabToUrl<K extends NavTab>(
  tab: K,
  subTab: SubTabMap[K],
): void {
  if (typeof window === 'undefined') return;
  try {
    const params = new URLSearchParams(window.location.search);
    if (tab === 'today') {
      params.delete('tab');
    } else {
      params.set('tab', tab);
    }

    if (subTab === DEFAULT_SUBTABS[tab]) {
      params.delete('view');
    } else {
      params.set('view', subTab);
    }

    if (tab === 'vault' && subTab === 'weekly') {
      params.delete('date');
    }

    const qs = params.toString();
    const nextUrl = qs
      ? `${window.location.pathname}?${qs}`
      : window.location.pathname;
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (nextUrl !== currentUrl) {
      window.history.replaceState({ tab, view: subTab }, '', nextUrl);
    }
  } catch {
    // Ignore history errors in sandboxed frames
  }
}
