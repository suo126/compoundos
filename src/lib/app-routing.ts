import type { NavTab } from '@/types/compound';
import { isValidSubTab, type VaultSubTab } from './subtab-memory';

export const VALID_NAV_TABS = new Set<NavTab>([
  'today',
  'english',
  'coding',
  'reading',
  'fitness',
  'vault',
]);

export interface ParsedRouteState {
  tab: NavTab;
  view: string | null;
  vaultView: VaultSubTab | null;
  date: string | null;
  focusReviews: boolean;
  sharePreset: string | null;
}

/**
 * Pure URL parser (testable without browser globals when search/hash are provided).
 */
export function parseRouteParams(
  search: string,
  hash = '',
): ParsedRouteState {
  const params = new URLSearchParams(search);
  const rawTab = (params.get('tab') ?? '').trim().toLowerCase() as NavTab;
  const rawDate = (params.get('date') ?? '').trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null;
  const tab: NavTab = VALID_NAV_TABS.has(rawTab)
    ? rawTab
    : date
      ? 'vault'
      : 'today';
  const rawView = (params.get('view') ?? '').trim().toLowerCase() || null;
  const vaultView: VaultSubTab | null = isValidSubTab('vault', rawView)
    ? rawView
    : null;
  const focusReviews =
    params.get('focus') === 'reviews' || hash === '#review-blind-box';
  const shareTitle = params.get('share_title')?.trim() ?? '';
  const shareText = params.get('share_text')?.trim() ?? '';
  const shareUrl = params.get('share_url')?.trim() ?? '';
  const shareParts = [shareTitle, shareText, shareUrl].filter(Boolean);
  const sharePreset = shareParts.length > 0 ? shareParts.join('\n') : null;
  return { tab, view: rawView, vaultView, date, focusReviews, sharePreset };
}

export function readRouteFromUrl(): ParsedRouteState {
  if (typeof window === 'undefined') {
    return {
      tab: 'today',
      view: null,
      vaultView: null,
      date: null,
      focusReviews: false,
      sharePreset: null,
    };
  }
  return parseRouteParams(window.location.search, window.location.hash);
}

export function buildRouteUrl(
  pathname: string,
  tab: NavTab,
  options?: { view?: string | null; date?: string | null },
): string {
  const params = new URLSearchParams();
  if (tab !== 'today') {
    params.set('tab', tab);
  }
  if (options?.view && isValidSubTab(tab, options.view)) {
    if (
      !(tab === 'today' && options.view === 'action') &&
      !(tab === 'vault' && options.view === 'due')
    ) {
      params.set('view', options.view);
    }
  }
  if (tab === 'vault' && options?.date) {
    params.set('date', options.date);
  }
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

export function pushRouteToUrl(
  tab: NavTab,
  options?: { view?: string | null; date?: string | null },
  replace = false,
): void {
  if (typeof window === 'undefined') return;
  const nextUrl = buildRouteUrl(window.location.pathname, tab, options);
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (nextUrl === currentUrl) return;
  try {
    if (replace) {
      window.history.replaceState({ tab, options }, '', nextUrl);
    } else {
      window.history.pushState({ tab, options }, '', nextUrl);
    }
  } catch {
    // ignore history errors in sandboxed iframes
  }
}
