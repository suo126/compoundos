/**
 * 生成安全的幂等键（优先使用 Web Crypto randomUUID），供 /api/checkout 与 /api/pomodoro 透传 Idempotency-Key。
 */
export function createIdempotencyKey(prefix = 'req'): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'req';
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${cleanPrefix}-${crypto.randomUUID()}`;
  }
  return `${cleanPrefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
