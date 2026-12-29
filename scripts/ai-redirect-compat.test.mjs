import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

function readRepoFile(relPath) {
  return readFileSync(new URL(`../${relPath}`, import.meta.url), 'utf8');
}

// Regression guard for the 2026-12-29 5ms-502 incident:
// Outbound AI fetch calls use `redirect: 'error'`, which workerd only accepts when
// compatibility_date >= 2026-12-22 OR the `fetch_redirect_error` compatibility flag
// is enabled. Without either, fetch() rejects immediately with TypeError before
// sending any request, producing instant 502s on /api/ai/assist and /usage.
test('wrangler.jsonc enables redirect:error support for workerd outbound fetch', () => {
  const raw = readRepoFile('wrangler.jsonc');
  const config = JSON.parse(raw);
  const flags = Array.isArray(config.compatibility_flags) ? config.compatibility_flags : [];
  const compatDate = String(config.compatibility_date ?? '');
  const supportsFetchRedirectError =
    flags.includes('fetch_redirect_error') || compatDate >= '2026-12-22';

  assert.ok(
    supportsFetchRedirectError,
    'wrangler.jsonc must keep "fetch_redirect_error" in compatibility_flags (or set compatibility_date >= 2026-12-22) while outbound AI fetches use redirect: "error"',
  );
});

test('outbound AI/checkout fetch call sites keep redirect:error SSRF guard', () => {
  const files = [
    'src/lib/ai-gateway.ts',
    'src/app/api/ai/interrogate/route.ts',
    'src/app/api/checkout/route.ts',
  ];
  for (const file of files) {
    assert.match(
      readRepoFile(file),
      /redirect:\s*'error'/,
      `${file} must keep redirect: 'error' on outbound server-side fetch calls`,
    );
  }
});
