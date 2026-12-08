// intake-chain.ts — single AI gateway chain, single source of truth.
//
// The chain IS the Setting `ai:providers` list order (root-managed in the
// Settings UI), and nothing else — env keys are ignored (founder decision
// 2026-11-27). One provider may list several models: every model is its own
// leg, and the gateway rotates them inside the provider block by the same
// `ai:strategy` it uses for keys. Every AI caller — copilot chat, enquiry
// extraction, vision intake, catalogue lookup, runners via POST
// /api/ai/complete — walks this one chain with the same sticky sessionKey.
// No per-task providers, no relay lanes, no paid-leg special-casing.
import { getGateway } from './ai-gateway';
import { getAppSettings, parseAiProvidersJson } from './app-settings';

export interface AiLeg {
  provider: string;
  model?: string;
}

/**
 * Ordered legs for one AI turn — ONE leg per (provider, model). Provider
 * blocks keep the Setting order (the chain's failover across APIs); inside
 * a block the provider's models are ordered by the gateway strategy
 * (`ai:strategy`; a sticky `sessionKey` pins the leading model).
 * forceProvider pins a single provider (bulk backfills — no failover); an
 * unknown/unhealthy pin resolves to [] so the caller skips instead of
 * serving a substituted provider.
 */
export async function resolveAiChain(
  env: Record<string, unknown>,
  forceProvider?: string,
  sessionKey?: string,
): Promise<AiLeg[]> {
  let health: Array<{ provider?: string; enabled?: boolean; allowed?: boolean; cooldownUntil?: number }> = [];
  let order: Array<{ id: string; models: string[] }> = [];
  let gw: ReturnType<typeof getGateway> | null = null;
  try {
    gw = getGateway(env as any);
    let settings: Record<string, string> = {};
    try {
      settings = await getAppSettings();
      gw.configureFromSettings(settings as any);
    } catch { /* settings unavailable: no legs */ }
    health = gw.health();
    const cfg = parseAiProvidersJson(String(settings?.['ai:providers'] ?? ''));
    if (cfg) {
      // A provider switched off in Settings contributes no legs. Its keys stay
      // registered (toggling back on is instant), but a leg must never be
      // built from a disabled provider: when its key is cooling, `select()`
      // can otherwise borrow the next provider's key and send this provider's
      // model slug with it (free slug + paid key = 404 + paid-provider
      // quarantine, production 2026-12-08).
      order = cfg.providers
        .filter((p) => p.enabled !== false)
        .map((p) => ({ id: p.id, models: p.models?.length ? p.models : [p.model] }));
    }
  } catch {
    return [];
  }
  if (!gw) return [];
  const now = Date.now();
  const usable = new Set(
    health.filter((h) => h?.provider && h.enabled !== false && h.allowed !== false && (h.cooldownUntil ?? 0) <= now)
      .map((h) => String(h.provider)),
  );
  if (usable.size === 0) return [];
  const modelsOf = new Map(order.map((o) => [o.id, o.models]));
  if (forceProvider) {
    const f = String(forceProvider).trim();
    if (!f || !usable.has(f)) return [];
    return gw.orderModels(f, modelsOf.get(f) ?? [], sessionKey)
      .map((m) => ({ provider: f, ...(m ? { model: m } : {}) }));
  }
  const legs: AiLeg[] = [];
  for (const o of order) {
    if (!usable.has(o.id)) continue;
    for (const m of gw.orderModels(o.id, o.models, sessionKey)) legs.push({ provider: o.id, ...(m ? { model: m } : {}) });
  }
  return legs;
}
