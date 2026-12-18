// routes/field-logger.ts — Field Logger pairing console + phone door.
//
// Console (`/api/sales/field/*`, session-gated): a sales head manages every
// region; a team lead manages the regions their roster row covers
// (campaigns/access, same as Manual push). The phone door
// (`/api/field-logger/*`) is AUTH_EXEMPT token auth — same split as the
// attendance scanner (HR console vs `/api/attendance/*`).
import type { Hono } from "hono";
import { notifyLive, LiveEvent, type Bindings } from "../context";
import { getViewerMe } from "../viewer";
import { readBody } from "../http";
import { deps } from "../context";
import { campaignAccess, canManageRegion } from "../../modules/campaigns/access";
import { parseRegionList } from "../../modules/org/types";
import { searchCustomerChoices } from "../../modules/field-reporting/customers";
import { listDrafts } from "../../modules/field-reporting/store";
import { getAllowedTypeBases, listTypeSchemas } from "../../modules/master-data/type-bases";
import { sectionsForTypes } from "../../modules/master-data/customer-schema";
import {
  FieldError, authenticateFieldDevice, cancelFieldPairingCode, createFieldPairingCode,
  getFieldPosting, listFieldDevices, listFieldPostings, listPendingFieldCodes,
  redeemFieldCode, revokeFieldDevice, setFieldPosting,
} from "../../modules/field-logger/pairing";
import { submitVisit } from "../../modules/field-logger/visits";
import {
  listExpenses, readReceipt, reviewExpense, submitExpense, uploadReceipt,
} from "../../modules/field-logger/expenses";
import { loadSalesRegions } from "../../modules/sales-regions/regions";
import { zoneForRegion } from "../../modules/customer-push/pure";
import { routeFor } from "../../modules/campaigns/route";

function fieldError(c: any, e: unknown) {
  if (e instanceof FieldError) return c.json({ error: e.message }, e.status as any);
  return c.json({ error: "Request failed" }, 500);
}

function touched(c: any) {
  notifyLive(c, { type: LiveEvent.HumanResources });
  notifyLive(c, { type: LiveEvent.Telecalling });
}

/** The region that owns this staffer: posting wins, else their first seat region. */
async function ownerRegion(prisma: any, memberId: string): Promise<string> {
  const posting = await getFieldPosting(memberId);
  if (posting?.region) return String(posting.region).toUpperCase();
  const member: any = await prisma.humanResourcesMember.findFirst({ where: { id: memberId } }).catch(() => null);
  const [first] = parseRegionList((member as any)?.salesRegions);
  return String(first ?? "").toUpperCase();
}

async function canManageMember(c: any, prisma: any, memberId: string): Promise<boolean> {
  const me = await getViewerMe(c).catch(() => null);
  if (!me) return false;
  const access = await campaignAccess(me).catch(() => null);
  if (!access) return false;
  if (access.manageAll) return true;
  const region = await ownerRegion(prisma, memberId);
  return !!region && canManageRegion(access, region);
}

function bearer(c: any): string {
  const header = String(c.req.header("authorization") ?? "");
  const match = /^Bearer (.+)$/i.exec(header.trim());
  return (match?.[1] ?? "").trim();
}

export function registerFieldLoggerRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── Console: the regional route (city picker source) ────────────────────
  app.get("/api/sales/field/route", async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: "Authentication required" }, 401);
    const region = String(c.req.query("region") ?? "").toUpperCase();
    const access = await campaignAccess(me).catch(() => null);
    if (!access || (!access.manageAll && !canManageRegion(access, region))) {
      return c.json({ error: "that region is outside your regions" }, 403);
    }
    try {
      const regions = await loadSalesRegions(deps().prisma as any).catch(() => []);
      const hit = (regions as any[]).find((r) => String(r.code ?? "").toUpperCase() === region && r.active !== false);
      if (!hit) return c.json({ error: "unknown region" }, 404);
      const zone = zoneForRegion(region);
      const districts = Array.isArray(hit.districts) && hit.districts.length ? hit.districts : routeFor(zone);
      return c.json({ region, zone, districts });
    } catch (e) { return fieldError(c, e); }
  });

  // ── Console: postings (region + city) ───────────────────────────────────
  app.get("/api/sales/field/postings", async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: "Authentication required" }, 401);
    const access = await campaignAccess(me).catch(() => null);
    if (!access || (!access.manageAll && !access.canView)) return c.json({ error: "sales-head, team-lead or root only" }, 403);
    const prisma = deps().prisma;
    const all = await listFieldPostings().catch(() => []);
    const rows = access.manageAll ? all : all.filter((r: any) => canManageRegion(access, String(r.region ?? "").toUpperCase()));
    return c.json({ postings: rows });
  });

  app.put("/api/sales/field/postings", async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: "Authentication required" }, 401);
    const body: any = (await readBody(c)) ?? {};
    const prisma = deps().prisma;
    try {
      const memberId = String(body?.memberId ?? "");
      if (!memberId) throw new FieldError("memberId is required");
      if (!(await canManageMember(c, prisma, memberId))) {
        return c.json({ error: "that staffer is outside your regions" }, 403);
      }
      const actor = String((me as any)?.user?.name ?? (me as any)?.user?.email ?? "sales");
      const out = await setFieldPosting(memberId, body?.region, body?.city, actor);
      touched(c);
      return c.json(out);
    } catch (e) { return fieldError(c, e); }
  });

  // ── Console: pairing codes ──────────────────────────────────────────────
  app.get("/api/sales/field/pairing-codes", async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: "Authentication required" }, 401);
    const prisma = deps().prisma;
    const access = await campaignAccess(me).catch(() => null);
    if (!access || (!access.manageAll && !access.canView)) return c.json({ error: "sales-head, team-lead or root only" }, 403);
    const codes = await listPendingFieldCodes().catch(() => []);
    if (access.manageAll) return c.json({ codes });
    const keep: any[] = [];
    for (const row of codes) {
      if (await canManageMember(c, prisma, String(row.memberId))) keep.push(row);
    }
    return c.json({ codes: keep });
  });

  app.post("/api/sales/field/pairing-codes", async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: "Authentication required" }, 401);
    const body: any = (await readBody(c)) ?? {};
    const prisma = deps().prisma;
    try {
      const memberId = String(body?.memberId ?? "");
      if (!memberId) throw new FieldError("memberId is required");
      if (!(await canManageMember(c, prisma, memberId))) {
        return c.json({ error: "that staffer is outside your regions" }, 403);
      }
      const actor = String((me as any)?.user?.name ?? (me as any)?.user?.email ?? "sales");
      const out = await createFieldPairingCode(memberId, actor);
      touched(c);
      return c.json(out);
    } catch (e) { return fieldError(c, e); }
  });

  app.delete("/api/sales/field/pairing-codes/:id", async (c) => {
    if (!(await getViewerMe(c).catch(() => null))) return c.json({ error: "Authentication required" }, 401);
    try {
      const out = await cancelFieldPairingCode(String(c.req.param("id")));
      touched(c);
      return c.json(out);
    } catch (e) { return fieldError(c, e); }
  });

  // ── Console: paired phones ──────────────────────────────────────────────
  app.get("/api/sales/field/devices", async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: "Authentication required" }, 401);
    const prisma = deps().prisma;
    const access = await campaignAccess(me).catch(() => null);
    if (!access || (!access.manageAll && !access.canView)) return c.json({ error: "sales-head, team-lead or root only" }, 403);
    const devices = await listFieldDevices().catch(() => []);
    if (access.manageAll) return c.json({ devices });
    const keep: any[] = [];
    for (const row of devices) {
      if (await canManageMember(c, prisma, String(row.memberId))) keep.push(row);
    }
    return c.json({ devices: keep });
  });

  app.delete("/api/sales/field/devices/:id", async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: "Authentication required" }, 401);
    const prisma = deps().prisma;
    try {
      const row: any = await (prisma as any).fieldDevice
        .findFirst({ where: { id: String(c.req.param("id")) } }).catch(() => null);
      if (!row) throw new FieldError("Device not found", 404);
      if (!(await canManageMember(c, prisma, String(row.memberId)))) {
        return c.json({ error: "that staffer is outside your regions" }, 403);
      }
      const out = await revokeFieldDevice(String(row.id));
      touched(c);
      return c.json(out);
    } catch (e) { return fieldError(c, e); }
  });

  // ── Phone door (AUTH_EXEMPT — the Bearer token is the credential) ───────
  app.post("/api/field-logger/pair", async (c) => {
    const body: any = (await readBody(c)) ?? {};
    try {
      const out = await redeemFieldCode(body?.code, { label: body?.label, platform: body?.platform });
      return c.json(out);
    } catch (e) { return fieldError(c, e); }
  });

  app.get("/api/field-logger/me", async (c) => {
    try {
      const { device, member, posting } = await authenticateFieldDevice(bearer(c));
      const bases = await getAllowedTypeBases().catch(() => []);
      return c.json({
        device: { id: String(device.id), label: device.label ?? null },
        member: { id: String(member.id), name: member.name ?? "" },
        posting,
        clientTypes: (bases as Array<{ base: string }>).map((b) => String(b.base)),
        today: new Date().toISOString().slice(0, 10),
      });
    } catch (e) { return fieldError(c, e); }
  });

  // The visit form's dynamic fields: the union of the type's authored sections.
  app.get("/api/field-logger/schema", async (c) => {
    try {
      await authenticateFieldDevice(bearer(c));
      const clientType = String(c.req.query("clientType") ?? "").trim();
      if (!clientType) return c.json({ sections: [] });
      const schemas = await listTypeSchemas().catch(() => []);
      const sections = sectionsForTypes(schemas, [clientType]).map((s) => ({
        key: s.key, title: s.title,
        fields: (s.fields ?? []).map((f) => ({
          key: f.key, label: f.label || f.key, type: f.type,
          options: Array.isArray((f as any).options) ? (f as any).options : [],
          required: !!f.required,
        })),
      }));
      return c.json({ sections });
    } catch (e) { return fieldError(c, e); }
  });

  app.post("/api/field-logger/unpair", async (c) => {
    try {
      const { device } = await authenticateFieldDevice(bearer(c));
      await revokeFieldDevice(String(device.id));
      return c.json({ ok: true });
    } catch (e) { return fieldError(c, e); }
  });

  // ── Phone door: visit intake (same FieldReportDraft pipeline as forms) ──
  // Region/city always come from the posting, never the phone. The visit
  // carries its own UUID so a retried submit cannot double-record.
  app.get("/api/field-logger/customers/search", async (c) => {
    try {
      const { posting } = await authenticateFieldDevice(bearer(c));
      const results = await searchCustomerChoices(
        String(c.req.query("q") ?? ""), String(posting?.city ?? ""),
      );
      return c.json({ results });
    } catch (e) { return fieldError(c, e); }
  });

  app.get("/api/field-logger/visits", async (c) => {
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      const { rows } = await listDrafts(c.env.DB, {
        staffId: String(member.id), limit: 20, page: 1,
      } as any);
      return c.json({ visits: rows });
    } catch (e) { return fieldError(c, e); }
  });

  app.post("/api/field-logger/visits", async (c) => {
    const body: any = (await readBody(c)) ?? {};
    try {
      const { member, posting } = await authenticateFieldDevice(bearer(c));
      if (!posting) return c.json({ error: "You are not posted to a city yet" }, 403);
      const out = await submitVisit(c.env.DB, member, posting, body ?? {});
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ draft: out.draft, created: out.created }, out.created ? 201 : 200);
    } catch (e) { return fieldError(c, e); }
  });
}
