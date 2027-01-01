// import-units.ts — nested Units parsing for Customer Master JSON import.
// Kept out of import-parse.ts (400-line rule). Accepts the canonical export
// shape ({ Unit ID, Unit Name, Country/State/District/Pincode, Overrides })
// plus flat override spellings. Presence is authoritative: key absent = keep
// existing override, null = clear override, ''/[]/{} = explicit blank override.
import type { CustomerUnitInput, MasterContact } from './types';
import {
  cleanBlock, cleanText, normalizeEmail, normalizeGstin, normalizePhone, uniqueList,
} from './parse';

const has = (obj: any, keys: string[]): boolean =>
  !!obj && typeof obj === 'object' && keys.some((k) => Object.prototype.hasOwnProperty.call(obj, k));

function pick(raw: any, keys: string[]): { found: boolean; value: any } {
  if (!raw || typeof raw !== 'object') return { found: false, value: undefined };
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) return { found: true, value: raw[key] };
  }
  return { found: false, value: undefined };
}

function listValue(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.flatMap((v) => listValue(v));
  if (typeof raw === 'number' && Number.isFinite(raw)) return [String(raw)];
  if (typeof raw !== 'string' || !raw.trim()) return [];
  const text = raw.trim();
  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.map((x) => String(x ?? '').trim()).filter(Boolean);
    } catch { /* fall through */ }
  }
  return text.split(/[,;\n|]+/).map((x) => x.trim()).filter(Boolean);
}

function parseContacts(raw: unknown): MasterContact[] {
  const list = typeof raw === 'string'
    ? raw.split('|').map((part) => {
        const at = part.indexOf(':');
        const label = at >= 0 ? part.slice(0, at) : part;
        const tail = at >= 0 ? listValue(part.slice(at + 1)) : [];
        const phones = tail.filter((v) => !v.includes('@')).map(normalizePhone).filter(Boolean);
        const emails = tail.filter((v) => v.includes('@')).map(normalizeEmail).filter(Boolean);
        const pieces = label.split(' — ');
        return { name: cleanText(pieces[0], 120), designation: cleanText(pieces.slice(1).join(' — '), 80), phones, emails };
      })
    : Array.isArray(raw) ? raw : [];
  return list.map((c: any) => {
    if (typeof c === 'string') return { name: cleanText(c, 120), designation: '', phones: [], emails: [] };
    const phones = ['phones', 'phone', 'Phone', 'Mobile', 'Phones', 'Mobiles']
      .flatMap((k) => listValue(c?.[k])).map(normalizePhone).filter(Boolean);
    const emails = ['emails', 'email', 'Email', 'Emails']
      .flatMap((k) => listValue(c?.[k])).map(normalizeEmail).filter(Boolean);
    return {
      name: cleanText(c?.name ?? c?.Name ?? c?.Contact, 120),
      designation: cleanText(c?.designation ?? c?.Designation ?? c?.Title, 80),
      phones: uniqueList(phones).slice(0, 20),
      emails: uniqueList(emails).slice(0, 20),
    };
  }).filter((c) => c.name || c.phones.length || c.emails.length).slice(0, 10);
}

function parseExtra(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch { /* empty */ }
  }
  return {};
}

function overrideFrom(source: any, keys: string[], apply: (value: any) => void): void {
  const hit = pick(source, keys);
  if (!hit.found) return;
  if (hit.value === null || hit.value === undefined) return apply(null);
  apply(hit.value);
}

function parseOneUnit(raw: any): CustomerUnitInput | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const nameHit = pick(raw, ['Unit Name', 'unitName', 'name', 'Name']);
  const name = cleanText(nameHit.value, 120);
  if (!name) return null;
  const nested = raw.Overrides && typeof raw.Overrides === 'object' && !Array.isArray(raw.Overrides)
    ? raw.Overrides
    : raw.overrides && typeof raw.overrides === 'object' && !Array.isArray(raw.overrides)
      ? raw.overrides : null;
  // Flat overrides on the unit object are accepted when no Overrides map exists;
  // location/name/id keys never collide with the override vocabulary.
  const overrideSource = nested ?? raw;
  const unit: CustomerUnitInput = { name };
  const idHit = pick(raw, ['Unit ID', 'unitId', 'id']);
  if (idHit.found && cleanText(idHit.value, 60)) unit.id = cleanText(idHit.value, 60);

  const location: Array<[keyof CustomerUnitInput, string[]]> = [
    ['country', ['Country', 'country']],
    ['state', ['State', 'state', 'State / Province', 'State/Province']],
    ['district', ['District', 'district', 'District / City', 'City', 'city']],
    ['pincode', ['Pincode', 'pincode', 'Pin Code', 'PIN']],
    ['latitude', ['Latitude', 'latitude']],
    ['longitude', ['Longitude', 'longitude']],
  ];
  for (const [key, keys] of location) {
    const hit = pick(raw, keys);
    if (hit.found) (unit as any)[key] = cleanText(hit.value, key === 'pincode' ? 12 : 80);
  }

  overrideFrom(overrideSource, ['Contact Person', 'contactPerson'], (v) => {
    unit.contactPerson = v === null ? null : cleanText(v, 120);
  });
  overrideFrom(overrideSource, ['Designation', 'designation'], (v) => {
    unit.designation = v === null ? null : cleanText(v, 80);
  });
  overrideFrom(overrideSource, ['Phones', 'phones', 'Phone', 'phone', 'Phone Numbers'], (v) => {
    unit.phones = v === null ? null : uniqueList(listValue(v).map(normalizePhone).filter(Boolean)).slice(0, 20);
  });
  overrideFrom(overrideSource, ['Emails', 'emails', 'Email', 'email'], (v) => {
    unit.emails = v === null ? null : uniqueList(listValue(v).map(normalizeEmail).filter(Boolean)).slice(0, 20);
  });
  overrideFrom(overrideSource, ['Additional Contacts', 'Additional Contact Persons', 'secondaryContacts'], (v) => {
    unit.secondaryContacts = v === null ? null : parseContacts(v);
  });
  overrideFrom(overrideSource, ['GSTIN', 'gstin'], (v) => {
    unit.gstin = v === null ? null : normalizeGstin(v);
  });
  overrideFrom(overrideSource, ['Notes', 'notes'], (v) => {
    unit.notes = v === null ? null : cleanBlock(v, 2000);
  });
  overrideFrom(overrideSource, ['Shipping Address', 'shippingAddress', 'Dispatch Address'], (v) => {
    unit.shippingAddress = v === null ? null : cleanBlock(v, 600);
  });
  overrideFrom(overrideSource, ['Billing Address', 'billingAddress'], (v) => {
    unit.billingAddress = v === null ? null : cleanBlock(v, 600);
  });
  overrideFrom(overrideSource, ['Office Address', 'officeAddress'], (v) => {
    unit.officeAddress = v === null ? null : cleanBlock(v, 600);
  });
  overrideFrom(overrideSource, ['Factory Address', 'factoryAddress'], (v) => {
    unit.factoryAddress = v === null ? null : cleanBlock(v, 600);
  });
  overrideFrom(overrideSource, ['Additional Information', 'Additional information', 'additionalInformation', 'extra', 'extraJson'], (v) => {
    unit.extra = v === null ? null : parseExtra(v);
  });
  return unit;
}

/** Pull nested units from one raw customer row. `present` tells the importer
 *  whether the file carried a Units key at all (absent = leave stored units). */
export function parseImportUnits(raw: any): { present: boolean; units: CustomerUnitInput[] } {
  const keys = ['Units', 'units', 'Customer Units', 'customerUnits'];
  if (!has(raw, keys)) return { present: false, units: [] };
  const hit = pick(raw, keys);
  const list = Array.isArray(hit.value) ? hit.value : [];
  const units = list.map(parseOneUnit).filter((u): u is CustomerUnitInput => !!u);
  return { present: true, units };
}
