-- 0291 — Quote follow-up scheduling + one-shot Auto Dialer call commands.
ALTER TABLE core_quote_comment ADD COLUMN nextFollowUpAt TEXT NOT NULL DEFAULT '';

-- Direct call requests from the Quotes board to a paired Auto Dialer phone.
-- The phone polls the latest pending command, dials, and acknowledges it; old
-- pending commands expire automatically so nobody calls a stale quote later.
CREATE TABLE IF NOT EXISTS "DialerCallCommand" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "telecallerId" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL DEFAULT '',
  "phone" TEXT NOT NULL,
  "name" TEXT NOT NULL DEFAULT '',
  "customerId" TEXT NOT NULL DEFAULT '',
  "quoteId" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'pending',
  "createdAt" TEXT NOT NULL,
  "deliveredAt" TEXT NOT NULL DEFAULT '',
  "consumedAt" TEXT NOT NULL DEFAULT '',
  "updatedAt" TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS "DialerCallCommand_agent_status_idx"
  ON "DialerCallCommand"("telecallerId", "status", "createdAt");

-- Generated capture triggers (row observations only).
CREATE TRIGGER IF NOT EXISTS "fos_capture_DialerCallCommand_created" AFTER INSERT ON "DialerCallCommand"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'DialerCallCommand', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;

CREATE TRIGGER IF NOT EXISTS "fos_capture_DialerCallCommand_updated" AFTER UPDATE ON "DialerCallCommand"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'DialerCallCommand', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."id" IS NOT NEW."id" THEN '"id":true,' ELSE '' END || CASE WHEN OLD."telecallerId" IS NOT NEW."telecallerId" THEN '"telecallerId":true,' ELSE '' END || CASE WHEN OLD."deviceId" IS NOT NEW."deviceId" THEN '"deviceId":true,' ELSE '' END || CASE WHEN OLD."phone" IS NOT NEW."phone" THEN '"phone":true,' ELSE '' END || CASE WHEN OLD."name" IS NOT NEW."name" THEN '"name":true,' ELSE '' END || CASE WHEN OLD."customerId" IS NOT NEW."customerId" THEN '"customerId":true,' ELSE '' END || CASE WHEN OLD."quoteId" IS NOT NEW."quoteId" THEN '"quoteId":true,' ELSE '' END || CASE WHEN OLD."status" IS NOT NEW."status" THEN '"status":true,' ELSE '' END || CASE WHEN OLD."createdAt" IS NOT NEW."createdAt" THEN '"createdAt":true,' ELSE '' END || CASE WHEN OLD."deliveredAt" IS NOT NEW."deliveredAt" THEN '"deliveredAt":true,' ELSE '' END || CASE WHEN OLD."consumedAt" IS NOT NEW."consumedAt" THEN '"consumedAt":true,' ELSE '' END || CASE WHEN OLD."updatedAt" IS NOT NEW."updatedAt" THEN '"updatedAt":true,' ELSE '' END, ',') || '}');
END;

CREATE TRIGGER IF NOT EXISTS "fos_capture_DialerCallCommand_deleted" AFTER DELETE ON "DialerCallCommand"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'DialerCallCommand', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
