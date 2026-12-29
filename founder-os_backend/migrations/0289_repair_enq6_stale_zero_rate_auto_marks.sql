-- 0289 — repair Enquiry No 6 - 29 DEC TL (bb96a8f8-e4d8-4520-b615-90a5a9cf4950).
-- A stale pre-2026-12-28 Management tab auto-marked 18 zero-only lines
-- rateAvailable with the retired "₹0 rate not allowed — sales to price" note
-- at 2026-12-29T09:26:31.568Z and flipped rateStatus finalized. Clear ONLY
-- those auto-marks and return the enquiry to rates_received; keep the two
-- decided lines and the 20 explicit procurement "Refer to price list" lines
-- untouched. Idempotent: matches only the retired note + exact timestamp.
UPDATE Enquiry
SET items = (
      SELECT json_group_array(
        CASE
          WHEN json_extract(j.value, '$.rateAvailableNote') = '₹0 rate not allowed — sales to price'
           AND json_extract(j.value, '$.rateAvailableAt') = '2026-12-29T09:26:31.568Z'
          THEN json_remove(
            json_set(j.value, '$.rateAvailable', json('false')),
            '$.rateAvailableNote', '$.rateAvailableAt'
          )
          ELSE j.value
        END
        ORDER BY j.key
      )
      FROM json_each(Enquiry.items) j
    ),
    rateStatus = CASE WHEN rateStatus = 'finalized' THEN 'rates_received' ELSE rateStatus END,
    updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = 'bb96a8f8-e4d8-4520-b615-90a5a9cf4950'
  AND title = 'Enquiry No 6 - 29 DEC TL'
  AND EXISTS (
    SELECT 1 FROM json_each(Enquiry.items)
    WHERE json_extract(value, '$.rateAvailableNote') = '₹0 rate not allowed — sales to price'
      AND json_extract(value, '$.rateAvailableAt') = '2026-12-29T09:26:31.568Z'
  );
