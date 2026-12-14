-- 0225 — core_log canonical event envelope (Phase 1 of the core-log unification).
--
-- core_log already carries what happened (domain/action/entity/from-to/changes).
-- This adds the envelope the contract needs to answer *who* and *as part of what*:
--   eventType      stable catalogue key ('enquiry.concluded'), distinct from `action`
--                  (the legacy free-text kind the existing readers print)
--   actorType      USER | SYSTEM | INTEGRATION | AI_AGENT | UNKNOWN
--   source         UI | API | CRON | ZOHO | WHATSAPP | SYSTEM | LEGACY
--   correlationId  the business journey one event belongs to
--   causationId    the event that caused this one
--   schemaVersion  envelope version, so a later shape can be told apart
--   eventId        the stable business identity, unique where present. It did
--                  not exist before: core_log had no event id at all.
--
-- ADDITIVE ONLY: no row is rewritten and no actor is invented. The 1,910 rows
-- written before this migration keep '' / NULL and are read as legacy. Every
-- column has a default so the pre-Phase-1 writer keeps working unchanged.

ALTER TABLE core_log ADD COLUMN eventId       TEXT;
ALTER TABLE core_log ADD COLUMN eventType     TEXT NOT NULL DEFAULT '';
ALTER TABLE core_log ADD COLUMN actorType     TEXT NOT NULL DEFAULT '';
ALTER TABLE core_log ADD COLUMN source        TEXT NOT NULL DEFAULT '';
ALTER TABLE core_log ADD COLUMN correlationId TEXT;
ALTER TABLE core_log ADD COLUMN causationId   TEXT;
ALTER TABLE core_log ADD COLUMN schemaVersion INTEGER NOT NULL DEFAULT 1;

-- A business event is identified once: a retried write converges instead of duplicating.
-- Partial index: the legacy rows (eventId NULL) do not collide.
CREATE UNIQUE INDEX IF NOT EXISTS ux_core_log_eventId ON core_log(eventId) WHERE eventId IS NOT NULL;

-- The audit explorer's three access paths: one journey, one actor's day, one event kind.
CREATE INDEX IF NOT EXISTS idx_core_log_correlation ON core_log(correlationId);
CREATE INDEX IF NOT EXISTS idx_core_log_actor ON core_log(actorId, createdAt);
CREATE INDEX IF NOT EXISTS idx_core_log_type ON core_log(eventType, createdAt);