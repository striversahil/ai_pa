-- 0267: EnquiryFile storage marker (D1 metadata + optional R2 bytes).
-- Production already has this column from the out-of-band R2 move on
-- 2026-12-20 (787 rows storage='r2' in founder-os-enquiry-files); this keeps
-- fresh databases in sync. Do NOT re-run against a database that has it.
ALTER TABLE EnquiryFile ADD COLUMN storage TEXT NOT NULL DEFAULT 'd1';
