'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { clearDraft, readDraft, writeDraft } from '@/lib/v2/draft-store';

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return '';
  }
}

export interface UseDraftPersistOptions<T> {
  key: string;
  value: T;
  enabled?: boolean;
  debounceMs?: number;
  validate?: (data: unknown) => T | null;
  onRestored: (data: T, updatedAt: number | null) => void;
}

export interface UseDraftPersistResult {
  restoredAt: number | null;
  clear: () => void;
  dismissRestored: () => void;
}

/**
 * 统一实时本地草稿保护 Hook：
 * - 首次挂载静默读回合法草稿（兼容 legacy 无版本格式）
 * - 内容变化后防抖写入（默认 300ms）
 * - visibilitychange (hidden) / pagehide / 卸载时立即同步落盘
 */
export function useDraftPersist<T>({
  key,
  value,
  enabled = true,
  debounceMs = 300,
  validate,
  onRestored,
}: UseDraftPersistOptions<T>): UseDraftPersistResult {
  const [restoredAt, setRestoredAt] = useState<number | null>(null);

  const keyRef = useRef(key);
  const valueRef = useRef(value);
  const enabledRef = useRef(enabled);
  const validateRef = useRef(validate);
  const onRestoredRef = useRef(onRestored);

  const hydratedRef = useRef(false);
  const dirtyRef = useRef(false);
  const clearedRef = useRef(false);
  const lastPersistedRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    keyRef.current = key;
    valueRef.current = value;
    enabledRef.current = enabled;
    validateRef.current = validate;
    onRestoredRef.current = onRestored;
  }, [key, value, enabled, validate, onRestored]);

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (typeof window === 'undefined') return;
    if (!enabledRef.current || !dirtyRef.current) return;

    const current = valueRef.current;
    const validator = validateRef.current;
    const normalized = validator ? validator(current) : current;
    dirtyRef.current = false;

    if (normalized === null) {
      clearDraft(window.localStorage, keyRef.current);
      lastPersistedRef.current = safeStringify(current);
      setRestoredAt(null);
      return;
    }

    writeDraft(window.localStorage, keyRef.current, normalized);
    lastPersistedRef.current = safeStringify(current);
  }, []);

  // 首次挂载：读取并静默恢复草稿（StrictMode 双挂载幂等）
  useEffect(() => {
    if (typeof window === 'undefined') return;
    hydratedRef.current = false;
    dirtyRef.current = false;
    clearedRef.current = false;

    const t = window.setTimeout(() => {
      const res = readDraft<unknown>(window.localStorage, key);
      if (res.ok) {
        const validator = validateRef.current;
        const normalized = validator ? validator(res.data) : (res.data as T);
        if (normalized !== null) {
          lastPersistedRef.current = safeStringify(normalized);
          setRestoredAt(res.updatedAt ?? Date.now());
          onRestoredRef.current(normalized, res.updatedAt);
        } else {
          clearDraft(window.localStorage, key);
          lastPersistedRef.current = safeStringify(valueRef.current);
        }
      } else {
        if (res.reason !== 'empty') {
          clearDraft(window.localStorage, key);
        }
        lastPersistedRef.current = safeStringify(valueRef.current);
      }
      hydratedRef.current = true;
    }, 0);

    return () => {
      window.clearTimeout(t);
    };
  }, [key]);

  // 内容变化：防抖落盘
  useEffect(() => {
    if (typeof window === 'undefined') return;
    valueRef.current = value;
    enabledRef.current = enabled;

    if (!hydratedRef.current) return;
    if (!enabled) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      dirtyRef.current = false;
      return;
    }

    const serialized = safeStringify(value);
    if (serialized === lastPersistedRef.current) {
      return;
    }

    const validator = validateRef.current;
    const normalized = validator ? validator(value) : value;

    if (clearedRef.current) {
      if (normalized === null) {
        lastPersistedRef.current = serialized;
        dirtyRef.current = false;
        return;
      }
      clearedRef.current = false;
    }

    dirtyRef.current = true;
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      flush();
    }, debounceMs);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [key, value, enabled, debounceMs, flush]);

  // 切后台 / 离页 / 卸载同步落盘
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flush();
      }
    };
    const onPageHide = () => {
      flush();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      flush();
    };
  }, [flush]);

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    dirtyRef.current = false;
    clearedRef.current = true;
    lastPersistedRef.current = null;
    if (typeof window !== 'undefined') {
      clearDraft(window.localStorage, keyRef.current);
    }
    setRestoredAt(null);
  }, []);

  const dismissRestored = useCallback(() => {
    setRestoredAt(null);
  }, []);

  return { restoredAt, clear, dismissRestored };
}
