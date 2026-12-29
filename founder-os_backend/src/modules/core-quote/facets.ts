// core-quote/facets.ts — pure quote-list predicates, sorting and facets.
// Never imports I/O. Shared by listQuotes and the drawer neighbour lookup so
// the visible list and its KPI tiles can never drift apart.
import { OPEN_QUOTE_STATUSES } from './queues';
import {
  orgFilterValues, regionFilterValues, segmentFilterValues,
  type AnalysisCount, type ListFilters, type QuoteFacets,
} from './query';
import {
  ANALYSIS_FIELDS, analysisMatches, quoteMetaAnalysisFlags,
  type QuoteAnalysisView, type QuoteNotePreview,
} from './analysis-pure';
import { computeFollowUpState, isFollowUpDue, type FollowUpState } from './followup-pure';
import type { QuoteSegment } from './types';

export interface QuoteMetaRow {
  id: string;
  clientName: string;
  status: string;
  region: string;
  org: string;
  total: number;
  createdAt: string;
  updatedAt: string;
  activityAt: string;
  segment: QuoteSegment;
  soId: string;
  /** Latest human note (kind='note') and its effective analyzer view. */
  latestNote?: QuoteNotePreview | null;
  analysis?: QuoteAnalysisView;
  followUpState?: FollowUpState;
  nextFollowUpAt?: string;
}

export type QuoteSortKey =
  | 'priority'
  | 'newest' | 'oldest'
  | 'value_desc' | 'value_asc'
  | 'activity_desc' | 'activity_asc'
  | 'due';

export const QUOTE_SORT_KEYS: readonly QuoteSortKey[] = [
  'priority', 'newest', 'oldest', 'value_desc', 'value_asc', 'activity_desc', 'activity_asc', 'due',
];

const OPEN = new Set<string>(OPEN_QUOTE_STATUSES);
const STALE_AFTER_MS = 3 * 86_400_000;

export function normalizeSort(sort?: string): QuoteSortKey {
  const key = String(sort ?? '').trim();
  return (QUOTE_SORT_KEYS as readonly string[]).includes(key) ? key as QuoteSortKey : 'newest';
}

/** One-click reverse for a directional sort ('' / 'due' stays as-is). */
export function reverseSort(sort: string): string {
  switch (normalizeSort(sort)) {
    case 'newest': return 'oldest';
    case 'oldest': return 'newest';
    case 'value_desc': return 'value_asc';
    case 'value_asc': return 'value_desc';
    case 'activity_desc': return 'activity_asc';
    case 'activity_asc': return 'activity_desc';
    default: return normalizeSort(sort);
  }
}

const staleCutoff = (now: number) => new Date(now - STALE_AFTER_MS).toISOString();
const isStaleRow = (r: QuoteMetaRow, cutoff: string) => OPEN.has(r.status) && r.activityAt <= cutoff;
function rowFollowUpState(r: QuoteMetaRow, now: number): FollowUpState {
  if (r.followUpState) return r.followUpState;
  return computeFollowUpState({
    nextFollowUpAt: r.nextFollowUpAt ?? r.latestNote?.nextFollowUpAt ?? '',
    latestNoteAt: r.latestNote?.at ?? '',
    hasNote: !!r.latestNote?.id,
  }, now);
}
function priorityRank(r: QuoteMetaRow, now: number): number {
  const state = rowFollowUpState(r, now);
  if (state === 'overdue') return 0;
  if (state === 'due_today') return 1;
  const sent = r.status === 'sent';
  const flags = quoteMetaAnalysisFlags(r, now);
  const ready = sent && r.analysis?.state === 'ready';
  if (ready && flags.confirm) return 2;
  if (ready && !flags.satisfactory) return 3;
  if (sent && !r.latestNote?.id) return 4;
  if (sent && state === 'follow_up_due') return 5;
  if (sent && flags.underDiscussion) return 6;
  if (state === 'scheduled') return 7;
  return 8;
}

function matchers(f: ListFilters, now: number) {
  const segFilter = segmentFilterValues(f.segment ?? '');
  const regionVals = regionFilterValues(f.region);
  const orgVals = orgFilterValues(f.org ?? '');
  const cutoff = staleCutoff(now);
  const statusOk = (r: QuoteMetaRow) => !f.status.length || f.status.includes(r.status);
  const regionOk = (r: QuoteMetaRow) => !regionVals || regionVals.includes(r.region);
  const orgOk = (r: QuoteMetaRow) => !orgVals || orgVals.includes(r.org);
  const segKey = (r: QuoteMetaRow) => r.segment || 'unclassified';
  const segOk = (r: QuoteMetaRow) => !segFilter.length || segFilter.includes(segKey(r));
  const staleOk = (r: QuoteMetaRow) => !f.followUpDue || isFollowUpDue(rowFollowUpState(r, now));
  const analysisFilters = f.analysis ?? [];
  const analysisOk = (r: QuoteMetaRow, omitField?: (typeof ANALYSIS_FIELDS)[number]) =>
    analysisMatches(r, analysisFilters, now, omitField);
  return { statusOk, regionOk, orgOk, segKey, segOk, staleOk, analysisOk, cutoff };
}

/** Rows matching every active list filter (tab status included). */
export function filterQuoteMeta(rows: QuoteMetaRow[], f: ListFilters, now = Date.now()): QuoteMetaRow[] {
  const m = matchers(f, now);
  return rows.filter((r) => m.statusOk(r) && m.regionOk(r) && m.orgOk(r) && m.segOk(r) && m.staleOk(r) && m.analysisOk(r));
}

/** Order the filtered list. Deterministic tie-breaks keep paging stable. */
export function sortQuoteMeta(rows: QuoteMetaRow[], sort?: string, now = Date.now()): QuoteMetaRow[] {
  const key = normalizeSort(sort);
  const cutoff = staleCutoff(now);
  const out = [...rows];
  const createdDesc = (a: QuoteMetaRow, b: QuoteMetaRow) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
  out.sort((a, b) => {
    switch (key) {
      case 'priority': {
        const ra = priorityRank(a, now);
        const rb = priorityRank(b, now);
        return ra - rb
          || (a.nextFollowUpAt ?? '').localeCompare(b.nextFollowUpAt ?? '')
          || b.total - a.total || createdDesc(a, b);
      }
      case 'oldest': return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
      case 'value_desc': return b.total - a.total || createdDesc(a, b);
      case 'value_asc': return a.total - b.total || createdDesc(a, b);
      case 'activity_desc': return b.activityAt.localeCompare(a.activityAt) || createdDesc(a, b);
      case 'activity_asc': return a.activityAt.localeCompare(b.activityAt) || createdDesc(a, b);
      case 'due': {
        const sa = isStaleRow(a, cutoff) ? 1 : 0;
        const sb = isStaleRow(b, cutoff) ? 1 : 0;
        return sb - sa || a.activityAt.localeCompare(b.activityAt) || b.total - a.total || createdDesc(a, b);
      }
      default: return createdDesc(a, b);
    }
  });
  return out;
}

/**
 * Whole-table facets + KPI tiles. Every dimension's option counts omit only
 * its own filter (so the user can add other options) while honouring all
 * other active filters — including value, date, follow-up-due and SO link.
 * KPI tiles apply all active filters except the status tab (tabs are views).
 */
export function computeQuoteFacets(rows: QuoteMetaRow[], f: ListFilters, now = Date.now()): QuoteFacets {
  const m = matchers(f, now);
  const statusCounts: Record<string, number> = {};
  const regionCounts: Record<string, number> = { '': 0 };
  const orgCounts: Record<string, number> = { '': 0 };
  const segmentCounts: Record<string, number> = { '': 0, consumer: 0, reseller: 0, unclassified: 0 };
  let openCount = 0;
  let openValue = 0;
  let sentValue = 0;
  let stale = 0;
  for (const r of rows) {
    if (m.regionOk(r) && m.orgOk(r) && m.segOk(r) && m.staleOk(r) && m.analysisOk(r)) {
      statusCounts[r.status] = (statusCounts[r.status] ?? 0) + 1;
      if (OPEN.has(r.status)) { openCount += 1; openValue += r.total; }
      if (r.status === 'sent') sentValue += r.total;
      if (isStaleRow(r, m.cutoff)) stale += 1;
    }
    if (m.statusOk(r) && m.orgOk(r) && m.segOk(r) && m.staleOk(r) && m.analysisOk(r)) {
      const k = r.region || 'unmapped';
      regionCounts[k] = (regionCounts[k] ?? 0) + 1;
      regionCounts[''] += 1;
    }
    if (m.statusOk(r) && m.regionOk(r) && m.segOk(r) && m.staleOk(r) && m.analysisOk(r)) {
      const k = r.org || 'unmapped';
      orgCounts[k] = (orgCounts[k] ?? 0) + 1;
      orgCounts[''] += 1;
    }
    if (m.statusOk(r) && m.regionOk(r) && m.orgOk(r) && m.staleOk(r) && m.analysisOk(r)) {
      const k = m.segKey(r);
      segmentCounts[k] = (segmentCounts[k] ?? 0) + 1;
      segmentCounts[''] += 1;
    }
  }
  const kpis = {
    open: openCount,
    draft: statusCounts.draft ?? 0,
    sent: statusCounts.sent ?? 0,
    accepted: statusCounts.accepted ?? 0,
    declined: statusCounts.declined ?? 0,
    openValue,
    stale,
  };
  const analysisCounts: Record<string, AnalysisCount> = {};
  for (const field of ANALYSIS_FIELDS) {
    let yes = 0;
    let total = 0;
    for (const r of rows) {
      if (r.status !== 'sent') continue;
      if (!(m.regionOk(r) && m.orgOk(r) && m.segOk(r) && m.staleOk(r))) continue;
      if (!m.analysisOk(r, field)) continue;
      if (field === 'satisfactory' && (r.analysis?.state === 'pending' || r.analysis?.state === 'failed')) continue;
      total += 1;
      if (quoteMetaAnalysisFlags(r, now)[field]) yes += 1;
    }
    analysisCounts[field] = { yes, no: total - yes };
  }
  return { statusCounts, regionCounts, orgCounts, segmentCounts, analysisCounts, sentValue, kpis, openCount, openValue, stale };
}
