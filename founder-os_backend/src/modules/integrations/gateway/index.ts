// index.ts — THE outbound door: `call('zoho', { instanceKey: 'dpg' })`.
//
// One registry of adapters, one resolver (default or named instance), one
// decryption point. Adding a provider = manifest.json entry + adapter file +
// one registerAdapter() line; no caller changes.

import { cached, cacheRevs } from '../../../shared/cache';
import { gatewayContext } from './context';
import { getProviderManifest, manifestFor } from './manifest';
import { getByKey, listByProvider } from './store';
import { decryptSecrets, vaultKey } from './vault';
import { openAiAdapter } from './adapters/openai';
import { zohoAdapter } from './adapters/zoho';
import { whatsappAdapter } from './adapters/whatsapp';
import { customHttpAdapter, portalAdapters } from './adapters/custom-http';
import { gmailAdapter } from './adapters/gmail';
import { googleMapsAdapter } from './adapters/google-maps';
import { googleSearchAdapter } from './adapters/google-search';
import { apflowAdapter } from './adapters/ap-flow';
import {
  IntegrationError,
  type CallOptions,
  type DeliveryMode,
  type IntegrationAdapter,
  type InstanceRow,
  type ResolvedInstance,
} from './types';

export type { ProviderKey, ProviderManifest, ResolvedInstance, IntegrationAdapter } from './types';
export {
  PROVIDER_MANIFESTS,
  MANIFEST_VERSION,
  MANIFEST_CATEGORIES,
  getProviderManifest,
  listProviderManifests,
  resolveWebhookUrl,
  validateInstancePayload,
  manifestFor,
  providerKeys,
  pollProviders,
} from './manifest';
export { IntegrationError } from './types';
export { bindGatewayContext } from './context';

const adapters = new Map<string, IntegrationAdapter<any>>();

export function registerAdapter(adapter: IntegrationAdapter<any>): void {
  adapters.set(adapter.provider, adapter);
}

for (const adapter of [
  openAiAdapter, zohoAdapter, whatsappAdapter, customHttpAdapter,
  gmailAdapter, googleMapsAdapter, googleSearchAdapter, apflowAdapter,
  ...portalAdapters,
]) {
  registerAdapter(adapter);
}

export function adapterProviders(): string[] {
  return [...adapters.keys()].sort();
}

function asMode(value: unknown, fallback: DeliveryMode): DeliveryMode {
  return value === 'realtime' || value === 'batch' ? value : fallback;
}

function parseConfig(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function hydrate(row: InstanceRow, provider: string, fallbackMode: DeliveryMode): Promise<ResolvedInstance> {
  const { env } = gatewayContext();
  return {
    id: row.id,
    provider,
    instanceKey: row.instanceKey,
    label: row.label,
    deliveryMode: asMode(row.deliveryMode, fallbackMode),
    baseUrl: row.baseUrl || '',
    config: parseConfig(row.configJson),
    secrets: await decryptSecrets(row.encryptedSecrets, vaultKey(env)),
  };
}

/** Resolve ONE account by name — or the provider's only enabled account.
 *  There is no default: two enabled accounts and no name is an error, never a
 *  guess. A disabled account is never silently used. */
export async function resolveInstance(
  provider: string,
  opts: CallOptions = {},
): Promise<ResolvedInstance> {
  const base = String(provider ?? '').split(':')[0].toLowerCase();
  const manifest = getProviderManifest(base);
  if (!manifest) throw new IntegrationError(base, `unknown provider "${base}"`, 400);
  const { db } = gatewayContext();
  const rev = await cacheRevs(['integrations']).catch(() => 'rev=0');
  const wanted = String(opts.instanceKey ?? '').trim().toLowerCase();

  if (wanted) {
    const row = await cached<InstanceRow | null>(
      `int:inst:${base}:${wanted}:${rev}`, 300_000, () => getByKey(db, base, wanted),
    );
    if (!row) throw new IntegrationError(base, `${manifest.label} has no account named "${wanted}"`, 404);
    if (!row.enabled) throw new IntegrationError(base, `${manifest.label} account "${row.instanceKey}" is disabled`, 409);
    return hydrate(row, base, manifest.defaultDeliveryMode);
  }

  const all = await cached<InstanceRow[]>(
    `int:insts:${base}:${rev}`, 300_000, () => listByProvider(db, base),
  );
  const enabled = all.filter((row) => Number(row.enabled) === 1 || row.enabled === true);
  if (enabled.length === 1) return hydrate(enabled[0], base, manifest.defaultDeliveryMode);
  if (enabled.length === 0) {
    if (!manifest.instanceRequired) {
      // OpenAI-compatible with no account yet: the Settings AI pool answers.
      return {
        id: 'ai-gateway', provider: base, instanceKey: 'gateway', label: manifest.label,
        deliveryMode: 'realtime', baseUrl: '', config: {}, secrets: {},
      };
    }
    throw new IntegrationError(base, `${manifest.label} has no account connected — add one in Integrations`, 404);
  }
  const names = enabled.map((row) => row.instanceKey).join(', ');
  throw new IntegrationError(base, `${manifest.label} has ${enabled.length} accounts — name one of: ${names}`, 400);
}

/** The ONE way any module talks to an outside service. */
export async function call<T = unknown>(provider: string, opts: CallOptions = {}): Promise<T> {
  const raw = String(provider ?? '').trim().toLowerCase();
  const [base, slug] = raw.split(':');
  const manifest = manifestFor(base);
  if (!manifest) throw new IntegrationError(base, `unknown provider "${base}"`, 400);
  if (!manifest.outbound.supported) {
    throw new IntegrationError(base, `${manifest.label} is inbound-only — no outbound call is available`, 400);
  }
  const adapter = adapters.get(base);
  if (!adapter) throw new IntegrationError(base, `no adapter registered for "${base}"`, 501);
  const instance = await resolveInstance(base, { instanceKey: opts.instanceKey || slug || undefined });
  return adapter.connect(instance) as Promise<T>;
}

/** Health probe used by the console's Test button. */
export async function testInstance(provider: string, instanceKey: string): Promise<{ ok: boolean; detail: string }> {
  const client: any = await call(provider, { instanceKey });
  if (typeof client?.ping === 'function') {
    const res = await client.ping();
    return { ok: res?.ok !== false, detail: JSON.stringify(res) };
  }
  if (typeof client?.health === 'function') {
    const health = client.health();
    return { ok: Array.isArray(health) ? health.length > 0 : !!health, detail: `keys: ${client.keyCount ?? 0}` };
  }
  return { ok: true, detail: 'connected' };
}
