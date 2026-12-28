-- Preserve the primary key, unique eventId, time and event-type indexes.
-- SQLite equality probes imply IS NOT NULL. Empty string guards are explicit in readers.
DROP INDEX IF EXISTS idx_core_log_ref;
CREATE INDEX idx_core_log_ref ON core_log(refId, createdAt) WHERE refId IS NOT NULL;
DROP INDEX IF EXISTS idx_core_log_correlation;
CREATE INDEX idx_core_log_correlation ON core_log(correlationId) WHERE correlationId IS NOT NULL;
DROP INDEX IF EXISTS idx_core_log_actor;
CREATE INDEX idx_core_log_actor ON core_log(actorId, createdAt) WHERE actorId <> '';
DROP INDEX IF EXISTS idx_core_log_entity_only;
CREATE INDEX idx_core_log_entity_only ON core_log(entityId, createdAt) WHERE entityId <> '';

-- One ordered domain scan for the technical feeds. Business-only composite
-- indexes retain selective lookups without indexing high-volume observations.
CREATE INDEX IF NOT EXISTS idx_core_log_domain ON core_log(domain);
DROP INDEX IF EXISTS idx_core_log_action;
CREATE INDEX idx_core_log_action ON core_log(domain, action) WHERE domain NOT IN ('database','api-access');
DROP INDEX IF EXISTS idx_core_log_day;
CREATE INDEX idx_core_log_day ON core_log(domain, day) WHERE domain NOT IN ('database','api-access');
DROP INDEX IF EXISTS idx_core_log_entity;
CREATE INDEX idx_core_log_entity ON core_log(domain, entityId, createdAt) WHERE domain NOT IN ('database','api-access');
