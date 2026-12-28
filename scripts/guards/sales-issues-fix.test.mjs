// Guard: Sales Lead Engine / Quotes fixes (founder reports 2026-12-18):
//  - Zoho status is fully retired from enquiry/quotation UI + derivations;
//  - Quotes are server-paged with server search including the linked Enquiry
//    EST number, so old backfilled quote EST-26110129 is findable by
//    EST-024119 and can be accepted into a local Sales Order;
//  - Lead Engine opens an existing quotation from the enquiry header;
//  - the Sales pending queue uses narrow queries (not the whole Enquiry scan),
//    and the live `estimates` broadcast no longer refetches the full queue;
//  - leaderboard follow-ups compute in parallel and the log-only shadow
//    compare never blocks the response.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');
const be = (...p) => readFileSync(join(BACKEND_DIR, 'src', ...p), 'utf8');

describe('Zoho status is gone from enquiry + quote surfaces', () => {
  it('backend stops enriching/deriving from Estimate.status', () => {
    const routes = be('worker', 'routes', 'enquiries.ts');
    assert.doesNotMatch(routes, /attachZohoStatus/);
    assert.doesNotMatch(routes, /maybePromoteEnquiriesSent/);
    const cache = be('modules', 'enquiries', 'queues-cache.ts');
    assert.doesNotMatch(cache, /attachQueueZoho/);
    const io = be('modules', 'enquiries', 'routes-parts', 'io.ts');
    assert.doesNotMatch(io, /attachZohoStatuses/);
  });

  it('frontend renders no Zoho status or fallback', () => {
    for (const p of [
      ['components', 'EnquiryRowItem.tsx'],
      ['components', 'enquiry-detail', 'DetailHeader.tsx'],
      ['components', 'core-quote', 'QuotationDrawer.tsx'],
    ]) {
      const s = fe(...p);
      assert.doesNotMatch(s, /Zoho ·/, p.join('/'));
      assert.doesNotMatch(s, /Stored status/, p.join('/'));
    }
    assert.doesNotMatch(fe('enquiry', 'rate-state.ts'), /zohoStatus|isZohoSent/);
  });
});

describe('Quotes board is server-paged + searches original EST numbers', () => {
  it('the backend joins Enquiry and searches estNumber/enquiryNumber', () => {
    const store = be('modules', 'core-quote', 'store.ts');
    const query = be('modules', 'core-quote', 'query.ts');
    assert.match(query, /LEFT JOIN Enquiry en ON en\.id = cq\.enquiryId/);
    assert.match(query, /'en\.estNumber', 'en\.enquiryNumber'/);
    const facets = be('modules', 'core-quote', 'facets.ts');
    assert.match(facets, /statusCounts/);
    assert.match(store, /facets,/);
    assert.match(be('worker', 'routes', 'core-quotes.ts'), /org: String\(c\.req\.query\('org'\)/);
  });

  it('the board uses usePagedQuery and keeps BU/region facets', () => {
    const board = fe('components', 'core-quote', 'QuotationBoard.tsx');
    assert.match(board, /usePagedQuery<CoreQuote, QuotePage>\("\/core-quotes"/);
    assert.match(board, /status: statusParam, region, org, segment, from, to/);
    assert.match(board, /facets\?\.orgCounts/);
    assert.doesNotMatch(board, /limit: 100/);
  });

  it('an existing quote can be opened from the enquiry header', () => {
    assert.match(be('modules', 'core-quote', 'store.ts'), /select: \{ id: true, enquiryId: true, status: true, quoteNo: true/);
    assert.match(be('modules', 'enquiries', 'quote-state.ts'), /r\.quoteId = q\?\.id \?\? null/);
    assert.match(be('modules', 'enquiries', 'routes-parts', 'io.ts'), /attachLocalQuoteState/);
    assert.match(fe('enquiry', 'normalize.ts'), /quoteId:/);
    assert.match(fe('components', 'enquiry-detail', 'DetailHeader.tsx'), /Open quotation/);
    assert.match(fe('components', 'EnquiryDetail.tsx'), /onOpenQuote=/);
  });
});

describe('Lead Engine queue loading is narrow and event-light', () => {
  it('the store has a dedicated sales queue query (no full Enquiry scan)', () => {
    const io = be('modules', 'enquiries', 'store-parts', 'io.ts');
    assert.match(io, /async listSalesQueue\(quotedLimit = 100\)/);
    assert.match(io, /FROM Enquiry WHERE LOWER\(COALESCE\(status, ''\)\) NOT IN \('won', 'lost'\)/);
    const sq = be('modules', 'enquiries', 'routes-parts', 'sales-queue.ts');
    assert.match(sq, /store\.listSalesQueue\(100\)/);
    assert.doesNotMatch(sq, /getManagementQueues/);
  });

  it('the full queue is not refetched on every estimates broadcast', () => {
    assert.match(fe('hooks', 'useEnquiryData.ts'), /if \(t === 'estimates'\) \{[\s\S]*if \(redactedView\) void fetchEnquiriesRef\.current\(\);\s*return;\s*\}/);
  });
});

describe('Leaderboard avoids serial cold-compute work', () => {
  it('follow-up rows compute the risk cache + latest comments together', () => {
    const drill = be('automations', 'telecalling', 'service-parts', 'drill.ts');
    assert.match(drill, /Promise\.all\(\[\s*getRiskItems\(\)\.catch\(\(\) => \[\] as RiskItem\[\]\),\s*loadLatestComments/);
  });

  it('the log-only sales shadow compare is fire-and-forget', () => {
    const io = be('automations', 'telecalling', 'service-parts', 'io.ts');
    assert.match(io, /void cached\('telecalling:sales_shadow'/);
    assert.match(io, /swrCached<Record<string, any>>\(/);
    assert.match(io, /buildAllRegionFollowUps\(\{ allowedRegions: allowed, day: requestedDay, skipOverlays: true \}\)/);
    assert.match(io, /telecalling-swr:dashboard:/);
    assert.match(io, /swrPending/);
    assert.match(be('automations', 'telecalling', 'call-tags.ts'), /cacheDelPrefix\('telecalling:followups:'\)/);
  });

  it('stale-while-revalidate + one-query follow-up loader stay in place', () => {
    const io = be('automations', 'telecalling', 'service-parts', 'io.ts');
    assert.match(io, /telecalling-swr:dashboard:/);
    assert.match(io, /telecalling-swr:followups:/);
    assert.match(io, /waitUntil\(run\(\)\.catch/);
    assert.match(be('automations', 'telecalling', 'open-estimates.ts'), /LEFT JOIN Classification/);
    assert.match(be('modules', 'automation', 'types.ts'), /waitUntil\?:/);
    assert.match(fe('components', 'TelecallingDashboard.tsx'), /useSwrRefresh\(/);
    assert.match(be('modules', 'auth', 'service.ts'), /auth:me:/);
  });
});
