'use client';

import { useSyncExternalStore } from 'react';
import {
  DAILY_CORE_PILLARS,
  DEFAULT_DAILY_TARGETS,
  DEFAULT_WORKBENCH_PREFERENCES,
  type DailyTargets,
  type WorkbenchPreferences,
} from '@/types/compound';
import {
  clampInt,
  parseWorkbenchPreferencesJson,
  sanitizeOptionalHttpUrl,
  sanitizeWorkbenchPreferences,
} from '@/lib/preferences-schema';

export {
  parseWorkbenchPreferencesJson,
  sanitizeOptionalHttpUrl,
  sanitizeWorkbenchPreferences,
};

export const WORKBENCH_PREFS_STORAGE_KEY = 'compoundos_workbench_prefs_v1';
export const LOCAL_CORE_SETTINGS_KEY = 'compoundos_local_core_settings_v1';
const LEGACY_AUTO_REST_KEY = 'compoundos_fitness_auto_rest_v1';
const POMODORO_STORAGE_KEY = 'compoundos_pomodoro_v1';
const REST_TIMER_STORAGE_KEY = 'compoundos_fitness_rest_timer_v1';

// ============================================================================
// 1. Reactive Client Preferences Store (useSyncExternalStore)
// ============================================================================

const prefListeners = new Set<() => void>();
let cachedPrefsRaw: string | null | undefined;
let cachedPrefsSnapshot: WorkbenchPreferences = DEFAULT_WORKBENCH_PREFERENCES;

function notifyPrefListeners() {
  for (const listener of prefListeners) {
    listener();
  }
}

function subscribePrefs(callback: () => void): () => void {
  prefListeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (
      e.key === WORKBENCH_PREFS_STORAGE_KEY ||
      e.key === LEGACY_AUTO_REST_KEY
    ) {
      cachedPrefsRaw = undefined;
      callback();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    prefListeners.delete(callback);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

export function getClientWorkbenchPreferences(): WorkbenchPreferences {
  if (typeof window === 'undefined') {
    return DEFAULT_WORKBENCH_PREFERENCES;
  }
  try {
    const raw = window.localStorage.getItem(WORKBENCH_PREFS_STORAGE_KEY);
    const legacyAutoRest = window.localStorage.getItem(LEGACY_AUTO_REST_KEY);
    const cacheKey = `${raw ?? ''}::${legacyAutoRest ?? ''}`;
    if (cacheKey === cachedPrefsRaw) {
      return cachedPrefsSnapshot;
    }
    cachedPrefsRaw = cacheKey;
    if (!raw) {
      const fallback = sanitizeWorkbenchPreferences(
        legacyAutoRest === '1' ? { fitness_auto_rest: true } : undefined,
      );
      cachedPrefsSnapshot = fallback;
      return fallback;
    }
    const parsed = JSON.parse(raw) as unknown;
    cachedPrefsSnapshot = sanitizeWorkbenchPreferences(parsed);
    return cachedPrefsSnapshot;
  } catch {
    return DEFAULT_WORKBENCH_PREFERENCES;
  }
}

function getServerPrefsSnapshot(): WorkbenchPreferences {
  return DEFAULT_WORKBENCH_PREFERENCES;
}

export function useWorkbenchPreferences(): WorkbenchPreferences {
  return useSyncExternalStore(
    subscribePrefs,
    getClientWorkbenchPreferences,
    getServerPrefsSnapshot,
  );
}

export function saveLocalWorkbenchPreferences(
  patch: Partial<WorkbenchPreferences>,
): WorkbenchPreferences {
  const current = getClientWorkbenchPreferences();
  const mergedInput: Record<string, unknown> = {
    ...current,
    ...patch,
    focus_defaults: {
      ...current.focus_defaults,
      ...(patch.focus_defaults ?? {}),
    },
    atomic_cues: {
      ...current.atomic_cues,
      ...(patch.atomic_cues ?? {}),
    },
  };
  const next = sanitizeWorkbenchPreferences(mergedInput, current);

  if (typeof window !== 'undefined') {
    try {
      const serialized = JSON.stringify(next);
      window.localStorage.setItem(WORKBENCH_PREFS_STORAGE_KEY, serialized);
      window.localStorage.setItem(
        LEGACY_AUTO_REST_KEY,
        next.fitness_auto_rest ? '1' : '0',
      );
      cachedPrefsRaw = `${serialized}::${next.fitness_auto_rest ? '1' : '0'}`;
      cachedPrefsSnapshot = next;
    } catch {
      // Ignore storage quota errors
    }
  }
  notifyPrefListeners();
  return next;
}

export function resetLocalWorkbenchPreferences(): WorkbenchPreferences {
  const fresh = sanitizeWorkbenchPreferences(undefined);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(WORKBENCH_PREFS_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_AUTO_REST_KEY);
      cachedPrefsRaw = undefined;
      cachedPrefsSnapshot = fresh;
    } catch {
      // Ignore storage errors
    }
  }
  notifyPrefListeners();
  return fresh;
}

// ============================================================================
// 2. Local Core Settings Fallback (Demo/Offline Support for URL & DailyTargets)
// ============================================================================

export interface LocalCoreSettingsOverride {
  english_site_url?: string;
  daily_targets?: DailyTargets;
}

const coreListeners = new Set<() => void>();
let cachedCoreRaw: string | null | undefined;
let cachedCoreSnapshot: LocalCoreSettingsOverride | null = null;

function subscribeCoreOverride(callback: () => void): () => void {
  coreListeners.add(callback);
  const onStorage = (e: StorageEvent) => {
    if (e.key === LOCAL_CORE_SETTINGS_KEY) {
      cachedCoreRaw = undefined;
      callback();
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    coreListeners.delete(callback);
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}

export function sanitizeLocalCoreSettingsOverride(
  raw: unknown,
): LocalCoreSettingsOverride | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const parsed = raw as Record<string, unknown>;
  const override: LocalCoreSettingsOverride = {};
  if (typeof parsed.english_site_url === 'string' && parsed.english_site_url.trim()) {
    const safeUrl = sanitizeOptionalHttpUrl(parsed.english_site_url);
    if (safeUrl) {
      override.english_site_url = safeUrl;
    }
  }
  if (
    parsed.daily_targets &&
    typeof parsed.daily_targets === 'object' &&
    !Array.isArray(parsed.daily_targets)
  ) {
    const dt = parsed.daily_targets as Record<string, unknown>;
    const targets: DailyTargets = { ...DEFAULT_DAILY_TARGETS };
    for (const pillar of DAILY_CORE_PILLARS) {
      targets[pillar] = clampInt(dt[pillar], 5, 300, DEFAULT_DAILY_TARGETS[pillar]);
    }
    override.daily_targets = targets;
  }
  return Object.keys(override).length > 0 ? override : null;
}

export function getLocalCoreSettingsOverride(): LocalCoreSettingsOverride | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_CORE_SETTINGS_KEY);
    if (raw === cachedCoreRaw) {
      return cachedCoreSnapshot;
    }
    cachedCoreRaw = raw;
    if (!raw) {
      cachedCoreSnapshot = null;
      return null;
    }
    const parsed = JSON.parse(raw) as unknown;
    const override = sanitizeLocalCoreSettingsOverride(parsed);
    if (!override) {
      window.localStorage.removeItem(LOCAL_CORE_SETTINGS_KEY);
      cachedCoreRaw = null;
      cachedCoreSnapshot = null;
      return null;
    }
    cachedCoreSnapshot = override;
    return override;
  } catch {
    try {
      window.localStorage.removeItem(LOCAL_CORE_SETTINGS_KEY);
    } catch {
      // ignore
    }
    cachedCoreRaw = null;
    cachedCoreSnapshot = null;
    return null;
  }
}

function getServerCoreSnapshot(): LocalCoreSettingsOverride | null {
  return null;
}

export function useLocalCoreSettingsOverride(): LocalCoreSettingsOverride | null {
  return useSyncExternalStore(
    subscribeCoreOverride,
    getLocalCoreSettingsOverride,
    getServerCoreSnapshot,
  );
}

export function saveLocalCoreSettingsOverride(
  next: LocalCoreSettingsOverride,
): void {
  if (typeof window === 'undefined') return;
  const sanitized = sanitizeLocalCoreSettingsOverride(next);
  try {
    if (!sanitized) {
      window.localStorage.removeItem(LOCAL_CORE_SETTINGS_KEY);
      cachedCoreRaw = null;
      cachedCoreSnapshot = null;
    } else {
      const raw = JSON.stringify(sanitized);
      window.localStorage.setItem(LOCAL_CORE_SETTINGS_KEY, raw);
      cachedCoreRaw = raw;
      cachedCoreSnapshot = sanitized;
    }
  } catch {
    // Ignore storage quota errors
  }
  for (const listener of coreListeners) {
    listener();
  }
}

export function resetLocalTimersStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(POMODORO_STORAGE_KEY);
    window.localStorage.removeItem(REST_TIMER_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}
