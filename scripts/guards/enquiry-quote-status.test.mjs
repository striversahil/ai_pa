// enquiry-quote-status.test.mjs — the enquiry status chip reads the PLATFORM's
// own quotation, not the retired Zoho status (founder report 2026-12-16).
//
// Bug: "Create quotation" wrote a `core_quote` row but the enquiry's chip kept
// reading `rateStatus`/`zohoStatus`, so it stayed "Rates Ready" (and the header
// said "Finalized · awaiting Zoho send").
//
// Locks:
//   1. creating a quote stamps the enquiry sent + emits an `enquiries` event;
//   2. accept/decline also emit `enquiries` (chip tracks the whole lifecycle);
//   3. the enquiry read attaches the local quote state (incl. backfilled rows);
//   4. the shared derivation prefers `quoteStatus`, using Zoho only as a legacy
//      fallback when the enquiry has no local quote at all.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const read = (...p) => readFileSync(join(...p), 'utf8');
const be = (...p) => read(BACKEND_DIR, ...p);
const fe = (...p) => read(FRONTEND_SRC, ...p);

const rateState = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'enquiry', 'rate-state.ts'), { alias: { '@': FRONTEND_SRC } })).href);
const quoteQueue = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'core-quote', 'queue.ts'), { alias: { '@': FRONTEND_SRC } })).href);

describe('creating a quotation marks the enquiry sent', () => {
  const route = be('src', 'worker', 'routes', 'core-quotes.ts');

  it('stamps rateStatus=sent and emits the enquiries event', () => {
    assert.match(route, /rateStatus: 'sent'/);
    assert.match(route, /type: LiveEvent\.Enquiries/);
  });

  it('accept/decline also refresh the enquiry list (chip lifecycle)', () => {
    const transition = route.split("app.post('/api/core-quotes/:id/:action'")[1] ?? '';
    assert.match(transition, /LiveEvent\.Enquiries/, 'transition emits an enquiries event');
  });
});

describe('the enquiry read carries the local quote state', () => {
  const io = be('src', 'modules', 'enquiries', 'routes-parts', 'io.ts');
  const store = be('src', 'modules', 'core-quote', 'store.ts');

  it('attaches quote state to list + single reads', () => {
    assert.match(io, /attachLocalQuoteState/);
    assert.ok((io.match(/attachLocalQuoteState\(/g) ?? []).length >= 3, 'list + both single reads');
  });

  it('includes backfilled history — unlike liveQuoteForEnquiry', () => {
    const fn = store.split('export async function quoteStateByEnquiry')[1] ?? '';
    assert.ok(fn.length > 0, 'helper exists');
    assert.doesNotMatch(fn.split('export ')[0], /zohoEstimateId: ''/, 'no live-only filter in the status helper');
  });
});

describe('the status derivation prefers the platform quote', () => {
  const base = (over = {}) => ({
    items: [{ name: 'Bearing', qty: '1', finalRate: 12, rates: [{ vendor: 'A', rate: 12 }] }],
    rateStatus: 'finalized',
    createdAt: '2026-12-01T00:00:00.000Z',
    ...over,
  });

  it('Sent / Accepted / Declined follow the local quote', () => {
    assert.equal(rateState.enquiryRateState(base({ quoteStatus: 'sent' })).label, 'Sent');
    assert.equal(rateState.enquiryRateState(base({ quoteStatus: 'accepted' })).label, 'Accepted');
    assert.equal(rateState.enquiryRateState(base({ quoteStatus: 'accepted' })).tone, 'success');
    assert.equal(rateState.enquiryRateState(base({ quoteStatus: 'declined' })).label, 'Declined');
    assert.equal(rateState.enquiryRateState(base({ quoteStatus: 'declined' })).tone, 'danger');
  });

  it('a local quote wins over a stale Zoho status', () => {
    const s = rateState.enquiryRateState(base({ quoteStatus: 'declined', zohoStatus: 'sent' }));
    assert.equal(s.label, 'Declined');
  });

  it('Zoho status is never read (retired with the Zoho integration)', () => {
    assert.equal(rateState.enquiryRateState(base({ zohoStatus: 'sent' })).sent, false);
    assert.equal(rateState.enquiryRateState(base({})).label, 'Rates Ready');
  });

  it('the detail header no longer waits on Zoho', () => {
    const header = fe('components', 'enquiry-detail', 'DetailHeader.tsx');
    assert.doesNotMatch(header, /awaiting Zoho send/);
    assert.match(header, /Finalized · awaiting quotation/);
  });
});

describe('an enquiry that already has a quotation cannot create another', () => {
  it('hasLocalQuote is true whenever a local quote exists', () => {
    assert.equal(quoteQueue.hasLocalQuote({ quoteNo: 'QTN-1', quoteStatus: 'sent' }), true);
    assert.equal(quoteQueue.hasLocalQuote({ quoteStatus: 'draft' }), true);
    assert.equal(quoteQueue.hasLocalQuote({ quoteNo: 'QTN-1' }), true);
    assert.equal(quoteQueue.hasLocalQuote({ quoteId: 'q-1' }), true);
    assert.equal(quoteQueue.hasLocalQuote({}), false);
    assert.equal(quoteQueue.hasLocalQuote(null), false);
  });

  it('the enquiry detail hides the affordance once quoted', () => {
    const detail = fe('components', 'EnquiryDetail.tsx');
    // One shared gate (`canCreateQuote` = ready && no local quote) drives the
    // button AND the Sales "Rates Ready" lens, so they cannot disagree.
    assert.match(detail, /canCreateQuote\(selectedEnquiry\)/);
  });
});