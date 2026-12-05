// ─────────────────────────────────────────────────────────────────────────────
// routes/field-reporting.ts — configured form intake + review drafts.
//
// Worker-only. Source configuration is sales-head/root; reading and editing a
// draft follows the same sales/field scope as the Field Visit tab. Confirming
// an EXISTING customer needs master edit authority, creating a NEW customer is
// sales-head/root, and discarding is sales-head/root.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from "hono";
import { isApproved, notifyLive, type Bindings } from "../context";
import { AuthError, ScopeKeys } from "../../modules/auth/types";
import { requireViewer } from "../viewer";
import { readBody, writeError } from "../http";
import { canEditMaster, isSalesHead } from "../../modules/master-data/editors";
import { createDraftFromSubmission, discardDraft, reviewDraft } from "../../modules/field-reporting/drafts";
import { confirmPromotion, previewPromotion } from "../../modules/field-reporting/promotions";
import { getDraft, listDrafts } from "../../modules/field-reporting/store";
import {
  createSource, deactivateSource, fieldReportOptions, listSourcesWithCounts, updateSource,
} from "../../modules/field-reporting/sources";
import { customerFieldReports, searchCustomerChoices } from "../../modules/field-reporting/customers";
import { listFieldStaff } from "../../modules/field-visits/store";

function actorOf(me: any): { id: string; name: string } {
  return {
    id: String(me?.user?.id ?? me?.id ?? ""),
    name: String(me?.user?.name ?? me?.user?.email ?? me?.email ?? ""),
  };
}

function capabilities(me: any) {
  return {
    canEdit: true,
    canConfirm: canEditMaster(me),
    canCreate: isSalesHead(me),
    canManage: isSalesHead(me),
  };
}

function fail(c: any, e: unknown) {
  return writeError(c, e, "request failed", { rethrowUnknown: true });
}

async function requireSales(c: any): Promise<any> {
  const me: any = await requireViewer(c);
  if (!isApproved(me)) throw new AuthError("FORBIDDEN", "approved login required", 403);
  if (me.isAdmin || me.isRoot) return me;
  const scopes = new Set(((me.scopes ?? []) as string[]).map((scope) => String(scope).toLowerCase()));
  if (scopes.has(ScopeKeys.SalesHead) || scopes.has(ScopeKeys.Telecalling) || scopes.has(ScopeKeys.Sales)) return me;
  throw new AuthError("FORBIDDEN", "Sales / Field access required", 403);
}

async function requireManager(c: any): Promise<any> {
  const me = await requireSales(c);
  if (!isSalesHead(me)) throw new AuthError("FORBIDDEN", "sales-head or root only", 403);
  return me;
}

function summary(draft: any) {
  const { raw, mapping, ...rest } = draft;
  return rest;
}

export function registerFieldReportingRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get("/api/field-reporting/options", async (c) => {
    try {
      await requireManager(c);
      return c.json(await fieldReportOptions(c.env.DB));
    } catch (e) { return fail(c, e); }
  });

  app.get("/api/field-reporting/sources", async (c) => {
    try {
      await requireManager(c);
      return c.json({ sources: await listSourcesWithCounts(c.env.DB) });
    } catch (e) { return fail(c, e); }
  });

  app.post("/api/field-reporting/sources", async (c) => {
    try {
      const me = await requireManager(c);
      const source = await createSource(c.env.DB, await readBody(c), actorOf(me));
      notifyLive(c, { type: "integrations" as any, action: "source-created", id: source.id });
      return c.json({ source }, 201);
    } catch (e) { return fail(c, e); }
  });

  app.put("/api/field-reporting/sources/:id", async (c) => {
    try {
      const me = await requireManager(c);
      const source = await updateSource(c.env.DB, c.req.param("id"), await readBody(c), actorOf(me));
      notifyLive(c, { type: "integrations" as any, action: "source-updated", id: source.id });
      return c.json({ source });
    } catch (e) { return fail(c, e); }
  });

  app.delete("/api/field-reporting/sources/:id", async (c) => {
    try {
      const me = await requireManager(c);
      const source = await deactivateSource(c.env.DB, c.req.param("id"), actorOf(me));
      notifyLive(c, { type: "integrations" as any, action: "source-paused", id: source.id });
      return c.json({ source });
    } catch (e) { return fail(c, e); }
  });

  app.get("/api/field-reporting/staff", async (c) => {
    try {
      await requireSales(c);
      const staff = await listFieldStaff(c.env.DB);
      return c.json({ staff: (staff as any[]).map((row) => ({ id: row.id, name: row.name, region: row.region })) });
    } catch (e) { return fail(c, e); }
  });

  app.get("/api/field-reporting/drafts", async (c) => {
    try {
      const me = await requireSales(c);
      const page = await listDrafts(c.env.DB, {
        status: c.req.query("status") || "pending",
        staffId: c.req.query("staffId") || "", sourceId: c.req.query("sourceId") || "",
        q: c.req.query("q") || "", from: c.req.query("from") || "", to: c.req.query("to") || "",
        page: Number(c.req.query("page") || 1), limit: Number(c.req.query("limit") || 50),
      });
      return c.json({ ...page, drafts: page.rows.map(summary), capabilities: capabilities(me) });
    } catch (e) { return fail(c, e); }
  });

  app.get("/api/field-reporting/drafts/:id", async (c) => {
    try {
      const me = await requireSales(c);
      const draft = await getDraft(c.env.DB, c.req.param("id"));
      if (!draft) return c.json({ error: "draft not found" }, 404);
      return c.json({ draft, capabilities: capabilities(me) });
    } catch (e) { return fail(c, e); }
  });

  app.patch("/api/field-reporting/drafts/:id", async (c) => {
    try {
      const me = await requireSales(c);
      const draft = await getDraft(c.env.DB, c.req.param("id"));
      if (!draft) return c.json({ error: "draft not found" }, 404);
      const updated = await reviewDraft(c.env.DB, draft, await readBody(c), actorOf(me));
      notifyLive(c, { type: "field-staff" as any, action: "draft-updated", id: updated.id });
      return c.json({ draft: updated, capabilities: capabilities(me) });
    } catch (e) { return fail(c, e); }
  });

  app.post("/api/field-reporting/drafts/:id/preview", async (c) => {
    try {
      const me = await requireSales(c);
      const draft = await getDraft(c.env.DB, c.req.param("id"));
      if (!draft) return c.json({ error: "draft not found" }, 404);
      const preview = await previewPromotion(draft, await readBody(c), isSalesHead(me));
      return c.json({ preview, capabilities: capabilities(me) });
    } catch (e) { return fail(c, e); }
  });

  app.post("/api/field-reporting/drafts/:id/confirm", async (c) => {
    try {
      const me = await requireSales(c);
      const draft = await getDraft(c.env.DB, c.req.param("id"));
      if (!draft) return c.json({ error: "draft not found" }, 404);
      const result = await confirmPromotion(c.env.DB, draft, await readBody(c), actorOf(me), {
        isManager: isSalesHead(me), canCreate: isSalesHead(me), canConfirm: canEditMaster(me),
      });
      notifyLive(c, { type: "master-data" as any, action: "field-report-confirmed", id: result.customerId });
      notifyLive(c, { type: "field-staff" as any, action: "draft-confirmed", id: result.draft.id });
      return c.json({ ok: true, draft: result.draft, customerId: result.customerId, preview: result.preview });
    } catch (e) { return fail(c, e); }
  });

  app.post("/api/field-reporting/drafts/:id/discard", async (c) => {
    try {
      const me = await requireManager(c);
      const draft = await getDraft(c.env.DB, c.req.param("id"));
      if (!draft) return c.json({ error: "draft not found" }, 404);
      const body = await readBody(c);
      await discardDraft(c.env.DB, draft, String(body?.reason ?? ""), actorOf(me));
      notifyLive(c, { type: "field-staff" as any, action: "draft-discarded", id: draft.id });
      return c.json({ ok: true });
    } catch (e) { return fail(c, e); }
  });

  app.get("/api/field-reporting/customers/search", async (c) => {
    try {
      await requireSales(c);
      return c.json({ results: await searchCustomerChoices(c.req.query("q") || "") });
    } catch (e) { return fail(c, e); }
  });

  app.get("/api/field-reporting/customers/:id/reports", async (c) => {
    try {
      await requireSales(c);
      const result = await customerFieldReports(c.req.param("id"));
      if (!result.customer) return c.json({ error: "customer not found" }, 404);
      return c.json(result);
    } catch (e) { return fail(c, e); }
  });

  // Kept for the ingestion tests/tools: build a draft without a webhook.
  app.post("/api/field-reporting/drafts", async (c) => {
    try {
      const me = await requireManager(c);
      const body = await readBody(c);
      const source = body?.source;
      const submission = body?.submission;
      if (!source || !submission) return c.json({ error: "source and submission required" }, 400);
      const result = await createDraftFromSubmission(c.env.DB, source, submission, new Date().toISOString());
      notifyLive(c, { type: "field-staff" as any, action: "draft-received", id: result.draft.id });
      return c.json({ draft: result.draft, created: result.created }, result.created ? 201 : 200);
    } catch (e) { return fail(c, e); }
  });
}
