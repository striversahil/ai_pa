// Guard: a save can never be rolled back on screen by an older queue copy
// (founder report 2026-12-17: "I log an enquiry / answer a query and it just
// disappears, as if nothing was done"). Two layers, both required:
//   1. Server — the cached queues are rebuilt whenever the database revision
//      (mig 0251 triggers on Enquiry + Estimate) has moved past the copy.
//   2. Screen — a list/row copy older than the one on screen is ignored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => readFileSync(join(root, p), 'utf8');

test('freshness: database bumps the revision on every Enquiry/Estimate write', () => {
  const sql = read('founder-os_backend/migrations/0251_enquiry_data_revision.sql');
  for (const table of ['Enquiry', 'Estimate']) {
    for (const op of ['INSERT', 'UPDATE', 'DELETE']) {
      assert.match(sql, new RegExp(`AFTER ${op} ON ${table} BEGIN UPDATE EnquiryDataRev SET rev = rev \\+ 1`), `${op} on ${table}`);
    }
  }
});

test('freshness: queue cache is rebuilt when the revision moved, never on a timer', () => {
  const src = read('founder-os_backend/src/modules/enquiries/queues-cache.ts');
  assert.match(src, /const rev = store\.dataRevision \? await store\.dataRevision\(\) : null;/);
  // Revision is read BEFORE the scan and stored on the copy.
  assert.match(src, /partitionQueues\(await scanRows\(store\), rev\)/);
  assert.match(src, /refreshRows\(store, c\)\) \?\? \(await scanRows\(store\)\), rev\)/);
  assert.match(src, /c\.rev >= rev\)\) return c;/);
  assert.doesNotMatch(src, /QUEUES_COALESCE_MS|QUEUES_DIRTY_KEY/, 'timer/flag based staleness is gone');
  const io = read('founder-os_backend/src/modules/enquiries/store-parts/io.ts');
  assert.match(io, /SELECT rev FROM EnquiryDataRev WHERE id = 1/);
});

test('freshness: screens never replace a row with an older copy', () => {
  const merge = read('founder-os_frontend/src/enquiry/merge.ts');
  assert.match(merge, /export function isOlderCopy/);
  assert.match(merge, /if \(isOlderCopy\(prev, row\)\) return prev;/);
  const hook = read('founder-os_frontend/src/hooks/useEnquiryData.ts');
  assert.match(hook, /if \(isOlderCopy\(held, incoming\)\) return;/);
  // A failed save rolls its optimistic row back before resyncing.
  assert.match(hook, /x\.id === id \? current : x/);
  const mgmt = read('founder-os_frontend/src/components/ManagementReview.tsx');
  assert.match(mgmt, /useHeldSaves\(findRow, spliceRow, \[queues\.data, hist\.data\]\)/);
  assert.match(mgmt, /holdSave\(confirmed\)/);
  const held = read('founder-os_frontend/src/hooks/useHeldSaves.ts');
  assert.match(held, /!isOlderCopy\(h\.row, shown\)/);
});
