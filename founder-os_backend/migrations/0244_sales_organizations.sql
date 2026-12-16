-- 0244_sales_organizations.sql — the Sales business-unit catalog.
--
-- Founder ask (2026-12-16): "Organization" becomes a first-class, LOCAL concept
-- across Sales: chosen when an enquiry is logged, owning its own quotation
-- template (logo / letterhead) and its own view on the Quotes board, the
-- Analyzer and both dispatch surfaces.
--
-- Why the codes are the two Zoho Books organization ids (`676267428`,
-- `744573214`): those ids are ALREADY stored as the business-unit key on every
-- row that matters — `Enquiry.organizationId`, `core_quote.org` (copied from
-- the enquiry) and `CrmSalesOrder.org`. Seeding the catalog with the same
-- strings means all 2,392 quotes, 1,308 orders and 1,006 tagged enquiries
-- segment the moment this table exists, with zero re-keying and zero downtime.
-- The founder renames them in the Sales Controller; the id never changes.
--
-- ADDITIVE ONLY: one new table + two seed rows. No existing row is touched.
-- Re-runnable: the unique index + ON CONFLICT DO NOTHING make this a no-op on
-- a second apply.

CREATE TABLE IF NOT EXISTS "SalesOrganization" (
  "id"         TEXT NOT NULL PRIMARY KEY,
  "code"       TEXT NOT NULL,
  "name"       TEXT NOT NULL DEFAULT '',
  "shortName"  TEXT NOT NULL DEFAULT '',
  "active"     INTEGER NOT NULL DEFAULT 1,
  "sortOrder"  INTEGER NOT NULL DEFAULT 0,
  "isDefault"  INTEGER NOT NULL DEFAULT 0,
  "createdBy"  TEXT NOT NULL DEFAULT '',
  "updatedBy"  TEXT NOT NULL DEFAULT '',
  "createdAt"  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "SalesOrganization_code_key" ON "SalesOrganization"("code");

-- The two organizations the data already carries. `name` is a starting label —
-- the sales head renames both in the Controller.
INSERT INTO "SalesOrganization"
  ("id", "code", "name", "shortName", "active", "sortOrder", "isDefault", "createdBy", "updatedBy", "createdAt", "updatedAt")
VALUES
  ('sorg-bui', '676267428', 'Brindavan Udyog India', 'BUI', 1, 0, 1, 'migration 0244', 'migration 0244',
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('sorg-dpg', '744573214', 'DPG', 'DPG', 1, 1, 0, 'migration 0244', 'migration 0244',
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
ON CONFLICT("code") DO NOTHING;
