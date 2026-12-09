-- 0221 — archive + clear the enquiry book before the Quotation build
-- (Qutation_Plan.md §4, founder-approved 2026-12-09).
--
-- ~740 of the 927 live enquiries carry no usable rate, so keeping them would
-- fill the new "Ready to quote" board with rows that can never be quoted.
-- Every row is copied VERBATIM first; Estimate / EstimateDetail / Comment are
-- untouched (Zoho stays the source of the sent book).
--
-- EnquiryComment cascades from Enquiry (FK ON DELETE CASCADE), so it is
-- archived too. After applying, delete KV `enquiries:queues:v2` (the
-- management queue snapshot) or let the next write bust it.
--
-- ROLLBACK:
--   INSERT INTO Enquiry SELECT * FROM Enquiry_archive_20261209;
--   INSERT INTO EnquiryComment SELECT * FROM EnquiryComment_archive_20261209;
CREATE TABLE IF NOT EXISTS Enquiry_archive_20261209 AS SELECT * FROM Enquiry;
CREATE TABLE IF NOT EXISTS EnquiryComment_archive_20261209 AS SELECT * FROM EnquiryComment;
DELETE FROM EnquiryComment;
DELETE FROM Enquiry;
UPDATE Setting SET value = '0' WHERE key = 'enquiry:daily:' || date('now', '+330 minutes');
