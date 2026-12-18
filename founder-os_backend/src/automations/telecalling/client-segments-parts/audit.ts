// audit.ts — core_log entries for Sales Controller client category changes.
// Callers batch the returned entry with their own write via logInBatch().
import type { LogEntry } from "../../../shared/core-log";
import type { ClientSegmentKind } from "./types";

export function typeRuleEntry(
  base: string, before: string, after: string, by: string, byName: string,
): LogEntry {
  return {
    domain: 'master-data', entityType: 'customer-type', entityId: base, refLabel: base,
    action: 'type-category-changed', eventType: 'customer.type_category_changed',
    actorId: String(by ?? ''), actorName: String(byName ?? ''), source: 'UI',
    changes: { fields: ['segment'], before: { segment: before || 'unset' }, after: { segment: String(after || 'unset') }, typeBase: base },
  };
}

export function manualSegmentEntry(opts: {
  key: string; displayName: string; segment: ClientSegmentKind; masterId: string;
  previous: any; by: string; byName: string;
}): LogEntry {
  const { key, displayName, segment, masterId, previous, by, byName } = opts;
  return {
    domain: 'master-data', entityType: masterId ? 'customer' : 'client-segment',
    entityId: masterId || key, refId: masterId || null, refLabel: displayName || key,
    action: 'segment-changed', eventType: 'customer.segment_changed',
    actorId: String(by ?? ''), actorName: String(byName ?? ''), source: 'UI',
    changes: {
      fields: ['segment'], before: { segment: String(previous?.segment || 'unset') },
      after: { segment: String(segment || 'unset') }, clientKey: key, masterCustomerId: masterId,
    },
  };
}
