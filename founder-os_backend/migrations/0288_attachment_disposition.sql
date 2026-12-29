-- 0288: custom attachment disposition label.
-- AttachmentRole gains Product video + custom; custom labels ride roleLabel
-- alongside role='custom'. Additive; existing rows keep role='other', roleLabel=''.
ALTER TABLE "ProductAttachment" ADD COLUMN "roleLabel" TEXT NOT NULL DEFAULT '';
