import crypto from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import type { ApiErrorResponse } from '@/types/compound';
import { getSupabaseClient } from '@/lib/supabase';

export const AUTH_COOKIE_NAME = 'compoundos_session';
export const PROD_AUTH_COOKIE_NAME = '__Host-compoundos_session';
export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const SESSION_VERSION_SETTING_KEY = 'auth_session_version';
export const SESSION_VERSION_CACHE_TTL_MS = 20_000; // 20s cross-isolate revocation TTL

const TOKEN_NAMESPACE_V3 = 'compoundos-v3-session';
const SESSION_EXPIRY_CLOCK_SKEW_MS = 60 * 1000;
export const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const AUTH_RATE_LIMIT_MAX_ATTEMPTS = 8;
export const MIN_SESSION_SECRET_LENGTH = 32;
const MIN_API_TOKEN_LENGTH = 32;

interface RateLimitBucket {
  attempts: number[];
  blockedUntil: number;
}

const pinRateLimitStore = new Map<string, RateLimitBucket>();
const devDerivedKeyCache = new Map<string, string>();

let activeSessionVersion = 1;
let lastSessionVersionSyncMs = 0;
let inFlightSessionVersionSync: Promise<number> | null = null;

export function getActiveSessionVersion(): number {
  return activeSessionVersion;
}

export function setActiveSessionVersion(version: number): void {
  if (Number.isInteger(version) && version >= 1) {
    activeSessionVersion = version;
  }
}

export function markSessionVersionSynced(version: number, now = Date.now()): void {
  if (Number.isInteger(version) && version >= 1) {
    activeSessionVersion = version;
    lastSessionVersionSyncMs = now;
  }
}

/**
 * 从 Supabase app_settings 读取全局会话版本号（带 20s TTL 缓存 + 并发去重），
 * 供跨 Workers Isolate / 冷启动后的所有业务 API 校验已吊销会话。
 */
export async function syncPersistentSessionVersion(force = false): Promise<number> {
  const now = Date.now();
  if (
    !force &&
    lastSessionVersionSyncMs > 0 &&
    now - lastSessionVersionSyncMs < SESSION_VERSION_CACHE_TTL_MS
  ) {
    return activeSessionVersion;
  }

  if (!force && inFlightSessionVersionSync) {
    return inFlightSessionVersionSync;
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return activeSessionVersion;
  }

  const run = (async (): Promise<number> => {
    try {
      const { data, error } = await supabase
        .from('app_settings')
        .select('value')
        .eq('key', SESSION_VERSION_SETTING_KEY)
        .maybeSingle();

      if (!error) {
        if (data?.value !== undefined && data?.value !== null) {
          const parsed = Number.parseInt(String(data.value), 10);
          if (Number.isInteger(parsed) && parsed >= 1) {
            setActiveSessionVersion(parsed);
          }
        }
        lastSessionVersionSyncMs = Date.now();
      }
    } catch {
      // 降级保留当前内存版本号，且不刷新 TTL，便于下次请求重试
    }
    return activeSessionVersion;
  })();

  if (!force) {
    inFlightSessionVersionSync = run;
    void run.finally(() => {
      if (inFlightSessionVersionSync === run) {
        inFlightSessionVersionSync = null;
      }
    });
  }

  return run;
}

export function getConfiguredSessionSecret(): string | null {
  const raw = process.env.APP_SESSION_SECRET?.trim();
  if (!raw || raw.length < MIN_SESSION_SECRET_LENGTH) {
    return null;
  }
  return raw;
}

export function getConfiguredApiToken(): string | null {
  const raw = process.env.APP_API_TOKEN?.trim();
  if (!raw || raw.length < MIN_API_TOKEN_LENGTH) {
    return null;
  }
  return raw;
}

export type ProductionLockoutReason = 'MISSING_PIN' | 'MISSING_SESSION_SECRET' | null;

/**
 * 生产环境安全锁定检查（彻底去除 Host 头 localhost 豁免）：
 * 1. 若未设置 APP_ACCESS_PIN（且未显式开启 ALLOW_PUBLIC_UNAUTHENTICATED=true）-> Fail-Closed。
 * 2. 若已设置 APP_ACCESS_PIN 但缺少 ≥32 字符的独立 APP_SESSION_SECRET（且未显式开启 ALLOW_PIN_DERIVED_SESSION_SECRET=true）-> Fail-Closed。
 */
export function getProductionLockoutReason(): ProductionLockoutReason {
  if (process.env.NODE_ENV !== 'production') {
    return null;
  }
  if (getConfiguredPin() === null) {
    if (process.env.ALLOW_PUBLIC_UNAUTHENTICATED?.trim().toLowerCase() === 'true') {
      return null;
    }
    return 'MISSING_PIN';
  }
  if (getConfiguredSessionSecret() === null) {
    if (process.env.ALLOW_PIN_DERIVED_SESSION_SECRET?.trim().toLowerCase() === 'true') {
      return null;
    }
    return 'MISSING_SESSION_SECRET';
  }
  return null;
}

export function isProductionUnconfiguredLockout(): boolean {
  return getProductionLockoutReason() !== null;
}

export function formatProductionLockoutError(
  reason: Exclude<ProductionLockoutReason, null>,
): string {
  if (reason === 'MISSING_SESSION_SECRET') {
    return '服务端生产环境已配置 APP_ACCESS_PIN，但缺少至少 32 字符的 APP_SESSION_SECRET（已触发安全锁定）。请补充 ≥32 字符的随机 APP_SESSION_SECRET 后重启服务；若仅在本地受控环境无鉴权试用，可移除 PIN 并设置 ALLOW_PUBLIC_UNAUTHENTICATED=true。';
  }
  return '服务端生产环境尚未配置访问保护（已触发安全锁定）。请配置 APP_ACCESS_PIN 与至少 32 字符的 APP_SESSION_SECRET；若确认仅在受控本地/内网无鉴权运行，也可显式设置 ALLOW_PUBLIC_UNAUTHENTICATED=true。';
}

function getSigningSecret(pin: string): string {
  const customSecret = process.env.APP_SESSION_SECRET?.trim();
  if (customSecret && customSecret.length >= 16) {
    return customSecret;
  }

  // 非生产环境（或显式启用降级开关时）采用高成本 scrypt 派生，阻止单轮 SHA-256 离线 GPU 爆破
  const cacheKey = crypto.createHash('sha256').update(pin, 'utf8').digest('hex');
  const cached = devDerivedKeyCache.get(cacheKey);
  if (cached) return cached;

  const derived = crypto
    .scryptSync(pin, `${TOKEN_NAMESPACE_V3}:dev-salt`, 32, { N: 16384, r: 8, p: 1 })
    .toString('hex');
  if (devDerivedKeyCache.size > 16) {
    devDerivedKeyCache.clear();
  }
  devDerivedKeyCache.set(cacheKey, derived);
  return derived;
}

export function getClientIp(request: NextRequest | Request): string {
  const cfIp = request.headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  const xff = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (xff) return xff;
  return 'unknown';
}

export function checkPinRateLimit(
  ip: string,
  now = Date.now(),
): {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
} {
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

export function recordPinFailure(
  ip: string,
  now = Date.now(),
): {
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
  activeSessionVersion = 1;
  lastSessionVersionSyncMs = 0;
  inFlightSessionVersionSync = null;
}

/**
 * 读取服务端配置的访问 PIN 码；未配置或为空白字符串时返回 null（仅本地开发自动放行）。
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
export function timingSafeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signSessionV3(sessionVersion: number, expiresAtMs: number, pin: string): string {
  const key = getSigningSecret(pin);
  return crypto
    .createHmac('sha256', key)
    .update(`${TOKEN_NAMESPACE_V3}:${sessionVersion}:${expiresAtMs}`)
    .digest('hex');
}

/**
 * 签发 v3 HMAC 会话 Token（内置 sessionVersion，彻底废弃明文 PIN 签名的 v1 与无版本 v2）。
 */
export function createSessionToken(
  pin: string,
  sessionVersion = activeSessionVersion,
  now = Date.now(),
): {
  token: string;
  expiresAt: string;
  maxAgeSeconds: number;
  sessionVersion: number;
} {
  const safeVersion = Number.isInteger(sessionVersion) && sessionVersion >= 1 ? sessionVersion : 1;
  const expiresAtMs = now + SESSION_TTL_SECONDS * 1000;
  const signature = signSessionV3(safeVersion, expiresAtMs, pin);
  return {
    token: `v3.${safeVersion}.${expiresAtMs}.${signature}`,
    expiresAt: new Date(expiresAtMs).toISOString(),
    maxAgeSeconds: SESSION_TTL_SECONDS,
    sessionVersion: safeVersion,
  };
}

/**
 * 校验 v3 会话 Token 的签名、有效期上下界与会话版本号。
 */
export function verifySessionToken(
  token: string,
  pin: string,
  options?: { minSessionVersion?: number; now?: number },
): { valid: boolean; expiresAt?: string; sessionVersion?: number } {
  const trimmed = token.trim();
  if (!trimmed.startsWith('v3.')) {
    return { valid: false };
  }

  const parts = trimmed.split('.');
  if (parts.length !== 4) {
    return { valid: false };
  }

  const [, versionPart, expiresPart, sigPart] = parts;
  if (
    !/^\d+$/.test(versionPart) ||
    !/^\d+$/.test(expiresPart) ||
    !/^[a-f0-9]{64}$/i.test(sigPart)
  ) {
    return { valid: false };
  }

  const sessionVersion = Number(versionPart);
  const minVersion = options?.minSessionVersion ?? activeSessionVersion;
  if (!Number.isSafeInteger(sessionVersion) || sessionVersion < minVersion) {
    return { valid: false };
  }

  const now = options?.now ?? Date.now();
  const expiresAtMs = Number(expiresPart);
  const maxAllowedExpiryMs = now + SESSION_TTL_SECONDS * 1000 + SESSION_EXPIRY_CLOCK_SKEW_MS;
  if (
    !Number.isFinite(expiresAtMs) ||
    expiresAtMs <= now ||
    expiresAtMs > maxAllowedExpiryMs
  ) {
    return { valid: false };
  }

  const expectedSig = signSessionV3(sessionVersion, expiresAtMs, pin);
  if (!timingSafeEqualString(sigPart.toLowerCase(), expectedSig.toLowerCase())) {
    return { valid: false };
  }

  return {
    valid: true,
    expiresAt: new Date(expiresAtMs).toISOString(),
    sessionVersion,
  };
}

/**
 * 校验用户输入的明文 PIN 码（仅用于 POST /api/auth）。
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

function getSessionCookieValue(request: NextRequest | Request): string | null {
  return (
    getCookieValue(request, PROD_AUTH_COOKIE_NAME) ??
    getCookieValue(request, AUTH_COOKIE_NAME)
  );
}

/**
 * 读取请求头凭据（仅接受已签名 Session Token 或独立高熵 APP_API_TOKEN，不再接受明文 PIN）。
 */
function getHeaderToken(request: NextRequest | Request): string | null {
  const authHeader = request.headers.get('authorization')?.trim();
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (bearer) return bearer;
  }

  const customToken =
    request.headers.get('x-compoundos-token')?.trim() ??
    request.headers.get('x-api-token')?.trim();

  return customToken && customToken.length > 0 ? customToken : null;
}

export interface AuthCheckResult {
  authenticated: boolean;
  pinRequired: boolean;
  expiresAt?: string;
  misconfigured?: boolean;
  misconfiguredReason?: ProductionLockoutReason;
  rateLimited?: boolean;
  retryAfterSeconds?: number;
}

/**
 * 严格校验 Cookie 状态变更请求的同源性（防跨站 CSRF）：
 * - 基准 origin 取自 request.url（不信任客户端 Host 头）。
 * - 若携带 Sec-Fetch-Site，非 same-origin 一律拒绝。
 * - 若携带 Origin，必须与 expectedOrigin 精确一致。
 * - 若缺失 Origin，则要求 Referer 同源或 Sec-Fetch-Site === 'same-origin'；三者皆缺失默认拒绝。
 */
function isCrossOriginCookieMutation(request: NextRequest | Request): boolean {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return false;
  }

  let expectedOrigin: string;
  try {
    expectedOrigin = new URL(request.url).origin.toLowerCase();
  } catch {
    return true;
  }

  const secFetchSite = request.headers.get('sec-fetch-site')?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin') {
    return true;
  }

  const origin = request.headers.get('origin')?.trim();
  if (origin) {
    try {
      return new URL(origin).origin.toLowerCase() !== expectedOrigin;
    } catch {
      return true;
    }
  }

  const referer = request.headers.get('referer')?.trim();
  if (referer) {
    try {
      return new URL(referer).origin.toLowerCase() !== expectedOrigin;
    } catch {
      return true;
    }
  }

  // Origin 与 Referer 均缺失时，仅放行浏览器显式标注的 Sec-Fetch-Site: same-origin
  return secFetchSite !== 'same-origin';
}

/**
 * 检验当前 HTTP 请求是否通过认证：
 * 1. 生产环境漏配 APP_ACCESS_PIN 或 APP_SESSION_SECRET：Fail-Closed 拒绝访问。
 * 2. 非生产环境未设置 APP_ACCESS_PIN：自动放行。
 * 3. 已启用鉴权：校验 HttpOnly Cookie（附加严格 CSRF 校验）或请求头中的签名 Token / 独立 APP_API_TOKEN。
 */
export function checkRequestAuth(request: NextRequest | Request): AuthCheckResult {
  const lockoutReason = getProductionLockoutReason();
  if (lockoutReason) {
    return {
      authenticated: false,
      pinRequired: true,
      misconfigured: true,
      misconfiguredReason: lockoutReason,
    };
  }

  const configuredPin = getConfiguredPin();
  if (!configuredPin) {
    return { authenticated: true, pinRequired: false };
  }

  // 1) 优先校验 HttpOnly Cookie（支持 __Host- 前缀与开发环境 Cookie）
  const cookieToken = getSessionCookieValue(request);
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

  // 2) 校验请求头：仅接受已签名的 v3 Session Token 或独立高熵 APP_API_TOKEN（禁止直传明文 PIN）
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

    const configuredApiToken = getConfiguredApiToken();
    if (
      configuredApiToken &&
      !timingSafeEqualString(configuredApiToken, configuredPin) &&
      timingSafeEqualString(headerToken, configuredApiToken)
    ) {
      return { authenticated: true, pinRequired: true };
    }
  }

  return { authenticated: false, pinRequired: true };
}

export interface RequireAuthOptions {
  /** 强制绕过 20s TTL 缓存立即向 Supabase 核验最新会话版本号（用于全站备份导出/恢复等高危路由） */
  forceSessionVersionSync?: boolean;
}

function requestCarriesSessionToken(request: NextRequest | Request): boolean {
  const cookieToken = getSessionCookieValue(request);
  if (cookieToken && cookieToken.trim().startsWith('v3.')) {
    return true;
  }
  const headerToken = getHeaderToken(request);
  if (headerToken && headerToken.trim().startsWith('v3.')) {
    return true;
  }
  return false;
}

/**
 * 业务 API 路由守卫（异步）：
 * - 当请求携带 v3 会话 Token 时，先同步跨 Workers Isolate 持久化的全局 sessionVersion（20s TTL 缓存，高危路由可 force=true）
 * - 校验通过返回 null；未通过直接返回标准 401/429/503 ApiErrorResponse。
 */
export async function requireAuth(
  request: NextRequest | Request,
  options?: RequireAuthOptions,
): Promise<NextResponse<ApiErrorResponse> | null> {
  const lockoutReason = getProductionLockoutReason();
  if (lockoutReason) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: formatProductionLockoutError(lockoutReason),
        code: 'AUTH_NOT_CONFIGURED',
      },
      { status: 503 },
    );
  }

  if (getConfiguredPin() !== null && requestCarriesSessionToken(request)) {
    await syncPersistentSessionVersion(Boolean(options?.forceSessionVersionSync));
  }

  const result = checkRequestAuth(request);
  if (result.authenticated) {
    return null;
  }

  if (result.misconfigured && result.misconfiguredReason) {
    return NextResponse.json<ApiErrorResponse>(
      {
        ok: false,
        error: formatProductionLockoutError(result.misconfiguredReason),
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
      error: '未授权访问，请先通过 PIN 码登录或在请求头携带有效签名 Token。',
      code: 'UNAUTHORIZED',
    },
    { status: 401 },
  );
}

function isHttpsRequest(request?: NextRequest | Request): boolean {
  if (!request) return process.env.NODE_ENV === 'production';
  try {
    const proto =
      request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase() ??
      new URL(request.url).protocol.replace(/:$/, '').toLowerCase();
    return proto === 'https';
  } catch {
    return process.env.NODE_ENV === 'production';
  }
}

/**
 * 构造 HttpOnly 会话 Cookie 配置：生产 HTTPS 自动使用 __Host- 前缀防子域投毒。
 */
export function buildSessionCookieConfig(
  token: string,
  maxAgeSeconds: number,
  request?: NextRequest | Request,
) {
  const useHostPrefix = process.env.NODE_ENV === 'production' && isHttpsRequest(request);
  return {
    name: useHostPrefix ? PROD_AUTH_COOKIE_NAME : AUTH_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: useHostPrefix || process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAgeSeconds,
  };
}

export function buildClearSessionCookieConfigs(request?: NextRequest | Request) {
  const secure = process.env.NODE_ENV === 'production' || isHttpsRequest(request);
  return [
    {
      name: AUTH_COOKIE_NAME,
      value: '',
      httpOnly: true,
      sameSite: 'lax' as const,
      secure,
      path: '/',
      maxAge: 0,
    },
    ...(secure
      ? [
          {
            name: PROD_AUTH_COOKIE_NAME,
            value: '',
            httpOnly: true,
            sameSite: 'lax' as const,
            secure: true,
            path: '/',
            maxAge: 0,
          },
        ]
      : []),
  ];
}
