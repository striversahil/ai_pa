// integrations-gateway.ts — root console for provider instances + ingested log.
//
// Disjoint from the hub console in routes/integrations.ts (mig 0180): this file
// owns /instances*, /manifest and /ingested*; the hub keeps /connectors*, /sources*,
// /events*. Register this one AFTER the hub so its literal paths win.

import type { Hono } from 'hono';
import { adminGuard } from '../context';
import { getViewerMe } from '../viewer';
import { readBody } from '../http';
import {
  bindGatewayContext,
  manifestFor,
  PROVIDER_MANIFESTS,
  MANIFEST_VERSION,
  MANIFEST_CATEGORIES,
  validateInstancePayload,
  testInstance,
  IntegrationError,
} from '../../modules/integrations/gateway';
import { deleteInstance, getByKey, getInstance, labelTaken, listByProvider, upsertInstance } from '../../modules/integrations/gateway/store';
import { decryptSecrets, encryptSecrets, vaultKey } from '../../modules/integrations/gateway/vault';
import type { InstanceRow, InstanceView } from '../../modules/integrations/gateway/types';
import { parsePageQuery } from '../../shared/paging';
import { safeJsonObject } from '../../shared/json';
import { getRow, ingestStats, listIngested, replayRow } from '../../modules/ingestion/store';
import { processIngestedRow } from '../../modules/ingestion/processor';
import { manageConnection } from '../../modules/ap-flow/connection';
import { apflowBase, isolated } from '../../modules/integrations/gateway/adapters/ap-flow';

function accountError(body: any, env: any, row?: InstanceRow): string {
  if (isolated(env)) return 'Live ap_flow credentials are disabled on staging';
  if (Object.keys(body.config || {}).length || Object.keys(body.secrets || {}).some(k => k !== 'apiKey')) return 'Use Setup to manage the webhook';
  if (body.baseUrl && body.baseUrl !== apflowBase) return 'Use the registered ap_flow API origin';
  if (body.deliveryMode && body.deliveryMode !== 'realtime') return 'Global Inbox requires real-time delivery';
  const config = safeJsonObject(row?.configJson || '{}');
  if (Number(config.busyUntil) > Date.now()) return 'Webhook update in progress';
  if (config.subscriptionId && body.enabled === false) return 'Pause inbound deliveries in Setup instead';
  return '';
}

function normalizeKey(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
}

/** "IndiaMART — Main Website" -> "indiamart-main-website". The name is the operator's;
 *  the key is the permanent handle every inbound URL and call() uses. */
function slugifyName(value: string): string {
  return String(value ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

function originOf(c: any): string {
  try { return new URL(c.req.url).origin; } catch { return ''; }
}

function webhookUrlFor(provider: string, instanceKey: string, origin: string): string {
  const base = String(origin || '').replace(/\/+$/, '');
  return base ? `${base}/api/webhooks/${provider}/${encodeURIComponent(instanceKey)}` : '';
}

async function toView(row: InstanceRow, env: Record<string, unknown>, origin = ''): Promise<InstanceView> {
  const secrets = await decryptSecrets(row.encryptedSecrets, vaultKey(env));
  return {
    id: row.id,
    provider: row.provider,
    instanceKey: row.instanceKey,
    label: row.label,
    enabled: Number(row.enabled) === 1 || row.enabled === true,
    deliveryMode: row.deliveryMode === 'realtime' ? 'realtime' : 'batch',
    baseUrl: row.baseUrl || '',
    config: safeJsonObject(row.configJson),
    hasSecrets: Object.keys(secrets).length > 0,
    secretKeys: Object.keys(secrets).sort(),
    webhookUrl: webhookUrlFor(row.provider, row.instanceKey, origin),
    source: row.instanceKey === 'default' ? row.provider : `${row.provider}:${row.instanceKey}`,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Merge non-empty values; an explicit '' removes a stored key. */
function merge(base: Record<string, unknown>, patch: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = { ...base };
  if (!patch || typeof patch !== 'object') return out;
  for (const [key, value] of Object.entries(patch as Record<string, unknown>)) {
    if (value === '' || value === null || value === undefined) delete out[key];
    else out[key] = value;
  }
  return out;
}

export function registerIntegrationsGatewayRoutes(app: Hono<{ Bindings: any }>): void {
  app.post('/api/integrations/instances/:id/ap-flow', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    bindGatewayContext({ db: c.env.DB, env: c.env });
    try {
      const me = await getViewerMe(c);
      return c.json(await manageConnection(c.req.param('id'), originOf(c), await readBody(c), me?.user?.id));
    } catch (e) {
      if (e instanceof IntegrationError) return c.json({ error: e.message }, e.status as any);
      return c.json({ error: 'ap_flow connection update failed. Refresh to check its status.' }, 500);
    }
  });
  app.get('/api/integrations/manifest', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    return c.json({ version: MANIFEST_VERSION, categories: MANIFEST_CATEGORIES, providers: PROVIDER_MANIFESTS });
  });

  app.get('/api/integrations/instances', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    bindGatewayContext({ db: c.env.DB, env: c.env });
    const rows = await listByProvider(c.env.DB, 'ap_flow');
    const origin = originOf(c);
    const instances = await Promise.all(rows.map((row) => toView(row, c.env, origin)));
    const stats = await ingestStats(c.env.DB);
    return c.json({ instances, providers: PROVIDER_MANIFESTS, version: MANIFEST_VERSION, categories: MANIFEST_CATEGORIES, stats });
  });

  app.post('/api/integrations/instances', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    bindGatewayContext({ db: c.env.DB, env: c.env });
    const body = await readBody(c);
    const provider = String(body?.provider ?? '').toLowerCase();
    const manifest = manifestFor(provider);
    if (!manifest || provider !== 'ap_flow') return c.json({ error: 'Only ap_flow supports named connections' }, 400);
    const issue = provider === 'ap_flow' && accountError(body, c.env);
    if (issue) return c.json({ error: issue }, 400);

    // The operator names the account; the key is derived once and never moves,
    // so the webhook URL pasted into the provider stays valid forever.
    const name = String(body?.name ?? body?.label ?? '').trim().slice(0, 120);
    if (name.length < 2) return c.json({ error: 'Integration name is required (at least 2 characters)' }, 400);
    const instanceKey = normalizeKey(body?.instanceKey) || slugifyName(name);
    if (!instanceKey) return c.json({ error: 'Could not derive an account key from that name — add letters or numbers' }, 400);
    if (await getByKey(c.env.DB, provider, instanceKey)) {
      return c.json({ error: `This provider already has an account with the key "${instanceKey}" — pick another name` }, 409);
    }
    if (await labelTaken(c.env.DB, provider, name)) {
      return c.json({ error: `Another ${manifest.label} account is already named "${name}"` }, 409);
    }

    const key = vaultKey(c.env);
    const secrets = merge({}, body?.secrets) as Record<string, string>;
    const config = merge({}, body?.config);
    const check = validateInstancePayload(provider, config, secrets);
    if (!check.ok) return c.json({ error: check.errors.join('; '), errors: check.errors }, 400);
    const deliveryMode = body?.deliveryMode === 'realtime' ? 'realtime' : body?.deliveryMode === 'batch'
      ? 'batch' : manifest.defaultDeliveryMode;
    const id = await upsertInstance(c.env.DB, {
      provider,
      instanceKey,
      label: name,
      enabled: body?.enabled !== false,
      deliveryMode,
      baseUrl: provider === 'ap_flow' ? apflowBase : String(body?.baseUrl ?? '').trim(),
      encryptedSecrets: await encryptSecrets(secrets, key),
      configJson: JSON.stringify(config),
    }, null);
    const row = await getInstance(c.env.DB, id);
    return c.json({ instance: row ? await toView(row, c.env, originOf(c)) : null }, 201);
  });

  app.patch('/api/integrations/instances/:id', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    bindGatewayContext({ db: c.env.DB, env: c.env });
    const row = await getInstance(c.env.DB, c.req.param('id') ?? '');
    if (row?.provider !== 'ap_flow') return c.json({ error: 'instance not found' }, 404);
    const body = await readBody(c);
    const manifest = manifestFor(row.provider);
    const issue = row.provider === 'ap_flow' && accountError(body, c.env, row);
    if (issue) return c.json({ error: issue }, 400);
    if (body?.instanceKey !== undefined && normalizeKey(body.instanceKey) !== row.instanceKey) {
      return c.json({ error: 'The account key is permanent — create a new account to change the endpoint' }, 400);
    }
    const name = String(body?.name ?? body?.label ?? row.label).trim().slice(0, 120);
    if (name.length < 2) return c.json({ error: 'Integration name is required (at least 2 characters)' }, 400);
    if (name.toLowerCase() !== String(row.label).toLowerCase()
      && await labelTaken(c.env.DB, row.provider, name, row.id)) {
      return c.json({ error: `Another ${manifest?.label ?? row.provider} account is already named "${name}"` }, 409);
    }
    const key = vaultKey(c.env);
    const previousSecrets = await decryptSecrets(row.encryptedSecrets, key);
    if (row.provider === 'ap_flow' && safeJsonObject(row.configJson).subscriptionId && !previousSecrets.signingSecret) {
      return c.json({ error: 'Cannot decrypt the current signing secret' }, 409);
    }
    const secrets = merge(previousSecrets, body?.secrets) as Record<string, string>;
    const config = merge(safeJsonObject(row.configJson), body?.config);
    const check = manifest ? validateInstancePayload(row.provider, config, secrets) : { ok: true, errors: [] };
    if (!check.ok) return c.json({ error: check.errors.join('; '), errors: check.errors }, 400);
    const deliveryMode = body?.deliveryMode === 'realtime' || body?.deliveryMode === 'batch'
      ? body.deliveryMode : row.deliveryMode;
    await upsertInstance(c.env.DB, {
      provider: row.provider,
      instanceKey: row.instanceKey,
      label: name,
      enabled: body?.enabled === undefined ? Number(row.enabled) === 1 : body.enabled !== false,
      deliveryMode,
      baseUrl: body?.baseUrl === undefined ? row.baseUrl : String(body.baseUrl).trim(),
      encryptedSecrets: await encryptSecrets(secrets, key),
      configJson: JSON.stringify(config),
    }, row);
    const fresh = await getInstance(c.env.DB, row.id);
    return c.json({ instance: fresh ? await toView(fresh, c.env, originOf(c)) : null, provider: manifest?.provider ?? row.provider });
  });

  app.delete('/api/integrations/instances/:id', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    const row = await getInstance(c.env.DB, c.req.param('id') ?? '');
    if (row?.provider !== 'ap_flow') return c.json({ error: 'instance not found' }, 404);
    if (!await deleteInstance(c.env.DB, row.id)) return c.json({ error: 'Managed Global Inbox: pause its subscription in Setup instead.' }, 409);
    return c.json({ ok: true });
  });

  app.post('/api/integrations/instances/:id/test', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    bindGatewayContext({ db: c.env.DB, env: c.env });
    const row = await getInstance(c.env.DB, c.req.param('id') ?? '');
    if (row?.provider !== 'ap_flow') return c.json({ error: 'instance not found' }, 404);
    try {
      const result = await testInstance(row.provider, row.instanceKey);
      return c.json(result);
    } catch (error: any) {
      const status = error instanceof IntegrationError ? error.status : 502;
      return c.json({ ok: false, detail: String(error?.message ?? 'test failed') }, status as any);
    }
  });

  app.get('/api/integrations/ingested/stats', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    return c.json(await ingestStats(c.env.DB));
  });

  app.get('/api/integrations/ingested', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    const query = parsePageQuery((key) => c.req.query(key));
    const page = await listIngested(c.env.DB, query, {
      source: c.req.query('source') || undefined,
      status: c.req.query('status') || undefined,
      mode: c.req.query('mode') || undefined,
    });
    return c.json(page);
  });

  app.get('/api/integrations/ingested/:id', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    const row = await getRow(c.env.DB, c.req.param('id') ?? '');
    if (!row) return c.json({ error: 'row not found' }, 404);
    return c.json({ row });
  });

  app.post('/api/integrations/ingested/:id/replay', async (c) => {
    const denied = await adminGuard(c);
    if (denied) return denied;
    bindGatewayContext({ db: c.env.DB, env: c.env });
    const current = await getRow(c.env.DB, c.req.param('id'));
    if (current?.source.split(':')[0] === 'ap_flow' && (current.coreRefId || current.status === 'processing')) {
      return c.json({ error: 'Already linked or processing. Replaying could duplicate a capture.' }, 409);
    }
    const replayed = await replayRow(c.env.DB, c.req.param('id') ?? '');
    if (!replayed) return c.json({ error: 'row not found' }, 404);
    const outcome = await processIngestedRow({ db: c.env.DB, env: c.env }, c.req.param('id') ?? '');
    return c.json({ ok: outcome.ok, coreRefId: outcome.coreRefId ?? '', error: outcome.error ?? '' });
  });
}
