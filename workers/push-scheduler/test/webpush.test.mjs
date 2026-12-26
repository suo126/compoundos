import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  base64UrlDecode,
  base64UrlEncode,
  concatBytes,
  createVapidJwt,
  encryptPayload,
  generateVapidKeys,
  sendWebPush,
} from '../src/webpush.mjs';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

// ---------------------------------------------------------------------------
// 1) RFC 8291 Appendix A test vector (public spec data, not a real secret)
// ---------------------------------------------------------------------------
{
  const asPublic =
    'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  const asPrivate = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw';
  const uaPublic =
    'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
  const salt = 'DGv6ra1nlYgDCS1FRnbzlw';
  const authSecret = 'BTBZMqHH6r4Tts7J_aSIgg';
  const plaintext = 'When I grow up, I want to be a watermelon';
  const expectedCiphertext =
    '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ';

  const body = await encryptPayload(plaintext, uaPublic, authSecret, {
    asPrivate,
    asPublic,
    salt,
  });

  const expectedHeader = concatBytes(
    base64UrlDecode(salt),
    Uint8Array.of(0, 0, 16, 0, 65),
    base64UrlDecode(asPublic),
  );
  const expected = concatBytes(
    expectedHeader,
    base64UrlDecode(expectedCiphertext),
  );

  assert.equal(
    base64UrlEncode(body),
    base64UrlEncode(expected),
    'RFC 8291 Appendix A body must match byte-for-byte',
  );
  assert.equal(expected.length, 86 + 41 + 1 + 16);
  console.log('PASS  RFC 8291 Appendix A test vector (aes128gcm byte-exact)');
}

// ---------------------------------------------------------------------------
// 2) Round-trip: encrypt with random keys, decrypt as the browser would
// ---------------------------------------------------------------------------
function decryptAsUserAgent(body, uaPrivateKey, uaPublicRaw, authSecret) {
  const salt = body.slice(0, 16);
  const rs = new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0);
  assert.equal(rs, 4096);
  const idlen = body[20];
  assert.equal(idlen, 65);
  const asPublic = body.slice(21, 21 + idlen);
  const ciphertext = body.slice(21 + idlen);

  // synchronous-ish decrypt done with async steps below
  return (async () => {
    const asKey = await crypto.subtle.importKey(
      'raw',
      asPublic,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );
    const ecdh = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'ECDH', public: asKey },
        uaPrivateKey,
        256,
      ),
    );
    const hmac = async (keyBytes, data) => {
      const k = await crypto.subtle.importKey(
        'raw',
        keyBytes,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      );
      return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
    };
    const prkKey = await hmac(authSecret, ecdh);
    const keyInfo = concatBytes(
      encoder.encode('WebPush: info'),
      Uint8Array.of(0),
      uaPublicRaw,
      asPublic,
    );
    const ikm = await hmac(prkKey, concatBytes(keyInfo, Uint8Array.of(1)));
    const prk = await hmac(salt, ikm);
    const cek = (
      await hmac(
        prk,
        concatBytes(
          encoder.encode('Content-Encoding: aes128gcm'),
          Uint8Array.of(0, 1),
        ),
      )
    ).slice(0, 16);
    const nonce = (
      await hmac(
        prk,
        concatBytes(
          encoder.encode('Content-Encoding: nonce'),
          Uint8Array.of(0, 1),
        ),
      )
    ).slice(0, 12);
    const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, [
      'decrypt',
    ]);
    const plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: nonce, tagLength: 128 },
        aesKey,
        ciphertext,
      ),
    );
    assert.equal(plain[plain.length - 1], 0x02, 'record delimiter must be 0x02');
    return decoder.decode(plain.slice(0, -1));
  })();
}

{
  const uaKeys = crypto.webcrypto.subtle
    ? await crypto.webcrypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveBits'],
      )
    : await crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveBits'],
      );
  const uaPublicRaw = new Uint8Array(
    await crypto.subtle.exportKey('raw', uaKeys.publicKey),
  );
  const authSecret = crypto.randomBytes(16);
  const payload = JSON.stringify({
    title: '专注完成 · 编程',
    body: '45 分钟专注已结束，起来走走。',
    tag: 'pomodoro',
    url: '/',
  });

  const body = await encryptPayload(
    payload,
    base64UrlEncode(uaPublicRaw),
    base64UrlEncode(authSecret),
  );
  const decrypted = await decryptAsUserAgent(
    body,
    uaKeys.privateKey,
    uaPublicRaw,
    authSecret,
  );
  assert.equal(decrypted, payload);
  console.log('PASS  Round-trip encrypt/decrypt with fresh P-256 keys');
}

// ---------------------------------------------------------------------------
// 3) VAPID JWT structure + ES256 signature verification
// ---------------------------------------------------------------------------
{
  const { publicKey, privateKey } = await generateVapidKeys();
  const endpoint = 'https://web.push.apple.com/QExamplePushEndpointToken123';
  const jwt = await createVapidJwt(
    endpoint,
    publicKey,
    privateKey,
    'mailto:suobai66@gmail.com',
  );
  const [h, p, s] = jwt.split('.');
  const header = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
  const claims = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
  assert.equal(header.alg, 'ES256');
  assert.equal(header.typ, 'JWT');
  assert.equal(claims.aud, 'https://web.push.apple.com');
  assert.equal(claims.sub, 'mailto:suobai66@gmail.com');
  assert.ok(claims.exp > Math.floor(Date.now() / 1000) + 3600);

  const sig = base64UrlDecode(s);
  assert.equal(sig.length, 64, 'JOSE ES256 signature must be r||s (64 bytes)');

  const pub = base64UrlDecode(publicKey);
  const jwk = {
    kty: 'EC',
    crv: 'P-256',
    x: base64UrlEncode(pub.slice(1, 33)),
    y: base64UrlEncode(pub.slice(33, 65)),
    ext: true,
  };
  const verifyKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify'],
  );
  const valid = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    verifyKey,
    sig,
    encoder.encode(`${h}.${p}`),
  );
  assert.equal(valid, true, 'VAPID JWT signature must verify');
  console.log('PASS  VAPID ES256 JWT header/claims/signature');
}

// ---------------------------------------------------------------------------
// 4) sendWebPush — headers + payload decrypt (mock fetch, no network)
// ---------------------------------------------------------------------------
{
  const { publicKey, privateKey } = await generateVapidKeys();
  const uaKeys = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );
  const uaPublicRaw = new Uint8Array(
    await crypto.subtle.exportKey('raw', uaKeys.publicKey),
  );
  const authSecret = crypto.randomBytes(16);

  let captured = null;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    captured = { url, init };
    return new Response('', { status: 201 });
  };
  try {
    const result = await sendWebPush(
      {
        VAPID_PUBLIC_KEY: publicKey,
        VAPID_PRIVATE_KEY: privateKey,
        VAPID_SUBJECT: 'mailto:suobai66@gmail.com',
      },
      {
        endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
        keys: {
          p256dh: base64UrlEncode(uaPublicRaw),
          auth: base64UrlEncode(authSecret),
        },
      },
      { title: 'CompoundOS 测试推送', body: '后台推送已连接', tag: 'test', url: '/' },
      { ttl: 300, urgency: 'high' },
    );

    assert.equal(result.ok, true);
    assert.equal(result.status, 201);
    assert.equal(captured.url, 'https://fcm.googleapis.com/fcm/send/abc123');
    assert.equal(captured.init.method, 'POST');
    assert.equal(captured.init.headers['Content-Encoding'], 'aes128gcm');
    assert.equal(captured.init.headers.TTL, '300');
    assert.equal(captured.init.headers.Urgency, 'high');
    assert.match(
      captured.init.headers.Authorization,
      /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/,
    );
    assert.ok(captured.init.body instanceof Uint8Array);

    const decrypted = await decryptAsUserAgent(
      captured.init.body,
      uaKeys.privateKey,
      uaPublicRaw,
      authSecret,
    );
    assert.deepEqual(JSON.parse(decrypted), {
      title: 'CompoundOS 测试推送',
      body: '后台推送已连接',
      tag: 'test',
      url: '/',
    });

    // Multi-byte UTF-8 payload guard (1400 CJK chars = 4200 UTF-8 bytes > 3990, even though .length = 1400)
    await assert.rejects(
      () =>
        sendWebPush(
          {
            VAPID_PUBLIC_KEY: publicKey,
            VAPID_PRIVATE_KEY: privateKey,
            VAPID_SUBJECT: 'mailto:suobai66@gmail.com',
          },
          {
            endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
            keys: {
              p256dh: base64UrlEncode(uaPublicRaw),
              auth: base64UrlEncode(authSecret),
            },
          },
          { title: '长中文测试', body: '中'.repeat(1400), tag: 'cjk', url: '/' },
        ),
      /3993-byte/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
  console.log('PASS  sendWebPush headers + encrypted payload + UTF-8 byte guard');
}

console.log('\nAll webpush tests passed.');
