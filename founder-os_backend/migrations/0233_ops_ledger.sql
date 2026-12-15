-- 0233_ops_ledger.sql — operations platform helper tables (mig 0233).
--
-- The resolution ledger (OPERATIONS_PLATFORM_PLAN.md §6.6). Every table is an
-- `hlp_*` HELPER (no core sign-off). `core_log` stays the source of truth; these
-- tables only hold cursor progress, idempotency/lease state, the coverage
-- decision, and the materialised "needs a human" queue.
--
-- Idempotent: safe to re-run (wrangler d1 execute has no migration tracker).

-- ── Consumer cursor (one row per named consumer) ───────────────────────────
CREATE TABLE IF NOT EXISTS hlp_log_consumer (
  consumer   TEXT PRIMARY KEY,
  lastRowid  INTEGER NOT NULL DEFAULT 0,
  updatedAt  TEXT NOT NULL DEFAULT ''
);

-- ── Per-event delivery / idempotency / lease ───────────────────────────────
-- One row per (consumer, eventId). The claim and its outcomes commit together
-- where possible; otherwise status='claimed' + leaseUntil lets cron reclaim.
CREATE TABLE IF NOT EXISTS hlp_log_delivery (
  consumer    TEXT NOT NULL,
  eventId     TEXT NOT NULL,
  logRowid    INTEGER,
  status      TEXT NOT NULL DEFAULT 'claimed',   -- claimed | done | failed
  leaseUntil  TEXT,
  attempts    INTEGER NOT NULL DEFAULT 0,
  ruleId      TEXT,
  resolution  TEXT,                              -- task | notify | ignore | same
  decidedAt   TEXT,
  resolvedAt  TEXT,
  PRIMARY KEY (consumer, eventId)
);
CREATE INDEX IF NOT EXISTS ix_hlp_delivery_lease ON hlp_log_delivery(status, leaseUntil);

-- ── Coverage ledger — the "once classified" decision ───────────────────────
-- Key = (eventType, conditionHash). conditionHash is the canonical hash of the
-- closed condition schema (§6.7); an empty-string hash means "whole eventType".
CREATE TABLE IF NOT EXISTS hlp_log_coverage (
  eventType      TEXT NOT NULL,
  conditionHash  TEXT NOT NULL DEFAULT '',
  decision       TEXT NOT NULL,                  -- task | notify | ignore
  priority       INTEGER NOT NULL DEFAULT 100,   -- first-match-wins (lower = first)
  reviewAt       TEXT,                           -- ignore is a reversible hypothesis
  decidedBy      TEXT,
  decidedAt      TEXT NOT NULL DEFAULT '',
  updatedAt      TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (eventType, conditionHash)
);
CREATE INDEX IF NOT EXISTS ix_hlp_coverage_type ON hlp_log_coverage(eventType, priority);

-- ── Materialised unmatched queue (shrinks as coverage grows) ────────────────
CREATE TABLE IF NOT EXISTS hlp_resolution_queue (
  logId           TEXT PRIMARY KEY,
  eventType       TEXT NOT NULL DEFAULT '',
  entityType      TEXT NOT NULL DEFAULT '',
  entityId        TEXT NOT NULL DEFAULT '',
  domain          TEXT NOT NULL DEFAULT '',
  payloadPreview  TEXT,
  firstSeenAt     TEXT NOT NULL DEFAULT '',
  lastSeenAt      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_hlp_queue_type ON hlp_resolution_queue(eventType, entityType);

-- ── Resolve-before-create marker (§4, order independence) ──────────────────
CREATE TABLE IF NOT EXISTS hlp_entity_resolution (
  entityType       TEXT NOT NULL,
  entityId         TEXT NOT NULL,
  resolvedByLogId  TEXT,
  at               TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (entityType, entityId)
);

-- ── Assignment exception — recipient resolved to no login (§8.3) ───────────
CREATE TABLE IF NOT EXISTS hlp_assignment_exception (
  id          TEXT PRIMARY KEY,
  logId       TEXT,
  entityType  TEXT NOT NULL DEFAULT '',
  entityId    TEXT NOT NULL DEFAULT '',
  reason      TEXT NOT NULL DEFAULT '',
  at          TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_hlp_assignment_at ON hlp_assignment_exception(at);

-- ── Dead-letter sidecar ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS hlp_log_failure (
  id        TEXT PRIMARY KEY,
  consumer  TEXT NOT NULL DEFAULT '',
  eventId   TEXT NOT NULL DEFAULT '',
  error     TEXT NOT NULL DEFAULT '',
  attempts  INTEGER NOT NULL DEFAULT 0,
  at        TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_hlp_failure_consumer ON hlp_log_failure(consumer, at);

-- ── External channel delivery (WhatsApp/email) — distinct from log delivery ─
CREATE TABLE IF NOT EXISTS hlp_channel_delivery (
  notificationId  TEXT NOT NULL,
  channel         TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'pending',
  attempts        INTEGER NOT NULL DEFAULT 0,
  sentAt          TEXT,
  error           TEXT,
  PRIMARY KEY (notificationId, channel)
);

-- ── Retention index over R2 (§2.6). Named hlp_ so the core guard treats it as
--    a helper (core_ prefix is reserved for locked tables). ──────────────────
CREATE TABLE IF NOT EXISTS hlp_log_archive (
  month      TEXT PRIMARY KEY,
  r2Key      TEXT NOT NULL DEFAULT '',
  rowidFrom  INTEGER,
  rowidTo    INTEGER,
  rowCount   INTEGER NOT NULL DEFAULT 0,
  createdAt  TEXT NOT NULL DEFAULT ''
);