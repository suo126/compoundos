/**
 * Minimal RFC 8291 (Web Push message encryption, aes128gcm) + RFC 8292 (VAPID)
 * implementation built purely on Web Crypto.
 *
 * Zero Node.js built-ins / zero npm dependencies, so it runs natively on
 * Cloudflare Workers (and Node.js >= 20 for tests).
 */

const encoder = new TextEncoder();

export function base64UrlEncode(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlDecode(value) {
  const clean = String(value ?? '')
    .trim()
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  if (!clean) return new Uint8Array(0);
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function concatBytes(...chunks) {
  let total = 0;
  for (const chunk of chunks) total += chunk.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function hmacSha256(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, dataBytes));
}

function rawEcJwk(publicRaw, privateScalar) {
  if (publicRaw.length !== 65 || publicRaw[0] !== 0x04) {
    throw new Error('Invalid P-256 uncompressed public key');
  }
  if (privateScalar.length !== 32) {
    throw new Error('Invalid P-256 private scalar');
  }
  return {
    kty: 'EC',
    crv: 'P-256',
    x: base64UrlEncode(publicRaw.slice(1, 33)),
    y: base64UrlEncode(publicRaw.slice(33, 65)),
    d: base64UrlEncode(privateScalar),
    ext: true,
  };
}

/**
 * RFC 8291 §3.4 / RFC 8188 — encrypt a single push payload record.
 *
 * @param {string | Uint8Array} plaintext
 * @param {string} p256dhBase64Url - subscription.keys.p256dh
 * @param {string} authBase64Url - subscription.keys.auth
 * @param {{ asPrivate: string, asPublic: string, salt: string } | null} [fixed]
 *   Deterministic inputs for RFC test vectors only (never used in production).
 * @returns {Promise<Uint8Array>} 86-byte aes128gcm header + ciphertext
 */
export async function encryptPayload(
  plaintext,
  p256dhBase64Url,
  authBase64Url,
  fixed = null,
) {
  const plaintextBytes =
    typeof plaintext === 'string' ? encoder.encode(plaintext) : plaintext;
  const uaPublic = base64UrlDecode(p256dhBase64Url);
  const authSecret = base64UrlDecode(authBase64Url);

  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Invalid subscription p256dh key');
  }
  if (authSecret.length < 16) {
    throw new Error('Invalid subscription auth secret');
  }

  let asPrivateKey;
  let asPublic;
  if (fixed) {
    asPublic = base64UrlDecode(fixed.asPublic);
    asPrivateKey = await crypto.subtle.importKey(
      'jwk',
      rawEcJwk(asPublic, base64UrlDecode(fixed.asPrivate)),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits'],
    );
  } else {
    const keyPair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveBits'],
    );
    asPrivateKey = keyPair.privateKey;
    asPublic = new Uint8Array(
      await crypto.subtle.exportKey('raw', keyPair.publicKey),
    );
  }

  const uaKey = await crypto.subtle.importKey(
    'raw',
    uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: uaKey },
      asPrivateKey,
      256,
    ),
  );

  // PRK_key = HMAC-SHA-256(auth_secret, ecdh_secret)
  const prkKey = await hmacSha256(authSecret, ecdhSecret);
  // key_info = "WebPush: info" || 0x00 || ua_public || as_public
  const keyInfo = concatBytes(
    encoder.encode('WebPush: info'),
    Uint8Array.of(0),
    uaPublic,
    asPublic,
  );
  // IKM = HMAC-SHA-256(PRK_key, key_info || 0x01)
  const ikm = await hmacSha256(prkKey, concatBytes(keyInfo, Uint8Array.of(1)));

  const salt = fixed
    ? base64UrlDecode(fixed.salt)
    : crypto.getRandomValues(new Uint8Array(16));

  // PRK = HMAC-SHA-256(salt, IKM)
  const prk = await hmacSha256(salt, ikm);
  // CEK = HMAC-SHA-256(PRK, "Content-Encoding: aes128gcm" || 0x00 || 0x01)[0..15]
  const cek = (
    await hmacSha256(
      prk,
      concatBytes(
        encoder.encode('Content-Encoding: aes128gcm'),
        Uint8Array.of(0),
        Uint8Array.of(1),
      ),
    )
  ).slice(0, 16);
  // NONCE = HMAC-SHA-256(PRK, "Content-Encoding: nonce" || 0x00 || 0x01)[0..11]
  const nonce = (
    await hmacSha256(
      prk,
      concatBytes(
        encoder.encode('Content-Encoding: nonce'),
        Uint8Array.of(0),
        Uint8Array.of(1),
      ),
    )
  ).slice(0, 12);

  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, [
    'encrypt',
  ]);
  const record = concatBytes(plaintextBytes, Uint8Array.of(0x02));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, tagLength: 128 },
      aesKey,
      record,
    ),
  );

  // RFC 8188 aes128gcm header: salt(16) || rs(4, 4096) || idlen(1) || keyid(as_public)
  const rs = 4096;
  const header = concatBytes(
    salt,
    Uint8Array.of(
      (rs >>> 24) & 0xff,
      (rs >>> 16) & 0xff,
      (rs >>> 8) & 0xff,
      rs & 0xff,
      asPublic.length,
    ),
    asPublic,
  );

  return concatBytes(header, ciphertext);
}

/**
 * Generate a fresh P-256 VAPID key pair as base64url strings.
 *
 * @returns {Promise<{ publicKey: string, privateKey: string }>}
 *   publicKey = 65-byte uncompressed point (base64url)
 *   privateKey = 32-byte private scalar d (base64url)
 */
export async function generateVapidKeys() {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits'],
  );
  const publicRaw = new Uint8Array(
    await crypto.subtle.exportKey('raw', keyPair.publicKey),
  );
  const jwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
  const privateScalar = base64UrlDecode(jwk.d);
  return {
    publicKey: base64UrlEncode(publicRaw),
    privateKey: base64UrlEncode(privateScalar),
  };
}

/**
 * Build an RFC 8292 VAPID JWT (ES256).
 *
 * @param {string} endpoint - push subscription endpoint URL
 * @param {string} publicKeyBase64Url - uncompressed P-256 public key (65 bytes)
 * @param {string} privateKeyBase64Url - P-256 private scalar d (32 bytes)
 * @param {string} subject - mailto: or https: contact for the push service
 * @param {{ ttlSeconds?: number }} [options]
 */
export async function createVapidJwt(
  endpoint,
  publicKeyBase64Url,
  privateKeyBase64Url,
  subject,
  options = {},
) {
  const publicRaw = base64UrlDecode(publicKeyBase64Url);
  const privateScalar = base64UrlDecode(privateKeyBase64Url);
  const jwk = rawEcJwk(publicRaw, privateScalar);
  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );

  const header = base64UrlEncode(
    encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })),
  );
  const nowSeconds = Math.floor(Date.now() / 1000);
  const ttlSeconds = Math.max(60, Math.min(24 * 3600, options.ttlSeconds ?? 12 * 3600));
  const claims = base64UrlEncode(
    encoder.encode(
      JSON.stringify({
        aud: new URL(endpoint).origin,
        exp: nowSeconds + ttlSeconds,
        sub: subject || 'mailto:admin@example.com',
      }),
    ),
  );
  const unsigned = `${header}.${claims}`;
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      encoder.encode(unsigned),
    ),
  );
  return `${unsigned}.${base64UrlEncode(signature)}`;
}

/**
 * Send one Web Push notification to a subscription.
 *
 * @param {{ VAPID_PUBLIC_KEY?: string, VAPID_PRIVATE_KEY?: string, VAPID_SUBJECT?: string }} env
 * @param {{ endpoint: string, keys: { p256dh: string, auth: string } }} subscription
 * @param {{ title: string, body: string, tag?: string, url?: string } | string} notification
 * @param {{ ttl?: number, urgency?: string }} [options]
 */
export async function sendWebPush(env, subscription, notification, options = {}) {
  const endpoint = subscription?.endpoint;
  const p256dh = subscription?.keys?.p256dh;
  const auth = subscription?.keys?.auth;
  if (typeof endpoint !== 'string' || !endpoint.startsWith('https://')) {
    throw new Error('Invalid push subscription endpoint');
  }
  if (typeof p256dh !== 'string' || typeof auth !== 'string') {
    throw new Error('Invalid push subscription keys');
  }
  if (!env?.VAPID_PUBLIC_KEY || !env?.VAPID_PRIVATE_KEY) {
    throw new Error('VAPID keys are not configured on this Worker');
  }

  const payload =
    typeof notification === 'string' ? notification : JSON.stringify(notification);
  const payloadBytes = new TextEncoder().encode(payload).byteLength;
  if (payloadBytes > 3990) {
    throw new Error('Push payload exceeds 3993-byte aes128gcm limit');
  }

  const body = await encryptPayload(payload, p256dh, auth);
  const jwt = await createVapidJwt(
    endpoint,
    env.VAPID_PUBLIC_KEY,
    env.VAPID_PRIVATE_KEY,
    env.VAPID_SUBJECT || 'mailto:admin@example.com',
  );

  const ttl = Number.isFinite(options.ttl)
    ? Math.max(0, Math.min(86400, Math.round(options.ttl)))
    : 3600;
  const urgency = ['very-low', 'low', 'normal', 'high'].includes(options.urgency)
    ? options.urgency
    : 'high';

  const res = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    headers: {
      Authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(ttl),
      Urgency: urgency,
    },
    body,
    signal: AbortSignal.timeout(8000),
  });

  const text = await res.text().catch(() => '');
  return {
    ok: res.ok,
    status: res.status,
    expired: res.status === 404 || res.status === 410,
    error: res.ok
      ? null
      : (text || res.statusText || 'Push service error').slice(0, 400),
  };
}
