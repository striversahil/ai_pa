// routes/field-logger-sessions.ts — Field Logger check-in / check-out routes.
//
// Split from routes/field-logger.ts (≤400-line rule): the visit-session ledger
// lives here. Console reads are region-scoped; phone writes use the `fl_`
// token and idempotent client session ids for offline replay.
import type { Hono } from "hono";
import { notifyLive, LiveEvent, type Bindings } from "../context";
import { getViewerMe } from "../viewer";
import { readBody } from "../http";
import { campaignAccess, canManageRegion } from "../../modules/campaigns/access";
import { FieldError, authenticateFieldDevice, listActiveFieldStaff } from "../../modules/field-logger/pairing";
import { memberRegions } from "../../modules/field-logger/district-detect";
import { employeeDisplayName } from "../../shared/employee-name";
import {
  cancelVisitSession, finishVisitSession, getActiveVisitSession, getVisitSession,
  listVisitSessions, listVisitSessionsForMember, startVisitSession,
} from "../../modules/field-logger/sessions";
import { getDraftByExternal } from "../../modules/field-reporting/store";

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

export function registerFieldLoggerSessionRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── Console: check-in / check-out sessions for visible region staff ──────
  app.get("/api/sales/field/visit-sessions", async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: "Authentication required" }, 401);
    const access = await campaignAccess(me).catch(() => null);
    if (!access || (!access.manageAll && !access.canView)) return c.json({ error: "sales-head, team-lead or root only" }, 403);
    try {
      const all = await listActiveFieldStaff().catch(() => [] as any[]);
      const visible = access.manageAll
        ? all
        : all.filter((m) => memberRegions(m).some((r) => canManageRegion(access, r)));
      const ids = visible.map((m: any) => String(m.id));
      const sessions = await listVisitSessions(c.env.DB, ids, 200);
      const byId = new Map(visible.map((m: any) => [String(m.id), m]));
      return c.json({
        sessions: sessions.map((session) => {
          const member: any = byId.get(session.memberId);
          return {
            ...session,
            memberName: member ? employeeDisplayName(member) : session.memberId,
            memberRegion: String(session.region || memberRegions(member)[0] || ""),
            memberCity: String(session.city || ""),
          };
        }),
      });
    } catch (e) { return fieldError(c, e); }
  });

  // ── Console: one check-in + its linked visit report summary ──────────────
  app.get("/api/sales/field/visit-sessions/:id", async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: "Authentication required" }, 401);
    const access = await campaignAccess(me).catch(() => null);
    if (!access || (!access.manageAll && !access.canView)) return c.json({ error: "sales-head, team-lead or root only" }, 403);
    try {
      const session = await getVisitSession(c.env.DB, String(c.req.param("id")));
      if (!session) return c.json({ error: "Check-in not found" }, 404);
      if (!access.manageAll && !canManageRegion(access, String(session.region ?? "").toUpperCase())) {
        return c.json({ error: "that check-in is outside your regions" }, 403);
      }
      const draft = session.visitId
        ? await getDraftByExternal(c.env.DB, "field-logger", session.memberId, "visit", session.visitId).catch(() => null)
        : null;
      return c.json({
        session,
        draft: draft ? {
          id: draft.id, status: draft.status, day: draft.day,
          matchName: draft.match.masterName, reviewReasons: draft.reviewReasons,
        } : null,
      });
    } catch (e) { return fieldError(c, e); }
  });

  // ── Phone door: check-in → visit → check-out lifecycle ──────────────────
  app.get("/api/field-logger/active-visit", async (c) => {
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      return c.json({ session: await getActiveVisitSession(c.env.DB, String(member.id)) });
    } catch (e) { return fieldError(c, e); }
  });

  app.get("/api/field-logger/visit-sessions", async (c) => {
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      return c.json({ sessions: await listVisitSessionsForMember(c.env.DB, String(member.id), 20) });
    } catch (e) { return fieldError(c, e); }
  });

  app.post("/api/field-logger/checkin", async (c) => {
    const body: any = (await readBody(c)) ?? {};
    try {
      const { device, member, posting } = await authenticateFieldDevice(bearer(c));
      const out = await startVisitSession(c.env.DB, member, device, posting as any, body);
      touched(c);
      return c.json(out, out.created ? 201 : 200);
    } catch (e) { return fieldError(c, e); }
  });

  app.post("/api/field-logger/checkout", async (c) => {
    const body: any = (await readBody(c)) ?? {};
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      const out = await finishVisitSession(c.env.DB, member, body);
      touched(c);
      return c.json(out, out.created ? 201 : 200);
    } catch (e) { return fieldError(c, e); }
  });

  app.post("/api/field-logger/visit-session/cancel", async (c) => {
    const body: any = (await readBody(c)) ?? {};
    try {
      const { member } = await authenticateFieldDevice(bearer(c));
      const out = await cancelVisitSession(c.env.DB, String(member.id), body?.sessionId);
      touched(c);
      return c.json(out);
    } catch (e) { return fieldError(c, e); }
  });
}
