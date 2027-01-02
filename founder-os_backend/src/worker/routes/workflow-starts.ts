// Doors that start a workflow: public webhook addresses (the token in the path is the
// credential, under the AUTH_EXEMPT /api/webhooks/) and forms for signed-in people.
import type { Hono } from 'hono';
import { background, notifyLive, LiveEvent, type Bindings } from '../context';
import { requireViewer } from '../viewer';
import { readBody, writeError } from '../http';
import { readLimited, receiveCall } from '../../modules/workflows/hooks';
import { receiveEvent } from '../../modules/workflows/custom-events';
import { formView, submitForm } from '../../modules/workflows/forms';
import { drive } from '../../modules/workflows/scheduler';

/** Answer first, then run; what does not finish here is picked up by the minute check. */
function carryOn(c: any, ...runIds: (string | undefined)[]) {
  for (const runId of runIds) if (runId) background(c, drive(c.env, runId, new Date())
    .catch((e: any) => console.error('[workflow] run not carried on:', String(e?.message || e).slice(0, 160))));
  notifyLive(c, { type: LiveEvent.Integrations });
}
const webhook = (test: boolean) => async (c: any) => {
  try {
    const head = (...names: string[]) => names.map(n => c.req.header(n)).find(Boolean) || '';
    const result = await receiveCall(c.env, { token: c.req.param('token'), raw: await readLimited(c.req.raw), type: head('content-type'), test,
      signature: head('x-signature', 'x-hub-signature-256'), eventId: head('idempotency-key', 'x-event-id', 'webhook-id') }, new Date());
    carryOn(c, result.runId);
    return c.json({ ok: true, ...result }, result.runId ? 202 : 200);
  } catch (e) { return writeError(c, e, 'Webhook call failed'); }
};

export function registerWorkflowStartRoutes(app: Hono<{ Bindings: Bindings }>) {
  app.post('/api/webhooks/workflow/:token', webhook(false));
  app.post('/api/webhooks/workflow-test/:token', webhook(true));
  app.post('/api/webhooks/workflow-event/:token', async c => {
    try {
      const { runIds, ...rest } = await receiveEvent(c.env, { token: c.req.param('token'), raw: await readLimited(c.req.raw), type: c.req.header('content-type') || '',
        eventId: c.req.header('idempotency-key') || c.req.header('x-event-id') || '' }, new Date());
      carryOn(c, ...runIds);
      return c.json({ ok: true, started: runIds.length, ...rest }, runIds.length ? 202 : 200);
    } catch (e) { return writeError(c, e, 'Event not accepted'); }
  });
  app.get('/api/workflows/form/:id', async c => {
    try { await requireViewer(c); return c.json(await formView(c.env, c.req.param('id'))); }
    catch (e) { return writeError(c, e, 'Could not open the form'); }
  });
  app.post('/api/workflows/form/:id', async c => {
    try {
      const { runId, ...result } = await submitForm(c.env, await requireViewer(c), c.req.param('id'), await readBody(c), new Date()) as { done: string; runId?: string };
      carryOn(c, runId);
      return c.json({ ok: true, ...result });
    } catch (e) { return writeError(c, e, 'Could not send the form'); }
  });
}
