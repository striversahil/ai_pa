-- EnquiryFile blobs move from D1 to R2 (2026-12-20 perf pass).
-- Existing rows default to 'd1' and keep serving until the runner backfill
-- moves bytes to the ENQUIRY_FILES bucket and clears data to X''.
ALTER TABLE EnquiryFile ADD COLUMN storage TEXT NOT NULL DEFAULT 'd1';
