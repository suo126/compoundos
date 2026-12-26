import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { register } from 'node:module';
import test from 'node:test';

register(new URL('./ts-loader.mjs', import.meta.url));

const {
  appendToGoogleSheets,
  appendToMonthlyGoogleDoc,
  mintGoogleServiceAccountJwt,
  resetGoogleClientCachesForTests,
  sanitizeSheetCell,
} = await import('../src/lib/google.ts');

const { isAllowedPushEndpoint } = await import(
  '../workers/push-scheduler/src/index.mjs'
);

const { privateKey: rsaPrivatePem, publicKey: rsaPublicPem } =
  crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

test('mintGoogleServiceAccountJwt produces verifiable RS256 JWT via Web Crypto', async () => {
  const jwt = await mintGoogleServiceAccountJwt(
    'bot@compoundos.iam.gserviceaccount.com',
    rsaPrivatePem,
    1_700_000_000,
  );
  const parts = jwt.split('.');
  assert.equal(parts.length, 3);

  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  assert.equal(header.alg, 'RS256');
  assert.equal(claims.iss, 'bot@compoundos.iam.gserviceaccount.com');
  assert.equal(claims.exp - claims.iat, 3600);

  const verified = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${parts[0]}.${parts[1]}`),
    rsaPublicPem,
    Buffer.from(parts[2], 'base64url'),
  );
  assert.equal(verified, true);
});

test('sanitizeSheetCell neutralizes spreadsheet formula injection prefixes', () => {
  assert.equal(sanitizeSheetCell('=HYPERLINK("http://evil")'), `'=HYPERLINK("http://evil")`);
  assert.equal(sanitizeSheetCell('+SUM(A1:A2)'), `'+SUM(A1:A2)`);
  assert.equal(sanitizeSheetCell('-1+2'), `'-1+2`);
  assert.equal(sanitizeSheetCell('@cmd'), `'@cmd`);
  assert.equal(sanitizeSheetCell('正常标题'), '正常标题');
  assert.equal(sanitizeSheetCell(42), 42);
});

test('appendToGoogleSheets & appendToMonthlyGoogleDoc use zero-dep REST API with RAW input', async () => {
  resetGoogleClientCachesForTests();
  const prevEnv = {
    GOOGLE_CLIENT_EMAIL: process.env.GOOGLE_CLIENT_EMAIL,
    GOOGLE_PRIVATE_KEY: process.env.GOOGLE_PRIVATE_KEY,
    GOOGLE_SHEET_ID: process.env.GOOGLE_SHEET_ID,
    GOOGLE_DOCS_FOLDER_ID: process.env.GOOGLE_DOCS_FOLDER_ID,
  };
  process.env.GOOGLE_CLIENT_EMAIL = 'bot@compoundos.iam.gserviceaccount.com';
  process.env.GOOGLE_PRIVATE_KEY = rsaPrivatePem;
  process.env.GOOGLE_SHEET_ID = 'sheet-test-123';
  process.env.GOOGLE_DOCS_FOLDER_ID = 'folder-test-456';

  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    calls.push({ url: u, method: init?.method ?? 'GET', body: init?.body });
    if (u.includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'mock-token', expires_in: 3600 }), {
        status: 200,
      });
    }
    if (u.includes('sheets.googleapis.com') && u.includes('fields=sheets.properties.title')) {
      return new Response(
        JSON.stringify({
          sheets: [
            { properties: { title: 'Daily_Logs' } },
            { properties: { title: 'Knowledge_Index' } },
          ],
        }),
        { status: 200 },
      );
    }
    if (u.includes('sheets.googleapis.com') && u.includes(':append')) {
      assert.ok(u.includes('valueInputOption=RAW'));
      return new Response(JSON.stringify({ updates: { updatedRange: 'Daily_Logs!A2:I2' } }), {
        status: 200,
      });
    }
    if (u.includes('drive/v3/files') && (init?.method ?? 'GET') === 'GET') {
      return new Response(
        JSON.stringify({ files: [{ id: 'doc-999', webViewLink: 'https://docs.google.com/document/d/doc-999/edit' }] }),
        { status: 200 },
      );
    }
    if (u.includes('docs.googleapis.com/v1/documents/doc-999') && !u.includes(':batchUpdate')) {
      return new Response(JSON.stringify({ body: { content: [{ endIndex: 5 }] } }), {
        status: 200,
      });
    }
    if (u.includes(':batchUpdate')) {
      return new Response(JSON.stringify({ replies: [] }), { status: 200 });
    }
    return new Response('{}', { status: 200 });
  };

  try {
    const samplePayload = {
      title: '=恶意公式测试',
      pillar: 'coding',
      takeaways: ['要点一'],
      action_scenario: '下次写接口时使用',
      review_question: '为什么用 RAW?',
      loot_summary: '完成零依赖 Google REST 重构',
      tags: ['Cloudflare'],
      source_type: 'gemini_checkout',
      full_notes: '完整复盘笔记内容',
    };

    const sheetsRes = await appendToGoogleSheets(samplePayload, {
      logDate: '2026-12-26',
      createdAt: '2026-12-26T08:00:00.000Z',
      xpEarned: 30,
      durationMinutes: 45,
    });
    assert.equal(sheetsRes.status, 'ok');
    const appendCall = calls.find((c) => c.url.includes(':append'));
    assert.ok(String(appendCall?.body).includes("'=恶意公式测试"));

    const docsRes = await appendToMonthlyGoogleDoc(samplePayload, {
      logDate: '2026-12-26',
      createdAt: '2026-12-26T08:00:00.000Z',
    });
    assert.equal(docsRes.status, 'ok');
    assert.equal(docsRes.ref, 'https://docs.google.com/document/d/doc-999/edit');
  } finally {
    globalThis.fetch = originalFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('isAllowedPushEndpoint allows legitimate Web Push services and blocks SSRF targets', () => {
  assert.equal(isAllowedPushEndpoint('https://web.push.apple.com/Q12345'), true);
  assert.equal(isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/abc'), true);
  assert.equal(isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/xyz'), true);
  assert.equal(isAllowedPushEndpoint('https://wns2-bl2p.notify.windows.com/w/?token=1'), true);

  // SSRF / non-push / non-https / port / credentials blocked
  assert.equal(isAllowedPushEndpoint('https://169.254.169.254/latest/meta-data/'), false);
  assert.equal(isAllowedPushEndpoint('https://localhost/admin'), false);
  assert.equal(isAllowedPushEndpoint('https://evil.example.com/hook'), false);
  assert.equal(isAllowedPushEndpoint('http://fcm.googleapis.com/fcm/send/abc'), false);
  assert.equal(isAllowedPushEndpoint('https://fcm.googleapis.com:8443/fcm/send/abc'), false);
});
