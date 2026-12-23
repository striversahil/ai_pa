// ── Runner API: nightly data check (03:00 IST, cron-daily-ist.yml) ──────────
//   POST /api/runner/data-health → HealthReport (modules/monitoring/data-health.ts)
// Bearer SHARED_SECRET only; scripts/data-health-runner.js posts it to Slack.
import type { Hono } from 'hono';
import { requireSecret, type Bindings } from '../context';
import { runDataHealth } from '../../modules/monitoring/data-health';

export function registerDataHealthRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.post('/api/runner/data-health', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    return c.json(await runDataHealth(c.env.DB as any));
  });
}
