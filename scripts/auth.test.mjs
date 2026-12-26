import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  AUTH_COOKIE_NAME,
  checkPinRateLimit,
  checkRequestAuth,
  clearPinFailures,
  createSessionToken,
  recordPinFailure,
  resetPinRateLimitStoreForTests,
  verifyPin,
  verifySessionToken,
} = await import('../src/lib/auth.ts');

test('createSessionToken & verifySessionToken support v2 signing and legacy v1 compat', () => {
  const prevSecret = process.env.APP_SESSION_SECRET;
  delete process.env.APP_SESSION_SECRET;
  try {
    const pin = '847291';
    const session = createSessionToken(pin);
    assert.ok(session.token.startsWith('v2.'));
    assert.equal(verifySessionToken(session.token, pin).valid, true);
    assert.equal(verifySessionToken(session.token, 'wrong').valid, false);

    // Legacy v1 cookie compatibility
    const exp = Date.now() + 60_000;
    const sig = crypto
      .createHmac('sha256', pin)
      .update(`compoundos-v1-session:${exp}`)
      .digest('hex');
    assert.equal(verifySessionToken(`${exp}.${sig}`, pin).valid, true);

    // Independent APP_SESSION_SECRET isolates HMAC signing key from low-entropy PIN
    process.env.APP_SESSION_SECRET = 'super-high-entropy-session-secret-0123456789';
    const secretSession = createSessionToken(pin);
    assert.equal(verifySessionToken(secretSession.token, pin).valid, true);
    process.env.APP_SESSION_SECRET = 'different-high-entropy-session-secret-999999';
    assert.equal(verifySessionToken(secretSession.token, pin).valid, false);
  } finally {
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

test('production fail-closed on non-localhost when APP_ACCESS_PIN is unset, localhost allowed', () => {
  const prevPin = process.env.APP_ACCESS_PIN;
  const prevEnv = process.env.NODE_ENV;
  delete process.env.APP_ACCESS_PIN;
  process.env.NODE_ENV = 'production';
  try {
    const prodReq = new Request('https://compoundos.suobai.dpdns.org/api/dashboard', {
      headers: { host: 'compoundos.suobai.dpdns.org' },
    });
    const prodRes = checkRequestAuth(prodReq);
    assert.equal(prodRes.authenticated, false);
    assert.equal(prodRes.misconfigured, true);

    const localReq = new Request('http://127.0.0.1:3099/api/dashboard', {
      headers: { host: '127.0.0.1:3099' },
    });
    const localRes = checkRequestAuth(localReq);
    assert.equal(localRes.authenticated, true);
  } finally {
    if (prevPin === undefined) delete process.env.APP_ACCESS_PIN;
    else process.env.APP_ACCESS_PIN = prevPin;
    process.env.NODE_ENV = prevEnv;
  }
});

test('cross-origin cookie mutations are rejected (CSRF guard) while same-origin passes', () => {
  const prevPin = process.env.APP_ACCESS_PIN;
  process.env.APP_ACCESS_PIN = '654321';
  try {
    assert.equal(verifyPin('654321'), true);
    assert.equal(verifyPin('000000'), false);

    const { token } = createSessionToken('654321');
    const cookieHeader = `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}`;

    const sameOriginPost = new Request('https://compoundos.suobai.dpdns.org/api/checkout', {
      method: 'POST',
      headers: {
        host: 'compoundos.suobai.dpdns.org',
        origin: 'https://compoundos.suobai.dpdns.org',
        cookie: cookieHeader,
      },
    });
    assert.equal(checkRequestAuth(sameOriginPost).authenticated, true);

    const evilPost = new Request('https://compoundos.suobai.dpdns.org/api/checkout', {
      method: 'POST',
      headers: {
        host: 'compoundos.suobai.dpdns.org',
        origin: 'https://evil.example.com',
        cookie: cookieHeader,
      },
    });
    assert.equal(checkRequestAuth(evilPost).authenticated, false);
  } finally {
    if (prevPin === undefined) delete process.env.APP_ACCESS_PIN;
    else process.env.APP_ACCESS_PIN = prevPin;
  }
});
