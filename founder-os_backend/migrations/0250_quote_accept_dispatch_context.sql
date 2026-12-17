-- 0250_quote_accept_dispatch_context.sql — Accept now carries the sales team's
-- dispatch context onto the CRM dispatch floor (founder ask 2026-12-17).
--
-- Marking an active quotation Accepted creates the local Sales Order. From now
-- on the sales agent must write a dispatch note + a reference number, and both
-- ride on the order so the dispatch team sees the full context in the UI
-- instead of chasing the sales team. The columns are ADDITIVE and default to
-- '' so every existing order keeps working unchanged; only new Accepts require
-- them (enforced in modules/core-quote/accept.ts).
ALTER TABLE "CrmSalesOrder" ADD COLUMN dispatchNote TEXT NOT NULL DEFAULT '';
ALTER TABLE "CrmSalesOrder" ADD COLUMN dispatchRefNo TEXT NOT NULL DEFAULT '';