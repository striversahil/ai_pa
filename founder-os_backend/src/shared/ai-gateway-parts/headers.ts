// ai-gateway-parts/headers.ts — the provider default-headers rule (the
// OpenAI-compatible SDK's `default_headers`). Pure + sync: no io, no fetch;
// pure.ts re-exports it so `ai-gateway.ts` keeps one public surface.

/** A base URL already naming the endpoint keeps it: registerProvider appends
 *  /chat/completions to a plain base, and an operator who pasted the full
 *  endpoint ("…/deepai_code/chat/completions") must not get it doubled. */
export function providerEndpoint(baseURL: string): string {
  const url = String(baseURL ?? '').trim().replace(/\/+$/, '');
  return /\/(chat\/completions|completions|responses|messages)$/i.test(url) ? url : url + '/chat/completions';
}

/** Decisions endpoint for a provider base URL (OpenRouter `/api/v1/decisions`). */
export function decisionsEndpoint(baseURL: string): string {
  const url = String(baseURL ?? '').trim().replace(/\/+$/, '');
  if (/\/decisions$/i.test(url)) return url;
  if (/\/chat\/completions$/i.test(url)) return url.replace(/\/chat\/completions$/i, '/decisions');
  return url + '/decisions';
}

/** One provider may carry this many default headers (server cap). */
export const AI_HEADERS_MAX = 20;
const AI_HEADER_NAME_RE = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/;
const AI_HEADER_VALUE_MAX = 1000;
/** Headers the gateway owns. Key rotation IS the Authorization header, so an
 * operator header can never replace it; the transport set is set by fetch. */
const AI_HEADERS_OWNED = new Set([
  'authorization', 'content-type', 'content-length', 'host', 'connection',
  'transfer-encoding', 'upgrade', 'accept-encoding',
]);

/**
 * Normalize a provider's default headers (OpenAI SDK `default_headers`): the
 * exact HTTP headers every request to that provider carries, for gateways that
 * want X-Title / HTTP-Referer / api-key style extras. Blank input = none.
 * Throws on an owned/unsafe header so the write fails loudly (never silently
 * drops what the operator typed).
 */
export function normalizeProviderHeaders(input: unknown): Record<string, string> | undefined {
  if (input == null) return undefined;
  if (typeof input !== 'object' || Array.isArray(input)) throw new Error('headers must be an object');
  const out: Record<string, string> = {};
  for (const [rawName, rawValue] of Object.entries(input as Record<string, unknown>)) {
    const name = String(rawName ?? '').trim();
    const value = String(rawValue ?? '').trim();
    if (!name && !value) continue;
    if (!AI_HEADER_NAME_RE.test(name)) throw new Error(`headers: bad name "${name.slice(0, 40)}"`);
    const lower = name.toLowerCase();
    if (AI_HEADERS_OWNED.has(lower)) {
      throw new Error(`headers: "${name}" is owned by the gateway (auth + transport)`);
    }
    if (!value) continue;
    if (value.length > AI_HEADER_VALUE_MAX) throw new Error(`headers: "${name}" value too long`);
    if (/[\r\n]/.test(value)) throw new Error(`headers: "${name}" value must be one line`);
    out[name] = value;
    if (Object.keys(out).length > AI_HEADERS_MAX) throw new Error(`headers: max ${AI_HEADERS_MAX}`);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
