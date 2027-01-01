// routes/field-logger-visits.ts — phone visit edits, session visit read and
// visit attachment uploads. Split from field-logger.ts (≤400-line rule).
import type { Hono } from "hono";
import { notifyLive, LiveEvent, type Bindings } from "../context";
import { readBody } from "../http";
import { FieldError, authenticateFieldDevice } from "../../modules/field-logger/pairing";
import { getVisitSession } from "../../modules/field-logger/sessions";
import { updateVisit, visitForPhone } from "../../modules/field-logger/visits";
import { getDraftByExternal } from "../../modules/field-reporting/store";
import {
  VisitAttachmentError, deleteVisitAttachment, listAttachmentsForDraft,
  listAttachmentsForVisit, readAttachmentForPhone, uploadVisitAttachment,
} from "../../modules/field-reporting/attachments";

function fieldError(c: any, e: unknown) {
  if (e instanceof FieldError || e instanceof VisitAttachmentError) {
    return c.json({ error: e.message }, e.status as any);
  }
  return c.json({ error: "Request failed" }, 500);
}

function bearer(c: any): string {
  const header = String(c.req.header("authorization") ?? "");
  const match = /^Bearer (.+)$/i.exec(header.trim());
  return (match?.[1] ?? "").trim();
}

function touchedVisit(c: any, id: string) {
  notifyLive(c, { type: LiveEvent.FieldStaff, action: "visit-updated", id });
  notifyLive(c, { type: LiveEvent.HumanResources });
  notifyLive(c, { type: LiveEvent.Telecalling });
}

function attachmentResponse(out: { bytes: unknown; mime: string; name: string }, download = false) {
  const safeName = String(out.name).replace(/["\\\r\n]/g, "");
  return new Response(out.bytes as any, {
    headers: {
      "content-type": out.mime,
      "content-disposition": `${download ? "attachment" : "inline"}; filename="${safeName}"`,
      "cache-control": "private, max-age=3600",
    },
  });
}

export function registerFieldLoggerVisitRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── Phone: edit a pending visit (during the visit or after check-out) ───
  app.patch("/api/field-logger/visits/:visitId", async (c) => {
    const body: any = (await readBody(c)) ?? {};
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      const draft = await updateVisit(c.env.DB, member, c.req.param("visitId"), body);
      touchedVisit(c, draft.externalSubmissionId);
      return c.json({ draft: visitForPhone(draft) });
    } catch (e) { return fieldError(c, e); }
  });

  app.get("/api/field-logger/visits/:visitId", async (c) => {
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      const visitId = String(c.req.param("visitId") ?? "");
      const draft = await getDraftByExternal(c.env.DB, "field-logger", String(member.id), "visit", visitId);
      if (!draft) return c.json({ error: "Visit not found" }, 404);
      const attachments = await listAttachmentsForDraft(c.env.DB, draft.id);
      return c.json({ visit: visitForPhone(draft), attachments });
    } catch (e) { return fieldError(c, e); }
  });

  // Session-scoped read: the editable visit + attachment metadata.
  app.get("/api/field-logger/visit-sessions/:id/visit", async (c) => {
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      const session = await getVisitSession(c.env.DB, String(c.req.param("id")));
      if (!session || session.memberId !== String(member.id)) {
        return c.json({ error: "Check-in not found" }, 404);
      }
      const draft = session.visitId
        ? await getDraftByExternal(c.env.DB, "field-logger", String(member.id), "visit", session.visitId)
        : null;
      const attachments = draft ? await listAttachmentsForDraft(c.env.DB, draft.id) : [];
      return c.json({ session, visit: draft ? visitForPhone(draft) : null, attachments });
    } catch (e) { return fieldError(c, e); }
  });

  // ── Phone: visit attachments ────────────────────────────────────────────
  app.get("/api/field-logger/visits/:visitId/attachments", async (c) => {
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      const visitId = String(c.req.param("visitId") ?? "");
      return c.json({ attachments: await listAttachmentsForVisit(c.env.DB, String(member.id), visitId) });
    } catch (e) { return fieldError(c, e); }
  });

  app.put("/api/field-logger/visits/:visitId/attachments", async (c) => {
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      const visitId = String(c.req.param("visitId") ?? "");
      const bytes = await c.req.arrayBuffer();
      const attachment = await uploadVisitAttachment(
        c.env.DB, c.env.FIELD_RECEIPTS as any, member, visitId,
        {
          name: String(c.req.header("x-file-name") ?? c.req.query("name") ?? "attachment"),
          mime: String(c.req.header("content-type") ?? ""),
          bytes,
          kind: c.req.header("x-attachment-kind") ?? c.req.query("kind") ?? "",
        },
      );
      touchedVisit(c, visitId);
      return c.json({ attachment }, 201);
    } catch (e) { return fieldError(c, e); }
  });

  app.get("/api/field-logger/visits/:visitId/attachments/:id", async (c) => {
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      const out = await readAttachmentForPhone(
        c.env.DB, c.env.FIELD_RECEIPTS as any, String(member.id),
        String(c.req.param("visitId")), String(c.req.param("id")),
      );
      return attachmentResponse(out, c.req.query("download") === "1");
    } catch (e) { return fieldError(c, e); }
  });

  app.delete("/api/field-logger/visits/:visitId/attachments/:id", async (c) => {
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      const visitId = String(c.req.param("visitId"));
      await deleteVisitAttachment(
        c.env.DB, c.env.FIELD_RECEIPTS as any, member, visitId, String(c.req.param("id")),
      );
      touchedVisit(c, visitId);
      return c.json({ ok: true });
    } catch (e) { return fieldError(c, e); }
  });
}
