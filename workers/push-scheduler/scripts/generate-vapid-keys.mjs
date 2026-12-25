#!/usr/bin/env node
/**
 * Generate VAPID (P-256) keys + a random PUSH_SCHEDULER_TOKEN.
 *
 * Security:
 *   - Private key / token are NEVER printed to stdout.
 *   - Secrets are written to JSON files with 0600 permissions, which are
 *     gitignored (workers/push-scheduler/.push-*.json).
 *
 * Usage:
 *   node workers/push-scheduler/scripts/generate-vapid-keys.mjs
 *   node workers/push-scheduler/scripts/generate-vapid-keys.mjs --scheduler-url https://compoundos-push-scheduler.<sub>.workers.dev
 *   node workers/push-scheduler/scripts/generate-vapid-keys.mjs --force
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateVapidKeys } from '../src/webpush.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const workerDir = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const force = args.includes('--force');
const urlArgIndex = args.indexOf('--scheduler-url');
const schedulerUrl =
  urlArgIndex >= 0 ? String(args[urlArgIndex + 1] || '').replace(/\/+$/, '') : '';
const outDirIndex = args.indexOf('--out-dir');
const outDir =
  outDirIndex >= 0 ? path.resolve(args[outDirIndex + 1] || '') : workerDir;

const workerSecretsPath = path.join(outDir, '.push-secrets.json');
const mainSecretsPath = path.join(outDir, '.push-main-secrets.json');
const devVarsPath = path.join(outDir, '.dev.vars');

if (!force && (fs.existsSync(workerSecretsPath) || fs.existsSync(mainSecretsPath))) {
  console.error(
    `Refusing to overwrite existing secret files in ${outDir}.\n` +
      'Pass --force to regenerate (this invalidates every existing push subscription).',
  );
  process.exit(1);
}

function writeSecretFile(filePath, payload) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, payload, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // best effort on non-POSIX
  }
}

const { publicKey, privateKey } = await generateVapidKeys();
const token = crypto.randomBytes(32).toString('hex');

const workerSecrets = {
  VAPID_PUBLIC_KEY: publicKey,
  VAPID_PRIVATE_KEY: privateKey,
  PUSH_SCHEDULER_TOKEN: token,
};

writeSecretFile(workerSecretsPath, JSON.stringify(workerSecrets, null, 2) + '\n');

const mainSecrets = {
  VAPID_PUBLIC_KEY: publicKey,
  PUSH_SCHEDULER_TOKEN: token,
  ...(schedulerUrl ? { PUSH_SCHEDULER_URL: schedulerUrl } : {}),
};
writeSecretFile(mainSecretsPath, JSON.stringify(mainSecrets, null, 2) + '\n');

writeSecretFile(
  devVarsPath,
  [
    `VAPID_PUBLIC_KEY=${publicKey}`,
    `VAPID_PRIVATE_KEY=${privateKey}`,
    `PUSH_SCHEDULER_TOKEN=${token}`,
    'VAPID_SUBJECT=https://compoundos.suobai.dpdns.org',
    '',
  ].join('\n'),
);

console.log('VAPID key pair + PUSH_SCHEDULER_TOKEN generated.');
console.log('');
console.log('Public key (safe to share):');
console.log(`  VAPID_PUBLIC_KEY=${publicKey}`);
console.log('');
console.log('Secret files written (mode 0600, gitignored):');
console.log(`  companion Worker secrets : ${path.relative(process.cwd(), workerSecretsPath)}`);
console.log(`  main Web secrets         : ${path.relative(process.cwd(), mainSecretsPath)}`);
console.log(`  wrangler dev vars        : ${path.relative(process.cwd(), devVarsPath)}`);
console.log('');
console.log('Next steps:');
console.log(
  `  1) Upload companion Worker secrets:\n     npx wrangler secret bulk ${path.relative(process.cwd(), workerSecretsPath)} -c workers/push-scheduler/wrangler.jsonc`,
);
console.log(
  '  2) Deploy companion Worker:\n     npx wrangler deploy -c workers/push-scheduler/wrangler.jsonc',
);
if (!schedulerUrl) {
  console.log(
    '  3) Re-run with --scheduler-url https://<your-worker>.workers.dev (or add PUSH_SCHEDULER_URL by hand) to generate the main Worker secrets file.',
  );
} else {
  console.log(
    `  3) Upload main Worker secrets:\n     npx wrangler secret bulk ${path.relative(process.cwd(), mainSecretsPath)} -c wrangler.jsonc`,
  );
}
console.log('  4) Delete the local secret files once uploaded.');
