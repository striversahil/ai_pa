-- 0190_crm_amend_name.sql
-- Dispatch-floor item renames (client-confirmed).
--
-- Zoho stays READ-ONLY: like `amendedQty`, this is a LOCAL overlay column.
--   CrmSoItem.amendedName  floor name for the line (NULL = follow Zoho `name`).
--
-- `name` keeps the Zoho string, so the sync needs no guard and the panel can
-- still show `Zoho <original>` next to the amended name. Typing the Zoho name
-- back clears the overlay (the server stores NULL).

ALTER TABLE "CrmSoItem" ADD COLUMN "amendedName" TEXT;
