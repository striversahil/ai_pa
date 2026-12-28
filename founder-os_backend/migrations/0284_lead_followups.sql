-- 0284: Quick Capture lead follow-up thread.
--
-- One chronological thread per capture lead (core_lead id) with an optional
-- next-follow-up date/time and attachments (metadata only; bytes stay in the
-- existing EnquiryFile locker). Qualified leads mirror each follow-up into the
-- enquiry's sales comment thread exactly once (enquiryCommentId dedupe key).
-- core_lead is locked core; this is a sibling non-core table.
CREATE TABLE IF NOT EXISTS "LeadFollowup" (
  "id" TEXT PRIMARY KEY NOT NULL,
  "leadId" TEXT NOT NULL,
  "authorId" TEXT NOT NULL DEFAULT '',
  "authorName" TEXT NOT NULL DEFAULT '',
  "text" TEXT NOT NULL DEFAULT '',
  "nextFollowUpAt" TEXT NOT NULL DEFAULT '',
  "attachmentsJson" TEXT NOT NULL DEFAULT '[]',
  "enquiryCommentId" TEXT NOT NULL DEFAULT '',
  "createdAt" TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS "LeadFollowup_lead_created_idx"
  ON "LeadFollowup"("leadId", "createdAt");
CREATE INDEX IF NOT EXISTS "LeadFollowup_next_idx"
  ON "LeadFollowup"("nextFollowUpAt");
