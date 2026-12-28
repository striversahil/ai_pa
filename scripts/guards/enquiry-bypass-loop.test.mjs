// enquiry-bypass-loop.test.mjs — Guard: a bypassed item runs no quoting loop.
//
// Live incident (Enquiry No 4 - 19 DEC TL, 2026-12-19): item 1 "spouting"
// (spec "SS 304") carried rateAvailable:true AND an open not_available ask
// held by Management. Management's Save auto-marked the unpriced line
// rate-available (zero-only line rule) without answering the ask, and the
// queue predicates counted the stale open ask unconditionally, so the row
// stayed in Pending from Management while the panel rendered only the
// read-only "Decided · rate available" card (the ask controls were hidden
// behind the rateAvailable branch).
//
// Invariants (both queue mirrors + item desk):
//   1. open not_available asks on bypassed items (rateAvailable /
//      notAvailable / internalRates) never hold a queue or item bucket;
//   2. a real open ask on a non-bypassed item still routes to Management;
//   3. toggling the bypass off restores visibility (filter-only);
//   4. normalizeItemWrites auto-answers the ask when a line is bypassed;
//   5. D1 sanitize preserves the bypass note/timestamp and rate unit.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const be = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'queues.ts')));
const fe = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry', 'queue.ts'), { alias: { '@': FRONTEND_SRC } }));
const desk = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry', 'item-desk.ts'), { alias: { '@': FRONTEND_SRC } }));
const writes = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'update-parts', 'pure.ts')));
const store = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'store-parts', 'pure.ts')));
const panel = readFileSync(join(FRONTEND_SRC, 'components', 'ManagementRatesPanel.tsx'), 'utf8');

const at = '2026-12-19T10:56:54.405Z';
const naAsk = (over = {}) => ({
  id: 'lp_mxuayf0l046lvl', kind: 'not_available', text: 'not available',
  openedBy: 'procurement', openedAt: at, holder: 'management', status: 'open', ...over,
});
const liveItems = [{
  name: 'spouting', qty: '', spec: 'SS 304', rates: [],
  rateAvailable: true, notAvailable: false, internalRates: false, loops: [naAsk()],
}];
const liveEnquiry = { id: 'e4', rateStatus: 'finalized', items: liveItems };

describe('not-available ask on a bypassed item never holds a queue', () => {
  it('live Enquiry No 4 shape is decided, not Pending from Management (both mirrors)', () => {
    for (const [side, mod] of [['backend', be], ['frontend', fe]]) {
      assert.equal(mod.isManagementPendingEnquiry(liveEnquiry), false, `${side}: not pending from management`);
      assert.equal(mod.hasPendingNotAvailableWork(liveEnquiry), false, `${side}: ask is moot on bypass`);
      assert.equal(mod.needsActionThread(liveEnquiry), false, `${side}: nothing owed by a desk`);
      assert.equal(mod.isManagementHistoryEnquiry(liveEnquiry), true, `${side}: concluded`);
    }
    const b = desk.itemBuckets(liveEnquiry, [], 'management');
    assert.deepEqual([b.sales, b.procurement, b.management, b.query], [[], [], [], []]);
    assert.deepEqual(b.closed, [0], 'counts as decided / closed');
  });

  it('a non-bypassed line with an open ask still routes to Management', () => {
    const real = { id: 'e', items: [{ name: 'x', loops: [naAsk()] }] };
    for (const [side, mod] of [['backend', be], ['frontend', fe]]) {
      assert.equal(mod.isManagementPendingEnquiry(real), true, `${side}: real ask stays pending`);
      assert.equal(mod.hasPendingNotAvailableWork(real), true, `${side}: real ask counts`);
      assert.equal(mod.needsActionThread(real), true, `${side}: real ask needs action`);
    }
    const b = desk.itemBuckets(real, [], 'management');
    assert.deepEqual(b.management, [0]);
  });

  it('all bypass flags hide the stale ask; toggle-off restores it', () => {
    for (const flag of ['rateAvailable', 'notAvailable', 'internalRates']) {
      // internalRates still owes Management a pricing decision when undecided;
      // give it a final rate so the only thing left would be the stale ask.
      const item = { name: 'x', [flag]: true, loops: [naAsk()], ...(flag === 'internalRates' ? { finalRate: 12 } : {}) };
      assert.equal(be.hasPendingNotAvailableWork({ items: [item] }), false, `backend ${flag}`);
      assert.equal(fe.hasPendingNotAvailableWork({ items: [item] }), false, `frontend ${flag}`);
      assert.deepEqual(desk.itemBuckets({ id: 'e', items: [item] }, [], 'management').management, [], `desk ${flag}`);
    }
    const restored = { id: 'e', items: [{ name: 'x', rateAvailable: false, loops: [naAsk()] }] };
    assert.equal(be.isManagementPendingEnquiry(restored), true);
    assert.equal(fe.isManagementPendingEnquiry(restored), true);
    assert.deepEqual(desk.itemBuckets(restored, [], 'management').management, [0]);
  });
});

describe('bypassing a line settles its pending ask', () => {
  it('normalizeItemWrites auto-answers the open not-available ask', () => {
    const stored = { name: 'spouting', qty: '', spec: 'SS 304', rates: [], loops: [naAsk()] };
    const out = writes.normalizeItemWrites(
      [{ ...stored, rateAvailable: true }],
      { storedItems: [stored], privileged: true, restricted: false, actingProcurement: false, surface: 'management' },
    )[0];
    const rec = (out.loops ?? []).find((l) => l.id === 'lp_mxuayf0l046lvl');
    assert.equal(rec?.status, 'answered');
    assert.match(String(rec?.answer?.text ?? ''), /bypassed/i);
    assert.ok(rec?.closedAt);
  });

  it('Management Save never auto-marks a line with an open not-available ask', () => {
    assert.match(panel, /const hasNotAvailableAsk = openLoops\(it, 'not_available'\)\.length > 0;/);
    assert.match(panel, /if \(isZeroOnlyItem\(it\) && !hasNotAvailableAsk && c && c\.finalRate > 0\)/);
    assert.doesNotMatch(panel, /markRateAvailableItem/);
  });
});

describe('D1 sanitize keeps bypass metadata', () => {
  it('round-trips rateAvailableNote, rateAvailableAt and rateUnit', () => {
    const out = store.sanitize({
      items: [{ name: 'Belt', rates: [], rateAvailable: true, rateAvailableNote: 'Refer to price list', rateAvailableAt: at, rateUnit: 'kg' }],
    });
    assert.equal(out.items[0].rateAvailable, true);
    assert.equal(out.items[0].rateAvailableNote, 'Refer to price list');
    assert.equal(out.items[0].rateAvailableAt, at);
    assert.equal(out.items[0].rateUnit, 'kg');
  });
});
