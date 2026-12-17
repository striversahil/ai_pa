-- 0249: a Sales query on a quoted enquiry now IS the revision (founder ask
-- 2026-12-17, enquiry-threads/revision.ts). Bring the quoted enquiries that
-- already carry an open Sales-raised query under revision, so they sit in the
-- Sales Lead stage until that query is resolved. Same three writes as
-- reopenSentRevision; conditional, so re-running is a no-op.
UPDATE Enquiry
   SET rateStatus = 'finalized',
       procurementSubmittedAt = '',
       sentRevisionAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
       updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE rateStatus = 'sent'
   AND COALESCE(sentRevisionAt, '') = ''
   AND id IN (SELECT enquiryId FROM EnquiryThread
               WHERE channel = 'sales' AND openedBy = 'sales' AND status = 'open');
