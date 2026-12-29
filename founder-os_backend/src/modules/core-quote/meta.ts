// core-quote/meta.ts — the narrow quote-list meta pass (one SQL read).
// Shared by listQuotes and the drawer neighbour lookup so both see the exact
// same rows, filters and ordering. Returns the latest human note + analysis
// view for the board cards/KPI facets; the QuoteAnalysis join is optional so
// the board still loads before migration 0290 is applied.
import { quoteWhere, type ListFilters } from './query';
import { resolveQuoteSegments } from './segments';
import { buildQuoteAnalysisView, type DbQuoteAnalysis, type QuoteNotePreview } from './analysis-pure';
import { computeFollowUpState } from './followup-pure';
import type { QuoteMetaRow } from './facets';

const s = (v: unknown) => String(v ?? '');
const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

const ANALYSIS_COLS = `,
  qa.quoteId AS aQuoteId, qa.noteId AS aNoteId, qa.attemptNoteId AS aAttemptNoteId,
  qa.attempts AS aAttempts, qa.nextRetryAt AS aNextRetryAt, qa.error AS aError,
  qa.analyzedAt AS aAnalyzedAt, qa.updatedAt AS aUpdatedAt, qa.model AS aModel,
  qa.meaningfulUpdate AS aMeaningfulUpdate, qa.notAnswering AS aNotAnswering,
  qa.underDiscussion AS aUnderDiscussion, qa.confirm AS aConfirm, qa.confirmDate AS aConfirmDate,
  qa.reasoning AS aReasoning, qa.summary AS aSummary, qa.intentScore AS aIntentScore,
  qa.salesAgent AS aSalesAgent`;
function queryMeta(d1: any, baseWhere: string, binds: unknown[], withAnalysis: boolean, withNextFollowUp: boolean) {
  const noteJoin = `LEFT JOIN core_quote_comment ln ON ln.id = (
    SELECT c.id FROM core_quote_comment c
     WHERE c.quoteId = cq.id AND c.kind = 'note'
     ORDER BY c.at DESC, c.id DESC LIMIT 1
  )`;
  const analysisJoin = withAnalysis ? `LEFT JOIN "QuoteAnalysis" qa ON qa.quoteId = cq.id` : '';
  return d1.prepare(
    `SELECT cq.id, cq.clientName, cq.status, cq.region, COALESCE(cq.org, '') AS org, cq.total,
            cq.createdAt, cq.updatedAt, COALESCE(cq.zohoEstimateId, '') AS zohoEstimateId,
            COALESCE(cq.soId, '') AS soId,
            COALESCE((SELECT MAX(c2.at) FROM core_quote_comment c2 WHERE c2.quoteId = cq.id AND c2.kind = 'note'), cq.updatedAt, cq.createdAt) AS activityAt,
            ln.id AS latestNoteId, ln.author AS latestNoteAuthor, ln.text AS latestNoteText, ln.at AS latestNoteAt,
            ${withNextFollowUp ? 'ln.nextFollowUpAt' : "''"} AS latestNoteNextFollowUpAt
            ${withAnalysis ? ANALYSIS_COLS : ''}
       FROM core_quote cq
       LEFT JOIN Enquiry en ON en.id = cq.enquiryId
       ${noteJoin}
       ${analysisJoin}${baseWhere}
      ORDER BY cq.createdAt DESC, cq.id DESC`,
  ).bind(...binds).all();
}

function analysisRow(r: any): DbQuoteAnalysis | null {
  const quoteId = s(r.aQuoteId);
  if (!quoteId) return null;
  return {
    quoteId, noteId: s(r.aNoteId), attemptNoteId: s(r.aAttemptNoteId),
    attempts: n(r.aAttempts), nextRetryAt: s(r.aNextRetryAt), error: s(r.aError),
    analyzedAt: s(r.aAnalyzedAt), updatedAt: s(r.aUpdatedAt), model: s(r.aModel),
    meaningfulUpdate: n(r.aMeaningfulUpdate) ? 1 : 0, notAnswering: n(r.aNotAnswering) ? 1 : 0,
    underDiscussion: n(r.aUnderDiscussion) ? 1 : 0, confirm: n(r.aConfirm) ? 1 : 0,
    confirmDate: s(r.aConfirmDate), reasoning: s(r.aReasoning), summary: s(r.aSummary),
    intentScore: n(r.aIntentScore), salesAgent: s(r.aSalesAgent),
  };
}

export async function loadQuoteMeta(d1: any, f: ListFilters, q: string, now = Date.now()): Promise<QuoteMetaRow[]> {
  // Search, date window, value range and SO link live in SQL; status/region/
  // org/segment/follow-up-due/analysis are applied in JS so facets can omit
  // their own dimension.
  const base = quoteWhere({ ...f, status: [], region: '', org: '' }, q);
  const baseWhere = base.where.length ? ` WHERE ${base.where.join(' AND ')}` : '';
  let rawMeta: any[] = [];
  const attempts: Array<[boolean, boolean]> = [[true, true], [false, true], [false, false]];
  for (const [withAnalysis, withNextFollowUp] of attempts) {
    try {
      const res: any = await queryMeta(d1, baseWhere, base.binds, withAnalysis, withNextFollowUp);
      rawMeta = (res?.results ?? []) as any[];
      break;
    } catch { /* pre-migration fallback for QuoteAnalysis / nextFollowUpAt */ }
  }
  const segMap = await resolveQuoteSegments(rawMeta.map((r) => ({
    id: s(r.id), clientName: s(r.clientName), zohoEstimateId: s(r.zohoEstimateId),
  })));
  return rawMeta.map((r) => {
    const latestNote: QuoteNotePreview | null = s(r.latestNoteId)
      ? {
          id: s(r.latestNoteId), author: s(r.latestNoteAuthor), text: s(r.latestNoteText), at: s(r.latestNoteAt),
          nextFollowUpAt: s(r.latestNoteNextFollowUpAt),
        }
      : null;
    const total = n(r.total);
    const status = s(r.status);
    const createdAt = s(r.createdAt);
    const analysis = buildQuoteAnalysisView({
      quoteId: s(r.id), status, createdAt, total, latestNote, row: analysisRow(r),
    }, now);
    return {
      id: s(r.id), clientName: s(r.clientName), status, region: s(r.region), org: s(r.org),
      total, createdAt, updatedAt: s(r.updatedAt),
      activityAt: s(r.activityAt), segment: segMap.get(s(r.id)) ?? '', soId: s(r.soId),
      latestNote, analysis,
      followUpState: computeFollowUpState({
        nextFollowUpAt: latestNote?.nextFollowUpAt ?? '',
        latestNoteAt: latestNote?.at ?? '',
        hasNote: !!latestNote,
      }, now),
      nextFollowUpAt: latestNote?.nextFollowUpAt ?? '',
    };
  });
}
