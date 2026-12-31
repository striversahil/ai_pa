// routes/leads-attribution.ts — Quick Capture campaign attribution endpoints.
// Shared capture-desk gate; resolver lives in modules/dm-leads/attribution.ts.
import type { Hono } from 'hono';
import { type Bindings } from '../context';
import { getViewerMe } from '../viewer';
import { canUseCaptureDesk } from '../../modules/lead-followups/access';
import { getCaptureLeadAttribution } from '../../modules/dm-leads/attribution';

export function registerLeadAttributionRoutes(app: Hono<{ Bindings: Bindings }>): void {
  const handle = (force: boolean) => async (c: any) => {
    const me = await getViewerMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    if (!canUseCaptureDesk(me)) return c.json({ error: 'forbidden' }, 403);
    try {
      const attribution = await getCaptureLeadAttribution(
        c.env.DB,
        (c.env as any).APFLOW_DB,
        c.req.param('id') ?? '',
        { force },
      );
      if (!attribution) return c.json({ error: 'Capture lead not found' }, 404);
      return c.json({ attribution });
    } catch (e: any) { return c.json({ error: e?.message ?? 'attribution failed' }, 500); }
  };

  app.get('/api/leads/capture/:id/attribution', handle(false));
  app.post('/api/leads/capture/:id/attribution', handle(true));
}
