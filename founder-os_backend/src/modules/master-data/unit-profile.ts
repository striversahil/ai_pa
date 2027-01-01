// unit-profile.ts — resolved effective profile of a customer unit: company
// defaults overlaid with explicit unit overrides; geography/region always the
// unit's own (no company fallback region). Pure: no I/O.
import type { CustomerUnit, MasterContact } from './types';
import { cleanBlock, cleanText, parseJsonList } from './parse';

export interface ResolvedUnitProfile {
  unitId: string;
  unitName: string;
  contactPerson: string;
  designation: string;
  phones: string[];
  emails: string[];
  secondaryContacts: MasterContact[];
  gstin: string;
  notes: string;
  shippingAddress: string;
  billingAddress: string;
  officeAddress: string;
  factoryAddress: string;
  extra: Record<string, unknown>;
  country: string;
  state: string;
  district: string;
  pincode: string;
  latitude: string;
  longitude: string;
  region: string;
  zone: string;
}

function cleanContacts(raw: unknown): MasterContact[] {
  const list = Array.isArray(raw) ? raw : [];
  return list.map((c: any) => ({
    name: cleanText(c?.name, 120),
    designation: cleanText(c?.designation, 80),
    phones: Array.isArray(c?.phones) ? c.phones.map(String).filter(Boolean).slice(0, 20) : [],
    emails: Array.isArray(c?.emails) ? c.emails.map(String).filter(Boolean).slice(0, 20) : [],
  })).filter((c) => c.name || c.phones.length > 0 || c.emails.length > 0).slice(0, 10);
}

function rowList(raw: unknown): string[] {
  return parseJsonList(raw);
}

function rowExtra(raw: unknown): Record<string, unknown> {
  try {
    const v = JSON.parse(String(raw ?? '') || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
  } catch { return {}; }
}

/** Company defaults overlaid with the unit's explicit overrides. Geography
 *  and region are ALWAYS the unit's own (never inherited). */
export function resolveUnitProfile(customerRow: any, unit: CustomerUnit): ResolvedUnitProfile {
  const o = unit.overrides;
  const companyContacts = (() => {
    try {
      const v = JSON.parse(String(customerRow?.secondaryContactsJson ?? '[]') || '[]');
      return Array.isArray(v) ? cleanContacts(v) : [];
    } catch { return []; }
  })();
  return {
    unitId: unit.id,
    unitName: unit.name,
    contactPerson: o.contactPerson !== null ? o.contactPerson : cleanText(customerRow?.contactPerson, 120),
    designation: o.designation !== null ? o.designation : cleanText(customerRow?.designation, 80),
    phones: o.phones !== null ? o.phones : rowList(customerRow?.phonesJson),
    emails: o.emails !== null ? o.emails : rowList(customerRow?.emailsJson),
    secondaryContacts: o.secondaryContacts !== null ? o.secondaryContacts : companyContacts,
    gstin: o.gstin !== null ? o.gstin : cleanText(customerRow?.gstin, 20),
    notes: o.notes !== null ? o.notes : cleanBlock(customerRow?.notes, 2000),
    shippingAddress: o.shippingAddress !== null ? o.shippingAddress : cleanBlock(customerRow?.shippingAddress, 600),
    billingAddress: o.billingAddress !== null ? o.billingAddress : cleanBlock(customerRow?.billingAddress, 600),
    officeAddress: o.officeAddress !== null ? o.officeAddress : cleanBlock(customerRow?.officeAddress, 600),
    factoryAddress: o.factoryAddress !== null ? o.factoryAddress : cleanBlock(customerRow?.factoryAddress, 600),
    extra: { ...rowExtra(customerRow?.extraJson), ...(o.extra ?? {}) },
    country: unit.country,
    state: unit.state,
    district: unit.district,
    pincode: unit.pincode,
    latitude: unit.latitude,
    longitude: unit.longitude,
    region: unit.region,
    zone: unit.zone,
  };
}

/** Customer-level defaults when no unit is linked. */
export function resolveCompanyProfile(customerRow: any): Omit<ResolvedUnitProfile, 'unitId' | 'unitName'> {
  const contacts = (() => {
    try {
      const v = JSON.parse(String(customerRow?.secondaryContactsJson ?? '[]') || '[]');
      return Array.isArray(v) ? cleanContacts(v) : [];
    } catch { return []; }
  })();
  return {
    contactPerson: cleanText(customerRow?.contactPerson, 120),
    designation: cleanText(customerRow?.designation, 80),
    phones: rowList(customerRow?.phonesJson),
    emails: rowList(customerRow?.emailsJson),
    secondaryContacts: contacts,
    gstin: cleanText(customerRow?.gstin, 20),
    notes: cleanBlock(customerRow?.notes, 2000),
    shippingAddress: cleanBlock(customerRow?.shippingAddress, 600),
    billingAddress: cleanBlock(customerRow?.billingAddress, 600),
    officeAddress: cleanBlock(customerRow?.officeAddress, 600),
    factoryAddress: cleanBlock(customerRow?.factoryAddress, 600),
    extra: rowExtra(customerRow?.extraJson),
    country: cleanText(customerRow?.country, 80),
    state: cleanText(customerRow?.state, 80),
    district: cleanText(customerRow?.district, 80),
    pincode: cleanText(customerRow?.pincode, 12),
    latitude: cleanText(customerRow?.latitude, 20),
    longitude: cleanText(customerRow?.longitude, 20),
    region: cleanText(customerRow?.region, 8),
    zone: cleanText(customerRow?.zone, 40),
  };
}
