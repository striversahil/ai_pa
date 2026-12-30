// routes/client-link.ts — enquiries + open estimates → Customer Master (2026-12-08, mig 0217).
//
//   GET  /api/client-link/search?q=&region=          account picker (any signed-in viewer)
//   GET  /api/client-link/enquiries/:id               link + latest new-account request
//   PUT  /api/client-link/enquiries/:id               {customerId} | {newAccount:{…}}
//   GET  /api/client-link/requests?status=pending     approvers: team lead (own regions) / sales head / root
//   POST /api/client-link/requests/:id/approve        {customerType?, name?, linkTo?, note?}
//   POST /api/client-link/requests/:id/reject         {note}
//   GET  /api/client-link/estimates/summary           open-estimate mapping counts
//   POST /api/client-link/estimates/remap             re-run the matcher (sales head / root)
import type { Hono } from 'hono';
import { notifyLive, LiveEvent, type Bindings } from '../context';
import { requireViewer } from '../viewer';
import { readBody, writeError } from '../http';
import { campaignAccess } from '../../modules/campaigns/access';
import { zoneForRegion } from '../../modules/customer-push/pure';
import { searchCustomers } from '../../modules/client-link/store';
import { loadRegionCatalog } from '../../modules/sales-regions/region-sync';
import { loadGeoIndex } from '../../modules/sales-regions/geography-store';
import { regionForCustomer } from '../../modules/sales-regions/region-policy';
import { mapOpenEstimates } from '../../modules/client-link/estimates';
import * as svc from '../../modules/client-link/service';
import { listUnitsForCustomer } from '../../modules/master-data/units';
import { canEditMaster } from '../../modules/master-data/editors';

async function viewer(c: any) {
  return requireViewer(c).catch(() => null);
}

async function approver(c: any) {
  const me = await viewer(c);
  const access = await campaignAccess(me);
  return access.canView ? { me, access } : null;
}

const deny = (c: any) => c.json({ error: 'sales head or team lead only' }, 403);
const changed = (c: any, action: string) => notifyLive(c, { type: LiveEvent.MasterData, action: `client-link-${action}` });

export function registerClientLinkRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // Approved user check for the New client popup (agents need only a signed-in
  // session, not a Customer Master dashboard grant).
  app.get('/api/client-link/capabilities', async (c) => {
    const me = await viewer(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    return c.json({ canCreate: canEditMaster(me) });
  });

  app.get('/api/client-link/search', async (c) => {
    if (!(await viewer(c))) return c.json({ error: 'Authentication required' }, 401);
    const hits = await searchCustomers(c.env.DB, String(c.req.query('q') ?? ''), zoneForRegion(c.req.query('region')));
    const [catalog, geo] = await Promise.all([
      loadRegionCatalog(c.env.DB).catch(() => []),
      loadGeoIndex(c.env.DB).catch(() => null),
    ]);
    return c.json({
      hits: hits.map((h) => ({
        ...h,
        region: regionForCustomer({ country: h.country, state: h.state, district: h.district }, catalog, geo ?? undefined),
      })),
    });
  });

  // Lightweight unit vocabulary for the enquiry picker (any signed-in viewer;
  // only label/location, never contacts or overrides).
  app.get('/api/client-link/customers/:id/units', async (c) => {
    if (!(await viewer(c))) return c.json({ error: 'Authentication required' }, 401);
    const units = await listUnitsForCustomer(c.req.param('id'));
    return c.json({
      units: units.map((u) => ({
        id: u.id, name: u.name, district: u.district, state: u.state, region: u.region, zone: u.zone,
      })),
    });
  });

  app.get('/api/client-link/enquiries/:id', async (c) => {
    if (!(await viewer(c))) return c.json({ error: 'Authentication required' }, 401);
    return c.json(await svc.enquiryLinkState(c.env.DB, c.req.param('id')));
  });

  app.put('/api/client-link/enquiries/:id', async (c) => {
    const me = await viewer(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    try {
      const id = c.req.param('id');
      const exists: any = await c.env.DB.prepare('SELECT id FROM Enquiry WHERE id = ? LIMIT 1').bind(id).first();
      if (!exists) return c.json({ error: 'Enquiry not found' }, 404);
      const plan = await svc.planClientLink(c.env.DB, await readBody(c));
      const state = await svc.applyClientLink(c.env.DB, id, plan, me);
      changed(c, 'enquiry');
      return c.json(state);
    } catch (e) { return writeError(c, e, 'client link failed'); }
  });

  app.get('/api/client-link/requests', async (c) => {
    const who = await approver(c);
    if (!who) return deny(c);
    const status = String(c.req.query('status') ?? 'pending');
    return c.json({ requests: await svc.requestsFor(c.env.DB, who.access, status === 'all' ? '' : status), access: who.access });
  });

  app.post('/api/client-link/requests/:id/approve', async (c) => {
    const who = await approver(c);
    if (!who) return deny(c);
    try {
      const request = await svc.approveRequest(c.env.DB, c.req.param('id'), await readBody(c), who.access, who.me);
      changed(c, 'approved');
      return c.json({ request });
    } catch (e) { return writeError(c, e, 'approve failed'); }
  });

  app.post('/api/client-link/requests/:id/reject', async (c) => {
    const who = await approver(c);
    if (!who) return deny(c);
    try {
      const request = await svc.rejectRequest(c.env.DB, c.req.param('id'), await readBody(c), who.access, who.me);
      changed(c, 'rejected');
      return c.json({ request });
    } catch (e) { return writeError(c, e, 'reject failed'); }
  });

  app.get('/api/client-link/estimates/summary', async (c) => {
    if (!(await approver(c))) return deny(c);
    const res: any = await c.env.DB.prepare(
      `SELECT COALESCE(l.matchKind, 'pending') AS kind, COUNT(*) AS n
         FROM Estimate e LEFT JOIN ClientLink l ON l.kind = 'estimate' AND l.refId = e.estimateId
        WHERE e.status IN ('sent','draft') GROUP BY 1`,
    ).all().catch(() => ({ results: [] }));
    return c.json({ byKind: Object.fromEntries(((res?.results ?? []) as any[]).map((r) => [String(r.kind), Number(r.n)])) });
  });

  app.post('/api/client-link/estimates/remap', async (c) => {
    const who = await approver(c);
    if (!who || !who.access.manageAll) return c.json({ error: 'sales head or root only' }, 403);
    try {
      const report = await mapOpenEstimates(c.env.DB, { remap: true });
      changed(c, 'remap');
      return c.json({ report });
    } catch (e) { return writeError(c, e, 'remap failed'); }
  });
}
