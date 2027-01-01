// sanitize.ts — the Customer Master PATCH whitelist + coercion (split from
// service.ts, 400-line rule; re-exported there for existing callers).
import { cleanText, normalizeEmail, normalizePhone, normalizeGstin, cleanBlock } from './parse';
import { canonicalCountry } from './countries';
import { PATCH_COLUMNS } from './store';
import { normalizeCustomerTypes } from './customer-schema';
import type { CustomerPatch } from './types';

export function sanitizePatch(patch: CustomerPatch): { clean: Record<string, unknown>; changed: string[] } {
  const clean: Record<string, unknown> = {};
  const changed: string[] = [];
  const put = (key: string, value: unknown) => {
    clean[key] = value;
    changed.push(key);
  };
  if ('displayName' in patch) put('displayName', cleanText(patch.displayName, 200));
  if ('companyName' in patch) put('companyName', cleanText(patch.companyName, 200));
  if ('contactPerson' in patch) put('contactPerson', cleanText(patch.contactPerson, 120));
  if ('designation' in patch) put('designation', cleanText(patch.designation, 80));
  if ('phones' in patch) {
    const list = Array.isArray(patch.phones) ? patch.phones : [];
    put('phones', list.map(normalizePhone).filter(Boolean).slice(0, 20));
  }
  if ('emails' in patch) {
    const list = Array.isArray(patch.emails) ? patch.emails : [];
    put('emails', list.map(normalizeEmail).filter(Boolean).slice(0, 20));
  }
  if ('gstin' in patch) put('gstin', normalizeGstin(patch.gstin));
  if ('pincode' in patch) put('pincode', cleanText(patch.pincode, 12));
  // Zone is derived from the resolved state/district region, never edited.
  if ('cityZoho' in patch) put('cityZoho', cleanText(patch.cityZoho, 80));
  if ('cityVerified' in patch) put('cityVerified', cleanText(patch.cityVerified, 80));
  if ('shippingAddress' in patch) put('shippingAddress', cleanBlock(patch.shippingAddress, 600));
  if ('billingAddress' in patch) put('billingAddress', cleanBlock(patch.billingAddress, 600));
  if ('officeAddress' in patch) put('officeAddress', cleanBlock(patch.officeAddress, 600));
  if ('factoryAddress' in patch) put('factoryAddress', cleanBlock(patch.factoryAddress, 600));
  if ('latitude' in patch) put('latitude', cleanText(patch.latitude, 20));
  if ('longitude' in patch) put('longitude', cleanText(patch.longitude, 20));
  if ('secondaryContacts' in patch) {
    const list = Array.isArray(patch.secondaryContacts) ? patch.secondaryContacts : [];
    put('secondaryContacts', list
      .map((contact) => ({
        name: cleanText(contact?.name, 120),
        designation: cleanText(contact?.designation, 80),
        phones: (Array.isArray(contact?.phones) ? contact.phones : []).map(normalizePhone).filter(Boolean).slice(0, 20),
        emails: (Array.isArray(contact?.emails) ? contact.emails : []).map(normalizeEmail).filter(Boolean).slice(0, 20),
      }))
      .filter((contact) => contact.name || contact.phones.length > 0 || contact.emails.length > 0)
      .slice(0, 10));
  }
  if ('notes' in patch) put('notes', cleanBlock(patch.notes, 2000));
  if ('status' in patch) {
    const s = cleanText(patch.status, 20).toLowerCase();
    put('status', s.startsWith('inactive') ? 'Inactive' : 'Active');
  }
  // Region is derived from state (region-sync) — never accepted as a manual field.
  if ('subArea' in patch) put('subArea', cleanText(patch.subArea, 80));
  if ('state' in patch) put('state', cleanText(patch.state, 80));
  if ('country' in patch) put('country', canonicalCountry(patch.country));
  if ('district' in patch) put('district', cleanText(patch.district, 80));
  // Client type: base is constrained to the sales-head's allowed list
  // (validated in updateCustomer against getAllowedTypeBases); the tag is a
  // free qualifier. Both resolve into the customerType/base/tag triple there.
  if ('customerType' in patch) put('customerType', cleanText(patch.customerType, 80));
  if ('customerTypes' in patch) put('customerTypes', normalizeCustomerTypes(patch.customerTypes));
  if ('extra' in patch) {
    const raw = patch.extra;
    put('extra', raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {});
  }
  if ('typeTag' in patch) put('customerTypeTag', cleanText(patch.typeTag, 12).toUpperCase());
  // Never let an unknown key through.
  for (const key of Object.keys(clean)) {
    if (!(key in PATCH_COLUMNS)) delete clean[key];
  }
  return { clean, changed: changed.filter((k) => k in PATCH_COLUMNS) };
}

