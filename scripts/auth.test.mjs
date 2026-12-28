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
    const hasDirectGuard = /\brequireAuth\s*\(/.test(src);
    const delegatesToAuthedService = /\bhandleGetVocabDecks\s*\(/.test(src);
    assert.ok(
      hasDirectGuard || delegatesToAuthedService,
      `API route ${rel} must enforce requireAuth`,
    );
  }
});
