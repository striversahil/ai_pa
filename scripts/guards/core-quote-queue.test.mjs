// core-quote-queue.test.mjs — Sales → Quotation readiness/prefill mirror (2026-12-09).
//
// BE modules/core-quote/queues.ts ↔ FE core-quote/queue.ts decide the SAME
// things: which enquiry line is quotable, when an enquiry is ready to quote,
// which statuses are open and when a quotation is stale. The prefill takes the
// management final price (rate-available → agent's own price, blank) and never
// carries vendor / markup fields to sales.
//
// Run: node --test scripts/guards/core-quote-queue.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const be = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'core-quote', 'queues.ts'))).href);
const fe = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'core-quote', 'queue.ts'), { alias: { '@': FRONTEND_SRC } })).href);

const LINES = [
  { name: 'Roller', qty: '4 pcs', finalRate: 1200 },
  { name: 'Belt', qty: '10 m', rateAvailable: true },
  { name: 'Sieve', qty: '2', notAvailable: true, finalRate: 900 },
  { name: 'Bearing', qty: '1' },
  null,
  { name: 'Zero', finalRate: 0 },
];
const ENQUIRIES = [
  { items: [LINES[0], LINES[1]] },
  { items: [LINES[0], LINES[2]] },
  { items: [LINES[2]] },
  { items: [LINES[0], LINES[3]] },
  { items: [] },
  { items: null },
  {},
];

describe('mirror parity', () => {
  it('isQuotableItem', () => { for (const l of LINES) assert.equal(be.isQuotableItem(l), fe.isQuotableItem(l), JSON.stringify(l)); });
  it('isReadyToQuote', () => { for (const e of ENQUIRIES) assert.equal(be.isReadyToQuote(e), fe.isReadyToQuote(e), JSON.stringify(e)); });
  it('hasLocalQuote', () => {
    const shapes = [
      {}, null, { quoteStatus: 'sent' }, { quoteStatus: 'draft' }, { quoteNo: 'QTN-1' },
      { quoteId: 'q-1' }, { quoteNo: '  ', quoteStatus: '' }, { quoteId: 'q-1', quoteStatus: 'declined' },
    ];
    for (const e of shapes) assert.equal(be.hasLocalQuote(e), fe.hasLocalQuote(e), JSON.stringify(e));
  });
  it('open statuses + stale rule', () => {
    assert.deepEqual([...be.OPEN_QUOTE_STATUSES], [...fe.OPEN_QUOTE_STATUSES]);
    for (const s of ['draft', 'issued', 'sent', 'accepted', 'declined']) assert.equal(be.isOpenQuote(s), fe.isOpenQuote(s));
    assert.equal(be.STALE_AFTER_DAYS, fe.STALE_AFTER_DAYS);
    const now = Date.parse('2026-12-09T10:00:00Z');
    for (const [note, created] of [[null, '2026-12-08T10:00:00Z'], ['2026-12-05T09:00:00Z', '2026-12-01T00:00:00Z'], ['', ''], ['2026-12-06T10:00:00Z', '']]) {
      assert.equal(be.isStaleQuote(note, created, now), fe.isStaleQuote(note, created, now), `${note}|${created}`);
    }
  });
});

describe('readiness rules', () => {
  it('ready = every line decided (quotable or not-available), never empty', () => {
    assert.equal(be.isReadyToQuote(ENQUIRIES[0]), true);
    assert.equal(be.isReadyToQuote(ENQUIRIES[1]), true);
    assert.equal(be.isReadyToQuote(ENQUIRIES[2]), true, 'only not-available lines still offer a quotation (Enquiry No 2 - 17 DEC TL)');
    assert.equal(be.isReadyToQuote(ENQUIRIES[3]), false, 'an unpriced line blocks');
    assert.equal(be.isReadyToQuote({ items: [] }), false, 'no lines = no quotation');
    assert.equal(be.isReadyToQuote({}), false);
    assert.equal(be.isReadyToQuote(null), false);
  });
});

describe('prefill', () => {
  const lines = be.prefillItems([{ ...LINES[0], vendor: 'ACME', markupPct: 20, rates: [{ vendor: 'ACME', rate: 1 }], spec: 'SS 304', rateUnit: 'set' }, LINES[1], LINES[2]], 18);
  it('management price for priced lines, blank agent price for rate-available', () => {
    assert.equal(lines.length, 2);
    assert.equal(lines[0].rate, 1200);
    assert.equal(lines[0].rateSource, 'management');
    assert.equal(lines[1].rate, 0);
    assert.equal(lines[1].rateSource, 'rate-available');
  });
  it('qty/unit parsed, rateUnit wins, spec becomes description, item index kept', () => {
    assert.equal(lines[0].qty, 4);
    assert.equal(lines[0].unit, 'set');
    assert.equal(lines[0].description, 'SS 304');
    assert.equal(lines[1].unit, 'm');
    assert.equal(lines[1].itemIndex, 1);
    assert.equal(lines[0].gstPct, 18);
  });
  it('never carries vendor or markup', () => {
    for (const l of lines) for (const k of Object.keys(l)) assert.doesNotMatch(k, /vendor|markup|^rates$/i);
  });
});
