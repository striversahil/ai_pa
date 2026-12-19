-- 0265_hr_attendance_policy_plus.sql — policy PDF + attendance status override.
--
-- Policy PDF: the HumanResourcesPolicy singleton row also points at one PDF in
-- CHAT_FILES KV (hrdocs/policy/<uuid>.pdf) so the written policy has a file
-- copy beside the editable rules.
--
-- Attendance adjust: times come ONLY from verified device punches. HR can
-- override a day's status only with a mandatory remark; the override is stored
-- separately from the auto-derived status so a policy change still flows
-- through unless HR explicitly adjusted that day.

ALTER TABLE "HumanResourcesPolicy" ADD COLUMN "pdfFileName" TEXT;
ALTER TABLE "HumanResourcesPolicy" ADD COLUMN "pdfSize" INTEGER;
ALTER TABLE "HumanResourcesPolicy" ADD COLUMN "pdfKvKey" TEXT;
ALTER TABLE "HumanResourcesPolicy" ADD COLUMN "pdfUploadedBy" TEXT;
ALTER TABLE "HumanResourcesPolicy" ADD COLUMN "pdfUploadedAt" TEXT;

ALTER TABLE "HumanResourcesAttendance" ADD COLUMN "overrideStatus" TEXT;
ALTER TABLE "HumanResourcesAttendance" ADD COLUMN "adjustRemark" TEXT;
ALTER TABLE "HumanResourcesAttendance" ADD COLUMN "adjustedBy" TEXT;
