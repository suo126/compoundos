/*
 * CompoundOS Service Worker — iOS PWA Web Push only.
 *
 * Deliberately NO fetch/cache handler: HTML/API requests always go straight to
 * the network so new deployments are visible immediately (avoiding stale-page
 * regressions). This worker only receives push events and handles notification
 * clicks.
 */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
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
