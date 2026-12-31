// Worker-only API v1 client. The console never accepts arbitrary paths or bodies.
import { gatewayContext } from '../context';
import { manifestFor } from '../manifest';
import { IntegrationError, type IntegrationAdapter, type ResolvedInstance } from '../types';
import { recordCall } from '../audit';

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
type Options = {
  query?: Record<string, string | number>;
  body?: Record<string, unknown> | FormData;
  idempotencyKey?: string;
  binary?: boolean;
};

export const apflowBase = manifestFor('ap_flow')!.defaultBaseUrl!;
export function isolated(env: Record<string, unknown>) {
  return !!env.STAGING_PROXY_SECRET || String(env.AUTH_PUBLIC_ORIGIN || '').includes('staging');
}

export function apflowError(message: string, status = 409): never {
  throw new IntegrationError('ap_flow', message, status);
}

export function resourceId(id: string) {
  if (!/^[a-zA-Z0-9_:-]{1,180}$/.test(id)) apflowError('Invalid ap_flow resource ID', 400);
  return encodeURIComponent(id);
}

export function apflowClient(instance: ResolvedInstance) {
  const { db, env } = gatewayContext();
  const operations = manifestFor('ap_flow')!.outbound.operations!;
  async function request<T = any>(method: Method, path: string, opts: Options = {}): Promise<T> {
    if (isolated(env)) apflowError('Live ap_flow calls are disabled on staging', 403);
    const parts = path.split('/');
    if (!operations.includes(parts[0]) || parts.some(part => !/^(?:[\w-]|%3A)+$/.test(part))) {
      apflowError('Unsupported ap_flow operation', 400);
    }
    if (!instance.secrets.apiKey) apflowError('Re-enter the ap_flow API key in Connections');
    const rawBase = String(instance.baseUrl || apflowBase).replace(/\/+$/, '');
    const base = rawBase === 'https://ap-flow.connect-bui2.workers.dev' ? `${rawBase}/api/v1` : rawBase;
    const url = new URL(`${base}/${path}`);
    for (const [key, val] of Object.entries(opts.query || {})) url.searchParams.set(key, String(val));
    const headers = new Headers({ authorization: `Bearer ${instance.secrets.apiKey}` });
    if (method !== 'GET') headers.set('Idempotency-Key', opts.idempotencyKey || crypto.randomUUID());
    const form = opts.body instanceof FormData;
    if (opts.body && !form) headers.set('Content-Type', 'application/json');
    const start = Date.now();
    let status = 0;
    try {
      const init: RequestInit = {
        method, headers, redirect: 'manual', signal: AbortSignal.timeout(20000),
        body: form ? opts.body as FormData : opts.body ? JSON.stringify(opts.body) : undefined,
      };
      // Same-account workers.dev fetches are blocked before reaching ap-flow.
      // Production uses the AP_FLOW service binding; local/Node keeps fetch.
      const binding = (env as { AP_FLOW?: { fetch(request: Request): Promise<Response> } }).AP_FLOW;
      const res = binding
        ? await binding.fetch(new Request(url, init))
        : await fetch(url, init);
      status = res.status;
      if (status >= 300 && status < 400) apflowError('ap_flow returned an unexpected redirect', 502);
      if (!res.ok) {
        const reason = status === 401 ? 'Check the API key' : status === 403 ? 'Missing permission' :
          status === 429 ? 'Rate limited; retry later' : 'Request failed';
        apflowError(`ap_flow: ${reason} (HTTP ${status})`, status >= 400 && status < 500 ? status : 502);
      }
      if (opts.binary) return res as T;
      const envelope: any = await res.json();
      if (!envelope || !('data' in envelope)) apflowError('Unexpected ap_flow response', 502);
      return envelope.data;
    } catch (error) {
      if (error instanceof IntegrationError) throw error;
      status = 0;
      return apflowError('Could not reach ap_flow or read its response', 502);
    } finally {
      const operation = parts.map((p, i) => !i || /^[a-z-]{1,25}$/.test(p) ? p : ':id').join('/');
      await recordCall(db, instance.id, `${method} ${operation}`, status, Date.now() - start);
    }
  }
  async function ping() {
    const { api_key } = await request('GET', 'me');
    if (!Array.isArray(api_key?.scopes)) apflowError('Missing ap_flow key permissions', 502);
    return { ok: true, scopes: api_key.scopes as string[] };
  }
  return {
    request, ping,
    leads: { get: (id: string) => request('GET', `leads/${resourceId(id)}`) },
    conversations: { messages: (id: string) => request('GET', `conversations/${resourceId(id)}/messages`) },
    whatsapp: { sendTemplate: (body: Record<string, unknown>, idempotencyKey: string) =>
      request('POST', 'whatsapp/messages/template', { body, idempotencyKey }) },
  };
}

export type ApflowClient = ReturnType<typeof apflowClient>;
export const apflowAdapter: IntegrationAdapter<ApflowClient> = {
  provider: 'ap_flow', async connect(instance) { return apflowClient(instance); },
};
