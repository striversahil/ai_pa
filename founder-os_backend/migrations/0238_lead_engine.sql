-- 0238_lead_engine.sql — Lead Engine capture pipeline (New / Qualified / Unqualified).
--
-- The Sales tab "Lead Engine" owns the ultimate starting point of every
-- enquiry: a raw lead enters here (manual entry or automatic capture), links
-- to an Enquiry (→ qualified) or is marked unqualified with a mandatory
-- remark (terminal). Two columns on the existing core_lead ledger:
--   stage   '' = legacy sync row (the old mirror ledger, untouched);
--           'new' | 'qualified' | 'unqualified' = Lead Engine rows.
--   rawText the EXACT original unstructured text (new-enquiry description).
-- Management Review shows the lead id with this text behind a closed
-- disclosure instead of printing the description openly.
--
-- Backfill: one qualified capture row per live Enquiry (estimate-linked rows
-- carry their estimate + outcome). Historical leadNo values use an -H-
-- suffix so they can never collide with the new daily LEAD-YYMMDD-NN series.
-- Legacy lead-enq:/lead-est:/lead-ai: rows are untouched.

ALTER TABLE "core_lead" ADD COLUMN "stage" TEXT NOT NULL DEFAULT '';
ALTER TABLE "core_lead" ADD COLUMN "rawText" TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS "core_lead_stage_idx" ON "core_lead" ("stage", "occurredAt");
CREATE INDEX IF NOT EXISTS "core_lead_capture_idx" ON "core_lead" ("captureKind", "stage");
CREATE UNIQUE INDEX IF NOT EXISTS "ux_core_lead_no" ON "core_lead" ("leadNo") WHERE "leadNo" <> '';

INSERT OR IGNORE INTO "core_lead" (
  "id", "dedupKey", "leadNo", "captureKind",
  "customerName", "clientCompany", "contactName", "contactPhone", "contactEmail",
  "location", "region", "assignedAgentId",
  "sourceName", "sourceRaw", "sourceRef",
  "productText", "productId", "qtyText", "specText",
  "expectedRateAmount", "expectedRateUnit", "quotedRateAmount", "quotedRateUnit",
  "status", "outcome",
  "qualifiedBy", "qualifiedByRole", "qualifiedAt", "qualifyNote",
  "disqualifyReason", "reasonDetail", "lostAt", "wonAt",
  "enquiryId", "estimateId", "estNumber",
  "occurredAt", "createdAt", "updatedAt",
  "stage", "rawText"
)
-- Lead IDs use substr(), not strftime(): live createdAt values may carry a
-- trailing dot that SQLite strftime() cannot parse (returns NULL).
SELECT
  'lead-cap:' || e."id", 'cap:' || e."id",
  'LEAD-' || substr(COALESCE(e."createdAt", ''), 3, 2) || substr(COALESCE(e."createdAt", ''), 6, 2) || substr(COALESCE(e."createdAt", ''), 9, 2) || '-H' || substr(e."id", 1, 6),
  'enquiry',
  COALESCE(NULLIF(TRIM(e."contactName"), ''), TRIM(e."clientCompany"), ''),
  COALESCE(e."clientCompany", ''),
  COALESCE(e."contactName", ''), COALESCE(e."contactPhone", ''), COALESCE(e."contactEmail", ''),
  COALESCE(e."location", ''), '', COALESCE(e."assignedAgentId", ''),
  CASE LOWER(TRIM(COALESCE(e."source", '')))
    WHEN 'ai' THEN 'AI' WHEN 'tl' THEN 'TL' WHEN 'b2b' THEN 'B2B'
    WHEN 'incoming' THEN 'Incoming' WHEN 'field staff' THEN 'FieldStaff'
    ELSE 'Other' END,
  COALESCE(e."source", ''), COALESCE(e."enquiryNumber", ''),
  COALESCE(e."title", ''), '', '', '',
  NULL, '', NULL, '',
  'qualified',
  CASE WHEN s."estimateId" IS NULL THEN 'open'
    WHEN LOWER(TRIM(COALESCE(s."status", ''))) = 'declined' THEN 'lost'
    WHEN LOWER(TRIM(COALESCE(s."status", ''))) IN ('accepted', 'confirmed', 'invoiced') THEN 'won'
    ELSE 'open' END,
  '', '', substr(COALESCE(e."createdAt", ''), 1, 10), '',
  'other', '', '', '',
  e."id", COALESCE(s."estimateId", ''), COALESCE(e."estNumber", ''),
  substr(COALESCE(e."createdAt", ''), 1, 10),
  COALESCE(NULLIF(TRIM(e."createdAt"), ''), datetime('now')), COALESCE(NULLIF(TRIM(e."createdAt"), ''), datetime('now')),
  'qualified', COALESCE(e."description", '')
FROM "Enquiry" e
LEFT JOIN (
  SELECT "estimateNumber", MIN("estimateId") AS "estimateId", MIN("status") AS "status"
  FROM "Estimate" GROUP BY "estimateNumber"
) s ON s."estimateNumber" = e."estNumber" AND TRIM(COALESCE(e."estNumber", '')) <> '';
