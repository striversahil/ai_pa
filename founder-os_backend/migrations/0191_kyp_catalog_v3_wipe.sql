-- 0191_kyp_catalog_v3_wipe.sql
-- Founder decision 2026-12-01: KYP schema v3 replaces v2 for the Product Line.
--
-- v3 rewrites the per-product spec contract (652 -> 490 asks; many keys were
-- renamed), so every stored v2 answer would fail the new typechecker. Wipe the
-- transactional data and reseed from v3 (0192_kyp_catalog_v3_seed.sql), exactly
-- like 0154/0156 did for v2.
--
-- Deleted: every vendor quote (VendorRate), its typed mirror (VendorRateSpec),
-- the paste-batch log whose quotes are gone (RateBatch), the spec-ask checklist
-- (KypGuide) and the product master rows (ProductItem). The Vendor master is KEPT.
--
-- Order: specs -> rates -> batches -> guides -> products (children first), so it
-- is safe with foreign keys enforced. The KV live-cache key moved to
-- `product-line:catalog:v3`, so the stale v1 entry is never read again (the
-- worker carrying that key deploys with this migration).
DELETE FROM VendorRateSpec;
DELETE FROM VendorRate;
DELETE FROM RateBatch;
DELETE FROM KypGuide;
DELETE FROM ProductItem;
