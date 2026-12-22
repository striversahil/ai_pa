// Guard: decided customer discount survives stale saves, stays hidden from
// Sales, and the discount audit can repair historical lines (founder report
// 2026-12-22: Enquiry No 11 Item 3 lost a 31% vendor discount).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const update = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'update-parts', 'pure.ts')));
const scopes = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'scopes.ts')));
const audit = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'discount-audit.ts')));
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

describe('discount audit helpers and repair', () => {
  const line = () => ({
    name: 'MS Bucket · 8 Inch · 150 Pcs', qty: '150',
    rates: [
      { vendor: 'M/S PREM INDUSTRIAL CORPORATION', rate: 108, discountPercent: 31 },
      { vendor: 'ARUN TRADING CORPORATION', rate: 88 },
    ],
    selectedVendor: 'M/S PREM INDUSTRIAL CORPORATION', selectedRateIdx: 0,
    finalRate: 105, markup: -3, rateAvailable: true, rateAvailableNote: 'stale', rateAvailableAt: '2026-12-22T09:46:13Z',
  });

  it('resolves selected quote and vendor discount from snapshot or quote', () => {
    const it = line();
    assert.equal(audit.selectedRateOf(it).vendor, 'M/S PREM INDUSTRIAL CORPORATION');
    assert.equal(audit.selectedRateOf({ rates: it.rates, selectedVendor: 'ARUN TRADING CORPORATION' }).rate, 88);
    assert.equal(audit.vendorDiscountOf(it), 31);
    assert.equal(audit.vendorDiscountOf({ ...it, finalVendorDiscountPercent: 12 }), 12);
    assert.equal(audit.vendorDiscountOf({ rates: it.rates, selectedVendor: 'ARUN TRADING CORPORATION' }), 0);
  });

  it('missingCustomerDiscount flags decided lines without a recorded discount', () => {
    assert.equal(audit.missingCustomerDiscount(line()), true);
    assert.equal(audit.missingCustomerDiscount({ ...line(), finalDiscountPercent: 31 }), false);
    assert.equal(audit.missingCustomerDiscount({ ...line(), discountReviewSkippedAt: '2026-12-22T10:00:00Z' }), false);
    assert.equal(audit.missingCustomerDiscount({ ...line(), finalRate: undefined }), false);
    assert.equal(audit.missingCustomerDiscount({ rates: [], selectedVendor: '', finalRate: 105 }), false);
  });

  it('discountAuditRows lists affected decided lines once', () => {
    const rows = audit.discountAuditRows([
      { id: 'e1', estNumber: 'EST-1', clientCompany: 'Sourcewell Flours Pvt Ltd', items: [line(), { name: 'ok', finalRate: 10 }] },
      { id: 'e1', items: [line()] },
    ]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].enquiryId, 'e1');
    assert.equal(rows[0].itemIndex, 0);
    assert.equal(rows[0].vendorDiscount, 31);
    assert.equal(rows[0].finalRate, 105);
  });

  it('apply recomputes markup over the discounted base, snapshots vendor discount, clears bypass and logs full breakdown', () => {
    const res = audit.applyDiscountRepair([line()], 0, 'apply', 31, '2026-12-22T12:00:00.000Z');
    assert.equal(res.ok, true);
    const it = res.items[0];
    assert.equal(it.finalDiscountPercent, 31);
    assert.equal(it.finalVendorDiscountPercent, 31);
    assert.equal(it.markup, 30.48);
    assert.equal(it.rateAvailable, false);
    assert.equal(it.rateAvailableNote, undefined);
    assert.match(res.note, /vendor ₹108/);
    assert.match(res.note, /discounted base ₹74\.52/);
    assert.match(res.note, /markup ₹30\.48/);
    assert.match(res.note, /list ₹152\.17/);
    assert.match(res.note, /final ₹105/);
    assert.equal(audit.missingCustomerDiscount(it), false);
  });

  it('skip marks the review, clears bypass and leaves the discount unrecorded', () => {
    const res = audit.applyDiscountRepair([line()], 0, 'skip', 31, '2026-12-22T12:00:00.000Z');
    assert.equal(res.ok, true);
    const it = res.items[0];
    assert.equal(it.discountReviewSkippedAt, '2026-12-22T12:00:00.000Z');
    assert.equal(it.finalVendorDiscountPercent, 31);
    assert.equal(it.finalDiscountPercent, undefined);
    assert.equal(it.rateAvailable, false);
    assert.match(res.note, /vendor ₹108/);
    assert.equal(audit.missingCustomerDiscount(it), false);
  });

  it('rejects bad indexes and discounts', () => {
    assert.equal(audit.applyDiscountRepair([line()], 9, 'apply', 10, 'now').ok, false);
    assert.equal(audit.applyDiscountRepair([line()], 0, 'apply', 101, 'now').ok, false);
  });
});

describe('frontend mirrors and decided-rate visibility', () => {
  const it = () => ({
    rates: [
      { vendor: 'M/S PREM INDUSTRIAL CORPORATION', rate: 108, discountPercent: 31 },
      { vendor: 'ARUN TRADING CORPORATION', rate: 88 },
    ],
    selectedVendor: 'M/S PREM INDUSTRIAL CORPORATION', selectedRateIdx: 0,
    finalRate: 105, markup: -3,
  });

  it('selectedQuoteRow / vendorDiscountOf mirror backend', () => {
    const row = it();
    assert.equal(pricing.selectedQuoteRow(row).rate, 108);
    assert.equal(pricing.vendorDiscountOf(row), 31);
    assert.equal(pricing.vendorDiscountOf({ ...row, finalVendorDiscountPercent: 12 }), 12);
  });

  it('ManagementRatesPanel auto-fills discount, snapshots it, and decided card beats bypass', () => {
    const panel = fe('components', 'ManagementRatesPanel.tsx');
    assert.match(panel, /vendorDiscountOf/);
    assert.match(panel, /Auto-fill the customer discount/);
    assert.match(panel, /finalVendorDiscountPercent/);
    assert.match(panel, /finalDiscountPercent = finalDisc \?\? 0/);
    assert.match(panel, /it\.rateAvailable && !\(Number\(it\.finalRate\) > 0\)/);
    assert.match(panel, /customer discount not recorded/);
  });

  it('Sales-facing card shows customer discount only and never the vendor snapshot', () => {
    const sales = fe('components', 'SpecificationsSection.tsx');
    assert.match(sales, /finalDiscountPercent/);
    assert.doesNotMatch(sales, /finalVendorDiscountPercent/);
    assert.doesNotMatch(sales, /discountReviewSkippedAt/);
  });

  it('DiscountAudit is mounted on the Review Queue and repair logs an audit note', () => {
    assert.match(fe('components', 'ManagementReview.tsx'), /DiscountAudit/);
    assert.match(fe('components', 'management-rates-panel', 'DiscountAudit.tsx'), /discount-repair/);
    const routes = be('worker', 'routes', 'enquiries.ts');
    assert.match(routes, /app\.get\('\/api\/enquiries\/discount-audit'/);
    assert.match(routes, /app\.post\('\/api\/enquiries\/:id\/discount-repair'/);
    assert.match(routes, /logEnquiry\([\s\S]{0,400}res\.note/);
  });
});
