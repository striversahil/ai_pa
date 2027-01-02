// Founder asks 2026-12-17: (1) per-stage desk filters, (2) individually
// priced multiple rates, (3) procurement fix-spec drafts confirmed by
// Management before Sales sees them.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const backend = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'loops-parts', 'pure.ts')));
const scopes = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'scopes.ts')));
const pricing = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry', 'pricing.ts'), { alias: { '@': FRONTEND_SRC } }));
const filters = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry', 'review-filter.ts'), { alias: { '@': FRONTEND_SRC } }));

const now = '2026-12-17T05:00:00.000Z';
const later = '2026-12-17T06:00:00.000Z';

describe('management review 2026-12-17', () => {
  it('procurement spec asks land with management first, then forward to sales', () => {
    const opened = backend.applyLoopOps({}, { loopOpen: { kind: 'spec', text: 'wrong size' } },
      { privileged: false, restricted: false, actingProcurement: true, desk: 'procurement' }, now);
    assert.equal(opened.length, 1);
    assert.equal(opened[0].kind, 'spec');
    assert.equal(opened[0].holder, 'management', 'procurement spec request is a management draft');

    const forwarded = backend.applyLoopOps({ loops: opened }, { loopForward: { id: opened[0].id, to: 'sales', text: 'edited by management' } },
      { privileged: true, restricted: false, actingProcurement: false, desk: 'management' }, later);
    assert.equal(forwarded[0].holder, 'sales');
    assert.equal(forwarded[0].text, 'edited by management');
    assert.equal(forwarded[0].forwarded?.to, 'sales');
  });

  it('a sales payload never receives a procurement spec draft', () => {
    const draft = { kind: 'spec', text: 'wrong size', openedBy: 'procurement', holder: 'management', status: 'open', openedAt: now };
    const sent = { ...draft, id: 'sent', holder: 'sales' };
    const row = scopes.stripMarginFields({ items: [{ loops: [draft, sent] }] }, { hideRequests: true });
    assert.deepEqual(row.items[0].loops.map((l) => l.id), ['sent'], 'draft stripped, transmitted request kept');
  });

  it('each shared alternate can carry its own final rate', () => {
    const d1 = { mode: 'percent', pct: '10', final: '' };
    const d2 = { mode: 'final', pct: '', final: '999' };
    assert.equal(pricing.rowFinalFromDraft(1000, 0, d1, null), 1100);
    assert.equal(pricing.rowFinalFromDraft(1000, 0, d2, null), 1000, 'ceil5 keeps 999 at 1000');
    const items = [{ rates: [
      { vendor: 'A', rate: 1000, sharedWithSales: true, sharedFinalRate: 1200 },
      { vendor: 'B', rate: 2000, sharedWithSales: true, sharedFinalRate: 2500 },
    ] }];
    const drafts = pricing.sharedDraftsFromItems(items);
    assert.equal(drafts['0|A|1000'].final, '1200');
    assert.equal(drafts['0|B|2000'].final, '2500');
  });

  it('exclusive stage filters map each row to its one current stage', () => {
    const rows = [
      { id: 'a', items: [{ name: 'Draft', rates: [{ vendor: 'V', rate: 10 }], loops: [{ id: 'l', kind: 'spec', text: 'x', openedBy: 'procurement', holder: 'management', status: 'open', openedAt: now }] }] },
      { id: 'b', items: [{ name: 'Quoted', rates: [{ vendor: 'V', rate: 10 }] }] },
    ];
    const counts = filters.reviewFilterCounts(rows, []);
    assert.equal(counts.sales, 1, 'unfixed spec draft sits under Fix Spec');
    assert.equal(counts.procurement, 0, 'spec draft never duplicates under Rates awaiting');
    assert.equal(counts.management, 1, 'quoted unfinalized item waits on Management');
    assert.equal(filters.filterReviewRows(rows, 'sales', []).length, 1);
    assert.equal(filters.filterReviewRows(rows, 'procurement', []).length, 0);
    assert.deepEqual(filters.reviewFiltersFor('lead').map((f) => f.key), ['query', 'sales', 'procurement', 'management']);
    assert.deepEqual(filters.reviewFiltersFor('quote').map((f) => f.key), ['query', 'sales', 'procurement', 'management', 'review']);
  });
});