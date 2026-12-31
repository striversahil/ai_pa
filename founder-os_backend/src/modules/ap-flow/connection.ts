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
  if (!matches.length) {
    if (storedId) apflowError('Managed subscription was moved or deleted in ap_flow. Check its endpoint.');
    return { sub: undefined as Subscription | undefined, duplicates: [] as Subscription[] };
  }
  if (storedId) {
    const found = matches.find(s => s.id === storedId);
    if (!found) apflowError('Managed subscription was moved or deleted in ap_flow. Check its endpoint.');
    return { sub: found, duplicates: matches.filter(s => s.id !== found.id && s.enabled) };
  }
  // During migration, prefer the legacy subscription because its signing
  // secret is already configured; any manually-created duplicate is paused
  // only after the selected subscription passes a signed test.
  const chosen = matches.find(s => s.url === legacy) || matches[0];
  return { sub: chosen, duplicates: matches.filter(s => s.id !== chosen.id && s.enabled) };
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
  if (!scopes.includes('webhooks:manage') && !scopes.includes('admin')) return { scopes, catalog: [] as string[], sub: undefined, duplicates: [] };
  const [{ events }, { subscriptions }] = await Promise.all([
    client.request('GET', 'webhooks/events'), client.request('GET', subs),
  ]);
  if (!Array.isArray(events) || !Array.isArray(subscriptions)) apflowError('Invalid webhook catalog', 502);
  const { sub, duplicates } = matchingSubscription(subscriptions, endpoint, legacy, storedId);
  return { scopes, catalog: events.filter(e => typeof e === 'string' && e !== '*') as string[], sub, duplicates };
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
  const { scopes, catalog, sub, duplicates } = await inspect(client, endpoint, legacy, config.subscriptionId);
  const managed = !!config.subscriptionId;
  if (action === 'status') {
    const result = managed && sub ? await client.request('GET', 'webhooks/deliveries', {
      query: { subscriptionId: sub.id, limit: 20 },
    }) : null;
    return {
      scopes, catalog, required, managed, legacy: sub?.url === legacy,
      subscription: sub ? { id: sub.id, events: sub.events, channels: sub.channels, enabled: sub.enabled,
        lastSuccess: sub.last_success_at, lastFailure: sub.last_failure_at } : null,
      duplicates: duplicates.map(s => ({ id: s.id, name: (s as any).name || s.id, url: s.url })),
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
        // A subscription manually created in ap_flow can be adopted by rotating
        // its signing secret now; deliveries stay blocked until we store it and
        // prove a signed test succeeds.
        secrets.signingSecret = (await client.request('POST', `${path}/rotate`)).secret;
      } else {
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
    let paused = 0;
    for (const duplicate of duplicates) {
      if (duplicate.id === subscriptionId) continue;
      await client.request('PATCH', `${subs}/${resourceId(duplicate.id)}`, { body: { enabled: false } });
      paused += 1;
    }
    return { message: `${enabled ? 'Subscription saved and signed delivery verified.' : 'Subscription paused.'}${paused ? ` Paused ${paused} duplicate subscription${paused === 1 ? '' : 's'}.` : ''}` };
  } finally {
    await finish();
  }
}
