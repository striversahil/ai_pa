-- 0208_field_reporting.sql — configured form sources + review drafts.
--
-- A configured form (provider + account + formId) creates a FieldReportDraft
-- before the lead-intake branch. The draft is its own record: no fake
-- FieldVisit row, no auto-enquiry, no auto-customer. Confirmation writes the
-- Customer Master through the master-data service and keeps this row as
-- provenance. The mapping is snapshotted on every draft so a later Controller
-- edit never rewrites a pending review.

CREATE TABLE IF NOT EXISTS "FieldReportSource" (
  "id" TEXT PRIMARY KEY,
  "label" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "instanceKey" TEXT NOT NULL,
  "formId" TEXT NOT NULL,
  "formName" TEXT NOT NULL DEFAULT '',
  "clientType" TEXT NOT NULL DEFAULT '',
  "active" INTEGER NOT NULL DEFAULT 0,
  "mappingJson" TEXT NOT NULL DEFAULT '[]',
  "regionOwnersJson" TEXT NOT NULL DEFAULT '{}',
  "mappingVersion" INTEGER NOT NULL DEFAULT 1,
  "lastDeliveryAt" TEXT NOT NULL DEFAULT '',
  "createdBy" TEXT NOT NULL DEFAULT '',
  "createdByName" TEXT NOT NULL DEFAULT '',
  "createdAt" TEXT NOT NULL,
  "updatedBy" TEXT NOT NULL DEFAULT '',
  "updatedByName" TEXT NOT NULL DEFAULT '',
  "updatedAt" TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "ux_FieldReportSource_form"
  ON "FieldReportSource" ("provider", "instanceKey", "formId");

CREATE TABLE IF NOT EXISTS "FieldReportDraft" (
  "id" TEXT PRIMARY KEY,
  "sourceId" TEXT NOT NULL,
  "sourceLabel" TEXT NOT NULL DEFAULT '',
  "provider" TEXT NOT NULL,
  "instanceKey" TEXT NOT NULL,
  "formId" TEXT NOT NULL DEFAULT '',
  "formName" TEXT NOT NULL DEFAULT '',
  "clientType" TEXT NOT NULL DEFAULT '',
  "externalSubmissionId" TEXT NOT NULL,
  "submittedAt" TEXT NOT NULL,
  "receivedAt" TEXT NOT NULL,
  "day" TEXT NOT NULL DEFAULT '',
  "rawJson" TEXT NOT NULL DEFAULT '{}',
  "mappedJson" TEXT NOT NULL DEFAULT '{}',
  "extraJson" TEXT NOT NULL DEFAULT '[]',
  "mappingJson" TEXT NOT NULL DEFAULT '[]',
  "mappingVersion" INTEGER NOT NULL DEFAULT 1,
  "regionRaw" TEXT NOT NULL DEFAULT '',
  "region" TEXT NOT NULL DEFAULT '',
  "staffId" TEXT NOT NULL DEFAULT '',
  "staffName" TEXT NOT NULL DEFAULT '',
  "matchMasterId" TEXT NOT NULL DEFAULT '',
  "matchMasterName" TEXT NOT NULL DEFAULT '',
  "matchKind" TEXT NOT NULL DEFAULT ''
    CHECK ("matchKind" IN ('', 'exact', 'fuzzy-unique', 'fuzzy-best', 'ambiguous', 'none', 'manual')),
  "matchSource" TEXT NOT NULL DEFAULT ''
    CHECK ("matchSource" IN ('', 'auto', 'manual', 'none')),
  "matchCandidatesJson" TEXT NOT NULL DEFAULT '[]',
  "status" TEXT NOT NULL DEFAULT 'draft'
    CHECK ("status" IN ('draft', 'needs_review', 'confirmed', 'discarded')),
  "reviewReasonsJson" TEXT NOT NULL DEFAULT '[]',
  "customerAction" TEXT NOT NULL DEFAULT ''
    CHECK ("customerAction" IN ('', 'update', 'create')),
  "confirmedCustomerId" TEXT NOT NULL DEFAULT '',
  "appliedPatchJson" TEXT NOT NULL DEFAULT '{}',
  "discardReason" TEXT NOT NULL DEFAULT '',
  "confirmedBy" TEXT NOT NULL DEFAULT '',
  "confirmedByName" TEXT NOT NULL DEFAULT '',
  "confirmedAt" TEXT NOT NULL DEFAULT '',
  "updatedBy" TEXT NOT NULL DEFAULT '',
  "updatedByName" TEXT NOT NULL DEFAULT '',
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "ux_FieldReportDraft_submission"
  ON "FieldReportDraft" ("provider", "instanceKey", "formId", "externalSubmissionId");
CREATE INDEX IF NOT EXISTS "ix_FieldReportDraft_status"
  ON "FieldReportDraft" ("status", "receivedAt" DESC);
CREATE INDEX IF NOT EXISTS "ix_FieldReportDraft_staff"
  ON "FieldReportDraft" ("staffId", "day" DESC);
CREATE INDEX IF NOT EXISTS "ix_FieldReportDraft_customer"
  ON "FieldReportDraft" ("confirmedCustomerId");
CREATE INDEX IF NOT EXISTS "ix_FieldReportDraft_source"
  ON "FieldReportDraft" ("sourceId", "receivedAt" DESC);
