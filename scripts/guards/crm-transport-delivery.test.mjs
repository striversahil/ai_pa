// crm-transport-delivery.test.mjs — Guard: nested Transport & Delivery
// instructions captured at Accept and shown on the CRM dispatch floor.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const beConfig = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/shared/dispatch-config.ts'))).href);
const feConfig = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'core-quote/dispatch-config.ts'))).href);
const accept = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/modules/core-quote/accept-rows.ts'))).href);

const drawer = readFileSync(join(FRONTEND_SRC, 'components/core-quote/QuotationDrawer.tsx'), 'utf8');
const api = readFileSync(join(FRONTEND_SRC, 'core-quote/api.ts'), 'utf8');
const incPanel = readFileSync(join(FRONTEND_SRC, 'crm/OrderPanel.tsx'), 'utf8');
const incCard = readFileSync(join(FRONTEND_SRC, 'crm/OrderCard.tsx'), 'utf8');
const route = readFileSync(join(BACKEND_DIR, 'src/worker/routes/core-quotes.ts'), 'utf8');
const schema = readFileSync(join(BACKEND_DIR, 'prisma/schema.prisma'), 'utf8');
const mig = readFileSync(join(BACKEND_DIR, 'migrations/0278_crm_dispatch_transport.sql'), 'utf8');

describe('Transport & Delivery catalog + mirror', () => {
  it('backend and frontend catalogs are identical', () => {
    assert.deepEqual(feConfig.DISPATCH_CATEGORIES, beConfig.DISPATCH_CATEGORIES);
    assert.equal(feConfig.DISPATCH_REMARKS_PLACEHOLDER, beConfig.DISPATCH_REMARKS_PLACEHOLDER);
  });

  it('pins the nested options from the founder configuration', () => {
    assert.equal(beConfig.DISPATCH_CATEGORIES.length, 8);
    assert.deepEqual(
      beConfig.DISPATCH_CATEGORIES.map((c) => [c.value, c.children.map((m) => m.value)]),
      [
        ['transport', ['godown_delivery', 'door_delivery']],
        ['passenger_transport', ['bus_parcel']],
        ['railway', ['railway_parcel']],
        ['logistics', ['porter_cargo']],
        ['customer_collection', ['self_pickup']],
        ['courier', ['courier_delivery']],
        ['local_delivery', ['bui_delivery']],
        ['previous_arrangement', ['as_per_last_supply']],
      ],
    );
    assert.match(beConfig.dispatchRemarksPlaceholder('transport', 'godown_delivery'), /destination godown/);
    assert.match(beConfig.dispatchRemarksPlaceholder('courier', 'courier_delivery'), /Courier preference/);
  });

  it('resolves labels and rejects mismatched category/method pairs', () => {
    assert.deepEqual(beConfig.resolveDispatchSelection('transport', 'door_delivery'), {
      category: 'transport', method: 'door_delivery', categoryLabel: 'Transport', methodLabel: 'Door Delivery',
    });
    assert.equal(beConfig.resolveDispatchSelection('transport', 'bus_parcel'), null);
    assert.equal(beConfig.resolveDispatchSelection('', 'bus_parcel'), null);
    assert.equal(feConfig.dispatchCategoryLabel('unknown_value'), 'Unknown Value');
    assert.equal(feConfig.dispatchMethodLabel('', 'godown_delivery'), 'Godown Delivery');
  });
});

describe('Accept carries Transport & Delivery onto the order', () => {
  const quote = {
    id: 'q1', quoteNo: 'QTN-20261225-01', status: 'issued', clientName: 'Acme Mills',
    currency: 'INR', region: 'R2', shipAddress: 'Indore', total: 1000, org: '1',
  };
  const items = [{ no: 1, name: 'Roller', description: '', qty: 1, unit: 'pcs', rate: 1000, discountPct: 0, gstPct: 0, gstAmount: 0, amount: 1000, media: [] }];

  it('validates required category + method and optional remarks', () => {
    assert.throws(() => accept.assertDispatchContext('note', 'PO-1', '', 'godown_delivery'), /transport category/);
    assert.throws(() => accept.assertDispatchContext('note', 'PO-1', 'transport', ''), /transport method/);
    assert.throws(() => accept.assertDispatchContext('note', 'PO-1', 'transport', 'bus_parcel'), /valid transport category and method/);
    const ctx = accept.assertDispatchContext(' note ', ' PO-1 ', 'transport', 'godown_delivery', '');
    assert.equal(ctx.dispatchRemarks, '');
    assert.equal(ctx.dispatchCategory, 'transport');
  });

  it('writes the three fields onto the created sales order', () => {
    const r = accept.buildOrderRows(quote, items, {
      id: 'so1', soNumber: 'SO-1', org: quote.org, day: '2026-12-25', now: '2026-12-25T06:00:00Z', actor: 'Agent',
      dispatchNote: 'Call before dispatch', dispatchRefNo: 'PO-7781',
      dispatchCategory: 'transport', dispatchMethod: 'door_delivery', dispatchRemarks: 'Unload at gate 2',
    });
    assert.equal(r.order.dispatchCategory, 'transport');
    assert.equal(r.order.dispatchMethod, 'door_delivery');
    assert.equal(r.order.dispatchRemarks, 'Unload at gate 2');
  });

  it('the worker route forwards the three keys to transitionQuote', () => {
    assert.match(route, /category:\s*body\?\.dispatchCategory/);
    assert.match(route, /method:\s*body\?\.dispatchMethod/);
    assert.match(route, /remarks:\s*body\?\.dispatchRemarks/);
  });

  it('ships the three order columns (mig 0278 + schema)', () => {
    for (const col of ['dispatchCategory', 'dispatchMethod', 'dispatchRemarks']) {
      assert.match(mig, new RegExp(`ADD COLUMN "${col}" TEXT NOT NULL DEFAULT ''`));
      assert.match(schema, new RegExp(`${col}\\s+String\\s+@default\\(""\\)`));
    }
  });
});

describe('Accept popup + CRM dispatch floor UI', () => {
  it('renders the nested selectors between reference and payment note', () => {
    assert.match(drawer, /Reference no\./);
    assert.match(drawer, /Transport &amp; Delivery/);
    assert.match(drawer, /Transport category/);
    assert.match(drawer, /Transport method/);
    assert.match(drawer, /Additional Dispatch Instructions \/ Remarks/);
    assert.match(drawer, /dispatchRemarksPlaceholder\(dispatchCategory, dispatchMethod\)/);
    assert.match(drawer, /DISPATCH_CATEGORIES/);
    const refAt = drawer.indexOf('Reference no.');
    const tdAt = drawer.indexOf('Transport &amp; Delivery</h4>');
    const noteAt = drawer.indexOf('Payment Note <span', tdAt);
    assert.ok(refAt > 0 && tdAt > refAt && noteAt > tdAt, 'reference → Transport & Delivery → payment note');
  });

  it('reveals method only for multi-child categories, auto-selects a sole child, then remarks', () => {
    assert.match(drawer, /const pickDispatchCategory = \(value: string\) => \{/);
    assert.match(drawer, /children\.length === 1 \? children\[0\]\.value : ""/);
    // The category <select> must route through the helper (an inline
    // setDispatchCategory + setDispatchMethod("") left single-child
    // categories unmapped, so method + remarks never appeared).
    assert.match(drawer, /onChange=\{\(e\) => pickDispatchCategory\(e\.target\.value\)\}/);
    assert.doesNotMatch(drawer, /setDispatchCategory\(e\.target\.value\); setDispatchMethod\(""\)/);
    assert.match(drawer, /dispatchCategory && methodOptions\.length > 1 \?/);
    assert.match(drawer, /dispatchCategory && dispatchMethod \?/);
    assert.match(drawer, /Payment Note <span/);
    assert.doesNotMatch(drawer, /Selected: \{dispatchCategoryLabel/);
  });

  it('sends category, method and remarks with Accept', () => {
    assert.match(api, /dispatchCategory:\s*dispatch\.category/);
    assert.match(api, /dispatchMethod:\s*dispatch\.method/);
    assert.match(api, /dispatchRemarks:\s*dispatch\.remarks/);
    assert.match(drawer, /category:\s*dispatchCategory/);
    assert.match(drawer, /method:\s*dispatchMethod/);
    assert.match(drawer, /remarks:\s*dispatchRemarks/);
  });

  it('displays Transport & Delivery on the CRM dispatch floor panel and card', () => {
    assert.match(incPanel, /Transport & Delivery/);
    assert.match(incPanel, /dispatchCategoryLabel\(full\.dispatchCategory\)/);
    assert.match(incPanel, /dispatchMethodLabel\(full\.dispatchCategory, full\.dispatchMethod\)/);
    assert.match(incPanel, /full\.dispatchRemarks/);
    assert.match(incCard, /dispatchMethodLabel\(order\.dispatchCategory, order\.dispatchMethod\)/);
    assert.match(incCard, /order\.dispatchRemarks/);
  });
});
