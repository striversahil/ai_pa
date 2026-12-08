-- 0218 — core_log: ONE append-only audit log for the whole application (2026-12-08).
--
-- Founder request: "use a common table named core_log and have any log logged
-- inside the application flow through this common table … including the audit
-- trails in crm dispatches". Every audit row is one core_log row addressed by
--   domain      'crm-dispatch' | 'master-data' | … (the module that logged it)
--   entityType  'sales_order' | 'customer' | 'user' | …
--   entityId    the row the change is about (soId, customer id, user id …)
--   refId       an optional sub-row (the SO line for item events)
--   refLabel    a human label carried with the row (SO number, client name)
--   action      the event kind (schedule, dispatch, customer-edit, …)
--   fromValue / toValue / qty / day / note  — the typed facts a trail prints
--   changesJson field-level detail ({fields, before, after, …})
-- Writes go only through src/shared/core-log.ts. The two legacy audit tables
-- are copied in verbatim, renamed to _legacy_*_20261208, and replaced by
-- read-only VIEWS of the same name so every existing reader (the CRM order
-- panel, the locked core order mirror, the editors panel) keeps working.

CREATE TABLE IF NOT EXISTS core_log (
  id          TEXT PRIMARY KEY,
  domain      TEXT NOT NULL,
  entityType  TEXT NOT NULL DEFAULT '',
  entityId    TEXT NOT NULL DEFAULT '',
  refId       TEXT,
  refLabel    TEXT NOT NULL DEFAULT '',
  action      TEXT NOT NULL,
  actorId     TEXT NOT NULL DEFAULT '',
  actorName   TEXT NOT NULL DEFAULT '',
  note        TEXT,
  fromValue   TEXT,
  toValue     TEXT,
  qty         REAL,
  day         TEXT NOT NULL DEFAULT '',
  changesJson TEXT NOT NULL DEFAULT '{}',
  createdAt   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_log_entity ON core_log(domain, entityId, createdAt);
CREATE INDEX IF NOT EXISTS idx_core_log_action ON core_log(domain, action);
CREATE INDEX IF NOT EXISTS idx_core_log_day ON core_log(domain, day);
CREATE INDEX IF NOT EXISTS idx_core_log_created ON core_log(createdAt);

-- CRM dispatch audit (CrmScheduleEvent) → core_log, ids kept.
INSERT OR IGNORE INTO core_log (id, domain, entityType, entityId, refId, refLabel, action, actorId, actorName, note, fromValue, toValue, qty, day, changesJson, createdAt)
SELECT id, 'crm-dispatch', 'sales_order', soId, itemId, COALESCE(soNumber, ''), kind, '', COALESCE(actor, ''), reason, fromDate, toDate, qty, COALESCE(day, ''), '{}', createdAt
  FROM CrmScheduleEvent;

-- Customer Master audit (MasterDataAudit) → core_log, ids kept.
INSERT OR IGNORE INTO core_log (id, domain, entityType, entityId, refId, refLabel, action, actorId, actorName, note, fromValue, toValue, qty, day, changesJson, createdAt)
SELECT id, 'master-data',
       CASE WHEN action LIKE 'editor-%' THEN 'user'
            WHEN action = 'customer-schema' THEN 'customer-schema'
            WHEN action = 'duplicate-review' THEN 'duplicate-group'
            WHEN action IN ('import', 'wipe') THEN 'book'
            ELSE 'customer' END,
       COALESCE(entityId, ''), NULL, '', action, COALESCE(actorId, ''), COALESCE(actorName, ''), NULL, NULL, NULL, NULL,
       substr(COALESCE(createdAt, ''), 1, 10),
       CASE WHEN json_valid(detail) THEN detail ELSE json_object('text', detail) END,
       COALESCE(createdAt, CURRENT_TIMESTAMP)
  FROM MasterDataAudit;

ALTER TABLE CrmScheduleEvent RENAME TO _legacy_CrmScheduleEvent_20261208;
ALTER TABLE MasterDataAudit RENAME TO _legacy_MasterDataAudit_20261208;

CREATE VIEW IF NOT EXISTS CrmScheduleEvent AS
SELECT id, entityId AS soId, refLabel AS soNumber, refId AS itemId, action AS kind,
       fromValue AS fromDate, toValue AS toDate, note AS reason, actorName AS actor,
       qty, day, createdAt
  FROM core_log WHERE domain = 'crm-dispatch';

CREATE VIEW IF NOT EXISTS MasterDataAudit AS
SELECT id, actorId, actorName, action, entityId, changesJson AS detail, createdAt
  FROM core_log WHERE domain = 'master-data';
