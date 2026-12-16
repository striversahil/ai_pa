// quote-analyzer.test.mjs — the Analyzer rides the local quote list (2026-12-16).
//
// The Analyzer is no longer a Zoho estimate browser: it reads the same
// `/api/core-quotes` list the Quotes board does, refreshes through the shared
// live-query hook (background ticks never blank the list) and listens to the
// quote event, never the global `automation` firehose. The pure model has no
// React and no fetching, so the numbers can be checked directly.
//
// Run: node --test "scripts/guards/*.test.mjs" or node scripts/guards/quote-analyzer.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile, FRONTEND_SRC } from './_bundle.mjs';

const read = (...p) => readFileSync(join(...p), 'utf8');
const ui = read(FRONTEND_SRC, 'components', 'QuoteAnalyzer.tsx');
const model = read(FRONTEND_SRC, 'core-quote', 'analyzer.ts');
const bundled = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'core-quote', 'analyzer.ts'), { alias: { '@': FRONTEND_SRC } })).href);

describe('analyzer reads local quotes', () => {
  it('uses the quote list + quote events, never the estimates API', () => {
    assert.match(ui, /fetchQuotes\(/);
    assert.match(ui, /QUOTE_EVENTS/);
    assert.doesNotMatch(ui, /\/api\/estimates/);
    assert.doesNotMatch(ui, /automation/);
  });
  it('refreshes through the shared live query, which keeps data on a tick', () => {
    assert.match(ui, /useLiveQuery\(/);
    assert.doesNotMatch(ui, /setIsLoading/);
  });
  it('the model is pure (no React, no fetching)', () => {
    assert.doesNotMatch(model, /from "react"/);
    assert.doesNotMatch(model, /fetch\(/);
  });
});

describe('analyzer model', () => {
  const quote = (over) => ({
    id: 'q', quoteNo: 'EST-26120001', enquiryId: '', org: '', clientName: 'A', contactName: '', contactEmail: '',
    contactPhone: '', shipAddress: '', currency: 'INR', status: 'draft', source: 'app', gstPctDefault: 18,
    subTotal: 0, gstTotal: 0, total: 1000, issuedAt: '', issuedBy: '', sentAt: '', acceptedAt: '', declinedAt: '',
    soId: '', soNumber: '', region: 'R1', createdBy: 'Priya', createdAt: '2026-12-10T05:00:00.000Z',
    updatedAt: '2026-12-10T05:00:00.000Z', lastNoteAt: '', ...over,
  });

  it('counts only open quotes as live', () => {
    const k = bundled.quoteKpis([
      quote({ id: 'a', status: 'sent' }),
      quote({ id: 'b', status: 'accepted', acceptedAt: '2026-12-16T05:00:00.000Z' }),
    ], Date.parse('2026-12-16T06:00:00.000Z'));
    assert.equal(k.open, 1);
    assert.equal(k.sent, 1);
    assert.equal(k.accepted, 1);
    assert.equal(k.openValue, 1000);
  });

  it('a quote with no note for 3+ days is a follow-up', () => {
    const k = bundled.quoteKpis([quote()], Date.parse('2026-12-16T06:00:00.000Z'));
    assert.equal(k.followUpDue, 1);
  });

  it('movement counts created and accepted once each in the window', () => {
    const m = bundled.quoteMovement([quote({ status: 'accepted', acceptedAt: '2026-12-15T05:00:00.000Z' })],
      { from: '2026-12-10', to: '2026-12-16' });
    assert.equal(m.buckets.created.count, 1);
    assert.equal(m.buckets.accepted.count, 1);
    assert.equal(m.rows.length, 2);
  });

  it('priority puts the most overdue open quote first', () => {
    const rows = bundled.priorityQuotes([
      quote({ id: 'fresh', quoteNo: 'EST-26120002', lastNoteAt: '2026-12-16T04:00:00.000Z' }),
      quote({ id: 'old', quoteNo: 'EST-26120003', lastNoteAt: '2026-12-01T04:00:00.000Z' }),
      quote({ id: 'done', status: 'accepted' }),
    ], Date.parse('2026-12-16T06:00:00.000Z'));
    assert.deepEqual(rows.map((r) => r.quote.id), ['old', 'fresh']);
  });
});
