// core-quote/query.ts — shared quote-list SQL predicates + filter/facet shapes.
import { searchClause } from '../../shared/paging';
import { normalizeRegionFilter } from '../crm/region-filter';
import { normalizeOrgFilter } from '../sales-organizations/pure';

export interface ListFilters {
  status: string[];
  region: string;
  /** Business-unit code; 'unmapped' = rows with no unit. */
  org?: string;
  /** Customer type: comma list of consumer,reseller,unclassified. */
  segment?: string;
  /** Inclusive IST day window on the quote's created day ('' = open ended). */
  from?: string;
  to?: string;
}

export interface QuoteFacets {
  /** Counts per status under the active q/region/org/segment (tab badges). */
  statusCounts: Record<string, number>;
  /** Counts per region under the active q/status/org/segment (region chips). */
  regionCounts: Record<string, number>;
  /** Counts per org under the active q/status/region/segment (business-unit chips). */
  orgCounts: Record<string, number>;
  /** Counts per customer type under the active q/status/region/org. */
  segmentCounts: Record<string, number>;
  openCount: number;
  openValue: number;
  stale: number;
}

export const QUOTE_FROM = `core_quote cq LEFT JOIN Enquiry en ON en.id = cq.enquiryId LEFT JOIN "CrmSalesOrder" so ON so.id = cq.soId`;
export const QUOTE_SEARCH_COLUMNS = [
  'cq.quoteNo', 'cq.clientName', 'cq.contactName', 'cq.contactPhone', 'cq.createdBy', 'cq.soNumber',
  'en.estNumber', 'en.enquiryNumber',
] as const;

export function quoteWhere(f: ListFilters, q: string, omit?: 'status' | 'region' | 'org'): { where: string[]; binds: unknown[] } {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (omit !== 'status' && f.status.length) {
    where.push(`cq.status IN (${f.status.map(() => '?').join(',')})`);
    binds.push(...f.status);
  }
  if (omit !== 'region' && f.region) {
    const region = normalizeRegionFilter(f.region);
    if (region !== 'all') {
      const vals = region.split(',').map((t) => (t === 'unmapped' ? '' : t));
      where.push(`cq.region IN (${vals.map(() => '?').join(',')})`);
      binds.push(...vals);
    }
  }
  if (omit !== 'org' && f.org) {
    const org = normalizeOrgFilter(f.org);
    if (org !== 'all') {
      const vals = org.split(',').map((t) => (t === 'unmapped' ? '' : t));
      where.push(`COALESCE(cq.org, '') IN (${vals.map(() => '?').join(',')})`);
      binds.push(...vals);
    }
  }
  // Mirror of the FE's istDayOf: the stored instant's IST calendar day.
  if (f.from) { where.push(`date(cq.createdAt, '+330 minutes') >= ?`); binds.push(f.from); }
  if (f.to) { where.push(`date(cq.createdAt, '+330 minutes') <= ?`); binds.push(f.to); }
  const search = searchClause([...QUOTE_SEARCH_COLUMNS], q);
  if (search.sql) { where.push(search.sql); binds.push(...search.binds); }
  return { where, binds };
}

/** Normalized filter helpers shared by the JS facet pass. */
export const regionFilterValues = (region: string): string[] | null => {
  if (!region) return null;
  const norm = normalizeRegionFilter(region);
  if (norm === 'all') return null;
  return norm.split(',').map((t) => (t === 'unmapped' ? '' : t));
};
export const orgFilterValues = (org = ''): string[] | null => {
  if (!org) return null;
  const norm = normalizeOrgFilter(org);
  if (norm === 'all') return null;
  return norm.split(',').map((t) => (t === 'unmapped' ? '' : t));
};
export const segmentFilterValues = (segment = ''): string[] => {
  const allowed = new Set(['consumer', 'reseller', 'unclassified']);
  return segment.split(',').map((v) => v.trim().toLowerCase()).filter((v) => allowed.has(v));
};
