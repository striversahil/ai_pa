// quote-backfill.test.mjs — the Zoho-estimate backfill stays additive, and a
// quote that owns a sales order prints that order (2026-12-16).
//
// Founder ask: every earlier estimate stored as sent / accepted / declined
// becomes a local quote with a new EST- number, and an accepted one keeps its
// sales order so the dispatch floor shows the same order with its real stage.
// Three invariants keep that safe:
//   1. the migration only ADDS rows — it never writes the floor tables, so the
//      floor keeps running (zero downtime, zero data loss);
//   2. re-applying it is a no-op (provenance key + ON CONFLICT DO UPDATE);
//   3. a linked quote renders the floor's own sheet and reads the order's
//      lifecycle instead of assuming "Unscheduled".
//
// Run: node --test "scripts/guards/*.test.mjs" or node scripts/guards/quote-backfill.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const read = (...p) => readFileSync(join(...p), 'utf8');
const migration = read(BACKEND_DIR, 'migrations', '0242_backfill_zoho_estimates_to_quotes.sql');
const store = read(BACKEND_DIR, 'src', 'modules', 'core-quote', 'store.ts');
const drawer = read(FRONTEND_SRC, 'components', 'core-quote', 'QuotationDrawer.tsx');
const card = read(FRONTEND_SRC, 'components', 'core-quote', 'QuotationCard.tsx');
const soButton = read(FRONTEND_SRC, 'crm', 'order-panel', 'SoDocumentButton.tsx');
const analyzer = read(FRONTEND_SRC, 'components', 'QuoteAnalyzer.tsx');
const soDoc = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'core-quote', 'so-document.ts'), { alias: { '@': FRONTEND_SRC } })).href);

describe('migration is additive and replay-safe', () => {
  it('never writes, updates or deletes a floor table', () => {
    assert.doesNotMatch(migration, /UPDATE\s+"?CrmSalesOrder"?/i);
    assert.doesNotMatch(migration, /UPDATE\s+"?CrmSoItem"?/i);
    assert.doesNotMatch(migration, /DELETE\s+FROM\s+"?CrmSalesOrder"?/i);
    assert.doesNotMatch(migration, /DELETE\s+FROM\s+"?CrmSoItem"?/i);
    assert.doesNotMatch(migration, /INSERT\s+INTO\s+"?CrmSalesOrder"?/i);
    assert.doesNotMatch(migration, /INSERT\s+INTO\s+"?CrmSoItem"?/i);
    assert.match(migration, /JOIN CrmSalesOrder o ON o\.referenceNumber = s\.estimateNumber/, 'the floor is read only');
  });

  it('skips rows it already wrote, and never lowers a month counter', () => {
    assert.match(migration, /NOT EXISTS \(SELECT 1 FROM core_quote q WHERE q\.zohoEstimateId = 'zq-' \|\| e\.estimateId\)/);
    assert.match(migration, /ON CONFLICT\(key\) DO UPDATE/);
    assert.match(migration, /MAX\(CAST\(value AS INTEGER\), CAST\(excluded\.value AS INTEGER\)\)/);
  });

  it('keeps the EST-YYMMNNNN series the app allocates', () => {
    assert.match(migration, /printf\('EST-%s%04d', r\.ym, r\.serial\)/);
    assert.match(migration, /core_quote:monthly:/);
    assert.match(migration, /quoteNo LIKE 'EST-________'/, 'only the new series is counted');
  });

  it('leaves draft and invoiced estimates alone', () => {
    assert.match(migration, /e\.status IN \('sent', 'accepted', 'declined'\)/);
    assert.doesNotMatch(migration, /'draft',\s*'invoiced'/);
  });

  it('never links a quote to an enquiry that already has one', () => {
    assert.match(migration, /JOIN core_quote q2 ON q2\.enquiryId = en\.id/);
  });
});

describe('a linked quote reads the floor', () => {
  it('backfilled history never blocks a new quote on the same enquiry', () => {
    assert.match(store, /zohoEstimateId: '' \}, take: 1/);
    assert.match(store, /zohoEstimateId: '' \}, select: \{ enquiryId: true \}/);
  });

  it('the list + detail join the order for its live stage', () => {
    assert.match(store, /LEFT JOIN "CrmSalesOrder" so ON so\.id = cq\.soId/);
    assert.match(store, /so\.lifecycle AS soLifecycle/);
  });

  it('the drawer prints the order sheet and its real stage', () => {
    assert.match(drawer, /buildSoDocument\(order, order\.items \?\? \[\]/);
    assert.match(drawer, /LIFECYCLE_META\[order\.lifecycle\]/);
    assert.doesNotMatch(drawer, /dispatch floor \(Unscheduled\)/);
    assert.match(card, /LIFECYCLE_META\[q\.soLifecycle/);
  });

  it('the floor SO PDF is no longer hidden for mirrored orders', () => {
    assert.doesNotMatch(soButton, /if \(order\.zohoId\) return null/);
  });

  it('the analyzer asks for closed quotes inside the chosen window', () => {
    assert.match(analyzer, /from: range\.from, to: range\.to/);
  });
});

describe('effectiveGstPct reconciles a legacy order', () => {
  const item = (over) => ({ id: 'i', soId: 's', lineKey: 'k', name: 'n', sku: '', description: '', qty: 1, unit: '',
    rate: 1000, itemTotal: 1000, gstPct: 0, dispatchState: 'unscheduled', tentativeDispatchDate: null, delayReason: null,
    dispatchedQty: 0, dispatchedAt: null, scheduledBy: null, scheduledAt: null, ...over });

  it('derives one rate so the sheet total equals the order value', () => {
    const pct = soDoc.effectiveGstPct({ value: 1180 }, [item({})]);
    assert.equal(pct, 18);
    const printed = 1000 + Math.round(1000 * pct) / 100;
    assert.equal(printed, 1180);
  });

  it('never overrides a line that knows its own rate', () => {
    assert.equal(soDoc.effectiveGstPct({ value: 1180 }, [item({ gstPct: 18 })]), 0);
  });

  it('stays 0 when there is nothing to reconcile', () => {
    assert.equal(soDoc.effectiveGstPct({ value: 0 }, [item({})]), 0);
    assert.equal(soDoc.effectiveGstPct({ value: 900 }, [item({})]), 0);
    assert.equal(soDoc.effectiveGstPct({ value: 1180 }, [item({ removedAt: '2026-12-01' })]), 0);
  });
});