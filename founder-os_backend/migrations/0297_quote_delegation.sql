-- 0297 — quotation escalation (Escalate To / Escalated to me).
--
-- One current delegate per sent quotation + an append-only history of every
-- escalation, re-delegation and automatic closure. Remarks are mandatory on
-- human actions and remain visible to every quotation viewer. A quote leaves
-- the personal queue when it is accepted or declined; history stays.
CREATE TABLE IF NOT EXISTS core_quote_delegation (
  quoteId           TEXT PRIMARY KEY,
  delegateMemberId  TEXT NOT NULL,
  delegateUserId    TEXT NOT NULL,
  delegateName      TEXT NOT NULL DEFAULT '',
  delegateDesignation TEXT NOT NULL DEFAULT '',
  delegatedByUserId TEXT NOT NULL DEFAULT '',
  delegatedByName   TEXT NOT NULL DEFAULT '',
  remark            TEXT NOT NULL DEFAULT '',
  delegatedAt       TEXT NOT NULL,
  version           INTEGER NOT NULL DEFAULT 1,
  updatedAt         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_quote_delegation_user ON core_quote_delegation(delegateUserId, delegatedAt);
CREATE INDEX IF NOT EXISTS idx_core_quote_delegation_member ON core_quote_delegation(delegateMemberId);

CREATE TABLE IF NOT EXISTS core_quote_delegation_event (
  id                TEXT PRIMARY KEY,
  quoteId           TEXT NOT NULL,
  action            TEXT NOT NULL,
  fromMemberId      TEXT NOT NULL DEFAULT '',
  fromUserId        TEXT NOT NULL DEFAULT '',
  fromName          TEXT NOT NULL DEFAULT '',
  toMemberId        TEXT NOT NULL DEFAULT '',
  toUserId          TEXT NOT NULL DEFAULT '',
  toName            TEXT NOT NULL DEFAULT '',
  toDesignation     TEXT NOT NULL DEFAULT '',
  actorUserId       TEXT NOT NULL DEFAULT '',
  actorName         TEXT NOT NULL DEFAULT '',
  remark            TEXT NOT NULL DEFAULT '',
  createdAt         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_quote_delegation_event_quote ON core_quote_delegation_event(quoteId, createdAt);
CREATE INDEX IF NOT EXISTS idx_core_quote_delegation_event_to ON core_quote_delegation_event(toUserId, createdAt);
CREATE TRIGGER IF NOT EXISTS "fos_capture_core_quote_delegation_created" AFTER INSERT ON "core_quote_delegation"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'core_quote_delegation', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_core_quote_delegation_updated" AFTER UPDATE ON "core_quote_delegation"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'core_quote_delegation', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."quoteId" IS NOT NEW."quoteId" THEN '"quoteId":true,' ELSE '' END || CASE WHEN OLD."delegateMemberId" IS NOT NEW."delegateMemberId" THEN '"delegateMemberId":true,' ELSE '' END || CASE WHEN OLD."delegateUserId" IS NOT NEW."delegateUserId" THEN '"delegateUserId":true,' ELSE '' END || CASE WHEN OLD."delegateName" IS NOT NEW."delegateName" THEN '"delegateName":true,' ELSE '' END || CASE WHEN OLD."delegateDesignation" IS NOT NEW."delegateDesignation" THEN '"delegateDesignation":true,' ELSE '' END || CASE WHEN OLD."delegatedByUserId" IS NOT NEW."delegatedByUserId" THEN '"delegatedByUserId":true,' ELSE '' END || CASE WHEN OLD."delegatedByName" IS NOT NEW."delegatedByName" THEN '"delegatedByName":true,' ELSE '' END || CASE WHEN OLD."remark" IS NOT NEW."remark" THEN '"remark":true,' ELSE '' END || CASE WHEN OLD."delegatedAt" IS NOT NEW."delegatedAt" THEN '"delegatedAt":true,' ELSE '' END || CASE WHEN OLD."version" IS NOT NEW."version" THEN '"version":true,' ELSE '' END || CASE WHEN OLD."updatedAt" IS NOT NEW."updatedAt" THEN '"updatedAt":true,' ELSE '' END, ',') || '}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_core_quote_delegation_deleted" AFTER DELETE ON "core_quote_delegation"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'core_quote_delegation', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_core_quote_delegation_event_created" AFTER INSERT ON "core_quote_delegation_event"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'core_quote_delegation_event', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_core_quote_delegation_event_updated" AFTER UPDATE ON "core_quote_delegation_event"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'core_quote_delegation_event', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."id" IS NOT NEW."id" THEN '"id":true,' ELSE '' END || CASE WHEN OLD."quoteId" IS NOT NEW."quoteId" THEN '"quoteId":true,' ELSE '' END || CASE WHEN OLD."action" IS NOT NEW."action" THEN '"action":true,' ELSE '' END || CASE WHEN OLD."fromMemberId" IS NOT NEW."fromMemberId" THEN '"fromMemberId":true,' ELSE '' END || CASE WHEN OLD."fromUserId" IS NOT NEW."fromUserId" THEN '"fromUserId":true,' ELSE '' END || CASE WHEN OLD."fromName" IS NOT NEW."fromName" THEN '"fromName":true,' ELSE '' END || CASE WHEN OLD."toMemberId" IS NOT NEW."toMemberId" THEN '"toMemberId":true,' ELSE '' END || CASE WHEN OLD."toUserId" IS NOT NEW."toUserId" THEN '"toUserId":true,' ELSE '' END || CASE WHEN OLD."toName" IS NOT NEW."toName" THEN '"toName":true,' ELSE '' END || CASE WHEN OLD."toDesignation" IS NOT NEW."toDesignation" THEN '"toDesignation":true,' ELSE '' END || CASE WHEN OLD."actorUserId" IS NOT NEW."actorUserId" THEN '"actorUserId":true,' ELSE '' END || CASE WHEN OLD."actorName" IS NOT NEW."actorName" THEN '"actorName":true,' ELSE '' END || CASE WHEN OLD."remark" IS NOT NEW."remark" THEN '"remark":true,' ELSE '' END || CASE WHEN OLD."createdAt" IS NOT NEW."createdAt" THEN '"createdAt":true,' ELSE '' END, ',') || '}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_core_quote_delegation_event_deleted" AFTER DELETE ON "core_quote_delegation_event"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'core_quote_delegation_event', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
