-- 0223 — restore the enquiries 0221 cleared (founder request, 2026-12-09:
-- "Where is the data on each of the enquiries ... restore them").
--
-- 0221 copied Enquiry / EnquiryComment into *_archive_20261209 and emptied
-- them. This puts every archived row back (same 30 / 8 columns, same order),
-- skipping any id that already exists, so a re-run or an enquiry created
-- after the clear is never duplicated or overwritten. The archive tables are
-- KEPT as the backup. Today's daily counter (zeroed by 0221) is moved back up
-- to the highest restored number so the next enquiry never repeats one.
-- After applying: delete KV `kvx:enquiries:queues:v2` (management queues cache).

INSERT INTO Enquiry
  SELECT * FROM Enquiry_archive_20261209
  WHERE id NOT IN (SELECT id FROM Enquiry);

INSERT INTO EnquiryComment
  SELECT * FROM EnquiryComment_archive_20261209
  WHERE id NOT IN (SELECT id FROM EnquiryComment)
    AND enquiryId IN (SELECT id FROM Enquiry);

UPDATE Setting
  SET value = CAST((
    SELECT MAX(dailyNo) FROM Enquiry
    WHERE date(createdAt, '+330 minutes') = date('now', '+330 minutes')
  ) AS TEXT)
  WHERE key = 'enquiry:daily:' || date('now', '+330 minutes')
    AND CAST(value AS INTEGER) < COALESCE((
      SELECT MAX(dailyNo) FROM Enquiry
      WHERE date(createdAt, '+330 minutes') = date('now', '+330 minutes')
    ), 0);
