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
import { discardDraft, reviewDraft } from "../../modules/field-reporting/drafts";
import { confirmPromotion, previewPromotion } from "../../modules/field-reporting/promotions";
import { getDraft, listDrafts } from "../../modules/field-reporting/store";
import { customerFieldReports, searchCustomerChoices } from "../../modules/field-reporting/customers";
import { listFieldStaff } from "../../modules/field-visits/store";
import { canAccessFieldRegion, fieldReportScope, type FieldReportScope } from "../../modules/field-reporting/scope";
import type { FieldReportDraft } from "../../modules/field-reporting/types";

export function actorOf(me: any): { id: string; name: string } {
  return {
    id: String(me?.user?.id ?? me?.id ?? ""),
    name: String(me?.user?.name ?? me?.user?.email ?? me?.email ?? ""),
  };
}

export function capabilities(me: any) {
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

export async function requireSales(c: any): Promise<any> {
  const me: any = await requireViewer(c);
  if (!isApproved(me)) throw new AuthError("FORBIDDEN", "approved login required", 403);
  if (me.isAdmin || me.isRoot) return me;
  const scopes = new Set(((me.scopes ?? []) as string[]).map((scope) => String(scope).toLowerCase()));
  if (scopes.has(ScopeKeys.SalesHead) || scopes.has(ScopeKeys.Telecalling) || scopes.has(ScopeKeys.Sales)) return me;
  throw new AuthError("FORBIDDEN", "Sales / Field access required", 403);
}

export async function requireManager(c: any): Promise<any> {
  const me = await requireSales(c);
  if (!isSalesHead(me)) throw new AuthError("FORBIDDEN", "sales-head or root only", 403);
  return me;
}

function requireDraftInScope(draft: FieldReportDraft, scope: FieldReportScope): void {
  if (!canAccessFieldRegion(scope, draft.region)) {
    throw new AuthError("FORBIDDEN", "That report is outside your regions", 403);
  }
}

function summary(draft: any) {
  const { raw, mapping, ...rest } = draft;
  return rest;
}

export function registerFieldReportingRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get("/api/field-reporting/staff", async (c) => {
    try {
      const me = await requireSales(c);
      const scope = await fieldReportScope(me);
      const staff = await listFieldStaff(c.env.DB);
      const rows = (staff as any[]).map((row) => ({ id: row.id, name: row.name, region: row.region }));
      return c.json({ staff: scope.allRegions ? rows : rows.filter((row) => !row.region || canAccessFieldRegion(scope, row.region)) });
    } catch (e) { return fail(c, e); }
  });

  app.get("/api/field-reporting/drafts", async (c) => {
    try {
      const me = await requireSales(c);
      const scope = await fieldReportScope(me);
      const requestedRegion = String(c.req.query("region") ?? "").trim().toUpperCase();
      if (requestedRegion && !canAccessFieldRegion(scope, requestedRegion)) {
        throw new AuthError("FORBIDDEN", "That region is outside your regions", 403);
      }
      const page = await listDrafts(c.env.DB, {
        status: c.req.query("status") || "pending",
        staffId: c.req.query("staffId") || "", sourceId: c.req.query("sourceId") || "",
        q: c.req.query("q") || "", from: c.req.query("from") || "", to: c.req.query("to") || "",
        region: requestedRegion || undefined,
        regions: scope.allRegions ? undefined : (requestedRegion ? undefined : scope.regions),
        page: Number(c.req.query("page") || 1), limit: Number(c.req.query("limit") || 50),
      });
      return c.json({ ...page, drafts: page.rows.map(summary), capabilities: capabilities(me) });
    } catch (e) { return fail(c, e); }
  });

  app.get("/api/field-reporting/drafts/:id", async (c) => {
    try {
      const me = await requireSales(c);
      const scope = await fieldReportScope(me);
      const draft = await getDraft(c.env.DB, c.req.param("id"));
      if (!draft) return c.json({ error: "draft not found" }, 404);
      requireDraftInScope(draft, scope);
      return c.json({ draft, capabilities: capabilities(me) });
    } catch (e) { return fail(c, e); }
  });

  app.patch("/api/field-reporting/drafts/:id", async (c) => {
    try {
      const me = await requireSales(c);
      const scope = await fieldReportScope(me);
      const draft = await getDraft(c.env.DB, c.req.param("id"));
      if (!draft) return c.json({ error: "draft not found" }, 404);
      requireDraftInScope(draft, scope);
      const body = await readBody(c);
      if (typeof body?.region === "string" && body.region.trim() && !canAccessFieldRegion(scope, body.region)) {
        throw new AuthError("FORBIDDEN", "That region is outside your regions", 403);
      }
      const updated = await reviewDraft(c.env.DB, draft, body, actorOf(me));
      notifyLive(c, { type: "field-staff" as any, action: "draft-updated", id: updated.id });
      return c.json({ draft: updated, capabilities: capabilities(me) });
    } catch (e) { return fail(c, e); }
  });

  app.post("/api/field-reporting/drafts/:id/preview", async (c) => {
    try {
      const me = await requireSales(c);
      const scope = await fieldReportScope(me);
      const draft = await getDraft(c.env.DB, c.req.param("id"));
      if (!draft) return c.json({ error: "draft not found" }, 404);
      requireDraftInScope(draft, scope);
      const preview = await previewPromotion(draft, await readBody(c), isSalesHead(me));
      return c.json({ preview, capabilities: capabilities(me) });
    } catch (e) { return fail(c, e); }
  });

  app.post("/api/field-reporting/drafts/:id/confirm", async (c) => {
    try {
      const me = await requireSales(c);
      const scope = await fieldReportScope(me);
      const draft = await getDraft(c.env.DB, c.req.param("id"));
      if (!draft) return c.json({ error: "draft not found" }, 404);
      requireDraftInScope(draft, scope);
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
      const scope = await fieldReportScope(me);
      const draft = await getDraft(c.env.DB, c.req.param("id"));
      if (!draft) return c.json({ error: "draft not found" }, 404);
      requireDraftInScope(draft, scope);
      const body = await readBody(c);
      await discardDraft(c.env.DB, draft, String(body?.reason ?? ""), actorOf(me));
      notifyLive(c, { type: "field-staff" as any, action: "draft-discarded", id: draft.id });
      return c.json({ ok: true });
    } catch (e) { return fail(c, e); }
  });

  app.get("/api/field-reporting/customers/search", async (c) => {
    try {
      const me = await requireSales(c);
      const scope = await fieldReportScope(me);
      const results = await searchCustomerChoices(c.req.query("q") || "");
      return c.json({
        results: scope.allRegions ? results : results.filter((row) => !row.region || canAccessFieldRegion(scope, row.region)),
      });
    } catch (e) { return fail(c, e); }
  });

  app.get("/api/field-reporting/customers/:id/reports", async (c) => {
    try {
      const me = await requireSales(c);
      const scope = await fieldReportScope(me);
      const result = await customerFieldReports(c.req.param("id"));
      if (!result.customer) return c.json({ error: "customer not found" }, 404);
      const drafts = scope.allRegions
        ? result.drafts
        : result.drafts.filter((row) => canAccessFieldRegion(scope, row.region));
      return c.json({ ...result, drafts });
    } catch (e) { return fail(c, e); }
  });
}
