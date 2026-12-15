// ─────────────────────────────────────────────────────────────────────────────
// routes/events.ts — live WebSocket events via EventHub Durable Object.
//
// The socket is tagged with the viewer's scope (`user:<authUserId>` and
// `emp:<employeeKey>`) so a tagged broadcast reaches only that person's tabs
// (§11.3). An untagged broadcast still fans out to everyone (legacy dashboards).
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import type { Bindings } from '../context';
import { getViewerMe } from '../viewer';
import { resolveEmployeeKey, viewerTags } from '../../modules/ops/identity';

export function registerEventsRoute(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/events', async (c) => {
    const ns = c.env.EVENT_HUB;
    if (!ns) return c.text('EVENT_HUB not bound', 500);

    // Resolve the viewer (memoised; the auth gate already ran) and derive tags.
    let tags: string[] = [];
    try {
      const me = await getViewerMe(c);
      if (me) {
        const employeeKey = await resolveEmployeeKey(c.env.DB, me).catch(() => '');
        tags = viewerTags(me, employeeKey);
      }
    } catch {
      /* an untagged socket is still valid (legacy behaviour) */
    }

    const qs = tags.map((t) => `tag=${encodeURIComponent(t)}`).join('&');
    const stub = ns.get(ns.idFromName('global'));
    return stub.fetch(
      new Request(`https://hub/stream${qs ? `?${qs}` : ''}`, {
        headers: c.req.raw.headers,
      }),
    );
  });
}