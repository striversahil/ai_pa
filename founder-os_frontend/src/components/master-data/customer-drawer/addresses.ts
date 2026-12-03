// Address "same as" helpers — the transformed extract carries FOUR addresses
// (shipping, billing, office, factory) and no relation between them. A link is
// therefore a UI convenience, never new storage: selecting a source copies its
// text into the target, editing the source keeps linked targets in step, and
// unlinking keeps the last copied text. Saving always writes concrete strings.
//
// Equality is normalised (trim, collapse spaces, lowercase, LF newlines) so
// "Plot 1, Indore" and "plot 1,  indore" count as the same address.

export type AddressKey = "shipping" | "billing" | "office" | "factory";

export const ADDRESS_KEYS: AddressKey[] = ["shipping", "billing", "office", "factory"];

export const ADDRESS_LABELS: Record<AddressKey, string> = {
  shipping: "Shipping address",
  billing: "Billing address",
  office: "Office address",
  factory: "Factory address",
};

/** The Draft field that stores each address. */
export const ADDRESS_FIELDS: Record<AddressKey, "shippingAddress" | "billingAddress" | "officeAddress" | "factoryAddress"> = {
  shipping: "shippingAddress",
  billing: "billingAddress",
  office: "officeAddress",
  factory: "factoryAddress",
};

export function normalizeAddressKey(value: string): string {
  return String(value ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/[\t ]+/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .trim()
    .toLowerCase();
}

/** Derive links from equal values: the first non-empty address wins. Blank
 * addresses never link (an empty card stays independent). */
export function deriveAddressLinks(values: Record<AddressKey, string>): Partial<Record<AddressKey, AddressKey>> {
  const links: Partial<Record<AddressKey, AddressKey>> = {};
  for (let i = 1; i < ADDRESS_KEYS.length; i++) {
    const target = ADDRESS_KEYS[i];
    const targetKey = normalizeAddressKey(values[target]);
    if (!targetKey) continue;
    const source = ADDRESS_KEYS.slice(0, i).find((key) => normalizeAddressKey(values[key]) === targetKey);
    if (source) links[target] = source;
  }
  return links;
}

/** Resolve a same-as value into read-only text for the target card. */
export function linkedAddressText(
  target: AddressKey,
  links: Partial<Record<AddressKey, AddressKey>>,
  values: Record<AddressKey, string>,
): string {
  const source = links[target];
  return source ? values[source] ?? "" : "";
}
