// ─────────────────────────────────────────────────────────────────────────────
// routes/leads.ts — lead intake ledger API (Phase 7c/7d).
//
// Worker-only (Express is frozen). Reads are scope-filtered server-side:
//   ALL/DEPARTMENT (root/sales-head) → everything.
//   TEAM (TL1/TL2) → rows in their regions (region-less rows stay head-only).
//   OWN (exec/field) → rows assigned to their own roster id.
// Writes (qualify/drop) go through modules/core/leads.ts ONLY — this file
// never INSERT/UPDATE/DELETEs core_* directly (core-guard rule 3).
// Qualification gate: requireLeadQualifier = root | sales-head |
// team_lead scoped to every region they hold (0..N). Region-less leads are head-only.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { deps, enquirySend, notifyLive, LiveEvent, type Bindings } from '../context';
import { resolveCaller } from '../../modules/core/permissions';
import { getViewerMe } from '../viewer';
import { readBody } from '../http';
import { tlRegions } from '../../automations/telecalling/regions';
import { withUnqualifiedCounts, withUnqualifiedStage } from '../../modules/enquiries/unqualify';
import { canUseCaptureDesk } from '../../modules/lead-followups/access';
import { listFollowupSummaries } from '../../modules/lead-followups/store';
import { mirrorLeadFollowupsToEnquiry } from '../../modules/lead-followups/service';
import { getLeadAttributions } from '../../modules/dm-leads/attribution-store';

function shapeLead(r: any): any {
  return {
    id: String(r.id ?? ''),
    status: String(r.status ?? ''),
    outcome: String(r.outcome ?? ''),
    customerName: String(r.customerName ?? ''),
    clientCompany: String(r.clientCompany ?? ''),
    contactName: String(r.contactName ?? ''),
    contactPhone: String(r.contactPhone ?? ''),
    location: String(r.location ?? ''),
    region: String(r.region ?? ''),
    sourceName: String(r.sourceName ?? ''),
    sourceRaw: String(r.sourceRaw ?? ''),
    productText: String(r.productText ?? ''),
    quotedRateAmount: r.quotedRateAmount ?? null,
    expectedRateAmount: r.expectedRateAmount ?? null,
    disqualifyReason: String(r.disqualifyReason ?? ''),
    reasonDetail: String(r.reasonDetail ?? ''),
    qualifiedBy: String(r.qualifiedBy ?? ''),
    qualifiedAt: String(r.qualifiedAt ?? ''),
    enquiryId: String(r.enquiryId ?? ''),
    estimateId: String(r.estimateId ?? ''),
    estNumber: String(r.estNumber ?? ''),
    occurredAt: String(r.occurredAt ?? ''),
    createdAt: String(r.createdAt ?? ''),
    captureKind: String(r.captureKind ?? ''),
    stage: String((r as any).stage ?? ''),
    leadNo: String((r as any).leadNo ?? ''),
    rawText: String((r as any).rawText ?? ''),
    unqualifiedBy: String((r as any).unqualifiedBy ?? ''),
    followupCount: 0,
    lastFollowupAt: '',
    nextFollowUpAt: '',
  };
}

/** Lead Engine rows only — the legacy sync mirror (stage '') never enters
 *  the capture pipeline or its counts. */
function isCapture(r: any): boolean {
  return String(r?.stage ?? '') !== '';
}

async function rosterRegions(p: any, email: string): Promise<{ id: string; regions: string[]; isTl: boolean } | null> {
  try {
    const em = String(email ?? '').trim().toLowerCase();
    if (!em) return null;
    const rows: any[] = await p.telecaller.findMany({}).catch(() => []);
    const hit = (rows as any[]).find((t) => String(t.email ?? '').trim().toLowerCase() === em && !t.deleted);
    if (!hit) return null;
    const regions: string[] = tlRegions(hit);
    const isTl = String(hit.type ?? '') === 'team_lead'
      || String(hit.tlLevel ?? '') === 'TL1' || String(hit.tlLevel ?? '') === 'TL2';
    return { id: String(hit.id ?? ''), regions, isTl };
  } catch { return null; }
}

export function registerLeadRoutes(app: Hono<{ Bindings: Bindings }>): void {
  const viewer = async (c: any) => {
    const me = await getViewerMe(c);
    if (!me) return { me: null as any, error: c.json({ error: 'Authentication required' }, 401) };
    return { me, error: null as any };
  };

  /** Gate for qualify/drop. Returns {actor} or {error}. */
  const qualifier = async (c: any, me: any) => {
    const { prisma } = deps();
    const p = prisma as any;
    const scopes: string[] = (me?.scopes ?? []).map((s: string) => String(s).toLowerCase());
    const roles: string[] = (me?.roles ?? []).map((s: string) => String(s).toLowerCase());
    const name = String(me?.user?.name ?? me?.user?.email ?? 'manager');
    if (me?.isAdmin || scopes.includes('sales-head') || roles.includes('sales-head')) {
      return { actor: { name, role: 'sales-head', regions: null as string[] | null }, error: null as any };
    }
    const ros = await rosterRegions(p, String(me?.user?.email ?? ''));
    if (ros?.isTl) {
      return { actor: { name, role: 'team-lead', regions: ros.regions }, error: null as any };
    }
    return { actor: null as any, error: c.json({ error: 'team-lead, sales-head or root only' }, 403) };
  };

  /** Scope filter for reads. TEAM = own regions only (region-less stay head-only). */
  const rosterFor = async (p: any, me: any, scope: string) => {
    if (scope === 'TEAM' || scope === 'OWN') return rosterRegions(p, String(me?.user?.email ?? ''));
    return null;
  };

  // Can this login qualify? (UI gate — the PUTs re-check server-side.)
  app.get('/api/leads/me', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    const q = await qualifier(c, v.me);
    return c.json({ canQualify: !q.error, regions: q.actor?.regions ?? null });
  });

  // Unqualified queue (new leads awaiting TL/head triage).
  app.get('/api/leads/unqualified', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const { prisma } = deps();
      const p = prisma as any;
      const caller = await resolveCaller(p, v.me.user?.id ?? null, v.me);
      const ros = await rosterFor(p, v.me, caller.scope);
      const all: any[] = await p.coreLead.findMany({}).catch(() => []);
      const scoped = all.filter((r) => {
        if (String(r.stage ?? '') !== '') return false; // Lead Engine rows live under /capture
        if (String(r.status ?? '') !== 'unqualified' || String(r.outcome ?? '') !== 'open') return false;
        if (caller.scope === 'ALL' || caller.scope === 'DEPARTMENT') return true;
        if (caller.scope === 'TEAM') return !!String(r.region ?? '') && (ros?.regions ?? []).includes(String(r.region));
        const aid = String(ros?.id ?? caller.employeeId ?? '');
        return !!aid && String(r.assignedAgentId ?? '') === aid;
      }).sort((a, b) => String(b.occurredAt ?? '').localeCompare(String(a.occurredAt ?? '')));
      return c.json({ leads: scoped.slice(0, 300).map(shapeLead), scope: caller.scope });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'leads unavailable' }, 500);
    }
  });

  // Losses with rates (price intelligence: quoted per product per source).
  app.get('/api/leads/losses', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const { prisma } = deps();
      const p = prisma as any;
      const caller = await resolveCaller(p, v.me.user?.id ?? null, v.me);
      const ros = await rosterFor(p, v.me, caller.scope);
      const source = String(c.req.query('source') ?? '');
      const from = String(c.req.query('from') ?? '').slice(0, 10);
      const to = String(c.req.query('to') ?? '').slice(0, 10);
      const all: any[] = await p.coreLead.findMany({}).catch(() => []);
      const scoped = all.filter((r) => {
        if (String(r.stage ?? '') !== '') return false; // Lead Engine rows live under /capture
        if (String(r.outcome ?? '') !== 'lost' && String(r.outcome ?? '') !== 'dropped') return false;
        if (source && String(r.sourceName ?? '') !== source) return false;
        const d = String(r.occurredAt ?? '').slice(0, 10);
        if (from && d < from) return false;
        if (to && d > to) return false;
        if (caller.scope === 'ALL' || caller.scope === 'DEPARTMENT') return true;
        if (caller.scope === 'TEAM') return !!String(r.region ?? '') && (ros?.regions ?? []).includes(String(r.region));
        const aid = String(ros?.id ?? caller.employeeId ?? '');
        return !!aid && String(r.assignedAgentId ?? '') === aid;
      }).sort((a, b) => String(b.occurredAt ?? '').localeCompare(String(a.occurredAt ?? '')));
      const total = scoped.reduce((s, r) => s + (Number(r.quotedRateAmount ?? 0) || 0), 0);
      return c.json({ leads: scoped.slice(0, 500).map(shapeLead), count: scoped.length, quotedTotal: total, scope: caller.scope });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'losses unavailable' }, 500);
    }
  });

  app.put('/api/leads/:id/qualify', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const q = await qualifier(c, v.me);
      if (q.error) return q.error;
      const { qualifyLead } = await import('../../modules/core/leads');
      const body = await readBody(c);
      const r = await qualifyLead(c.req.param('id') ?? '', q.actor, String((body as any)?.note ?? ''));
      if (!r.ok) return c.json({ error: r.error ?? 'qualify failed' }, 400);
      notifyLive(c, { type: LiveEvent.Leads });
      return c.json({ ok: true });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'qualify failed' }, 500);
    }
  });

  app.put('/api/leads/:id/drop', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const q = await qualifier(c, v.me);
      if (q.error) return q.error;
      const { dropLead } = await import('../../modules/core/leads');
      const body = await readBody(c);
      const r = await dropLead(c.req.param('id') ?? '', q.actor,
        String((body as any)?.reason ?? 'other'), String((body as any)?.detail ?? ''));
      if (!r.ok) return c.json({ error: r.error ?? 'drop failed' }, 400);
      notifyLive(c, { type: LiveEvent.Leads });
      return c.json({ ok: true });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'drop failed' }, 500);
    }
  });

  // ── Lead Engine capture pipeline (2026-12-15, mig 0238) ─────────────────
  // One shared sales capture desk: every Sales viewer sees the whole Quick
  // Capture pipeline (ap_flow / DM leads are assigned to the Sales Head and
  // have no region, so own/region scoping made them invisible to the sales
  // team). Transitions still re-check the row state server-side.

  /** Shared capture rows for the sales desk; non-sales viewers see none. */
  const captureScoped = (me: any, rows: any[]) => (canUseCaptureDesk(me) ? rows.filter(isCapture) : []);

  const captureActor = (me: any, ros: any) => ({
    name: String(me?.user?.name ?? me?.user?.email ?? 'agent'),
    role: me?.isAdmin ? 'sales-head' : 'agent',
    regions: null as string[] | null,
  });

  // Paged capture list (server search; rawText never listed).
  app.get('/api/leads/capture', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const { deps } = await import('../context');
      const p = (deps() as any).prisma as any;
      const { resolveCaller } = await import('../../modules/core/permissions');
      const { listCaptureLeads } = await import('../../modules/core/leads');
      const caller = await resolveCaller(p, v.me.user?.id ?? null, v.me);
      const db = c.env.DB;
      const stage = String(c.req.query('stage') ?? 'all');
      const q = String(c.req.query('q') ?? '');
      const page = Math.max(1, Number(c.req.query('page') ?? 1) || 1);
      const limit = Math.min(100, Math.max(1, Number(c.req.query('limit') ?? 50) || 50));
      // A deleted enquiry's capture reads Unqualified, so those two stages are
      // filtered after the overlay, not in SQL.
      const overlaid = stage === 'qualified' || stage === 'unqualified';
      const all = await withUnqualifiedStage(db, await listCaptureLeads(db, { stage: overlaid ? 'all' : stage, q, limit: 2000 }));
      const rows = overlaid ? all.filter((r) => r.stage === stage) : all;
      const scoped = captureScoped(v.me, rows);
      const total = scoped.length;
      const totalPages = Math.max(1, Math.ceil(total / limit));
      const pageRows = scoped.slice((page - 1) * limit, page * limit);
      const summaries = await listFollowupSummaries(db, pageRows.map((r) => String(r.id)));
      const attributions = await getLeadAttributions(db, pageRows.map((r) => String(r.id)));
      return c.json({
        leads: pageRows.map((r) => ({
          ...shapeLead(r),
          ...(summaries.get(String(r.id)) ?? {}),
          attribution: attributions.get(String(r.id)) ?? null,
        })),
        total, page, limit, totalPages, scope: caller.scope,
      });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'leads unavailable' }, 500);
    }
  });

  // Per-stage counts for the Quick Capture tab badges.
  app.get('/api/leads/capture/counts', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const { captureCounts } = await import('../../modules/core/leads');
      return c.json(await withUnqualifiedCounts(c.env.DB, await captureCounts(c.env.DB)));
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'counts unavailable' }, 500);
    }
  });

  // The capture lead (id + raw text) behind one enquiry — powers the closed
  // raw-text disclosure in Management Review.
  app.get('/api/leads/capture/by-enquiry/:enquiryId', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const { captureLeadForEnquiry } = await import('../../modules/core/leads');
      const r = await captureLeadForEnquiry(c.env.DB, c.req.param('enquiryId') ?? '');
      if (!r) return c.json({ lead: null });
      return c.json({ lead: { id: String(r.id ?? ''), leadNo: String((r as any).leadNo ?? ''), stage: String((r as any).stage ?? ''), rawText: String((r as any).rawText ?? '') } });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'lead unavailable' }, 500);
    }
  });

  // Manual entry → stage 'new'.
  app.post('/api/leads/capture', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const { deps } = await import('../context');
      const p = (deps() as any).prisma as any;
      const { resolveCaller } = await import('../../modules/core/permissions');
      const { createCaptureLead } = await import('../../modules/core/leads');
      const caller = await resolveCaller(p, v.me.user?.id ?? null, v.me);
      const ros = await rosterFor(p, v.me, caller.scope);
      const aid = String(ros?.id ?? caller.employeeId ?? '');
      const body = await readBody(c);
      const r = await createCaptureLead(c.env.DB, { ...(body as any), assignedAgentId: (body as any)?.assignedAgentId || aid }, captureActor(v.me, ros));
      if (!r.ok) return c.json({ error: r.error ?? 'capture failed' }, 400);
      notifyLive(c, { type: LiveEvent.Leads });
      return c.json({ ok: true, id: r.id }, 201);
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'capture failed' }, 500);
    }
  });

  // Edit a New lead (qualified/unqualified are read-only here).
  app.patch('/api/leads/capture/:id', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const { updateCaptureLead } = await import('../../modules/core/leads');
      const body = await readBody(c);
      const r = await updateCaptureLead(c.env.DB, c.req.param('id') ?? '', (body ?? {}) as any);
      if (!r.ok) return c.json({ error: r.error ?? 'update failed' }, 400);
      notifyLive(c, { type: LiveEvent.Leads });
      return c.json({ ok: true });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'update failed' }, 500);
    }
  });

  // New → Unqualified (mandatory remark, terminal).
  app.post('/api/leads/capture/:id/unqualify', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const { deps } = await import('../context');
      const p = (deps() as any).prisma as any;
      const { resolveCaller } = await import('../../modules/core/permissions');
      const { unqualifyCaptureLead } = await import('../../modules/core/leads');
      const caller = await resolveCaller(p, v.me.user?.id ?? null, v.me);
      const ros = await rosterFor(p, v.me, caller.scope);
      const body = await readBody(c);
      const r = await unqualifyCaptureLead(c.env.DB, c.req.param('id') ?? '', String((body as any)?.remark ?? ''), captureActor(v.me, ros));
      if (!r.ok) return c.json({ error: r.error ?? 'unqualify failed' }, 400);
      notifyLive(c, { type: LiveEvent.Leads });
      return c.json({ ok: true });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'unqualify failed' }, 500);
    }
  });

  // New → Qualified by linking an existing enquiry.
  app.post('/api/leads/capture/:id/link', async (c) => {
    const v = await viewer(c);
    if (v.error) return v.error;
    try {
      const { deps } = await import('../context');
      const p = (deps() as any).prisma as any;
      const { resolveCaller } = await import('../../modules/core/permissions');
      const { linkCaptureLead } = await import('../../modules/core/leads');
      const caller = await resolveCaller(p, v.me.user?.id ?? null, v.me);
      const ros = await rosterFor(p, v.me, caller.scope);
      const body = await readBody(c);
      const leadId = c.req.param('id') ?? '';
      const enquiryId = String((body as any)?.enquiryId ?? '');
      const r = await linkCaptureLead(c.env.DB, leadId, enquiryId, captureActor(v.me, ros));
      if (!r.ok) return c.json({ error: r.error ?? 'link failed' }, 400);
      const mirrored = await mirrorLeadFollowupsToEnquiry(c.env.DB, leadId, enquiryId);
      notifyLive(c, { type: LiveEvent.Leads });
      if (mirrored.length) {
        enquirySend(c, { live: { type: LiveEvent.Enquiries, extra: { action: 'comment', enquiryId, id: mirrored[0] } } });
      }
      return c.json({ ok: true, mirrored: mirrored.length });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'link failed' }, 500);
    }
  });
}
