// ─────────────────────────────────────────────────────────────────────────────
// routes/app-update.ts — release pipeline nudge for open tabs.
//
// The frontend always verifies against GET /api/app-version (Pages Function
// reading out/version.json). This endpoint only tells connected clients to
// re-check that version immediately after a production deploy/rollback.
// Protected by SHARED_SECRET (runner/release pipeline), never a browser call.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import type { Bindings } from '../context';
import { broadcastLive, LiveEvent, requireSecret } from '../context';
import { readBody } from '../http';

export function registerAppUpdateRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.post('/api/internal/app-update', async (c) => {
    if (!requireSecret(c)) return c.json({ error: 'Unauthorized' }, 401);
    const body = await readBody(c);
    broadcastLive(c, LiveEvent.AppUpdate, {
      buildId: typeof body.buildId === 'string' ? body.buildId.slice(0, 120) : '',
      version: typeof body.version === 'string' ? body.version.slice(0, 60) : '',
    });
    return c.json({ ok: true });
  });
}
