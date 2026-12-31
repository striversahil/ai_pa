-- 0299_hlp_dm_lead_attribution.sql — digital lead campaign attribution snapshot.
--
-- Resolved from ap_flow's Global Inbox attribution data (WhatsApp campaigns,
-- Meta Ads responses/tracking, email campaigns) and cached beside hlp_dm_lead
-- so DM Dashboard and Sales Quick Capture read it without hitting ap_flow on
-- every request. References core_lead.id / hlp_dm_lead.leadId only.
--
-- Idempotent: safe to re-run.
CREATE TABLE IF NOT EXISTS hlp_dm_lead_attribution (
  leadId       TEXT PRIMARY KEY,
  kind         TEXT NOT NULL DEFAULT 'none',   -- whatsapp | meta | email | none
  channelLabel TEXT NOT NULL DEFAULT '',
  campaignId   TEXT NOT NULL DEFAULT '',
  campaignName TEXT NOT NULL DEFAULT '',
  adId         TEXT NOT NULL DEFAULT '',
  adName       TEXT NOT NULL DEFAULT '',
  templateName TEXT NOT NULL DEFAULT '',
  subject      TEXT NOT NULL DEFAULT '',
  sentAt       TEXT NOT NULL DEFAULT '',
  matchedBy    TEXT NOT NULL DEFAULT '',
  matchesJson  TEXT NOT NULL DEFAULT '[]',
  resolvedAt   TEXT NOT NULL DEFAULT '',
  updatedAt    TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ix_hlp_dm_lead_attribution_kind ON hlp_dm_lead_attribution(kind);

-- Generated capture triggers (architecture §12).
CREATE TRIGGER IF NOT EXISTS "fos_capture_hlp_dm_lead_attribution_created" AFTER INSERT ON "hlp_dm_lead_attribution"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'hlp_dm_lead_attribution', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_hlp_dm_lead_attribution_updated" AFTER UPDATE ON "hlp_dm_lead_attribution"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'hlp_dm_lead_attribution', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."leadId" IS NOT NEW."leadId" THEN '"leadId":true,' ELSE '' END || CASE WHEN OLD."kind" IS NOT NEW."kind" THEN '"kind":true,' ELSE '' END || CASE WHEN OLD."channelLabel" IS NOT NEW."channelLabel" THEN '"channelLabel":true,' ELSE '' END || CASE WHEN OLD."campaignId" IS NOT NEW."campaignId" THEN '"campaignId":true,' ELSE '' END || CASE WHEN OLD."campaignName" IS NOT NEW."campaignName" THEN '"campaignName":true,' ELSE '' END || CASE WHEN OLD."adId" IS NOT NEW."adId" THEN '"adId":true,' ELSE '' END || CASE WHEN OLD."adName" IS NOT NEW."adName" THEN '"adName":true,' ELSE '' END || CASE WHEN OLD."templateName" IS NOT NEW."templateName" THEN '"templateName":true,' ELSE '' END || CASE WHEN OLD."subject" IS NOT NEW."subject" THEN '"subject":true,' ELSE '' END || CASE WHEN OLD."sentAt" IS NOT NEW."sentAt" THEN '"sentAt":true,' ELSE '' END || CASE WHEN OLD."matchedBy" IS NOT NEW."matchedBy" THEN '"matchedBy":true,' ELSE '' END || CASE WHEN OLD."matchesJson" IS NOT NEW."matchesJson" THEN '"matchesJson":true,' ELSE '' END || CASE WHEN OLD."resolvedAt" IS NOT NEW."resolvedAt" THEN '"resolvedAt":true,' ELSE '' END || CASE WHEN OLD."updatedAt" IS NOT NEW."updatedAt" THEN '"updatedAt":true,' ELSE '' END, ',') || '}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_hlp_dm_lead_attribution_deleted" AFTER DELETE ON "hlp_dm_lead_attribution"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'hlp_dm_lead_attribution', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
