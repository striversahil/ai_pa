// Guard: cache invalidation is visible to every Worker isolate at once
// (founder report 2026-12-17: saves "undo themselves" on every dashboard).
// cacheDel / cacheDelPrefix / bumpRev bump a D1 generation (mig 0252), every
// cached read compares the generations its copy was built from, and live
// events + write responses wait for pending invalidations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('cache-gens: table exists and bumps are upserts', () => {
  assert.match(read('founder-os_backend/migrations/0252_cache_generations.sql'), /CREATE TABLE IF NOT EXISTS CacheGen \(k TEXT PRIMARY KEY, gen INTEGER/);
  const g = read('founder-os_backend/src/shared/cache-gens.ts');
  assert.match(g, /ON CONFLICT\(k\) DO UPDATE SET gen = gen \+ 1/);
  assert.match(g, /export async function settleInvalidations/);
});

test('cache-gens: every invalidation path bumps a generation', () => {
  const c = read('founder-os_backend/src/shared/cache.ts');
  assert.match(c, /memory\.delete\(fullKey\);\s*\/\/[^\n]*\n\s*await bumpGen\(key\);/, 'cacheDel');
  assert.match(c, /await bumpGen\(genKeyForPrefix\(prefix\)\);/, 'cacheDelPrefix');
  assert.match(c, /await bumpGen\(`\$\{REV_PREFIX\}\$\{name\}`\);/, 'bumpRev');
  // Revisions read from the database (no 10s memo when D1 is bound).
  assert.match(c, /const g = await readGens\(`\$\{REV_PREFIX\}\$\{name\}`, true\);/);
});

test('cache-gens: reads check generations taken before compute', () => {
  const c = read('founder-os_backend/src/shared/cache.ts');
  const body = c.slice(c.indexOf('export async function cached<T>'));
  assert.ok(body.indexOf('readGens(key)') < body.indexOf('compute()'), 'generations read before compute');
  assert.match(body, /cacheSet\(key, computed, ttlMs, gens\)/);
  assert.match(c, /if \(e\.gens && !sameGens\(e\.gens, await readGens\(key\)\)\) return null;/, 'cacheGet checks too');
});

test('cache-gens: live events and write responses wait for invalidations', () => {
  const live = read('founder-os_backend/src/live.ts');
  assert.match(live, /settleInvalidations\(\)\.then\(\(\) => stub/);
  assert.match(live, /export async function flushLiveAfterWrite/);
  const ctx = read('founder-os_backend/src/worker/context.ts');
  const flush = ctx.indexOf('flushLiveAfterWrite(c, next)');
  const auto = ctx.indexOf('if (hasLiveBroadcasted(c)) return;');
  assert.ok(flush > 0 && flush < auto, 'flush middleware wraps the auto-live broadcast');
});

test('cache-gens: covering keys include every boundary prefix', async () => {
  // Pure logic re-stated: a prefix normalised by genKeyForPrefix is always a
  // covering key of any key that starts with the original prefix.
  const isB = (ch) => !/[A-Za-z0-9]/.test(ch);
  const covering = (k) => { const o = ['']; for (let i = 0; i < k.length - 1; i++) if (isB(k[i])) o.push(k.slice(0, i + 1)); o.push(k); return o; };
  const norm = (p) => { if (!p || isB(p[p.length - 1])) return p; for (let i = p.length - 1; i >= 0; i--) if (isB(p[i])) return p.slice(0, i + 1); return ''; };
  for (const [prefix, key] of [['telecalling:dashboard:', 'telecalling:dashboard:a=1:today'], ['accounts:data', 'accounts:data:2026-12-17:all'], ['product-line:rates:v1:', 'product-line:rates:v1:42']]) {
    assert.ok(covering(key).includes(norm(prefix)), `${prefix} covers ${key}`);
  }
  const g = read('founder-os_backend/src/shared/cache-gens.ts');
  assert.match(g, /const isBoundary = \(ch: string\): boolean => !\/\[A-Za-z0-9\]\/\.test\(ch\);/);
});
