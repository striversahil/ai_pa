// crm-packaging.test.mjs — Guard: unified Packaging & Forwarding charge.
//
// 2026-12-22: the quote-stage header charge (`shippingCharge` base +
// `shippingGstPct`) IS Packaging & Forwarding everywhere. The old manual
// dispatch-floor component (`packagingCharge` editor, PUT /packaging route,
// 📦 item row on the SO) is gone; a legacy quote charge LINE is folded into
// the unified header charge on Accept, never a schedulable item.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const ROOT = join(BACKEND_DIR, 'src', 'modules');
const accept = await import(pathToFileURL(bundleToFile(join(ROOT, 'core-quote', 'accept-rows.ts'))).href);
const crmRoute = readFileSync(join(BACKEND_DIR, 'src/worker/routes/crm.ts'), 'utf8');
const panel = readFileSync(join(FRONTEND_SRC, 'crm/OrderPanel.tsx'), 'utf8');
const soDoc = readFileSync(join(FRONTEND_SRC, 'core-quote', 'so-document.ts'), 'utf8');
const render = readFileSync(join(FRONTEND_SRC, 'core-quote', 'render-parts.ts'), 'utf8');
const details = readFileSync(join(FRONTEND_SRC, 'components/core-quote/QuoteEditDetails.tsx'), 'utf8');
const soDetails = readFileSync(join(FRONTEND_SRC, 'crm/order-panel/EditDetails.tsx'), 'utf8');

const quote = {
  id: 'q1', quoteNo: 'QTN-20261221-01', status: 'issued', clientName: 'Acme Mills',
  currency: 'INR', region: 'R2', shipAddress: 'Indore', total: 11800, org: '676267428',
};
const items = [
  { no: 1, name: 'Roller', description: '', qty: 2, unit: 'pcs', rate: 5000, discountPct: 0, gstPct: 18, gstAmount: 1800, amount: 11800, media: [] },
  { no: 2, name: 'Packaging & Forwarding', description: 'Wooden crate', qty: 1, unit: '', rate: 500, discountPct: 0, gstPct: 0, gstAmount: 0, amount: 500, media: [] },
];

describe('unified Packaging & Forwarding charge', () => {
  it('carries the quote header charge onto the order', () => {
    const q = { ...quote, shippingCharge: 500, shippingGstPct: 18 };
    const r = accept.buildOrderRows(q, [items[0]], {
      id: 'so1', soNumber: 'SO-1', org: quote.org, day: '2026-12-22',
      now: '2026-12-22T06:00:00Z', actor: 'Agent',
    });
    assert.equal(r.lines.length, 1);
    assert.equal(r.order.shippingCharge, 500);
    assert.equal(r.order.shippingGstPct, 18);
    assert.equal(r.order.packagingCharge, undefined, 'no second packaging field on new orders');
  });

  it('folds a legacy quote charge LINE into the unified charge, never a schedulable item', () => {
    const q = { ...quote, shippingCharge: 100, shippingGstPct: 18 };
    const r = accept.buildOrderRows(q, items, {
      id: 'so1', soNumber: 'SO-1', org: quote.org, day: '2026-12-22',
      now: '2026-12-22T06:00:00Z', actor: 'Agent',
    });
    assert.equal(r.lines.length, 1, 'only the goods line is a dispatch item');
    assert.equal(r.lines[0].name, 'Roller');
    // base 100 + 500, gst 18 + 0 → blended 3%
    assert.equal(r.order.shippingCharge, 600);
    assert.equal(r.order.shippingGstPct, 3);
    assert.equal(r.order.packagingCharge, undefined);
  });

  it('removes the manual dispatch-floor packaging component', () => {
    assert.doesNotMatch(crmRoute, /\/api\/crm\/orders\/:id\/packaging/);
    assert.doesNotMatch(crmRoute, /updatePackaging/);
    assert.doesNotMatch(panel, /savePackaging/);
    assert.doesNotMatch(panel, /updatePackaging/);
    assert.doesNotMatch(panel, /pkgCharge|pkgGst|pkgNote/);
  });

  it('the shared charges block labels the header charge as Packaging & Forwarding', () => {
    // One block now serves quote AND dispatch Edit Details (2026-12-22).
    const charges = readFileSync(join(FRONTEND_SRC, 'components/core-quote/QuoteChargesEditor.tsx'), 'utf8');
    assert.match(charges, /Packaging &amp; Forwarding \(₹\)/);
    assert.match(charges, /Packaging &amp; Forwarding GST %/);
    assert.match(charges, /Discounts, Packaging &amp; Forwarding &amp; Round-off/);
    assert.match(details, /QuoteDraftEditor/);
    assert.match(readFileSync(join(FRONTEND_SRC, 'components/core-quote/QuoteDraftEditor.tsx'), 'utf8'), /QuoteChargesEditor/);
    assert.match(soDetails, /QuoteChargesEditor/);
  });

  it('quote + SO documents print Packaging & Forwarding with its GST row', () => {
    assert.match(render, /Packaging &amp; Forwarding<\/td>/);
    assert.match(render, /Packaging &amp; Forwarding GST @/);
    assert.doesNotMatch(render, /Shipping GST/);
    assert.doesNotMatch(soDoc, /charge: true/);
    assert.doesNotMatch(soDoc, /packagingCharge/);
  });

  it('folds legacy order packaging columns into the unified charge (mig 0271)', () => {
    const mig = readFileSync(join(BACKEND_DIR, 'migrations', '0271_unify_packaging_forwarding.sql'), 'utf8');
    assert.match(mig, /shippingCharge/);
    assert.match(mig, /packagingCharge/);
    assert.match(mig, /UPDATE "CrmSalesOrder"/);
  });
});
