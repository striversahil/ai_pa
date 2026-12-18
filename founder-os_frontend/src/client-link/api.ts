// client-link/api.ts — enquiry / estimate → Customer Master link (Worker-only).
// mirror: founder-os_backend/src/modules/client-link/types.ts (wire shapes).
import { api } from "@/api/client";

export interface ClientSearchHit { id: string; name: string; district: string; state: string; country: string; zone: string; type: string; region: string; phoneTail: string }

export interface NewAccountInput {
  name: string; contactName: string; phone: string; email: string; district: string; state: string;
  pincode: string; latitude: string; longitude: string; customerType: string;
}

/** What the enquiry form sends: an existing account or a new-account request. */
export type ClientLinkInput = { customerId: string } | { newAccount: NewAccountInput };

export interface ClientLinkRow {
  kind: "enquiry" | "estimate"; refId: string; customerId: string; customerName: string;
  matchKind: string; score: number; linkedByName: string; updatedAt: string;
}

export type RequestStatus = "pending" | "approved" | "linked" | "rejected";

export interface AccountRequest {
  id: string; enquiryId: string; enquiryLabel: string; region: string; name: string; contactName: string;
  phone: string; email: string; district: string; state: string; pincode: string; latitude: string; longitude: string;
  customerType: string; status: RequestStatus;
  customerId: string; requestedByName: string; decidedByName: string; decisionNote: string;
  createdAt: string; decidedAt: string | null;
}

export interface LinkState { link: ClientLinkRow | null; request: AccountRequest | null }

export const EMPTY_ACCOUNT: NewAccountInput = {
  name: "", contactName: "", phone: "", email: "", district: "", state: "",
  pincode: "", latitude: "", longitude: "", customerType: "",
};

export const searchClients = (q: string) =>
  api.get<{ hits: ClientSearchHit[] }>(`/client-link/search?q=${encodeURIComponent(q)}`);
export const fetchEnquiryLink = (id: string) => api.get<LinkState>(`/client-link/enquiries/${encodeURIComponent(id)}`);
export const saveEnquiryLink = (id: string, body: ClientLinkInput) =>
  api.put<LinkState>(`/client-link/enquiries/${encodeURIComponent(id)}`, body);
export const fetchAccountRequests = (status: "pending" | "all") =>
  api.get<{ requests: AccountRequest[] }>(`/client-link/requests?status=${status}`);
export const approveAccountRequest = (id: string, body: { customerType?: string; name?: string; linkTo?: string; note?: string }) =>
  api.post<{ request: AccountRequest }>(`/client-link/requests/${encodeURIComponent(id)}/approve`, body);
export const rejectAccountRequest = (id: string, note: string) =>
  api.post<{ request: AccountRequest }>(`/client-link/requests/${encodeURIComponent(id)}/reject`, { note });

/** A form value is complete when it names an account or a request with name + 10-digit phone. */
export function clientLinkError(v: ClientLinkInput | null): string | null {
  if (!v) return "Pick the client's account from Customer Master, or request a new account.";
  if ("customerId" in v) return v.customerId ? null : "Pick the client's account.";
  if (v.newAccount.name.trim().length < 2) return "New account: enter the company name.";
  if (v.newAccount.phone.replace(/\D/g, "").length < 10) return "New account: enter a 10-digit phone number.";
  if (v.newAccount.pincode.trim() && !/^\d{6}$/.test(v.newAccount.pincode.trim())) return "New account: enter a 6-digit pincode or leave it blank.";
  return null;
}
