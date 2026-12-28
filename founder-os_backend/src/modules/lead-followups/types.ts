// modules/lead-followups/types.ts — Quick Capture follow-up thread shapes.
export type FollowupAttachmentType = 'image' | 'video' | 'pdf';

export interface LeadFollowupAttachment {
  name: string;
  type: FollowupAttachmentType;
  url: string;
}

export interface LeadFollowup {
  id: string;
  leadId: string;
  authorId: string;
  authorName: string;
  text: string;
  /** ISO instant for the next follow-up ('' = none). */
  nextFollowUpAt: string;
  attachments: LeadFollowupAttachment[];
  /** EnquiryComment id once mirrored into the linked enquiry thread. */
  enquiryCommentId: string;
  createdAt: string;
}

export interface LeadFollowupInput {
  text: string;
  nextFollowUpAt: string;
  attachments: LeadFollowupAttachment[];
}

export interface LeadFollowupSummary {
  followupCount: number;
  lastFollowupAt: string;
  nextFollowUpAt: string;
}

export interface CaptureLeadRef {
  id: string;
  leadNo: string;
  stage: string;
  enquiryId: string;
}
