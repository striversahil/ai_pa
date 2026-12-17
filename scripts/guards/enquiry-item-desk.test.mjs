// Guard: the item split inside one enquiry (founder ask 2026-12-07) —
// Pending from Sales / Procurement / Management per ITEM, the queue view's
// desk first, and the Management Review enquiry in the side Drawer.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const d = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry', 'item-desk.ts'), { alias: { '@': FRONTEND_SRC } }));
const read = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const now = '2026-12-07T05:00:00.000Z';
const loop = (kind, holder, status = 'open', answer) => ({ id: `l_${kind}_${holder}`, kind, text: 'size?', openedBy: 'procurement', openedAt: now, holder, status, ...(answer ? { answer } : {}) });

describe('enquiry item desk split', () => {
  const items = [
    { name: 'Unquoted' },                                                    // procurement
    { name: 'Quoted', rates: [{ vendor: 'V', rate: 10 }] },                  // management
    { name: 'Flagged', loops: [loop('spec', 'sales')] },                      // sales only
    { name: 'Flagged+quoted', rates: [{ vendor: 'V', rate: 10 }], loops: [loop('spec', 'sales')] }, // sales + management
    { name: 'Decided', rates: [{ vendor: 'V', rate: 10 }], finalRate: 12 },  // closed
    { name: 'Available', rateAvailable: true },                              // closed
    { name: 'NA ask', loops: [loop('not_available', 'management')] },        // management
  ];
  const b = d.itemBuckets({ id: 'e1', items });

  it('buckets every item by the desk that owes the next move', () => {
    assert.deepEqual(b.procurement, [0]);
    assert.deepEqual(b.management, [1, 3, 6]);
    assert.deepEqual(b.sales, [2, 3]);
    assert.deepEqual(b.closed, [4, 5]);
  });

  it('an open query thread puts the item on the desk it waits on', () => {
    const t = [{ enquiryId: 'e1', itemIndex: 4, status: 'open', waitingOn: 'management', waitingOnAll: ['management', 'procurement'] }];
    const bt = d.itemBuckets({ id: 'e1', items }, t);
    assert.ok(bt.management.includes(4) && bt.procurement.includes(4) && !bt.closed.includes(4));
    const other = d.itemBuckets({ id: 'e2', items }, t);
    assert.ok(other.closed.includes(4), 'threads of another enquiry never count');
  });

  it('the queue view desk opens first and is selected when it has items', () => {
    assert.equal(d.defaultBucket(b, 'sales'), 'sales');
    assert.deepEqual(d.bucketOrder('procurement').slice(0, 1), ['procurement']);
    const empty = d.itemBuckets({ id: 'e3', items: [items[0]] });
    assert.equal(d.defaultBucket(empty, 'sales'), 'procurement', 'empty view desk falls through to the first pending desk');
  });

  it('surfaces the latest sales clarification beside the markup', () => {
    const it2 = { loops: [loop('spec', 'procurement', 'answered', { text: '1000 mm wide', by: 'sales', at: now })] };
    assert.equal(d.latestSalesClarification(it2)?.text, '1000 mm wide');
    assert.equal(d.latestSalesClarification(items[0]), null);
    assert.match(read('components', 'ManagementRatesPanel.tsx'), /<SalesClarification item=\{it\} \/>/);
  });

  it('Management Review opens the enquiry in the shared Drawer, scoped by the split', () => {
    const drawer = read('components', 'management-review', 'ReviewDrawer.tsx');
    assert.match(drawer, /import \{ Drawer \} from "@\/components\/ui\/Drawer"/);
    assert.match(drawer, /<ItemDeskTabs /);
    assert.match(drawer, /itemFilter=\{shown \? \(i\) => shown\.has\(i\) : undefined\}/);
    const review = read('components', 'ManagementReview.tsx');
    assert.doesNotMatch(review, /<Modal/);
    assert.match(review, /<ItemDeskSummary /);
  });
});

// Founder ask 2026-12-17: a stage's queries are item-wise pending rows that
// open inline (item price + thread), never a flat inbox whose only way to
// see the item was an "Open enquiry" button.
describe('review stage queries are item-wise and inline', () => {
  const board = read('components', 'management-review', 'StageBoard.tsx');
  const pq = read('components', 'management-review', 'PendingQueries.tsx');
  it('the stage board renders PendingQueries, not the flat ThreadInbox', () => {
    assert.match(board, /<PendingQueries /);
    assert.doesNotMatch(board, /<ThreadInbox /);
  });
  it('query rows show purchase price + quoted rate and pass no open-enquiry jump', () => {
    assert.match(pq, /Purchase price/);
    assert.match(pq, /Quoted to sales/);
    assert.doesNotMatch(pq, /onOpenEnquiry/);
  });
});
