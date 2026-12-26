/*
 * CompoundOS V8 Service Worker — iOS/Desktop PWA Web Push + Immutable Asset Cache.
 *
 * Cache policy:
 *   - HTML navigations & /api/* requests NEVER enter cache (instant new deployments, zero stale pages).
 *   - Immutable content-hashed Next.js static bundles (/_next/static/*) and static icons (/icons/*)
 *     use CacheFirst in a versioned cache bucket for fast cold-starts & offline shell resilience.
 */

const STATIC_CACHE = 'compoundos-static-v8';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith('compoundos-static-') && k !== STATIC_CACHE)
          .map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) return;

  const isImmutableAsset =
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/manifest.json';

  if (!isImmutableAsset) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(STATIC_CACHE);
      const cached = await cache.match(req);
      if (cached) return cached;
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok && fresh.type === 'basic') {
          cache.put(req, fresh.clone()).catch(() => undefined);
        }
        return fresh;
      } catch {
        return cached || Response.error();
      }
    })(),
  );
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'CompoundOS',
    body: '时间到了，回到指挥舱继续推进。',
    tag: 'compoundos',
    url: '/',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title:
            typeof parsed.title === 'string' && parsed.title.trim()
              ? parsed.title.trim().slice(0, 120)
              : payload.title,
          body:
            typeof parsed.body === 'string' && parsed.body.trim()
              ? parsed.body.trim().slice(0, 400)
              : payload.body,
          tag:
            typeof parsed.tag === 'string' && parsed.tag.trim()
              ? parsed.tag.trim().slice(0, 64)
              : payload.tag,
          url:
            typeof parsed.url === 'string' && parsed.url.trim()
              ? parsed.url.trim()
              : '/',
        };
      }
    } catch {
      try {
        const text = event.data.text();
        if (text && text.trim()) payload.body = text.trim().slice(0, 400);
      } catch {
        // Keep default payload
      }
    }
  }

  const safeUrl =
    payload.url.startsWith('/') || payload.url.startsWith('https://')
      ? payload.url
      : '/';

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.tag,
      renotify: true,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      lang: 'zh-CN',
      data: { url: safeUrl },
      timestamp: Date.now(),
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const rawUrl = event.notification.data && event.notification.data.url;
  const targetUrl =
    typeof rawUrl === 'string' && rawUrl.startsWith('/')
      ? new URL(rawUrl, self.location.origin).href
      : typeof rawUrl === 'string' && rawUrl.startsWith('https://')
        ? rawUrl
        : self.location.origin + '/';

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of windowClients) {
        try {
          const clientUrl = new URL(client.url);
          if (clientUrl.origin === self.location.origin) {
            if (targetUrl !== client.url && typeof client.navigate === 'function') {
              await client.navigate(targetUrl).catch(() => undefined);
            }
            await client.focus();
            return;
          }
        } catch {
          // Ignore malformed client URLs
        }
      }

      await self.clients.openWindow(targetUrl);
    })(),
  );
});
