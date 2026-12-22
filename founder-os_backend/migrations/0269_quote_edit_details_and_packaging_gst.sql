-- 0269: Quote Edit Details + packaging GST.
--
-- Quote header edits: billing address, notes/terms overrides, transaction
-- discount (before/after tax), shipping charge (+ GST), round-off.
-- Quote lines gain `kind` for non-priced section headers.
-- Quote attachments are metadata rows; bytes live in CHAT_FILES.
-- CRM orders carry the accepted quote's charges + packaging GST so the SO
-- PDF prints the same totals as the quotation.

ALTER TABLE "core_quote" ADD COLUMN "billingAddress" TEXT NOT NULL DEFAULT '';
ALTER TABLE "core_quote" ADD COLUMN "notes" TEXT NOT NULL DEFAULT '';
ALTER TABLE "core_quote" ADD COLUMN "terms" TEXT NOT NULL DEFAULT '';
ALTER TABLE "core_quote" ADD COLUMN "txDiscountMode" TEXT NOT NULL DEFAULT 'before_tax';
ALTER TABLE "core_quote" ADD COLUMN "txDiscountKind" TEXT NOT NULL DEFAULT 'pct';
ALTER TABLE "core_quote" ADD COLUMN "txDiscountValue" REAL NOT NULL DEFAULT 0;
ALTER TABLE "core_quote" ADD COLUMN "shippingCharge" REAL NOT NULL DEFAULT 0;
ALTER TABLE "core_quote" ADD COLUMN "shippingGstPct" REAL NOT NULL DEFAULT 0;
ALTER TABLE "core_quote" ADD COLUMN "roundOff" REAL NOT NULL DEFAULT 0;

ALTER TABLE "core_quote_item" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'item';

CREATE TABLE IF NOT EXISTS "core_quote_attachment" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "quoteId" TEXT NOT NULL,
  "name" TEXT NOT NULL DEFAULT '',
  "mime" TEXT NOT NULL DEFAULT 'application/octet-stream',
  "size" INTEGER NOT NULL DEFAULT 0,
  "kvKey" TEXT NOT NULL DEFAULT '',
  "kind" TEXT NOT NULL DEFAULT 'other',
  "createdAt" TEXT NOT NULL,
  "createdBy" TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS "core_quote_attachment_quoteId_idx" ON "core_quote_attachment"("quoteId");

ALTER TABLE "CrmSalesOrder" ADD COLUMN "packagingGstPct" REAL NOT NULL DEFAULT 0;
ALTER TABLE "CrmSalesOrder" ADD COLUMN "txDiscountMode" TEXT NOT NULL DEFAULT '';
ALTER TABLE "CrmSalesOrder" ADD COLUMN "txDiscountKind" TEXT NOT NULL DEFAULT '';
ALTER TABLE "CrmSalesOrder" ADD COLUMN "txDiscountValue" REAL NOT NULL DEFAULT 0;
ALTER TABLE "CrmSalesOrder" ADD COLUMN "shippingCharge" REAL NOT NULL DEFAULT 0;
ALTER TABLE "CrmSalesOrder" ADD COLUMN "shippingGstPct" REAL NOT NULL DEFAULT 0;
ALTER TABLE "CrmSalesOrder" ADD COLUMN "roundOff" REAL NOT NULL DEFAULT 0;
ALTER TABLE "CrmSalesOrder" ADD COLUMN "notes" TEXT NOT NULL DEFAULT '';
ALTER TABLE "CrmSalesOrder" ADD COLUMN "terms" TEXT NOT NULL DEFAULT '';
