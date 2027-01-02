// debtors-range-limit.test.mjs — Guard: Debtors first load never sends a
// comparison range older than the backend's 1830-day cap.
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const range = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'debtors-tracker', 'range.ts'))).href);
const perfPeriod = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'debtors-tracker', 'performance-period.ts'))).href);

const TODAY = '2027-01-02';

function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)); },
    removeItem: (key) => { store.delete(key); },
    _has: (key) => store.has(key),
  };
}

describe('debtors range cap (frontend mirror + stored-range recovery)', () => {
  it('normalizes valid dates and clamps an over-cap comparison to 1830 days', () => {
    assert.equal(range.DEBTORS_MAX_SPAN_DAYS, 1830);
    const old = range.normalizeRange({ from: '2015-01-01', to: null }, TODAY);
    assert.equal(old.to, null);
    assert.equal(old.from, range.addDaysIso(TODAY, -1830));
    assert.equal(range.daysBetweenIso(old.from, TODAY), 1830);

    const malformed = range.normalizeRange({ from: 'not-a-date', to: '2027-01-01' }, TODAY);
    assert.deepEqual(malformed, { from: null, to: '2027-01-01' });
    // Clearing the snapshot keeps a valid comparison; an old one is clamped.
    const noSnapshot = range.normalizeRange({ from: '2026-12-01', to: null }, TODAY);
    assert.deepEqual(noSnapshot, { from: '2026-12-01', to: null });
  });

  it('clamps the All time preset to the backend-accepted window', () => {
    const all = range.presetsFor(TODAY, '2014-04-01').find((p) => p.key === 'all');
    assert.equal(all.from, range.addDaysIso(TODAY, -1830));
    assert.ok(range.daysBetweenIso(all.from, all.to) <= range.DEBTORS_MAX_SPAN_DAYS);
    const recent = range.presetsFor(TODAY, '2026-06-01').find((p) => p.key === 'all');
    assert.equal(recent.from, '2026-06-01', 'a recent ledger still uses its true first invoice date');
  });

  it('discards stale over-cap or malformed localStorage ranges instead of refetching with them', () => {
    const oldStore = memoryStorage({ 'debtors:range:v1': JSON.stringify({ from: '2015-01-01', to: null }) });
    globalThis.localStorage = oldStore;
    assert.deepEqual(range.loadStoredRange(), range.LIVE_RANGE);
    assert.equal(oldStore._has('debtors:range:v1'), false, 'stale stored range is removed');

    const badStore = memoryStorage({ 'debtors:range:v1': JSON.stringify({ from: 'nope', to: '' }) });
    globalThis.localStorage = badStore;
    assert.deepEqual(range.loadStoredRange(), range.LIVE_RANGE);

    const goodStore = memoryStorage({ 'debtors:range:v1': JSON.stringify({ from: '2026-12-01', to: '2026-12-20' }) });
    globalThis.localStorage = goodStore;
    assert.deepEqual(range.loadStoredRange(), { from: '2026-12-01', to: '2026-12-20' });
    delete globalThis.localStorage;
  });

  it('clamps custom performance periods and discards stale stored ones', () => {
    const p = perfPeriod.normalizePerformancePeriod({ preset: 'custom', from: '2015-01-01', to: TODAY }, TODAY);
    assert.equal(p.from, range.addDaysIso(TODAY, -1830));
    assert.ok(range.daysBetweenIso(p.from, p.to) <= range.DEBTORS_MAX_SPAN_DAYS);

    const oldStore = memoryStorage({ 'debtors:performance:v1': JSON.stringify({ preset: 'custom', from: '2015-01-01', to: TODAY }) });
    globalThis.localStorage = oldStore;
    assert.equal(perfPeriod.loadStoredPerformancePeriod(), null);
    assert.equal(oldStore._has('debtors:performance:v1'), false);
    delete globalThis.localStorage;

    assert.deepEqual(perfPeriod.defaultPerformancePeriod('2026-12-21'), { preset: 'last_week', from: '2026-12-14', to: '2026-12-20' });
  });

  it('keeps the backend cap and the frontend mirror in sync', () => {
    const backend = readFileSync(join(BACKEND_DIR, 'src', 'automations', 'debtors-tracker', 'as-of.ts'), 'utf8');
    assert.match(backend, /AS_OF_MAX_SPAN_DAYS\s*=\s*366\s*\*\s*5/);
    assert.match(readFileSync(join(FRONTEND_SRC, 'debtors-tracker', 'range.ts'), 'utf8'), /DEBTORS_MAX_SPAN_DAYS\s*=\s*366\s*\*\s*5/);
  });
});
