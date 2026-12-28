/**
 * Synchronous re-entrancy / double-submit lock (pure module, zero React/DOM deps).
 * Prevents concurrent rapid clicks or Enter-key double submits before React state flushes.
 */

export interface SubmitLock {
  /** Atomically acquire the lock; returns true if acquired, false if already locked. */
  tryLock: () => boolean;
  /** Release the lock so subsequent attempts can proceed. */
  release: () => void;
  /** Read current lock state synchronously. */
  isLocked: () => boolean;
}

export function createSubmitLock(): SubmitLock {
  let locked = false;

  return {
    tryLock() {
      if (locked) return false;
      locked = true;
      return true;
    },
    release() {
      locked = false;
    },
    isLocked() {
      return locked;
    },
  };
}
