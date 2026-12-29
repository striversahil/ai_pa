// core-quote/analysis-store.ts — persistence for the QuoteAnalysis sibling table.
// Raw SQL is allowed here (non-core table); the quote tables stay on the
// d1-prisma shim. Claim/save are versioned by attemptNoteId so a slow response
// for an older note can never overwrite a newer note's verdict.
import { buildQuoteAnalysisView, type DbQuoteAnalysis, type QuoteAnalysisView, type QuoteNotePreview } from './analysis-pure';
import type { NormalizedAnalysis } from './analysis-prompt';
import type { CoreQuote, QuoteComment } from './types';

type Db = any;
type RunResult = { meta?: { changes?: number } };

const CLAIM_LEASE_MS = 2 * 60_000;
const RETRY_BASE_MS = 60_000;
const RETRY_MAX_MS = 30 * 60_000;
const RETRY_LONG_MS = 6 * 60 * 60_000;

function toDb(row: any): DbQuoteAnalysis | null {
  if (!row || !row.quoteId) return null;
  return {
    quoteId: String(row.quoteId),
    noteId: String(row.noteId ?? ''),
    attemptNoteId: String(row.attemptNoteId ?? ''),
    attempts: Number(row.attempts) || 0,
    nextRetryAt: String(row.nextRetryAt ?? ''),
    error: String(row.error ?? ''),
    analyzedAt: String(row.analyzedAt ?? ''),
    updatedAt: String(row.updatedAt ?? ''),
    model: String(row.model ?? ''),
    meaningfulUpdate: Number(row.meaningfulUpdate) ? 1 : 0,
    notAnswering: Number(row.notAnswering) ? 1 : 0,
    underDiscussion: Number(row.underDiscussion) ? 1 : 0,
    confirm: Number(row.confirm) ? 1 : 0,
    confirmDate: String(row.confirmDate ?? ''),
    reasoning: String(row.reasoning ?? ''),
    summary: String(row.summary ?? ''),
    intentScore: Number(row.intentScore) || 0,
    salesAgent: String(row.salesAgent ?? ''),
  };
}

export async function readQuoteAnalysis(db: Db, quoteId: string): Promise<DbQuoteAnalysis | null> {
  if (!quoteId) return null;
  try {
    const row = await db.prepare('SELECT * FROM "QuoteAnalysis" WHERE quoteId = ?').bind(quoteId).first();
    return toDb(row);
  } catch {
    return null;
  }
}

/** Atomic claim. A new note is always claimable; the same note retries only
 *  after its backoff expires. Returns the attempt number when claimed. */
export async function claimQuoteAnalysis(
  db: Db, quoteId: string, noteId: string, now = Date.now(),
): Promise<{ claimed: boolean; attempts: number }> {
  const nowIso = new Date(now).toISOString();
  const lease = new Date(now + CLAIM_LEASE_MS).toISOString();
  const res: RunResult = await db.prepare(
    `INSERT INTO "QuoteAnalysis" (quoteId, noteId, attemptNoteId, attempts, nextRetryAt, updatedAt)
     VALUES (?, '', ?, 1, ?, ?)
     ON CONFLICT(quoteId) DO UPDATE SET
       attemptNoteId = excluded.attemptNoteId,
       attempts = CASE WHEN "QuoteAnalysis".attemptNoteId = excluded.attemptNoteId
                       THEN "QuoteAnalysis".attempts + 1 ELSE 1 END,
       nextRetryAt = excluded.nextRetryAt,
       updatedAt = excluded.updatedAt
     WHERE "QuoteAnalysis".noteId <> excluded.attemptNoteId
       AND ("QuoteAnalysis".attemptNoteId <> excluded.attemptNoteId
            OR COALESCE("QuoteAnalysis".nextRetryAt, '') = ''
            OR "QuoteAnalysis".nextRetryAt <= ?)`,
  ).bind(quoteId, noteId, lease, nowIso, nowIso).run();
  if (!(Number(res?.meta?.changes ?? 0) > 0)) return { claimed: false, attempts: 0 };
  const row = await readQuoteAnalysis(db, quoteId);
  return { claimed: true, attempts: Math.max(1, Number(row?.attempts) || 1) };
}

export async function saveQuoteAnalysisSuccess(
  db: Db, quoteId: string, noteId: string, result: NormalizedAnalysis, model: string, now = Date.now(),
): Promise<boolean> {
  const nowIso = new Date(now).toISOString();
  const res: RunResult = await db.prepare(
    `UPDATE "QuoteAnalysis"
        SET noteId = attemptNoteId, analyzedAt = ?, updatedAt = ?, model = ?,
            meaningfulUpdate = ?, notAnswering = ?, underDiscussion = ?, confirm = ?,
            confirmDate = ?, reasoning = ?, summary = ?, intentScore = ?, salesAgent = ?,
            attempts = 0, nextRetryAt = '', error = ''
      WHERE quoteId = ? AND attemptNoteId = ? AND noteId <> attemptNoteId`,
  ).bind(
    nowIso, nowIso, String(model ?? '').slice(0, 160),
    result.meaningfulUpdate ? 1 : 0, result.notAnswering ? 1 : 0,
    result.underDiscussion ? 1 : 0, result.confirm ? 1 : 0,
    String(result.confirmDate ?? ''), String(result.reasoning ?? ''),
    String(result.summary ?? ''), Number(result.intentScore) || 0,
    String(result.salesAgent ?? ''), quoteId, noteId,
  ).run();
  return Number(res?.meta?.changes ?? 0) > 0;
}

export async function saveQuoteAnalysisFailure(
  db: Db, quoteId: string, noteId: string, error: unknown, attempts: number, now = Date.now(),
): Promise<string> {
  const n = Math.max(1, Number(attempts) || 1);
  const delay = n >= 5 ? RETRY_LONG_MS : Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.min(n - 1, 5));
  const nextRetryAt = new Date(now + delay).toISOString();
  const msg = String((error as any)?.message ?? error ?? 'analysis failed').slice(0, 300);
  try {
    await db.prepare(
      `UPDATE "QuoteAnalysis"
          SET attempts = ?, nextRetryAt = ?, error = ?, updatedAt = ?
        WHERE quoteId = ? AND attemptNoteId = ? AND noteId <> attemptNoteId`,
    ).bind(n, nextRetryAt, msg, new Date(now).toISOString(), quoteId, noteId).run();
  } catch { /* a failed retry write must not break the response path */ }
  return nextRetryAt;
}

/** Sent quotes whose latest kind='note' has no fresh successful verdict. */
export async function listQuoteAnalysisCandidates(
  db: Db, now = Date.now(), limit = 2,
): Promise<Array<{ quoteId: string; noteId: string }>> {
  const cap = Math.max(1, Math.min(20, Math.floor(Number(limit) || 2)));
  try {
    const res = await db.prepare(
      `SELECT cq.id AS quoteId, ln.id AS noteId
         FROM core_quote cq
         JOIN core_quote_comment ln ON ln.id = (
           SELECT c.id FROM core_quote_comment c
            WHERE c.quoteId = cq.id AND c.kind = 'note'
            ORDER BY c.at DESC, c.id DESC LIMIT 1
         )
         LEFT JOIN "QuoteAnalysis" qa ON qa.quoteId = cq.id
        WHERE cq.status = 'sent'
          AND COALESCE(qa.noteId, '') <> ln.id
          AND (qa.quoteId IS NULL
               OR COALESCE(qa.attemptNoteId, '') <> ln.id
               OR COALESCE(qa.nextRetryAt, '') = ''
               OR qa.nextRetryAt <= ?)
        ORDER BY CASE WHEN qa.quoteId IS NOT NULL AND COALESCE(qa.attemptNoteId, '') = ln.id
                      THEN 1 ELSE 0 END,
                 ln.at DESC, cq.id ASC
        LIMIT ?`,
    ).bind(new Date(now).toISOString(), cap).all();
    return ((res as any)?.results ?? []).map((r: any) => ({
      quoteId: String(r.quoteId ?? ''), noteId: String(r.noteId ?? ''),
    })).filter((r: any) => r.quoteId && r.noteId);
  } catch {
    return [];
  }
}

/** Latest human note from a detail comment list (already newest-first). */
export function latestHumanNote(comments: QuoteComment[] | undefined): QuoteNotePreview | null {
  const note = (comments ?? []).find((c) => c.kind === 'note');
  return note ? { id: note.id, author: note.author || '', text: note.text || '', at: note.at || '', nextFollowUpAt: note.nextFollowUpAt || '' } : null;
}

export async function quoteAnalysisViewForDetail(
  db: Db, quote: Pick<CoreQuote, 'id' | 'status' | 'createdAt' | 'total'>, comments: QuoteComment[], now = Date.now(),
): Promise<QuoteAnalysisView> {
  const latestNote = latestHumanNote(comments);
  const row = latestNote ? await readQuoteAnalysis(db, quote.id) : null;
  return buildQuoteAnalysisView({
    quoteId: quote.id, status: quote.status, createdAt: quote.createdAt, total: quote.total,
    latestNote, row,
  }, now);
}
