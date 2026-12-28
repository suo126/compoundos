import crypto from 'node:crypto';
import {
  AUTH_RATE_LIMIT_MAX_ATTEMPTS,
  AUTH_RATE_LIMIT_WINDOW_MS,
  SESSION_VERSION_SETTING_KEY,
  checkPinRateLimit,
  clearPinFailures,
  markSessionVersionSynced,
  recordPinFailure,
  syncPersistentSessionVersion,
} from '@/lib/auth';
import { getSupabaseClient } from '@/lib/supabase';

export { syncPersistentSessionVersion };

function hashClientIp(ip: string): string {
  const salt = process.env.APP_SESSION_SECRET?.trim() || 'compoundos-rl';
  return crypto
    .createHmac('sha256', salt)
    .update(ip, 'utf8')
    .digest('hex');
}

function isMissingRateLimitTableError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = err.code ?? '';
  const msg = (err.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('auth_rate_limits') && (msg.includes('does not exist') || msg.includes('schema cache'))
  );
}

/**
 * 递增全局会话版本号（用于“退出所有设备”强制吊销全部旧 Token）。
 */
export async function bumpPersistentSessionVersion(): Promise<number> {
  const current = await syncPersistentSessionVersion(true);
  const next = current + 1;
  markSessionVersionSynced(next);

  const supabase = getSupabaseClient();
  if (supabase) {
    try {
      await supabase.from('app_settings').upsert(
        {
          key: SESSION_VERSION_SETTING_KEY,
          value: String(next),
        },
        { onConflict: 'key' },
      );
    } catch {
      // 保留内存递增结果，避免阻断退出流程
    }
  }

  return next;
}

/**
 * 持久化 PIN 限流检查（优先读取 Supabase auth_rate_limits 跨 Workers isolate 共享；未建表时平滑降级到内存桶）。
 */
export async function checkPinRateLimitPersistent(
  ip: string,
  now = Date.now(),
): Promise<{
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}> {
  const mem = checkPinRateLimit(ip, now);
  if (!mem.allowed) return mem;

  const supabase = getSupabaseClient();
  if (!supabase) return mem;

  try {
    const ipHash = hashClientIp(ip);
    const { data, error } = await supabase
      .from('auth_rate_limits')
      .select('attempts, blocked_until')
      .eq('ip_hash', ipHash)
      .maybeSingle();

    if (error) {
      if (!isMissingRateLimitTableError(error)) {
        console.error('[auth-store] checkPinRateLimitPersistent error:', error.message);
      }
      return mem;
    }

    if (!data) {
      return mem;
    }

    const blockedUntil = data.blocked_until ? Date.parse(String(data.blocked_until)) : 0;
    if (Number.isFinite(blockedUntil) && blockedUntil > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((blockedUntil - now) / 1000)),
        remaining: 0,
      };
    }

    const rawAttempts = Array.isArray(data.attempts) ? data.attempts : [];
    const recent = rawAttempts
      .map((v) => Number(v))
      .filter((t) => Number.isFinite(t) && now - t <= AUTH_RATE_LIMIT_WINDOW_MS);
    const remaining = Math.max(0, AUTH_RATE_LIMIT_MAX_ATTEMPTS - recent.length);
    return {
      allowed: remaining > 0,
      retryAfterSeconds: remaining > 0 ? 0 : Math.ceil(AUTH_RATE_LIMIT_WINDOW_MS / 1000),
      remaining: Math.min(remaining, mem.remaining),
    };
  } catch {
    return mem;
  }
}

export async function recordPinFailurePersistent(
  ip: string,
  now = Date.now(),
): Promise<{
  blocked: boolean;
  retryAfterSeconds: number;
  remaining: number;
}> {
  const mem = recordPinFailure(ip, now);
  const supabase = getSupabaseClient();
  if (!supabase) return mem;

  try {
    const ipHash = hashClientIp(ip);
    const { data, error } = await supabase
      .from('auth_rate_limits')
      .select('attempts, blocked_until')
      .eq('ip_hash', ipHash)
      .maybeSingle();

    if (error && isMissingRateLimitTableError(error)) {
      return mem;
    }

    const rawAttempts = Array.isArray(data?.attempts) ? data.attempts : [];
    const recent = rawAttempts
      .map((v) => Number(v))
      .filter((t) => Number.isFinite(t) && now - t <= AUTH_RATE_LIMIT_WINDOW_MS);
    recent.push(now);

    const blocked = recent.length >= AUTH_RATE_LIMIT_MAX_ATTEMPTS;
    const blockedUntilIso = blocked
      ? new Date(now + AUTH_RATE_LIMIT_WINDOW_MS).toISOString()
      : null;

    await supabase.from('auth_rate_limits').upsert(
      {
        ip_hash: ipHash,
        attempts: recent,
        blocked_until: blockedUntilIso,
      },
      { onConflict: 'ip_hash' },
    );

    if (blocked) {
      return {
        blocked: true,
        retryAfterSeconds: Math.ceil(AUTH_RATE_LIMIT_WINDOW_MS / 1000),
        remaining: 0,
      };
    }

    return {
      blocked: mem.blocked,
      retryAfterSeconds: mem.retryAfterSeconds,
      remaining: Math.min(
        mem.remaining,
        Math.max(0, AUTH_RATE_LIMIT_MAX_ATTEMPTS - recent.length),
      ),
    };
  } catch {
    return mem;
  }
}

export async function clearPinFailuresPersistent(ip: string): Promise<void> {
  clearPinFailures(ip);
  const supabase = getSupabaseClient();
  if (!supabase) return;

  try {
    const ipHash = hashClientIp(ip);
    await supabase.from('auth_rate_limits').delete().eq('ip_hash', ipHash);
  } catch {
    // ignore cleanup failure
  }
}
