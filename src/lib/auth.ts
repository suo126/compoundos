import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import type { ApiErrorResponse } from '@/types/compound';

export const AUTH_COOKIE_NAME = 'compoundos_session';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

const TOKEN_NAMESPACE = 'compoundos-v1-session';
const TOKEN_NAMESPACE_V2 = 'compoundos-v2-session';
const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const AUTH_RATE_LIMIT_MAX_ATTEMPTS = 8;

interface RateLimitBucket {
  attempts: number[];
  blockedUntil: number;
}

const pinRateLimitStore = new Map<string, RateLimitBucket>();

function isLocalhostRequest(request?: NextRequest | Request): boolean {
  if (!request) return false;
  try {
    const url = new URL(request.url);
    const host = (request.headers.get('host') ?? url.hostname).split(':')[0].toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

/**
 * 生产环境非本机请求若漏配 APP_ACCESS_PIN，默认 Fail-Closed 拒绝放行（除非显式声明 ALLOW_PUBLIC_UNAUTHENTICATED=true）。
 */
export function isProductionUnconfiguredLockout(request?: NextRequest | Request): boolean {
  if (getConfiguredPin() !== null) return false;
  if (process.env.ALLOW_PUBLIC_UNAUTHENTICATED?.trim().toLowerCase() === 'true') {
    return false;
  }
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) return false;
  if (request && isLocalhostRequest(request)) return false;
  return true;
}

function getSigningSecret(pin: string): { key: string; version: 'v2' | 'v1' } {
  const customSecret = process.env.APP_SESSION_SECRET?.trim();
  if (customSecret && customSecret.length >= 16) {
    return { key: customSecret, version: 'v2' };
  }
  // 无独立 APP_SESSION_SECRET 时使用域分离派生密钥，防止直接暴露低熵 PIN 作为 HMAC key
  const derived = crypto
    .createHash('sha256')
    .update(`${TOKEN_NAMESPACE_V2}:signing-key:${pin}`, 'utf8')
    .digest('hex');
  return { key: derived, version: 'v2' };
}

export function getClientIp(request: NextRequest | Request): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const xff = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (xff) return xff;
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'unknown';
}

export function checkPinRateLimit(ip: string, now = Date.now()): {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
} {
  // 定期清理过期桶，防止长期运行内存增长
  if (pinRateLimitStore.size > 500) {
    for (const [key, b] of pinRateLimitStore) {
      if (b.blockedUntil <= now && b.attempts.every((t) => now - t > AUTH_RATE_LIMIT_WINDOW_MS)) {
        pinRateLimitStore.delete(key);
      }
    }
  }

  const bucket = pinRateLimitStore.get(ip);
  if (!bucket) {
    return { allowed: true, retryAfterSeconds: 0, remaining: AUTH_RATE_LIMIT_MAX_ATTEMPTS };
  }

  if (bucket.blockedUntil > now) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((bucket.blockedUntil - now) / 1000)),
      remaining: 0,
    };
  }

  bucket.attempts = bucket.attempts.filter((t) => now - t <= AUTH_RATE_LIMIT_WINDOW_MS);
  const remaining = Math.max(0, AUTH_RATE_LIMIT_MAX_ATTEMPTS - bucket.attempts.length);
  return { allowed: remaining > 0, retryAfterSeconds: 0, remaining };
}

export function recordPinFailure(ip: string, now = Date.now()): {
  blocked: boolean;
  retryAfterSeconds: number;
  remaining: number;
} {
  const bucket = pinRateLimitStore.get(ip) ?? { attempts: [], blockedUntil: 0 };
  bucket.attempts = bucket.attempts.filter((t) => now - t <= AUTH_RATE_LIMIT_WINDOW_MS);
  bucket.attempts.push(now);

  if (bucket.attempts.length >= AUTH_RATE_LIMIT_MAX_ATTEMPTS) {
    bucket.blockedUntil = now + AUTH_RATE_LIMIT_WINDOW_MS;
    pinRateLimitStore.set(ip, bucket);
    return {
      blocked: true,
      retryAfterSeconds: Math.ceil(AUTH_RATE_LIMIT_WINDOW_MS / 1000),
      remaining: 0,
    };
  }

  pinRateLimitStore.set(ip, bucket);
  return {
    blocked: false,
    retryAfterSeconds: 0,
    remaining: Math.max(0, AUTH_RATE_LIMIT_MAX_ATTEMPTS - bucket.attempts.length),
  };
}

export function clearPinFailures(ip: string): void {
  pinRateLimitStore.delete(ip);
}

export function resetPinRateLimitStoreForTests(): void {
  pinRateLimitStore.clear();
}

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

function signExpiresAtV1(expiresAtMs: number, pin: string): string {
  return crypto
    .createHmac('sha256', pin)
    .update(`${TOKEN_NAMESPACE}:${expiresAtMs}`)
    .digest('hex');
}

function signExpiresAtV2(expiresAtMs: number, pin: string): string {
  const { key } = getSigningSecret(pin);
  return crypto
    .createHmac('sha256', key)
    .update(`${TOKEN_NAMESPACE_V2}:${expiresAtMs}`)
    .digest('hex');
}

/**
 * 基于独立 APP_SESSION_SECRET（或域分离派生密钥）签发无状态 HMAC 会话 Token。
 */
export function createSessionToken(pin: string): {
  token: string;
  expiresAt: string;
  maxAgeSeconds: number;
} {
  const expiresAtMs = Date.now() + SESSION_TTL_SECONDS * 1000;
  const signature = signExpiresAtV2(expiresAtMs, pin);
  return {
    token: `v2.${expiresAtMs}.${signature}`,
    expiresAt: new Date(expiresAtMs).toISOString(),
    maxAgeSeconds: SESSION_TTL_SECONDS,
  };
}

/**
 * 校验无状态签名会话 Token 的完整性与有效期（同时兼容旧版 v1 Cookie 平滑过渡）。
 */
export function verifySessionToken(
  token: string,
  pin: string,
): { valid: boolean; expiresAt?: string } {
  const trimmed = token.trim();
  const isV2 = trimmed.startsWith('v2.');
  const payload = isV2 ? trimmed.slice(3) : trimmed;
  const dotIndex = payload.indexOf('.');
  if (dotIndex <= 0 || dotIndex === payload.length - 1) {
    return { valid: false };
  }

  const expiresPart = payload.slice(0, dotIndex);
  const sigPart = payload.slice(dotIndex + 1);
  if (!/^\d+$/.test(expiresPart) || !/^[a-f0-9]{64}$/i.test(sigPart)) {
    return { valid: false };
  }

  const expiresAtMs = Number(expiresPart);
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
    return { valid: false };
  }

  const expectedSig = isV2
    ? signExpiresAtV2(expiresAtMs, pin)
    : signExpiresAtV1(expiresAtMs, pin);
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
  misconfigured?: boolean;
  rateLimited?: boolean;
  retryAfterSeconds?: number;
}

/**
 * 校验状态变更请求的同源性（针对浏览器 Cookie 鉴权防止跨站 CSRF）。
 */
function isCrossOriginCookieMutation(request: NextRequest | Request): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return false;
  }
  const origin = request.headers.get('origin')?.trim();
  if (!origin) return false;
  try {
    const reqUrl = new URL(request.url);
    const originUrl = new URL(origin);
    const expectedHost = (request.headers.get('host') ?? reqUrl.host).toLowerCase();
    return originUrl.host.toLowerCase() !== expectedHost;
  } catch {
    return true;
  }
}

/**
 * 检验当前 HTTP 请求是否通过认证：
 * 1. 生产非本机未设置 APP_ACCESS_PIN：Fail-Closed 拒绝访问。
 * 2. 本地开发未设置 APP_ACCESS_PIN：自动放行。
 * 3. 已设置 APP_ACCESS_PIN：校验 HttpOnly Cookie（附加同源校验）或请求头 Token（含防爆破限流）。
 */
export function checkRequestAuth(request: NextRequest | Request): AuthCheckResult {
  const configuredPin = getConfiguredPin();
  if (!configuredPin) {
    if (isProductionUnconfiguredLockout(request)) {
      return { authenticated: false, pinRequired: true, misconfigured: true };
    }
    return { authenticated: true, pinRequired: false };
  }

  // 1) 优先校验 HttpOnly Cookie
  const cookieToken = getCookieValue(request, AUTH_COOKIE_NAME);
  if (cookieToken) {
    const verified = verifySessionToken(cookieToken, configuredPin);
    if (verified.valid) {
      if (isCrossOriginCookieMutation(request)) {
        return { authenticated: false, pinRequired: true };
      }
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
    const ip = getClientIp(request);
    const rl = checkPinRateLimit(ip);
    if (!rl.allowed) {
      return {
        authenticated: false,
        pinRequired: true,
        rateLimited: true,
        retryAfterSeconds: rl.retryAfterSeconds,
      };
    }
    if (timingSafeEqualString(headerToken, configuredPin)) {
      clearPinFailures(ip);
      return { authenticated: true, pinRequired: true };
    }
    recordPinFailure(ip);
  }

  return { authenticated: false, pinRequired: true };
}

/**
 * 业务 API 路由守卫：校验通过返回 null；未通过直接返回标准 401/429/503 ApiErrorResponse。
 */
export function requireAuth(
  request: NextRequest | Request,
): NextResponse<ApiErrorResponse> | null {
  const result = checkRequestAuth(request);
  if (result.authenticated) {
    return null;
  }

  if (result.misconfigured) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '服务端生产环境尚未配置 APP_ACCESS_PIN，已触发安全锁定。',
        code: 'AUTH_NOT_CONFIGURED',
      },
      { status: 503 },
    );
  }

  if (result.rateLimited) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: '认证失败次数过多，请稍后再试。',
        code: 'RATE_LIMITED',
      },
      {
        status: 429,
        headers: { 'Retry-After': String(result.retryAfterSeconds ?? 900) },
      },
    );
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
