import type { Hono } from 'hono';
import { adminGuard, notifyLive, LiveEvent, type Bindings } from '../context';
import { getViewer } from '../viewer';
import { readBody, writeError } from '../http';
import { parsePageQuery } from '../../shared/paging';
import { bindGatewayContext } from '../../modules/integrations/gateway';
import { canUseQuotes } from '../../modules/core-quote/scopes';
import { resolveSelfTelecallerId } from '../../modules/telecalling/self-roster';
import { adminAction, catalog } from '../../modules/ap-flow/messaging/service';
import { changeSchedule, jobsPage, quoteSchedules } from '../../modules/ap-flow/messaging/store';
import { snapshot, snapshotReady, wantsPdf } from '../../modules/ap-flow/messaging/documents';
import { command, details, library, page } from '../../modules/workflows/service';
import { analytics } from '../../modules/workflows/analytics';
import { previewRecords } from '../../modules/workflows/records';
import type { Source } from '../../modules/workflows/engine';

const path = '/api/integrations/ap-flow/messaging';
const schedule = '/api/core-quotes/:id/messaging';

async function scheduleUser(c: any) {
  const viewer = await getViewer(c);
  if (!viewer.me) throw Object.assign(new Error('Sign in required'),{ status:401 });
  if (viewer.isRoot || viewer.isAdmin) return viewer.me.user.id;
  const id = canUseQuotes(viewer) && await resolveSelfTelecallerId(viewer.me);
  const active = id && await c.env.DB.prepare(`SELECT 1 FROM Telecaller WHERE id=? AND active=1 AND deleted=0 AND type<>'field_staff'`).bind(id).first();
  if (!active) throw Object.assign(new Error('Active telecaller required'),{ status:403 });
  return viewer.me.user.id;
}

export function registerMessagingRoutes(app: Hono<{ Bindings: Bindings }>) {
  app.use(`${path}/*`,async (c,next) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    if (!(await getViewer(c)).isRoot) return c.json({error:'Owner access required'},403);
    bindGatewayContext({ db:c.env.DB,env:c.env as any });
    await next();
  });
  app.get(`${path}/workflows`,async c => {
    try {
      const db=c.env.DB,kind=c.req.query('kind')||'flows';
      if(kind==='library') return c.json(await library(c.env));
      if(kind==='records') return c.json(await previewRecords(db,c.req.query('source') as Source,parsePageQuery(k=>c.req.query(k))));
      if(kind==='analytics') return c.json(await analytics(db,c.req.query('workflow')||'',Number(c.req.query('days')||30)));
      if(kind==='detail') return c.json(await details(db,c.req.query('id')||'',c.req.query('revision')||''));
      return c.json(await page(db,parsePageQuery(k=>c.req.query(k)),kind));
    } catch(e) {return writeError(c,e,'Could not load workflows');}
  });
  app.post(`${path}/workflows`,async c => {
    try {
      const input=await readBody(c);
      const result=await command(c.env,(await getViewer(c)).me!.user.id,input);
      if(input.action!=='test' && result!==0) notifyLive(c,{type:LiveEvent.Integrations});
      return c.json({ok:true,...(typeof result==='object'?result:{})});
    } catch(e) {return writeError(c,e,'Workflow action failed');}
  });
  app.get(`${path}/rules`,async c => {
    try { return c.json(await catalog(c.env.DB,c.req.query('account') || '')); }
    catch(e) { return writeError(c,e,'Could not load messaging rules'); }
  });
  app.get(`${path}/jobs`,async c => {
    try { return c.json(await jobsPage(c.env.DB,parsePageQuery(k => c.req.query(k)))); }
    catch(e) { return writeError(c,e,'Could not load scheduled messages'); }
  });
  app.post(`${path}/actions`,async c => {
    try {
      const input = await readBody(c);
      const result = await adminAction(c.env.DB,(await getViewer(c)).me!.user.id,input);
      if (input.action !== 'preview') notifyLive(c,{ type:LiveEvent.Integrations });
      return c.json(result);
    } catch(e) { return writeError(c,e,'Could not update messaging'); }
  });
  app.get(schedule,async c => {
    try {
      await scheduleUser(c);
      const id = c.req.param('id');
      const schedules = await quoteSchedules(c.env.DB,id);
      const needsPdf = await wantsPdf(c.env.DB,schedules) && !await snapshotReady(c.env,id);
      return c.json({ schedules,needsPdf });
    } catch(e) { return writeError(c,e,'Could not load schedule'); }
  });
  app.put(schedule,async c => {
    try {
      const schedules = await changeSchedule(c.env.DB,c.req.param('id'),await scheduleUser(c),await readBody(c));
      notifyLive(c,{ type:LiveEvent.Integrations });
      return c.json({ schedules });
    } catch(e) { return writeError(c,e,'Could not change schedule'); }
  });
  app.post(`${schedule}/snapshot`,async c => {
    try {
      await scheduleUser(c);
      await snapshot(c.env,c.req.param('id'),await c.req.formData());
      notifyLive(c,{ type:LiveEvent.Integrations });
      return c.json({ok:true});
    } catch(e) { return writeError(c,e,'Could not save quote PDF'); }
  });
}
