-- No rules are seeded: a root must publish a template before new events enrol.
CREATE TABLE IF NOT EXISTS hlp_apflow_rule (
  kind TEXT PRIMARY KEY NOT NULL, enabled INTEGER NOT NULL, instanceKey TEXT NOT NULL,
  config TEXT NOT NULL, since TEXT NOT NULL, version TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS hlp_apflow_job (
  id TEXT PRIMARY KEY NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, label TEXT NOT NULL,
  phone TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'scheduled', due TEXT NOT NULL,
  cadence INTEGER NOT NULL DEFAULT 0, sent INTEGER NOT NULL DEFAULT 0, custom INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '', lastMessage TEXT NOT NULL DEFAULT '', updatedAt TEXT NOT NULL,
  UNIQUE(kind,ref)
);
CREATE INDEX IF NOT EXISTS ix_apflow_due ON hlp_apflow_job(state,due);
CREATE INDEX IF NOT EXISTS ix_apflow_phone ON hlp_apflow_job(phone,kind,state);
CREATE TABLE IF NOT EXISTS hlp_apflow_consent (
  phone TEXT NOT NULL, kind TEXT NOT NULL, evidence TEXT NOT NULL, updatedAt TEXT NOT NULL,
  PRIMARY KEY(phone,kind)
);

-- Managed physical event capture.
CREATE TRIGGER "fos_capture_hlp_apflow_consent_created" AFTER INSERT ON "hlp_apflow_consent"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'hlp_apflow_consent', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_hlp_apflow_consent_updated" AFTER UPDATE ON "hlp_apflow_consent"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'hlp_apflow_consent', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."phone" IS NOT NEW."phone" THEN '"phone":true,' ELSE '' END || CASE WHEN OLD."kind" IS NOT NEW."kind" THEN '"kind":true,' ELSE '' END || CASE WHEN OLD."evidence" IS NOT NEW."evidence" THEN '"evidence":true,' ELSE '' END || CASE WHEN OLD."updatedAt" IS NOT NEW."updatedAt" THEN '"updatedAt":true,' ELSE '' END, ',') || '}');
END;
CREATE TRIGGER "fos_capture_hlp_apflow_consent_deleted" AFTER DELETE ON "hlp_apflow_consent"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'hlp_apflow_consent', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_hlp_apflow_job_created" AFTER INSERT ON "hlp_apflow_job"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'hlp_apflow_job', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_hlp_apflow_job_updated" AFTER UPDATE ON "hlp_apflow_job"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'hlp_apflow_job', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."id" IS NOT NEW."id" THEN '"id":true,' ELSE '' END || CASE WHEN OLD."kind" IS NOT NEW."kind" THEN '"kind":true,' ELSE '' END || CASE WHEN OLD."ref" IS NOT NEW."ref" THEN '"ref":true,' ELSE '' END || CASE WHEN OLD."label" IS NOT NEW."label" THEN '"label":true,' ELSE '' END || CASE WHEN OLD."phone" IS NOT NEW."phone" THEN '"phone":true,' ELSE '' END || CASE WHEN OLD."state" IS NOT NEW."state" THEN '"state":true,' ELSE '' END || CASE WHEN OLD."due" IS NOT NEW."due" THEN '"due":true,' ELSE '' END || CASE WHEN OLD."cadence" IS NOT NEW."cadence" THEN '"cadence":true,' ELSE '' END || CASE WHEN OLD."sent" IS NOT NEW."sent" THEN '"sent":true,' ELSE '' END || CASE WHEN OLD."custom" IS NOT NEW."custom" THEN '"custom":true,' ELSE '' END || CASE WHEN OLD."reason" IS NOT NEW."reason" THEN '"reason":true,' ELSE '' END || CASE WHEN OLD."lastMessage" IS NOT NEW."lastMessage" THEN '"lastMessage":true,' ELSE '' END || CASE WHEN OLD."updatedAt" IS NOT NEW."updatedAt" THEN '"updatedAt":true,' ELSE '' END, ',') || '}');
END;
CREATE TRIGGER "fos_capture_hlp_apflow_job_deleted" AFTER DELETE ON "hlp_apflow_job"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'hlp_apflow_job', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_hlp_apflow_rule_created" AFTER INSERT ON "hlp_apflow_rule"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'hlp_apflow_rule', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER "fos_capture_hlp_apflow_rule_updated" AFTER UPDATE ON "hlp_apflow_rule"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'hlp_apflow_rule', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."kind" IS NOT NEW."kind" THEN '"kind":true,' ELSE '' END || CASE WHEN OLD."enabled" IS NOT NEW."enabled" THEN '"enabled":true,' ELSE '' END || CASE WHEN OLD."instanceKey" IS NOT NEW."instanceKey" THEN '"instanceKey":true,' ELSE '' END || CASE WHEN OLD."config" IS NOT NEW."config" THEN '"config":true,' ELSE '' END || CASE WHEN OLD."since" IS NOT NEW."since" THEN '"since":true,' ELSE '' END || CASE WHEN OLD."version" IS NOT NEW."version" THEN '"version":true,' ELSE '' END, ',') || '}');
END;
CREATE TRIGGER "fos_capture_hlp_apflow_rule_deleted" AFTER DELETE ON "hlp_apflow_rule"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'hlp_apflow_rule', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
