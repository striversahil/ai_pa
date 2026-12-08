// ai-gateway/headers.ts — ONE place the console turns a provider's default
// headers (OpenAI-compatible SDK `default_headers`) between the operator's
// textarea and the object the API stores.
// Related: founder-os_backend/src/shared/ai-gateway-parts/pure.ts#normalizeProviderHeaders
// owns the server rule (limits + the auth/transport names it refuses).

import type { AiProviderInfo } from "./types";

/** One provider may carry this many default headers (server cap). */
export const AI_HEADERS_MAX = 20;

/** Parse a `Name: value` textarea: one header per line, `#` lines and blanks
 *  skipped, the first colon splits, repeats (last wins) collapsed. */
export function parseHeaders(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw || raw.startsWith("#")) continue;
    const i = raw.indexOf(":");
    if (i <= 0) continue;
    const name = raw.slice(0, i).trim();
    const value = raw.slice(i + 1).trim();
    if (!name || !value) continue;
    out[name] = value;
    if (Object.keys(out).length >= AI_HEADERS_MAX) break;
  }
  return out;
}

/** Textarea text for a stored provider: one `Name: value` line per header. */
export function formatHeaders(p: Pick<AiProviderInfo, "headers">): string {
  return Object.entries(p.headers ?? {}).map(([k, v]) => `${k}: ${v}`).join("\n");
}
