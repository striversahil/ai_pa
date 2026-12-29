// enquiries/unqualify.ts — what "Delete enquiry" does (founder decision 2026-12-23).
//
// An enquiry is never destroyed. Deleting marks its Quick Capture unqualified
// with a mandatory remark, and the enquiry leaves every list, queue and search.
// Comments, queries, quotations and files all stay in the database. Anyone who
// can open the enquiry may do it, so the remark and the actor are the control.
//
// The Enquiry columns (mig 0274) are the source of truth. The locked core owns
// the capture row, so its ledger outcome is closed through core's own dropLead()
// and the Unqualified stage is derived here on read.
import { captureLeadForNewEnquiry, dropLead, CAPTURE_UNQUALIFY_MIN_REMARK } from '../core/leads';
import { logInBatch } from '../../shared/core-log';
import { enquiryLogEntry } from './audit';

const MAX_REMARK = 500;
const MIN_DISTINCT_LETTERS = 4;

/** The cleaned remark, or why it is not acceptable ("........" is not a reason). */
export function checkRemark(raw: unknown): { remark: string; error?: string } {
  const remark = String(raw ?? '').trim().slice(0, MAX_REMARK);
  const letters = new Set(remark.toLowerCase().match(/\p{L}/gu) ?? []);
  if (remark.length < CAPTURE_UNQUALIFY_MIN_REMARK || letters.size < MIN_DISTINCT_LETTERS) {
    return { remark, error: `Write why this enquiry is being deleted (at least ${CAPTURE_UNQUALIFY_MIN_REMARK} characters)` };
  }
  return { remark };
}

async function captureRows(db: any, enquiryId: string): Promise<Array<{ id: string; outcome: string }>> {
  const res: any = await db.prepare(
    `SELECT "id", "outcome" FROM "core_lead" WHERE "enquiryId" = ? AND "stage" <> ''`,
  ).bind(enquiryId).all();
  return (res?.results ?? []) as any[];
}

export interface UnqualifyResult { status: 200 | 400 | 404 | 500; error?: string; changed?: boolean }

/** Idempotent. The capture is closed first: if that fails nothing is hidden, and
 *  a retry after a later failure picks up where it stopped. */
export async function unqualifyEnquiry(db: any, id: string, rawRemark: unknown, actorName: string, actorId?: string): Promise<UnqualifyResult> {
  const { remark, error } = checkRemark(rawRemark);
  if (error) return { status: 400, error };
  const row: any = await db.prepare(
    `SELECT "id", "enquiryNumber", "unqualifiedAt" FROM "Enquiry" WHERE "id" = ?`,
  ).bind(id).first();
  if (!row) return { status: 404, error: 'not found' };
  if (String(row.unqualifiedAt ?? '')) return { status: 200, changed: false };

  let leads = await captureRows(db, id);
  if (!leads.length) {
    await captureLeadForNewEnquiry(db, id);
    leads = await captureRows(db, id);
  }
  if (!leads.length) return { status: 500, error: 'Could not mark the Quick Capture unqualified. Nothing was deleted, please retry.' };
  for (const lead of leads) {
    if (String(lead.outcome ?? '') !== 'open') continue;
    const r = await dropLead(String(lead.id), { name: actorName, role: 'agent', regions: null }, 'other', remark);
    if (!r.ok) return { status: 500, error: `Could not mark the Quick Capture unqualified (${r.error}). Nothing was deleted, please retry.` };
  }

  const hide = db.prepare(
    `UPDATE "Enquiry" SET "unqualifiedAt" = ?, "unqualifiedBy" = ?, "unqualifiedRemark" = ? WHERE "id" = ? AND "unqualifiedAt" = ''`,
  ).bind(new Date().toISOString(), actorName, remark, id);
  const batch = logInBatch(db, [hide], enquiryLogEntry({
    enquiryId: id, enquiryNumber: String(row.enquiryNumber ?? ''), eventType: 'enquiry.deleted', actorName, actorId, note: remark,
  }), { table: 'Enquiry', id, liveEnquiry: {} });
  const [, result] = await db.batch(batch);
  return { status: 200, changed: result?.meta?.changes !== 0 };
}

// ── Quick Capture view of it ────────────────────────────────────────────────

/** Capture rows with deleted enquiries shown as Unqualified, remark included. */
export async function withUnqualifiedStage(db: any, rows: any[]): Promise<any[]> {
  const res: any = await db.prepare(
    `SELECT "id", "unqualifiedBy", "unqualifiedRemark" FROM "Enquiry" WHERE "unqualifiedAt" <> ''`,
  ).all();
  const gone = new Map<string, any>(((res?.results ?? []) as any[]).map((r) => [String(r.id), r]));
  if (!gone.size) return rows;
  return rows.map((r) => {
    const hit = gone.get(String(r?.enquiryId ?? ''));
    return hit
      ? { ...r, stage: 'unqualified', reasonDetail: String(hit.unqualifiedRemark), unqualifiedBy: String(hit.unqualifiedBy) }
      : r;
  });
}

/** Moves deleted enquiries from the Qualified badge to the Unqualified one. */
export async function withUnqualifiedCounts<T extends { qualified: number; unqualified: number }>(db: any, counts: T): Promise<T> {
  const r: any = await db.prepare(
    `SELECT COUNT(*) AS n FROM "core_lead" WHERE "stage" = 'qualified' AND "enquiryId" IN (SELECT "id" FROM "Enquiry" WHERE "unqualifiedAt" <> '')`,
  ).first();
  const n = Number(r?.n ?? 0) || 0;
  return { ...counts, qualified: counts.qualified - n, unqualified: counts.unqualified + n };
}
