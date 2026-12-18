-- 0255 — a quotation stores its Customer Master link so region is customer-derived.
--
-- The region of a quotation, its Estimate mirror and its accepted Sales Order
-- now comes from the linked Customer Master row's state (via the region
-- catalog's states list), never from the assigned agent or the Zoho zone.
-- `customerId` is the ClientLink customer id copied at creation and filled by
-- the region backfill. Existing rows default to '' (handled by the backfill).
ALTER TABLE core_quote ADD COLUMN customerId TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_core_quote_customer ON core_quote(customerId);
