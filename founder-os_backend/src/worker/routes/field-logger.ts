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
import { searchCustomerChoices, listCustomerChoicesForDistrict, listCustomerChoicesForState } from "../../modules/field-reporting/customers";
import { listDrafts } from "../../modules/field-reporting/store";
import { canAccessFieldRegion, fieldReportScope } from "../../modules/field-reporting/scope";
import { listTypeSchemas } from "../../modules/master-data/type-bases";
import { employeeDisplayName } from "../../shared/employee-name";
import {
  FieldError, authenticateFieldDevice, cancelFieldPairingCode, createFieldPairingCode,
  getFieldPosting, listActiveFieldStaff, listFieldDevices, listPendingFieldCodes,
  redeemFieldCode, revokeFieldDevice,
} from "../../modules/field-logger/pairing";
import { submitVisit } from "../../modules/field-logger/visits";
import { loadSalesRegions } from "../../modules/sales-regions/regions";
import { zoneForRegion } from "../../modules/customer-push/pure";
import { routeFor } from "../../modules/campaigns/route";
import { saveFieldLocation, getFieldLocation, listFieldLocations } from "../../modules/field-logger/location";
import { detectFieldLocation, memberRegions, resolveAnyDistrict, resolveStateName } from "../../modules/field-logger/district-detect";
import { buildFieldBootstrap, fieldMePayload, schemaSections } from "../../modules/field-logger/bootstrap";

function fieldError(c: any, e: unknown) {
  if (e instanceof FieldError) return c.json({ error: e.message }, e.status as any);
  return c.json({ error: "Request failed" }, 500);
}

function touched(c: any) {
  notifyLive(c, { type: LiveEvent.HumanResources });
  notifyLive(c, { type: LiveEvent.Telecalling });
}

async function memberFor(prisma: any, memberId: string): Promise<any | null> {
  return (prisma as any).humanResourcesMember.findFirst({ where: { id: memberId } }).catch(() => null);
}

/** A staffer is manageable when any assigned region is in the viewer's regions. */
async function canManageMember(c: any, prisma: any, memberId: string): Promise<boolean> {
  const me = await getViewerMe(c).catch(() => null);
  if (!me) return false;
  const access = await campaignAccess(me).catch(() => null);
  if (!access) return false;
  if (access.manageAll) return true;
  const member = await memberFor(prisma, memberId);
  const regions = memberRegions(member);
  if (regions.length === 0) {
    const posting = await getFieldPosting(memberId);
    if (posting?.region) regions.push(String(posting.region).toUpperCase());
  }
  return regions.some((region) => canManageRegion(access, region));
}

function isSalesViewer(me: any): boolean {
  if (!me) return false;
  if (me.isAdmin || me.isRoot) return true;
  const scopes = new Set(((me.scopes ?? []) as string[]).map((s) => String(s).toLowerCase()));
  const roles = new Set(((me.roles ?? []) as string[]).map((r) => String(r).toLowerCase()));
  return scopes.has("sales-head") || scopes.has("telecalling") || scopes.has("sales")
    || roles.has("sales-head");
}

/** Active field staff visible to this console access (manageAll or own regions). */
async function visibleFieldMembers(access: any): Promise<any[]> {
  const all = await listActiveFieldStaff().catch(() => [] as any[]);
  if (access?.manageAll) return all;
  return all.filter((m) => memberRegions(m).some((r) => canManageRegion(access, r)));
}

function bearer(c: any): string {
  const header = String(c.req.header("authorization") ?? "");
  const match = /^Bearer (.+)$/i.exec(header.trim());
  return (match?.[1] ?? "").trim();
}

export function registerFieldLoggerRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── Console: regional route sequence (legacy compatibility) ─────────────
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

  // ── Console: field-staff region catalog (readable by the Field Staff tab) ─
  app.get("/api/sales/field/regions", async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: "Authentication required" }, 401);
    if (!isSalesViewer(me)) return c.json({ error: "Sales / Field access required" }, 403);
    try {
      const [regions, staff, scope] = await Promise.all([
        loadSalesRegions(deps().prisma as any).catch(() => []),
        listActiveFieldStaff().catch(() => []),
        fieldReportScope(me),
      ]);
      return c.json({
        regions: (regions as any[]).filter((r) => canAccessFieldRegion(scope, String(r.code ?? "").toUpperCase())).map((r) => {
          const code = String(r.code ?? "").toUpperCase();
          const members = (staff as any[])
            .filter((m) => memberRegions(m).includes(code))
            .map((m) => ({ id: String(m.id), name: employeeDisplayName(m), type: "field_staff" }));
          return {
            code, name: String(r.name ?? code), active: r.active !== false,
            districts: Array.isArray(r.districts) ? r.districts : [],
            staff: { teamLeads: [], members },
          };
        }),
      });
    } catch (e) { return fieldError(c, e); }
  });

  // ── Console: latest live locations for visible region staff ──────────────
  app.get("/api/sales/field/locations", async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: "Authentication required" }, 401);
    const access = await campaignAccess(me).catch(() => null);
    if (!access || (!access.manageAll && !access.canView)) return c.json({ error: "sales-head, team-lead or root only" }, 403);
    try {
      const members = await visibleFieldMembers(access);
      const locs = await listFieldLocations(c.env.DB, members.map((m) => String(m.id)));
      const byId = new Map(locs.map((loc) => [loc.memberId, loc]));
      const rows: any[] = [];
      for (const member of members) {
        const loc = byId.get(String(member.id));
        let district = loc?.district ?? "";
        let region = loc?.region ?? "";
        let state = loc?.state ?? "";
        if (loc && !district && Number.isFinite(loc.lat) && Number.isFinite(loc.lon)) {
          const detected = await detectFieldLocation(c.env.DB, loc.lat, loc.lon).catch(() => null);
          if (detected?.ok) { district = detected.district; region = detected.region; state = detected.state; }
        }
        rows.push({
          memberId: String(member.id),
          name: employeeDisplayName(member) || String(member.name ?? member.id),
          region: region || memberRegions(member)[0] || "",
          city: district || "",
          district, state, area: loc?.area ?? "",
          ...(loc ? {
            lat: loc.lat, lon: loc.lon, accuracy: loc.accuracy,
            capturedAt: loc.capturedAt, updatedAt: loc.updatedAt,
          } : {}),
        });
      }
      return c.json({ locations: rows });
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
      return c.json(await fieldMePayload(c.env.DB, member, device, posting));
    } catch (e) { return fieldError(c, e); }
  });

  // Offline bootstrap: profile + posted-city client index + every form schema
  // + active/recent visit sessions, so the app opens and logs with no network.
  app.get("/api/field-logger/bootstrap", async (c) => {
    try {
      const { device, member, posting } = await authenticateFieldDevice(bearer(c));
      return c.json(await buildFieldBootstrap(c.env.DB, member, device, posting));
    } catch (e) { return fieldError(c, e); }
  });

  // The visit form's dynamic fields: the union of the type's authored sections.
  app.get("/api/field-logger/schema", async (c) => {
    try {
      await authenticateFieldDevice(bearer(c));
      const clientType = String(c.req.query("clientType") ?? "").trim();
      if (!clientType) return c.json({ sections: [] });
      const schemas = await listTypeSchemas().catch(() => []);
      return c.json({ sections: schemaSections(schemas as any[], clientType) });
    } catch (e) { return fieldError(c, e); }
  });

  app.post("/api/field-logger/unpair", async (c) => {
    try {
      const { device } = await authenticateFieldDevice(bearer(c));
      await revokeFieldDevice(String(device.id));
      return c.json({ ok: true });
    } catch (e) { return fieldError(c, e); }
  });

  // ── Phone door: live location (auto-detects district + area) ─────────────
  app.post("/api/field-logger/location", async (c) => {
    try {
      const { device, member } = await authenticateFieldDevice(bearer(c));
      const body: any = (await readBody(c)) ?? {};
      const location = await saveFieldLocation(c.env.DB, String(member.id), String(device.id), body, member);
      notifyLive(c, { type: LiveEvent.HumanResources });
      notifyLive(c, { type: LiveEvent.Telecalling });
      return c.json({ ok: true, location });
    } catch (e) { return fieldError(c, e); }
  });

  // ── Phone door: state-scoped clients + visit intake ──────────────────────
  // District is only a display label; the complete state client book is the
  // search/check-in scope, so a wrong border district never hides a client.
  app.get("/api/field-logger/clients", async (c) => {
    try {
      await authenticateFieldDevice(bearer(c));
      const requestedState = String(c.req.query("state") ?? "").trim();
      const requestedDistrict = String(c.req.query("district") ?? "").trim();
      const state = requestedState ? await resolveStateName(c.env.DB, requestedState) : "";
      if (state) {
        const stop = requestedDistrict ? await resolveAnyDistrict(c.env.DB, requestedDistrict, state) : null;
        return c.json({
          state, district: stop?.district ?? "", region: stop?.region ?? "",
          clients: await listCustomerChoicesForState(state),
        });
      }
      // Legacy district caller (older cached phone builds).
      const stop = requestedDistrict ? await resolveAnyDistrict(c.env.DB, requestedDistrict) : null;
      if (!stop) return c.json({ error: requestedState ? "That state is not in the geography map" : "State or district is required" }, 400);
      return c.json({
        district: stop.district, region: stop.region, state: stop.state,
        clients: await listCustomerChoicesForDistrict(stop.district),
      });
    } catch (e) { return fieldError(c, e); }
  });

  app.get("/api/field-logger/customers/search", async (c) => {
    try {
      const { member, posting } = await authenticateFieldDevice(bearer(c));
      const requestedState = String(c.req.query("state") ?? "").trim();
      let state = requestedState ? await resolveStateName(c.env.DB, requestedState) : "";
      if (!state) {
        const loc = await getFieldLocation(c.env.DB, String(member.id));
        state = await resolveStateName(c.env.DB, loc?.state ?? "");
        if (!state && loc?.district) state = (await resolveAnyDistrict(c.env.DB, loc.district))?.state ?? "";
        if (!state && posting?.city) state = (await resolveAnyDistrict(c.env.DB, posting.city))?.state ?? "";
      }
      if (!state) return c.json({ results: [], state: "", error: "State is required" }, 400);
      const results = await searchCustomerChoices(String(c.req.query("q") ?? ""), state, "state");
      return c.json({ results, state });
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
      const out = await submitVisit(c.env.DB, member, posting, body ?? {});
      touched(c);
      return c.json({ draft: out.draft, created: out.created }, out.created ? 201 : 200);
    } catch (e) { return fieldError(c, e); }
  });
}
