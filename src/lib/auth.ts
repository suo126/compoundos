import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import type { ApiErrorResponse } from '@/types/compound';

export const AUTH_COOKIE_NAME = 'compoundos_session';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

const TOKEN_NAMESPACE = 'compoundos-v1-session';

/**
 * 读取服务端配置的访问 PIN 码；未配置或为空白字符串时返回 null（自动放行模式）。
 */
export function getConfiguredPin(): string | null {
  const raw = process.env.APP_ACCESS_PIN?.trim();
  return raw && raw.length > 0 ? raw : null;
}

/**
 * 是否启用了 PIN 码访问保护。
 */
export function isAuthEnabled(): boolean {
  return getConfiguredPin() !== null;
}

/**
 * 使用 SHA-256 归一化后做常量时间比较，避免长度泄露与 timingSafeEqual 抛错。
 */
function timingSafeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signExpiresAt(expiresAtMs: number, pin: string): string {
  return crypto
    .createHmac('sha256', pin)
    .update(`${TOKEN_NAMESPACE}:${expiresAtMs}`)
    .digest('hex');
}

/**
 * 基于当前 APP_ACCESS_PIN 签发无状态 HMAC 会话 Token。
 */
export function createSessionToken(pin: string): {
  token: string;
  expiresAt: string;
  maxAgeSeconds: number;
} {
  const expiresAtMs = Date.now() + SESSION_TTL_SECONDS * 1000;
  const signature = signExpiresAt(expiresAtMs, pin);
  return {
    token: `${expiresAtMs}.${signature}`,
    expiresAt: new Date(expiresAtMs).toISOString(),
    maxAgeSeconds: SESSION_TTL_SECONDS,
  };
}

/**
 * 校验无状态签名会话 Token 的完整性与有效期。
 */
export function verifySessionToken(
  token: string,
  pin: string,
): { valid: boolean; expiresAt?: string } {
  const trimmed = token.trim();
  const dotIndex = trimmed.indexOf('.');
  if (dotIndex <= 0 || dotIndex === trimmed.length - 1) {
    return { valid: false };
  }

  const expiresPart = trimmed.slice(0, dotIndex);
  const sigPart = trimmed.slice(dotIndex + 1);
  if (!/^\d+$/.test(expiresPart) || !/^[a-f0-9]{64}$/i.test(sigPart)) {
    return { valid: false };
  }

  const expiresAtMs = Number(expiresPart);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
    return { valid: false };
  }

  const expectedSig = signExpiresAt(expiresAtMs, pin);
  if (!timingSafeEqualString(sigPart.toLowerCase(), expectedSig.toLowerCase())) {
    return { valid: false };
  }

  return {
    valid: true,
    expiresAt: new Date(expiresAtMs).toISOString(),
  };
}

/**
 * 校验用户输入的明文 PIN 码。
 */
export function verifyPin(candidatePin: string): boolean {
  const configuredPin = getConfiguredPin();
  if (!configuredPin) {
    return true;
  }
  return timingSafeEqualString(candidatePin.trim(), configuredPin);
}

function getCookieValue(request: NextRequest | Request, name: string): string | null {
  if ('cookies' in request && typeof request.cookies?.get === 'function') {
    const val = request.cookies.get(name)?.value;
    if (val) return val;
  }

  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;

  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    if (key === name) {
      const rawVal = part.slice(eqIndex + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

function getHeaderToken(request: NextRequest | Request): string | null {
  const authHeader = request.headers.get('authorization')?.trim();
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (bearer) return bearer;
  }

  const pinHeader =
    request.headers.get('x-access-pin')?.trim() ??
    request.headers.get('x-compoundos-token')?.trim() ??
    request.headers.get('x-api-token')?.trim();

  return pinHeader && pinHeader.length > 0 ? pinHeader : null;
}

export interface AuthCheckResult {
  authenticated: boolean;
  pinRequired: boolean;
  expiresAt?: string;
}

/**
 * 检验当前 HTTP 请求是否通过认证：
 * 1. 未设置 APP_ACCESS_PIN：自动放行（本地开发调试友好）。
 * 2. 已设置 APP_ACCESS_PIN：校验 HttpOnly Cookie 或请求头 Token（支持签名 Token 或原始 PIN）。
 */
export function checkRequestAuth(request: NextRequest | Request): AuthCheckResult {
  const configuredPin = getConfiguredPin();
  if (!configuredPin) {
    return { authenticated: true, pinRequired: false };
  }

  // 1) 优先校验 HttpOnly Cookie
  const cookieToken = getCookieValue(request, AUTH_COOKIE_NAME);
  if (cookieToken) {
    const verified = verifySessionToken(cookieToken, configuredPin);
    if (verified.valid) {
      return {
        authenticated: true,
        pinRequired: true,
        expiresAt: verified.expiresAt,
      };
    }
  }

  // 2) 校验请求头 Token（Authorization: Bearer <token|pin> 或 x-access-pin）
  const headerToken = getHeaderToken(request);
  if (headerToken) {
    const verified = verifySessionToken(headerToken, configuredPin);
    if (verified.valid) {
      return {
        authenticated: true,
        pinRequired: true,
        expiresAt: verified.expiresAt,
      };
    }
    if (timingSafeEqualString(headerToken, configuredPin)) {
      return { authenticated: true, pinRequired: true };
    }
  }

  return { authenticated: false, pinRequired: true };
}

/**
 * 业务 API 路由守卫：校验通过返回 null；未通过直接返回标准 401 ApiErrorResponse。
 */
export function requireAuth(
  request: NextRequest | Request,
): NextResponse<ApiErrorResponse> | null {
  const result = checkRequestAuth(request);
  if (result.authenticated) {
    return null;
  }

  return NextResponse.json<ApiErrorResponse>(
    {
      ok: false,
      error: '未授权访问，请先通过 PIN 码解锁或在请求头携带有效 Token。',
      code: 'UNAUTHORIZED',
    },
    { status: 401 },
  );
}

/**
 * 构造 HttpOnly 会话 Cookie 配置。
 */
export function buildSessionCookieConfig(token: string, maxAgeSeconds: number) {
  return {
    name: AUTH_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAgeSeconds,
  };
}
