// search-text.ts — the ONE write-maintained Customer Master search haystack.
//
// Mirrors Enquiry.searchText (mig 0058): list search scans one tight lowercased
// column per word instead of 24 columns × words × (page + COUNT). Every write
// path that changes a searchable customer field must refresh this value.
// Pure: no I/O, no globals.

function collect(value: unknown, out: string[], depth = 0): void {
  if (value === null || value === undefined || depth > 4) return;
  if (Array.isArray(value)) {
    for (const item of value) collect(item, out, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    for (const item of Object.values(value as Record<string, unknown>)) collect(item, out, depth + 1);
    return;
  }
  const text = String(value).replace(/\s+/g, ' ').trim();
  if (text) out.push(text);
}

/** Searchable identity of one customer row (canonical or D1-row shape). */
export function composeCustomerSearchText(customer: Record<string, unknown>): string {
  const parts: string[] = [];
  const fields = [
    'displayName', 'companyName', 'contactPerson', 'designation', 'country', 'state', 'district',
    'subArea', 'pincode', 'gstin', 'owner', 'customerType', 'customerTypeBase', 'customerTypeTag',
    'duplicateGroup', 'suggestedAction', 'zohoCustomerId', 'cityZoho', 'cityVerified', 'notes',
    'shippingAddress', 'billingAddress', 'officeAddress', 'factoryAddress',
    'customerTypes', 'customerTypesJson', 'phones', 'phonesJson', 'emails', 'emailsJson',
    'secondaryContacts', 'secondaryContactsJson', 'extra', 'extraJson',
  ];
  for (const field of fields) collect(customer[field], parts);
  return parts.join(' ').toLowerCase().slice(0, 6000);
}
