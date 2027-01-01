-- 0304_crm_irp_signing_keys.sql — owner-managed official IRP public keys.
--
-- The verification code ships with known official keys, and root can add the
-- next official IRP key from Settings without a deploy. `kid` is the JWT header
-- key id (unique); `pem` is the official SPKI public key.
CREATE TABLE IF NOT EXISTS "CrmIrpSigningKey" (
  "id"        TEXT PRIMARY KEY NOT NULL,
  "kid"       TEXT NOT NULL UNIQUE,
  "irp"       TEXT NOT NULL DEFAULT '',
  "validFrom" TEXT NOT NULL DEFAULT '',
  "validTo"   TEXT NOT NULL DEFAULT '',
  "pem"       TEXT NOT NULL,
  "enabled"   INTEGER NOT NULL DEFAULT 1,
  "source"    TEXT NOT NULL DEFAULT 'owner',
  "addedBy"   TEXT NOT NULL DEFAULT '',
  "createdAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  "updatedAt" TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS "CrmIrpSigningKey_enabled_idx" ON "CrmIrpSigningKey" ("enabled");

-- Generated capture triggers (architecture §12).
CREATE TRIGGER IF NOT EXISTS "fos_capture_CrmIrpSigningKey_created" AFTER INSERT ON "CrmIrpSigningKey"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'CrmIrpSigningKey', COALESCE(CAST(NEW."id" AS TEXT), 'row:' || NEW._rowid_),
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_CrmIrpSigningKey_updated" AFTER UPDATE ON "CrmIrpSigningKey"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'CrmIrpSigningKey', COALESCE(CAST(NEW."id" AS TEXT), 'row:' || NEW._rowid_),
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."kid" IS NOT NEW."kid" THEN '"kid":true,' ELSE '' END || CASE WHEN OLD."irp" IS NOT NEW."irp" THEN '"irp":true,' ELSE '' END || CASE WHEN OLD."validFrom" IS NOT NEW."validFrom" THEN '"validFrom":true,' ELSE '' END || CASE WHEN OLD."validTo" IS NOT NEW."validTo" THEN '"validTo":true,' ELSE '' END || CASE WHEN OLD."enabled" IS NOT NEW."enabled" THEN '"enabled":true,' ELSE '' END, ',') || '}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_CrmIrpSigningKey_deleted" AFTER DELETE ON "CrmIrpSigningKey"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'CrmIrpSigningKey', COALESCE(CAST(OLD."id" AS TEXT), 'row:' || OLD._rowid_),
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
