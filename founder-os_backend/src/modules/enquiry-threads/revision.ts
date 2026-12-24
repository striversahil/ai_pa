// enquiry-threads/revision.ts — a Sales query on a QUOTED enquiry is the
// revision (founder ask 2026-12-17): there is no "Reopen for revision" button
// any more.
//  - Sales raises a query on a quoted enquiry → it moves back to Lead Stage
//    (same three writes as `reopenSentRevision`), so procurement/management
//    pick up the revision work.
//  - Sales resolves the LAST open query → the revision concludes and the row
//    returns to Quote Stage, but only when every looping item is decided — the
//    same rule as "Return to Quote Stage" (`revisionIncomplete`).
// Both are conditional UPDATEs committed in the SAME batch as the thread write
// and its core_log entry, so a lost race just no-ops.
import { revisionIncomplete } from '../enquiries/update-parts/pure';
import type { EnquiryThread } from './types';

type D1 = any;

/** Raised by Sales on the sales channel: the only queries that revise. */
export function revisesQuote(t: Pick<EnquiryThread, 'channel' | 'openedBy'>): boolean {
  return t.channel === 'sales' && t.openedBy === 'sales';
}

/** Quoted (and not already revising) → back in Lead Stage. No-op otherwise. */
export function openRevisionStatement(db: D1, enquiryId: string, now: string) {
  return db.prepare(
    `UPDATE Enquiry SET rateStatus = 'finalized', procurementSubmittedAt = '', sentRevisionAt = ?, updatedAt = ?
      WHERE id = ? AND rateStatus = 'sent' AND COALESCE(sentRevisionAt, '') = ''`,
  ).bind(now, now, enquiryId);
}

/** Is the enquiry quoted right now (so a new query will revise it)? */
export async function isQuoted(db: D1, enquiryId: string): Promise<boolean> {
  const r: any = await db.prepare(`SELECT rateStatus, sentRevisionAt FROM Enquiry WHERE id = ?`).bind(enquiryId).first();
  return String(r?.rateStatus ?? '') === 'sent' && !String(r?.sentRevisionAt ?? '').trim();
}

/** Statement that ends the revision when `thread` was the last open Sales
 *  query and the revision is complete; null when it must stay open. */
export async function concludeRevisionStatement(db: D1, thread: EnquiryThread, now: string) {
  const r: any = await db.prepare(
    `SELECT e.rateStatus, e.sentRevisionAt, e.items,
            (SELECT COUNT(*) FROM EnquiryThread t
              WHERE t.enquiryId = e.id AND t.channel = 'sales' AND t.openedBy = 'sales'
                AND t.status = 'open' AND t.id <> ?) AS others
       FROM Enquiry e WHERE e.id = ?`,
  ).bind(thread.id, thread.enquiryId).first();
  if (!r || !String(r.sentRevisionAt ?? '').trim() || Number(r.others) > 0) return null;
  let items: unknown[] = [];
  try { items = JSON.parse(String(r.items ?? '[]')); } catch { items = []; }
  if (revisionIncomplete(items as any[], String(r.rateStatus ?? '')) >= 0) return null;
  return db.prepare(
    `UPDATE Enquiry SET rateStatus = 'sent', sentRevisionAt = '', updatedAt = ?
      WHERE id = ? AND COALESCE(sentRevisionAt, '') <> ''`,
  ).bind(now, thread.enquiryId);
}
