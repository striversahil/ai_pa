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
    { name: 'Flagged+quoted', rates: [{ vendor: 'V', rate: 10 }], loops: [loop('spec', 'sales')] }, // sales only (open spec holds it out of Management)
    { name: 'Decided', rates: [{ vendor: 'V', rate: 10 }], finalRate: 12 },  // closed
    { name: 'Available', rateAvailable: true },                              // closed
    { name: 'NA ask', loops: [loop('not_available', 'management')] },        // management
  ];
  const b = d.itemBuckets({ id: 'e1', items });

  it('buckets every item by the desk that owes the next move', () => {
    assert.deepEqual(b.procurement, [0]);
    assert.deepEqual(b.management, [1, 6]);
    assert.deepEqual(b.sales, [2, 3]);
    assert.deepEqual(b.closed, [4, 5]);
  });

  it('an open query thread puts the item ONLY in Open Queries', () => {
    const t = [{ enquiryId: 'e1', itemIndex: 4, status: 'open', waitingOn: 'management', waitingOnAll: ['management', 'procurement'] }];
    const bt = d.itemBuckets({ id: 'e1', items }, t);
    assert.deepEqual(bt.query, [4]);
    assert.ok(!bt.management.includes(4) && !bt.procurement.includes(4) && !bt.closed.includes(4));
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

  it('Management Review keeps the item bucket tabs in Lead Stage and drops them in Quote Stage (2026-12-22)', () => {
    const drawer = read('components', 'management-review', 'ReviewDrawer.tsx');
    assert.match(drawer, /import \{ Drawer \} from "@\/components\/ui\/Drawer"/);
    assert.match(drawer, /enquiryStage\(sel\) === "lead"/);
    assert.match(drawer, /<ItemDeskTabs /);
    assert.match(drawer, /itemFilter=\{shown \? \(i\) => shown\.has\(i\) : undefined\}/);
    assert.match(drawer, /closedSummary=\{!showTabs \|\| active === "all"\}/);
    const review = read('components', 'ManagementReview.tsx');
    assert.doesNotMatch(review, /<Modal/);
    assert.match(review, /<ItemDeskSummary/);
  });
});

// Founder ask 2026-12-17: a stage's queries are item-wise pending rows that
// open inline (item price + thread), never a flat inbox whose only way to
// see the item was an "Open enquiry" button.
describe('open queries are an item split inside the enquiry', () => {
  it('an item with an open thread or query loop lands in the query bucket, and the enquiry opens on it', () => {
    const e = { id: 'q1', items: [{ name: 'A' }, { name: 'B', rates: [{ vendor: 'V', rate: 10 }], finalRate: 12 }] };
    const b = d.itemBuckets(e, [{ enquiryId: 'q1', itemIndex: 1, status: 'open', waitingOn: 'management' }]);
    assert.deepEqual(b.query, [1]);
    assert.equal(d.defaultBucket(b, null), 'query');
    assert.deepEqual(d.itemBuckets(e, [{ enquiryId: 'q1', itemIndex: 1, status: 'resolved', waitingOn: 'management' }]).query, []);
    assert.deepEqual(d.itemBuckets({ id: 'q2', items: [{ name: 'L', loops: [loop('query', 'management')] }] }).query, [0]);
  });
  it('a stale spec flag on a rate-available item is nothing pending (all buckets empty but closed)', () => {
    const b = d.itemBuckets({ id: 'e10', items: [{ name: 'X', rateAvailable: true, loops: [loop('spec', 'sales')] }] });
    assert.deepEqual([b.sales, b.procurement, b.management, b.query], [[], [], [], []]);
  });
  it('spec not fixed — draft or transmitted — is Fix Spec only, never Rates Awaiting', () => {
    const draft = { id: 'd', items: [{ name: 'X', rates: [{ vendor: 'V', rate: 10 }], loops: [{ ...loop('spec', 'management'), openedBy: 'procurement' }] }] };
    const held = d.itemBuckets(draft, [], 'management');
    assert.deepEqual(held.sales, [0], 'draft spec awaiting confirmation is Fix Spec');
    assert.deepEqual(held.procurement, [], 'must not also show under Rates awaiting');
    assert.deepEqual(held.management, [], 'a draft spec never reads as a Management decision');
    const sent = d.itemBuckets({ id: 'd', items: [{ name: 'X', rates: [{ vendor: 'V', rate: 10 }], loops: [{ ...loop('spec', 'sales'), openedBy: 'procurement' }] }] }, [], 'management');
    assert.deepEqual(sent.sales, [0], 'transmitted spec stays Fix Spec');
    assert.deepEqual(sent.procurement, [], 'spec not fixed never shows under Rates awaiting');
    assert.deepEqual(sent.management, [], 'transmitted spec is not a pending decision either');
  });
  it('a flagged line with rates is Fix spec, never Pending from Management (Enquiry No 16 - 14 DEC TL)', () => {
    // Live shape: a management-transmitted spec ask on a quoted line (samarth
    // sir, ₹0) with no final rate. It matched itemNeedsDecision as well as the
    // spec hold, so the row listed under both filters (founder report
    // 2026-12-17). The management view must show it only under Fix spec.
    const e16 = {
      id: 'e16',
      items: [{
        name: 'WATER DAMPER ROTOR',
        rates: [{ vendor: 'samarth sir', rate: 0 }],
        loops: [{ id: 'lp_spec', kind: 'spec', text: 'brand - drawing and ref photo', openedBy: 'management', openedAt: now, holder: 'sales', status: 'open' }],
      }],
    };
    const b16 = d.itemBuckets(e16, [], 'management');
    assert.deepEqual(b16.sales, [0], 'shows under Fix spec');
    assert.deepEqual(b16.management, [], 'must not show under Pending from Management');
    assert.deepEqual(b16.procurement, [], 'has a rate, so nothing to source');
    assert.deepEqual(b16.closed, [], 'not decided — a spec is still open');
  });
  it('an answered query stays in Open Queries until Sales formally resolves it', () => {
    const e = { id: 'q', items: [{ name: 'A' }] };
    const waitingOnMgmt = [{ enquiryId: 'q', itemIndex: 0, status: 'open', waitingOn: 'management', waitingOnAll: ['management', 'procurement'] }];
    const waitingOnSales = [{ enquiryId: 'q', itemIndex: 0, status: 'open', waitingOn: 'sales', waitingOnAll: ['sales'] }];
    assert.deepEqual(d.itemBuckets(e, waitingOnMgmt).query, [0]);
    assert.deepEqual(d.itemBuckets(e, waitingOnSales).query, [0], 'open query stays visible awaiting Sales closure');
    assert.deepEqual(d.itemBuckets(e, waitingOnSales).sales, [], 'a sales query is not Fix-spec work');
    assert.deepEqual(d.itemBuckets(e, [{ ...waitingOnSales[0], status: 'resolved' }]).query, [], 'resolved query leaves Open Queries');
  });
  it('Open Queries includes every unresolved query loop regardless of holder', () => {
    const held = d.itemBuckets({ id: 'l', items: [{ name: 'A', loops: [loop('query', 'management')] }] });
    const forwarded = d.itemBuckets({ id: 'l', items: [{ name: 'A', loops: [loop('query', 'procurement')] }] });
    assert.deepEqual(held.query, [0]);
    assert.deepEqual(forwarded.query, [0], 'forwarded open query is still an open query');
  });
  it('stage rows rank exclusive buckets and fetch queried rows by id', () => {
    const mr = read('components', 'ManagementReview.tsx');
    assert.match(mr, /\[\"query\", \"sales\", \"procurement\", \"management\", \"review\"\]/);
    assert.match(mr, /\.filter\(\(x\) => x\.r >= 0\)/);
    assert.match(mr, /useQueriedEnquiries\(/);
  });
  it('the stage board has no flat inbox / Open enquiry detour', () => {
    const board = read('components', 'management-review', 'StageBoard.tsx');
    assert.doesNotMatch(board, /<ThreadInbox /);
  });
  it('management opens unresolved queries under the item with purchase vs quoted price', () => {
    const iq = read('components', 'enquiry-threads', 'ItemQueries.tsx');
    assert.match(iq, /const open = mine\.filter\(\(t\) => t\.status === "open"\)/);
    assert.match(read('components', 'ManagementRatesPanel.tsx'), /context=\{<ItemPriceFacts /);
    assert.match(read('components', 'ManagementRatesPanel.tsx'), /<ItemQueries itemIndex=\{i\} itemName=\{it\.name\} part="open"/);
    const facts = read('components', 'management-rates-panel', 'ItemPriceFacts.tsx');
    assert.match(facts, /Purchase price/);
    assert.match(facts, /Quoted to sales/);
  });
});

// Founder rule (2027-01-02): every item has exactly one current stage; no
// duplicate listing across filters. Enquiry No 19 - 31 DEC TL is a finalized
// sent quotation whose availability query was hidden by the closed section.
describe('exclusive current item stages (2027-01-02)', () => {
  it('Enquiry No 19 item goes to Open Queries only, never Rates/Management/Review/Closed', () => {
    const e = {
      id: 'e19', rateStatus: 'sent',
      items: [{ name: '3 sooth 2" Bucket bolt', finalRate: 12, rates: [{ vendor: 'V', rate: 8 }] }],
    };
    const t = [{ enquiryId: 'e19', itemIndex: 0, status: 'open', waitingOn: 'management', waitingOnAll: ['management', 'procurement'] }];
    const b = d.itemBuckets(e, t);
    assert.deepEqual(b, { query: [0], sales: [], procurement: [], management: [], review: [], closed: [] });
  });
  it('spec not fixed wins over rates missing when both conditions hold', () => {
    const item = { name: 'X', loops: [loop('spec', 'sales')] };
    const b = d.itemBuckets({ id: 'e', items: [item] });
    assert.deepEqual(b.sales, [0]);
    assert.deepEqual(b.procurement, []);
    assert.deepEqual(b.management, []);
    assert.deepEqual(b.query, []);
  });
  it('rates awaiting wins over management decision until rates are cleared', () => {
    const item = { name: 'X', rates: [] };
    const b = d.itemBuckets({ id: 'e', items: [item] });
    assert.deepEqual(b.procurement, [0]);
    assert.deepEqual(b.management, []);
  });
  it('quote under review classifies finalized item as Active Review only; sent quote stays closed', () => {
    const item = { name: 'X', rates: [{ vendor: 'V', rate: 8 }], finalRate: 12 };
    const draft = d.itemBuckets({ id: 'e', quoteStatus: 'draft', items: [item] });
    assert.deepEqual(draft.review, [0]);
    assert.deepEqual(draft.closed, []);
    const sent = d.itemBuckets({ id: 'e', rateStatus: 'sent', quoteStatus: 'sent', items: [item] });
    assert.deepEqual(sent.review, []);
    assert.deepEqual(sent.closed, [0]);
  });
  it('every item index appears in exactly one bucket across mixed conditions', () => {
    const items = [
      { name: 'query', finalRate: 12, rates: [{ vendor: 'V', rate: 8 }] },
      { name: 'spec', rates: [] },
      { name: 'rates', rates: [] },
      { name: 'management', rates: [{ vendor: 'V', rate: 8 }] },
      { name: 'review', rates: [{ vendor: 'V', rate: 8 }], finalRate: 12 },
      { name: 'closed', rateAvailable: true },
    ];
    const t = [{ enquiryId: 'mix', itemIndex: 0, status: 'open', waitingOn: 'procurement' }];
    const b = d.itemBuckets({ id: 'mix', quoteStatus: 'draft', items }, t);
    const all = Object.values(b).flat().sort((x, y) => x - y);
    assert.deepEqual(all, [0, 1, 2, 3, 4, 5]);
    assert.equal(new Set(all).size, items.length);
  });
  it('management panel renders queries on finalized closed items and keeps all unresolved threads visible', () => {
    const panel = read('components', 'ManagementRatesPanel.tsx');
    const mr = read('components', 'ManagementReview.tsx');
    assert.match(panel, /const hasOpenQuery = quoteStage && decided\.some/);
    assert.match(panel, /<ItemQueries itemIndex=\{i\} itemName=\{it\.name\} part="open"/);
    assert.match(mr, /const managementQueryThreads = useMemo\(\(\) => inbox\.open/);
    assert.match(mr, /quoteReviewRows/);
  });
});
