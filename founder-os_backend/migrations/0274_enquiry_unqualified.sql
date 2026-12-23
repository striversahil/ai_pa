-- 0274_enquiry_unqualified.sql — deleting an enquiry never destroys it (2026-12-23).
--
-- Founder decision: "delete" marks the enquiry's Quick Capture unqualified with a
-- mandatory remark. The enquiry, its comments, queries and quotations all stay.
-- `unqualifiedAt` = '' means live; every list, queue and search reads live rows
-- only (modules/enquiries/unqualify.ts, guard `enquiry-unqualify`).
ALTER TABLE "Enquiry" ADD COLUMN "unqualifiedAt" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Enquiry" ADD COLUMN "unqualifiedBy" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Enquiry" ADD COLUMN "unqualifiedRemark" TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS "idx_enquiry_unqualified" ON "Enquiry" ("unqualifiedAt") WHERE "unqualifiedAt" <> '';
