// integrations-runner.ts — Bearer SHARED_SECRET endpoints for GitHub Actions.
//
import type { Hono } from 'hono';
import { requireSecret } from '../context';
import { readBody } from '../http';
import { claimBatch, getRow, markFailed } from '../../modules/ingestion/store';
import { processIngestedRow } from '../../modules/ingestion/processor';
export function registerIntegrationsRunnerRoutes(app: Hono<{ Bindings: any }>): void {
  app.post('/api/runner/ingestion/claim', async (c) => {
    if (!requireSecret(c)) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const rows = await claimBatch(c.env.DB, {
      limit: Number(body?.limit ?? 50),
      source: body?.source ? String(body.source) : undefined,
      mode: body?.mode ? String(body.mode) : undefined,
    });
    return c.json({ rows: rows.map((row) => ({
      id: row.id, source: row.source, instanceKey: row.instanceKey,
      eventType: row.eventType, deliveryMode: row.deliveryMode,
      retryCount: row.retryCount, rawPayload: row.rawPayload,
    })) });
  });

  app.post('/api/runner/ingestion/ack', async (c) => {
    if (!requireSecret(c)) return c.json({ error: 'unauthorized' }, 401);
    const body = await readBody(c);
    const results = Array.isArray(body?.results) ? body.results : [];
    let processed = 0;
    let failed = 0;
    for (const item of results) {
      const id = String(item?.id ?? '');
      if (!id || !(await getRow(c.env.DB, id))) { failed += 1; continue; }
      if (item?.error) {
        await markFailed(c.env.DB, id, String(item.error));
        failed += 1;
        continue;
      }
      const outcome = await processIngestedRow({ db: c.env.DB, env: c.env }, id);
      if (outcome.ok) processed += 1;
      else failed += 1;
    }
    return c.json({ processed, failed });
  });
}
