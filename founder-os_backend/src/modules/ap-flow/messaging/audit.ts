import { logInBatch } from '../../../shared/core-log';

export async function record(db: any, actorId: string, entityId: string, operation: string, statements: any[], details = {}) {
  const results = await db.batch(logInBatch(db, statements, {
    domain: 'messaging', entityType: 'ap_flow', entityId, action: 'messaging.changed', eventType: 'messaging.changed',
    actorType: actorId ? 'USER' : 'SYSTEM', actorId, source: actorId ? 'UI' : 'CRON', changes: { operation, ...details },
  }));
  return results[0]?.meta?.changes;
}
