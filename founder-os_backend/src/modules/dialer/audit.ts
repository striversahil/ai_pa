// dialer/audit.ts — core_log writes for telecalling calls.
//
// One home for the domain's audit rows; catalogue keys in shared/audit-catalog.ts
// (call.*). A call is a business fact (who spoke to which client, how long, how it
// ended); the recording bytes and live state stay in DeviceCall. `callEntry` builds
// the row — with a STABLE `eventId`, so a replayed sync is deduped by
// `ux_core_log_eventId` rather than appending a twin row — so the bulk sync path
// can join it to its own db.batch() (logStatement). Single calls use the
// best-effort writeLog path.
import { logStatement, writeLog, type EventSource, type LogEntry } from '../../shared/core-log';
import { getD1Database } from '../../shared/prisma-d1';

export interface CallAudit {
  callId: string;
  number?: string;
  customerId?: string;
  agentName?: string;
  agentId?: string;
  durationSec?: number;
  disposition?: string;
  queueId?: string;
  eventType: 'call.logged' | 'call.dispositioned';
  /** Whether the call reached the customer (disposition flag, else call status). */
  connected?: boolean;
  source?: EventSource;
  createdAt?: string;
}

export function callEntry(a: CallAudit): LogEntry {
  return {
    domain: 'call',
    entityType: 'call',
    entityId: String(a.callId),
    refId: a.customerId ? String(a.customerId) : null,
    refLabel: String(a.number ?? ''),
    action: String(a.eventType).split('.')[1],
    eventType: a.eventType,
    actorId: String(a.agentId ?? ''),
    actorName: String(a.agentName ?? ''),
    actorType: a.agentName || a.agentId ? 'USER' : 'SYSTEM',
    source: a.source ?? 'API',
    note: a.disposition ? String(a.disposition) : null,
    // `toValue` carries the connection outcome so "connected calls in a day" is a
    // plain `WHERE toValue='connected'` count, not a config-dependent derivation.
    toValue: a.connected === undefined ? null : a.connected ? 'connected' : 'not_connected',
    qty: Number.isFinite(Number(a.durationSec)) ? Number(a.durationSec) : null,
    changes: {
      ...(a.number ? { number: a.number } : {}),
      ...(a.customerId ? { customerId: a.customerId } : {}),
      ...(a.disposition ? { disposition: a.disposition } : {}),
      ...(a.queueId ? { queueId: a.queueId } : {}),
      ...(a.agentId ? { telecallerId: a.agentId } : {}),
    },
    correlationId: a.customerId ? String(a.customerId) : String(a.callId),
    createdAt: a.createdAt,
    // Stable business identity, so the `ux_core_log_eventId` partial-unique index
    // can dedupe a replay: one call has ONE `call.logged` and one
    // `call.dispositioned:<outcome>` row. The same call id re-synced in the same
    // second (the observed 19-identical-rows burst) now writes nothing after the
    // first. A genuine re-disposition to a different outcome is a different key,
    // so that change is still recorded.
    eventId: `call:${a.callId}:${a.eventType}${a.disposition ? `:${a.disposition}` : ''}`,
  };
}

export async function logCall(a: CallAudit): Promise<void> {
  await writeLog(getD1Database(), callEntry(a));
}

/** Call rows for the bulk sync path: build them, then batch with logStatement. */
export function callStatements(db: D1Database, list: CallAudit[]): D1PreparedStatement[] {
  return list.map((a) => logStatement(db, callEntry(a)));
}
