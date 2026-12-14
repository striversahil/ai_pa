// ─────────────────────────────────────────────────────────────────────────────
// routes/customer-types.ts — Controller-owned client-type registry API.
//
// Worker-only (Express is frozen). The pickable vocabulary itself stays the
// union served by GET /api/master-data/type-bases; this module owns the two
// registry writes:
//
//   POST   /api/master-data/customer-types        {name} → create (409 on dup)
//   DELETE /api/master-data/customer-types/:type?replaceWith=X → delete; with
//          live carriers `replaceWith` is REQUIRED (409 names the count) and
//          every carrier moves in the same call (clients, pending drafts,
//          configured sources, campaign filters).
//
// Access: sales-head/root only (isMasterManager), like the schema writes.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { notifyLive, LiveEvent, type Bindings } from '../context';
import { AuthError } from '../../modules/auth/types';
import { isMasterManager } from '../../modules/master-data/editors';
import {
  createCustomerType, deleteCustomerType,
} from '../../modules/master-data/customer-types';
import { MasterDataError, type Actor } from '../../modules/master-data/service';
import { requireViewer } from '../viewer';
import { readBody, writeError } from '../http';

function actorOf(me: any): Actor {
  return { id: String(me?.user?.id ?? ''), name: String(me?.user?.name ?? me?.user?.email ?? '') };
}

function fail(c: any, e: unknown) {
  if (e instanceof MasterDataError && (e as any).code === 'REPLACEMENT_REQUIRED') {
    return c.json(
      { error: e.message, requiresReplacement: true, inUse: (e as any).inUse ?? 0 },
      409 as any,
    );
  }
  return writeError(c, e, 'request failed');
}

async function requireManager(c: any) {
  const me = await requireViewer(c);
  if (!isMasterManager(me)) throw new AuthError('FORBIDDEN', 'sales-head or root only', 403);
  return me;
}

export function registerCustomerTypeRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── Registry create (sales-head/root) ────────────────────────────────────
  app.post('/api/master-data/customer-types', async (c) => {
    try {
      const me = await requireManager(c);
      const body = await readBody(c);
      const result = await createCustomerType(body?.name ?? body?.typeKey, actorOf(me));
      notifyLive(c, { type: LiveEvent.MasterData, clientType: result.typeKey, created: true });
      return c.json(result, 201);
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Registry delete + force-retype (sales-head/root) ─────────────────────
  app.delete('/api/master-data/customer-types/:type', async (c) => {
    try {
      const me = await requireManager(c);
      const body = await readBody(c).catch(() => ({}));
      const replaceWith =
        c.req.query('replaceWith') ?? c.req.query('replace_with') ?? (body as any)?.replaceWith ?? '';
      const result = await deleteCustomerType(c.req.param('type'), replaceWith, actorOf(me));
      notifyLive(c, { type: LiveEvent.MasterData, clientType: result.typeKey, deleted: true });
      return c.json(result);
    } catch (e) {
      return fail(c, e);
    }
  });
}
