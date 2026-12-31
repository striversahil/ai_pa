// routes/ap-flow.ts — ap_flow Global Inbox outbound webhook receiver.
//
//   POST /api/webhooks/ap-flow
//
// AUTH_EXEMPT (covered by /api/webhooks/); the HMAC signature over
// timestamp + "." + raw body is the credential. Every accepted delivery is
// staged in hlp_ingested_data first (dedupe on ap_flow lead id) and processed
// in waitUntil: decision model → Sales Quick Capture lead when it is a lead.
import type { Hono } from 'hono';
import type { Bindings } from '../context';
import { notifyLive, LiveEvent } from '../context';
import { insertIngested } from '../../modules/ingestion/store';
import { processIngestedRow } from '../../modules/ingestion/processor';
import { apflowExternalId, parseApflowEvent, verifyApflowSignature } from '../../modules/ap-flow/pure';
import { webhookAccount } from '../../modules/ap-flow/connection-store';

const MAX_BODY_BYTES = 256 * 1024;

function background(c: any): { waitUntil: (p: Promise<unknown>) => void } | null {
  try {
    const ctx = c.executionCtx;
    return ctx && typeof ctx.waitUntil === 'function' ? ctx : null;
  } catch {
    return null;
  }
}

function safeHeaders(c: any): Record<string, string> {
  const raw = c.req.header();
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    if (!/^(x-apflow-(timestamp|signature|delivery|event|event-id)|content-type)$/i.test(k)) continue;
    out[k.toLowerCase()] = String(v ?? '');
  }
  return out;
}

export function registerApFlowRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.on('POST', ['/api/webhooks/ap-flow', '/api/webhooks/ap_flow/:instanceKey'], async (c) => {
    const account = await webhookAccount(c.env.DB, c.env as any, c.req.param('instanceKey'));
    if (!account) return c.json({ error: 'Webhook not enabled' }, 404);
    const { secret } = account;
    if (!secret) return c.json({ error: 'Webhook signing secret unavailable' }, 503);
    const raw = await c.req.text();
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
      return c.json({ error: 'payload too large' }, 413);
    }
    const headers = safeHeaders(c);
    const timestamp = Number(headers['x-apflow-timestamp']);
    if (!Number.isSafeInteger(timestamp) || Math.abs(Date.now() / 1000 - timestamp) > 300) {
      return c.json({ error: 'invalid timestamp' }, 401);
    }
    const ok = await verifyApflowSignature(raw, headers, secret);
    if (!ok) return c.json({ error: 'invalid signature' }, 401);
    delete headers['x-apflow-signature'];
    let payload: any;
    try {
      payload = JSON.parse(raw);
    } catch {
      return c.json({ error: 'invalid JSON' }, 400);
    }
    const parsed = parseApflowEvent(payload);
    const externalEventId = parsed.eventType === 'message.inbound' ? payload?.data?.message?.id || payload?.id :
      parsed.eventType === 'lead.created' ? apflowExternalId(payload) : payload?.id;
    if (!parsed.eventType || typeof externalEventId !== 'string' || !externalEventId.trim()) return c.json({ error: 'Invalid event envelope' }, 400);
    const staged = await insertIngested(c.env.DB, {
      source: account.source,
      instanceKey: account.key,
      eventType: parsed.eventType || headers['x-apflow-event'] || 'lead.created',
      externalEventId,
      deliveryMode: 'realtime',
      rawPayload: raw,
      headersJson: JSON.stringify(headers),
    });
    if (staged.inserted) {
      const job = processIngestedRow({ db: c.env.DB, env: c.env as any }, staged.id).then((outcome) => {
        notifyLive(c, { type: LiveEvent.Integrations, action: 'processed', id: staged.id });
        if (outcome.ok && outcome.merged) {
          notifyLive(c, { type: LiveEvent.Leads });
          notifyLive(c, { type: LiveEvent.DigitalMarketing });
        } else if (outcome.ok && outcome.digitalLead) {
          notifyLive(c, { type: LiveEvent.Leads, digitalLead: outcome.digitalLead });
          notifyLive(c, { type: LiveEvent.DigitalMarketing });
        } else if (outcome.ok && outcome.liveEvent) {
          notifyLive(c, { type: LiveEvent.Leads });
        }
        return outcome;
      });
      const ctx = background(c);
      if (ctx) ctx.waitUntil(job);
      else await job;
    }
    return c.json({ ok: true, id: staged.id, duplicate: !staged.inserted }, 202);
  });
}
