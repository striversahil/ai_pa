// estimate-items.ts — Zoho estimate line items (mig 0219).
//   runner (Bearer SHARED_SECRET):
//     POST /api/runner/zoho/estimate-items/stale  {rows:[{id,modified,status}]} → {ids}
//     POST /api/runner/zoho/estimate-items        {rows:[{id,modified,status,customerId,subTotal,total,items}]}
//   Customer Master drawer ("Current estimates", above Business History):
//     GET  /api/master-data/customers/:id/estimates   master viewers or the live agent
import type { Hono } from 'hono';
import { requireSecret, type Bindings } from '../context';
import { readBody, writeError } from '../http';
import { customerEstimates, saveEstimateItems, staleEstimateIds } from '../../modules/client-link/estimate-items';
import { requireRecordView } from './master-data-access';

export function registerEstimateItemRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.post('/api/runner/zoho/estimate-items/stale', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const body = await readBody(c);
    const rows = Array.isArray(body?.rows) ? body.rows : [];
    return c.json({ ids: await staleEstimateIds(c.env.DB, rows) });
  });

  app.post('/api/runner/zoho/estimate-items', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const body = await readBody(c);
    const rows = Array.isArray(body?.rows) ? body.rows : [];
    return c.json({ saved: await saveEstimateItems(c.env.DB, rows) });
  });

  app.get('/api/master-data/customers/:id/estimates', async (c) => {
    try {
      const id = c.req.param('id');
      await requireRecordView(c, id);
      return c.json({ estimates: await customerEstimates(c.env.DB, id) });
    } catch (e) {
      return writeError(c, e, 'could not load estimates');
    }
  });
}
