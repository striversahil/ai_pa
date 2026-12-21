-- 0268_crm_packaging_forwarding.sql — per-order packaging & forwarding charge.
--
-- The charge is NOT a schedulable line: it never enters the dispatch queue,
-- the calendar, a proof batch or the amend/cancel dialogs. It is a single
-- custom amount plus an optional note per sales order (2026-12-21).
--
-- `packagingBase` is the amount already included in `CrmSalesOrder.value`
-- from Zoho / the accepted quotation. The displayed total is
--   value + (packagingCharge - packagingBase)
-- so a source charge is never double-counted and a manual edit adjusts the
-- total by its delta. `packagingEditedAt/By` make a manual edit local-wins:
-- every later sync refreshes only `packagingBase`, never the edited amount.
ALTER TABLE "CrmSalesOrder" ADD COLUMN "packagingCharge" REAL NOT NULL DEFAULT 0;
ALTER TABLE "CrmSalesOrder" ADD COLUMN "packagingNote" TEXT NOT NULL DEFAULT '';
ALTER TABLE "CrmSalesOrder" ADD COLUMN "packagingBase" REAL NOT NULL DEFAULT 0;
ALTER TABLE "CrmSalesOrder" ADD COLUMN "packagingEditedAt" TEXT;
ALTER TABLE "CrmSalesOrder" ADD COLUMN "packagingEditedBy" TEXT;