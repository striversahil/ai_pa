-- "Moves from X to Y" workflow triggers. core_log observations hold no values, so
-- old and new values of these stage fields only are kept here. Forward-only.
-- mirror: src/modules/workflows/registry.ts STAGE_FIELDS
CREATE TABLE IF NOT EXISTS hlp_workflow_stage_move (
  id INTEGER PRIMARY KEY NOT NULL, source TEXT NOT NULL, ref TEXT NOT NULL, field TEXT NOT NULL,
  "before" TEXT NOT NULL DEFAULT '', "after" TEXT NOT NULL DEFAULT '', createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_workflow_stage_move ON hlp_workflow_stage_move(source,field,id);
CREATE TRIGGER IF NOT EXISTS "wf_stage_core_quote_status" AFTER UPDATE OF "status" ON "core_quote"
WHEN COALESCE(OLD."status",'') <> COALESCE(NEW."status",'') AND NEW.id IS NOT NULL
BEGIN
  INSERT INTO hlp_workflow_stage_move (source, ref, field, "before", "after", createdAt)
  VALUES ('quotation', NEW.id, 'status', COALESCE(OLD."status",''), COALESCE(NEW."status",''), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS "wf_stage_core_customer_status" AFTER UPDATE OF "status" ON "core_customer"
WHEN COALESCE(OLD."status",'') <> COALESCE(NEW."status",'') AND NEW.id IS NOT NULL
BEGIN
  INSERT INTO hlp_workflow_stage_move (source, ref, field, "before", "after", createdAt)
  VALUES ('customer', NEW.id, 'status', COALESCE(OLD."status",''), COALESCE(NEW."status",''), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS "wf_stage_core_customer_pipelineStage" AFTER UPDATE OF "pipelineStage" ON "core_customer"
WHEN COALESCE(OLD."pipelineStage",'') <> COALESCE(NEW."pipelineStage",'') AND NEW.id IS NOT NULL
BEGIN
  INSERT INTO hlp_workflow_stage_move (source, ref, field, "before", "after", createdAt)
  VALUES ('customer', NEW.id, 'pipelineStage', COALESCE(OLD."pipelineStage",''), COALESCE(NEW."pipelineStage",''), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS "wf_stage_core_lead_status" AFTER UPDATE OF "status" ON "core_lead"
WHEN COALESCE(OLD."status",'') <> COALESCE(NEW."status",'') AND NEW.id IS NOT NULL
BEGIN
  INSERT INTO hlp_workflow_stage_move (source, ref, field, "before", "after", createdAt)
  VALUES ('lead', NEW.id, 'status', COALESCE(OLD."status",''), COALESCE(NEW."status",''), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS "wf_stage_core_lead_stage" AFTER UPDATE OF "stage" ON "core_lead"
WHEN COALESCE(OLD."stage",'') <> COALESCE(NEW."stage",'') AND NEW.id IS NOT NULL
BEGIN
  INSERT INTO hlp_workflow_stage_move (source, ref, field, "before", "after", createdAt)
  VALUES ('lead', NEW.id, 'stage', COALESCE(OLD."stage",''), COALESCE(NEW."stage",''), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS "wf_stage_Enquiry_status" AFTER UPDATE OF "status" ON "Enquiry"
WHEN COALESCE(OLD."status",'') <> COALESCE(NEW."status",'') AND NEW.id IS NOT NULL
BEGIN
  INSERT INTO hlp_workflow_stage_move (source, ref, field, "before", "after", createdAt)
  VALUES ('enquiry', NEW.id, 'status', COALESCE(OLD."status",''), COALESCE(NEW."status",''), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS "wf_stage_Enquiry_rateStatus" AFTER UPDATE OF "rateStatus" ON "Enquiry"
WHEN COALESCE(OLD."rateStatus",'') <> COALESCE(NEW."rateStatus",'') AND NEW.id IS NOT NULL
BEGIN
  INSERT INTO hlp_workflow_stage_move (source, ref, field, "before", "after", createdAt)
  VALUES ('enquiry', NEW.id, 'rateStatus', COALESCE(OLD."rateStatus",''), COALESCE(NEW."rateStatus",''), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS "wf_stage_Enquiry_priority" AFTER UPDATE OF "priority" ON "Enquiry"
WHEN COALESCE(OLD."priority",'') <> COALESCE(NEW."priority",'') AND NEW.id IS NOT NULL
BEGIN
  INSERT INTO hlp_workflow_stage_move (source, ref, field, "before", "after", createdAt)
  VALUES ('enquiry', NEW.id, 'priority', COALESCE(OLD."priority",''), COALESCE(NEW."priority",''), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS "wf_stage_CrmSalesOrder_status" AFTER UPDATE OF "status" ON "CrmSalesOrder"
WHEN COALESCE(OLD."status",'') <> COALESCE(NEW."status",'') AND NEW.id IS NOT NULL
BEGIN
  INSERT INTO hlp_workflow_stage_move (source, ref, field, "before", "after", createdAt)
  VALUES ('order', NEW.id, 'status', COALESCE(OLD."status",''), COALESCE(NEW."status",''), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS "wf_stage_core_action_status" AFTER UPDATE OF "status" ON "core_action"
WHEN COALESCE(OLD."status",'') <> COALESCE(NEW."status",'') AND NEW.id IS NOT NULL
BEGIN
  INSERT INTO hlp_workflow_stage_move (source, ref, field, "before", "after", createdAt)
  VALUES ('work', NEW.id, 'status', COALESCE(OLD."status",''), COALESCE(NEW."status",''), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS "wf_stage_core_action_priority" AFTER UPDATE OF "priority" ON "core_action"
WHEN COALESCE(OLD."priority",'') <> COALESCE(NEW."priority",'') AND NEW.id IS NOT NULL
BEGIN
  INSERT INTO hlp_workflow_stage_move (source, ref, field, "before", "after", createdAt)
  VALUES ('work', NEW.id, 'priority', COALESCE(OLD."priority",''), COALESCE(NEW."priority",''), strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
-- Generated row observations for the new table.
CREATE TRIGGER IF NOT EXISTS "fos_capture_hlp_workflow_stage_move_created" AFTER INSERT ON "hlp_workflow_stage_move"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'hlp_workflow_stage_move', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_hlp_workflow_stage_move_updated" AFTER UPDATE ON "hlp_workflow_stage_move"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'hlp_workflow_stage_move', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{' || rtrim(CASE WHEN OLD."id" IS NOT NEW."id" THEN '"id":true,' ELSE '' END || CASE WHEN OLD."source" IS NOT NEW."source" THEN '"source":true,' ELSE '' END || CASE WHEN OLD."ref" IS NOT NEW."ref" THEN '"ref":true,' ELSE '' END || CASE WHEN OLD."field" IS NOT NEW."field" THEN '"field":true,' ELSE '' END || CASE WHEN OLD."before" IS NOT NEW."before" THEN '"before":true,' ELSE '' END || CASE WHEN OLD."after" IS NOT NEW."after" THEN '"after":true,' ELSE '' END || CASE WHEN OLD."createdAt" IS NOT NEW."createdAt" THEN '"createdAt":true,' ELSE '' END, ',') || '}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_hlp_workflow_stage_move_deleted" AFTER DELETE ON "hlp_workflow_stage_move"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'hlp_workflow_stage_move', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    '{}');
END;
