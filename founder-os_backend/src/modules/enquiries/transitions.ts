// Derive events from the version that won the optimistic write, never a stale
// PATCH echo. A replacement price counts, removal and reordering do not.
interface Snapshot {
  procurementSubmittedAt?: string;
  sentRevisionAt?: string;
  rateStatus?: string;
  items?: Array<{ lineId?: string; rates?: Array<{ vendor?: string; rate?: number }> }>;
}

function quotes(row: Snapshot) {
  return (row.items ?? []).flatMap((line, i) => (line.rates ?? []).map(r =>
    JSON.stringify([line.lineId || i, r.vendor?.trim(), Number(r.rate)])));
}

export function enquiryTransitions(before: Snapshot, after: Snapshot): string[] {
  const events = ['enquiry.updated'];
  if (!before.procurementSubmittedAt && after.procurementSubmittedAt) events.push('enquiry.concluded');
  if (!before.sentRevisionAt && after.sentRevisionAt) events.push('enquiry.reopened');
  const previous = new Set(quotes(before));
  if (quotes(after).some(key => !previous.has(key))) events.push('enquiry.rates_received');
  if (before.rateStatus && before.rateStatus !== 'rate_pending' && after.rateStatus === 'rate_pending') {
    events.push('enquiry.sent_for_rates');
  }
  return events;
}
