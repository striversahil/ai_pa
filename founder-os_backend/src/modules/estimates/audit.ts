// estimates/audit.ts — core_log entries for the estimate lifecycle.
//
// One home for the domain's audit rows. `estimateStatusEntry` returns the entry
// so the status machine can commit it in the SAME atomic batch as the Estimate
// update (the shim's batchedUpdate, P1-4); `logEstimateStatus` stays as the
// best-effort standalone writer for the Postgres/Express fallback and dual-runtime.
// Catalogue keys live in shared/audit-catalog.ts (estimate.*).
import { writeLog, type EventSource, type LogEntry } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

/** Accepted/confirmed both read as the won act; declined as the lost act. */
const EVENT_BY_STATUS: Record<string, string> = {
  accepted: 'estimate.accepted',
  confirmed: 'estimate.accepted',
  declined: 'estimate.declined',
  sent: 'estimate.sent',
};

export interface EstimateStatusInput {
  estimateId: string;
  estimateNumber?: string;
  from: string;
  to: string;
  actorName?: string;
  source?: EventSource;
  note?: string;
}

/** The ONE place an estimate status transition's core_log entry is shaped. */
export function estimateStatusEntry(a: EstimateStatusInput): LogEntry {
  const to = String(a.to ?? '').toLowerCase();
  const eventType = EVENT_BY_STATUS[to] ?? 'estimate.status_changed';
  return {
    domain: 'estimate',
    entityType: 'estimate',
    entityId: String(a.estimateId),
    refLabel: String(a.estimateNumber ?? ''),
    action: eventType.split('.')[1],
    eventType,
    actorName: String(a.actorName ?? ''),
    actorType: a.actorName ? 'USER' : 'SYSTEM',
    source: a.source ?? 'ZOHO',
    fromValue: a.from || null,
    toValue: a.to || null,
    note: a.note ?? null,
    correlationId: String(a.estimateId),
  };
}

/** Best-effort standalone write (never throws). Prefer estimateStatusEntry + batchedUpdate. */
export async function logEstimateStatus(a: EstimateStatusInput): Promise<void> {
  await writeLog(getD1Database(), estimateStatusEntry(a));
}

export async function logEstimateFollowUp(a: {
  estimateId: string;
  author: string;
  text: string;
  createdAt: string;
}): Promise<void> {
  await writeLog(getD1Database(), {
    domain: 'estimate',
    entityType: 'estimate',
    entityId: String(a.estimateId),
    action: 'followup',
    eventType: 'estimate.followup_added',
    actorName: String(a.author ?? ''),
    actorType: a.author ? 'USER' : 'UNKNOWN',
    source: 'UI',
    note: String(a.text ?? '').slice(0, 2000),
    correlationId: String(a.estimateId),
    createdAt: a.createdAt,
  });
}

/** A new estimate row landed (Zoho ingest / future app create). */
export async function logEstimateCreated(a: {
  estimateId: string;
  estimateNumber?: string;
  customerName?: string;
  source?: EventSource;
}): Promise<void> {
  await writeLog(getD1Database(), {
    domain: 'estimate',
    entityType: 'estimate',
    entityId: String(a.estimateId),
    refLabel: String(a.estimateNumber || a.customerName || ''),
    action: 'created',
    eventType: 'estimate.created',
    actorType: 'INTEGRATION',
    source: a.source ?? 'ZOHO',
    note: a.customerName ? String(a.customerName).slice(0, 300) : null,
    correlationId: String(a.estimateId),
  });
}