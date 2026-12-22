-- 0272_crm_so_details_edit.sql — dispatch "Edit Details" (2026-12-22).
--
-- The dispatch floor edits the same four blocks the quotation had: items &
-- sections, discounts / Packaging & Forwarding / round-off, and the customer
-- notes & terms. Sections are print-only group headers: they carry no qty, no
-- schedule and never enter a dispatch queue (see isSectionItem).
--
-- `detailsEditedAt/By` mark the FIRST floor edit of the order header (charges,
-- notes or terms). Once set, the legacy outside-book sync stops rewriting
-- `value` and `shippingCharge`/`shippingGstPct` for that row — a client-
-- confirmed edit is local-wins forever, exactly like the address markers.
ALTER TABLE "CrmSoItem" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'item';
-- Client-confirmed price / tax / unit overlays (NULL = follow the source
-- line). The sync never clears them, so a floor edit is never undone.
ALTER TABLE "CrmSoItem" ADD COLUMN "amendedRate" REAL;
ALTER TABLE "CrmSoItem" ADD COLUMN "amendedGstPct" REAL;
ALTER TABLE "CrmSoItem" ADD COLUMN "amendedUnit" TEXT;
ALTER TABLE "CrmSalesOrder" ADD COLUMN "detailsEditedAt" TEXT;
ALTER TABLE "CrmSalesOrder" ADD COLUMN "detailsEditedBy" TEXT;