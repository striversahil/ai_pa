/**
 * build-meta.mjs — one release identity shared by the client bundle, PWA
 * service worker and out/version.json.
 *
 * prebuild writes .build-meta.json; next.config inlines buildId/version into
 * the client; postbuild writes out/version.json with the SAME values. A CI
 * release sets BUILD_ID/BUILD_COMMIT so every job/artifact agrees.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const FRONT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const META_FILE = join(FRONT, '.build-meta.json');

function git(args) {
  try {
    return execFileSync('git', args, { cwd: FRONT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

export function createBuildMeta() {
  let pkg = { version: '0.0.0' };
  try { pkg = JSON.parse(readFileSync(join(FRONT, 'package.json'), 'utf8')); } catch { /* keep default */ }
  const commit = process.env.BUILD_COMMIT || process.env.GITHUB_SHA || git(['rev-parse', 'HEAD']) || '';
  const builtAt = process.env.BUILD_BUILT_AT || new Date().toISOString();
  const stamp = new Date(builtAt).getTime().toString(36);
  const buildId = process.env.BUILD_ID || `${commit.slice(0, 8) || 'local'}-${stamp}`;
  const meta = {
    version: process.env.APP_VERSION || pkg.version || '0.0.0',
    buildId,
    builtAt,
    commit,
  };
  writeFileSync(META_FILE, JSON.stringify(meta, null, 2) + '\n');
  return meta;
}

export function readBuildMeta() {
  if (existsSync(META_FILE)) {
    try {
      const meta = JSON.parse(readFileSync(META_FILE, 'utf8'));
      if (meta && typeof meta.buildId === 'string' && meta.buildId) return meta;
    } catch { /* recreate below */ }
  }
  return createBuildMeta();
}
