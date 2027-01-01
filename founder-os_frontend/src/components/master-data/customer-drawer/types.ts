// Customer drawer draft — EXACTLY the transformed extract's contract:
// zone · location{state, city, pincode, latitude, longitude} · company-name ·
// customer-type · status · primary_contact · secondary_contact[] ·
// valid_emails[] · addresses{shipping,billing,office,factory} · gstin ·
// Customer ID (Zoho). No display name, owner, pipeline or order counters.
import type { MasterContact } from "@/master-data/types";

/** One repeatable additional-contact row; phones stay multi-line text in the
 * form and are split into the API's string[] on save. */
export interface DraftContact {
  name: string;
  designation: string;
  phones: string;
  emails: string;
}

export interface Draft {
  companyName: string;
  /** Every client family this client falls in (first = primary). */
  customerTypes: string[];
  /** Typed answers to the Controller-owned schema (field key → value). */
  extra: Record<string, unknown>;
  contactPerson: string;
  designation: string;
  phones: string;
  emails: string;
  secondaryContacts: DraftContact[];
  gstin: string;
  zone: string;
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
  status: string;
  notes: string;
}

export function secondaryFromCustomer(contacts: MasterContact[]): DraftContact[] {
  return contacts.map((c) => ({
    name: c.name,
    designation: c.designation,
    phones: c.phones.join("\n"),
    emails: (c.emails ?? []).join("\n"),
  }));
}
