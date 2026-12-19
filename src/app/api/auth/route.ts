import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import type { ApiErrorResponse, AuthResponse } from '@/types/compound';
import {
  AUTH_COOKIE_NAME,
  buildSessionCookieConfig,
  checkRequestAuth,
  createSessionToken,
  getConfiguredPin,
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

  // 未配置 APP_ACCESS_PIN 时自动放行（本地开发调试模式）
  if (!configuredPin) {
    return NextResponse.json<AuthResponse>({
      ok: true,
      authenticated: true,
    });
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
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: 'PIN 码错误，请核对后重试',
        code: 'UNAUTHORIZED',
      },
      { status: 401 },
    );
  }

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
