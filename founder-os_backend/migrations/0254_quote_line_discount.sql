-- 0254 — a quotation line carries its customer discount (2026-12-17).
--
-- Founder ask: Management marks a custom discount and offers it to Sales; Sales
-- must see the list price + discount in the quote instead of only the net price
-- produced by pricing with 0% margin. The enquiry flow already stores
-- `EnquiryItem.finalDiscountPercent`; this column is the quotation-side mirror.
--
-- `rate` stays the LIST/gross unit rate, `discountPct` reduces the taxable base:
--   taxable = rate × qty × (1 − discountPct/100)
-- Existing rows default to 0, so every historical quote (and the frozen
-- itemsJson snapshots of backfilled estimates) keeps its exact money. Only new
-- quotations seeded from a discounted enquiry carry a non-zero discount.
--
-- Idempotency: D1/SQLite has no `ADD COLUMN IF NOT EXISTS`; replaying this file
-- fails at the ALTER. Migrations are applied once by filename.

ALTER TABLE core_quote_item ADD COLUMN discountPct REAL NOT NULL DEFAULT 0;