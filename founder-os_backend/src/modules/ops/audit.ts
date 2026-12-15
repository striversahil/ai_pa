// modules/ops/audit.ts — the ops domain's audit emitters.
//
// Authoring or backfilling a coverage is itself a business event (§12.4), so it
// rides core_log with the rule write. The entries are built here (one emitter
// per write path, the house pattern) and executed by `commit()` — which is what
// makes the rule, its version snapshot, the coverage row and the ledger row one
// atomic D1 batch.
import type { LogEntry } from '../../shared/core-log';
import type { Rule } from './rules';

/** A rule was created or edited (an edit appends a version, never mutates). */
export function ruleSavedEntry(rule: Rule, actorId: string, created: boolean): LogEntry {
  return {
    domain: 'rule',
    entityType: 'event_rule',
    entityId: rule.id,
    action: created ? 'created' : 'updated',
    eventType: created ? 'rule.created' : 'rule.updated',
    refId: rule.eventType,
    refLabel: rule.name,
    actorId,
    actorType: 'USER',
    source: 'API',
    changes: {
      eventType: rule.eventType,
      conditionHash: rule.conditionHash,
      priority: rule.priority,
      version: rule.version,
      enabled: rule.enabled,
      actions: rule.actions.map((a) => a.kind),
    },
  };
}

/** A one-shot silent backfill resolved historical unmatched rows (§6.4). */
export function ruleBackfilledEntry(rule: Rule, actorId: string, result: { scanned: number; resolved: number }): LogEntry {
  return {
    domain: 'rule',
    entityType: 'event_rule',
    entityId: rule.id,
    action: 'backfilled',
    eventType: 'rule.backfilled',
    refId: rule.eventType,
    actorId,
    actorType: 'USER',
    source: 'API',
    changes: { eventType: rule.eventType, conditionHash: rule.conditionHash, scanned: result.scanned, resolved: result.resolved },
  };
}