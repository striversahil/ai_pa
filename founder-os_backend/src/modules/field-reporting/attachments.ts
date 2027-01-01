// attachments.ts — visit photos / visiting cards / files in private R2.
//
// Reuses the existing FIELD_RECEIPTS binding under `visit-files/` (no new
// binding). D1 holds metadata only; bytes stay private and are served through
// authenticated, ownership/region-checked routes. Attachments are removable
// only while the visit draft is still pending review.
import { getDraft, getDraftByExternal } from "./store";
import { canAccessFieldRegion, type FieldReportScope } from "./scope";
import type { FieldReportDraft, FieldVisitAttachment } from "./types";

export type Db = any;

export class VisitAttachmentError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "VisitAttachmentError";
    this.status = status;
  }
}

const ATTACHMENT_MIMES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_PER_VISIT = 10;
const KINDS = new Set(["photo", "card", "file"]);

export function attachmentJson(row: any): FieldVisitAttachment {
  return {
    id: String(row?.id ?? ""),
    draftId: String(row?.draftId ?? ""),
    sessionId: String(row?.sessionId ?? ""),
    memberId: String(row?.memberId ?? ""),
    visitId: String(row?.visitId ?? ""),
    name: String(row?.name ?? ""),
    mime: String(row?.mime ?? ""),
    bytes: Number(row?.bytes ?? 0),
    kind: String(row?.kind ?? "file"),
    createdAt: String(row?.createdAt ?? ""),
  };
}

export async function listAttachmentsForDraft(db: Db, draftId: string, sessionId = ""): Promise<FieldVisitAttachment[]> {
  if (!draftId && !sessionId) return [];
  const res: any = draftId
    ? await db.prepare(
      `SELECT * FROM "FieldVisitAttachment" WHERE "draftId" = ? ORDER BY "createdAt" ASC, "id" ASC`,
    ).bind(draftId).all().catch(() => ({ results: [] }))
    : await db.prepare(
      `SELECT * FROM "FieldVisitAttachment" WHERE "sessionId" = ? ORDER BY "createdAt" ASC, "id" ASC`,
    ).bind(sessionId).all().catch(() => ({ results: [] }));
  return ((res?.results ?? []) as any[]).map(attachmentJson);
}

export async function listAttachmentsForVisit(db: Db, memberId: string, visitId: string): Promise<FieldVisitAttachment[]> {
  const res: any = await db.prepare(
    `SELECT * FROM "FieldVisitAttachment"
      WHERE "memberId" = ? AND "visitId" = ? ORDER BY "createdAt" ASC, "id" ASC`,
  ).bind(String(memberId), String(visitId)).all().catch(() => ({ results: [] }));
  return ((res?.results ?? []) as any[]).map(attachmentJson);
}

function attachmentKey(memberId: string, visitId: string, ext: string): string {
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, "0")).join("");
  const period = new Date().toISOString().slice(0, 7);
  const safe = String(memberId).replace(/[^A-Za-z0-9_-]/g, "_");
  const safeVisit = String(visitId).replace(/[^A-Za-z0-9_-]/g, "_");
  return `visit-files/${period}/${safe}/${safeVisit}-${rand}.${ext}`;
}

function editable(draft: FieldReportDraft): boolean {
  return draft.status === "draft" || draft.status === "needs_review";
}

function sessionIdOf(draft: FieldReportDraft): string {
  return String(draft.extra.find((row) => row.key === "visitSessionId")?.value ?? "");
}

export async function uploadVisitAttachment(
  db: Db,
  r2: { put(k: string, v: ArrayBuffer, o?: unknown): Promise<unknown> } | undefined | null,
  member: any,
  visitId: string,
  file: { name: string; mime: string; bytes: ArrayBuffer; kind?: unknown },
): Promise<FieldVisitAttachment> {
  if (!r2) throw new VisitAttachmentError("Visit file storage is not configured", 501);
  const draft = await getDraftByExternal(db, "field-logger", String(member.id), "visit", String(visitId));
  if (!draft) throw new VisitAttachmentError("File the visit before adding attachments", 404);
  if (draft.instanceKey !== String(member.id)) throw new VisitAttachmentError("Not your visit", 403);
  if (!editable(draft)) {
    throw new VisitAttachmentError(`This visit is already ${draft.status} — attachments are locked`, 409);
  }
  const mime = String(file.mime ?? "").split(";")[0].trim().toLowerCase();
  const ext = ATTACHMENT_MIMES[mime];
  if (!ext) throw new VisitAttachmentError("Attachments must be PDF, JPEG, PNG, WebP or HEIC", 400);
  if (!file.bytes || file.bytes.byteLength === 0) throw new VisitAttachmentError("Empty file", 400);
  if (file.bytes.byteLength > MAX_BYTES) throw new VisitAttachmentError("File is larger than 20 MB", 413);
  const count: any = await db.prepare(
    `SELECT COUNT(*) AS n FROM "FieldVisitAttachment" WHERE "draftId" = ?`,
  ).bind(draft.id).first().catch(() => null);
  if (Number(count?.n ?? 0) >= MAX_PER_VISIT) {
    throw new VisitAttachmentError(`A visit can have at most ${MAX_PER_VISIT} attachments`, 400);
  }
  const rawKind = String(file.kind ?? "").trim().toLowerCase();
  const kind = KINDS.has(rawKind) ? rawKind : (mime.startsWith("image/") ? "photo" : "file");
  const key = attachmentKey(String(member.id), String(visitId), ext);
  await r2.put(key, file.bytes, {
    httpMetadata: { contentType: mime },
    customMetadata: { visitId: String(visitId), memberId: String(member.id), draftId: draft.id, kind },
  });
  const now = new Date().toISOString();
  const row = {
    id: crypto.randomUUID(),
    draftId: draft.id,
    sessionId: sessionIdOf(draft),
    memberId: String(member.id),
    visitId: String(visitId),
    name: String(file.name ?? "attachment").slice(0, 200),
    mime,
    bytes: file.bytes.byteLength,
    r2Key: key,
    kind,
    createdAt: now,
  };
  await db.prepare(
    `INSERT INTO "FieldVisitAttachment"
       ("id","draftId","sessionId","memberId","visitId","name","mime","bytes","r2Key","kind","createdAt")
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
  ).bind(
    row.id, row.draftId, row.sessionId, row.memberId, row.visitId,
    row.name, row.mime, row.bytes, row.r2Key, row.kind, row.createdAt,
  ).run();
  return attachmentJson(row);
}

export async function deleteVisitAttachment(
  db: Db,
  r2: { delete(k: string): Promise<unknown> } | undefined | null,
  member: any,
  visitId: string,
  attachmentId: string,
): Promise<void> {
  const draft = await getDraftByExternal(db, "field-logger", String(member.id), "visit", String(visitId));
  if (!draft) throw new VisitAttachmentError("Visit not found", 404);
  if (!editable(draft)) {
    throw new VisitAttachmentError(`This visit is already ${draft.status} — attachments are locked`, 409);
  }
  const row: any = await db.prepare(
    `SELECT * FROM "FieldVisitAttachment"
      WHERE "id" = ? AND "memberId" = ? AND "visitId" = ? LIMIT 1`,
  ).bind(String(attachmentId), String(member.id), String(visitId)).first().catch(() => null);
  if (!row) throw new VisitAttachmentError("Attachment not found", 404);
  await db.prepare(`DELETE FROM "FieldVisitAttachment" WHERE "id" = ?`).bind(String(attachmentId)).run();
  await r2?.delete(String(row.r2Key)).catch(() => undefined);
}

async function r2Bytes(
  r2: { get(k: string): Promise<{ body: unknown; httpMetadata?: { contentType?: string } } | null> } | undefined | null,
  row: any,
) {
  if (!r2) throw new VisitAttachmentError("Visit file storage is not configured", 501);
  const obj: any = await r2.get(String(row.r2Key));
  if (!obj) throw new VisitAttachmentError("Attachment bytes are gone", 410);
  return {
    bytes: obj.body,
    mime: obj.httpMetadata?.contentType || String(row.mime || "application/octet-stream"),
    name: String(row.name || "attachment"),
  };
}

export async function readAttachmentForPhone(
  db: Db,
  r2: any,
  memberId: string,
  visitId: string,
  attachmentId: string,
) {
  const row: any = await db.prepare(
    `SELECT * FROM "FieldVisitAttachment"
      WHERE "id" = ? AND "memberId" = ? AND "visitId" = ? LIMIT 1`,
  ).bind(String(attachmentId), String(memberId), String(visitId)).first().catch(() => null);
  if (!row) throw new VisitAttachmentError("Attachment not found", 404);
  return r2Bytes(r2, row);
}

/** CRM read: region-scoped against the linked report. Confirmed reports keep
 *  their attachments readable as customer history. */
export async function readAttachmentForConsole(
  db: Db,
  r2: any,
  attachmentId: string,
  scope: FieldReportScope,
  draftId?: string,
) {
  const row: any = await db.prepare(
    `SELECT * FROM "FieldVisitAttachment" WHERE "id" = ? LIMIT 1`,
  ).bind(String(attachmentId)).first().catch(() => null);
  if (!row) throw new VisitAttachmentError("Attachment not found", 404);
  if (draftId && String(row.draftId) !== String(draftId)) {
    throw new VisitAttachmentError("Attachment not found", 404);
  }
  let draft = row.draftId ? await getDraft(db, String(row.draftId)).catch(() => null) : null;
  if (!draft && row.visitId && row.memberId) {
    draft = await getDraftByExternal(db, "field-logger", String(row.memberId), "visit", String(row.visitId)).catch(() => null);
  }
  if (draft && !canAccessFieldRegion(scope, draft.region)) {
    throw new VisitAttachmentError("That report is outside your regions", 403);
  }
  return r2Bytes(r2, row);
}

export async function listAttachmentsForConsole(
  db: Db, draftId: string, scope: FieldReportScope,
): Promise<FieldVisitAttachment[]> {
  const draft = await getDraft(db, draftId);
  if (!draft) throw new VisitAttachmentError("Report not found", 404);
  if (!canAccessFieldRegion(scope, draft.region)) {
    throw new VisitAttachmentError("That report is outside your regions", 403);
  }
  return listAttachmentsForDraft(db, draft.id);
}
