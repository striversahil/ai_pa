// debtors-performance.test.mjs — Guard: region-wise collection performance.
//
// The Summary tab's collection-performance card is built from the backend
// `performance` block. Locks:
//   • inclusive period params validate, clamp to the snapshot, and default to
//     the last completed week (or follow a historical `from` range)
//   • opening/closing match the as-of ledger; invoices/receipts dated outside
//     the period are excluded; pre-period receipts on new bills + advances +
//     unmatched receipts are split so the roll-forward ties out per region
//   • payload/route/FE wiring mirrors the new block + period params
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, REPO_ROOT, bundleToFile } from './_bundle.mjs';

const dir = join(BACKEND_DIR, 'src', 'automations', 'debtors-tracker');
const perf = await import(bundleToFile(join(dir, 'performance.ts')));
const read = (...p) => readFileSync(join(REPO_ROOT, ...p), 'utf8');

const invoice = (over = {}) => ({
  id: 'i1', customerName: 'Acme Mills', invoiceNo: 'BUI/26-27/1',
  invoiceDate: '2026-12-01', dueDate: '2026-12-01', invoiceAmount: 1000,
  baseReceived: 0, deleted: false, deletedAt: null, lastImportAt: null,
  createdAt: '2026-12-01T10:00:00.000Z', ...over,
});
const receipt = (over = {}) => ({
  id: 'c1', customerName: 'Acme Mills', invoiceNo: 'BUI/26-27/1',
  collectionDate: '2026-12-05', amount: 200, mode: 'NEFT',
  matchStatus: 'invoice', resolvedInvoiceId: 'i1', deleted: false, deletedAt: null,
  createdAt: '2026-12-05T10:00:00.000Z', ...over,
});

describe('parsePerformanceParams', () => {
  it('defaults to the last completed Mon–Sun week', () => {
    const p = perf.parsePerformanceParams({}, { asOf: '2026-12-21', today: '2026-12-21' });
    assert.equal(p.error, undefined);
    assert.equal(p.from, '2026-12-14');
    assert.equal(p.to, '2026-12-20');
    assert.equal(p.openingDate, '2026-12-13');
  });

  it('accepts an explicit inclusive pair and caps it at the snapshot date', () => {
    const p = perf.parsePerformanceParams(
      { perfFrom: '2026-12-14', perfTo: '2026-12-19' },
      { asOf: '2026-12-21', today: '2026-12-21' },
    );
    assert.deepEqual(p, { from: '2026-12-14', to: '2026-12-19', openingDate: '2026-12-13' });
    const capped = perf.parsePerformanceParams(
      { perfFrom: '2026-12-14', perfTo: '2026-12-25' },
      { asOf: '2026-12-19', today: '2026-12-21' },
    );
    assert.equal(capped.to, '2026-12-19');
  });

  it('follows a historical `from` comparison range when no perf params are given', () => {
    const p = perf.parsePerformanceParams({}, { asOf: '2026-12-19', today: '2026-12-21', rangeFrom: '2026-12-13' });
    assert.deepEqual(p, { from: '2026-12-14', to: '2026-12-19', openingDate: '2026-12-13' });
  });

  it('rejects half pairs, malformed dates, inverted ranges and oversized spans', () => {
    assert.match(perf.parsePerformanceParams({ perfFrom: '2026-12-14' }, { asOf: '2026-12-21', today: '2026-12-21' }).error ?? '', /together/);
    assert.match(perf.parsePerformanceParams({ perfFrom: '14-12-2026', perfTo: '2026-12-19' }, { asOf: '2026-12-21', today: '2026-12-21' }).error ?? '', /YYYY-MM-DD/);
    assert.match(perf.parsePerformanceParams({ perfFrom: '2026-12-20', perfTo: '2026-12-19' }, { asOf: '2026-12-21', today: '2026-12-21' }).error ?? '', /on or before/);
    assert.match(perf.parsePerformanceParams({ perfFrom: '2015-01-01', perfTo: '2026-12-19' }, { asOf: '2026-12-21', today: '2026-12-21' }).error ?? '', /limited/);
  });
});

describe('buildPerformance — region roll-forward', () => {
  const regions = { 'Acme Mills': 'R1', 'Beta Agro': 'R2', 'No Region Co': '' };
  const invoices = [
    invoice(),
    invoice({ id: 'i2', invoiceNo: 'B2', invoiceDate: '2026-12-15', dueDate: '2026-12-15', invoiceAmount: 500 }),
    invoice({ id: 'i3', customerName: 'Beta Agro', invoiceNo: 'B3', invoiceDate: '2026-12-02', dueDate: '2026-12-02', invoiceAmount: 200 }),
    invoice({ id: 'i4', customerName: 'No Region Co', invoiceNo: 'B4', invoiceDate: '2026-12-16', dueDate: '2026-12-16', invoiceAmount: 100 }),
    invoice({ id: 'i5', invoiceDate: '2026-12-25', dueDate: '2026-12-25', invoiceAmount: 999 }),
  ];
  const collections = [
    receipt(),
    receipt({ id: 'c2', invoiceNo: 'B2', collectionDate: '2026-12-10', amount: 300, resolvedInvoiceId: 'i2' }),
    receipt({ id: 'c3', collectionDate: '2026-12-16', amount: 100 }),
    receipt({ id: 'c4', invoiceNo: 'Advance', collectionDate: '2026-12-17', amount: 50, matchStatus: 'advance', resolvedInvoiceId: null }),
    receipt({ id: 'c5', customerName: 'Beta Agro', invoiceNo: 'B3', collectionDate: '2026-12-18', amount: 30, resolvedInvoiceId: 'i3' }),
    receipt({ id: 'c6', invoiceNo: '', collectionDate: '2026-12-18', amount: 25, matchStatus: 'none', resolvedInvoiceId: null }),
  ];
  const result = perf.buildPerformance({
    invoices, collections, from: '2026-12-14', to: '2026-12-19',
    regionOf: (name) => regions[name] ?? '',
  });
  const byRegion = Object.fromEntries(result.rows.map((r) => [r.region, r]));

  it('opening and closing exclude rows dated outside the period', () => {
    assert.equal(result.openingDate, '2026-12-13');
    assert.equal(byRegion.R1.opening, 800, 'only the pre-period receipt reduces the opening bill');
    assert.equal(byRegion.R2.opening, 200);
    assert.equal(byRegion[''].opening, 0);
    assert.equal(byRegion.R1.closing, 900, 'new bill 500 − pre-receipt 300, plus old bill 1000 − 200 − 100');
    assert.equal(byRegion.R2.closing, 170);
    assert.equal(byRegion[''].closing, 100);
    assert.equal(result.totals.closing, 1170, 'the future 25 Dec bill is excluded');
  });

  it('splits invoiced, pre-period receipts, invoice collections, advances and unmatched', () => {
    assert.equal(byRegion.R1.invoiced, 500);
    assert.equal(byRegion.R1.preReceiptsOnNew, 300);
    assert.equal(byRegion.R1.netAddition, 200);
    assert.equal(byRegion.R1.otherAdjustments, 0);
    assert.equal(byRegion.R1.invoiceCollections, 100);
    assert.equal(byRegion.R1.advanceCollections, 50);
    assert.equal(byRegion.R1.unmatchedCollections, 25);
    assert.equal(byRegion.R1.collections, 175);
    assert.equal(byRegion.R1.invoiceCount, 1);
    assert.equal(byRegion.R1.receiptCount, 3);
    assert.equal(byRegion[''].invoiced, 100);
    assert.equal(byRegion[''].netAddition, 100);
  });

  it('collection rate uses invoice collections over opening + net addition', () => {
    assert.equal(byRegion.R1.collectionRate, 10); // 100 / (800 + 200)
    assert.equal(byRegion.R2.collectionRate, 15); // 30 / (200 + 0)
    assert.equal(result.totals.collectionRate, 10); // 130 / (1000 + 300)
  });

  it('every region row ties out exactly', () => {
    for (const row of [...result.rows, result.totals]) {
      const closing = row.opening + row.invoiced - row.preReceiptsOnNew - row.otherAdjustments - row.invoiceCollections;
      assert.equal(Math.round(closing * 100) / 100, row.closing, `tie-out failed for ${row.region || 'unmapped'}`);
      assert.equal(row.netAddition, Math.round((row.closing - row.opening + row.invoiceCollections) * 100) / 100);
    }
  });
});

describe('performance payload + dashboard wiring', () => {
  it('backend payload and frontend mirror both carry the performance block', () => {
    const be = read('founder-os_backend', 'src', 'automations', 'debtors-tracker', 'types-parts', 'types.ts');
    const fe = read('founder-os_frontend', 'src', 'debtors-tracker', 'types.ts');
    assert.match(be, /performance:\s*DebtorsPerformance/, 'backend payload type missing performance');
    assert.match(fe, /performance:\s*DebtorsPerformance/, 'frontend payload type missing performance');
    assert.match(fe, /export interface DebtorsPerformance/, 'frontend mirror missing DebtorsPerformance');
    assert.match(read('founder-os_backend', 'src', 'automations', 'debtors-tracker', 'payload.ts'), /performance,\n\s*topPicks/);
  });

  it('route + api accept perfFrom/perfTo and the cache prefix is bumped', () => {
    const route = read('founder-os_backend', 'src', 'worker', 'routes', 'debtors-tracker.ts');
    assert.match(route, /perfFrom:\s*c\.req\.query\('perfFrom'\)/);
    assert.match(route, /perfTo:\s*c\.req\.query\('perfTo'\)/);
    assert.match(read('founder-os_frontend', 'src', 'debtors-tracker', 'api.ts'), /query\.set\("perfFrom"/);
    assert.match(read('founder-os_backend', 'src', 'automations', 'debtors-tracker', 'cache.ts'), /debtors-tracker:data:v20:/);
  });

  it('Summary mounts the CollectionPerformance card and the dashboard uses the query hook', () => {
    const summary = read('founder-os_frontend', 'src', 'components', 'debtors-tracker', 'tabs', 'SummaryTab.tsx');
    assert.match(summary, /CollectionPerformance/, 'SummaryTab must mount CollectionPerformance');
    assert.match(summary, /performance=\{performance\}/, 'SummaryTab must pass the performance block');
    const dashboard = read('founder-os_frontend', 'src', 'components', 'DebtorsTrackerDashboard.tsx');
    assert.match(dashboard, /useDebtorsQuery/, 'dashboard must use the extracted query hook');
    assert.match(dashboard, /performance=\{data\.performance\}/, 'dashboard must pass performance to SummaryTab');
    const period = read('founder-os_frontend', 'src', 'debtors-tracker', 'performance-period.ts');
    assert.match(period, /return periodForPreset\("last_week", today\)/, 'default period must be last week');
  });
});
