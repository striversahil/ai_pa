// customer-estimates — open Zoho estimates with items in the Customer Master,
// and concluded ones folded into Business History (founder request 2026-12-08).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const items = read('founder-os_backend/src/modules/client-link/estimate-items.ts');
const history = read('founder-os_backend/src/modules/client-link/history.ts');
const pure = read('founder-os_backend/src/modules/client-link/history-pure.ts');

test('items live in their own table so the estimate sync never wipes them', () => {
  const sql = read('founder-os_backend/migrations/0219_estimate_detail.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS EstimateDetail/);
  assert.match(sql, /historyAppendedAt/);
  // upsert keeps the history markers
  assert.doesNotMatch(items.match(/ON CONFLICT\(estimateId\) DO UPDATE SET[\s\S]*?`/)[0], /history/);
});

test('the drawer lists OPEN estimates only (sent + draft)', () => {
  assert.match(items, /WHERE e\.status IN \('sent','draft'\) AND \(/);
  assert.match(items, /kind = 'estimate' AND customerId = \?/);
});

test('history appends once, only for estimates closed since the start day', () => {
  assert.match(items, /HISTORY_START = '2026-12-08'/);
  assert.match(history, /d\.historyAppendedAt IS NULL/);
  assert.match(history, /COALESCE\(e\.acceptedAt, ''\) >= \?/);
  assert.match(history, /COALESCE\(e\.declinedAt, ''\) >= \?/);
  assert.match(history, /historyStatus = 'no-account'/);
  assert.match(history, /action: 'history-append'/);
});

test('appended lines use a DISPLAYED category, never the hidden miscellaneous', () => {
  assert.match(pure, /FALLBACK_CATEGORY = 'miscellaneous_mill_spares'/);
  assert.match(pure, /KYP_PRODUCTS/);
});

test('runner fetches stale details before the fast path, capped', () => {
  const runner = read('scripts/zoho-sent-runner.js');
  const step = runner.indexOf('items.syncEstimateItems(estimates)');
  const fast = runner.indexOf('No-change fast path');
  assert.ok(step > 0 && step < fast, 'item step must run before the fingerprint fast path');
  assert.match(items, /ITEM_FETCH_CAP = \d+/);
  const contract = read('founder-os_backend/src/shared/sync-core/contract.js');
  assert.match(contract, /zohoEstimateItemsStale: '\/api\/runner\/zoho\/estimate-items\/stale'/);
});

test('cron appends after mapping; drawer section sits above Business History', () => {
  const cron = read('founder-os_backend/src/worker/cron.ts');
  assert.ok(cron.indexOf('mapOpenEstimates(env.DB)') < cron.indexOf('appendClosedEstimates(env.DB)'));
  const sections = read('founder-os_frontend/src/components/master-data/customer-drawer/Sections.tsx');
  assert.ok(sections.indexOf('<CurrentEstimates') > 0);
  assert.ok(sections.indexOf('<CurrentEstimates') < sections.indexOf('<BusinessHistorySection'));
});
