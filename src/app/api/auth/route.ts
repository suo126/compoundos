import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { ApiErrorResponse, AuthResponse } from '@/types/compound';
import {
  buildClearSessionCookieConfigs,
  buildSessionCookieConfig,
  checkRequestAuth,
  createSessionToken,
  getClientIp,
  getConfiguredPin,
  getProductionLockoutReason,
  verifyPin,
} from '@/lib/auth';
import {
  bumpPersistentSessionVersion,
  checkPinRateLimitPersistent,
  clearPinFailuresPersistent,
  recordPinFailurePersistent,
  syncPersistentSessionVersion,
} from '@/lib/auth-store';

const authBodySchema = z.object({
  pin: z.string({ error: '请输入访问 PIN 码' }).trim().min(1, 'PIN 码不能为空').max(128),
});

/**
 * GET /api/auth — 检查当前访问状态（并同步服务端最新会话版本号）
 */
export async function GET(request: NextRequest) {
  await syncPersistentSessionVersion();
  const status = checkRequestAuth(request);
  const body: AuthResponse & {
    pin_required: boolean;
    misconfigured?: boolean;
  } = {
    ok: true,
    authenticated: status.authenticated,
    pin_required: status.pinRequired,
    ...(status.expiresAt ? { expires_at: status.expiresAt } : {}),
    ...(status.misconfigured ? { misconfigured: true } : {}),
  };
  return NextResponse.json(body, { headers: { 'Cache-Control': 'no-store' } });
}

/**
 * POST /api/auth — 校验 PIN 码（跨实例持久化限流）并签发 v3 HttpOnly 会话 Cookie
 */
export async function POST(request: NextRequest) {
  const lockoutReason = getProductionLockoutReason();
  if (lockoutReason) {
    const errorMsg =
      lockoutReason === 'MISSING_SESSION_SECRET'
        ? '服务端生产环境尚未配置 ≥32 字符的 APP_SESSION_SECRET，已触发安全锁定。'
        : '服务端生产环境尚未配置 APP_ACCESS_PIN，已触发安全锁定。';
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: errorMsg,
        code: 'AUTH_NOT_CONFIGURED',
      },
      { status: 503 },
    );
  }

  const configuredPin = getConfiguredPin();
  if (!configuredPin) {
    return NextResponse.json<AuthResponse>({
      ok: true,
      authenticated: true,
    });
  }

  const clientIp = getClientIp(request);
  const rateLimit = await checkPinRateLimitPersistent(clientIp);
  if (!rateLimit.allowed) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: `PIN 码尝试次数过多，请 ${Math.ceil(rateLimit.retryAfterSeconds / 60)} 分钟后再试`,
        code: 'RATE_LIMITED',
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rateLimit.retryAfterSeconds) },
      },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '请求体必须是有效的 JSON 格式',
        code: 'INVALID_JSON',
      },
      { status: 400 },
    );
  }

  const parsed = authBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '请提供有效的访问 PIN 码',
        code: 'VALIDATION_ERROR',
        details: z.flattenError(parsed.error),
      },
      { status: 400 },
    );
  }

  if (!verifyPin(parsed.data.pin)) {
    const failure = await recordPinFailurePersistent(clientIp);
    if (failure.blocked) {
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: '连续输错次数过多，登录已临时锁定 15 分钟',
          code: 'RATE_LIMITED',
        },
        {
          status: 429,
          headers: { 'Retry-After': String(failure.retryAfterSeconds) },
        },
      );
    }
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: `PIN 码错误，请核对后重试（剩余尝试 ${failure.remaining} 次）`,
        code: 'UNAUTHORIZED',
      },
      { status: 401 },
    );
  }

  await clearPinFailuresPersistent(clientIp);
  const sessionVersion = await syncPersistentSessionVersion(true);
  const session = createSessionToken(configuredPin, sessionVersion);
  const response = NextResponse.json<AuthResponse>(
    {
      ok: true,
      authenticated: true,
      expires_at: session.expiresAt,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );

  response.cookies.set(
    buildSessionCookieConfig(session.token, session.maxAgeSeconds, request),
  );
  return response;
}

/**
 * DELETE /api/auth — 退出登录并清除 HttpOnly Cookie；传 ?all=1 时（需已认证）吊销全部设备会话。
 */
export async function DELETE(request: NextRequest) {
  const revokeAll = request.nextUrl.searchParams.get('all') === '1';
  let revokedAll = false;

  if (revokeAll) {
    await syncPersistentSessionVersion(true);
    const status = checkRequestAuth(request);
    if (status.authenticated) {
      await bumpPersistentSessionVersion();
      revokedAll = true;
    }
  }

  const response = NextResponse.json<AuthResponse & { revoked_all?: boolean }>(
    {
      ok: true,
      authenticated: false,
      ...(revokedAll ? { revoked_all: true } : {}),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );

  for (const cookieCfg of buildClearSessionCookieConfigs(request)) {
    response.cookies.set(cookieCfg);
  }
  return response;
}
