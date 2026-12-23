// Guard: no enquiry can ever be in no list (founder audit 2026-12-23).
//  1. Every combination of state an enquiry can be in is generated and must sit
//     in exactly one place per desk, with server and screen agreeing.
//  2. The nightly check (modules/monitoring) reports each kind of damage and
//     stays silent on healthy data.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, REPO_ROOT, bundleToFile } from './_bundle.mjs';

const be = await import(bundleToFile(join(BACKEND_DIR, 'src/modules/enquiries/queues.ts')));
const fe = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry/queue.ts'), { alias: { '@': FRONTEND_SRC } }));
const health = await import(bundleToFile(join(BACKEND_DIR, 'src/modules/monitoring/data-health-checks.ts')));

const AT = '2026-12-20T06:00:00.000Z';
const loop = (kind, holder, openedBy) => ({ id: `${kind}-${holder}`, kind, text: 'x', openedBy, openedAt: AT, holder, status: 'open' });
const ITEMS = [
  {}, { rates: [{ vendor: 'A', rate: 10 }] }, { rates: [{ vendor: 'A', rate: 10 }], finalRate: 12 },
  { rateAvailable: true }, { notAvailable: true }, { internalRates: true }, { internalRates: true, finalRate: 9 },
  { loops: [loop('spec', 'sales', 'procurement')] }, { loops: [loop('spec', 'management', 'procurement')] },
  { loops: [loop('not_available', 'management', 'procurement')] },
  { rates: [{ vendor: 'A', rate: 10 }], loops: [loop('rates', 'procurement', 'management')] },
  { rates: [{ vendor: 'A', rate: 10 }], finalRate: 12, loops: [loop('query', 'procurement', 'sales')] },
  { finalRate: 12, loops: [loop('query', 'management', 'sales')] },
  { rateAvailable: true, loops: [loop('not_available', 'management', 'procurement')] },
].map((x, i) => ({ name: `Item ${i}`, qty: '1', rates: [], ...x }));

function* everyEnquiry() {
  const sets = [[], ...ITEMS.map((x) => [x])];
  for (const a of ITEMS) for (const b of ITEMS) sets.push([a, b]);
  for (const items of sets)
    for (const rateStatus of ['', 'rate_pending', 'rates_received', 'finalized', 'sent'])
      for (const quoteStatus of [null, 'draft', 'issued', 'sent', 'accepted', 'declined'])
        for (const sentRevisionAt of ['', AT])
          for (const procurementSubmittedAt of ['', AT])
            for (const status of ['', 'won'])
              yield { id: 'e', createdAt: AT, items, rateStatus, quoteStatus, sentRevisionAt, procurementSubmittedAt, status };
}

describe('every possible enquiry is in a list', () => {
  it('one place per desk, and server and screen agree', () => {
    let n = 0;
    const show = (e) => JSON.stringify(e).slice(0, 400);
    for (const e of everyEnquiry()) {
      n++;
      if (health.misplacedDesks(e).length) assert.fail(`${health.misplacedDesks(e)}: ${show(e)}`);
      for (const fn of ['isProcurementPendingEnquiry', 'isProcurementHistoryEnquiry', 'isManagementPendingEnquiry', 'isManagementHistoryEnquiry', 'isDeadRequirement']) {
        if (be[fn](e) !== fe[fn](e)) assert.fail(`${fn} differs between server and screen: ${show(e)}`);
      }
    }
    assert.ok(n > 40000, `only ${n} combinations`);
  });

  it('a decision still owed is never hidden because a quotation exists', () => {
    const e = { items: [ITEMS[1]], rateStatus: 'rates_received', quoteStatus: 'draft', sentRevisionAt: '' };
    assert.equal(be.isManagementPendingEnquiry(e), true);
  });

  it('reopening for revision brings an answered quotation back to Procurement', () => {
    const e = { items: [ITEMS[0]], rateStatus: 'finalized', quoteStatus: 'declined', sentRevisionAt: '' };
    assert.equal(be.isProcurementPendingEnquiry(e), false);
    assert.equal(be.isProcurementPendingEnquiry({ ...e, sentRevisionAt: AT }), true);
  });
});

describe('nightly check', () => {
  const healthy = () => ({
    enquiries: [{ id: 'e1', dailyNo: 1, createdAt: AT, rateStatus: 'sent', status: '', sentRevisionAt: '', procurementSubmittedAt: AT, unqualifiedAt: '', items: [ITEMS[2]] }],
    quotes: [{ id: 'q1', quoteNo: 'EST-1', enquiryId: 'e1', status: 'accepted', total: 100, soId: 's1', soNumber: 'SO-1', updatedAt: AT, lines: 1 }],
    orders: [{ id: 's1', soNumber: 'SO-1', value: 100 }],
    editedOrderIds: [], createdIds: [{ id: 'e1', at: AT }], deletedIds: [], openThreadEnquiryIds: ['e1'],
  });
  const kinds = (change) => { const d = healthy(); change(d); return health.findProblems(d).map((p) => p.key.split(':')[0]); };

  it('is silent on healthy data', () => assert.deepEqual(kinds(() => {}), []));
  it('ignores an order somebody edited, and a recorded deletion', () => {
    assert.deepEqual(kinds((d) => { d.orders[0].value = 140; d.editedOrderIds = ['s1']; }), []);
    assert.deepEqual(kinds((d) => { d.createdIds.push({ id: 'gone', at: AT }); d.deletedIds = ['gone']; }), []);
  });
  const damage = {
    'enquiry-missing': (d) => d.createdIds.push({ id: 'gone', at: AT }),
    'items-unreadable': (d) => { d.enquiries[0].items = null; },
    'quote-not-marked': (d) => { d.enquiries[0].rateStatus = 'finalized'; },
    'number-twice': (d) => { d.enquiries.push({ ...d.enquiries[0], id: 'e2' }); },
    'quote-orphan': (d) => { d.quotes.push({ ...d.quotes[0], id: 'q2', enquiryId: 'gone', status: 'sent', soId: '' }); },
    'quote-empty': (d) => { d.quotes[0].lines = 0; },
    'order-missing': (d) => { d.orders = []; },
    'order-not-made': (d) => { d.quotes[0].soId = ''; },
    'order-early': (d) => { d.quotes[0].status = 'sent'; },
    'total-differs': (d) => { d.orders[0].value = 140; },
    'query-orphan': (d) => d.openThreadEnquiryIds.push('gone'),
  };
  for (const [kind, change] of Object.entries(damage)) it(`reports ${kind}`, () => assert.deepEqual(kinds(change), [kind]));

  it('Slack gets new problems only, and nothing on a quiet night', () => {
    const { slackText } = createRequire(import.meta.url)(join(REPO_ROOT, 'scripts', 'data-health-runner.js'));
    assert.equal(slackText({ fresh: [], known: [{ key: 'a', label: 'old' }] }), '');
    const text = slackText({ fresh: [{ key: 'b', label: 'Quotation EST-9: has no items' }], known: [{ key: 'a', label: 'old' }] });
    assert.match(text, /1 new problem:/);
    assert.match(text, /EST-9/);
    assert.match(text, /1 older problem still open/);
  });
});
