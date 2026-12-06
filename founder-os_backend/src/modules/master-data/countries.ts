// countries.ts — the ONE country vocabulary and resolver for Customer Master.
//
// The source extract never carried a country column: state is sometimes an
// Indian state, sometimes a US state/province, sometimes the country itself and
// sometimes blank. This module resolves the country from evidence in a fixed
// order, and returns "Unknown" rather than guessing:
//   1. a domestic zone (North/Central/East/West & South) is India by definition
//   2. an explicit state/province mapping
//   3. the first address that names exactly one country
//   4. an unambiguous international calling code
//   5. a country-code email TLD
//
// Keep customer-countries.json in sync with the frontend copy; guard
// master-country compares both files byte-for-byte.
import raw from './customer-countries.json';

/** Local trim/collapse — keeps this module free of a parse.ts import cycle. */
function cleanText(value: unknown, max = 120): string {
  return value === null || value === undefined
    ? ''
    : String(value).replace(/\s+/g, ' ').trim().slice(0, max);
}

type CountryData = {
  countries: string[];
  stateCountries: Record<string, string>;
  addressAliases: Record<string, string>;
  phonePrefixes: Record<string, string>;
  emailTlds: Record<string, string>;
};

const DATA = raw as CountryData;
export const COUNTRIES: string[] = DATA.countries;
export const UNKNOWN_COUNTRY = 'Unknown';

export function countryKey(value: unknown): string {
  return cleanText(value, 120).toLowerCase().replace(/\s+/g, ' ');
}

/** Canonicalise a human-entered country; unknown free text is kept (trimmed). */
export function canonicalCountry(value: unknown): string {
  const text = cleanText(value, 80);
  if (!text) return '';
  return DATA.addressAliases[countryKey(text)] ?? text;
}

export function isKnownCountry(value: unknown): boolean {
  const text = cleanText(value, 80);
  return text === UNKNOWN_COUNTRY || COUNTRIES.includes(canonicalCountry(text));
}

/** A state/province value carried by the extract ("UP", "California", "Norfolk"). */
export function countryForState(state: unknown): string {
  const key = countryKey(state);
  return key ? DATA.stateCountries[key] ?? '' : '';
}

/** Normalise one address segment: punctuation to spaces (keeping letters,
 *  accents and apostrophes), split letter/digit runs ("Togo2000" →
 *  "togo 2000"), then drop a leading/trailing house or postal number so
 *  "Saudi Arabia. 34225" and "Uganda-10022" still end at the country name. */
function addressSegmentKey(part: unknown): string {
  const words = countryKey(part)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[.,;:!?()[\]{}"'“”‘’/\\–—|_]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .split(' ')
    .filter(Boolean);
  while (words.length && /^\d+$/.test(words[0])) words.shift();
  while (words.length && /^\d+$/.test(words[words.length - 1])) words.pop();
  return words.join(' ');
}

/** The one country named by a single address, or '' if absent/ambiguous. */
function countryFromAddress(value: unknown): string {
  const text = cleanText(value, 1000);
  if (!text) return '';
  const segments = text.split(/[,\n]/).map(addressSegmentKey).filter(Boolean);
  const found = new Set<string>();
  // A segment may be "Hetauda Nepal" or just "Nepal"; scan the tail first so
  // the postal country wins over a street/building name.
  for (let i = segments.length - 1; i >= 0; i--) {
    const segment = segments[i];
    const direct = DATA.addressAliases[segment];
    if (direct) { found.add(direct); continue; }
    for (const [alias, country] of Object.entries(DATA.addressAliases)) {
      if (alias.length >= 4 && (segment.endsWith(' ' + alias) || segment.startsWith(alias + ' '))) {
        found.add(country);
        break;
      }
    }
  }
  return found.size === 1 ? [...found][0] : '';
}

function countryFromAddresses(addresses: Array<string | undefined | null>): string {
  for (const address of addresses) {
    const hit = countryFromAddress(address);
    if (hit) return hit;
  }
  return '';
}

/** Longest prefix first: +1 is intentionally absent (US/Canada ambiguity). */
function countryFromPhone(phone: unknown): string {
  const digits = String(phone ?? '').replace(/[^\d]/g, '');
  if (!String(phone ?? '').trim().startsWith('+') || digits.length < 8) return '';
  const prefixes = Object.keys(DATA.phonePrefixes).sort((a, b) => b.length - a.length);
  for (const prefix of prefixes) {
    if (digits.startsWith(prefix)) return DATA.phonePrefixes[prefix];
  }
  return '';
}

function countryFromPhones(phones: Array<string | undefined | null>): string {
  const found = new Set<string>();
  for (const phone of phones) {
    const hit = countryFromPhone(phone);
    if (hit) found.add(hit);
  }
  return found.size === 1 ? [...found][0] : '';
}

function countryFromEmails(emails: Array<string | undefined | null>): string {
  const found = new Set<string>();
  for (const email of emails) {
    const domain = String(email ?? '').trim().toLowerCase().split('@').pop() ?? '';
    const parts = domain.split('.');
    for (let i = 1; i < parts.length; i++) {
      const suffix = parts.slice(i).join('.');
      const hit = DATA.emailTlds[suffix];
      if (hit) { found.add(hit); break; }
    }
  }
  return found.size === 1 ? [...found][0] : '';
}

export interface CountryEvidence {
  zone?: unknown;
  state?: unknown;
  /** Customer type tag: a state/country qualifier like "MP" or "Nepal". */
  typeTag?: unknown;
  addresses?: Array<unknown>;
  phones?: Array<unknown>;
  emails?: Array<unknown>;
}

export interface CountryResolution {
  country: string;
  source: 'domestic-zone' | 'state' | 'address' | 'phone' | 'email' | 'unknown';
}

/** Resolve country from geography evidence; NEVER invents a country. */
export function resolveCustomerCountry(evidence: CountryEvidence): CountryResolution {
  const zone = cleanText(evidence.zone, 40);
  if (zone && zone.toLowerCase() !== 'international') {
    return { country: 'India', source: 'domestic-zone' };
  }
  const stateCountry = countryForState(evidence.state);
  if (stateCountry) return { country: stateCountry, source: 'state' };
  // The raw client type carries a state/country qualifier ("MP", "Nepal").
  const tagCountry = countryForState(evidence.typeTag);
  if (tagCountry) return { country: tagCountry, source: 'state' };
  const addressCountry = countryFromAddresses(Array.isArray(evidence.addresses) ? evidence.addresses : []);
  if (addressCountry) return { country: addressCountry, source: 'address' };
  const phoneCountry = countryFromPhones(Array.isArray(evidence.phones) ? evidence.phones : []);
  if (phoneCountry) return { country: phoneCountry, source: 'phone' };
  const emailCountry = countryFromEmails(Array.isArray(evidence.emails) ? evidence.emails : []);
  if (emailCountry) return { country: emailCountry, source: 'email' };
  return { country: UNKNOWN_COUNTRY, source: 'unknown' };
}
