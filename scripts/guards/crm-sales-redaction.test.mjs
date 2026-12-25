// crm-sales-redaction.test.mjs — Guard: Sales → Dispatch never sees CRM-internal
// notes/reasons/audit. The server projects a redacted order for `surface=sales`
// OR any non-manager (so a telecalling-only reader cannot bypass the UI), and
// the sales components hide those sections. The CRM floor keeps the full row.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const redact = await import(bundleToFile(join(BACKEND_DIR, 'src/modules/crm/sales-redact.ts')));

const order = {
  id: 'so1', soNumber: 'SO-1', customerName: 'Acme', salesperson: 'Sales4 Bui', lifecycle: 'scheduled',
  soDelayReason: 'CRM delay', dispatchNote: 'sales hand-off note', dispatchRefNo: 'PO-1',
  dispatchCategory: 'transport', dispatchMethod: 'godown_delivery', dispatchRemarks: 'LR at the gate',
  localCancelReason: 'client called off', localCancelledBy: 'CRM user',
  items: [{ id: 'i1', name: 'Roller', qty: 2, delayReason: 'material awaited', media: [{ type: 'image', url: '/api/enquiries/files/enq/a.jpg' }] }],
  events: [{ id: 'e1', kind: 'reschedule', reason: 'date slipped' }],
};

describe('sales dispatch redaction', () => {
  it('strips notes, reasons and events, keeping the operational fields', () => {
    const out = redact.redactOrderForSales(order);
    assert.equal(out.soDelayReason, null);
    assert.equal(out.dispatchNote, '');
    assert.equal(out.dispatchRefNo, '');
    assert.equal(out.dispatchCategory, '');
    assert.equal(out.dispatchMethod, '');
    assert.equal(out.dispatchRemarks, '');
    assert.equal(out.localCancelReason, null);
    assert.equal(out.localCancelledBy, null);
    assert.equal(out.items[0].delayReason, null);
    assert.deepEqual(out.events, []);
    assert.equal(out.soNumber, 'SO-1');
    assert.equal(out.customerName, 'Acme');
    assert.equal(out.items[0].qty, 2);
    assert.deepEqual(out.items[0].media, [{ type: 'image', url: '/api/enquiries/files/enq/a.jpg' }]);
    assert.equal(order.soDelayReason, 'CRM delay', 'original row is not mutated');
  });

  it('forces the sales projection for a non-manager without the flag', () => {
    assert.equal(redact.isSalesSurface({ isManager: false }, undefined), true);
    assert.equal(redact.isSalesSurface({ isManager: true }, 'sales'), true);
    assert.equal(redact.isSalesSurface({ isManager: true }, undefined), false);
  });

  it('the CRM routes apply redaction to list, detail, schedule and writes', () => {
    const crm = readFileSync(join(BACKEND_DIR, 'src/worker/routes/crm.ts'), 'utf8');
    assert.match(crm, /sanitizeOrders\(c, v, paged\.rows\)/);
    assert.match(crm, /sanitizeOrder\(c, v, order\)/);
    assert.match(crm, /sanitizeOrders\(c, v, window\.orders\)/);
    assert.match(crm, /order: await sanitizeOrder\(c, v, res\.order\)/);
  });

  it('the sales panel asks for surface=sales and hides notes in the UI', () => {
    const panel = readFileSync(join(FRONTEND_SRC, 'components/SalesDispatchPanel.tsx'), 'utf8');
    assert.match(panel, /useCrmOrders\(statusView, regionParam, orgParam, "sales", bucket\)/);
    assert.match(panel, /salesView/);
    const card = readFileSync(join(FRONTEND_SRC, 'crm/SalesOrderCard.tsx'), 'utf8');
    assert.doesNotMatch(card, /soDelayReason/);
    const op = readFileSync(join(FRONTEND_SRC, 'crm/OrderPanel.tsx'), 'utf8');
    assert.match(op, /!salesView && it\.delayReason/);
    assert.match(op, /events\.length > 0 && mode === "view" && !salesView/);
    assert.match(op, /!salesView && \(full\.dispatchNote \|\| full\.dispatchRefNo \|\| full\.dispatchCategory \|\| full\.dispatchMethod \|\| full\.dispatchRemarks\)/);
  });
});
