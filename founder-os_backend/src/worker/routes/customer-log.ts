// customer-log.ts — the Customer Master audit trail (founder request 2026-12-08).
// Every change to a client — editor saves, approved change requests, field-
// report updates, business-history appends — is a `core_log` row with
// domain 'master-data' and entityId = the customer id (mig 0218). Read-only.
import type { Hono } from 'hono';
import type { Bindings } from '../context';
import { listEntityTrail } from '../../shared/core-log';
import { writeError } from '../http';
import { requireRecordView } from './master-data-access';

export function registerCustomerLogRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ONE client trail: every core_log row about this client — edits, change
  // requests, business-history appends, calls, field visits — across all
  // domains, resolved by entityId / refId / correlationId. The founder rule:
  // client interaction + audit is streamed from core_log, never a second table.
  app.get('/api/master-data/customers/:id/log', async (c) => {
    try {
      const id = c.req.param('id');
      await requireRecordView(c, id);
      const rows = await listEntityTrail(c.env.DB, id, {
        limit: Number(c.req.query('limit') ?? 50), before: c.req.query('before') ?? '',
      });
      return c.json({ rows });
    } catch (e) {
      return writeError(c, e, 'could not load the audit trail');
    }
  });
}
