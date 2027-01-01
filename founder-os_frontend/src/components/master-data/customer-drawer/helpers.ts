// Customer drawer helpers — draft ⇄ API payload.
//
// mirror: founder-os_backend/src/modules/master-data/service.ts
// `sanitizePatch` + store.ts `PATCH_COLUMNS` (same keys and string semantics).
import type { MasterCustomerDetail, CustomerPatch } from "@/master-data/types";
import type { Draft } from "./types";
import { secondaryFromCustomer } from "./types";

export const DRAFT_KEYS: Array<keyof Draft> = [
  "companyName", "customerTypes", "extra", "contactPerson", "designation",
  "phones", "emails", "secondaryContacts", "gstin", "country", "state",
  "district", "pincode", "latitude", "longitude", "shippingAddress",
  "billingAddress", "officeAddress", "factoryAddress", "status", "notes",
];

/** Geography the server keeps sales-head-only (country/state/district). */
export const MANAGER_KEYS = new Set<keyof Draft>(["country", "state", "district"]);

export const REGIONS = ["R1", "R2", "R3", "R4"];

export function toDraft(c: MasterCustomerDetail): Draft {
  return {
    companyName: c.company || c.name,
    customerTypes: c.customerTypes && c.customerTypes.length > 0
      ? [...c.customerTypes]
      : (c.typeBase ? [c.typeBase] : []),
    extra: { ...(c.extra ?? {}) },
    contactPerson: c.contact,
    designation: c.designation,
    phones: c.phones.join("\n"),
    emails: c.emails.join("\n"),
    secondaryContacts: secondaryFromCustomer(c.secondaryContacts ?? []),
    gstin: c.gstin,
    zone: c.zone,
    country: c.country,
    state: c.state,
    district: c.district || c.city,
    pincode: c.pincode,
    latitude: c.latitude,
    longitude: c.longitude,
    shippingAddress: c.shippingAddress,
    billingAddress: c.billingAddress,
    officeAddress: c.officeAddress,
    factoryAddress: c.factoryAddress,
    status: c.status,
    notes: c.notes,
  };
}

const listOf = (text: string) => text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);

export function draftToPatch(draft: Draft, original: Draft, canManage: boolean): CustomerPatch {
  const patch: Record<string, unknown> = {};
  for (const key of DRAFT_KEYS) {
    if (key === "extra") {
      if (JSON.stringify(draft.extra) === JSON.stringify(original.extra)) continue;
      patch.extra = draft.extra;
      continue;
    }
    if (key === "secondaryContacts") {
      if (JSON.stringify(draft.secondaryContacts) === JSON.stringify(original.secondaryContacts)) continue;
      patch.secondaryContacts = draft.secondaryContacts
        .map((contact) => ({
          name: contact.name.trim(),
          designation: contact.designation.trim(),
          phones: listOf(contact.phones),
          emails: listOf(contact.emails ?? ""),
        }))
        .filter((contact) => contact.name || contact.phones.length > 0 || contact.emails.length > 0);
      continue;
    }
    if (key === "customerTypes") {
      const same = draft.customerTypes.join("|").toLowerCase() === original.customerTypes.join("|").toLowerCase();
      if (same) continue;
      patch.customerTypes = draft.customerTypes;
      continue;
    }
    if (draft[key] === original[key]) continue;
    if (MANAGER_KEYS.has(key) && !canManage) continue;
    if (key === "phones") patch.phones = listOf(draft.phones);
    else if (key === "emails") patch.emails = listOf(draft.emails);
    else patch[key] = draft[key];
  }
  return patch as CustomerPatch;
}
