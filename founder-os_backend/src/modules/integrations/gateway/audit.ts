// Transport telemetry only: no URLs, query parameters, bodies or credentials.
import { listLogs, logInBatch, writeLog } from '../../../shared/core-log';
import type { SqlDb, SqlStatement } from './types';

const domain = 'integration-api';

export async function subscriptionAudit(db: SqlDb, update: SqlStatement, entityId: string, actorId: string, rotated: boolean) {
  const batch = logInBatch(db as any, [update as any], {
    domain: 'integrations', entityType: 'hlp_integration_instance', entityId,
    actorId, actorType: 'USER', source: 'UI', action: 'integration.secured', eventType: 'integration.secured',
    changes: { provider: 'ap_flow', operation: rotated ? 'rotate' : 'connect' },
  });
  const [result] = await db.batch!(batch as any) as unknown[];
  return result;
}

export function recordCall(db: SqlDb, entityId: string, operation: string, status: number, duration: number) {
  return writeLog(db as any, {
    domain, entityType: 'hlp_integration_instance', entityId, actorType: 'INTEGRATION', source: 'API',
    action: 'integration.requested', eventType: 'integration.requested', changes: { operation, status, duration },
  });
}

export async function recentCalls(db: SqlDb, entityId: string) {
  const rows = await listLogs(db as any, { domain, entityId, limit: 25 });
  return rows.map(({ createdAt, changes }) => ({ createdAt, ...changes }));
}
