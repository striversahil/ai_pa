// ─────────────────────────────────────────────────────────────────────────────
// routes/sales-organizations.ts — the Sales business-unit (BU) catalog.
//
// A BU is a local legal entity / brand: picked when an enquiry is logged, it
// owns its own quotation template (routes/core-quotes-admin.ts, per-BU) and
// segments the Quotes board, the Analyzer and both dispatch surfaces.
//
//   GET   /api/sales/organizations          any login (the enquiry form reads it)
//   POST  /api/sales/organizations          sales-head / root
//   PATCH /api/sales/organizations/:code    sales-head / root
//
// A BU's `code` is the key the segmented rows ALREADY store
// (`Enquiry.organizationId` / `core_quote.org` / `CrmSalesOrder.org`); migration
// 0244 seeded the two codes the data carried, so no row was re-keyed.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { notifyLive, LiveEvent, type Bindings } from '../context';
import { getViewerMe } from '../viewer';
import { readBody, writeError } from '../http';
import { requireSalesManager } from './sales-access';
import { actorLabel } from './hr-route-shared';
import { createOrganization, organizations, updateOrganization } from '../../modules/sales-organizations/admin';
import { QUOTE_LIVE_EVENT } from '../../modules/core-quote/scopes';

/** A catalog write reaches the enquiry form (telecalling) and every quote view. */
function announce(c: any): void {
  notifyLive(c, { type: QUOTE_LIVE_EVENT, action: 'organization' });
  notifyLive(c, { type: LiveEvent.Telecalling });
}

export function registerSalesOrganizationRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/sales/organizations', async (c) => {
    const me = await getViewerMe(c).catch(() => null);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    try { return c.json({ organizations: await organizations() }); }
    catch (e) { return writeError(c, e, 'business units failed'); }
  });

  app.post('/api/sales/organizations', async (c) => {
    if (!(await requireSalesManager(c))) return c.json({ error: 'sales-head or root only' }, 403);
    try {
      const actor = actorLabel(await getViewerMe(c).catch(() => null)) ?? 'Sales head';
      const organization = await createOrganization(await readBody(c), actor);
      announce(c);
      return c.json(organization, 201);
    } catch (e) { return writeError(c, e, 'business unit create failed'); }
  });

  app.patch('/api/sales/organizations/:code', async (c) => {
    if (!(await requireSalesManager(c))) return c.json({ error: 'sales-head or root only' }, 403);
    try {
      const actor = actorLabel(await getViewerMe(c).catch(() => null)) ?? 'Sales head';
      const organization = await updateOrganization(String(c.req.param('code') ?? ''), await readBody(c), actor);
      announce(c);
      return c.json(organization);
    } catch (e) { return writeError(c, e, 'business unit save failed'); }
  });
}
