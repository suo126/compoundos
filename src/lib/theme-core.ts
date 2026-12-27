// Pure, framework-agnostic theme logic (shared by Server layout, Client hooks, and Node unit tests)

export type AppTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'compoundos-theme';

export const THEME_COLORS: Readonly<Record<AppTheme, string>> = {
  light: '#F6F7F4',
  dark: '#0D1117',
};

export interface ThemeStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

export interface ThemeMetaLike {
  setAttribute: (name: string, value: string) => void;
}

export interface ThemeDocumentLike {
  documentElement: {
    classList: {
      toggle: (token: string, force?: boolean) => boolean | void;
    };
    dataset: Record<string, string | undefined>;
  };
  querySelectorAll?: (selector: string) => Iterable<ThemeMetaLike>;
  createElement?: (tagName: 'meta') => ThemeMetaLike;
  head?: {
    appendChild(node: never): unknown;
  };
}

export function normalizeTheme(raw: unknown): AppTheme {
  if (typeof raw === 'string' && raw.trim().toLowerCase() === 'dark') {
    return 'dark';
  }
  return 'light';
}

export function readStoredTheme(
  storage?: ThemeStorageLike | null,
): AppTheme {
  if (!storage) return 'light';
  try {
    return normalizeTheme(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'light';
  }
}

export function applyThemeToDocument(
  theme: AppTheme,
  doc?: ThemeDocumentLike | null,
): AppTheme {
  const resolved = normalizeTheme(theme);
  if (!doc) return resolved;

  const isDark = resolved === 'dark';
  doc.documentElement.classList.toggle('dark', isDark);
  doc.documentElement.dataset.theme = resolved;

  const color = THEME_COLORS[resolved];
  if (typeof doc.querySelectorAll === 'function') {
    let updated = 0;
    for (const meta of doc.querySelectorAll('meta[name="theme-color"]')) {
      meta.setAttribute('content', color);
      updated += 1;
    }
    if (
      updated === 0 &&
      typeof doc.createElement === 'function' &&
      doc.head &&
      typeof doc.head.appendChild === 'function'
    ) {
      const meta = doc.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      meta.setAttribute('content', color);
      (doc.head.appendChild as (node: ThemeMetaLike) => unknown)(meta);
    }
  }

  return resolved;
}

export function setThemePreference(
  theme: AppTheme,
  storage?: ThemeStorageLike | null,
  doc?: ThemeDocumentLike | null,
): AppTheme {
  const resolved = normalizeTheme(theme);
  if (storage) {
    try {
      storage.setItem(THEME_STORAGE_KEY, resolved);
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }
  return applyThemeToDocument(resolved, doc);
}

export function toggleThemePreference(
  current: AppTheme,
  storage?: ThemeStorageLike | null,
  doc?: ThemeDocumentLike | null,
): AppTheme {
  const next: AppTheme = normalizeTheme(current) === 'dark' ? 'light' : 'dark';
  return setThemePreference(next, storage, doc);
}

/**
 * Minimal anti-flicker inline script for <head> in root layout.
 * Runs synchronously before first paint: defaults to light unless localStorage['compoundos-theme'] === 'dark'.
 */
export const THEME_INIT_INLINE_SCRIPT =
  `(function(){try{var t=localStorage.getItem('${THEME_STORAGE_KEY}')==='dark'?'dark':'light';var d=document.documentElement;d.classList.toggle('dark',t==='dark');d.dataset.theme=t;var c=t==='dark'?'${THEME_COLORS.dark}':'${THEME_COLORS.light}';var ms=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<ms.length;i++){ms[i].setAttribute('content',c);}if(!ms.length){var m=document.createElement('meta');m.setAttribute('name','theme-color');m.setAttribute('content',c);document.head.appendChild(m);}}catch(e){}})();`;
