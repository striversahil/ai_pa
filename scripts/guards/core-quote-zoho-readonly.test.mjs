// core-quote-zoho-readonly.test.mjs — Zoho-sent quotations stay read-only (2026-12-09).
//
// Zoho owns its estimates: the Quotation board shows them beside app
// quotations, but their items come from EstimateDetail through a GET-only
// route, no write path accepts a `source='zoho'` row, and the read-only line
// table never calls a write API. A note on a Zoho-linked app quotation is
// mirrored into the estimate's `Comment` thread (the Analyzer's source).
//
// Run: node --test scripts/guards/core-quote-zoho-readonly.test.mjs
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const read = (...p) => readFileSync(join(...p), 'utf8');
const admin = read(BACKEND_DIR, 'src', 'worker', 'routes', 'core-quotes-admin.ts');
const service = read(BACKEND_DIR, 'src', 'modules', 'core-quote', 'service.ts');
const lines = read(FRONTEND_SRC, 'components', 'core-quote', 'ZohoQuoteLines.tsx');
const board = read(FRONTEND_SRC, 'core-quote', 'queue.ts');

describe('Zoho quotations are read-only', () => {
  it('the items route is GET only', () => {
    assert.match(admin, /app\.get\('\/api\/core-quotes\/zoho\/:estimateId'/);
    assert.doesNotMatch(admin, /app\.(post|put|patch|delete)\('\/api\/core-quotes\/zoho/);
  });
  it('every write path refuses a source=zoho row', () => {
    assert.match(service, /if \(q\.source === 'zoho'\) throw httpError\('Zoho quotations are read-only here', 409\)/);
    for (const fn of ['patchQuote', 'transitionQuote']) {
      const at = service.indexOf(`export async function ${fn}`);
      assert.ok(at > 0 && service.indexOf('mustQuote(', at) > at && service.indexOf('mustQuote(', at) < at + 200, `${fn} goes through mustQuote`);
    }
  });
  it('the read-only table never writes', () => {
    assert.doesNotMatch(lines, /saveQuote|quoteAction|createQuote|method:\s*"(POST|PUT|PATCH|DELETE)"/);
    assert.match(lines, /fetchZohoLines/);
  });
  it('the board hides a Zoho estimate once an app quotation links to it', () => {
    assert.match(board, /linked\.has\(e\.estimateId\)/);
  });
  it('notes on a Zoho-linked quotation reach the Analyzer comment thread', () => {
    assert.match(service, /if \(q\.zohoEstimateId\)[\s\S]{0,120}addFollowUpComment\(/);
  });
});
