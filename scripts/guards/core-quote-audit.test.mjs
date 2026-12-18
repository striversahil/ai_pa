// core-quote-audit.test.mjs — Guard: quotations have a visible audit trail
// (core_log `quote.*` rows) and every quote/SO author label resolves to the
// person's active platform name (HR display name → auth displayName → auth name),
// never the raw login/roster fallback.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const pure = await import(bundleToFile(join(BACKEND_DIR, 'src/modules/core-quote/pure.ts')));
const names = await import(bundleToFile(join(BACKEND_DIR, 'src/shared/employee-name.ts')));

const line = (o = {}) => ({
  no: 1, itemIndex: 0, name: 'Roller', description: '', qty: 2, unit: 'pc', rate: 100, discountPct: 0,
  gstPct: 18, gstAmount: 36, amount: 236, rateSource: 'manual', ...o,
});

describe('quote change summaries (quote.updated audit note)', () => {
  it('names changed header fields and edited lines', () => {
    const labels = pure.changedHeaderLabels({ clientName: 'Acme', shipAddress: 'Indore' }, { clientName: 'Acme', shipAddress: 'Bhopal' });
    assert.deepEqual(labels, ['ship address']);
    const note = pure.describeItemChanges([line()], [line({ qty: 3 })]);
    assert.equal(note, 'items: Roller changed');
    const sum = pure.quoteChangeSummary(labels, note);
    assert.equal(sum.note, 'Updated: items: Roller changed · ship address');
    assert.deepEqual(sum.changes, { items: 'items: Roller changed', header: ['ship address'] });
  });

  it('handles added/removed/unchanged lines', () => {
    assert.equal(pure.describeItemChanges([], [line()]), 'items added (1 line)');
    assert.equal(pure.describeItemChanges([line()], []), 'items removed');
    assert.equal(pure.describeItemChanges([line()], [line()]), 'items saved');
    assert.match(pure.describeItemChanges([line()], [line(), line({ no: 2, name: 'Belt' })]), /Belt added/);
  });
});

describe('quote audit trail wiring', () => {
  it('the audit read is scoped to the quote in core_log', () => {
    const audit = readFileSync(join(BACKEND_DIR, 'src/modules/core-quote/audit.ts'), 'utf8');
    assert.match(audit, /listLogs\(getD1Database\(\), \{ domain: 'quote', entityId: id, limit: 100 \}\)/);
    const route = readFileSync(join(BACKEND_DIR, 'src/worker/routes/core-quotes.ts'), 'utf8');
    assert.match(route, /app\.get\('\/api\/core-quotes\/:id\/audit'/);
    assert.match(route, /listQuoteAudit\(c\.req\.param\('id'\)\)/);
  });

  it('every quote edit writes a readable quote.updated note', () => {
    const service = readFileSync(join(BACKEND_DIR, 'src/modules/core-quote/service.ts'), 'utf8');
    assert.match(service, /const changedHeader = changedHeaderLabels\(q as any, body \?\? \{\}\)/);
    assert.match(service, /itemNote = describeItemChanges\(beforeItems, items\)/);
    assert.match(service, /quoteChangeSummary\(changedHeader, itemNote\)/);
    assert.match(service, /note: note \|\| undefined, changes/);
  });

  it('the quote drawer renders the audit trail from the quote API', () => {
    const api = readFileSync(join(FRONTEND_SRC, 'core-quote/api.ts'), 'utf8');
    assert.match(api, /fetchQuoteAudit/);
    assert.match(api, /\/api\/core-quotes\/\$\{encodeURIComponent\(id\)\}\/audit/);
    const drawer = readFileSync(join(FRONTEND_SRC, 'components/core-quote/QuotationDrawer.tsx'), 'utf8');
    assert.match(drawer, /<QuoteAuditTrail rows=\{q\.audit\}/);
  });
});

describe('prepared-by active platform name', () => {
  it('resolves the HR display name over the auth/roster name', () => {
    const index = names.buildDisplayNameIndex(
      [{ name: 'Muskan Rathore', displayNameMode: 'legal', email: 'sales4bui@gmail.com', loginEmail: 'sales4bui@gmail.com' }],
      [{ id: 'u1', name: 'Sales4 Bui', email: 'sales4bui@gmail.com', displayName: null }],
    );
    assert.equal(names.displayNameForAuthUser(index, { id: 'u1', name: 'Sales4 Bui', email: 'sales4bui@gmail.com' }), 'Muskan Rathore');
    assert.equal(names.displayNameForLabel(index, 'Sales4 Bui'), 'Muskan Rathore');
  });

  it('the quote route names the actor from the platform resolver and maps stored labels', () => {
    const route = readFileSync(join(BACKEND_DIR, 'src/worker/routes/core-quotes.ts'), 'utf8');
    assert.match(route, /resolvePlatformActorName\(viewer\.me\.user\)/);
    assert.doesNotMatch(route, /rosterAuthorName/);
    assert.match(route, /presentQuote/);
    assert.match(route, /presentDetail/);
    const store = readFileSync(join(BACKEND_DIR, 'src/shared/employee-name-store.ts'), 'utf8');
    assert.match(store, /export async function resolvePlatformActorName/);
    assert.match(store, /displayNameForAuthUser\(index, user\)/);
  });
});
