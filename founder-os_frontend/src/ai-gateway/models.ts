// ai-gateway/models.ts — ONE place the console turns a provider's model list
// (and the textarea operators type) into the ordered array the API stores.
// mirror: founder-os_backend/src/shared/app-settings.ts#normalizeProviderModels
import type { AiProviderInfo } from "./types";

/** One provider may list this many models (server cap). */
export const AI_MODELS_MAX = 12;

/** Parse a models textarea: one per line (commas also accepted), order kept,
 * blanks and repeats dropped, capped at the server maximum. */
export function parseModels(text: string): string[] {
  const out: string[] = [];
  for (const m of String(text ?? "").split(/[,\n]/)) {
    const v = m.trim();
    if (!v || out.includes(v)) continue;
    out.push(v);
    if (out.length >= AI_MODELS_MAX) break;
  }
  return out;
}

/** Effective list of a stored provider: `models` when present, else the
 * legacy single `model`. Always non-empty for a valid provider. */
export function effectiveModels(p: AiProviderInfo): string[] {
  return p.models?.length ? p.models : [p.model];
}
