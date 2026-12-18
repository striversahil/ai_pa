// Customer Master detail → the search-hit shape used by estimate pickers.
import type { MasterCustomerDetail } from "@/master-data/types";
import type { ClientSearchHit } from "./api";

export function clientHitFromCustomer(c: MasterCustomerDetail): ClientSearchHit {
  const anyC = c as any;
  const name = String(anyC.displayName || anyC.companyName || anyC.name || "");
  const phone = Array.isArray(anyC.phones) ? String(anyC.phones[0] ?? "") : "";
  const digits = phone.replace(/\D/g, "");
  return {
    id: String(anyC.id),
    name,
    district: String(anyC.district ?? ""),
    state: String(anyC.state ?? ""),
    country: String(anyC.country ?? ""),
    zone: String(anyC.zone ?? ""),
    type: String(anyC.customerTypeBase ?? (Array.isArray(anyC.customerTypes) ? anyC.customerTypes[0] : "") ?? ""),
    region: String(anyC.region ?? ""),
    phoneTail: digits ? digits.slice(-4) : "",
  };
}
