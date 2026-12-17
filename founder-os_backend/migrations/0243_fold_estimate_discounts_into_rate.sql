-- 0243 — Fold a stored estimate discount into the line RATE (2026-12-16).
--
-- SUPERSEDED 2026-12-17 (founder ask): new quotations carry a real
-- `discountPct` (mig 0254) — Sales see the list rate and the discount. This
-- fold remains the correct treatment for these HISTORICAL backfilled rows
-- only, where the pre-discount list is not recoverable.
--
-- Founder rule (and the dated quotation decision of 2026-12-09): a discount is
-- management's, never the sales view's. Sales see the FINAL price — the same
-- way an enquiry hands them `finalRate` and never the vendor rate, markup or
-- per-quote discount. So a backfilled line must print a net rate.
--
-- Migration 0242 copied Zoho's `rate` (the pre-discount list price) next to
-- the net `amount`, which left 30 lines across 4 quotes reading
--   rate 26,010 · qty 1 · GST 18% → amount 27,929.54
-- i.e. the row does not add up, and the gap silently IS the discount. Folding
-- the discount into the rate makes every row reconcile while revealing nothing:
--
--   rate := amount / (1 + gstPct/100) / qty
--
-- `amount` (what the client was billed) never changes, so no header total and
-- no quote total moves. It also keeps a later edit lossless: `normalizeItem`
-- re-derives a line's amount from rate × qty, which would otherwise resurrect
-- the list price on the first save of an editable backfilled quote.
--
-- Scope: ONLY rows of a backfilled quote (`zohoEstimateId <> ''`) whose rate
-- disagrees with their stored base. Sales-order lines are untouched here —
-- they render from `CrmSoItem` and `soLine` derives the printed net rate.
-- Idempotent: after the fold the predicate matches nothing.

UPDATE core_quote_item
SET rate = ROUND(amount / (1 + gstPct / 100.0) / qty, 4),
    updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE qty > 0
  AND quoteId IN (SELECT id FROM core_quote WHERE zohoEstimateId <> '')
  AND ABS(ROUND(rate * qty, 2) - ROUND(amount / (1 + gstPct / 100.0), 2)) > 0.05;

-- Keep the frozen snapshot in step with the lines it mirrors (only where it
-- actually disagrees, so a replay writes nothing).
WITH snap AS (
  SELECT q.id AS quoteId,
         (SELECT json_group_array(json_object(
                   'no', i.no, 'itemIndex', i.itemIndex, 'name', i.name, 'description', i.description,
                   'qty', i.qty, 'unit', i.unit, 'rate', i.rate, 'gstPct', i.gstPct,
                   'gstAmount', i.gstAmount, 'amount', i.amount, 'rateSource', i.rateSource))
            FROM core_quote_item i WHERE i.quoteId = q.id) AS js
  FROM core_quote q
  WHERE q.zohoEstimateId <> ''
    AND EXISTS (SELECT 1 FROM core_quote_item i WHERE i.quoteId = q.id)
)
UPDATE core_quote
SET itemsJson = (SELECT snap.js FROM snap WHERE snap.quoteId = core_quote.id)
WHERE id IN (SELECT snap.quoteId FROM snap
              JOIN core_quote q2 ON q2.id = snap.quoteId
             WHERE snap.js IS NOT NULL AND snap.js <> q2.itemsJson);