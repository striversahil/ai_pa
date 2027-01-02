-- Webhook triggers: one private address per workflow. tokenHash finds it; the address
-- and signing secret are sealed by the vault. Forward-only.
CREATE TABLE IF NOT EXISTS hlp_workflow_hook (
  workflow TEXT PRIMARY KEY NOT NULL, tokenHash TEXT NOT NULL, sealed TEXT NOT NULL,
  listenUntil TEXT NOT NULL DEFAULT '', sample TEXT NOT NULL DEFAULT '', sampleAt TEXT NOT NULL DEFAULT '',
  minute TEXT NOT NULL DEFAULT '', calls INTEGER NOT NULL DEFAULT 0, lastCall TEXT NOT NULL DEFAULT '',
  createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_workflow_hook_token ON hlp_workflow_hook(tokenHash);
CREATE TRIGGER IF NOT EXISTS "fos_capture_hlp_workflow_hook_created" AFTER INSERT ON "hlp_workflow_hook"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'hlp_workflow_hook', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_hlp_workflow_hook_updated" AFTER UPDATE ON "hlp_workflow_hook"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'hlp_workflow_hook', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."workflow" IS NOT NEW."workflow" THEN '"workflow":true,' ELSE '' END || CASE WHEN OLD."tokenHash" IS NOT NEW."tokenHash" THEN '"tokenHash":true,' ELSE '' END || CASE WHEN OLD."sealed" IS NOT NEW."sealed" THEN '"sealed":true,' ELSE '' END || CASE WHEN OLD."listenUntil" IS NOT NEW."listenUntil" THEN '"listenUntil":true,' ELSE '' END || CASE WHEN OLD."sample" IS NOT NEW."sample" THEN '"sample":true,' ELSE '' END || CASE WHEN OLD."sampleAt" IS NOT NEW."sampleAt" THEN '"sampleAt":true,' ELSE '' END || CASE WHEN OLD."minute" IS NOT NEW."minute" THEN '"minute":true,' ELSE '' END || CASE WHEN OLD."calls" IS NOT NEW."calls" THEN '"calls":true,' ELSE '' END || CASE WHEN OLD."lastCall" IS NOT NEW."lastCall" THEN '"lastCall":true,' ELSE '' END || CASE WHEN OLD."createdAt" IS NOT NEW."createdAt" THEN '"createdAt":true,' ELSE '' END || CASE WHEN OLD."updatedAt" IS NOT NEW."updatedAt" THEN '"updatedAt":true,' ELSE '' END, ',') || '}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_hlp_workflow_hook_deleted" AFTER DELETE ON "hlp_workflow_hook"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'hlp_workflow_hook', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
