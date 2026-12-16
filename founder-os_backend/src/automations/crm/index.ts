import { logger } from '../../shared/logger';
import { dispatchSummary, listOrders } from '../../modules/crm/store';
import { istToday } from '../../modules/crm/types';

/**
 * CRM — Dispatch floor.
 *
 * The dashboard runs on D1 ROWS (CrmSalesOrder + CrmSoItem), written by
 * Accept on a quotation (local orders) and worked by the dispatch desk through
 * /api/crm/*. There is no KV snapshot any more: the old blob could only be
 * diffed wholesale, which made per-item scheduling, an audit trail and
 * "deleted at source" detection impossible.
 *
 * Orders are local (2026-12-16). Rows mirrored from the retired Zoho sync stay
 * readable history; nothing syncs or writes back to an outside provider.
 *
 * Lifecycle (derived, never set by hand):
 *   unscheduled → partially_scheduled → scheduled → partially_dispatched → dispatched
 *   cancelled (the source said cancelled/void — out of the queues, kept)
 *
 * Department points are still scored, now from the synced status moves inside
 * syncOrders(): +25 new SO (CRM) · +50 confirm (CRM) · +25 material allocated
 * (Procurement) · +50 invoice raised (Accounts) · +50 shipped (Dispatch, or +50
 * full / +25 partial when the floor dispatches it) · +100 payment received
 * (Accounts) · −20 cancelled (charged to the desk holding the order).
 */

export async function handler() {
  // No scheduled sync exists: the floor is fed by Accept on a quotation. The
  // trigger stays so an old /api/trigger/crm call answers instead of 404.
  logger.info('CRM automation triggered — the dispatch floor needs no external sync.');
}

/**
 * Legacy `data()` surface (automation registry + Express callers). Serves the
 * floor straight from D1 — same answer the dashboards get, never a stale blob.
 */
export async function data() {
  const today = istToday();
  const [counts, orders] = await Promise.all([
    dispatchSummary(today),
    listOrders({ view: 'all', limit: 500, today }),
  ]);
  return { today, counts, orders };
}
