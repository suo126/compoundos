/**
 * CompoundOS Push Scheduler — companion Cloudflare Worker.
 *
 * Provides:
 *   GET  /health    — public health probe (no auth)
 *   POST /schedule  — queue a Web Push at an exact fire time (DO alarm)
 *   DELETE /cancel  — cancel by { tag } | { endpoint } | { all: true }
 *   POST /notify    — send one Web Push immediately (used by /api/push/test)
 *   GET  /status    — list pending schedules (no secrets returned)
 *
 * All routes except /health require `Authorization: Bearer <PUSH_SCHEDULER_TOKEN>`.
 * VAPID secrets (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`) stay inside this Worker.
 */

import { PushScheduler } from './scheduler.mjs';
import { sendWebPush, base64UrlDecode } from './webpush.mjs';

export { PushScheduler };

const MAX_BODY_BYTES = 16 * 1024;
const TAG_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MAX_HORIZON_MS = 7 * 24 * 60 * 60 * 1000;
const encoder = new TextEncoder();

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function sha256(value) {
  return new Uint8Array(
    await crypto.subtle.digest('SHA-256', encoder.encode(value)),
  );
}

async function constantTimeEqual(a, b) {
  const ha = await sha256(String(a ?? ''));
  const hb = await sha256(String(b ?? ''));
  let diff = 0;
  for (let i = 0; i < ha.length; i += 1) diff |= ha[i] ^ hb[i];
  return diff === 0;
}

async function readJsonBody(request) {
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > MAX_BODY_BYTES) {
    throw new Error('BODY_TOO_LARGE');
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    throw new Error('BODY_TOO_LARGE');
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('INVALID_JSON');
  }
}

function validateNotification(raw) {
  if (!raw || typeof raw !== 'object') return { error: 'notification is required' };
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const body = typeof raw.body === 'string' ? raw.body.trim() : '';
  if (!title || title.length > 120) return { error: 'notification.title must be 1-120 chars' };
  if (!body || body.length > 400) return { error: 'notification.body must be 1-400 chars' };
  const tag = typeof raw.tag === 'string' && raw.tag ? raw.tag : undefined;
  if (tag && !TAG_PATTERN.test(tag)) return { error: 'notification.tag is invalid' };
  let url = typeof raw.url === 'string' && raw.url ? raw.url.trim() : '/';
  if (url.length > 512) return { error: 'notification.url is too long' };
  if (!url.startsWith('/') && !url.startsWith('https://')) {
    return { error: 'notification.url must be a relative path or https URL' };
  }
  return { value: { title, body, ...(tag ? { tag } : {}), url } };
}

const ALLOWED_PUSH_HOST_SUFFIXES = [
  '.push.apple.com',
  '.notify.windows.com',
  '.push.services.mozilla.com',
  '.cloudmessaging.edge.microsoft.com',
  '.push.samsungosp.com',
  '.push.opera.com',
];

const ALLOWED_PUSH_EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
  'wns.windows.com',
]);

export function isAllowedPushEndpoint(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password || parsed.port) return false;
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_PUSH_EXACT_HOSTS.has(host)) return true;
    return ALLOWED_PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}

function validateSubscription(raw) {
  if (!raw || typeof raw !== 'object') return { error: 'subscription is required' };
  const endpoint = typeof raw.endpoint === 'string' ? raw.endpoint : '';
  if (!endpoint.startsWith('https://') || endpoint.length > 2048 || !isAllowedPushEndpoint(endpoint)) {
    return { error: 'subscription.endpoint must be a recognized Web Push service https URL' };
  }
  const p256dh = raw.keys?.p256dh;
  const auth = raw.keys?.auth;
  if (typeof p256dh !== 'string' || typeof auth !== 'string') {
    return { error: 'subscription.keys is required' };
  }
  try {
    const pub = base64UrlDecode(p256dh);
    const authBytes = base64UrlDecode(auth);
    if (pub.length !== 65 || pub[0] !== 0x04) {
      return { error: 'subscription.keys.p256dh is not a valid P-256 public key' };
    }
    if (authBytes.length < 16) {
      return { error: 'subscription.keys.auth is too short' };
    }
  } catch {
    return { error: 'subscription.keys is not valid base64url' };
  }
  return { value: { endpoint, keys: { p256dh, auth } } };
}

function validateTtl(raw) {
  if (raw === undefined || raw === null) return 3600;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 3600;
  return Math.max(0, Math.min(86400, Math.round(n)));
}

function validateUrgency(raw) {
  return ['very-low', 'low', 'normal', 'high'].includes(raw) ? raw : 'high';
}

function validateTag(raw) {
  const tag = typeof raw === 'string' ? raw : '';
  return TAG_PATTERN.test(tag) ? tag : null;
}

const pushSchedulerWorker = {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/health' && request.method === 'GET') {
      return jsonResponse({
        ok: true,
        service: 'compoundos-push-scheduler',
        time: new Date().toISOString(),
      });
    }

    if (!env.PUSH_SCHEDULER_TOKEN) {
      return jsonResponse(
        { ok: false, error: 'PUSH_SCHEDULER_TOKEN is not configured' },
        503,
      );
    }

    const authHeader = request.headers.get('authorization') || '';
    const authorized = await constantTimeEqual(
      authHeader,
      `Bearer ${env.PUSH_SCHEDULER_TOKEN}`,
    );
    if (!authorized) {
      return jsonResponse({ ok: false, error: 'Unauthorized' }, 401);
    }

    try {
      if (url.pathname === '/schedule' && request.method === 'POST') {
        const body = await readJsonBody(request);
        const tag = validateTag(body?.tag);
        if (!tag) return jsonResponse({ ok: false, error: 'Invalid tag' }, 400);

        const notification = validateNotification(body?.notification);
        if (notification.error) {
          return jsonResponse({ ok: false, error: notification.error }, 400);
        }
        const subscription = validateSubscription(body?.subscription);
        if (subscription.error) {
          return jsonResponse({ ok: false, error: subscription.error }, 400);
        }

        const fireAt = Number(body?.fireAt);
        if (!Number.isFinite(fireAt)) {
          return jsonResponse({ ok: false, error: 'Invalid fireAt' }, 400);
        }
        if (fireAt > Date.now() + MAX_HORIZON_MS) {
          return jsonResponse({ ok: false, error: 'fireAt is too far ahead' }, 400);
        }

        const stub = env.PUSH_SCHEDULER.get(
          env.PUSH_SCHEDULER.idFromName('global'),
        );
        return stub.fetch('https://do.internal/schedule', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tag,
            fireAt,
            ...(body?.repeatIntervalMs ? { repeatIntervalMs: Number(body.repeatIntervalMs) } : {}),
            notification: notification.value,
            subscription: subscription.value,
            ttl: validateTtl(body?.ttl),
            urgency: validateUrgency(body?.urgency),
          }),
        });
      }

      if (
        url.pathname === '/cancel' &&
        (request.method === 'DELETE' || request.method === 'POST')
      ) {
        let body = {};
        if (request.headers.get('content-length') !== '0') {
          try {
            body = await readJsonBody(request);
          } catch {
            body = {};
          }
        }
        const stub = env.PUSH_SCHEDULER.get(
          env.PUSH_SCHEDULER.idFromName('global'),
        );
        return stub.fetch('https://do.internal/cancel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body ?? {}),
        });
      }

      if (url.pathname === '/notify' && request.method === 'POST') {
        const body = await readJsonBody(request);
        const notification = validateNotification(body?.notification);
        if (notification.error) {
          return jsonResponse({ ok: false, error: notification.error }, 400);
        }
        const subscription = validateSubscription(body?.subscription);
        if (subscription.error) {
          return jsonResponse({ ok: false, error: subscription.error }, 400);
        }
        if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
          return jsonResponse(
            { ok: false, error: 'VAPID keys are not configured' },
            503,
          );
        }
        const result = await sendWebPush(
          env,
          subscription.value,
          notification.value,
          {
            ttl: validateTtl(body?.ttl),
            urgency: validateUrgency(body?.urgency),
          },
        );
        // Return HTTP 200 whenever the request itself was valid: the caller
        // inspects { ok, status, expired, error } to clean up stale subscriptions.
        return jsonResponse({ ...result }, 200);
      }

      if (url.pathname === '/status' && request.method === 'GET') {
        const stub = env.PUSH_SCHEDULER.get(
          env.PUSH_SCHEDULER.idFromName('global'),
        );
        return stub.fetch('https://do.internal/status', { method: 'GET' });
      }

      return jsonResponse({ ok: false, error: 'Not found' }, 404);
    } catch (err) {
      if (err instanceof Error && err.message === 'BODY_TOO_LARGE') {
        return jsonResponse({ ok: false, error: 'Request body too large' }, 413);
      }
      if (err instanceof Error && err.message === 'INVALID_JSON') {
        return jsonResponse({ ok: false, error: 'Invalid JSON body' }, 400);
      }
      console.error('[push-scheduler] internal error:', err);
      return jsonResponse(
        { ok: false, error: 'Internal scheduler error' },
        500,
      );
    }
  },
};

export default pushSchedulerWorker;
