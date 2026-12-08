// customer-changes.ts — telecaller edits to a client, decided by a team lead of
// that region or the sales head (mig 0220, founder request 2026-12-08).
//   POST /api/master-data/customers/:id/change-requests   {patch, note}   any record viewer / sales seat
//   GET  /api/master-data/customers/:id/change-requests   requests on one client (drawer)
//   GET  /api/master-data/change-requests?status=pending|all   the viewer's queue
//   POST /api/master-data/change-requests/:id/approve     {note?}  → applied to the master
//   POST /api/master-data/change-requests/:id/reject      {note}   note required
import type { Hono } from 'hono';
import { notifyLive, LiveEvent, type Bindings } from '../context';
import { readBody, writeError } from '../http';
import { requireViewer } from '../viewer';
import { AuthError } from '../../modules/auth/types';
import { callViewer } from '../../modules/device-calls/scopes';
import { campaignAccess } from '../../modules/campaigns/access';
import { approveChange, listChangeRequests, proposeChange, rejectChange } from '../../modules/master-data/change-requests';
import { requireRecordView } from './master-data-access';

const actor = (me: any) => ({ id: String(me?.user?.id ?? ''), name: String(me?.user?.name ?? me?.user?.email ?? '') });

/** Any record viewer, or anyone holding a sales seat (the telecallers). */
async function requireProposer(c: any, id: string) {
  try {
    return await requireRecordView(c, id);
  } catch (e) {
    const me = await requireViewer(c);
    const cv = await callViewer(c).catch(() => null);
    if (cv?.telecallerId) return me;
    throw e instanceof AuthError ? e : new AuthError('FORBIDDEN', 'Requires a sales seat or master-data access', 403);
  }
}

export function registerCustomerChangeRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.post('/api/master-data/customers/:id/change-requests', async (c) => {
    try {
      const id = c.req.param('id');
      const me = await requireProposer(c, id);
      const body = await readBody(c);
      const request = await proposeChange(id, (body?.patch ?? {}) as any, String(body?.note ?? ''), actor(me));
      notifyLive(c, { type: LiveEvent.MasterData, changeRequest: request.id });
      return c.json({ request }, 201);
    } catch (e) {
      return writeError(c, e, 'could not send the change for approval');
    }
  });

  app.get('/api/master-data/customers/:id/change-requests', async (c) => {
    try {
      const id = c.req.param('id');
      const me = await requireProposer(c, id);
      const access = await campaignAccess(me);
      return c.json({ requests: await listChangeRequests({ customerId: id, status: 'pending', access, selfId: actor(me).id }) });
    } catch (e) {
      return writeError(c, e, 'could not load change requests');
    }
  });

  app.get('/api/master-data/change-requests', async (c) => {
    try {
      const me = await requireViewer(c);
      const access = await campaignAccess(me);
      const status = c.req.query('status') === 'all' ? 'all' : 'pending';
      return c.json({ requests: await listChangeRequests({ status, access, selfId: actor(me).id }), canDecide: access.canView });
    } catch (e) {
      return writeError(c, e, 'could not load change requests');
    }
  });

  app.post('/api/master-data/change-requests/:id/approve', async (c) => {
    try {
      const me = await requireViewer(c);
      const body = await readBody(c);
      const request = await approveChange(c.req.param('id'), actor(me), await campaignAccess(me), String(body?.note ?? ''));
      notifyLive(c, { type: LiveEvent.MasterData, id: request.customerId });
      return c.json({ request });
    } catch (e) {
      return writeError(c, e, 'could not approve the change');
    }
  });

  app.post('/api/master-data/change-requests/:id/reject', async (c) => {
    try {
      const me = await requireViewer(c);
      const body = await readBody(c);
      const request = await rejectChange(c.req.param('id'), actor(me), await campaignAccess(me), String(body?.note ?? ''));
      notifyLive(c, { type: LiveEvent.MasterData, id: request.customerId });
      return c.json({ request });
    } catch (e) {
      return writeError(c, e, 'could not reject the change');
    }
  });
}
