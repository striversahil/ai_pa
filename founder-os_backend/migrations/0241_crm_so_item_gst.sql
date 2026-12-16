-- 0241 — CrmSoItem.gstPct: the Sales Order document prices each line exactly
-- like the quote it came from. `itemTotal` is the BASE amount (amount − gst);
-- Accept copies the quote line's gstPct, the sync copies Zoho's tax_percentage.
-- 0 = unknown (floor-added lines), and the document then prints the base only.
ALTER TABLE "CrmSoItem" ADD COLUMN gstPct REAL NOT NULL DEFAULT 0;
