-- 0237_task_metadata.sql — the task sidecar on `core_action` (P4-1).
--
-- `core_action` + `core_action_event` are the task master (core, locked) and
-- already carry category/title/entity/assignee/due/priority/status/escalation.
-- What they cannot carry without a core change is PROVENANCE and the richer
-- lifecycle: which ledger row and which coverage rule produced the task, when it
-- was acknowledged/started, and which SLA instances hang off it. That is this
-- helper table — one row per action, additive, no core sign-off.
--
-- Idempotent: safe to re-run (wrangler d1 execute has no migration tracker).

CREATE TABLE IF NOT EXISTS hlp_task_metadata (
  actionId        TEXT PRIMARY KEY,
  acknowledgedAt  TEXT,
  startedAt       TEXT,
  /** core_log.id that produced the task (provenance + replay idempotency). */
  sourceEventId   TEXT,
  /** hlp_event_rule.id that produced it. */
  sourceRuleId    TEXT,
  /** How it was resolved (what the assignee actually did). */
  resolution      TEXT,
  /** JSON array of hlp_sla_instance ids (Phase 5). */
  slaInstanceIds  TEXT NOT NULL DEFAULT '[]',
  createdAt       TEXT NOT NULL DEFAULT '',
  updatedAt       TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_hlp_task_source ON hlp_task_metadata(sourceEventId);
CREATE INDEX IF NOT EXISTS ix_hlp_task_rule ON hlp_task_metadata(sourceRuleId);