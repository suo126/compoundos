import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const SRC_DIR = path.join(ROOT_DIR, 'src');

function tryResolveTsFile(basePath) {
  const candidates = [
    basePath,
    `${basePath}.ts`,
    `${basePath}.tsx`,
    path.join(basePath, 'index.ts'),
    path.join(basePath, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'next/server') {
    const serverJs = path.join(ROOT_DIR, 'node_modules', 'next', 'server.js');
    if (fs.existsSync(serverJs)) {
      return { url: pathToFileURL(fs.realpathSync(serverJs)).href, shortCircuit: true };
    }
  }
  if (specifier.startsWith('@/')) {
    const resolved = tryResolveTsFile(path.join(SRC_DIR, specifier.slice(2)));
    if (resolved) {
      return { url: resolved, shortCircuit: true };
    }
  }
  if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    context.parentURL?.startsWith('file://') &&
    !path.extname(specifier)
  ) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const resolved = tryResolveTsFile(path.resolve(parentDir, specifier));
    if (resolved) {
      return { url: resolved, shortCircuit: true };
    }
  }
  return nextResolve(specifier, context);
}
