-- 0215_customer_country.sql
-- Customer Master gets an explicit country. The transformed extract has no
-- country column, so the column starts empty; scripts/backfill-customer-country.mjs
-- resolves it from each row's evidence (state, billing/shipping address, phone,
-- email) and writes it. This migration is DDL ONLY — never a silent data guess.
ALTER TABLE "core_customer" ADD COLUMN "country" TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS "idx_core_customer_country_state"
  ON "core_customer" ("country", "state");
