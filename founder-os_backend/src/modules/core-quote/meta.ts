// core-quote/meta.ts — the narrow quote-list meta pass (one SQL read).
// Shared by listQuotes and the drawer neighbour lookup so both see the exact
// same rows, filters and ordering.
import { quoteWhere, type ListFilters } from './query';
import { resolveQuoteSegments } from './segments';
import type { QuoteMetaRow } from './facets';

const s = (v: unknown) => String(v ?? '');
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

export async function loadQuoteMeta(d1: any, f: ListFilters, q: string): Promise<QuoteMetaRow[]> {
  // Search, date window, value range and SO link live in SQL; status/region/
  // org/segment/follow-up-due are applied in JS so facets can omit their own
  // dimension.
  const base = quoteWhere({ ...f, status: [], region: '', org: '' }, q);
  const baseWhere = base.where.length ? ` WHERE ${base.where.join(' AND ')}` : '';
  const metaRes = await d1.prepare(
    `SELECT cq.id, cq.clientName, cq.status, cq.region, COALESCE(cq.org, '') AS org, cq.total,
            cq.createdAt, cq.updatedAt, COALESCE(cq.zohoEstimateId, '') AS zohoEstimateId,
            COALESCE(cq.soId, '') AS soId,
            COALESCE((SELECT MAX(c2.at) FROM core_quote_comment c2 WHERE c2.quoteId = cq.id AND c2.kind = 'note'), cq.updatedAt, cq.createdAt) AS activityAt
       FROM core_quote cq LEFT JOIN Enquiry en ON en.id = cq.enquiryId${baseWhere}
      ORDER BY cq.createdAt DESC, cq.id DESC`,
  ).bind(...base.binds).all().catch(() => ({ results: [] }));
  const rawMeta = ((metaRes as any)?.results ?? []) as any[];
  const segMap = await resolveQuoteSegments(rawMeta.map((r) => ({
    id: s(r.id), clientName: s(r.clientName), zohoEstimateId: s(r.zohoEstimateId),
  })));
  return rawMeta.map((r) => ({
    id: s(r.id), clientName: s(r.clientName), status: s(r.status), region: s(r.region), org: s(r.org),
    total: n(r.total), createdAt: s(r.createdAt), updatedAt: s(r.updatedAt),
    activityAt: s(r.activityAt), segment: segMap.get(s(r.id)) ?? '', soId: s(r.soId),
  }));
}
