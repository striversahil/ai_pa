// Guard: ₹0 is not a valid price (founder ask 2026-12-18).
//
// Procurement/Management cannot create a ₹0 vendor quote or ₹0 management
// final rate; Management never forwards ₹0 to Sales. Historical ₹0 lines are
// marked rate-available so Sales prices them (unpriced zero-only lines are
// auto-converted on Save/Finalize).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const scopes = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'scopes.ts')));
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

  it('zero-rate helper detects legacy zero-only lines and clears them on mark-available', () => {
    assert.equal(zero.isZeroOnlyItem({ rates: [{ vendor: 'V', rate: 0 }] }), true);
    assert.equal(zero.isZeroOnlyItem({ rates: [{ vendor: 'V', rate: 5 }] }), false);
    assert.equal(zero.isZeroOnlyItem({ rates: [{ vendor: 'V', rate: 0 }], finalRate: 100 }), false);
    assert.equal(zero.isZeroOnlyItem({ rates: [], rateAvailable: true }), false);
    const marked = zero.markRateAvailableItem({
      name: 'Belt', rates: [{ vendor: 'V', rate: 0 }], finalRate: 0, markup: 10, selectedVendor: 'V', selectedRateIdx: 0,
    });
    assert.equal(marked.rateAvailable, true);
    assert.equal(marked.rateAvailableNote, zero.RATE_AVAILABLE_ZERO_NOTE);
    assert.equal(marked.finalRate, undefined);
    assert.equal(marked.markup, undefined);
    assert.equal(marked.selectedVendor, undefined);
    assert.deepEqual(marked.rates, []);
  });

  it('management rejects ₹0 finals, never forwards ₹0, and has no manual Mark rate available control', () => {
    const panel = fe('components', 'ManagementRatesPanel.tsx');
    assert.match(panel, /f <= 0\) return null/);
    assert.match(panel, /base <= 0\) return null/);
    assert.doesNotMatch(panel, /Zero-rate quote/);
    assert.match(panel, /if \(isZeroOnlyItem\(it\) && !hasNotAvailableAsk\)/);
    assert.match(panel, /return markRateAvailableItem\(out\)/);
    assert.doesNotMatch(panel, /Mark rate available/);
    assert.doesNotMatch(panel, /handleMarkRateAvailable/);
    assert.doesNotMatch(panel, /only has a ₹0 rate/);
  });

  it('quote prefill never gives Sales a ₹0 management rate', () => {
    const queues = be('src', 'modules', 'core-quote', 'queues.ts');
    assert.match(queues, /Number\(it\.finalRate\) > 0/);
  });
});
