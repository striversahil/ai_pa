-- 0235_event_rules.sql — the coverage / rule engine (mig 0235).
--
-- The authored rule store (OPERATIONS_PLATFORM_PLAN.md §6.6, §7, §12.4). One
-- rule = one classification key = one `hlp_log_coverage` row keyed by
-- (eventType, conditionHash). Rules are VERSIONED: an edit appends a version and
-- never mutates the old snapshot, so history and replay stay honest.
--
-- All tables are `hlp_*` helpers (no core sign-off). `core_log` stays the source
-- of truth; the rule store only says what resolution a *category* of rows has.
--
-- Idempotent: safe to re-run (wrangler d1 execute has no migration tracker).

-- ── The authored rule ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hlp_event_rule (
  id             TEXT PRIMARY KEY,
  eventType      TEXT NOT NULL,
  name           TEXT NOT NULL DEFAULT '',
  priority       INTEGER NOT NULL DEFAULT 100,  -- lower = evaluated first
  enabled        INTEGER NOT NULL DEFAULT 1,
  continueMatch  INTEGER NOT NULL DEFAULT 0,    -- optional compose flag (§6.3)
  conditionJson  TEXT NOT NULL DEFAULT '{}',    -- canonical closed schema (§6.7)
  conditionHash  TEXT NOT NULL DEFAULT '',      -- '' = whole eventType
  version        INTEGER NOT NULL DEFAULT 1,
  note           TEXT NOT NULL DEFAULT '',
  createdBy      TEXT NOT NULL DEFAULT '',
  createdAt      TEXT NOT NULL DEFAULT '',
  updatedBy      TEXT NOT NULL DEFAULT '',
  updatedAt      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_hlp_rule_type ON hlp_event_rule(eventType, enabled, priority);

-- ── The action set (a decision is a set, not one action) ────────────────────
CREATE TABLE IF NOT EXISTS hlp_event_rule_action (
  id         TEXT PRIMARY KEY,
  ruleId     TEXT NOT NULL,
  kind       TEXT NOT NULL,                      -- ignore | notify (task lands P4)
  paramsJson TEXT NOT NULL DEFAULT '{}',
  ord        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_hlp_rule_action_rule ON hlp_event_rule_action(ruleId, ord);

-- ── Immutable snapshot per edit (append, never mutate) ─────────────────────
CREATE TABLE IF NOT EXISTS hlp_event_rule_version (
  ruleId        TEXT NOT NULL,
  version       INTEGER NOT NULL,
  conditionJson TEXT NOT NULL DEFAULT '{}',
  conditionHash TEXT NOT NULL DEFAULT '',
  actionsJson   TEXT NOT NULL DEFAULT '[]',
  priority      INTEGER NOT NULL DEFAULT 100,
  createdAt     TEXT NOT NULL DEFAULT '',
  createdBy     TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (ruleId, version)
);
