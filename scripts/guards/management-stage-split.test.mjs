// Guard: the Review Queue splits into Lead Stage Review / Quote Stage Review
// (founder ask 2026-12-16; corrected 2026-12-21: Quote Stage requires an
// ACTUAL quotation — Enquiry No 3 - 16 DEC TL had every line priced but no
// quotation and must not sit in Quote Stage). The stage boundary must be ONE
// definition on both sides — frontend stage module and backend queues mirror +
// thread stage stamp — or a row shows in one stage on the panel and another in
// the queues payload.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRONTEND_SRC, BACKEND_DIR, bundleToFile } from './_bundle.mjs';

const fe = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry', 'stage.ts'), { alias: { '@': FRONTEND_SRC } }));
const be = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'queues.ts'), { alias: { '@': join(BACKEND_DIR, 'src') } }));
const th = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiry-threads', 'pure.ts'), { alias: { '@': join(BACKEND_DIR, 'src') } }));
const read = (...p) => readFileSync(join(...p), 'utf8');
const regionStage = th.stageOf;

const priced = (name) => ({ name, qty: '1', spec: 's', media: [], finalRate: 10 });
const unpriced = (name) => ({ name, qty: '1', spec: 's', media: [] });
const rateAvailable = (name) => ({ name, qty: '1', spec: 's', media: [], rateAvailable: true });
const withRates = (name) => ({ name, qty: '1', spec: 's', media: [], rates: [{ vendor: 'V', rate: 5 }] });
const na = (name) => ({ name, qty: '1', spec: 's', media: [], notAvailable: true });

describe('review stage split requires an actual quotation for Quote', () => {
  const cases = [
    ['all priced, no quote', { items: [priced('a'), priced('b')] }],
    ['priced + not available, no quote', { items: [priced('a'), na('b')] }],
    ['nothing priced, no quote', { items: [unpriced('a')] }],
    ['partly priced, no quote', { items: [priced('a'), unpriced('b')] }],
    ['rates in, undecided, no quote', { items: [withRates('a')] }],
    ['rateAvailable bypass, no quote', { items: [rateAvailable('a')] }],
    ['no items', { items: [] }],
    ['null', null],
    ['empty', {}],
    ['quoteStatus sent', { items: [priced('a')], quoteStatus: 'sent' }],
    ['quoteStatus draft', { items: [unpriced('a')], quoteStatus: 'draft' }],
    ['quoteNo linked', { items: [unpriced('a')], quoteNo: 'QTN-1' }],
    ['quoteId linked', { items: [unpriced('a')], quoteId: 'q-1' }],
    ['legacy SENT marker', { items: [unpriced('a')], rateStatus: 'sent' }],
    ['quoted with an unpriced amendment line (no revision marker)', { items: [unpriced('a')], rateStatus: 'finalized', quoteStatus: 'sent' }],
    ['quoted row back in Lead Stage for revision', { items: [unpriced('a')], rateStatus: 'finalized', quoteStatus: 'sent', sentRevisionAt: '2026-12-24T00:00:00.000Z' }],
  ];

  it('frontend and backend agree on every shape', () => {
    for (const [label, e] of cases) {
      assert.equal(fe.enquiryStage(e), be.enquiryStage(e), `stage mismatch for: ${label}`);
    }
  });

  it('no quotation = Lead, even when every line is priced or rate-available', () => {
    for (const label of [
      'all priced, no quote',
      'priced + not available, no quote',
      'rateAvailable bypass, no quote',
    ]) {
      const e = cases.find(([l]) => l === label)[1];
      assert.equal(fe.enquiryStage(e), 'lead', label);
      assert.equal(be.enquiryStage(e), 'lead', label);
    }
  });

  it('Enquiry No 3 - 16 DEC TL regression: priced lines without a quote stay in Lead', () => {
    const e = {
      id: 'e16076bf-4fef-41dc-a0fd-3436e55c0198',
      rateStatus: 'finalized',
      items: [rateAvailable('DRAWER MAGNET'), priced('Jet filter Ventury 6"')],
    };
    assert.equal(fe.enquiryStage(e), 'lead');
    assert.equal(be.enquiryStage(e), 'lead');
    assert.equal(regionStage(e), 'lead');
  });

  it('a real quotation moves the row to Quote; an open revision moves it back to Lead and concluding returns it to Quote', () => {
    for (const e of [
      { items: [priced('a')], quoteStatus: 'sent', quoteNo: 'QTN-1' },
      { items: [unpriced('a')], quoteStatus: 'sent' },
      { items: [priced('a')], rateStatus: 'sent' },
    ]) {
      assert.equal(fe.enquiryStage(e), 'quote');
      assert.equal(be.enquiryStage(e), 'quote');
      assert.equal(regionStage(e), be.enquiryStage(e));
    }
    const revising = {
      items: [unpriced('a')], rateStatus: 'finalized', quoteStatus: 'sent', quoteNo: 'QTN-1',
      sentRevisionAt: '2026-12-24T00:00:00.000Z',
    };
    assert.equal(fe.enquiryStage(revising), 'lead');
    assert.equal(be.enquiryStage(revising), 'lead');
    assert.equal(regionStage(revising), 'lead');
    // Concluding clears the marker and re-stamps sent → back in Quote Stage.
    const concluded = { ...revising, sentRevisionAt: '', rateStatus: 'sent' };
    assert.equal(fe.enquiryStage(concluded), 'quote');
    assert.equal(be.enquiryStage(concluded), 'quote');
    assert.equal(regionStage(concluded), 'quote');
  });

  it('null and empty enquiries are Lead, never Quote', () => {
    assert.equal(fe.enquiryStage(null), 'lead');
    assert.equal(be.enquiryStage(null), 'lead');
    assert.equal(fe.enquiryStage({}), 'lead');
    assert.equal(be.enquiryStage({}), 'lead');
  });

  it('frontend and backend agree on Quote Stage active review', () => {
    const cases = [
      ['draft quote', { items: [priced('a')], quoteStatus: 'draft' }, true],
      ['issued quote', { items: [priced('a')], quoteStatus: 'issued' }, true],
      ['sent quote', { items: [priced('a')], quoteStatus: 'sent' }, false],
      ['accepted quote', { items: [priced('a')], quoteStatus: 'accepted' }, false],
      ['declined quote', { items: [priced('a')], quoteStatus: 'declined' }, false],
      ['legacy sent marker', { items: [priced('a')], rateStatus: 'sent' }, false],
      ['revision pulled to Lead', { items: [priced('a')], quoteStatus: 'issued', sentRevisionAt: '2026-12-24T00:00:00.000Z' }, false],
      ['linked quote no status', { items: [priced('a')], quoteId: 'q-1' }, true],
      ['no quote', { items: [priced('a')] }, false],
    ];
    for (const [label, e, expected] of cases) {
      assert.equal(fe.isQuoteUnderReview(e), expected, `frontend: ${label}`);
      assert.equal(be.isQuoteUnderReview(e), expected, `backend: ${label}`);
    }
  });

  it('management queue rows carry the quote link that drives the stage', () => {
    const cache = read(BACKEND_DIR, 'src', 'modules', 'enquiries', 'queues-cache.ts');
    assert.match(cache, /attachLocalQuoteState\(all/);
    assert.match(cache, /MGMT_QUEUES_KEY = 'enquiries:queues:v7'/);
    const io = read(BACKEND_DIR, 'src', 'modules', 'enquiries', 'routes-parts', 'io.ts');
    assert.ok((io.match(/attachLocalQuoteState\(/g) ?? []).length >= 4, 'list + both single reads + PATCH echo');
  });
});
