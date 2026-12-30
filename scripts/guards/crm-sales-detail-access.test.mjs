// crm-sales-detail-access.test.mjs — Guard: sales-dashboard detail writes
// (addresses, amend, cancel items/order, packaging) are open across regions,
// while scheduling/dispatch stay region-locked. Also pins the Client Master
// address inheritance/editing path added 2026-12-21.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const crmRoute = readFileSync(join(BACKEND_DIR, 'src/worker/routes/crm.ts'), 'utf8');
const accept = readFileSync(join(BACKEND_DIR, 'src/modules/core-quote/accept.ts'), 'utf8');
const acceptRows = readFileSync(join(BACKEND_DIR, 'src/modules/core-quote/accept-rows.ts'), 'utf8');
const masterAddresses = readFileSync(join(BACKEND_DIR, 'src/worker/routes/master-data-addresses.ts'), 'utf8');
const masterRoute = readFileSync(join(BACKEND_DIR, 'src/worker/routes/master-data.ts'), 'utf8');
const panel = readFileSync(join(FRONTEND_SRC, 'crm/OrderPanel.tsx'), 'utf8');
const drawer = readFileSync(join(FRONTEND_SRC, 'components/master-data/CustomerDrawer.tsx'), 'utf8');

describe('sales-dashboard detail writes', () => {
  it('uses the cross-region detail gate for addresses, amend, cancel and packaging', () => {
    assert.match(crmRoute, /async function requireSalesDetailWrite\(c: any\)[\s\S]{0,120}?return requireRead\(c\)/);
    // Edit Details is registered at two paths through ONE handler.
    const handlerAt = crmRoute.indexOf('const editDetailsHandler');
    assert.ok(handlerAt > 0, 'missing the Edit Details handler');
    const handler = crmRoute.slice(handlerAt, handlerAt + 400);
    assert.match(handler, /requireSalesDetailWrite\(c\)/, 'Edit Details must use the sales detail gate');
    for (const route of ["'/api/crm/orders/:id/items'", "'/api/crm/orders/:id/details'"]) {
      assert.ok(crmRoute.includes(`app.put(${route}, editDetailsHandler)`), `missing route ${route}`);
    }
    for (const route of [
      "'/api/crm/orders/:id/addresses'",
      "'/api/crm/orders/:id/cancel-items'",
      "'/api/crm/orders/:id/cancel-local'",
    ]) {
      const at = crmRoute.indexOf(route);
      assert.ok(at > 0, `missing route ${route}`);
      const block = crmRoute.slice(at, at + 260);
      assert.match(block, /requireSalesDetailWrite\(c\)/, `${route} must use the sales detail gate`);
    }
  });

  it('keeps scheduling/dispatch on the own-region gate', () => {
    for (const route of [
      "'/api/crm/orders/:id/schedule'",
      "'/api/crm/orders/:id/reschedule'",
      "'/api/crm/orders/:id/dispatch'",
      "'/api/crm/orders/:id/promise'",
    ]) {
      const at = crmRoute.indexOf(route);
      assert.ok(at > 0, `missing route ${route}`);
      const block = crmRoute.slice(at, at + 220);
      assert.match(block, /requireDispatchWrite|requirePromiseWrite/, `${route} must stay region-locked`);
    }
  });

  it('the panel separates detail writes from the scheduling flag', () => {
    assert.match(panel, /const detailWrite = canEditDetails \?\? floorWrite/);
    assert.match(panel, /canEdit=\{detailWrite\}/);
    assert.match(panel, /mode === "view" && detailWrite/);
  });
});

describe('client addresses inherit from Client Master and stay editable', () => {
  it('Accept copies the linked client/unit billing + shipping addresses', () => {
    assert.match(accept, /customerIdForQuote/);
    assert.match(accept, /quoteClientDefaults/);
    assert.match(accept, /q\.customerUnitId/);
    assert.match(acceptRows, /billingAddress: String\(so\.billingAddress/);
    assert.match(acceptRows, /shippingAddress: String\(so\.shippingAddress \|\| q\.shipAddress/);
  });

  it('the address-only client edit is open to sales-dashboard readers', () => {
    assert.match(masterAddresses, /\/api\/master-data\/customers\/:id\/addresses/);
    assert.match(masterAddresses, /hasSalesDashboardAccess\(me\)/);
    assert.match(masterAddresses, /patch\.shippingAddress/);
    assert.match(masterAddresses, /patch\.billingAddress/);
    assert.match(masterRoute, /canEditAddresses: canEditMaster\(me\) \|\| hasSalesDashboardAccess\(me\)/);
    assert.match(drawer, /patchMasterCustomerAddresses/);
    assert.match(drawer, /Save addresses/);
  });
});