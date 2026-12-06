-- 0211: the client's per-year accepted/declined business history.
-- D1 has no JSON column type: TEXT holds the versioned document
-- ({v:1,years:{...}}, paise integers), read only by the Customer detail payload.
-- Apply ONCE (ALTER TABLE is not idempotent).
ALTER TABLE "core_customer" ADD COLUMN "business_history" TEXT NOT NULL DEFAULT '{}';
