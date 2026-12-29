-- 0287: Product Order Sheets.
-- ProductItem.orderSheetEnabled toggles a product's printable order sheet in
-- Product Line; ProductAttachment.role tags type-wise media as diagram,
-- photo or other so the sheet can place the measurement drawing and product
-- photo per product type. Both additive; existing rows default off/other.
ALTER TABLE "ProductItem" ADD COLUMN "orderSheetEnabled" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ProductAttachment" ADD COLUMN "role" TEXT NOT NULL DEFAULT 'other';
