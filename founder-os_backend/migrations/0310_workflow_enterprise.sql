-- Workflow enterprise completion: stable classification, intervention history,
-- and scheduler/health indexes. Forward-only.
ALTER TABLE hlp_workflow ADD COLUMN classification TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS ix_workflow_class ON hlp_workflow(classification,updatedAt);
CREATE TABLE IF NOT EXISTS hlp_workflow_intervention_history (
  id TEXT PRIMARY KEY NOT NULL, intervention TEXT NOT NULL, taskId TEXT NOT NULL,
  workflow TEXT NOT NULL, actor TEXT NOT NULL DEFAULT '', event TEXT NOT NULL,
  fromAssignee TEXT NOT NULL DEFAULT '', toAssignee TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '', createdAt TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_workflow_intervention_history ON hlp_workflow_intervention_history(intervention,createdAt);
CREATE INDEX IF NOT EXISTS ix_workflow_run_schedule ON hlp_workflow_run(state,due);
CREATE INDEX IF NOT EXISTS ix_workflow_run_stamp ON hlp_workflow_run(state,stamp);
CREATE INDEX IF NOT EXISTS ix_workflow_step_outcome ON hlp_workflow_step(workflow,outcome,enteredAt);
-- Generated row observations for the new table.
CREATE TRIGGER IF NOT EXISTS "fos_capture_hlp_workflow_intervention_history_created" AFTER INSERT ON "hlp_workflow_intervention_history"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.created', 'hlp_workflow_intervention_history', 'row:' || NEW._rowid_,
    'created', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'), '{}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_hlp_workflow_intervention_history_updated" AFTER UPDATE ON "hlp_workflow_intervention_history"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.updated', 'hlp_workflow_intervention_history', 'row:' || NEW._rowid_,
    'updated', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'), '{}');
END;
CREATE TRIGGER IF NOT EXISTS "fos_capture_hlp_workflow_intervention_history_deleted" AFTER DELETE ON "hlp_workflow_intervention_history"
BEGIN
  INSERT INTO core_log (id, domain, eventType, entityType, entityId, action, actorType, source, day, createdAt, changesJson)
  VALUES ('db_' || lower(hex(randomblob(16))), 'database', 'database.deleted', 'hlp_workflow_intervention_history', 'row:' || OLD._rowid_,
    'deleted', 'UNKNOWN', 'SYSTEM', date('now','+330 minutes'), strftime('%Y-%m-%dT%H:%M:%fZ','now'), '{}');
END;
