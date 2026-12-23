// Guard: the customer discount survives stale saves, is disclosure-only
// (never discounts the vendor base), requires an explicit Final ₹, and the
// vendor-discount snapshot stays hidden from Sales.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const update = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'update-parts', 'pure.ts')));
const scopes = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'scopes.ts')));
const pricing = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry', 'pricing.ts'), { alias: { '@': FRONTEND_SRC } }));
const read = (...p) => readFileSync(join(...p), 'utf8');
const be = (...p) => read(BACKEND_DIR, 'src', ...p);
const fe = (...p) => read(FRONTEND_SRC, ...p);

const ctx = (storedItems, privileged = true) => ({
  storedItems, privileged, restricted: false, actingProcurement: false, surface: privileged ? 'management' : 'sales',
});

const storedItem = () => ({
  name: 'MS Bucket · 8 Inch · 150 Pcs', qty: '150', spec: '8 inch',
  rates: [{ vendor: 'M/S PREM INDUSTRIAL CORPORATION', rate: 108, discountPercent: 31 }],
  selectedVendor: 'M/S PREM INDUSTRIAL CORPORATION', selectedRateIdx: 0,
  finalRate: 105, markup: 30.48, finalDiscountPercent: 31, finalVendorDiscountPercent: 31,
  finalizedAt: '2026-12-22T09:32:20.806Z',
});

describe('privileged save preserves omitted customer discount', () => {
  it('omitted finalDiscountPercent keeps stored; explicit 0 clears', () => {
    const stored = [storedItem()];
    const incoming = [{
      name: stored[0].name, qty: stored[0].qty, spec: stored[0].spec,
      rates: stored[0].rates, selectedVendor: stored[0].selectedVendor, finalRate: 105, markup: 30.48,
    }];
    const kept = update.normalizeItemWrites(incoming, ctx(stored, true))[0];
    assert.equal(kept.finalDiscountPercent, 31);
    assert.equal(kept.finalVendorDiscountPercent, 31);

    const cleared = update.normalizeItemWrites([{ ...incoming[0], finalDiscountPercent: 0 }], ctx(stored, true))[0];
    assert.equal(cleared.finalDiscountPercent, undefined);
  });

  it('a stale privileged save cannot wipe the vendor discount snapshot or review marker', () => {
    const stored = [{ ...storedItem(), discountReviewSkippedAt: '2026-12-22T10:00:00.000Z' }];
    const incoming = [{
      name: stored[0].name, qty: stored[0].qty, spec: stored[0].spec,
      rates: stored[0].rates, selectedVendor: stored[0].selectedVendor, finalRate: 105,
    }];
    const out = update.normalizeItemWrites(incoming, ctx(stored, true))[0];
    assert.equal(out.finalVendorDiscountPercent, 31);
    assert.equal(out.discountReviewSkippedAt, '2026-12-22T10:00:00.000Z');
  });
});

describe('management-only discount fields never leak to Sales', () => {
  it('non-privileged writes follow stored and cannot introduce the fields', () => {
    const stored = [{ ...storedItem(), discountReviewSkippedAt: '2026-12-22T10:00:00.000Z' }];
    const out = update.normalizeItemWrites([{
      name: stored[0].name, qty: stored[0].qty, spec: stored[0].spec, rates: stored[0].rates,
      finalVendorDiscountPercent: 99, discountReviewSkippedAt: '2026-12-22T11:00:00.000Z',
    }], ctx(stored, false))[0];
    assert.equal(out.finalVendorDiscountPercent, 31);
    assert.equal(out.discountReviewSkippedAt, '2026-12-22T10:00:00.000Z');
  });

  it('stripMarginFields hides both fields from sales and keeps them for management', () => {
    const row = { id: 'e1', items: [storedItem()] };
    const sales = scopes.stripMarginFields(row, { hideRequests: true });
    assert.equal('finalVendorDiscountPercent' in sales.items[0], false);
    assert.equal('discountReviewSkippedAt' in sales.items[0], false);
    assert.equal(sales.items[0].finalDiscountPercent, 31, 'customer discount stays Sales-visible');
    const mgmt = scopes.stripMarginFields(row, { hideRequests: false });
    assert.equal(mgmt.items[0].finalVendorDiscountPercent, 31);
  });
});

describe('decided wins over the rate-available bypass', () => {
  it('a line with finalRate > 0 cannot stay rateAvailable after normalize', () => {
    const stored = [storedItem()];
    const out = update.normalizeItemWrites([{
      name: stored[0].name, qty: stored[0].qty, spec: stored[0].spec, rates: stored[0].rates,
      finalRate: 105, rateAvailable: true, rateAvailableNote: 'stale', rateAvailableAt: '2026-12-22T09:46:13Z',
    }], ctx(stored, true))[0];
    assert.equal(out.rateAvailable, false);
    assert.equal(out.rateAvailableNote, undefined);
    assert.equal(out.rateAvailableAt, undefined);
  });
});

describe('customer discount requires a final price', () => {
  it('refuses a discount without a positive finalRate', () => {
    const bad = scopes.validateRatesInput([{ name: 'Bucket', qty: '1', finalDiscountPercent: 30 }]);
    assert.match(String(bad), /final price is required/i);
    const ok = scopes.validateRatesInput([{ name: 'Bucket', qty: '1', finalDiscountPercent: 30, finalRate: 100 }]);
    assert.equal(ok, null);
  });

  it('a procurement payload that omits finalRate keeps the stored final valid', () => {
    const stored = [{ name: 'Bucket', qty: '1', finalDiscountPercent: 30, finalRate: 100 }];
    assert.equal(scopes.validateRatesInput([{ name: 'Bucket', qty: '1', finalDiscountPercent: 30 }], stored), null);
    const explicitClear = scopes.validateRatesInput([{ name: 'Bucket', qty: '1', finalDiscountPercent: 30, finalRate: '' }], stored);
    assert.match(String(explicitClear), /final price is required/i);
  });

  it('allows a discounted bypass line and validates a shared alternate final', () => {
    assert.equal(scopes.validateRatesInput([{ name: 'X', finalDiscountPercent: 10, rateAvailable: true }]), null);
    const bad = scopes.validateRatesInput([{
      name: 'X', finalDiscountPercent: 10, finalRate: 100,
      rates: [{ vendor: 'V', rate: 200, sharedWithSales: true }],
    }]);
    assert.match(String(bad), /shared final rate is required/i);
    const ok = scopes.validateRatesInput([{
      name: 'X', finalDiscountPercent: 10, finalRate: 100,
      rates: [{ vendor: 'V', rate: 200, sharedWithSales: true, sharedFinalRate: 100 }],
    }]);
    assert.equal(ok, null);
  });

  it('pricing math never discounts the vendor base', () => {
    assert.equal(pricing.finalFromMargin(850, 30, 30), 1105);
    assert.equal(pricing.marginFromFinal(850, 30, 1105), 30);
    assert.equal(pricing.rowFinalFromDraft(850, 30, { mode: 'final', pct: '', final: '750' }, null), 750);
    assert.equal(pricing.rowFinalFromDraft(850, 30, { mode: 'percent', pct: '30', final: '' }, null), null);
    assert.equal(pricing.rowFinalFromDraft(850, 0, { mode: 'percent', pct: '30', final: '' }, null), 1105);
  });
});

describe('frontend mirrors and decided-rate visibility', () => {
  const sampleItem = () => ({
    rates: [
      { vendor: 'M/S PREM INDUSTRIAL CORPORATION', rate: 108, discountPercent: 31 },
      { vendor: 'ARUN TRADING CORPORATION', rate: 88 },
    ],
    selectedVendor: 'M/S PREM INDUSTRIAL CORPORATION', selectedRateIdx: 0,
    finalRate: 105, markup: -3,
  });

  it('selectedQuoteRow / vendorDiscountOf resolve the chosen quote internals', () => {
    const row = sampleItem();
    assert.equal(pricing.selectedQuoteRow(row).rate, 108);
    assert.equal(pricing.vendorDiscountOf(row), 31);
    assert.equal(pricing.vendorDiscountOf({ ...row, finalVendorDiscountPercent: 12 }), 12);
  });

  it('ManagementRatesPanel forces Final ₹ on discount and never auto-fills from vendor discount', () => {
    const panel = fe('components', 'ManagementRatesPanel.tsx');
    assert.match(panel, /vendorDiscountOf/);
    assert.doesNotMatch(panel, /Auto-fill the customer discount/);
    assert.doesNotMatch(panel, /Use vendor/);
    assert.doesNotMatch(panel, /discounted base/);
    assert.match(panel, /finalVendorDiscountPercent/);
    assert.match(panel, /finalDiscountPercent = finalDisc \?\? 0/);
    assert.match(panel, /discountValidationError/);
    assert.match(panel, /it\.rateAvailable && !\(Number\(it\.finalRate\) > 0\)/);
    assert.match(panel, /Vendor discount received/);
    assert.match(panel, /Customer discount quoted/);
  });

  it('Sales-facing card shows customer discount only and never the vendor snapshot', () => {
    const sales = fe('components', 'SpecificationsSection.tsx');
    assert.match(sales, /finalDiscountPercent/);
    assert.match(sales, /Final ₹/);
    assert.doesNotMatch(sales, /finalVendorDiscountPercent/);
    assert.doesNotMatch(sales, /discountReviewSkippedAt/);
  });

  it('Discount audit/repair endpoints and panel are fully retired', () => {
    assert.doesNotMatch(fe('components', 'ManagementReview.tsx'), /DiscountAudit/);
    const routes = be('worker', 'routes', 'enquiries.ts');
    assert.doesNotMatch(routes, /discount-audit/);
    assert.doesNotMatch(routes, /discount-repair/);
  });
});
