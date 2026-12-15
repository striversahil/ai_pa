// lead-prefill.ts — Quick Capture → EnquiryModal prefill (Lead Engine).
// A New lead hands company/contact/product + captureLeadId; the modal opens
// in create mode with the form prefilled and carries the lead through save.
// EnquiryModal re-exports LeadPrefill so existing imports keep working.
import type { Enquiry } from "../../types";

/** A Quick Capture lead hands its exact language + source (create only). */
export interface LeadPrefill {
  clientCompany?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  /** Lead language → the enquiry's unstructured description. */
  description?: string;
  sourceName?: string;
  captureLeadId?: string;
}

/** Prefill applies in create mode only — never over an edited enquiry. */
export function leadPrefillFor(editingEnquiry: Enquiry | null, prefill: LeadPrefill | null): LeadPrefill | null {
  return !editingEnquiry ? prefill : null;
}

/** Attach the lead id on create so the enquiry links it Qualified. */
export function withCaptureLeadId<T extends object>(isCreate: boolean, pre: LeadPrefill | null, data: T): T {
  return isCreate && pre?.captureLeadId ? { ...data, captureLeadId: pre.captureLeadId } : data;
}
