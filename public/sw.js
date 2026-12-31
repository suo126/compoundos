/*
 * CompoundOS Service Worker — iOS/Desktop PWA Offline Shell + Bounded Asset Cache + Web Push.
 *
 * Cache policy:
 *   - /api/* and /_next/data/* NEVER enter SW cache (fresh auth & live server data).
 *   - HTML navigations use bounded NetworkFirst with route-isolated App Shell offline fallback
 *     ('/legacy' -> '/legacy', all other routes -> '/') so cold-launching offline boots cleanly.
 *   - /manifest.json, /icons/*, /images/* use Stale-While-Revalidate (fast paint + background refresh).
 *   - Content-hashed /_next/static/* uses CacheFirst with bounded entry pruning to protect Safari quota.
 */

const STATIC_CACHE = 'compoundos-static-v15';
const SHELL_CACHE = 'compoundos-shell-v15';
const MAX_STATIC_ENTRIES = 200;
const NAV_TIMEOUT_MS = 4500;

async function pruneCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length > maxEntries) {
      const excess = keys.slice(0, keys.length - maxEntries);
      await Promise.all(excess.map((k) => cache.delete(k)));
    }
  } catch {
    // ignore cache cleanup failures
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const shellCache = await caches.open(SHELL_CACHE);
        const rootRes = await fetch(new Request('/', { cache: 'reload' }));
        if (rootRes && rootRes.ok && rootRes.type === 'basic') {
          await shellCache.put('/', rootRes.clone());
          // 预热首页 HTML 引用的首屏 /_next/static/* 资源，避免首次访问断网重刷白屏
          const html = await rootRes.text().catch(() => '');
          const assetPaths = new Set();
          const assetRe = /\/_next\/static\/[^"'\s<>)]+/g;
          let m;
          while ((m = assetRe.exec(html)) !== null && assetPaths.size < 40) {
            assetPaths.add(m[0]);
          }
          if (assetPaths.size > 0) {
            const staticCache = await caches.open(STATIC_CACHE);
            await Promise.allSettled(
              Array.from(assetPaths).map(async (assetPath) => {
                const req = new Request(assetPath, { credentials: 'same-origin' });
                const existing = await staticCache.match(req);
                if (existing) return;
                const res = await fetch(req);
                if (res && res.ok && res.type === 'basic') {
                  await staticCache.put(req, res.clone());
                }
              }),
            );
          }
        }
      } catch {
        // tolerate offline install gracefully
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(
            (k) =>
              (k.startsWith('compoundos-static-') && k !== STATIC_CACHE) ||
              (k.startsWith('compoundos-shell-') && k !== SHELL_CACHE),
          )
          .map((k) => caches.delete(k)),
      );
      await pruneCache(STATIC_CACHE, MAX_STATIC_ENTRIES);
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
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/_next/data/')) return;

  // 1) HTML 导航请求：限时 NetworkFirst + 按路由隔离的 App Shell 离线兜底（地铁/健身房离线冷启动可用）
  if (req.mode === 'navigate') {
    const cacheKey = url.pathname === '/legacy' ? '/legacy' : '/';
    event.respondWith(
      (async () => {
        const shellCache = await caches.open(SHELL_CACHE);
        let timerId;
        const networkPromise = Promise.resolve()
          .then(() => fetch(req))
          .then((fresh) => {
            if (fresh && fresh.ok && fresh.type === 'basic') {
              shellCache.put(cacheKey, fresh.clone()).catch(() => undefined);
            }
            return fresh;
          })
          .catch(() => null);
        const timeoutPromise = new Promise((resolve) => {
          timerId = setTimeout(() => resolve(null), NAV_TIMEOUT_MS);
        });
        const fresh = await Promise.race([networkPromise, timeoutPromise]);
        if (timerId !== undefined && typeof clearTimeout === 'function') {
          clearTimeout(timerId);
        }
        if (fresh) return fresh;
        const cachedExact = await shellCache.match(req);
        if (cachedExact) return cachedExact;
        const cachedShell = await shellCache.match(cacheKey);
        if (cachedShell) return cachedShell;
        const cachedRoot = await shellCache.match('/');
        if (cachedRoot) return cachedRoot;
        return Response.error();
      })(),
    );
    return;
  }

  // 2) 非哈希静态资源 (/manifest.json, /icons/*, /images/*)：Stale-While-Revalidate
  const isRevalidatingAsset =
    url.pathname === '/manifest.json' ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/images/');

  if (isRevalidatingAsset) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        const cached = await cache.match(req);
        const networkPromise = fetch(req)
          .then((fresh) => {
            if (fresh && fresh.ok && fresh.type === 'basic') {
              cache.put(req, fresh.clone()).catch(() => undefined);
            }
            return fresh;
          })
          .catch(() => null);
        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const fresh = await networkPromise;
        return fresh || Response.error();
      })(),
    );
    return;
  }

  // 3) 内容哈希不可变静态包 (/_next/static/*)：CacheFirst + 容量上限裁剪
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(STATIC_CACHE);
        const cached = await cache.match(req);
        if (cached) return cached;
        try {
          const fresh = await fetch(req);
          if (fresh && fresh.ok && fresh.type === 'basic') {
            await cache.put(req, fresh.clone()).catch(() => undefined);
            event.waitUntil(pruneCache(STATIC_CACHE, MAX_STATIC_ENTRIES));
          }
          return fresh;
        } catch {
          return cached || Response.error();
        }
      })(),
    );
  }
});

function sanitizeSameOriginNotificationPath(raw) {
  if (typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/';
  }
  return trimmed.slice(0, 512);
}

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
          url: sanitizeSameOriginNotificationPath(parsed.url),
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

  const safeUrl = sanitizeSameOriginNotificationPath(payload.url);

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
  const safePath = sanitizeSameOriginNotificationPath(rawUrl);
  const targetUrl = new URL(safePath, self.location.origin).href;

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
