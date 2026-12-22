// crm-packaging.test.mjs — Guard: Packaging & forwarding is a non-dispatchable
// order charge (mig 0268).
//
//   • a quote/Zoho "Packaging & Forwarding" line is folded into the order's
//     single packaging charge, never a schedulable CrmSoItem;
//   • the payable total is value + (charge − source base), so a source charge
//     already inside value is never double-counted;
//   • the backend and frontend money helpers agree (mirror);
//   • the CRM floor + sales panel expose the charge (📦) with a per-order GST %
//     (defaulting from the accepted quote/template) and print base + GST on the SO.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const ROOT = join(BACKEND_DIR, 'src', 'modules');
const pure = await import(pathToFileURL(bundleToFile(join(ROOT, 'crm', 'store-parts', 'pure.ts'))).href);
const accept = await import(pathToFileURL(bundleToFile(join(ROOT, 'core-quote', 'accept-rows.ts'))).href);
const feTypes = await import(
  pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'crm', 'types.ts'), { alias: { '@': FRONTEND_SRC } })).href
);
const crmRoute = readFileSync(join(BACKEND_DIR, 'src/worker/routes/crm.ts'), 'utf8');
const panel = readFileSync(join(FRONTEND_SRC, 'crm/OrderPanel.tsx'), 'utf8');

const quote = {
  id: 'q1', quoteNo: 'QTN-20261221-01', status: 'issued', clientName: 'Acme Mills',
  currency: 'INR', region: 'R2', shipAddress: 'Indore', total: 11800, org: '676267428',
};
const items = [
  { no: 1, name: 'Roller', description: '', qty: 2, unit: 'pcs', rate: 5000, discountPct: 0, gstPct: 18, gstAmount: 1800, amount: 11800, media: [] },
  { no: 2, name: 'Packaging & Forwarding', description: 'Wooden crate', qty: 1, unit: '', rate: 500, discountPct: 0, gstPct: 0, gstAmount: 0, amount: 500, media: [] },
];

describe('packaging & forwarding charge', () => {
  it('folds the charge line into the order, never a schedulable item', () => {
    const r = accept.buildOrderRows(quote, items, {
      id: 'so1', soNumber: 'SO-1', org: quote.org, day: '2026-12-21',
      now: '2026-12-21T06:00:00Z', actor: 'Agent',
    });
    assert.equal(r.lines.length, 1, 'only the goods line is a dispatch item');
    assert.equal(r.lines[0].name, 'Roller');
    assert.equal(r.order.packagingCharge, 500);
    assert.equal(r.order.packagingBase, 500);
    assert.match(r.order.packagingNote, /Wooden crate/);
    assert.equal(r.order.packagingGstPct, 0);
  });

  it('defaults the packaging GST from the accepted quote/template', () => {
    const withGst = {
      ...quote,
      gstPctDefault: 18,
      txDiscountMode: 'before_tax', txDiscountKind: 'pct', txDiscountValue: 5,
      shippingCharge: 100, shippingGstPct: 18, roundOff: -0.42, notes: 'Packed well', terms: 'FOB',
    };
    const itemsGst = [items[0], { ...items[1], gstPct: 18, gstAmount: 90, amount: 590 }];
    const r = accept.buildOrderRows(withGst, itemsGst, {
      id: 'so1', soNumber: 'SO-1', org: quote.org, day: '2026-12-21',
      now: '2026-12-21T06:00:00Z', actor: 'Agent',
    });
    assert.equal(r.order.packagingGstPct, 18);
    assert.equal(r.order.txDiscountValue, 5);
    assert.equal(r.order.shippingCharge, 100);
    assert.equal(r.order.roundOff, -0.42);
    assert.equal(r.order.notes, 'Packed well');
    assert.equal(r.order.terms, 'FOB');
  });

  it('skips quote section headers on accept', () => {
    const withSection = [
      { ...items[0], kind: 'section', name: 'Goods', qty: 0, rate: 0, gstAmount: 0, amount: 0 },
      items[0],
    ];
    const r = accept.buildOrderRows({ ...quote, total: 11800 }, withSection, {
      id: 'so1', soNumber: 'SO-1', org: quote.org, day: '2026-12-21',
      now: '2026-12-21T06:00:00Z', actor: 'Agent',
    });
    assert.equal(r.lines.length, 1);
    assert.equal(r.lines[0].name, 'Roller');
  });

  it('adds only the manual delta to the payable total (no double count)', () => {
    const source = { value: 11800, packagingCharge: 500, packagingBase: 500 };
    assert.equal(pure.payableOrderValue(source), 11800);
    const edited = { value: 11800, packagingCharge: 800, packagingBase: 500 };
    assert.equal(pure.packagingDelta(edited), 300);
    assert.equal(pure.payableOrderValue(edited), 12100);
    assert.equal(pure.payableOrderValue({ value: 1000, packagingCharge: 0, packagingBase: 0 }), 1000);
  });

  it('the frontend mirror carries the same money math', () => {
    const source = { value: 11800, packagingCharge: 500, packagingBase: 500 };
    assert.equal(feTypes.payableOrderValue(source), pure.payableOrderValue(source));
    const edited = { value: 11800, packagingCharge: 800, packagingBase: 500 };
    assert.equal(feTypes.packagingDelta(edited), pure.packagingDelta(edited));
    assert.equal(feTypes.payableOrderValue(edited), pure.payableOrderValue(edited));
  });

  it('is wired through the API + panel as a 📦 charge row with GST %', () => {
    assert.match(crmRoute, /app\.put\('\/api\/crm\/orders\/:id\/packaging'/);
    assert.match(crmRoute, /updatePackaging\(\{/);
    assert.match(crmRoute, /gstPct:/);
    assert.match(panel, /📦 Packaging &amp; Forwarding/);
    assert.match(panel, /GST %/);
    assert.doesNotMatch(panel, /charge · not scheduled/);
    assert.doesNotMatch(panel, /Added to the order total and SO sheet/);
    assert.match(panel, /updatePackaging\(order\.id/);
  });

  it('SO document prints Packaging & Forwarding Title Case with 📦 and GST split', () => {
    const soDoc = readFileSync(join(FRONTEND_SRC, 'core-quote', 'so-document.ts'), 'utf8');
    assert.match(soDoc, /Packaging & Forwarding/);
    assert.match(soDoc, /packagingGstPct/);
    assert.match(soDoc, /charge: true/);
    const blocks = readFileSync(join(FRONTEND_SRC, 'core-quote', 'render-blocks.ts'), 'utf8');
    assert.match(blocks, /charge-icon/);
    assert.match(blocks, /D83D\\uDCE6/);
  });
});