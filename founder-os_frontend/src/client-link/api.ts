// client-link/api.ts — enquiry / estimate → Customer Master link (Worker-only).
// mirror: founder-os_backend/src/modules/client-link/types.ts (wire shapes).
import { api } from "@/api/client";

export interface ClientSearchHit { id: string; name: string; district: string; state: string; country: string; zone: string; type: string; region: string; phoneTail: string }

export interface NewAccountInput {
  name: string; contactName: string; designation: string; phone: string; email: string;
  district: string; state: string; pincode: string; latitude: string; longitude: string; customerType: string;
}

export const EMPTY_ACCOUNT: NewAccountInput = {
  name: "", contactName: "", designation: "", phone: "", email: "",
  district: "", state: "", pincode: "", latitude: "", longitude: "", customerType: "",
};

/** What the enquiry form sends: an existing account or a new-account request. */
export type ClientLinkInput = { customerId: string } | { newAccount: NewAccountInput };

export interface ClientLinkRow {
  kind: "enquiry" | "estimate"; refId: string; customerId: string; customerName: string;
  matchKind: string; score: number; linkedByName: string; updatedAt: string;
}

export type RequestStatus = "pending" | "approved" | "linked" | "rejected";

export interface AccountRequest {
  id: string; enquiryId: string; enquiryLabel: string; region: string; name: string; contactName: string;
  designation: string; phone: string; email: string; district: string; state: string; pincode: string;
  latitude: string; longitude: string; customerType: string; status: RequestStatus;
  customerId: string; requestedByName: string; decidedByName: string; decisionNote: string;
  createdAt: string; decidedAt: string | null;
}

export interface LinkState { link: ClientLinkRow | null; request: AccountRequest | null }

export const searchClients = (q: string) =>
  api.get<{ hits: ClientSearchHit[] }>(`/client-link/search?q=${encodeURIComponent(q)}`);
export const fetchEnquiryLink = (id: string) => api.get<LinkState>(`/client-link/enquiries/${encodeURIComponent(id)}`);
export const saveEnquiryLink = (id: string, body: ClientLinkInput) =>
  api.put<LinkState>(`/client-link/enquiries/${encodeURIComponent(id)}`, body);
export const fetchAccountRequests = (status: "pending" | "all") =>
  api.get<{ requests: AccountRequest[] }>(`/client-link/requests?status=${status}`);
export const approveAccountRequest = (id: string, body: {
  customerType?: string; name?: string; contactName?: string; designation?: string; phone?: string;
  state?: string; district?: string; pincode?: string; linkTo?: string; note?: string;
}) =>
  api.post<{ request: AccountRequest }>(`/client-link/requests/${encodeURIComponent(id)}/approve`, body);
export const rejectAccountRequest = (id: string, note: string) =>
  api.post<{ request: AccountRequest }>(`/client-link/requests/${encodeURIComponent(id)}/reject`, { note });

/** A form value is complete when it names an account or carries the mandatory
 *  new-account facts (company, contact person, designation, phone, state). */
export function clientLinkError(v: ClientLinkInput | null): string | null {
  if (!v) return "Pick the client's account from Customer Master, or request a new account.";
  if ("customerId" in v) return v.customerId ? null : "Pick the client's account.";
  const n = v.newAccount;
  if (n.name.trim().length < 2) return "New account: enter the company name.";
  if (!n.contactName.trim()) return "New account: enter the primary contact person.";
  if (!n.designation.trim()) return "New account: enter the contact designation.";
  if (n.phone.replace(/\D/g, "").length < 10) return "New account: enter a valid 10-digit phone number.";
  if (!n.state.trim()) return "New account: select the state.";
  if (n.pincode.trim() && !/^\d{6}$/.test(n.pincode.trim())) return "New account: enter a 6-digit pincode or leave it blank.";
  return null;
}
