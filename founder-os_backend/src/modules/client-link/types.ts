// ── Client link: enquiries + open estimates → Customer Master (mig 0217) ─────
// mirror: founder-os_frontend/src/client-link/api.ts (wire shapes).
import type { CustomerUnitInput } from '../master-data/types';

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
  /** Selected Customer Master unit ('' = customer has no units / legacy). */
  unitId: string;
  unitName: string;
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
  /** Full new-account payload stored with the request (null on legacy rows). */
  payload: AccountPayload | null;
}

/** Normalized full new-account payload (complete New client popup). */
export interface AccountPayload {
  name: string;
  contactName: string;
  designation: string;
  phone: string;
  phones: string[];
  email: string;
  customerType: string;
  customerTypes: string[];
  emails: string[];
  gstin: string;
  country: string;
  state: string;
  district: string;
  pincode: string;
  latitude: string;
  longitude: string;
  shippingAddress: string;
  billingAddress: string;
  officeAddress: string;
  factoryAddress: string;
  notes: string;
  units: CustomerUnitInput[];
  /** Unit name this enquiry is for (required when units were supplied). */
  enquiryUnitName: string;
}

/** What the create form sends: an existing account, or a request for one.
 *  Legacy inline fields (name/contactName/phone/customerType/email) remain
 *  accepted; full popup fields override them when present. */
export interface NewAccountInput {
  name?: string;
  contactName?: string;
  designation?: string;
  phone?: string;
  phones?: string[];
  email?: string;
  district?: string;
  state?: string;
  pincode?: string;
  latitude?: string;
  longitude?: string;
  customerType?: string;
  customerTypes?: string[];
  emails?: string[];
  gstin?: string;
  country?: string;
  shippingAddress?: string;
  billingAddress?: string;
  officeAddress?: string;
  factoryAddress?: string;
  notes?: string;
  units?: CustomerUnitInput[];
  enquiryUnitName?: string;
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
