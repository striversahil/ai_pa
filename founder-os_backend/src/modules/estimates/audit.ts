// estimates/audit.ts — core_log writes for the estimate lifecycle.
//
// One home for the domain's audit rows: the status machine (status-sync.ts) and
// the follow-up writer (follow-up.ts) call these; nothing else builds an estimate
// LogEntry by hand. Catalogue keys live in shared/audit-catalog.ts (estimate.*).
// Writes are best-effort (writeLog never throws) — an audit hiccup must never
// fail a status sync, which already committed its own row.
import { writeLog, type EventSource } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

/** Accepted/confirmed both read as the won act; declined as the lost act. */
const EVENT_BY_STATUS: Record<string, string> = {
  accepted: 'estimate.accepted',
  confirmed: 'estimate.accepted',
  declined: 'estimate.declined',
  sent: 'estimate.sent',
};

export async function logEstimateStatus(a: {
  estimateId: string;
  estimateNumber?: string;
  from: string;
  to: string;
  actorName?: string;
  source?: EventSource;
  note?: string;
}): Promise<void> {
  const to = String(a.to ?? '').toLowerCase();
  const eventType = EVENT_BY_STATUS[to] ?? 'estimate.status_changed';
  await writeLog(getD1Database(), {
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
  });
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
