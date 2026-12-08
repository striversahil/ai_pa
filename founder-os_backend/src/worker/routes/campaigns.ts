// routes/campaigns.ts — Sales → Campaigns (dialer calling campaigns, 2026-12-08).
// Visible to the sales head / root and team leads; a team lead manages only the
// regions they cover (modules/campaigns/access.ts).
//
//   GET  /api/campaigns/access          who am I here
//   GET  /api/campaigns/options         agents per region + client types
//   GET  /api/campaigns                 every campaign with live state + KPIs
//   GET  /api/campaigns/:id             KPIs by agent / day / disposition + runs
//   POST /api/campaigns                 create
//   PATCH /api/campaigns/:id            edit
//   POST /api/campaigns/:id/status      {status: active|paused|ended}
//   POST /api/campaigns/:id/rerun       rebuild today's run on the next pull
import type { Hono } from 'hono';
import { notifyLive, LiveEvent, type Bindings } from '../context';
import { requireViewer } from '../viewer';
import { readBody, writeError } from '../http';
import { campaignAccess } from '../../modules/campaigns/access';
import * as svc from '../../modules/campaigns/service';

async function gate(c: any) {
  const me = await requireViewer(c).catch(() => null);
  const access = await campaignAccess(me);
  return access.canView ? access : null;
}

const deny = (c: any) => c.json({ error: 'sales head or team lead only' }, 403);
const changed = (c: any, action: string, id: string) => notifyLive(c, { type: LiveEvent.DeviceCalls, action: `campaign-${action}`, campaignId: id });

export function registerCampaignRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/campaigns/access', async (c) => {
    const me = await requireViewer(c).catch(() => null);
    return c.json(await campaignAccess(me));
  });

  app.get('/api/campaigns/options', async (c) => {
    if (!(await gate(c))) return deny(c);
    return c.json(await svc.options(c.env.DB));
  });

  app.get('/api/campaigns', async (c) => {
    const access = await gate(c);
    if (!access) return deny(c);
    try { return c.json({ campaigns: await svc.listView(c.env.DB), access }); } catch (e) { return writeError(c, e, 'campaigns failed'); }
  });

  app.get('/api/campaigns/:id', async (c) => {
    if (!(await gate(c))) return deny(c);
    try { return c.json(await svc.detail(c.env.DB, c.req.param('id'))); } catch (e) { return writeError(c, e, 'campaign failed'); }
  });

  app.post('/api/campaigns', async (c) => {
    const access = await gate(c);
    if (!access) return deny(c);
    try {
      const campaign = await svc.createCampaign(c.env.DB, await readBody(c), access);
      changed(c, 'created', campaign.id);
      return c.json({ campaign });
    } catch (e) { return writeError(c, e, 'campaign create failed'); }
  });

  app.patch('/api/campaigns/:id', async (c) => {
    const access = await gate(c);
    if (!access) return deny(c);
    try {
      const campaign = await svc.updateCampaign(c.env.DB, c.req.param('id'), await readBody(c), access);
      changed(c, 'updated', campaign.id);
      return c.json({ campaign });
    } catch (e) { return writeError(c, e, 'campaign update failed'); }
  });

  app.post('/api/campaigns/:id/status', async (c) => {
    const access = await gate(c);
    if (!access) return deny(c);
    try {
      const body = await readBody<{ status?: string }>(c);
      const campaign = await svc.setStatus(c.env.DB, c.req.param('id'), String(body?.status ?? '') as any, access);
      changed(c, 'status', campaign.id);
      return c.json({ campaign });
    } catch (e) { return writeError(c, e, 'campaign status failed'); }
  });

  app.post('/api/campaigns/:id/rerun', async (c) => {
    const access = await gate(c);
    if (!access) return deny(c);
    try {
      await svc.rerunToday(c.env.DB, c.req.param('id'), access);
      changed(c, 'rerun', c.req.param('id'));
      return c.json({ ok: true });
    } catch (e) { return writeError(c, e, 'campaign rerun failed'); }
  });
}
