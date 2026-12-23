// Guard: nobody waits forever on another person's request (2026-12-23).
// Cloudflare never settles the promises of a cancelled request, so a promise
// shared through module state hung every later request for minutes.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, bundleToFile, bundleWorkerToFile } from './_bundle.mjs';

const { shareFlight } = await import(bundleToFile(join(BACKEND_DIR, 'src/shared/single-flight.ts')));
const cacheMod = await import(await bundleWorkerToFile([['initCache, cached, cacheDel, settleInvalidations', 'shared/cache.ts']]));
const never = () => new Promise(() => {});
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

describe('shareFlight', () => {
  it('concurrent callers share one run', async () => {
    const flights = new Map(); let runs = 0;
    const run = async () => { runs++; await tick(40); return 'v'; };
    assert.deepEqual(await Promise.all([1, 2, 3].map(() => shareFlight(flights, 'k', run))), ['v', 'v', 'v']);
    assert.equal(runs, 1);
    assert.equal(flights.size, 0);
  });
  it('an abandoned run is taken over once, not awaited', async () => {
    const flights = new Map(); let runs = 0;
    void shareFlight(flights, 'k', never, 60);
    const run = async () => { runs++; await tick(20); return 'mine'; };
    assert.deepEqual(await Promise.all([shareFlight(flights, 'k', run, 60), shareFlight(flights, 'k', run, 60)]), ['mine', 'mine']);
    assert.equal(runs, 1);
  });
  it('a failure reaches every waiter and is not remembered', async () => {
    const flights = new Map();
    const bad = async () => { await tick(20); throw new Error('no'); };
    const r = await Promise.allSettled([shareFlight(flights, 'k', bad), shareFlight(flights, 'k', bad)]);
    assert.ok(r.every((x) => x.status === 'rejected'));
    assert.equal(await shareFlight(flights, 'k', async () => 1), 1);
  });
});

describe('shared cache', () => {
  it('a save whose cache mark never lands does not hold up other saves for good', async () => {
    let hang = true;
    const stmt = { bind: () => stmt, all: async () => ({ results: [] }), run: () => (hang ? never() : Promise.resolve({})) };
    cacheMod.initCache({ DB: { prepare: () => stmt } });
    void cacheMod.cacheDel('x:1');
    hang = false;
    await cacheMod.cacheDel('x:2');
    const t0 = Date.now();
    await cacheMod.settleInvalidations();
    assert.ok(Date.now() - t0 < 5500, 'bounded wait');
    const t1 = Date.now();
    await cacheMod.settleInvalidations();
    assert.ok(Date.now() - t1 < 200, 'the abandoned mark is dropped');
    cacheMod.initCache(null);
  });
});

// A WeakMap keyed by the request object (worker/viewer.ts) is per request, so it is allowed.
describe('no shared promises in module state', () => {
  it('module-level variables never hold a Promise', () => {
    const bad = [];
    for (const f of readdirSync(join(BACKEND_DIR, 'src'), { recursive: true })) {
      if (!f.endsWith('.ts') || f.startsWith('routes/') || f === 'server.ts') continue;
      readFileSync(join(BACKEND_DIR, 'src', f), 'utf8').split('\n').forEach((line, i) => {
        if (/^(export )?(let|const|var) \w+\s*(:[^=]*Promise<|=\s*new (Map|Set)<.*Promise<)/.test(line) && !/=>/.test(line)) bad.push(`${f}:${i + 1} ${line.trim()}`);
      });
    }
    assert.deepEqual(bad, []);
  });
});
