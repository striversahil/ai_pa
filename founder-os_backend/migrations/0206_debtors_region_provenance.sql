-- 0206_debtors_region_provenance.sql — why a debtors client sits in a region.
--
-- `PaymentCustomer.region` is auto-derived from the Sales Customer Master's
-- `zone` (North→R1, Central→R2, East→R3, West & South→R4; International has
-- no R-key). These columns keep the evidence so the accounts panel can show
-- what matched, how strongly, and what a human still has to confirm. Rows
-- already carrying a region keep regionSource='sheet' until the first remap
-- resolves them; a manual override is regionSource='manual' and is never
-- overwritten by an import or a remap.

ALTER TABLE "PaymentCustomer" ADD COLUMN "masterCustomerId" TEXT NOT NULL DEFAULT '';
ALTER TABLE "PaymentCustomer" ADD COLUMN "masterName" TEXT NOT NULL DEFAULT '';
ALTER TABLE "PaymentCustomer" ADD COLUMN "regionSource" TEXT NOT NULL DEFAULT '';
ALTER TABLE "PaymentCustomer" ADD COLUMN "regionMatchKind" TEXT NOT NULL DEFAULT '';
ALTER TABLE "PaymentCustomer" ADD COLUMN "regionScore" REAL NOT NULL DEFAULT 0;
ALTER TABLE "PaymentCustomer" ADD COLUMN "regionCandidatesJson" TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "PaymentCustomer" ADD COLUMN "regionMatchedAt" TEXT;

UPDATE "PaymentCustomer" SET "regionSource" = 'sheet' WHERE "region" <> '';

CREATE INDEX IF NOT EXISTS "ix_PaymentCustomer_regionSource" ON "PaymentCustomer" ("regionSource");
CREATE INDEX IF NOT EXISTS "ix_PaymentCustomer_regionMatchKind" ON "PaymentCustomer" ("regionMatchKind");
