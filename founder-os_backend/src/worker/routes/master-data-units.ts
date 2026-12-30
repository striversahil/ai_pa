// routes/master-data-units.ts — Customer Master unit/location CRUD (mig 0295).
// Worker-only. Reads ride the customer detail; writes use the same editor /
// sales-head gates as the parent customer record.
import type { Hono } from 'hono';
import type { Bindings } from '../context';
import { LiveEvent, notifyLive } from '../context';
import { requireViewer } from '../viewer';
import { readBody, writeError } from '../http';
import { AuthError } from '../../modules/auth/types';
import { canEditMaster, isSalesHead, isMasterManager } from '../../modules/master-data/editors';
import {
  createCustomerUnit, deleteCustomerUnit, updateCustomerUnit,
} from '../../modules/master-data/unit-service';
import type { CustomerUnitInput } from '../../modules/master-data/types';

type Actor = { id: string; name: string };
function actorOf(me: any): Actor {
  return { id: String(me?.user?.id ?? ''), name: String(me?.user?.name ?? me?.user?.email ?? '') };
}
function fail(c: any, e: unknown) {
  return writeError(c, e, 'request failed', { rethrowUnknown: true });
}
async function requireEdit(c: any) {
  const me = await requireViewer(c);
  if (!canEditMaster(me)) {
    throw new AuthError('FORBIDDEN', 'Only appointed customer-master editors can change units', 403);
  }
  return me;
}
function notifyUnit(c: any, id: string, moved: boolean) {
  notifyLive(c, { type: LiveEvent.MasterData, id, unit: true });
  if (moved) {
    for (const type of ['core-quotes', 'estimates', 'crm']) notifyLive(c, { type, action: 'region', id });
    notifyLive(c, { type: LiveEvent.Telecalling });
  }
}

export function registerMasterDataUnitRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.post('/api/master-data/customers/:id/units', async (c) => {
    try {
      const me = await requireEdit(c);
      const unit = await createCustomerUnit(
        c.req.param('id'), (await readBody(c)) as CustomerUnitInput, actorOf(me), isMasterManager(me),
      );
      notifyUnit(c, c.req.param('id'), true);
      return c.json({ unit }, 201);
    } catch (e) { return fail(c, e); }
  });

  app.patch('/api/master-data/customers/:id/units/:unitId', async (c) => {
    try {
      const me = await requireEdit(c);
      const unit = await updateCustomerUnit(
        c.req.param('id'), c.req.param('unitId'),
        (await readBody(c)) as CustomerUnitInput, actorOf(me), isMasterManager(me),
      );
      notifyUnit(c, c.req.param('id'), true);
      return c.json({ unit });
    } catch (e) { return fail(c, e); }
  });

  app.delete('/api/master-data/customers/:id/units/:unitId', async (c) => {
    try {
      const me = await requireViewer(c);
      if (!isSalesHead(me)) throw new AuthError('FORBIDDEN', 'only the sales-head can delete client units', 403);
      const result = await deleteCustomerUnit(
        c.req.param('id'), c.req.param('unitId'), actorOf(me), isSalesHead(me),
      );
      notifyLive(c, { type: LiveEvent.MasterData, id: c.req.param('id'), unitDeleted: true });
      return c.json(result);
    } catch (e) { return fail(c, e); }
  });
}
