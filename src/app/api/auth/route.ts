import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { ApiErrorResponse, AuthResponse } from '@/types/compound';
import {
  AUTH_COOKIE_NAME,
  buildSessionCookieConfig,
  checkPinRateLimit,
  checkRequestAuth,
  clearPinFailures,
  createSessionToken,
  getClientIp,
  getConfiguredPin,
  isProductionUnconfiguredLockout,
  recordPinFailure,
  verifyPin,
} from '@/lib/auth';

const authBodySchema = z.object({
  pin: z.string({ error: '请输入访问 PIN 码' }).trim().min(1, 'PIN 码不能为空'),
});

/**
 * GET /api/auth — 检查当前访问状态（未配置 APP_ACCESS_PIN 时自动返回 authenticated: true）
 */
export async function GET(request: NextRequest) {
  const status = checkRequestAuth(request);
  const body: AuthResponse & { pin_required: boolean } = {
    ok: true,
    authenticated: status.authenticated,
    pin_required: status.pinRequired,
    ...(status.expiresAt ? { expires_at: status.expiresAt } : {}),
  };
  return NextResponse.json(body);
}

/**
 * POST /api/auth — 校验 PIN 码并签发 HttpOnly 会话 Cookie
 */
export async function POST(request: NextRequest) {
  const configuredPin = getConfiguredPin();

  // 生产非本机漏配 PIN 时 Fail-Closed，避免裸奔暴露全库
  if (!configuredPin) {
    if (isProductionUnconfiguredLockout(request)) {
      return NextResponse.json<ApiErrorResponse>(
        {
          ok: false,
          error: '服务端生产环境尚未配置 APP_ACCESS_PIN，已触发安全锁定。',
          code: 'AUTH_NOT_CONFIGURED',
        },
        { status: 503 },
      );
    }
    return NextResponse.json<AuthResponse>({
      ok: true,
      authenticated: true,
    });
  }

  const clientIp = getClientIp(request);
  const rateLimit = checkPinRateLimit(clientIp);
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
    const failure = recordPinFailure(clientIp);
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

  clearPinFailures(clientIp);
  const session = createSessionToken(configuredPin);
  const response = NextResponse.json<AuthResponse>({
    ok: true,
    authenticated: true,
    expires_at: session.expiresAt,
  });

  response.cookies.set(buildSessionCookieConfig(session.token, session.maxAgeSeconds));
  return response;
}

/**
 * DELETE /api/auth — 退出登录并清除 HttpOnly Cookie
 */
export async function DELETE() {
  const response = NextResponse.json<AuthResponse>({
    ok: true,
    authenticated: false,
  });
  response.cookies.set({
    name: AUTH_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return response;
}
