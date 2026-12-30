// Guard: runtime proof that listQuotes resolves quote segments with the
// leaderboard classifier and applies the segment filter + facets over the
// whole table (not just the loaded page).
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { bundleWorkerToFile } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const m = await import(pathToFileURL(await bundleWorkerToFile([
  ['listQuotes', 'modules/core-quote/store.ts'],
  ['initD1', 'shared/prisma-d1.ts'],
])).href);

let sql, db;
const TABLES = ['core_quote', 'core_quote_item', 'core_quote_comment', 'core_quote_so_link', 'Enquiry',
  'Estimate', 'EstimateDetail', 'core_customer', 'ClientTypeRule', 'ClientSegment', 'Setting', 'ClientLink', 'SalesRegion',
  'SalesOrganization', 'CrmSalesOrder', 'core_quote_attachment'];

beforeEach(() => {
  ({ sql, db } = sqliteD1(TABLES));
  m.initD1({ DB: db });
  insertRow(sql, 'core_customer', { id: 'c1', zohoCustomerId: 'z1', displayName: 'Mill A', companyName: 'Mill A', customerTypeBase: 'Flour Mill', customerTypesJson: '["Flour Mill"]' });
  insertRow(sql, 'core_customer', { id: 'c2', zohoCustomerId: 'z2', displayName: 'Trader B', companyName: 'Trader B', customerTypeBase: 'Trader', customerTypesJson: '["Trader"]' });
  insertRow(sql, 'ClientTypeRule', { typeBase: 'Trader', segment: 'reseller' });
  // Mirror Estimate rows (the leaderboard classifier source) for two quotes.
  insertRow(sql, 'Estimate', { estimateId: 'cq:q1', estimateNumber: 'EST-1', customerName: 'Mill A', status: 'sent' });
  insertRow(sql, 'Estimate', { estimateId: 'cq:q2', estimateNumber: 'EST-2', customerName: 'Trader B', status: 'sent' });
  const base = { createdAt: '2026-12-28T10:00:00.000Z', updatedAt: '2026-12-28T10:00:00.000Z', region: 'R1', org: 'BUI', enquiryId: '' };
  insertRow(sql, 'core_quote', { id: 'q1', customerId: 'c1', quoteNo: 'EST-26120001', clientName: 'Mill A', status: 'sent', total: 100, ...base });
  insertRow(sql, 'core_quote', { id: 'q2', customerId: 'c2', quoteNo: 'EST-26120002', clientName: 'Trader B', status: 'sent', total: 200, ...base });
  insertRow(sql, 'core_quote', { id: 'q3', quoteNo: 'EST-26120003', clientName: 'Unknown C', status: 'draft', total: 50, ...base });
});

describe('listQuotes segments (runtime)', () => {
  it('classifies Consumer / Reseller / Unclassified and returns exact facets', async () => {
    const res = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { status: ['sent'], region: '', org: '', segment: '' });
    const segs = Object.fromEntries(res.rows.map((r) => [r.id, r.segment]));
    assert.deepEqual(segs, { q1: 'consumer', q2: 'reseller' });
    assert.equal(res.total, 2);
    assert.equal(res.facets.segmentCounts.consumer, 1);
    assert.equal(res.facets.segmentCounts.reseller, 1);
    assert.equal(res.facets.segmentCounts.unclassified, 0, 'segment facets keep the active status filter');
  });

  it('applies the segment filter server-side across the whole table and counts accurately', async () => {
    const res = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { status: [], region: '', org: '', segment: 'reseller' });
    assert.deepEqual(res.rows.map((r) => r.id), ['q2']);
    assert.equal(res.total, 1);
    assert.equal(res.facets.segmentCounts.consumer, 1);
    assert.equal(res.facets.segmentCounts.reseller, 1);
    assert.equal(res.facets.segmentCounts.unclassified, 1, 'segment facet omits its own segment filter');
    const unclassified = await m.listQuotes(db, { page: 1, limit: 10, offset: 0, q: '' }, { status: [], region: '', org: '', segment: 'unclassified' });
    assert.deepEqual(unclassified.rows.map((r) => r.id), ['q3']);
    const both = await m.listQuotes(db, { page: 1, limit: 1, offset: 0, q: '' }, { status: [], region: '', org: '', segment: 'consumer,reseller' });
    assert.equal(both.total, 2);
    assert.equal(both.rows.length, 1, 'paging still works with segment filter');
    assert.equal(both.totalPages, 2);
  });
});
