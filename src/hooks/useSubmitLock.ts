'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { createSubmitLock, type SubmitLock } from '@/lib/submit-lock';

export interface UseSubmitLockResult extends SubmitLock {
  /** Whether the owning component is still mounted (safe guard for async callbacks). */
  isMounted: () => boolean;
}

/**
 * Synchronous ref-backed double-submit lock for React form handlers.
 * Unlike React state (`submitting`), `tryLock()` blocks same-tick / rapid-click re-entry immediately,
 * and automatically releases on unmount (StrictMode double-mount safe).
 */
export function useSubmitLock(): UseSubmitLockResult {
  const lockRef = useRef<SubmitLock | null>(null);
  const mountedRef = useRef(true);

  const getLock = useCallback((): SubmitLock => {
    if (lockRef.current === null) {
      lockRef.current = createSubmitLock();
    }
    return lockRef.current;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const lock = getLock();
    return () => {
      mountedRef.current = false;
      lock.release();
    };
  }, [getLock]);

  const tryLock = useCallback(() => {
    if (!mountedRef.current) return false;
    return getLock().tryLock();
  }, [getLock]);

  const release = useCallback(() => {
    getLock().release();
  }, [getLock]);

  const isLocked = useCallback(() => {
    return getLock().isLocked();
  }, [getLock]);

  const isMounted = useCallback(() => {
    return mountedRef.current;
  }, []);

  return useMemo(
    () => ({ tryLock, release, isLocked, isMounted }),
    [tryLock, release, isLocked, isMounted],
  );
}
