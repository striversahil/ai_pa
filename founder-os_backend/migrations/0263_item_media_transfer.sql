-- 0261_item_media_transfer.sql — carry client item media Lead Engine → Quote → SO.
--
-- A Lead Engine enquiry item already stores its photos / PDFs in
-- Enquiry.items[].media. Quotes and dispatch lines had no column, so the
-- attachments stopped at the enquiry. Add a JSON array to both line tables,
-- then conservatively backfill existing rows where the quote line still points
-- at the same enquiry item (itemIndex + name) and accepted local orders match
-- the quote line number.
ALTER TABLE core_quote_item ADD COLUMN mediaJson TEXT NOT NULL DEFAULT '[]';
ALTER TABLE "CrmSoItem" ADD COLUMN mediaJson TEXT NOT NULL DEFAULT '[]';

-- Existing quotations: copy the matching enquiry item's media only when the
-- stored itemIndex still points at the same item name (edited/reordered lines
-- keep their original itemIndex; renamed/manual lines are left untouched).
UPDATE core_quote_item
SET mediaJson = COALESCE((
  SELECT json_extract(je.value, '$.media')
  FROM core_quote q
  JOIN Enquiry e ON e.id = q.enquiryId
  JOIN json_each(CASE WHEN json_valid(e.items) THEN e.items ELSE '[]' END) je
  WHERE q.id = core_quote_item.quoteId
    AND core_quote_item.itemIndex >= 0
    AND CAST(je.key AS INTEGER) = core_quote_item.itemIndex
    AND json_extract(je.value, '$.name') = core_quote_item.name
    AND json_type(je.value, '$.media') = 'array'
  LIMIT 1
), '[]')
WHERE mediaJson = '[]'
  AND itemIndex >= 0
  AND EXISTS (
    SELECT 1 FROM core_quote q
    JOIN Enquiry e ON e.id = q.enquiryId
    WHERE q.id = core_quote_item.quoteId
      AND json_valid(e.items)
      AND json_type(e.items) = 'array'
  );

-- Existing local sales orders: copy the accepted quote line's media by the
-- `local:<no>` line key. Zoho-synced lines and floor-added lines are untouched.
UPDATE "CrmSoItem"
SET mediaJson = COALESCE((
  SELECT qi.mediaJson
  FROM "CrmSalesOrder" so
  JOIN core_quote q ON q.soId = so.id
  JOIN core_quote_item qi ON qi.quoteId = q.id
  WHERE so.id = "CrmSoItem".soId
    AND qi.no = CAST(substr("CrmSoItem".lineKey, 7) AS INTEGER)
    AND qi.mediaJson <> '[]'
  LIMIT 1
), '[]')
WHERE mediaJson = '[]'
  AND lineKey LIKE 'local:%'
  AND EXISTS (
    SELECT 1
    FROM "CrmSalesOrder" so
    JOIN core_quote q ON q.soId = so.id
    JOIN core_quote_item qi ON qi.quoteId = q.id
    WHERE so.id = "CrmSoItem".soId
      AND qi.no = CAST(substr("CrmSoItem".lineKey, 7) AS INTEGER)
      AND qi.mediaJson <> '[]'
  );
