// core-quote-edit-rules.test.mjs — who may change a quotation, and when (2026-12-09).
//
//   • items + header stay editable until the client answers (draft|issued|sent;
//     a new quote is created `sent`) — accepted/declined are closed (patchQuote
//     refuses with 409 before touching anything);
//   • transitions: issue←draft, send←issued|draft (clone draft), accept|decline←draft|issued|sent;
//   • a line needs a name, qty > 0 and rate ≥ 0; GST is clamped to 0–100;
//   • the template (labels, GST %, GST calculation) is the sales head's — an
//     agent's PATCH can only carry header keys + items;
//   • numbering EST-YYMMNNNN (monthly) and SO-YYMMNNNN (monthly).
//
// Run: node --test scripts/guards/core-quote-edit-rules.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile, BACKEND_DIR } from './_bundle.mjs';

const pure = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'core-quote', 'pure.ts'))).href);
const service = readFileSync(join(BACKEND_DIR, 'src', 'modules', 'core-quote', 'service.ts'), 'utf8');

describe('status rules', () => {
  it('editable only before the client answered', () => {
    assert.deepEqual(['draft', 'issued', 'sent', 'accepted', 'declined'].filter(pure.canEditQuote), ['draft', 'issued', 'sent']);
    assert.deepEqual(['draft', 'issued', 'sent', 'accepted', 'declined'].filter(pure.isClosedQuote), ['accepted', 'declined']);
  });
  it('transition matrix', () => {
    const M = { issue: ['draft'], send: ['issued', 'draft'], accept: ['draft', 'issued', 'sent'], decline: ['draft', 'issued', 'sent'] };
    for (const [action, from] of Object.entries(M)) {
      for (const s of ['draft', 'issued', 'sent', 'accepted', 'declined']) assert.equal(pure.canTransition(s, action), from.includes(s), `${s} → ${action}`);
    }
  });
  it('patchQuote checks canEditQuote before any write', () => {
    const body = service.slice(service.indexOf('export async function patchQuote'), service.indexOf('const STAMP'));
    assert.ok(body.indexOf('canEditQuote') > 0 && body.indexOf('canEditQuote') < body.indexOf('replaceItems'));
    assert.match(body, /HEADER_KEYS/);
    assert.doesNotMatch(body, /gstMode\s*[:=]|columnLabels|defaultGstPct\s*[:=]/, 'agents never write the template');
  });
});

describe('line validation', () => {
  it('rejects a nameless, zero-qty or negative-rate line', () => {
    assert.throws(() => pure.normalizeItem({ qty: 1, rate: 1 }, 0, 18, 'exclusive'), /name required/);
    assert.throws(() => pure.normalizeItem({ name: 'x', qty: 0, rate: 1 }, 0, 18, 'exclusive'), /qty/);
    assert.throws(() => pure.normalizeItem({ name: 'x', qty: 1, rate: -1 }, 0, 18, 'exclusive'), /rate/);
  });
  it('defaults GST from the template and clamps it', () => {
    assert.equal(pure.normalizeItem({ name: 'x', qty: 1, rate: 1 }, 0, 18, 'exclusive').gstPct, 18);
    assert.equal(pure.normalizeItem({ name: 'x', qty: 1, rate: 1, gstPct: 400 }, 0, 18, 'exclusive').gstPct, 100);
    assert.equal(pure.normalizeItem({ name: 'x', qty: 1, rate: 1, gstPct: 5 }, 0, 18, 'exclusive').gstPct, 5);
  });
  it('caps the item count', () => {
    assert.throws(() => pure.normalizeItems(Array.from({ length: pure.MAX_ITEMS + 1 }, () => ({ name: 'x', qty: 1, rate: 1 })), 18, 'exclusive'), /At most/);
  });
});

describe('numbering', () => {
  it('EST-YYMMNNNN and SO-YYMMNNNN restart each month', () => {
    assert.equal(pure.formatQuoteNo('2026-12-09', 3), 'EST-26120003');
    assert.equal(pure.formatQuoteNo('2026-12-09', 1234), 'EST-26121234');
    assert.equal(pure.parseQuoteSerial('EST-26120007'), 7);
    assert.equal(pure.parseQuoteSerial('QTN-20261209-07'), 7, 'legacy rows keep their serial');
    assert.equal(pure.monthKey('2027-01-31'), '2701');
    assert.equal(pure.formatSoNumber('2026-12-09', 42), 'SO-26120042');
  });
  it('template normalization keeps a valid GST mode', () => {
    assert.equal(pure.normalizeTemplate({ gstMode: 'bogus' }).gstMode, 'exclusive');
    assert.equal(pure.normalizeTemplate({ gstMode: 'inclusive' }).gstMode, 'inclusive');
    assert.equal(pure.normalizeTemplate({}).defaultGstPct, pure.DEFAULT_TEMPLATE.defaultGstPct);
  });
});
