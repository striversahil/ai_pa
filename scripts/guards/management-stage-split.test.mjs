// Guard: the Review Queue splits into Lead Stage Review / Quote Stage Review
// (founder ask 2026-12-16). The stage boundary must be ONE definition on both
// sides — the frontend stage module and the backend queue mirror — or a row
// shows in one stage on the panel and another in the queues payload.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { FRONTEND_SRC, BACKEND_DIR, bundleToFile } from './_bundle.mjs';

const fe = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry', 'stage.ts'), { alias: { '@': FRONTEND_SRC } }));
const be = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'queues.ts'), { alias: { '@': join(BACKEND_DIR, 'src') } }));
const th = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiry-threads', 'pure.ts'), { alias: { '@': join(BACKEND_DIR, 'src') } }));
const regionStage = th.stageOf;

const priced = (name) => ({ name, qty: '1', spec: 's', media: [], finalRate: 10 });
const unpriced = (name) => ({ name, qty: '1', spec: 's', media: [] });
const withRates = (name) => ({ name, qty: '1', spec: 's', media: [], rates: [{ vendor: 'V', rate: 5 }] });
const na = (name) => ({ name, qty: '1', spec: 's', media: [], notAvailable: true });

describe('review stage split', () => {
  const cases = [
    ['all priced', [priced('a'), priced('b')]],
    ['priced + not available', [priced('a'), na('b')]],
    ['nothing priced', [unpriced('a')]],
    ['partly priced', [priced('a'), unpriced('b')]],
    ['rates in, undecided', [withRates('a')]],
    ['no items', []],
    ['rateAvailable bypass', [{ name: 'a', qty: '1', spec: 's', media: [], rateAvailable: true }]],
  ];

  it('frontend and backend agree on every shape', () => {
    for (const [label, items] of cases) {
      const e = { id: 'e', items };
      assert.equal(fe.enquiryStage(e), be.enquiryStage(e), `stage mismatch for: ${label}`);
    }
  });

  it('quote stage means every line can be priced (the Create Quotation gate)', () => {
    assert.equal(fe.enquiryStage({ items: [priced('a'), priced('b')] }), 'quote');
    assert.equal(fe.enquiryStage({ items: [priced('a'), unpriced('b')] }), 'lead');
    assert.equal(fe.enquiryStage({ items: [unpriced('a')] }), 'lead');
    assert.equal(fe.enquiryStage({ items: [] }), 'lead');
  });

  it('a not-available line never blocks the quote stage', () => {
    assert.equal(fe.enquiryStage({ items: [priced('a'), na('b')] }), 'quote');
  });

  it('the two stages are a complete partition', () => {
    assert.deepEqual([...new Set(cases.map(([, items]) => fe.enquiryStage({ items })))].sort(), ['lead', 'quote']);
    for (const [, items] of cases) {
      const s = fe.enquiryStage({ items });
      assert.ok(s === 'lead' || s === 'quote', 'a row is never in both or neither');
    }
  });

  it('null and empty enquiries are Lead, never Quote', () => {
    assert.equal(fe.enquiryStage(null), 'lead');
    assert.equal(fe.enquiryStage({}), 'lead');
  });
  it('a SENT enquiry is Quote even when its items no longer carry rates', () => {
    // Finance may drop the rate fields of an item that already went out, so
    // item pricing alone would claim a completed quotation was never priced.
    const e = { id: 'e', rateStatus: 'sent', items: [unpriced('a')] };
    assert.equal(fe.enquiryStage(e), 'quote');
    assert.equal(be.enquiryStage(e), 'quote');
  });

  it('a query raised on a sent enquiry is stamped Quote by the server rule', () => {
    // The panel routes a query by the stage the thread recorded, so the
    // stamp and the enquiry stage must be the same answer for sent rows.
    const sent = { id: 'e', rateStatus: 'sent', items: [unpriced('a')] };
    assert.equal(regionStage(sent), be.enquiryStage(sent));
    assert.equal(regionStage({ id: 'e', rateStatus: 'rate_pending', items: [unpriced('a')] }), 'lead');
  });

  it('sent + priced rows keep the two rules in agreement', () => {
    const e = { id: 'e', rateStatus: 'sent', items: [priced('a')] };
    assert.equal(fe.enquiryStage(e), 'quote');
    assert.equal(regionStage(e), 'quote');
  });
});