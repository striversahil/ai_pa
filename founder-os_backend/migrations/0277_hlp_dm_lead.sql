-- 0276_hlp_dm_lead.sql — digital-marketing lead origin sidecar.
--
-- Digital marketing's dashboard is live from Sales Quick Capture (`core_lead`)
-- instead of manual task logs. Core is locked (createCaptureLead hardcodes
-- captureKind='manual'), so this helper table only tags WHICH capture rows are
-- digital leads and how they arrived: ap_flow Global Inbox (decision model) or
-- the Digital Marketing → Lead Capture tab. It references core_lead.id and
-- never duplicates lead business facts.
--
-- Idempotent: safe to re-run.
CREATE TABLE IF NOT EXISTS hlp_dm_lead (
  leadId       TEXT PRIMARY KEY,
  origin       TEXT NOT NULL DEFAULT 'manual',
  apflowLeadId TEXT,
  decisionJson TEXT NOT NULL DEFAULT '',
  createdAt    TEXT NOT NULL DEFAULT '',
  updatedAt    TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_hlp_dm_lead_apflow
  ON hlp_dm_lead(apflowLeadId) WHERE apflowLeadId IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_hlp_dm_lead_origin ON hlp_dm_lead(origin);
