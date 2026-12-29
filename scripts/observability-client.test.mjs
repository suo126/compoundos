import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  captureClientException,
  sanitizeSentryEvent,
  stripUrlQuery,
} = await import('../src/lib/observability-client.ts');

const REPO_ROOT = process.cwd();

function readRepoFile(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

test('PR-1A: stripUrlQuery removes query params and fragments from absolute and relative URLs', () => {
  assert.equal(
    stripUrlQuery('https://compoundos.example.com/today?pin=123456&token=abc&invite=xyz#section'),
    'https://compoundos.example.com/today',
  );
  assert.equal(
    stripUrlQuery('/api/auth?code=999&secret=s3cr3t&password=pw&key=k1'),
    '/api/auth',
  );
  assert.equal(
    stripUrlQuery('https://compoundos.example.com/vault'),
    'https://compoundos.example.com/vault',
  );
});

test('PR-1A: sanitizeSentryEvent drops dev and localhost/127.0.0.1 events and scrubs sensitive request & breadcrumb data in production', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const hadWindow = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const prevWindow = globalThis.window;

  try {
    // 1. Non-production environment -> dropped
    process.env.NODE_ENV = 'development';
    globalThis.window = { location: { hostname: 'app.compoundos.example' } };
    assert.equal(
      sanitizeSentryEvent({
        request: { url: 'https://app.compoundos.example/today' },
      }),
      null,
    );

    // 2. Production on localhost -> dropped
    process.env.NODE_ENV = 'production';
    globalThis.window = { location: { hostname: 'localhost' } };
    assert.equal(
      sanitizeSentryEvent({
        request: { url: 'http://localhost:3000/today' },
      }),
      null,
    );

    // 3. Production on 127.0.0.1 -> dropped
    globalThis.window = { location: { hostname: '127.0.0.1' } };
    assert.equal(
      sanitizeSentryEvent({
        request: { url: 'http://127.0.0.1:3000/today' },
      }),
      null,
    );

    // 4. Production on public host -> preserved and scrubbed
    globalThis.window = { location: { hostname: 'app.compoundos.example' } };
    const cleaned = sanitizeSentryEvent({
      request: {
        url: 'https://app.compoundos.example/settings?pin=1234&token=tok&secret=sec&invite=inv&key=k&code=c&password=p',
        query_string: 'pin=1234&token=tok',
        headers: { Authorization: 'Bearer secret', Cookie: 'session=abc' },
        cookies: { session: 'abc' },
      },
      breadcrumbs: [
        {
          category: 'fetch',
          data: {
            url: 'https://app.compoundos.example/api/dashboard?token=leak&key=123',
            headers: { 'x-api-key': 'secret' },
            cookie: 'session=abc',
          },
        },
        {
          category: 'navigation',
          data: {
            from: '/today?code=123',
            to: '/vault?invite=456#top',
          },
        },
      ],
    });

    assert.ok(cleaned, 'production public host event should be preserved');
    assert.equal(cleaned.request.url, 'https://app.compoundos.example/settings');
    assert.equal('query_string' in cleaned.request, false);
    assert.equal('headers' in cleaned.request, false);
    assert.equal('cookies' in cleaned.request, false);
    assert.equal(
      cleaned.breadcrumbs[0].data.url,
      'https://app.compoundos.example/api/dashboard',
    );
    assert.equal('headers' in cleaned.breadcrumbs[0].data, false);
    assert.equal('cookie' in cleaned.breadcrumbs[0].data, false);
    assert.equal(cleaned.breadcrumbs[1].data.from, '/today');
    assert.equal(cleaned.breadcrumbs[1].data.to, '/vault');
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (hadWindow) {
      globalThis.window = prevWindow;
    } else {
      delete globalThis.window;
    }
  }
});

test('PR-1A: captureClientException is a safe no-op when uninitialized or on server', () => {
  assert.doesNotThrow(() => {
    captureClientException(new Error('uninitialized boom'), {
      tags: { boundary: 'root' },
      extra: { componentStack: 'at App' },
    });
  });
});

test('PR-1A: next.config.ts CSP allowlists Cloudflare Insights and Sentry ingest without Turnstile or forbidden Sentry packages', () => {
  const nextConfigSrc = readRepoFile('next.config.ts');
  assert.match(
    nextConfigSrc,
    /script-src 'self' 'unsafe-inline'\$\{isDev \? " 'unsafe-eval'" : ''\} https:\/\/static\.cloudflareinsights\.com/,
  );
  assert.match(
    nextConfigSrc,
    /connect-src 'self'\$\{isDev \? ' ws: wss:' : ''\} https:\/\/o4512682745069568\.ingest\.us\.sentry\.io/,
  );
  assert.doesNotMatch(nextConfigSrc, /challenges\.cloudflare\.com/);

  const pkgJson = JSON.parse(readRepoFile('package.json'));
  assert.ok(pkgJson.dependencies['@sentry/browser']);
  assert.equal(pkgJson.dependencies['@sentry/nextjs'], undefined);
  assert.equal(pkgJson.devDependencies['@sentry/nextjs'], undefined);
});

test('PR-1A: ObservabilityBoot is mounted in RootLayout and all 4 error boundaries report to captureClientException', () => {
  const layoutSrc = readRepoFile('src/app/layout.tsx');
  assert.match(layoutSrc, /<ObservabilityBoot\s*\/>/);

  const appErrorSrc = readRepoFile('src/app/error.tsx');
  assert.match(appErrorSrc, /console\.error\('\[CompoundOS AppError\]'/);
  assert.match(appErrorSrc, /captureClientException\(error,\s*\{\s*tags:\s*\{\s*boundary:\s*'root'\s*\}\s*\}\)/);

  const globalErrorSrc = readRepoFile('src/app/global-error.tsx');
  assert.match(globalErrorSrc, /useEffect\(/);
  assert.match(globalErrorSrc, /captureClientException\(error,\s*\{\s*tags:\s*\{\s*boundary:\s*'global'\s*\}\s*\}\)/);

  const tabBoundarySrc = readRepoFile('src/components/TabErrorBoundary.tsx');
  assert.match(tabBoundarySrc, /captureClientException\(error,\s*\{[\s\S]*boundary:\s*'tab'[\s\S]*tab:\s*this\.props\.tabName[\s\S]*componentStack:\s*info\.componentStack/);

  const modalBoundarySrc = readRepoFile('src/components/ModalErrorBoundary.tsx');
  assert.match(modalBoundarySrc, /captureClientException\(error,\s*\{[\s\S]*boundary:\s*'modal'[\s\S]*modal:\s*this\.props\.modalName[\s\S]*componentStack:\s*info\.componentStack/);
});
