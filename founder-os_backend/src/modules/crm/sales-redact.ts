// modules/crm/sales-redact.ts — sales-safe projection of a dispatch order.
//
// The Sales → Dispatch view (SalesDispatchPanel) shows statuses, dates and
// lines; it must never expose the CRM floor's internal notes, delay reasons,
// cancel reason or audit trail. Redaction is enforced on the server: a
// telecalling-only reader cannot bypass it by calling /api/crm/orders without
// `surface=sales` — `isSalesSurface` is true for that flag OR any non-manager.
// The CRM dispatch floor (managers) keeps the full row.
import type { CrmOrderRow } from './types';

export function redactOrderForSales<
  T extends CrmOrderRow & { events?: unknown[]; proofs?: unknown[] },
>(order: T): T {
  const out: any = {
    ...order,
    soDelayReason: null,
    dispatchNote: '',
    dispatchRefNo: '',
    dispatchCategory: '',
    dispatchMethod: '',
    dispatchRemarks: '',
    localCancelReason: null,
    localCancelledBy: null,
  };
  if (Array.isArray(order.items)) {
    out.items = order.items.map((it) => ({ ...it, delayReason: null }));
  }
  if (Array.isArray(order.events)) out.events = [];
  return out as T;
}

export function isSalesSurface(
  viewer: { isManager?: boolean } | null | undefined,
  surface: unknown,
): boolean {
  return String(surface ?? '') === 'sales' || !viewer?.isManager;
}
