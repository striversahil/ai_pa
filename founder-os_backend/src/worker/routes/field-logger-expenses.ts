// routes/field-logger-expenses.ts — Field Logger daily expenses + receipts.
//
// Split from routes/field-logger.ts (≤400-line rule): pairing/visits live
// there, everything expense-shaped lives here. Same gates — console behind
// the session with own-region scoping, phone door behind the `fl_` token.
import type { Hono } from "hono";
import { notifyLive, LiveEvent, type Bindings } from "../context";
import { getViewerMe } from "../viewer";
import { readBody } from "../http";
import { deps } from "../context";
import { campaignAccess, canManageRegion } from "../../modules/campaigns/access";
import {
  FieldError, authenticateFieldDevice, listActiveFieldStaff,
} from "../../modules/field-logger/pairing";
import { employeeDisplayName } from "../../shared/employee-name";
import {
  finalizeExpense, listExpenses, readReceipt, reviewExpense, submitExpense, uploadReceipt,
} from "../../modules/field-logger/expenses";

function fieldError(c: any, e: unknown) {
  if (e instanceof FieldError) return c.json({ error: e.message }, e.status as any);
  return c.json({ error: "Request failed" }, 500);
}

function touched(c: any) {
  notifyLive(c, { type: LiveEvent.HumanResources });
  notifyLive(c, { type: LiveEvent.Telecalling });
}

function bearer(c: any): string {
  const header = String(c.req.header("authorization") ?? "");
  const match = /^Bearer (.+)$/i.exec(header.trim());
  return (match?.[1] ?? "").trim();
}

export function registerFieldLoggerExpenseRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── Phone door: daily expenses ──────────────────────────────────────────
  // One report per staffer per day; a re-submit updates the pending row.
  // Totals are server-computed paise — the phone's total is display-only.
  app.get("/api/field-logger/expenses", async (c) => {
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      const page = await listExpenses({ memberId: String(member.id), limit: 20, page: 1 });
      return c.json(page);
    } catch (e) { return fieldError(c, e); }
  });

  app.post("/api/field-logger/expenses", async (c) => {
    const body: any = (await readBody(c)) ?? {};
    try {
      const { member, posting } = await authenticateFieldDevice(bearer(c));
      const out = await submitExpense(c.env.DB, member, posting, body ?? {});
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(out, out.created ? 201 : 200);
    } catch (e) { return fieldError(c, e); }
  });

  app.put("/api/field-logger/expenses/:id/receipts", async (c) => {
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      const bytes = await c.req.arrayBuffer();
      const out = await uploadReceipt(c.env.FIELD_RECEIPTS as any, String(c.req.param("id")), member, {
        name: String(c.req.header("x-file-name") ?? "receipt"),
        mime: String(c.req.header("content-type") ?? ""),
        bytes,
      }, c.req.header("x-expense-head") ?? c.req.query("head"));
      return c.json(out, 201);
    } catch (e) { return fieldError(c, e); }
  });

  app.post("/api/field-logger/expenses/:id/submit", async (c) => {
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      const expense = await finalizeExpense(c.env.DB, String(c.req.param("id")), member);
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ expense });
    } catch (e) { return fieldError(c, e); }
  });

  app.get("/api/field-logger/receipts/:id", async (c) => {
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      const out = await readReceipt(c.env.FIELD_RECEIPTS as any, String(c.req.param("id")), {
        memberId: String(member.id),
      });
      return new Response(out.bytes as any, {
        headers: {
          "content-type": out.mime,
          "content-disposition": `inline; filename="${String(out.name).replace(/"/g, "")}"`,
          "cache-control": "private, max-age=3600",
        },
      });
    } catch (e) { return fieldError(c, e); }
  });

  // ── Console: review expenses + read receipts ────────────────────────────
  app.get("/api/sales/field/expenses", async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: "Authentication required" }, 401);
    try {
      const access = await campaignAccess(me).catch(() => null);
      if (!access || (!access.manageAll && !access.canView)) {
        return c.json({ error: "sales-head, team-lead or root only" }, 403);
      }
      let region = String(c.req.query("region") ?? "").toUpperCase();
      if (!access.manageAll) {
        if (region && !canManageRegion(access, region)) {
          return c.json({ error: "that region is outside your regions" }, 403);
        }
        if (!region) region = access.regions[0] ?? "";
      }
      const page = await listExpenses({
        memberId: String(c.req.query("staffId") ?? c.req.query("memberId") ?? "") || undefined,
        region: region || undefined,
        status: String(c.req.query("status") ?? "") || undefined,
        from: String(c.req.query("from") ?? "") || undefined,
        to: String(c.req.query("to") ?? "") || undefined,
        page: Number(c.req.query("page") ?? 1),
        limit: Number(c.req.query("limit") ?? 50),
      });
      const staff = await listActiveFieldStaff().catch(() => [] as any[]);
      const names = new Map(staff.map((m: any) => [String(m.id), employeeDisplayName(m)]));
      return c.json({
        ...page,
        rows: page.rows.map((row: any) => ({ ...row, memberName: names.get(String(row.memberId)) || String(row.memberId) })),
      });
    } catch (e) { return fieldError(c, e); }
  });

  app.post("/api/sales/field/expenses/:id/review", async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: "Authentication required" }, 401);
    const body: any = (await readBody(c)) ?? {};
    try {
      const prisma = deps().prisma;
      const row: any = await (prisma as any).fieldExpenseReport
        .findFirst({ where: { id: String(c.req.param("id")) } }).catch(() => null);
      if (!row) return c.json({ error: "Expense not found" }, 404);
      const access = await campaignAccess(me).catch(() => null);
      const region = String(row.region ?? "").toUpperCase();
      if (!access || (!access.manageAll && !canManageRegion(access, region))) {
        return c.json({ error: "that region is outside your regions" }, 403);
      }
      const action = String(body?.action ?? "");
      if (action !== "approve" && action !== "reject") {
        return c.json({ error: "action must be approve or reject" }, 400);
      }
      const actor = {
        id: String((me as any)?.user?.id ?? (me as any)?.id ?? "sales"),
        name: String((me as any)?.user?.name ?? (me as any)?.user?.email ?? "sales"),
      };
      const out = await reviewExpense(String(row.id), action, actor, body?.note);
      touched(c);
      return c.json({ expense: out });
    } catch (e) { return fieldError(c, e); }
  });

  app.get("/api/sales/field/receipts/:id", async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: "Authentication required" }, 401);
    try {
      const access = await campaignAccess(me).catch(() => null);
      if (!access) return c.json({ error: "Authentication required" }, 403);
      const out = await readReceipt(c.env.FIELD_RECEIPTS as any, String(c.req.param("id")), {
        regions: access.manageAll ? undefined : access.regions,
        manageAll: access.manageAll,
      });
      return new Response(out.bytes as any, {
        headers: {
          "content-type": out.mime,
          "content-disposition": `inline; filename="${String(out.name).replace(/"/g, "")}"`,
          "cache-control": "private, max-age=3600",
        },
      });
    } catch (e) { return fieldError(c, e); }
  });
}
