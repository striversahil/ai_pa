// Guard: Sales Lead Engine work queue (founder ask 2026-12-17).
//  - The default list is every enquiry WITHOUT a quotation, plus revisions —
//    served complete by `GET /api/enquiries/queues?queue=sales-pending`, never
//    the newest-500 cursor page with a "Load older" button.
//  - No day navigator: search (local + whole database) is how anything else
//    is found.
//  - No "Reopen for revision" button anywhere: a Sales query on a quoted
//    enquiry opens the revision, resolving the last one concludes it.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRONTEND_SRC, BACKEND_DIR, bundleToFile } from './_bundle.mjs';

const be = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'queues.ts'), { alias: { '@': join(BACKEND_DIR, 'src') } }));
const rev = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiry-threads', 'revision.ts'), { alias: { '@': join(BACKEND_DIR, 'src') } }));
const qs = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry-threads', 'query-status.ts'), { alias: { '@': FRONTEND_SRC } }));
const fe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');
const bes = (p) => readFileSync(join(BACKEND_DIR, 'src', p), 'utf8');

describe('sales pending predicate', () => {
  const pending = be.isSalesPendingEnquiry;
  it('no quotation yet is pending, whatever the rate stage', () => {
    for (const rs of ['', 'rate_pending', 'rates_received', 'finalized']) assert.equal(pending({ rateStatus: rs }), true, rs);
  });
  it('quoted is not pending; back in Lead Stage for revision is', () => {
    assert.equal(pending({ rateStatus: 'sent' }), false);
    assert.equal(pending({ rateStatus: 'finalized', sentRevisionAt: '2026-12-17T00:00:00Z' }), true);
    // The retired Zoho status hides nothing.
    assert.equal(pending({ rateStatus: 'finalized', zohoStatus: 'sent' }), true);
  });
  it('won and lost leave the queue', () => {
    assert.equal(pending({ rateStatus: '', status: 'won' }), false);
    assert.equal(pending({ rateStatus: '', status: 'lost' }), false);
  });
});

describe('query-driven revision', () => {
  it('only Sales-raised sales-channel queries revise', () => {
    assert.equal(rev.revisesQuote({ channel: 'sales', openedBy: 'sales' }), true);
    assert.equal(rev.revisesQuote({ channel: 'sales', openedBy: 'management' }), false);
    assert.equal(rev.revisesQuote({ channel: 'internal', openedBy: 'management' }), false);
  });
  it('open and conclude are conditional updates (a lost race no-ops)', () => {
    const src = bes('modules/enquiry-threads/revision.ts');
    assert.match(src, /WHERE id = \? AND rateStatus = 'sent' AND COALESCE\(sentRevisionAt, ''\) = ''/);
    assert.match(src, /revisionIncomplete\(/);
    assert.match(src, /AND t\.status = 'open' AND t\.id <> \?/);
  });
});

describe('row query status', () => {
  it('counts asked vs answered per enquiry', () => {
    const m = qs.queryStatusByEnquiry([
      { enquiryId: 'a', status: 'open', waitingOn: 'management', waitingOnAll: ['management'] },
      { enquiryId: 'a', status: 'open', waitingOn: 'sales', waitingOnAll: ['sales'] },
      { enquiryId: 'b', status: 'resolved', waitingOn: 'sales' },
    ], 'sales');
    assert.deepEqual(m.get('a'), { open: 2, answered: 1 });
    assert.equal(m.has('b'), false);
  });
});

describe('sales lead engine UI', () => {
  it('loads the complete pending queue, no Load older', () => {
    const t = fe('components/EnquiryTracker.tsx');
    assert.match(t, /useEnquiryData\("sales", \{ salesQueue: true \}\)/);
    assert.doesNotMatch(t, /Load older enquiries/);
    assert.match(fe('hooks/useEnquiryData.ts'), /\/api\/enquiries\/queues\?queue=sales-pending/);
  });
  it('no day navigator; search covers the database', () => {
    const l = fe('components/EnquiryList.tsx');
    assert.doesNotMatch(l, /CalendarRibbon/);
    assert.match(l, /useEnquirySearch\(searchQuery, \{ agentId: agentFilter, source: sourceFilter \}\)/);
    assert.match(l, /Searching all enquiries…/);
  });
  it('no Reopen for revision button anywhere', () => {
    for (const p of ['components/EnquiryDetail.tsx', 'components/enquiry-detail/DetailHeader.tsx', 'components/management-review/ReviewDrawer.tsx', 'components/ManagementReview.tsx', 'components/EnquiryTracker.tsx']) {
      const s = fe(p);
      assert.doesNotMatch(s, />\s*Reopen for revision\s*</, p);
      assert.doesNotMatch(s, /reviseSent: true/, p);
    }
  });
});
