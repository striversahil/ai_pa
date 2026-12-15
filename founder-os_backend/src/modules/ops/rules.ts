// modules/ops/rules.ts — the authored rule store + first-match-wins evaluation.
//
// One rule = one classification key = one `hlp_log_coverage` row keyed by
// (eventType, conditionHash) (§6.2). The dispatcher READS these; the Admin
// console WRITES them — one store, never a second rule system (§12.4).
//
// The action set is deliberately closed and grows only when the engine can
// honour the action: Phase 3 shipped `ignore | notify`, Phase 4 adds `task`.
// SLA, escalation and external channels land in Phase 5–7. Validation rejects
// an action the engine cannot execute, so a rule can never silently swallow work.
import { isTriageEligible } from '../../shared/audit-catalog';
import {
  canonicalCondition,
  conditionHash,
  validateCondition,
  type Condition,
} from './conditions';

export type RuleActionKind = 'ignore' | 'notify' | 'task';
export const RULE_ACTION_KINDS: readonly RuleActionKind[] = ['ignore', 'notify', 'task'];

export interface RuleAction {
  kind: RuleActionKind;
  params?: Record<string, unknown>;
}

export interface Rule {
  id: string;
  eventType: string;
  name: string;
  priority: number;
  enabled: boolean;
  continueMatch: boolean;
  condition: Condition;
  conditionHash: string;
  version: number;
  note: string;
  createdAt: string;
  updatedAt: string;
  actions: RuleAction[];
}

const RULE_COLS =
  'id, eventType, name, priority, enabled, continueMatch, conditionJson, conditionHash, version, note, createdAt, updatedAt';

export function newRuleId(): string {
  const g: any = globalThis as any;
  if (g.crypto?.randomUUID) return g.crypto.randomUUID();
  return `r-${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 10)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function safeJson<T>(raw: unknown, fallback: T): T {
  try {
    const v = JSON.parse(String(raw ?? ''));
    return v && typeof v === 'object' ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}

function rowToRule(r: any, actions: RuleAction[]): Rule {
  return {
    id: String(r.id),
    eventType: String(r.eventType ?? ''),
    name: String(r.name ?? ''),
    priority: Number(r.priority ?? 100) || 0,
    enabled: Number(r.enabled ?? 1) !== 0,
    continueMatch: Number(r.continueMatch ?? 0) !== 0,
    condition: safeJson<Condition>(r.conditionJson, {}),
    conditionHash: String(r.conditionHash ?? ''),
    version: Number(r.version ?? 1) || 1,
    note: String(r.note ?? ''),
    createdAt: String(r.createdAt ?? ''),
    updatedAt: String(r.updatedAt ?? ''),
    actions,
  };
}

// ── Triage eligibility (the whitelist that keeps the queue honest, §6.1/§12.5) ──

/** Re-exported so the dispatcher has one import surface for ops concerns. */
export { isTriageEligible };

// ── Load + match ────────────────────────────────────────────────────────────

/** Enabled rules for one eventType, precedence order (priority ASC, oldest first). */
export async function loadRulesForEventType(db: any, eventType: string): Promise<Rule[]> {
  if (!db?.prepare) return [];
  const res: any = await db
    .prepare(`SELECT ${RULE_COLS} FROM hlp_event_rule WHERE eventType = ? AND enabled = 1 ORDER BY priority ASC, createdAt ASC, id ASC`)
    .bind(String(eventType ?? ''))
    .all();
  const rows = ((res?.results ?? []) as any[]);
  if (!rows.length) return [];
  const ids = rows.map((r) => `'${String(r.id).replace(/'/g, "''")}'`);
  const actRes: any = await db
    .prepare(`SELECT ruleId, kind, paramsJson, ord FROM hlp_event_rule_action WHERE ruleId IN (${ids.join(',')}) ORDER BY ord ASC`)
    .all();
  const byRule = new Map<string, RuleAction[]>();
  for (const a of ((actRes?.results ?? []) as any[])) {
    const list = byRule.get(String(a.ruleId)) ?? [];
    if (RULE_ACTION_KINDS.includes(String(a.kind) as RuleActionKind)) {
      list.push({ kind: String(a.kind) as RuleActionKind, params: safeJson<Record<string, unknown>>(a.paramsJson, {}) });
    }
    byRule.set(String(a.ruleId), list);
  }
  return rows.map((r) => rowToRule(r, byRule.get(String(r.id)) ?? []));
}

/** First-match-wins lives in the pure `matching.ts`; re-exported for one import surface. */
export { matchRules, matchTrace } from './matching';

// ── Validation + write statements (atomic with their core_log entry) ─────────

export interface RuleInput {
  id?: string;
  eventType: string;
  name?: string;
  priority?: number;
  enabled?: boolean;
  continueMatch?: boolean;
  condition?: Condition;
  note?: string;
  actions: RuleAction[];
}

/** Returns a human error message, or null when the input is storable. */
export function validateRuleInput(input: RuleInput): string | null {
  if (!String(input?.eventType ?? '').trim()) return 'eventType is required';
  const actions = Array.isArray(input?.actions) ? input.actions : [];
  if (!actions.length) return 'a rule needs at least one action';
  const kinds = actions.map((a) => String(a?.kind ?? ''));
  for (const k of kinds) {
    if (!RULE_ACTION_KINDS.includes(k as RuleActionKind)) {
      return `action '${k}' is not supported yet — SLA, escalation and channel actions land in Phase 5+`;
    }
  }
  if (kinds.includes('ignore') && kinds.length > 1) return "'ignore' must be the only action (it means “this needs no resolution”)";
  for (const a of actions) {
    if (a.kind === 'notify') {
      const ids = (a.params?.employeeIds ?? []) as unknown;
      if (!Array.isArray(ids) || !ids.map((x) => String(x ?? '').trim()).filter(Boolean).length) {
        return 'a notify action needs explicit recipients (recipient strategies land with escalation)';
      }
    }
    if (a.kind === 'task') {
      if (!String(a.params?.assigneeId ?? '').trim()) {
        return 'a task action needs an explicit assignee (recipient strategies land with escalation)';
      }
      const hours = Number(a.params?.dueInHours);
      if (a.params?.dueInHours !== undefined && (!Number.isFinite(hours) || hours <= 0)) {
        return 'a task action’s dueInHours must be a positive number';
      }
      const priority = String(a.params?.priority ?? '').toUpperCase();
      if (priority && !['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(priority)) {
        return `task priority '${priority}' must be LOW, MEDIUM, HIGH or URGENT`;
      }
    }
  }
  const condErr = validateCondition(input?.condition);
  if (condErr) return condErr;
  return null;
}

function decisionOf(actions: RuleAction[]): 'notify' | 'task' | 'ignore' {
  if (actions.some((a) => a.kind === 'task')) return 'task';
  return actions.some((a) => a.kind === 'notify') ? 'notify' : 'ignore';
}

export function normalizeRuleInput(input: RuleInput, existing?: Rule | null): Rule {
  const condition = canonicalCondition(input.condition);
  const priority = Number.isFinite(Number(input.priority)) ? Math.floor(Number(input.priority)) : existing?.priority ?? 100;
  const actions: RuleAction[] = (input.actions ?? []).map((a) => ({
    kind: a.kind,
    params: { ...(a.params ?? {}) },
  }));
  return {
    id: String(input.id || existing?.id || newRuleId()),
    eventType: String(input.eventType).trim(),
    name: String(input.name ?? existing?.name ?? '').trim().slice(0, 120),
    priority,
    enabled: input.enabled === undefined ? existing?.enabled ?? true : !!input.enabled,
    continueMatch: input.continueMatch === undefined ? existing?.continueMatch ?? false : !!input.continueMatch,
    condition,
    conditionHash: conditionHash(condition),
    version: (existing?.version ?? 0) + 1,
    note: String(input.note ?? existing?.note ?? '').slice(0, 500),
    createdAt: existing?.createdAt || nowIso(),
    updatedAt: nowIso(),
    actions,
  };
}

/**
 * The statements that persist a rule AND its derived coverage row. The caller
 * runs them through `commit()` with a `rule.created` / `rule.updated` entry, so
 * the rule, its version snapshot, the coverage and the ledger row commit as one.
 */
export function ruleStatements(db: any, rule: Rule, actorId: string, previous?: Rule | null): D1PreparedStatement[] {
  const stmts: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO hlp_event_rule
           (id, eventType, name, priority, enabled, continueMatch, conditionJson, conditionHash, version, note,
            createdBy, createdAt, updatedBy, updatedAt)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           eventType = excluded.eventType, name = excluded.name, priority = excluded.priority,
           enabled = excluded.enabled, continueMatch = excluded.continueMatch,
           conditionJson = excluded.conditionJson, conditionHash = excluded.conditionHash,
           version = excluded.version, note = excluded.note,
           updatedBy = excluded.updatedBy, updatedAt = excluded.updatedAt`,
      )
      .bind(
        rule.id, rule.eventType, rule.name, rule.priority, rule.enabled ? 1 : 0, rule.continueMatch ? 1 : 0,
        JSON.stringify(rule.condition), rule.conditionHash, rule.version, rule.note, actorId, rule.createdAt, actorId, rule.updatedAt,
      ),
    db.prepare(`DELETE FROM hlp_event_rule_action WHERE ruleId = ?`).bind(rule.id),
  ];
  rule.actions.forEach((a, i) => {
    stmts.push(
      db
        .prepare(`INSERT INTO hlp_event_rule_action (id, ruleId, kind, paramsJson, ord) VALUES (?,?,?,?,?)`)
        .bind(`${rule.id}:${i}`, rule.id, a.kind, JSON.stringify(a.params ?? {}), i),
    );
  });
  stmts.push(
    db
      .prepare(
        `INSERT INTO hlp_event_rule_version (ruleId, version, conditionJson, conditionHash, actionsJson, priority, createdAt, createdBy)
         VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(ruleId, version) DO NOTHING`,
      )
      .bind(rule.id, rule.version, JSON.stringify(rule.condition), rule.conditionHash, JSON.stringify(rule.actions), rule.priority, rule.updatedAt, actorId),
  );
  // Coverage is DERIVED from the rule, so it must track edits exactly:
  //   • the key changed (condition edited) → drop the old decision
  //   • the rule was disabled            → drop the decision (nothing covers it)
  //   • otherwise                        → upsert the new decision
  if (previous && previous.conditionHash !== rule.conditionHash) {
    stmts.push(
      db
        .prepare(`DELETE FROM hlp_log_coverage WHERE eventType = ? AND conditionHash = ?`)
        .bind(previous.eventType, previous.conditionHash),
    );
  }
  if (rule.enabled) stmts.push(coverageStatement(db, rule, actorId));
  else {
    stmts.push(
      db.prepare(`DELETE FROM hlp_log_coverage WHERE eventType = ? AND conditionHash = ?`).bind(rule.eventType, rule.conditionHash),
    );
  }
  return stmts;
}

/** The derived coverage decision — the ladder key the KPI and the queue read. */
export function coverageStatement(db: any, rule: Rule, actorId: string): D1PreparedStatement {
  return db
    .prepare(
      `INSERT INTO hlp_log_coverage (eventType, conditionHash, decision, priority, reviewAt, decidedBy, decidedAt, updatedAt)
       VALUES (?,?,?,?,NULL,?,?,?)
       ON CONFLICT(eventType, conditionHash) DO UPDATE SET
         decision = excluded.decision, priority = excluded.priority,
         decidedBy = excluded.decidedBy, updatedAt = excluded.updatedAt`,
    )
    .bind(rule.eventType, rule.conditionHash, decisionOf(rule.actions), rule.priority, actorId, rule.updatedAt, rule.updatedAt);
}
