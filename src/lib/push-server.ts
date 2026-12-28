import type { ApiErrorResponse } from '@/types/compound';
import { NextResponse } from 'next/server';

// ============================================================================
// iOS PWA Web Push — server-side configuration & companion Worker client
// ============================================================================

const ALLOWED_PUSH_HOST_SUFFIXES = [
  '.push.apple.com',
  'fcm.googleapis.com',
  'android.googleapis.com',
  '.push.services.mozilla.com',
  '.notify.windows.com',
  '.push.samsungosp.com',
];

export function isAllowedPushEndpoint(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port !== '' && parsed.port !== '443') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) =>
      suffix.startsWith('.') ? host.endsWith(suffix) : host === suffix,
    );
  } catch {
    return false;
  }
}

export interface PushServerConfig {
  vapidPublicKey: string | null;
  schedulerUrl: string | null;
  schedulerToken: string | null;
  vapidConfigured: boolean;
  schedulerConfigured: boolean;
  enabled: boolean;
}

export function getPushServerConfig(): PushServerConfig {
  const vapidPublicKey = process.env.VAPID_PUBLIC_KEY?.trim() || null;
  const schedulerUrl =
    process.env.PUSH_SCHEDULER_URL?.trim().replace(/\/+$/, '') || null;
  const schedulerToken = process.env.PUSH_SCHEDULER_TOKEN?.trim() || null;

  const vapidConfigured = Boolean(vapidPublicKey);
  const schedulerConfigured = Boolean(schedulerUrl && schedulerToken);

  return {
    vapidPublicKey,
    schedulerUrl,
    schedulerToken,
    vapidConfigured,
    schedulerConfigured,
    enabled: vapidConfigured && schedulerConfigured,
  };
}

export function isMissingPushTableError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false;
  const code = String(error.code ?? '');
  if (code === '42P01' || code === 'PGRST205') return true;
  const message = String(error.message ?? '');
  return (
    /push_subscriptions/i.test(message) &&
    /(does not exist|schema cache|not find the table)/i.test(message)
  );
}

export function pushMigrationRequiredResponse(): NextResponse<ApiErrorResponse> {
  return NextResponse.json<ApiErrorResponse>(
    {
      ok: false,
      error:
        '数据库尚未初始化 push_subscriptions 表，请先在 Supabase SQL Editor 执行 supabase/migration_v3_push.sql。',
      code: 'MIGRATION_REQUIRED',
    },
    { status: 503 },
  );
}

export function pushNotConfiguredResponse(
  hint = '请在 Cloudflare Worker 配置 VAPID_PUBLIC_KEY、PUSH_SCHEDULER_URL 与 PUSH_SCHEDULER_TOKEN。',
): NextResponse<ApiErrorResponse> {
  return NextResponse.json<ApiErrorResponse>(
    {
      ok: false,
      error: `后台推送服务尚未配置：${hint}`,
      code: 'PUSH_NOT_CONFIGURED',
    },
    { status: 503 },
  );
}

export type SchedulerCallResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string; unreachable?: boolean };

/**
 * Call the companion push-scheduler Worker (HTTP + Bearer shared secret).
 * All VAPID private key operations stay inside the companion Worker.
 */
export async function callPushScheduler<T>(
  path: string,
  init: { method: string; body?: unknown },
): Promise<SchedulerCallResult<T>> {
  const cfg = getPushServerConfig();
  if (!cfg.schedulerUrl || !cfg.schedulerToken) {
    return {
      ok: false,
      status: 503,
      error: 'PUSH_SCHEDULER_URL / PUSH_SCHEDULER_TOKEN 尚未配置',
    };
  }

  try {
    const res = await fetch(`${cfg.schedulerUrl}${path}`, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${cfg.schedulerToken}`,
        ...(init.body !== undefined
          ? { 'Content-Type': 'application/json' }
          : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(8000),
      cache: 'no-store',
    });

    const data = (await res.json().catch(() => null)) as
      | (T & { error?: string })
      | null;

    if (!res.ok || data === null) {
      const errorMessage =
        data && typeof data === 'object' && typeof data.error === 'string'
          ? data.error
          : `推送调度器返回 HTTP ${res.status}`;
      return {
        ok: false,
        status: res.status >= 400 && res.status < 600 ? res.status : 502,
        error: errorMessage,
      };
    }

    return { ok: true, status: res.status, data: data as T };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: `无法连接推送调度器：${err instanceof Error ? err.message : '网络错误'}`,
      unreachable: true,
    };
  }
}
