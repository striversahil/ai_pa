// client-link/api.ts — enquiry / estimate → Customer Master link (Worker-only).
// mirror: founder-os_backend/src/modules/client-link/types.ts (wire shapes).
import { api } from "@/api/client";
import type { CustomerUnitInput } from "@/master-data/types";

export interface ClientSearchHit { id: string; name: string; district: string; state: string; country: string; zone: string; type: string; region: string; phoneTail: string }
export interface ClientUnitOption { id: string; name: string; district: string; state: string; region: string; zone: string }

export interface NewAccountInput {
  name: string; contactName: string; designation: string; phone: string; email: string;
  customerType: string; customerTypes?: string[]; phones?: string[]; emails?: string[];
  gstin?: string; country?: string;
  district: string; state: string; pincode: string; latitude: string; longitude: string;
  shippingAddress?: string; billingAddress?: string; officeAddress?: string; factoryAddress?: string;
  notes?: string; units?: CustomerUnitInput[]; enquiryUnitName?: string;
}

/** Normalized full payload stored on an approval request. */
export interface AccountPayload {
  name: string; contactName: string; designation: string; phone: string; phones: string[];
  email: string; customerType: string; customerTypes: string[]; emails: string[];
  gstin: string; country: string; state: string; district: string; pincode: string;
  latitude: string; longitude: string; shippingAddress: string; billingAddress: string;
  officeAddress: string; factoryAddress: string; notes: string;
  units: CustomerUnitInput[]; enquiryUnitName: string;
}

export const EMPTY_ACCOUNT: NewAccountInput = {
  name: "", contactName: "", designation: "", phone: "", email: "",
  district: "", state: "", pincode: "", latitude: "", longitude: "", customerType: "",
};

/** What the enquiry form sends: an existing account (+ unit when it has units)
 *  or a full new-account payload (created directly for approved users, or
 *  stored as an approval request for everyone else). */
export type ClientLinkInput = { customerId: string; unitId?: string } | { newAccount: NewAccountInput };

export interface ClientLinkRow {
  kind: "enquiry" | "estimate"; refId: string; customerId: string; customerName: string;
  unitId?: string; unitName?: string;
  matchKind: string; score: number; linkedByName: string; updatedAt: string;
}

export type RequestStatus = "pending" | "approved" | "linked" | "rejected";

export interface AccountRequest {
  id: string; enquiryId: string; enquiryLabel: string; region: string; name: string; contactName: string;
  designation: string; phone: string; email: string; district: string; state: string; pincode: string;
  latitude: string; longitude: string; customerType: string; status: RequestStatus;
  customerId: string; requestedByName: string; decidedByName: string; decisionNote: string;
  createdAt: string; decidedAt: string | null; payload?: AccountPayload | null;
}

export interface LinkState { link: ClientLinkRow | null; request: AccountRequest | null }

export const searchClients = (q: string) =>
  api.get<{ hits: ClientSearchHit[] }>(`/client-link/search?q=${encodeURIComponent(q)}`);
export const fetchEnquiryLink = (id: string) => api.get<LinkState>(`/client-link/enquiries/${encodeURIComponent(id)}`);
export const saveEnquiryLink = (id: string, body: ClientLinkInput) =>
  api.put<LinkState>(`/client-link/enquiries/${encodeURIComponent(id)}`, body);
export const fetchClientLinkCapabilities = () =>
  api.get<{ canCreate: boolean }>("/client-link/capabilities");
export const fetchCustomerUnits = (customerId: string) =>
  api.get<{ units: ClientUnitOption[] }>(`/client-link/customers/${encodeURIComponent(customerId)}/units`);
export const fetchAccountRequests = (status: "pending" | "all") =>
  api.get<{ requests: AccountRequest[] }>(`/client-link/requests?status=${status}`);
export const approveAccountRequest = (id: string, body: {
  customerType?: string; name?: string; contactName?: string; designation?: string; phone?: string;
  email?: string; state?: string; district?: string; pincode?: string; linkTo?: string;
  unitId?: string; note?: string;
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
  const phone = (n.phones?.length ? n.phones.join(",") : n.phone).replace(/\D/g, "");
  if (phone.length < 10) return "New account: enter a valid 10-digit phone number.";
  if (!n.state.trim()) return "New account: select the state.";
  if (n.pincode.trim() && !/^\d{6}$/.test(n.pincode.trim())) return "New account: enter a 6-digit pincode or leave it blank.";
  const types = n.customerTypes?.length ? n.customerTypes : (n.customerType ? [n.customerType] : []);
  if (types.length === 0) return "New account: choose at least one client type.";
  const units = n.units ?? [];
  for (const unit of units) {
    if (!String(unit.name ?? "").trim()) return "New account: every unit needs a name.";
    if (!String(unit.state ?? "").trim()) return `New account: unit "${unit.name}" needs a state / province.`;
  }
  if (units.length > 1 && !n.enquiryUnitName?.trim()) return "New account: choose which unit this enquiry is for.";
  return null;
}
