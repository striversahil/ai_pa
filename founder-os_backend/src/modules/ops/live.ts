// modules/ops/live.ts — env-based, tag-scoped EventHub broadcast.
//
// `broadcastLive(c, …)` in live.ts needs a Hono context (it marks the request
// as "already broadcast" and uses c.executionCtx). The dispatcher and cron run
// without a Hono context, so they use this helper: it talks to the same global
// EventHub Durable Object directly and tags the frame so the DO routes it to the
// right sockets only.
export interface LiveTarget {
  /** Tag(s) to deliver to. Empty/omitted = every connected socket (legacy). */
  tags?: string[];
}

/**
 * Fire a tagged live event. Never throws and never blocks the caller: when a
 * waitUntil is supplied the DO fetch rides it, otherwise it is fire-and-forget.
 */
export function broadcastToEnv(
  env: any,
  type: string,
  extra: Record<string, unknown> = {},
  opts: LiveTarget & { waitUntil?: (p: Promise<unknown>) => void } = {},
): void {
  try {
    const ns = env?.EVENT_HUB;
    if (!ns || typeof ns.idFromName !== 'function') return;
    const stub = ns.get(ns.idFromName('global'));
    const tags = (opts.tags ?? []).map((t) => String(t || '').trim()).filter(Boolean);
    const payload: Record<string, unknown> = { type, ...extra };
    if (tags.length) payload.__tags = tags;
    const p = stub
      .fetch(new Request('https://hub/broadcast', { method: 'POST', body: JSON.stringify(payload) }))
      .catch(() => {});
    if (opts.waitUntil) opts.waitUntil(p);
    else void p;
  } catch {
    /* a live hint must never break the write */
  }
}