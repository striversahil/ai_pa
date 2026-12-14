// import-parse.ts — the import half of the customer-master parser (pure, no I/O).
//
// Split out of parse.ts when the accepted-column-spelling table pushed that
// file to the 400-line cap; parse.ts re-exports everything here, so callers
// keep importing from './parse'.
import type { ImportCustomer, MasterRegion } from './types';
import { normalizeCustomerTypes } from './customer-schema';
import { canonicalCountry, resolveCustomerCountry } from './countries';
import { regionForZone } from '../customer-push/pure';
import {
  cleanBlock, cleanText, normalizeCustomerType, normalizeDate, normalizeEmail,
  normalizeGstin, normalizePhone, normalizeStatus, toCount, uniqueList,
} from './parse';
// ── Import shape (master_data.json) → canonical rows ────────────────────────

/** Pull the region rows out of the file's `summary` block (tolerant of a
 *  missing block — regions then derive from the customer rows themselves). */
export function parseImportRegions(json: any): MasterRegion[] {
  const summary = Array.isArray(json?.summary) ? json.summary : Array.isArray(json?.regionsSummary) ? json.regionsSummary : [];
  return summary
    .map((r: any) => ({
      region: cleanText(r?.Region ?? r?.region, 8),
      zone: cleanText(r?.Zone ?? r?.zone, 40),
      coverage: cleanBlock(r?.Coverage ?? r?.coverage, 500),
      salesPerson: cleanText(r?.['Sales Person'] ?? r?.salesPerson, 120),
      allottedName: cleanText(r?.['Allotted Name'] ?? r?.allottedName, 160),
    }))
    .filter((r: MasterRegion) => !!r.region);
}

// ── Column spellings ────────────────────────────────────────────────────────
//
// Zoho does not keep ONE spelling per column: the generated master extract
// says "Valid Phones / Mobiles" / "City (Zoho)", a fresh Zoho CRM export says
// "Phones" / "Emails" / "City" / "Additional Contact Persons", a hand-built
// file says camelCase. Every field therefore reads a LIST of accepted
// spellings (first non-empty wins) so a new export shape can never silently
// drop a column — which is exactly how phones, emails and cities imported as
// blanks for 8,674 rows on 2026-11-27 while the rest of each row landed.
const PHONE_KEYS = [
  'Valid Phones / Mobiles', 'Phones', 'Phone', 'Phone Numbers', 'Phone Number',
  'Mobile', 'Mobiles', 'Mobile Number', 'Contact Number', 'WhatsApp', 'phones', 'phone',
];
const EMAIL_KEYS = [
  'valid_emails', 'Valid Emails', 'Emails', 'Email', 'Email Address', 'E-mail', 'email', 'emails',
];
const CONTACT_KEYS = ['Contact Person', 'Contact', 'Contact Name', 'Primary Contact', 'contactPerson'];
// The transformed extract's billing card (the nested key) plus the flat spellings.
const BILLING_KEYS = ['Billing Address', 'billingAddress'];
const COMPANY_KEYS = ['company-name', 'Company Name', 'Company', 'companyName'];
const SHIPPING_KEYS = ['Shipping Address', 'Dispatch Address', 'shippingAddress'];
const OFFICE_KEYS = ['Office Address', 'officeAddress'];
const FACTORY_KEYS = ['Factory Address', 'factoryAddress'];
const LAT_KEYS = ['lattitude', 'latitude', 'Latitude', 'lat'];
const LONG_KEYS = ['longitute', 'longitude', 'Longitude', 'lng', 'long'];
const DESIGNATION_KEYS = ['Designation', 'Contact Designation', 'Title', 'designation'];
const GSTIN_KEYS = ['GSTIN', 'GSTIN/UIN', 'GST No', 'GST Number', 'GSTIN No', 'GST', 'gstin'];
const CITY_ZOHO_KEYS = ['City (Zoho)', 'City', 'City Name', 'Town', 'cityZoho', 'city'];
const CITY_VERIFIED_KEYS = ['City (Verified)', 'cityVerified'];
const PINCODE_KEYS = ['Pincode', 'Pin Code', 'PIN', 'Postal Code', 'Zip', 'ZIP', 'pincode'];
const COUNTRY_KEYS = ['Country', 'Country Name', 'country', 'countryName'];
// The download's own labels, so a JSON export round-trips (2026-12-10).
const ID_KEYS = ['Customer ID (Zoho)', 'zohoCustomerId', 'id', 'Customer Id', 'Customer ID'];
const TYPE_KEYS = [
  'Customer Types', 'customerTypes', 'Customer Type', 'customer-type', 'customerType',
  'Client Types', 'Client Type(s)', 'Client Type',
];
const STATE_KEYS = ['State', 'state', 'State / Province', 'State/Province'];
const SUB_AREA_KEYS = ['Sub-Area', 'Sub-area', 'Sub Area', 'subArea'];
const DISTRICT_KEYS = ['District', 'district'];
const NOTES_KEYS = ['Notes', 'notes', 'Product / Requirement'];
const EXTRA_KEYS = ['Additional information', 'Additional Information', 'additionalInformation', 'extraJson', 'extra'];
const CONTACT_LIST_KEYS = [
  'secondary_contact', 'Additional Contact Persons', 'Additional Contacts', 'Contact Persons',
  'Contacts', 'additionalContacts',
];

/** Presence, not truthiness: a key that exists in the file (even as '' or [])
 *  is authoritative; a missing key keeps the stored value. */
function has(raw: any, keys: string[]): boolean {
  if (!raw || typeof raw !== 'object') return false;
  return keys.some((key) => raw[key] !== undefined);
}

/** First non-empty value among the accepted spellings of one column. */
function pickFirst(raw: any, keys: string[]): any {
  for (const key of keys) {
    const value = raw?.[key];
    if (value === null || value === undefined) continue;
    if (typeof value === 'string' && !value.trim()) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    return value;
  }
  return undefined;
}

/** A multi-value column: an array, a JSON array string, or "a, b; c" text. */
export function parseValueList(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.flatMap((x) => parseValueList(x));
  // The transformed extract stores phones as NUMBERS (918894363602), not strings.
  if (typeof raw === 'number' && Number.isFinite(raw)) return [String(raw)];
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const text = raw.trim();
  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.map((x) => String(x ?? '').trim()).filter(Boolean);
    } catch { /* not JSON — fall through to the separator split */ }
  }
  return text.split(/[,;\n|]+/).map((x) => x.trim()).filter(Boolean);
}

/** The download renders extra people as "Name — Designation: phone; phone | …".
 *  Accept that readable text so an export round-trips through import. */
function parseContactsText(text: string): Array<{ name: string; designation: string; phones: string[]; emails: string[] }> {
  if (!text.trim()) return [];
  const out: Array<{ name: string; designation: string; phones: string[]; emails: string[] }> = [];
  for (const part of text.split('|')) {
    const at = part.indexOf(':');
    const label = at >= 0 ? part.slice(0, at) : part;
    const phones = at >= 0 ? parseValueList(part.slice(at + 1)).map(normalizePhone).filter(Boolean) : [];
    const pieces = label.split(' — ');
    const name = cleanText(pieces[0], 120);
    const designation = cleanText(pieces.slice(1).join(' — '), 80);
    if (name || phones.length) out.push({ name, designation, phones: uniqueList(phones), emails: [] });
  }
  return out;
}

/** Extra people on the account ("Additional Contact Persons"). Their phones
 *  and emails belong to the client, so they merge into the record's lists —
 *  the book stores one contact person, not a people table. */
function importContacts(raw: any): Array<{ name: string; designation: string; phones: string[]; emails: string[] }> {
  const list = pickFirst(raw, CONTACT_LIST_KEYS);
  if (typeof list === 'string') return parseContactsText(list);
  if (!Array.isArray(list)) return [];
  const out: Array<{ name: string; designation: string; phones: string[]; emails: string[] }> = [];
  for (const entry of list) {
    if (typeof entry === 'string') { out.push(...parseContactsText(entry)); continue; }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    // The transformed extract keeps these lowercase (`phone`, a number or a list).
    const phones = ['Phone', 'Mobile', 'Phones', 'Mobiles', 'Phone Number', 'Contact Number', 'phone', 'phones', 'mobile']
      .flatMap((k) => parseValueList(entry[k])).map(normalizePhone).filter(Boolean);
    const emails = ['Email', 'Emails', 'Email Address']
      .flatMap((k) => parseValueList(entry[k])).map(normalizeEmail);
    out.push({
      name: cleanText(pickFirst(entry, ['Name', 'Full Name', 'Contact Person', 'Contact']), 120),
      designation: cleanText(pickFirst(entry, ['Designation', 'Title', 'Role']), 80),
      phones: uniqueList(phones),
      emails: uniqueList(emails),
    });
  }
  return out;
}

/** Parse the additional-information column: an object, a JSON string, or an
 *  explicit empty string (present = the file wants it cleared). */
function parseExtraValue(raw: unknown): Record<string, unknown> | undefined {
  if (raw === undefined) return undefined;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === 'string') {
    const text = raw.trim();
    if (!text) return {};
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch { /* not JSON — treated as an empty answer set */ }
  }
  return {};
}

/** One raw customer object (from the file) → the canonical import row. */
export function toImportCustomer(raw: any, fallbackRegion: string): ImportCustomer {
  // Multi-type clients: the transformed extract may carry an array or a
  // comma/plus separated string. Every family is kept; the first is primary.
  const rawTypes = pickFirst(raw, TYPE_KEYS);
  const typeKeys = uniqueList(normalizeCustomerTypes(rawTypes).map((v) => normalizeCustomerType(v).base));
  const type = normalizeCustomerType(normalizeCustomerTypes(rawTypes)[0] ?? '');
  const location = raw?.location && typeof raw.location === 'object' ? raw.location : {};
  const addresses = raw?.addresses && typeof raw.addresses === 'object' ? raw.addresses : {};
  const primary = raw?.primary_contact && typeof raw.primary_contact === 'object'
    ? raw.primary_contact : {};
  const primaryPhones = parseValueList(primary?.phone ?? primary?.phones).map(normalizePhone).filter(Boolean);
  const primaryEmails = parseValueList(primary?.email ?? primary?.emails).map(normalizeEmail).filter(Boolean);
  // The transformed extract nests the four addresses, so every card reads its
  // own nested key first and falls back to the flat export spellings.
  const addressOf = (type: string, keys: string[]): string => cleanBlock(
    addresses?.[type] ?? pickFirst(raw, keys) ?? raw?.[type + 'Address'], 600,
  );
  // `shipping` (the transformed key) and `dispatch` (the older key) are the same card.
  const shipping = cleanBlock(
    addresses?.shipping ?? addresses?.dispatch ?? pickFirst(raw, SHIPPING_KEYS)
      ?? raw?.shippingAddress ?? raw?.['Dispatch Address'], 600,
  );
  const billing = cleanBlock(
    addresses?.billing ?? pickFirst(raw, BILLING_KEYS) ?? raw?.billingAddress, 600,
  );
  const office = addressOf('office', OFFICE_KEYS);
  const factory = addressOf('factory', FACTORY_KEYS);
  const zohoId = cleanText(pickFirst(raw, ID_KEYS), 40);
  const zone = cleanText(raw?.Zone ?? raw?.zone, 40);
  // Flat files (incl. our own JSON export) carry the Zoho zone but an empty
  // Region cell. Derive R1–R4 from the zone so the row does not import
  // unmapped; an explicit Region still wins, International stays unmapped.
  const explicitRegion = cleanText(raw?.Region ?? raw?.region, 8);
  const region = explicitRegion || regionForZone(zone) || cleanText(fallbackRegion, 8);
  const contacts = importContacts(raw);
  const state = cleanText(pickFirst(raw, STATE_KEYS) ?? location?.state ?? location?.State, 80);
  const phones = uniqueList([
    ...primaryPhones,
    ...parseValueList(pickFirst(raw, PHONE_KEYS)).map(normalizePhone),
    ...contacts.flatMap((c) => c.phones),
  ]);
  const emails = uniqueList([
    ...primaryEmails,
    ...parseValueList(pickFirst(raw, EMAIL_KEYS)).map(normalizeEmail),
    ...contacts.flatMap((c) => c.emails),
  ]);
  const explicitCountry = canonicalCountry(pickFirst(raw, COUNTRY_KEYS));
  // The older extract has no country. Derive it from the SAME evidence the
  // backfill uses; a country key that IS present wins, even when emptied.
  const country = (has(raw, COUNTRY_KEYS) ? explicitCountry : '') || resolveCustomerCountry({
    zone: raw?.Zone ?? raw?.zone,
    state,
    typeTag: type.tag,
    addresses: [billing, shipping, office, factory],
    phones,
    emails,
  }).country;
  // Presence map: only keys the file actually carries may overwrite the stored
  // row (founder decision 2026-12-10). Derived columns follow their source.
  const present = new Set<string>();
  const mark = (field: string, carried: boolean) => { if (carried) present.add(field); };
  mark('company', has(raw, COMPANY_KEYS) || has(raw, ['Display Name', 'displayName']));
  mark('customerTypes', has(raw, TYPE_KEYS));
  mark('status', has(raw, ['Status', 'status']));
  mark('contactPerson', has(raw, CONTACT_KEYS) || has(primary, ['name']));
  mark('designation', has(raw, DESIGNATION_KEYS) || has(primary, ['designation']));
  mark('phones', has(raw, PHONE_KEYS) || has(primary, ['phone', 'phones']) || has(raw, CONTACT_LIST_KEYS));
  mark('emails', has(raw, EMAIL_KEYS) || has(primary, ['email', 'emails']) || has(raw, CONTACT_LIST_KEYS));
  mark('secondaryContacts', has(raw, CONTACT_LIST_KEYS));
  mark('billingAddress', has(raw, BILLING_KEYS) || has(addresses, ['billing']));
  mark('shippingAddress', has(raw, SHIPPING_KEYS) || has(addresses, ['shipping', 'dispatch']));
  mark('officeAddress', has(raw, OFFICE_KEYS) || has(addresses, ['office']));
  mark('factoryAddress', has(raw, FACTORY_KEYS) || has(addresses, ['factory']));
  mark('latitude', has(raw, LAT_KEYS) || has(location, ['lattitude', 'latitude']));
  mark('longitude', has(raw, LONG_KEYS) || has(location, ['longitute', 'longitude']));
  mark('gstin', has(raw, GSTIN_KEYS));
  mark('country', has(raw, COUNTRY_KEYS));
  mark('state', has(raw, STATE_KEYS) || has(location, ['state', 'State']));
  mark('district', has(raw, DISTRICT_KEYS));
  mark('cityZoho', has(raw, CITY_ZOHO_KEYS) || has(location, ['city', 'district']));
  mark('cityVerified', has(raw, CITY_VERIFIED_KEYS));
  mark('citySource', has(raw, ['City Source', 'citySource']));
  mark('locationBasis', has(raw, ['Location Basis', 'locationBasis']));
  mark('pincode', has(raw, PINCODE_KEYS) || has(location, ['pincode', 'Pincode']));
  mark('zone', has(raw, ['Zone', 'zone']));
  // A carried zone implies its region: the transformed book (and our own
  // export) stores the zone, never an R-code, so a flat re-import must not
  // leave the row unmapped (or wipe a stored region with an empty cell).
  mark('region', has(raw, ['Region', 'region']) || (!!region && has(raw, ['Zone', 'zone'])));
  mark('subArea', has(raw, SUB_AREA_KEYS));
  mark('owner', has(raw, ['Owner', 'owner']));
  mark('pipelineStage', has(raw, ['Pipeline Stage', 'pipelineStage']));
  mark('estimateCount', has(raw, ['# Estimates', 'estimateCount']));
  mark('lastEstimateDate', has(raw, ['Last Estimate Date', 'lastEstimateDate']));
  mark('salesOrderCount', has(raw, ['# Sales Orders', 'salesOrderCount']));
  mark('lastSalesOrderDate', has(raw, ['Last Sales Order Date', 'lastSalesOrderDate']));
  mark('duplicateGroup', has(raw, ['Duplicate Group', 'duplicateGroup']));
  mark('duplicateConfidence', has(raw, ['Duplicate Confidence', 'duplicateConfidence']));
  mark('suggestedAction', has(raw, ['Suggested Action', 'suggestedAction']));
  mark('notes', has(raw, NOTES_KEYS));
  mark('extra', has(raw, EXTRA_KEYS));
  // A record with no primary contact person still has people on it — the first
  // named one fills the column instead of leaving it blank.
  const named = contacts.find((c) => c.name);
  return {
    id: zohoId,
    zohoCustomerId: zohoId,
    region,
    zone,
    subArea: cleanText(pickFirst(raw, SUB_AREA_KEYS), 80),
    state,
    country,
    pincode: cleanText(pickFirst(raw, PINCODE_KEYS) ?? location?.pincode ?? location?.Pincode, 12),
    displayName: cleanText(
      pickFirst(raw, ['Display Name', 'displayName']) ?? pickFirst(raw, COMPANY_KEYS) ?? raw?.name, 200,
    ),
    companyName: cleanText(pickFirst(raw, COMPANY_KEYS) ?? raw?.['Display Name'] ?? raw?.displayName, 200),
    customerType: cleanText(pickFirst(raw, TYPE_KEYS), 120) || typeKeys.join(' + '),
    customerTypes: typeKeys.length > 0 ? typeKeys : (type.base ? [type.base] : []),
    typeBase: type.base,
    typeTag: type.tag,
    status: normalizeStatus(raw?.Status ?? raw?.status),
    contactPerson: cleanText(pickFirst(raw, CONTACT_KEYS) ?? primary?.name ?? named?.name, 120),
    designation: cleanText(pickFirst(raw, DESIGNATION_KEYS) ?? primary?.designation ?? named?.designation, 80),
    phones,
    emails,
    secondaryContacts: contacts.map((c) => ({ name: c.name, designation: c.designation, phones: c.phones })),
    shippingAddress: shipping,
    billingAddress: billing,
    officeAddress: office,
    factoryAddress: factory,
    latitude: cleanText(pickFirst(raw, LAT_KEYS) ?? location?.lattitude ?? location?.latitude, 20),
    longitude: cleanText(pickFirst(raw, LONG_KEYS) ?? location?.longitute ?? location?.longitude, 20),
    gstin: normalizeGstin(pickFirst(raw, GSTIN_KEYS)),
    owner: cleanText(raw?.Owner ?? raw?.owner, 40),
    pipelineStage: cleanText(raw?.['Pipeline Stage'] ?? raw?.pipelineStage, 40),
    estimateCount: toCount(raw?.['# Estimates'] ?? raw?.estimateCount),
    lastEstimateDate: normalizeDate(raw?.['Last Estimate Date'] ?? raw?.lastEstimateDate),
    salesOrderCount: toCount(raw?.['# Sales Orders'] ?? raw?.salesOrderCount),
    lastSalesOrderDate: normalizeDate(raw?.['Last Sales Order Date'] ?? raw?.lastSalesOrderDate),
    // The transformed extract has no city column: its `location.district` is
    // the city-level name (New Delhi, Chandigarh). `District` is its own
    // manager column and is written only when the file carries that key.
    district: cleanText(pickFirst(raw, DISTRICT_KEYS), 80),
    cityZoho: cleanText(pickFirst(raw, CITY_ZOHO_KEYS) ?? location?.city ?? location?.district, 80),
    cityVerified: cleanText(pickFirst(raw, CITY_VERIFIED_KEYS), 80),
    citySource: cleanText(raw?.['City Source'] ?? raw?.citySource, 120),
    locationBasis: cleanText(raw?.['Location Basis'] ?? raw?.locationBasis, 40),
    duplicateGroup: cleanText(raw?.['Duplicate Group'] ?? raw?.duplicateGroup, 20),
    duplicateConfidence: cleanText(raw?.['Duplicate Confidence'] ?? raw?.duplicateConfidence, 20),
    suggestedAction: cleanText(raw?.['Suggested Action'] ?? raw?.suggestedAction, 60),
    // Lead notes (conveyor Product/Requirement) and the editable note column.
    notes: cleanBlock(raw?.notes ?? raw?.Notes ?? raw?.['Product / Requirement'] ?? '', 2000),
    extra: parseExtraValue(raw?.extra ?? raw?.['Additional information'] ?? raw?.['Additional Information'] ?? raw?.additionalInformation ?? raw?.extraJson),
    present: [...present],
  };
}

/** Whole file → regions + rows. Tolerates four input shapes:
 *   { summary, regions: { R1: [...] } }  (the master extract)
 *   { customers: [...] } / bare array     (a flat export)
 *   one bare record                       (a single-client test import)
 *  The skip count is split into no-id / no-name so the import result can say
 *  WHY records were dropped instead of reporting a bare number. */
export function parseImportPayload(json: any): {
  regions: MasterRegion[];
  customers: ImportCustomer[];
  skipped: number;
  skippedNoId: number;
  skippedNoName: number;
} {
  const regions = parseImportRegions(json);
  const out: ImportCustomer[] = [];
  let skipped = 0;
  let skippedNoId = 0;
  let skippedNoName = 0;
  const push = (raw: any, fallback: string) => {
    const row = toImportCustomer(raw, fallback);
    const noId = !row.zohoCustomerId;
    const noName = !row.displayName;
    if (noId) skippedNoId++;
    if (noName) skippedNoName++;
    if (noId || noName) {
      skipped++;
      return;
    }
    out.push(row);
  };
  const grouped = json?.regions;
  if (grouped && typeof grouped === 'object' && !Array.isArray(grouped)) {
    for (const [regionId, list] of Object.entries(grouped)) {
      if (!Array.isArray(list)) continue;
      for (const raw of list) push(raw, regionId);
    }
  } else if (Array.isArray(json?.customers)) {
    for (const raw of json.customers) push(raw, '');
  } else if (Array.isArray(json)) {
    for (const raw of json) push(raw, '');
  } else if (json && typeof json === 'object') {
    push(json, '');
  }
  // Regions missing from the summary block (flat imports) derive from the rows.
  const known = new Set(regions.map((r) => r.region));
  for (const c of out) {
    if (c.region && !known.has(c.region)) {
      known.add(c.region);
      regions.push({ region: c.region, zone: c.zone || '', coverage: '', salesPerson: '', allottedName: '' });
    }
  }
  regions.sort((a, b) => a.region.localeCompare(b.region));
  return { regions, customers: out, skipped, skippedNoId, skippedNoName };
}
