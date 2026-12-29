// Guard: ₹0 is not a valid price (founder ask 2026-12-18).
//
// Procurement/Management cannot create a ₹0 vendor quote or ₹0 management
// final rate; Management never forwards ₹0 to Sales. Historical ₹0 lines are
// NOT auto-converted to rate-available on an unrelated Save (root-cause fix
// 2026-12-28): rateAvailable is set only by explicit user actions.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const scopes = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'scopes.ts')));
const writes = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'update-parts', 'pure.ts')));
const zero = await import(bundleToFile(join(FRONTEND_SRC, 'components', 'management-rates-panel', 'zero-rate.ts'), { alias: { '@': FRONTEND_SRC } }));
const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const be = (...p) => readFileSync(join(BACKEND_DIR, ...p), 'utf8');

describe('backend rate validation rejects ₹0 at source', () => {
  it('rejects a new ₹0 vendor quote', () => {
    const err = scopes.validateRatesInput([{ name: 'Belt', qty: '1', rates: [{ vendor: 'V', rate: 0 }] }]);
    assert.match(err, /vendor rate must be greater than ₹0/);
  });

  it('rejects a new ₹0 management final rate and a change to ₹0', () => {
    assert.match(scopes.validateRatesInput([{ name: 'Belt', finalRate: 0 }]), /final rate must be greater than ₹0/);
    const stored = [{ name: 'Belt', finalRate: 500 }];
    assert.match(scopes.validateRatesInput([{ name: 'Belt', finalRate: 0 }], stored), /final rate must be greater than ₹0/);
  });

  it('rejects a new ₹0 shared final rate', () => {
    const err = scopes.validateRatesInput([{
      name: 'Belt', rates: [{ vendor: 'V', rate: 100, sharedWithSales: true, sharedFinalRate: 0 }],
    }]);
    assert.match(err, /shared final rate must be greater than ₹0/);
  });

  it('accepts positive rates and leaves historical unchanged ₹0 rows intact', () => {
    assert.equal(scopes.validateRatesInput([{ name: 'Belt', finalRate: 100, rates: [{ vendor: 'V', rate: 80 }] }]), null);
    const storedZeroQuote = [{ name: 'Belt', rates: [{ vendor: 'V', rate: 0 }] }];
    assert.equal(scopes.validateRatesInput([{ name: 'Belt', rates: [{ vendor: 'V', rate: 0 }] }], storedZeroQuote), null);
    const storedZeroFinal = [{ name: 'Belt', finalRate: 0 }];
    assert.equal(scopes.validateRatesInput([{ name: 'Belt', finalRate: 0 }], storedZeroFinal), null);
  });

  it('the update route passes the stored row so only unchanged legacy zeros pass', () => {
    const io = be('src', 'modules', 'enquiries', 'routes-parts', 'io.ts');
    assert.match(io, /validateRatesInput\(\(body as any\)\.items, \(storedForItems as any\)\?\.items\)/);
  });
});

describe('frontend zero-rate guards', () => {
  it('vendor-rate forms refuse ₹0', () => {
    for (const p of [['components', 'ItemRateForm.tsx'], ['components', 'SpecificationsSection.tsx']]) {
      const s = fe(...p);
      assert.match(s, /Rate must be greater than ₹0/, p.join('/'));
      assert.match(s, /<= 0/, p.join('/'));
    }
  });

  it('zero-rate helper detects legacy zero-only lines (no silent auto-mark helper)', () => {
    assert.equal(zero.isZeroOnlyItem({ rates: [{ vendor: 'V', rate: 0 }] }), true);
    assert.equal(zero.isZeroOnlyItem({ rates: [{ vendor: 'V', rate: 5 }] }), false);
    assert.equal(zero.isZeroOnlyItem({ rates: [{ vendor: 'V', rate: 0 }], finalRate: 100 }), false);
    assert.equal(zero.isZeroOnlyItem({ rates: [], rateAvailable: true }), false);
    assert.equal(typeof zero.markRateAvailableItem, 'undefined', 'auto-mark helper must stay deleted');
  });

  it('management rejects ₹0 finals, never forwards ₹0, and never auto-marks rate available on Save', () => {
    const panel = fe('components', 'ManagementRatesPanel.tsx');
    assert.match(panel, /f <= 0\) return null/);
    assert.match(panel, /base <= 0\) return null/);
    assert.doesNotMatch(panel, /Zero-rate quote/);
    assert.match(panel, /isZeroOnlyItem\(it\) && !hasNotAvailableAsk && c && c\.finalRate > 0/);
    assert.doesNotMatch(panel, /markRateAvailableItem/);
    assert.doesNotMatch(panel, /Mark rate available/);
    assert.doesNotMatch(panel, /handleMarkRateAvailable/);
    assert.doesNotMatch(panel, /only has a ₹0 rate/);
  });

  it('quote prefill never gives Sales a ₹0 management rate', () => {
    const queues = be('src', 'modules', 'core-quote', 'queues.ts');
    assert.match(queues, /Number\(it\.finalRate\) > 0/);
  });
});


describe('retired zero-rate auto-mark sentinel is ignored server-side', () => {
  const RETIRED = '₹0 rate not allowed — sales to price';
  const stored = { name: 'Bearing - 6305', qty: '7 Pcs', spec: '', rates: [], lineId: 'ln_1' };
  const ctx = (storedItems = [stored]) => ({
    storedItems, privileged: true, restricted: false, actingProcurement: false, surface: 'management',
  });

  it('a stale pre-2026-12-28 Save/Finalize cannot mark a zero-only line rateAvailable', () => {
    const out = writes.normalizeItemWrites([{
      ...stored,
      rateAvailable: true,
      rateAvailableNote: RETIRED,
      rateAvailableAt: '2026-12-29T09:26:31.568Z',
    }], ctx())[0];
    assert.equal(out.rateAvailable, false);
    assert.equal(out.rateAvailableNote, undefined);
    assert.equal(out.rateAvailableAt, undefined);
  });

  it('the finalize gate still refuses that save after the sentinel is stripped', () => {
    const out = writes.normalizeItemWrites([{
      ...stored,
      rateAvailable: true,
      rateAvailableNote: RETIRED,
      rateAvailableAt: '2026-12-29T09:26:31.568Z',
    }], ctx());
    assert.match(String(writes.assertFinalizeGate(out, 'finalized')), /still need vendor rates/);
  });

  it('explicit price-list referrals and stored bypasses still survive', () => {
    const referred = writes.normalizeItemWrites([{
      ...stored,
      rateAvailable: true,
      rateAvailableNote: 'Refer to price list',
      rateAvailableAt: '2026-12-29T08:45:46.577Z',
    }], ctx())[0];
    assert.equal(referred.rateAvailable, true);
    assert.equal(referred.rateAvailableNote, 'Refer to price list');

    const already = { ...stored, rateAvailable: true };
    const echoed = writes.normalizeItemWrites([{
      ...already,
      rateAvailableNote: RETIRED,
      rateAvailableAt: '2026-12-29T09:26:31.568Z',
    }], ctx([already]))[0];
    assert.equal(echoed.rateAvailable, true);
    assert.equal(echoed.rateAvailableNote, undefined);
  });

  it('migration 0289 repairs only the Enquiry No 6 retired-note lines', () => {
    const sql = readFileSync(join(BACKEND_DIR, 'migrations', '0289_repair_enq6_stale_zero_rate_auto_marks.sql'), 'utf8');
    assert.match(sql, /bb96a8f8-e4d8-4520-b615-90a5a9cf4950/);
    assert.match(sql, /2026-12-29T09:26:31\.568Z/);
    assert.match(sql, /RETIRED|₹0 rate not allowed — sales to price/);
  });
});

describe('rateAvailable can only be turned on by explicit user actions', () => {
  it('only the three click-driven handlers assign rateAvailable: true', () => {
    const allowed = new Set([
      'components/SpecificationsSection.tsx',
      'components/ProcurementQueue.tsx',
      'components/EnquiryTracker.tsx',
    ]);
    const walk = (dir, prefix = '') => readdirSync(dir, { withFileTypes: true }).flatMap((ent) => {
      const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
      if (ent.isDirectory()) return walk(`${dir}/${ent.name}`, rel);
      return /\.(ts|tsx)$/.test(ent.name) ? [rel] : [];
    });
    const offenders = [];
    for (const rel of walk(FRONTEND_SRC)) {
      const text = readFileSync(`${FRONTEND_SRC}/${rel}`, 'utf8');
      if (/rateAvailable\s*:\s*true/.test(text) && !allowed.has(rel)) offenders.push(rel);
    }
    assert.deepEqual(offenders, [], `auto rateAvailable assignment found in: ${offenders.join(', ')}`);
  });

  it('no backend source assigns rateAvailable: true automatically', () => {
    const walk = (dir, prefix = '') => readdirSync(dir, { withFileTypes: true }).flatMap((ent) => {
      const rel = prefix ? `${prefix}/${ent.name}` : ent.name;
      if (ent.isDirectory()) return walk(`${dir}/${ent.name}`, rel);
      return /\.ts$/.test(ent.name) ? [rel] : [];
    });
    const src = `${BACKEND_DIR}/src`;
    const offenders = walk(src).filter((rel) => /rateAvailable\s*[:=]\s*true/.test(readFileSync(`${src}/${rel}`, 'utf8')));
    assert.deepEqual(offenders, [], `backend auto rateAvailable assignment found in: ${offenders.join(', ')}`);
  });
});
