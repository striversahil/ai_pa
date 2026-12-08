// core-log — one application audit table (founder request 2026-12-08).
// Every audit row is written through src/shared/core-log.ts into core_log; the
// legacy CrmScheduleEvent / MasterDataAudit names are read-only views.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const BE = join(ROOT, 'founder-os_backend');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const full = join(dir, f);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|js|mjs)$/.test(f)) out.push(full);
  }
  return out;
}

test('migration creates core_log and turns the legacy audits into views', () => {
  const sql = read('founder-os_backend/migrations/0218_core_log.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS core_log/);
  assert.match(sql, /CREATE VIEW IF NOT EXISTS CrmScheduleEvent AS[\s\S]*FROM core_log WHERE domain = 'crm-dispatch'/);
  assert.match(sql, /CREATE VIEW IF NOT EXISTS MasterDataAudit AS[\s\S]*FROM core_log WHERE domain = 'master-data'/);
  assert.match(sql, /RENAME TO _legacy_CrmScheduleEvent_20261208/);
  assert.match(sql, /RENAME TO _legacy_MasterDataAudit_20261208/);
});

test('no runtime code writes the legacy audit names (they are views now)', () => {
  const hits = [];
  for (const f of walk(join(BE, 'src'))) {
    const src = readFileSync(f, 'utf8');
    if (/crmScheduleEvent\.(create|createMany|update|upsert|delete)/.test(src)
      || /INSERT\s+(OR\s+\w+\s+)?INTO\s+"?(CrmScheduleEvent|MasterDataAudit)/i.test(src)) hits.push(f);
  }
  assert.deepEqual(hits, []);
});

test('core_log is written only by the shared helper', () => {
  const hits = [];
  for (const f of walk(join(BE, 'src'))) {
    if (f.endsWith(join('shared', 'core-log.ts'))) continue;
    if (/INSERT\s+(OR\s+\w+\s+)?INTO\s+"?core_log/i.test(readFileSync(f, 'utf8'))) hits.push(f);
  }
  assert.deepEqual(hits, []);
});

test('CRM dispatch and Customer Master audits route through writeLog', () => {
  const io = read('founder-os_backend/src/modules/crm/store-parts/io.ts');
  assert.match(io, /writeLog\(getD1Database\(\), \{\s*domain: 'crm-dispatch'/);
  const store = read('founder-os_backend/src/modules/master-data/store.ts');
  assert.match(store, /writeLog\(masterDb\(\), \{\s*domain: 'master-data'/);
});

test('the drawer mounts the audit trail over the per-record log route', () => {
  const route = read('founder-os_backend/src/worker/routes/customer-log.ts');
  assert.match(route, /\/api\/master-data\/customers\/:id\/log/);
  assert.match(route, /requireRecordView/);
  const drawer = read('founder-os_frontend/src/components/master-data/CustomerDrawer.tsx');
  assert.match(drawer, /<AuditTrail customerId=/);
});
