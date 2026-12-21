// master-data-addresses.ts — the address-only client edit (2026-12-21).
//
// Everyone with Sales dashboard access may correct a client's billing and
// shipping addresses; every other master field keeps the appointed-editor
// rule in master-data.ts. Kept in its own module so the main route file stays
// under the 400-line split threshold.
import type { Hono } from 'hono';
import { notifyLive, LiveEvent, type Bindings } from '../context';
import { AuthError } from '../../modules/auth/types';
import { updateCustomer, MasterDataError, type Actor } from '../../modules/master-data/service';
import { canEditMaster, hasSalesDashboardAccess, isMasterManager } from '../../modules/master-data/editors';
import type { CustomerPatch } from '../../modules/master-data/types';
import { requireViewer } from '../viewer';
import { readBody, writeError } from '../http';

function actorOf(me: any): Actor {
  return { id: String(me?.user?.id ?? ''), name: String(me?.user?.name ?? me?.user?.email ?? '') };
}

export function registerMasterDataAddressRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.patch('/api/master-data/customers/:id/addresses', async (c) => {
    try {
      const me = await requireViewer(c);
      if (!canEditMaster(me) && !hasSalesDashboardAccess(me)) {
        throw new AuthError('FORBIDDEN', 'Requires sales dashboard access', 403);
      }
      const body = await readBody(c);
      const patch: CustomerPatch = {};
      if (body && typeof body === 'object' && 'shippingAddress' in body) {
        patch.shippingAddress = String((body as any).shippingAddress ?? '');
      }
      if (body && typeof body === 'object' && 'billingAddress' in body) {
        patch.billingAddress = String((body as any).billingAddress ?? '');
      }
      if (!('shippingAddress' in patch) && !('billingAddress' in patch)) {
        throw new MasterDataError('Pass shippingAddress and/or billingAddress', 400);
      }
      const customer = await updateCustomer(
        c.req.param('id'),
        patch,
        actorOf(me),
        isMasterManager(me),
        'customer-edit',
        { note: 'address-only edit via sales dashboard' },
      );
      notifyLive(c, { type: LiveEvent.MasterData, id: customer.id });
      return c.json({ customer });
    } catch (e) {
      return writeError(c, e, 'address save failed', { rethrowUnknown: true });
    }
  });
}
