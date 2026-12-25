-- 0282 — Field Logger: auto-detected district + mandatory expense proofs.
--
-- Pairing is no longer tied to one posted city. The phone shares its GPS and
-- the worker detects the current district from the staffer's assigned region
-- sequences (geography catalog coordinates); the latest location row keeps the
-- detected district/region/state (+ best-effort area) so the dashboard can
-- pinpoint the staffer and client search can scope to that district.
--
-- Daily expenses merge local + station fares into one Fares head and require
-- at least one proof (receipt) for every head with a non-zero amount. Receipts
-- carry the head they prove; old local/station columns stay for history.

ALTER TABLE "FieldStaffLocation" ADD COLUMN district TEXT NOT NULL DEFAULT '';
ALTER TABLE "FieldStaffLocation" ADD COLUMN region TEXT NOT NULL DEFAULT '';
ALTER TABLE "FieldStaffLocation" ADD COLUMN state TEXT NOT NULL DEFAULT '';
ALTER TABLE "FieldStaffLocation" ADD COLUMN area TEXT NOT NULL DEFAULT '';

ALTER TABLE "FieldExpenseReport" ADD COLUMN faresPaise INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "FieldExpenseReceipt" ADD COLUMN head TEXT NOT NULL DEFAULT '';
