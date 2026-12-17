-- 0248_enquiry_thread_stage.sql — a query records the STAGE it was raised from
-- (founder ask 2026-12-17).
--
-- The Management Review panel splits work into Lead Stage Review (still
-- acquiring prices) and Quote Stage Review (quotation being prepared, sent
-- or amended). A query used to inherit its stage from its enquiry at render
-- time, so a query on a SENT enquiry had no stage at all and vanished from
-- both tabs.
--
-- The server stamps the stage when the thread is opened, using the same
-- predicate the panel uses (enquiryStage). NULL marks rows created before
-- this column; the panel derives their stage from the enquiry, so they stay
-- reachable.
ALTER TABLE EnquiryThread ADD COLUMN stage TEXT;

CREATE INDEX IF NOT EXISTS idx_enquiry_thread_stage
  ON EnquiryThread (stage, status, updatedAt);