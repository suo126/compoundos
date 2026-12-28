import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { register } from 'node:module';
import path from 'node:path';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  AUTH_COOKIE_NAME,
  PROD_AUTH_COOKIE_NAME,
  SESSION_TTL_SECONDS,
  checkPinRateLimit,
  checkRequestAuth,
  clearPinFailures,
  createSessionToken,
  recordPinFailure,
  requireAuth,
  resetPinRateLimitStoreForTests,
  setActiveSessionVersion,
  verifyPin,
  verifySessionToken,
} = await import('../src/lib/auth.ts');

const STRONG_SECRET = 'super-high-entropy-session-secret-0123456789abcdef';

test('createSessionToken & verifySessionToken enforce v3 format, reject v1/v2, enforce version & expiry cap', () => {
  const prevSecret = process.env.APP_SESSION_SECRET;
  resetPinRateLimitStoreForTests();
  process.env.APP_SESSION_SECRET = STRONG_SECRET;
  try {
    const pin = '84729199';
    const now = 1_750_000_000_000;
    const session = createSessionToken(pin, 1, now);
    assert.ok(session.token.startsWith('v3.1.'));
    assert.equal(verifySessionToken(session.token, pin, { now: now + 1000 }).valid, true);

    // Reject legacy v1 token signed directly with raw PIN
    const exp = now + 60_000;
    const legacyV1Sig = crypto
      .createHmac('sha256', pin)
      .update(`compoundos-v1-session:${exp}`)
      .digest('hex');
    assert.equal(verifySessionToken(`${exp}.${legacyV1Sig}`, pin, { now }).valid, false);

    // Reject legacy v2 token format
    const legacyV2Sig = crypto
      .createHmac('sha256', STRONG_SECRET)
      .update(`compoundos-v2-session:${exp}`)
      .digest('hex');
    assert.equal(verifySessionToken(`v2.${exp}.${legacyV2Sig}`, pin, { now }).valid, false);

    // Reject forged far-future expiration beyond SESSION_TTL_SECONDS
    const farFuture = now + (SESSION_TTL_SECONDS + 3600) * 1000;
    const forgedSig = crypto
      .createHmac('sha256', STRONG_SECRET)
      .update(`compoundos-v3-session:1:${farFuture}`)
      .digest('hex');
    assert.equal(
      verifySessionToken(`v3.1.${farFuture}.${forgedSig}`, pin, { now }).valid,
      false,
    );

    // Session revocation via global sessionVersion bump
    setActiveSessionVersion(2);
    assert.equal(verifySessionToken(session.token, pin, { now: now + 1000 }).valid, false);
    const v2Session = createSessionToken(pin, 2, now);
    assert.equal(verifySessionToken(v2Session.token, pin, { now: now + 1000 }).valid, true);

    // Secret rotation immediately invalidates old tokens
    process.env.APP_SESSION_SECRET = 'different-high-entropy-session-secret-9999999999';
    assert.equal(verifySessionToken(v2Session.token, pin, { now: now + 1000 }).valid, false);
  } finally {
    resetPinRateLimitStoreForTests();
    if (prevSecret === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = prevSecret;
  }
});

test('PIN rate limiter blocks after 8 failed attempts and resets on clear', () => {
  resetPinRateLimitStoreForTests();
  const ip = '203.0.113.42';
  const now = 1_700_000_000_000;
  for (let i = 0; i < 7; i += 1) {
    const res = recordPinFailure(ip, now + i * 1000);
    assert.equal(res.blocked, false);
  }
  const eighth = recordPinFailure(ip, now + 8000);
  assert.equal(eighth.blocked, true);
  assert.ok(eighth.retryAfterSeconds > 0);

  const blockedCheck = checkPinRateLimit(ip, now + 9000);
  assert.equal(blockedCheck.allowed, false);

  clearPinFailures(ip);
  assert.equal(checkPinRateLimit(ip, now + 10_000).allowed, true);
});

test('production fails closed when APP_ACCESS_PIN or strong APP_SESSION_SECRET is missing (no Host: localhost bypass)', () => {
  const prevPin = process.env.APP_ACCESS_PIN;
  const prevSecret = process.env.APP_SESSION_SECRET;
  const prevEnv = process.env.NODE_ENV;
  const prevPublic = process.env.ALLOW_PUBLIC_UNAUTHENTICATED;
  delete process.env.APP_ACCESS_PIN;
  delete process.env.APP_SESSION_SECRET;
  delete process.env.ALLOW_PUBLIC_UNAUTHENTICATED;
  process.env.NODE_ENV = 'production';
  try {
    const prodReq = new Request('https://compoundos.suobai.dpdns.org/api/dashboard', {
      headers: { host: 'compoundos.suobai.dpdns.org' },
    });
    const prodRes = checkRequestAuth(prodReq);
    assert.equal(prodRes.authenticated, false);
    assert.equal(prodRes.misconfigured, true);
    assert.equal(prodRes.misconfiguredReason, 'MISSING_PIN');

    // Spoofed Host: localhost MUST NOT bypass production fail-closed lockout
    const spoofedLocal = new Request('http://127.0.0.1:3099/api/dashboard', {
      headers: { host: 'localhost' },
    });
    assert.equal(checkRequestAuth(spoofedLocal).authenticated, false);
    assert.equal(checkRequestAuth(spoofedLocal).misconfigured, true);

    // PIN set without strong >=32 char APP_SESSION_SECRET also fails closed in production
    process.env.APP_ACCESS_PIN = '65432199';
    process.env.APP_SESSION_SECRET = 'too-short';
    const missingSecretRes = checkRequestAuth(prodReq);
    assert.equal(missingSecretRes.authenticated, false);
    assert.equal(missingSecretRes.misconfigured, true);
    assert.equal(missingSecretRes.misconfiguredReason, 'MISSING_SESSION_SECRET');
  } finally {
    if (prevPin === undefined) delete process.env.APP_ACCESS_PIN;
    else process.env.APP_ACCESS_PIN = prevPin;
    if (prevSecret === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = prevSecret;
    if (prevPublic === undefined) delete process.env.ALLOW_PUBLIC_UNAUTHENTICATED;
    else process.env.ALLOW_PUBLIC_UNAUTHENTICATED = prevPublic;
    process.env.NODE_ENV = prevEnv;
  }
});

test('headers reject raw PIN on business routes while accepting signed v3 tokens or dedicated APP_API_TOKEN', () => {
  const prevPin = process.env.APP_ACCESS_PIN;
  const prevSecret = process.env.APP_SESSION_SECRET;
  const prevApiToken = process.env.APP_API_TOKEN;
  resetPinRateLimitStoreForTests();
  process.env.APP_ACCESS_PIN = '65432199';
  process.env.APP_SESSION_SECRET = STRONG_SECRET;
  process.env.APP_API_TOKEN = 'dedicated-high-entropy-api-token-abcdef0123456789';
  try {
    // Raw PIN in x-access-pin or Bearer is rejected
    const rawPinHeader = new Request('https://compoundos.suobai.dpdns.org/api/dashboard', {
      headers: { 'x-access-pin': '65432199' },
    });
    assert.equal(checkRequestAuth(rawPinHeader).authenticated, false);

    const rawPinBearer = new Request('https://compoundos.suobai.dpdns.org/api/dashboard', {
      headers: { authorization: 'Bearer 65432199' },
    });
    assert.equal(checkRequestAuth(rawPinBearer).authenticated, false);

    // Signed v3 session token in Bearer passes
    const { token } = createSessionToken('65432199');
    const signedBearer = new Request('https://compoundos.suobai.dpdns.org/api/dashboard', {
      headers: { authorization: `Bearer ${token}` },
    });
    assert.equal(checkRequestAuth(signedBearer).authenticated, true);

    // Dedicated high-entropy APP_API_TOKEN passes
    const apiTokenReq = new Request('https://compoundos.suobai.dpdns.org/api/dashboard', {
      headers: { authorization: `Bearer ${process.env.APP_API_TOKEN}` },
    });
    assert.equal(checkRequestAuth(apiTokenReq).authenticated, true);
  } finally {
    resetPinRateLimitStoreForTests();
    if (prevPin === undefined) delete process.env.APP_ACCESS_PIN;
    else process.env.APP_ACCESS_PIN = prevPin;
    if (prevSecret === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = prevSecret;
    if (prevApiToken === undefined) delete process.env.APP_API_TOKEN;
    else process.env.APP_API_TOKEN = prevApiToken;
  }
});

test('strict CSRF guard rejects cross-origin, missing Origin/Referer/Sec-Fetch-Site, and cross-site Sec-Fetch-Site mutations', () => {
  const prevPin = process.env.APP_ACCESS_PIN;
  const prevSecret = process.env.APP_SESSION_SECRET;
  resetPinRateLimitStoreForTests();
  process.env.APP_ACCESS_PIN = '654321';
  process.env.APP_SESSION_SECRET = STRONG_SECRET;
  try {
    assert.equal(verifyPin('654321'), true);
    assert.equal(verifyPin('000000'), false);

    const { token } = createSessionToken('654321');
    const cookieHeader = `${PROD_AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`;
    const devCookieHeader = `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`;

    // Same-origin POST with __Host- cookie passes
    const sameOriginPost = new Request('https://compoundos.suobai.dpdns.org/api/checkout', {
      method: 'POST',
      headers: {
        origin: 'https://compoundos.suobai.dpdns.org',
        cookie: cookieHeader,
      },
    });
    assert.equal(checkRequestAuth(sameOriginPost).authenticated, true);

    // Cross-origin POST is rejected
    const evilPost = new Request('https://compoundos.suobai.dpdns.org/api/checkout', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example.com',
        cookie: cookieHeader,
      },
    });
    assert.equal(checkRequestAuth(evilPost).authenticated, false);

    // Missing Origin + Referer + Sec-Fetch-Site is rejected (default deny)
    const bareMutation = new Request('https://compoundos.suobai.dpdns.org/api/checkout', {
      method: 'POST',
      headers: {
        cookie: devCookieHeader,
      },
    });
    assert.equal(checkRequestAuth(bareMutation).authenticated, false);

    // Missing Origin but explicit Sec-Fetch-Site: same-origin passes
    const sameSiteFetch = new Request('https://compoundos.suobai.dpdns.org/api/checkout', {
      method: 'POST',
      headers: {
        'sec-fetch-site': 'same-origin',
        cookie: cookieHeader,
      },
    });
    assert.equal(checkRequestAuth(sameSiteFetch).authenticated, true);

    // Sec-Fetch-Site: cross-site is rejected even without Origin
    const crossSiteFetch = new Request('https://compoundos.suobai.dpdns.org/api/checkout', {
      method: 'POST',
      headers: {
        'sec-fetch-site': 'cross-site',
        cookie: cookieHeader,
      },
    });
    assert.equal(checkRequestAuth(crossSiteFetch).authenticated, false);
  } finally {
    resetPinRateLimitStoreForTests();
    if (prevPin === undefined) delete process.env.APP_ACCESS_PIN;
    else process.env.APP_ACCESS_PIN = prevPin;
    if (prevSecret === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = prevSecret;
  }
});

test('100% of non-auth API route files enforce requireAuth (CI defense-in-depth)', () => {
  const apiDir = path.resolve(process.cwd(), 'src/app/api');
  const routeFiles = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name === 'route.ts') routeFiles.push(full);
    }
  };
  walk(apiDir);

  assert.ok(routeFiles.length >= 28, `Expected >= 28 API route files, found ${routeFiles.length}`);

  for (const file of routeFiles) {
    const rel = path.relative(apiDir, file).replace(/\\/g, '/');
    if (rel === 'auth/route.ts') continue;
    const src = fs.readFileSync(file, 'utf8');
    // Delegates like vocab/decks/route.ts call handleGetVocabDecks which calls requireAuth
    const hasDirectGuard = /\bawait\s+requireAuth\s*\(/.test(src);
    const delegatesToAuthedService = /\bhandleGetVocabDecks\s*\(/.test(src);
    assert.ok(
      hasDirectGuard || delegatesToAuthedService,
      `API route ${rel} must enforce awaited requireAuth`,
    );
    // Ensure zero unawaited requireAuth(...) calls remain
    const withoutAwaited = src.replace(/\bawait\s+requireAuth\s*\(/g, '');
    assert.equal(
      /\brequireAuth\s*\(/.test(withoutAwaited),
      false,
      `API route ${rel} has an unawaited requireAuth() call`,
    );
  }

  // Backup high-risk route must force fresh session version sync bypassing TTL cache
  const backupSrc = fs.readFileSync(path.join(apiDir, 'settings/backup/route.ts'), 'utf8');
  const forceMatches = backupSrc.match(/forceSessionVersionSync\s*:\s*true/g) ?? [];
  assert.ok(
    forceMatches.length >= 2,
    'GET and POST /api/settings/backup must enforce forceSessionVersionSync: true',
  );
});

test('P0-03: requireAuth syncs persistent sessionVersion across cold Workers isolates & respects TTL/force', async () => {
  const prevPin = process.env.APP_ACCESS_PIN;
  const prevSecret = process.env.APP_SESSION_SECRET;
  const prevUrl = process.env.SUPABASE_URL;
  const prevKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const origFetch = globalThis.fetch;

  resetPinRateLimitStoreForTests();
  process.env.APP_ACCESS_PIN = '77889900';
  process.env.APP_SESSION_SECRET = STRONG_SECRET;
  process.env.SUPABASE_URL = 'https://mock-auth-sync.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'mock-service-role-key-0123456789abcdef';

  let remoteVersion = 2;
  let dbLookups = 0;

  globalThis.fetch = async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/rest/v1/app_settings') && url.includes('auth_session_version')) {
      dbLookups += 1;
      return new Response(JSON.stringify({ value: String(remoteVersion) }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify([]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    // Cold isolate starts at activeSessionVersion = 1, while DB was already bumped to 2 by another isolate
    const v1Token = createSessionToken('77889900', 1).token;
    const v2Token = createSessionToken('77889900', 2).token;

    const reqWithRevokedV1 = new Request('https://app.example.com/api/dashboard', {
      headers: { authorization: `Bearer ${v1Token}` },
    });
    const res1 = await requireAuth(reqWithRevokedV1);
    assert.ok(res1 !== null && res1.status === 401, 'Revoked v1 token must fail on cold isolate');
    assert.equal(dbLookups, 1);

    // Valid v2 token succeeds within TTL cache without extra DB round-trip
    const reqWithV2 = new Request('https://app.example.com/api/dashboard', {
      headers: { authorization: `Bearer ${v2Token}` },
    });
    const res2 = await requireAuth(reqWithV2);
    assert.equal(res2, null);
    assert.equal(dbLookups, 1, 'TTL cache should avoid redundant DB lookups within 20s');

    // Another isolate revokes all devices -> bumps DB version to 3
    remoteVersion = 3;

    // High-risk routes with forceSessionVersionSync: true immediately reject v2 even inside TTL window
    const resForced = await requireAuth(reqWithV2, { forceSessionVersionSync: true });
    assert.ok(
      resForced !== null && resForced.status === 401,
      'Forced sessionVersion sync must immediately reject newly revoked v2 token',
    );
    assert.equal(dbLookups, 2);
  } finally {
    globalThis.fetch = origFetch;
    resetPinRateLimitStoreForTests();
    if (prevPin === undefined) delete process.env.APP_ACCESS_PIN;
    else process.env.APP_ACCESS_PIN = prevPin;
    if (prevSecret === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = prevSecret;
    if (prevUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = prevUrl;
    if (prevKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevKey;
  }
});

test('P0-06: production 503 lockout response guides APP_ACCESS_PIN + 32-char APP_SESSION_SECRET or ALLOW_PUBLIC_UNAUTHENTICATED=true', async () => {
  const prevPin = process.env.APP_ACCESS_PIN;
  const prevSecret = process.env.APP_SESSION_SECRET;
  const prevEnv = process.env.NODE_ENV;
  const prevPublic = process.env.ALLOW_PUBLIC_UNAUTHENTICATED;
  delete process.env.APP_ACCESS_PIN;
  delete process.env.APP_SESSION_SECRET;
  delete process.env.ALLOW_PUBLIC_UNAUTHENTICATED;
  process.env.NODE_ENV = 'production';

  try {
    const res = await requireAuth(new Request('https://app.example.com/api/dashboard'));
    assert.ok(res !== null && res.status === 503);
    const body = await res.json();
    assert.equal(body.code, 'AUTH_NOT_CONFIGURED');
    assert.match(body.error, /APP_ACCESS_PIN/);
    assert.match(body.error, /APP_SESSION_SECRET/);
    assert.match(body.error, /32/);
    assert.match(body.error, /ALLOW_PUBLIC_UNAUTHENTICATED=true/);
  } finally {
    if (prevPin === undefined) delete process.env.APP_ACCESS_PIN;
    else process.env.APP_ACCESS_PIN = prevPin;
    if (prevSecret === undefined) delete process.env.APP_SESSION_SECRET;
    else process.env.APP_SESSION_SECRET = prevSecret;
    if (prevPublic === undefined) delete process.env.ALLOW_PUBLIC_UNAUTHENTICATED;
    else process.env.ALLOW_PUBLIC_UNAUTHENTICATED = prevPublic;
    process.env.NODE_ENV = prevEnv;
  }
});
