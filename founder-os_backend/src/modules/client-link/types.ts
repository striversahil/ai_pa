// ── Client link: enquiries + open estimates → Customer Master (mig 0217) ─────
// mirror: founder-os_frontend/src/client-link/api.ts (wire shapes).

export type LinkKind = 'enquiry' | 'estimate';

/** How a link was decided. The first group carries a customerId. */
export type LinkMatchKind =
  | 'picked' | 'approved' | 'enquiry' | 'zoho' | 'segment'
  | 'exact' | 'stripped' | 'compact' | 'phone' | 'email' | 'fuzzy' | 'international'
  | 'suggested' | 'ambiguous' | 'unmatched';

export interface ClientLinkRow {
  kind: LinkKind;
  refId: string;
  customerId: string;
  customerName: string;
  matchKind: LinkMatchKind | '';
  score: number;
  candidates: Array<{ id: string; name: string; region: string; score: number }>;
  linkedByName: string;
  updatedAt: string;
}

export type RequestStatus = 'pending' | 'approved' | 'linked' | 'rejected';

export interface AccountRequest {
  id: string;
  enquiryId: string;
  enquiryLabel: string;
  region: string;
  name: string;
  contactName: string;
  designation: string;
  phone: string;
  email: string;
  district: string;
  state: string;
  pincode: string;
  latitude: string;
  longitude: string;
  customerType: string;
  status: RequestStatus;
  customerId: string;
  requestedByName: string;
  decidedByName: string;
  decisionNote: string;
  createdAt: string;
  decidedAt: string | null;
}

/** What the create form sends: an existing account, or a request for one. */
export interface NewAccountInput {
  name?: string;
  contactName?: string;
  designation?: string;
  phone?: string;
  email?: string;
  district?: string;
  state?: string;
  pincode?: string;
  latitude?: string;
  longitude?: string;
  customerType?: string;
}

export interface ClientSearchHit {
  id: string;
  name: string;
  district: string;
  state: string;
  country: string;
  zone: string;
  type: string;
  region: string;
  phoneTail: string;
}

export interface MapReport {
  scanned: number;
  linked: number;
  unmatched: number;
  byKind: Record<string, number>;
}

export class ClientLinkError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Match kinds that carry a Customer Master id. */
export const LINKED_KINDS: ReadonlySet<string> = new Set([
  'picked', 'approved', 'enquiry', 'zoho', 'segment',
  'exact', 'stripped', 'compact', 'phone', 'email', 'fuzzy', 'international',
]);
