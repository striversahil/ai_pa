-- 0242 — Backfill every Zoho estimate we still hold into Sales → Quotes.
--
-- Founder ask (2026-12-16): every estimate Zoho recorded as sent / accepted /
-- declined becomes a local quotation with a NEW EST-YYMMNNNN number, keeping
-- the stored status, the money we hold and its link to the sales order the
-- dispatch floor already carries. draft + invoiced are deliberately skipped.
--
-- Guarantees
--   · ADDITIVE ONLY. This file INSERTs core_quote / core_quote_item / Setting
--     and re-derives core_quote.itemsJson for the rows it added. It never
--     writes, updates or deletes CrmSalesOrder or CrmSoItem, so the dispatch
--     floor keeps running: zero downtime, zero data loss. The quote points at
--     the order it already has (soId) instead of duplicating it.
--   · IDEMPOTENT. A row is skipped once core_quote.zohoEstimateId holds
--     `zq-<estimateId>`, so the file can be re-applied safely.
--   · NUMBERING. EST-YYMMNNNN from the estimate's own month. serial = its row
--     number inside that month, offset by any EST- number that month already
--     holds, so an app quote issued since the cutover is never re-issued.
--   · LINES. An accepted quote with a sales order copies NO lines: its document
--     renders from the order's own CrmSoItem rows (floor quantities, GST rate
--     and dispatch state included) via buildSoDocument. Every other quote
--     copies the EstimateDetail lines when Zoho stored them (their `amount` is
--     the taxable value, so GST is added on top), otherwise ONE honest line
--     `As per estimate <number>` carrying the stored total, so the document
--     always reconciles with its header.
--   · An accepted quote keeps `total` = the order's gross value so the board
--     and the Analyzer money figures match what the client actually bought.

-- ── 1. Headers ───────────────────────────────────────────────────────────────
INSERT INTO core_quote (
  id, quoteNo, enquiryId, org, clientName, contactName, contactEmail, contactPhone, shipAddress,
  currency, status, source, itemsJson, gstPctDefault, subTotal, gstTotal, total,
  issuedAt, issuedBy, sentAt, acceptedAt, declinedAt, soId, soNumber,
  zohoEstimateId, zohoStatus, region, createdBy, createdAt, updatedAt
)
WITH scoped AS (
  SELECT e.estimateId, e.estimateNumber, e.customerName, e.total, e.date, e.status,
         e.organizationId, e.region, e.createdBy, e.contactName, e.contactPhone, e.contactEmail,
         e.acceptedAt, e.declinedAt,
         substr(e.date, 3, 2) || substr(e.date, 6, 2) AS ym,
         substr(e.date, 1, 10) || 'T06:30:00.000Z' AS at
  FROM Estimate e
  WHERE e.status IN ('sent', 'accepted', 'declined')
    AND e.date IS NOT NULL AND length(e.date) >= 10
    -- already backfilled
    AND NOT EXISTS (SELECT 1 FROM core_quote q WHERE q.zohoEstimateId = 'zq-' || e.estimateId)
    -- the enquiry already has a local quote: never show the same deal twice
    AND NOT EXISTS (
      SELECT 1 FROM Enquiry en JOIN core_quote q2 ON q2.enquiryId = en.id
      WHERE en.estNumber = e.estimateNumber
    )
),
linked AS (
  -- The order the floor already holds for this estimate. A duplicated reference
  -- resolves to the live order (a cancelled twin loses), newest first.
  SELECT s.estimateId, o.id AS soId, o.soNumber, o.value AS soValue,
         (SELECT ROUND(SUM(i.itemTotal)) FROM CrmSoItem i
           WHERE i.soId = o.id AND i.removedAt IS NULL) AS baseSum
  FROM scoped s
  JOIN CrmSalesOrder o ON o.referenceNumber = s.estimateNumber
  WHERE s.status = 'accepted'
    AND o.id = (SELECT o2.id FROM CrmSalesOrder o2
                 WHERE o2.referenceNumber = s.estimateNumber
                 ORDER BY (o2.lifecycle = 'cancelled') ASC, o2.createdAt DESC, o2.id DESC
                 LIMIT 1)
),
detail AS (
  -- Totals are derived from the SAME line rows the document prints, so a
  -- quote's header can never disagree with its own sheet (one legacy estimate
  -- stores a line set that no longer sums to its header — the lines win).
  SELECT d.estimateId,
         (SELECT COALESCE(SUM(ROUND(json_extract(j.value, '$.amount')
                    * COALESCE(json_extract(j.value, '$.taxPct'), 0) / 100.0, 2)), 0)
            FROM json_each(d.itemsJson) j) AS gstTotal,
         (SELECT COALESCE(SUM(ROUND(json_extract(j.value, '$.amount')
                    * (1 + COALESCE(json_extract(j.value, '$.taxPct'), 0) / 100.0), 2)), 0)
            FROM json_each(d.itemsJson) j) AS total
  FROM EstimateDetail d
  WHERE json_valid(d.itemsJson) AND json_array_length(d.itemsJson) > 0
),
ranked AS (
  SELECT s.*,
         ROW_NUMBER() OVER (PARTITION BY s.ym ORDER BY s.date, s.estimateId)
         + COALESCE((SELECT MAX(CAST(substr(q3.quoteNo, 9, 4) AS INTEGER)) FROM core_quote q3
                      WHERE q3.quoteNo LIKE 'EST-' || s.ym || '%'), 0) AS serial
  FROM scoped s
)
SELECT
  'zq-' || r.estimateId,
  printf('EST-%s%04d', r.ym, r.serial),
  COALESCE((SELECT en.id FROM Enquiry en WHERE en.estNumber = r.estimateNumber LIMIT 1), ''),
  COALESCE(r.organizationId, ''),
  COALESCE(r.customerName, ''),
  COALESCE(r.contactName, ''), COALESCE(r.contactEmail, ''), COALESCE(r.contactPhone, ''),
  '',
  'INR', r.status, 'app',
  -- itemsJson is re-derived from the item rows below; a linked quote keeps '[]'
  CASE WHEN l.soId IS NULL AND d.estimateId IS NULL
       THEN json_array(json_object('no', 1, 'itemIndex', -1,
              'name', 'As per estimate ' || r.estimateNumber, 'description', '', 'qty', 1, 'unit', '',
              'rate', COALESCE(r.total, 0), 'gstPct', 0, 'gstAmount', 0,
              'amount', COALESCE(r.total, 0), 'rateSource', 'manual'))
       ELSE '[]' END,
  0,
  CASE WHEN l.soId IS NOT NULL THEN COALESCE(l.baseSum, 0)
       WHEN d.estimateId IS NOT NULL THEN COALESCE(d.total, 0) - COALESCE(d.gstTotal, 0)
       ELSE COALESCE(r.total, 0) END,
  CASE WHEN l.soId IS NOT NULL THEN COALESCE(l.soValue, 0) - COALESCE(l.baseSum, 0)
       WHEN d.estimateId IS NOT NULL THEN COALESCE(d.gstTotal, 0)
       ELSE 0 END,
  CASE WHEN l.soId IS NOT NULL THEN COALESCE(l.soValue, 0)
       WHEN d.estimateId IS NOT NULL THEN COALESCE(d.total, 0)
       ELSE COALESCE(r.total, 0) END,
  r.at,
  COALESCE(NULLIF(r.createdBy, ''), 'Zoho sync'),
  r.at,
  CASE WHEN r.status = 'accepted'
       THEN substr(COALESCE(NULLIF(r.acceptedAt, ''), r.date), 1, 10) || 'T06:30:00.000Z' ELSE '' END,
  CASE WHEN r.status = 'declined'
       THEN substr(COALESCE(NULLIF(r.declinedAt, ''), r.date), 1, 10) || 'T06:30:00.000Z' ELSE '' END,
  CASE WHEN l.soId IS NOT NULL THEN l.soId ELSE '' END,
  CASE WHEN l.soId IS NOT NULL THEN COALESCE(l.soNumber, '') ELSE '' END,
  'zq-' || r.estimateId,
  r.status,
  COALESCE(r.region, ''),
  COALESCE(NULLIF(r.createdBy, ''), 'Zoho sync'),
  r.at, r.at
FROM ranked r
LEFT JOIN linked l ON l.estimateId = r.estimateId
LEFT JOIN detail d ON d.estimateId = r.estimateId;

-- ── 2. Lines from the stored Zoho detail (quotes with no sales order) ────────
INSERT INTO core_quote_item (
  id, quoteId, no, itemIndex, name, description, qty, unit, rate, gstPct, gstAmount, amount,
  rateSource, createdAt, updatedAt
)
SELECT 'zqi-' || d.estimateId || '-' || je.key,
       q.id,
       CAST(je.key AS INTEGER) + 1,
       CAST(je.key AS INTEGER),
       -- Zoho leaves `name` blank on many lines and puts the product in the
       -- description; the floor shows `name || description`, so mirror it here.
       COALESCE(NULLIF(json_extract(je.value, '$.name'), ''),
                json_extract(je.value, '$.description'), ''),
       COALESCE(json_extract(je.value, '$.description'), ''),
       COALESCE(json_extract(je.value, '$.qty'), 0),
       COALESCE(json_extract(je.value, '$.unit'), ''),
       COALESCE(json_extract(je.value, '$.rate'), 0),
       COALESCE(json_extract(je.value, '$.taxPct'), 0),
       -- Zoho's detail `amount` is the line's TAXABLE value, so GST is added on top
       ROUND(COALESCE(json_extract(je.value, '$.amount'), 0)
             * COALESCE(json_extract(je.value, '$.taxPct'), 0) / 100.0, 2),
       ROUND(COALESCE(json_extract(je.value, '$.amount'), 0)
             * (1 + COALESCE(json_extract(je.value, '$.taxPct'), 0) / 100.0), 2),
       'manual', q.createdAt, q.updatedAt
FROM core_quote q
JOIN Estimate e ON q.zohoEstimateId = 'zq-' || e.estimateId
JOIN EstimateDetail d ON d.estimateId = e.estimateId
JOIN json_each(d.itemsJson) je
WHERE q.soId = ''
  AND json_valid(d.itemsJson) AND json_array_length(d.itemsJson) > 0
  AND NOT EXISTS (SELECT 1 FROM core_quote_item i WHERE i.quoteId = q.id);

-- ── 3. One honest line for a quote with no stored detail ─────────────────────
INSERT INTO core_quote_item (
  id, quoteId, no, itemIndex, name, description, qty, unit, rate, gstPct, gstAmount, amount,
  rateSource, createdAt, updatedAt
)
SELECT 'zqi-' || q.id || '-0', q.id, 1, -1,
       'As per estimate ' || COALESCE(e.estimateNumber, q.quoteNo),
       '', 1, '',
       COALESCE(q.subTotal, 0) + COALESCE(q.gstTotal, 0), 0, 0,
       COALESCE(q.subTotal, 0) + COALESCE(q.gstTotal, 0),
       'manual', q.createdAt, q.updatedAt
FROM core_quote q
JOIN Estimate e ON q.zohoEstimateId = 'zq-' || e.estimateId
WHERE q.soId = ''
  AND NOT EXISTS (SELECT 1 FROM core_quote_item i WHERE i.quoteId = q.id);

-- ── 4. itemsJson is the frozen CoreQuoteItem snapshot, never the source shape ─
UPDATE core_quote
SET itemsJson = (
  SELECT json_group_array(json_object(
           'no', i.no, 'itemIndex', i.itemIndex, 'name', i.name, 'description', i.description,
           'qty', i.qty, 'unit', i.unit, 'rate', i.rate, 'gstPct', i.gstPct,
           'gstAmount', i.gstAmount, 'amount', i.amount, 'rateSource', i.rateSource))
  FROM core_quote_item i WHERE i.quoteId = core_quote.id ORDER BY i.no
)
WHERE zohoEstimateId <> ''
  AND itemsJson = '[]'
  AND EXISTS (SELECT 1 FROM core_quote_item i WHERE i.quoteId = core_quote.id);

-- ── 5. Point each month's counter at the highest serial that month now holds ─
-- Derived from the table (not recomputed), so a re-run can never lower a
-- counter and an app quote issued during the cutover keeps its number.
INSERT INTO Setting (key, value, updatedAt)
SELECT 'core_quote:monthly:' || substr(quoteNo, 5, 4),
       CAST(MAX(CAST(substr(quoteNo, 9, 4) AS INTEGER)) AS TEXT),
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM core_quote
WHERE quoteNo LIKE 'EST-________'
  -- only a month that actually needs raising is touched, so a replay is a no-op
  AND CAST(substr(quoteNo, 9, 4) AS INTEGER) >
      COALESCE((SELECT CAST(s.value AS INTEGER) FROM Setting s
                 WHERE s.key = 'core_quote:monthly:' || substr(quoteNo, 5, 4)), 0)
GROUP BY substr(quoteNo, 5, 4)
ON CONFLICT(key) DO UPDATE SET
  value = CAST(MAX(CAST(value AS INTEGER), CAST(excluded.value AS INTEGER)) AS TEXT),
  updatedAt = excluded.updatedAt;
