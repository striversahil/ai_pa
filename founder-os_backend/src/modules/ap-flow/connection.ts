import { call } from '../integrations/gateway';
import { gatewayContext } from '../integrations/gateway/context';
import { apflowError, resourceId, type ApflowClient } from '../integrations/gateway/adapters/ap-flow';
import { getInstance } from '../integrations/gateway/store';
import { decryptSecrets, vaultKey } from '../integrations/gateway/vault';
import { recentCalls } from '../integrations/gateway/audit';
import { lockSubscription } from './connection-store';

type Subscription = {
  id: string; events: string[]; channels: string[]; enabled: boolean; url: string;
  last_success_at: string | null; last_failure_at: string | null;
};
const required = ['lead.created', 'message.inbound'];
const subs = 'webhooks/subscriptions';

// Only subscriptions targeting this deployment are eligible. Never take an
// arbitrary subscription ID, URL or secret from the browser.
export function matchingSubscription(all: Subscription[], endpoint: string, legacy: string, storedId?: string) {
  const matches = all.filter(s => s.url === endpoint || s.url === legacy);
  if (matches.length > 1) apflowError('Multiple matching subscriptions. Reconcile duplicates before setup.');
  const found = matches[0];
  if (storedId && found?.id !== storedId) apflowError('Managed subscription was moved or deleted in ap_flow. Check its endpoint.');
  return found;
}

function deliveryView(d: any) {
  return { id: d.id, event: d.event_type, status: d.status, at: d.created_at, attempts: d.attempts, http: d.response_status };
}

async function testDelivery(client: ApflowClient, id: string) {
  const { delivery } = await client.request('POST', `${subs}/${resourceId(id)}/test`);
  if (delivery?.subscription_id !== id || delivery.status !== 'DELIVERED' || delivery.response_status !== 202) {
    apflowError('Signed test did not receive HTTP 202. Check deliveries and the signing secret.', 502);
  }
}

async function inspect(client: ApflowClient, endpoint: string, legacy: string, storedId?: string) {
  const { scopes } = await client.ping();
  if (!scopes.includes('webhooks:manage') && !scopes.includes('admin')) return { scopes, catalog: [] as string[], sub: undefined };
  const [{ events }, { subscriptions }] = await Promise.all([
    client.request('GET', 'webhooks/events'), client.request('GET', subs),
  ]);
  if (!Array.isArray(events) || !Array.isArray(subscriptions)) apflowError('Invalid webhook catalog', 502);
  const sub = matchingSubscription(subscriptions, endpoint, legacy, storedId);
  return { scopes, catalog: events.filter(e => typeof e === 'string' && e !== '*') as string[], sub };
}

export async function manageConnection(id: string, origin: string, body: any, actorId = '') {
  const { db, env } = gatewayContext();
  const row = await getInstance(db, id);
  if (!row || row.provider !== 'ap_flow') return apflowError('ap_flow account not found', 404);
  const action = body?.action;
  if (action === 'activity') return { calls: await recentCalls(db, id) };
  if (!row.enabled) return apflowError('Enable the connection first');
  const config = JSON.parse(row.configJson);
  const client = await call<ApflowClient>('ap_flow', { instanceKey: row.instanceKey });
  const endpoint = `${origin}/api/webhooks/ap_flow/${row.instanceKey}`;
  const legacy = `${origin}/api/webhooks/ap-flow`;
  if (action === 'probe') {
    if (!['overview', 'dashboard', 'conversations/counts'].includes(body.operation)) apflowError('Unknown probe', 400);
    await client.request('GET', body.operation);
    return { message: `GET ${body.operation} succeeded.` };
  }
  const { scopes, catalog, sub } = await inspect(client, endpoint, legacy, config.subscriptionId);
  const managed = !!config.subscriptionId;
  if (action === 'status') {
    const result = managed && sub ? await client.request('GET', 'webhooks/deliveries', {
      query: { subscriptionId: sub.id, limit: 20 },
    }) : null;
    return {
      scopes, catalog, required, managed, legacy: sub?.url === legacy,
      subscription: sub ? { id: sub.id, events: sub.events, channels: sub.channels, enabled: sub.enabled,
        lastSuccess: sub.last_success_at, lastFailure: sub.last_failure_at } : null,
      deliveries: (result?.deliveries || []).filter((d: any) => d.subscription_id === sub?.id).map(deliveryView),
    };
  }
  if (!catalog.length) apflowError('The key needs webhooks:manage access', 403);
  if (action !== 'save' && !managed) apflowError('Connect the subscription first');
  const path = sub ? `${subs}/${resourceId(sub.id)}` : '';
  if (action === 'test' && sub) {
    await testDelivery(client, sub.id);
    return { message: 'Signed test accepted (HTTP 202).' };
  }
  if (action === 'replay' && sub) {
    const target = `webhooks/deliveries/${resourceId(String(body.deliveryId || ''))}`;
    const { delivery } = await client.request('GET', target);
    if (delivery?.subscription_id !== sub.id || delivery.status !== 'FAILED') apflowError('Only this account’s failed deliveries can be retried');
    const replay = await client.request('POST', `${target}/replay`);
    return { message: `Replay: ${replay.delivery.status}` };
  }
  if (action !== 'save' && action !== 'rotate') apflowError('Unknown action', 400);
  const secrets = await decryptSecrets(row.encryptedSecrets, vaultKey(env));
  if (!secrets.apiKey) apflowError('API key could not be decrypted');
  const finish = await lockSubscription(db, row);
  try {
    if (action === 'rotate' && sub) {
      const rotated = await client.request('POST', `${path}/rotate`);
      if (!rotated.secret) apflowError('Signing secret was not returned', 502);
      await finish(config, { ...secrets, signingSecret: rotated.secret }, env, actorId);
      if (sub.enabled) await testDelivery(client, sub.id);
      return { message: 'Signing secret rotated.' };
    }
    const events = Array.from(new Set([...required, ...(Array.isArray(body.events) ? body.events : [])]));
    const channels = body.channels ?? [];
    if (!events.every(e => catalog.includes(e)) || !Array.isArray(channels) || channels.length > 30 ||
      !channels.every(ch => typeof ch === 'string' && /^[A-Z0-9_-]{1,48}$/.test(ch))) apflowError('Invalid events or channels', 400);
    const enabled = body.enabled !== false;
    const settings = { events, channels, enabled, url: endpoint };
    let subscriptionId = sub?.id;
    if (!managed) {
      if (sub?.url === legacy) {
        if (!env.AP_FLOW_WEBHOOK_SECRET || !sub.enabled) apflowError('Existing webhook needs an active, verified legacy signing secret');
        await testDelivery(client, sub.id);
        secrets.signingSecret = String(env.AP_FLOW_WEBHOOK_SECRET);
        config.legacy = true;
      } else if (sub) {
        if (sub.enabled) apflowError('Unmanaged active endpoint found. Check the subscription in ap_flow first.');
        // Recover a disabled create whose secret could not be persisted.
        secrets.signingSecret = (await client.request('POST', `${path}/rotate`)).secret;
      } else {
        if (env.AP_FLOW_WEBHOOK_SECRET) apflowError('No matching legacy subscription found. Check the deployed origin before creating another feed.');
        const created = await client.request('POST', subs, {
          body: { ...settings, enabled: false, name: `Founder OS · ${row.label}` },
        });
        subscriptionId = created.subscription.id;
        secrets.signingSecret = created.secret;
      }
      if (!secrets.signingSecret || !subscriptionId) apflowError('Missing webhook credentials', 502);
      // Persist before switching the URL: either route can now verify the same feed.
      await finish({ ...config, subscriptionId }, secrets, env, actorId);
    }
    const target = `${subs}/${resourceId(subscriptionId!)}`;
    await client.request('PATCH', target, { body: settings });
    try {
      if (enabled) await testDelivery(client, subscriptionId!);
    } catch (e) {
      if (sub?.url === legacy) await client.request('PATCH', target, { body: { url: legacy, events: sub.events, channels: sub.channels, enabled: sub.enabled } });
      throw e;
    }
    return { message: enabled ? 'Subscription saved and signed delivery verified.' : 'Subscription paused.' };
  } finally {
    await finish();
  }
}
