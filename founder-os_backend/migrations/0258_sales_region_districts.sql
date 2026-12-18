-- 0258 — Sales regions own an ordered district list (domestic region mapping).
--
-- Founder decision 2026-12-18: a domestic Customer Master client's region comes
-- from its district. The Sales Head assigns each district to one SalesRegion in
-- visiting order from the Sales Controller (drag/drop, double-confirmed).
-- `states` stays for non-domestic fallback and legacy display.
ALTER TABLE "SalesRegion" ADD COLUMN "districts" TEXT NOT NULL DEFAULT '[]';
