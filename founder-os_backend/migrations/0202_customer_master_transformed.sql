-- 0202_customer_master_transformed.sql
-- Customer Master follows resources/json/master_transformed.json exactly:
--   zone · location{state,district,pincode,longitude,latitude} · company-name ·
--   customer-type · status · primary_contact · secondary_contact[] ·
--   valid_emails[] · addresses{shipping,billing,office,factory} · gstin ·
--   Customer ID (Zoho)
--
-- The transformed extract has no display name, no estimate/sale-order counters,
-- no owner/pipeline stage and no region. Those legacy columns stay on the table
-- (never read by the view, never written by an import), so history and the old
-- bridge do not break — but the live book is wiped and reseeded from the file.
--
-- Wipe rules (founder 2026-11-27/28): copy verbatim to a dated backup table
-- first, then empty the live table. Rows are NEVER row-deleted by the app; the
-- tombstone rule is untouched. Restore with:
--   DELETE FROM core_customer;
--   INSERT INTO core_customer SELECT * FROM _backup_core_customer_20261203;

CREATE TABLE IF NOT EXISTS "_backup_core_customer_20261203" AS SELECT * FROM "core_customer";
DELETE FROM "core_customer";

-- Every address the transformed file carries (the legacy billingAddress column
-- stays for the old bridge/export). Empty strings = not supplied by the file.
ALTER TABLE "core_customer" ADD COLUMN "shippingAddress" TEXT;
ALTER TABLE "core_customer" ADD COLUMN "officeAddress" TEXT;
ALTER TABLE "core_customer" ADD COLUMN "factoryAddress" TEXT;

-- Additional contacts from the Zoho export: [{ name, designation, phones[] }].
ALTER TABLE "core_customer" ADD COLUMN "secondaryContactsJson" TEXT NOT NULL DEFAULT '[]';

-- location.lattitude / location.longitute from the transformed file (text,
-- because the source carries decimals and blanks).
ALTER TABLE "core_customer" ADD COLUMN "latitude" TEXT;
ALTER TABLE "core_customer" ADD COLUMN "longitude" TEXT;
