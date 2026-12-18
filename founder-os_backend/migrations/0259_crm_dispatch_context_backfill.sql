-- 0259_crm_dispatch_context_backfill.sql — recover the sales dispatch note +
-- reference for orders accepted before the Accept mapping fix (2026-12-18).
--
-- Accept validated the mandatory context and wrote it into the quote's status
-- comment ("Accepted — Sales Order SO-… created (unscheduled) · Dispatch ref
-- <ref>: <note>"), but spread `{ note, refNo }` into buildOrderRows which reads
-- `dispatchNote` / `dispatchRefNo`, so both order columns stayed ''. Backfill
-- only blank local orders from that comment; existing values are never
-- overwritten and legacy orders without the comment are untouched.
UPDATE "CrmSalesOrder"
SET
  dispatchRefNo = COALESCE((
    SELECT trim(substr(substr(c.text, instr(c.text, 'Dispatch ref ') + 13), 1,
      instr(substr(c.text, instr(c.text, 'Dispatch ref ') + 13), ':') - 1))
    FROM core_quote_comment c
    JOIN core_quote q ON q.id = c.quoteId
    WHERE q.soId = "CrmSalesOrder".id
      AND c.text LIKE 'Accepted %Dispatch ref %'
      AND instr(substr(c.text, instr(c.text, 'Dispatch ref ') + 13), ':') > 0
    ORDER BY c.at DESC LIMIT 1
  ), dispatchRefNo),
  dispatchNote = COALESCE((
    SELECT trim(substr(substr(c.text, instr(c.text, 'Dispatch ref ') + 13),
      instr(substr(c.text, instr(c.text, 'Dispatch ref ') + 13), ':') + 1))
    FROM core_quote_comment c
    JOIN core_quote q ON q.id = c.quoteId
    WHERE q.soId = "CrmSalesOrder".id
      AND c.text LIKE 'Accepted %Dispatch ref %'
      AND instr(substr(c.text, instr(c.text, 'Dispatch ref ') + 13), ':') > 0
    ORDER BY c.at DESC LIMIT 1
  ), dispatchNote)
WHERE dispatchRefNo = '' AND dispatchNote = ''
  AND EXISTS (
    SELECT 1
    FROM core_quote_comment c
    JOIN core_quote q ON q.id = c.quoteId
    WHERE q.soId = "CrmSalesOrder".id
      AND c.text LIKE 'Accepted %Dispatch ref %'
      AND instr(substr(c.text, instr(c.text, 'Dispatch ref ') + 13), ':') > 0
  );
