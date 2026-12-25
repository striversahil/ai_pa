// crm-floor-search.test.mjs — Guard: the dispatch floor's search haystack.
//
// Founder ask 2026-12-17: the reference number + dispatch note the sales team
// typed at Accept must make an SO findable from the floor search, and the
// search itself spans every tab (so a ref no. surfaces its order wherever it
// sits). `matchesFloorSearch` is the single haystack; this guard pins it so a
// future refactor cannot silently drop a field (ref no. and the note are the
// ones nobody notices missing until the desk cannot find an order).
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { BACKEND_DIR, bundleToFile } from './_bundle.mjs';

const pure = await import(
  bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'crm', 'store-parts', 'pure.ts'))
);

const order = {
  soNumber: 'SO-26120004',
  customerName: 'United Carbon Solutions Pvt Ltd',
  salesperson: 'Sales4 Bui',
  referenceNumber: 'EST-26120174',
  dispatchRefNo: 'PO-7781',
  dispatchNote: 'Call Ramesh before dispatch; deliver after 4pm',
  dispatchCategory: 'transport',
  dispatchMethod: 'godown_delivery',
  dispatchRemarks: 'Transport name, destination godown, LR number 4451',
};

describe('crm floor search matches every hand-off field', () => {
  it('finds by SO number, customer, salesperson and quote', () => {
    assert.equal(pure.matchesFloorSearch(order, 'so-26120004'), true);
    assert.equal(pure.matchesFloorSearch(order, 'united carbon'), true);
    assert.equal(pure.matchesFloorSearch(order, 'sales4'), true);
    assert.equal(pure.matchesFloorSearch(order, 'est-26120174'), true);
  });

  it('finds by the sales dispatch reference number', () => {
    assert.equal(pure.matchesFloorSearch(order, 'po-7781'), true);
    assert.equal(pure.matchesFloorSearch(order, '7781'), true);
  });

  it('finds by text inside the dispatch note', () => {
    assert.equal(pure.matchesFloorSearch(order, 'ramesh'), true);
    assert.equal(pure.matchesFloorSearch(order, 'after 4pm'), true);
  });

  it('finds by the Transport & Delivery category, method label and remarks', () => {
    assert.equal(pure.matchesFloorSearch(order, 'godown delivery'), true);
    assert.equal(pure.matchesFloorSearch(order, 'transport'), true);
    assert.equal(pure.matchesFloorSearch(order, 'lr number 4451'), true);
  });

  it('is case-insensitive and rejects non-matches', () => {
    assert.equal(pure.matchesFloorSearch(order, 'PO-7781'.toLowerCase()), true);
    assert.equal(pure.matchesFloorSearch(order, 'zzz-nothing'), false);
  });

  it('an empty query matches (no filter) and legacy rows are safe', () => {
    assert.equal(pure.matchesFloorSearch(order, ''), true);
    const legacy = { soNumber: 'SO-11999', customerName: 'Akash Ganga' };
    assert.equal(pure.matchesFloorSearch(legacy, 'akash'), true);
    assert.equal(pure.matchesFloorSearch(legacy, 'po-7781'), false);
    assert.equal(pure.matchesFloorSearch({}, 'x'), false);
  });
});