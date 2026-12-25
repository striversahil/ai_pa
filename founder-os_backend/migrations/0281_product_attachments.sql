-- 0281: Product Line attachments (images, PDFs, videos, arbitrary files/links)
-- per product and optionally per value of the product's type-selection spec.
--
-- ProductItem.typeSpecKey is optional: empty = General attachments only. A
-- non-empty value names a choice spec (e.g. coupling_type) whose enum values
-- become attachment groups. Metadata rows live here; uploaded bytes live in
-- the private R2 bucket under `product-line/` (link rows store externalUrl).

ALTER TABLE "ProductItem" ADD COLUMN "typeSpecKey" TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS "ProductAttachment" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "productId" TEXT NOT NULL,
  "specKey" TEXT NOT NULL DEFAULT '',
  "specValue" TEXT NOT NULL DEFAULT '',
  "title" TEXT NOT NULL DEFAULT '',
  "kind" TEXT NOT NULL DEFAULT 'file',
  "source" TEXT NOT NULL DEFAULT 'upload',
  "fileName" TEXT NOT NULL DEFAULT '',
  "mime" TEXT NOT NULL DEFAULT 'application/octet-stream',
  "size" INTEGER NOT NULL DEFAULT 0,
  "storageKey" TEXT NOT NULL DEFAULT '',
  "externalUrl" TEXT NOT NULL DEFAULT '',
  "provider" TEXT NOT NULL DEFAULT '',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdBy" TEXT NOT NULL DEFAULT '',
  "createdAt" TEXT NOT NULL,
  "updatedAt" TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS "ProductAttachment_product_scope_idx"
  ON "ProductAttachment"("productId", "specKey", "specValue", "sortOrder");
