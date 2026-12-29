// customer-change-requests — telecallers edit a client only through a request a
// team lead of that region or the sales head approves (founder request
// 2026-12-08, mig 0220). Approval applies through updateCustomer (so the edit is
// re-typechecked and lands in core_log); manager-only fields need the sales head.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const MOD = 'founder-os_backend/src/modules/master-data/change-requests.ts';

test('migration creates the request table with its queue indexes', () => {
  const sql = read('founder-os_backend/migrations/0220_customer_change_request.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS CustomerChangeRequest/);
  assert.match(sql, /status\s+TEXT NOT NULL DEFAULT 'pending'/);
  assert.match(sql, /\(status, region\)/);
});

test('approval applies through updateCustomer with the request named in the audit', () => {
  const src = read(MOD);
  assert.match(src, /await updateCustomer\(req\.customerId, patch, approver, access\.manageAll, 'customer-edit'/);
  assert.match(src, /changeRequestId: req\.id/);
  assert.doesNotMatch(src, /UPDATE\s+core_customer/i, 'never write the master directly');
});

test('only the region team lead or the sales head decides; manager fields need the sales head', () => {
  const src = read(MOD);
  assert.match(src, /canManageRegion\(access, req\.region\)/);
  assert.match(src, /req\.needsSalesHead && !access\.manageAll/);
  assert.match(src, /MANAGER_ONLY_FIELDS\.has/);
});

test('a rejection needs a note and every step is audited', () => {
  const src = read(MOD);
  assert.match(src, /a note is required/);
  assert.match(src, /action: 'change-requested'/);
  assert.match(src, /action: 'change-rejected'/);
});

test('routes are registered and the proposer gate admits sales seats', () => {
  const route = read('founder-os_backend/src/worker/routes/customer-changes.ts');
  assert.match(route, /\/api\/master-data\/customers\/:id\/change-requests/);
  assert.match(route, /\/api\/master-data\/change-requests\/:id\/approve/);
  assert.match(route, /\/api\/master-data\/change-requests\/:id\/reject/);
  assert.match(route, /cv\?\.telecallerId/);
  assert.match(read('founder-os_backend/src/worker.ts'), /registerCustomerChangeRoutes\(app\)/);
});

test('the drawer proposes instead of saving for non-editors and the queue is mounted', () => {
  const drawer = read('founder-os_frontend/src/components/master-data/CustomerDrawer.tsx');
  assert.match(drawer, /proposeCustomerChange\(/);
  assert.match(drawer, /Send for approval/);
  assert.match(drawer, /<PendingChanges customerId=/);
  assert.match(read('founder-os_frontend/src/components/master-data/MasterDataView.tsx'), /<RequestsTab/);
  assert.match(read('founder-os_frontend/src/components/master-data/master-data-view/RequestsTab.tsx'), /<ChangeRequestsPanel /);
});
