-- 0270_crm_amend_description.sql — client-confirmed item description overlay.
--
-- Zoho / the accepted quote stays the source of truth for the line text; like
-- `amendedName` (mig 0190), `amendedDescription` is a LOCAL overlay column:
--   NULL      → follow the source description
--   non-empty → the description the client confirmed (printed / shown instead)
-- The sync never writes it, so a later tick can never clobber a confirmed edit.
ALTER TABLE "CrmSoItem" ADD COLUMN "amendedDescription" TEXT;
