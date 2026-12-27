'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  readStoredTheme,
  setThemePreference,
  toggleThemePreference,
  type AppTheme,
} from './theme-core';

export {
  THEME_COLORS,
  THEME_INIT_INLINE_SCRIPT,
  THEME_STORAGE_KEY,
  applyThemeToDocument,
  normalizeTheme,
  readStoredTheme,
  setThemePreference,
  toggleThemePreference,
  type AppTheme,
} from './theme-core';

const THEME_CHANGE_EVENT = 'compoundos-theme-change';

function subscribeTheme(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onCustom = () => callback();
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === THEME_STORAGE_KEY) {
      const next = readStoredTheme(window.localStorage);
      applyThemeToDocument(next, document);
      callback();
    }
  };
  window.addEventListener(THEME_CHANGE_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

function getThemeSnapshot(): AppTheme {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.theme;
    if (attr === 'dark' || attr === 'light') return attr;
    if (document.documentElement.classList.contains('dark')) return 'dark';
  }
  if (typeof window !== 'undefined') {
    return readStoredTheme(window.localStorage);
  }
  return 'light';
}

function getThemeServerSnapshot(): AppTheme {
  return 'light';
}

export function useAppTheme(): {
  theme: AppTheme;
  isDark: boolean;
  setTheme: (next: AppTheme) => void;
  toggleTheme: () => AppTheme;
} {
  const theme = useSyncExternalStore(
    subscribeTheme,
    getThemeSnapshot,
    getThemeServerSnapshot,
  );

  const setTheme = useCallback((next: AppTheme) => {
    setThemePreference(
      next,
      typeof window !== 'undefined' ? window.localStorage : null,
      typeof document !== 'undefined' ? document : null,
    );
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
    }
  }, []);

  const toggleTheme = useCallback(() => {
    const next = toggleThemePreference(
      getThemeSnapshot(),
      typeof window !== 'undefined' ? window.localStorage : null,
      typeof document !== 'undefined' ? document : null,
    );
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
    }
    return next;
  }, []);

  return {
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleTheme,
  };
}
