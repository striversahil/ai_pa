-- 0278_crm_dispatch_transport.sql — Transport & Delivery instructions at Accept.
--
-- The Accept popup now captures a nested transport category + method and the
-- optional dispatch remarks alongside the existing reference number and
-- dispatch note. These belong to the sales → dispatch hand-off, are written
-- only when a local quotation is accepted, and are never touched by the
-- outside-book sync (which does not know these columns).
ALTER TABLE "CrmSalesOrder" ADD COLUMN "dispatchCategory" TEXT NOT NULL DEFAULT '';
ALTER TABLE "CrmSalesOrder" ADD COLUMN "dispatchMethod" TEXT NOT NULL DEFAULT '';
ALTER TABLE "CrmSalesOrder" ADD COLUMN "dispatchRemarks" TEXT NOT NULL DEFAULT '';
