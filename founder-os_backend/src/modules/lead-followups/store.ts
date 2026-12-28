// modules/lead-followups/store.ts — D1 persistence for Quick Capture follow-ups.
// Raw D1 reads/writes on the non-core LeadFollowup table + the EnquiryComment
// mirror row (never core_* writes).
import { safeJsonParse } from '../../shared/json';
import type {
  CaptureLeadRef, LeadFollowup, LeadFollowupAttachment, LeadFollowupSummary,
} from './types';
import { mirrorCommentContent } from './parse';

const s = (v: unknown) => String(v ?? '');

function newId(): string {
  const g = globalThis as any;
  if (g.crypto?.randomUUID) return g.crypto.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

function toAttachment(v: any): LeadFollowupAttachment | null {
  if (!v || typeof v !== 'object') return null;
  const url = s(v.url);
  if (!url) return null;
  const type = v.type === 'image' || v.type === 'video' || v.type === 'pdf' ? v.type : 'pdf';
  return { name: s(v.name) || 'Attachment', type, url };
}

export function parseAttachmentsJson(raw: unknown): LeadFollowupAttachment[] {
  const list = safeJsonParse(String(raw ?? '[]'), []);
  if (!Array.isArray(list)) return [];
  return list.map(toAttachment).filter(Boolean) as LeadFollowupAttachment[];
}

function toFollowup(row: any): LeadFollowup {
  return {
    id: s(row.id), leadId: s(row.leadId), authorId: s(row.authorId), authorName: s(row.authorName),
    text: s(row.text), nextFollowUpAt: s(row.nextFollowUpAt),
    attachments: parseAttachmentsJson(row.attachmentsJson),
    enquiryCommentId: s(row.enquiryCommentId), createdAt: s(row.createdAt),
  };
}

export async function getCaptureLeadRef(db: any, id: string): Promise<CaptureLeadRef | null> {
  if (!db || !id) return null;
  const row: any = await db.prepare(
    `SELECT "id", "leadNo", "stage", "enquiryId" FROM "core_lead" WHERE "id" = ? LIMIT 1`,
  ).bind(id).first().catch(() => null);
  if (!row) return null;
  return { id: s(row.id), leadNo: s(row.leadNo), stage: s(row.stage), enquiryId: s(row.enquiryId) };
}

export async function listFollowups(db: any, leadId: string): Promise<LeadFollowup[]> {
  if (!db || !leadId) return [];
  const res: any = await db.prepare(
    `SELECT * FROM "LeadFollowup" WHERE "leadId" = ? ORDER BY "createdAt" ASC, "id" ASC`,
  ).bind(leadId).all().catch(() => ({ results: [] }));
  return ((res?.results ?? []) as any[]).map(toFollowup);
}

export async function getFollowup(db: any, id: string): Promise<LeadFollowup | null> {
  const row: any = await db.prepare(`SELECT * FROM "LeadFollowup" WHERE "id" = ? LIMIT 1`).bind(id).first().catch(() => null);
  return row ? toFollowup(row) : null;
}

export async function insertFollowup(db: any, row: {
  leadId: string; authorId: string; authorName: string; text: string;
  nextFollowUpAt: string; attachmentsJson: string; createdAt: string;
}): Promise<LeadFollowup> {
  const id = newId();
  await db.prepare(
    `INSERT INTO "LeadFollowup" ("id", "leadId", "authorId", "authorName", "text", "nextFollowUpAt", "attachmentsJson", "enquiryCommentId", "createdAt")
     VALUES (?, ?, ?, ?, ?, ?, ?, '', ?)`,
  ).bind(id, row.leadId, row.authorId, row.authorName, row.text, row.nextFollowUpAt, row.attachmentsJson, row.createdAt).run();
  return (await getFollowup(db, id)) ?? {
    id, leadId: row.leadId, authorId: row.authorId, authorName: row.authorName, text: row.text,
    nextFollowUpAt: row.nextFollowUpAt, attachments: parseAttachmentsJson(row.attachmentsJson),
    enquiryCommentId: '', createdAt: row.createdAt,
  };
}

/** Mirror every unmirrored follow-up for a lead into the enquiry's sales
 *  comment thread (idempotent via LeadFollowup.enquiryCommentId). */
export async function mirrorFollowupsToEnquiry(db: any, leadId: string, enquiryId: string): Promise<string[]> {
  if (!db || !leadId || !enquiryId) return [];
  const res: any = await db.prepare(
    `SELECT * FROM "LeadFollowup" WHERE "leadId" = ? AND ("enquiryCommentId" IS NULL OR "enquiryCommentId" = '') ORDER BY "createdAt" ASC, "id" ASC`,
  ).bind(leadId).all().catch(() => ({ results: [] }));
  const rows = (res?.results ?? []) as any[];
  const created: string[] = [];
  for (const row of rows) {
    const attachments = parseAttachmentsJson(row.attachmentsJson);
    const content = mirrorCommentContent({
      authorName: s(row.authorName), text: s(row.text), attachments,
    });
    const commentId = newId();
    const firstImage = attachments.find((a) => a.type === 'image')?.url ?? null;
    const numericAuthor = Number(s(row.authorId));
    await db.prepare(
      `INSERT INTO "EnquiryComment" ("id", "enquiryId", "agentId", "content", "createdAt", "parentId", "imageUrl", "visibility")
       VALUES (?, ?, ?, ?, ?, NULL, ?, 'sales')`,
    ).bind(
      commentId, enquiryId, Number.isFinite(numericAuthor) ? numericAuthor : 0,
      content, s(row.createdAt) || new Date().toISOString(), firstImage,
    ).run();
    await db.prepare(`UPDATE "LeadFollowup" SET "enquiryCommentId" = ? WHERE "id" = ?`).bind(commentId, s(row.id)).run();
    created.push(commentId);
  }
  return created;
}

/** Per-lead thread summary for Quick Capture list rows. */
export async function listFollowupSummaries(db: any, leadIds: string[]): Promise<Map<string, LeadFollowupSummary>> {
  const out = new Map<string, LeadFollowupSummary>();
  const ids = [...new Set((leadIds ?? []).map((v) => s(v)).filter(Boolean))];
  if (!db || !ids.length) return out;
  for (const id of ids) out.set(id, { followupCount: 0, lastFollowupAt: '', nextFollowUpAt: '' });
  const res: any = await db.prepare(
    `SELECT "leadId", "createdAt", "nextFollowUpAt" FROM "LeadFollowup"
      WHERE "leadId" IN (${ids.map(() => '?').join(',')})
      ORDER BY "createdAt" DESC, "id" DESC`,
  ).bind(...ids).all().catch(() => ({ results: [] }));
  const seenNext = new Set<string>();
  for (const r of ((res?.results ?? []) as any[])) {
    const id = s(r.leadId);
    const cur = out.get(id);
    if (!cur) continue;
    cur.followupCount += 1;
    if (!cur.lastFollowupAt) cur.lastFollowupAt = s(r.createdAt);
    if (!cur.nextFollowUpAt && !seenNext.has(id) && s(r.nextFollowUpAt)) {
      cur.nextFollowUpAt = s(r.nextFollowUpAt);
      seenNext.add(id);
    }
  }
  return out;
}
