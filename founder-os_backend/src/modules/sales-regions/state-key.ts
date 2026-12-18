// state-key.ts — ONE state-name normalizer shared by the region policy and
// the India geography catalog (mig 0260). Pure + sync: no I/O.

export const NORTHEAST_STATES: readonly string[] = [
  'Arunachal Pradesh', 'Assam', 'Manipur', 'Meghalaya', 'Mizoram',
  'Nagaland', 'Sikkim', 'Tripura',
];

/** Common alternate spellings in the customer book and the pasted geography map. */
const STATE_ALIASES: Record<string, string> = {
  orissa: 'odisha',
  pondicherry: 'puducherry',
  uttaranchal: 'uttarakhand',
  'jammu kashmir': 'jammu and kashmir',
  'j and k': 'jammu and kashmir',
  'j k': 'jammu and kashmir',
  'north east': 'northeast states',
  northeast: 'northeast states',
  'north eastern': 'northeast states',
  up: 'uttar pradesh',
  'u p': 'uttar pradesh',
  mp: 'madhya pradesh',
  'm p': 'madhya pradesh',
  ap: 'andhra pradesh',
  'a p': 'andhra pradesh',
  ts: 'telangana',
  tg: 'telangana',
  wb: 'west bengal',
  dl: 'delhi',
  hr: 'haryana',
  pb: 'punjab',
  uk: 'uttarakhand',
  ua: 'uttarakhand',
  rj: 'rajasthan',
  gj: 'gujarat',
  mh: 'maharashtra',
  ka: 'karnataka',
  kl: 'kerala',
  tn: 'tamil nadu',
  br: 'bihar',
  jh: 'jharkhand',
  od: 'odisha',
  cg: 'chhattisgarh',
  ga: 'goa',
  hp: 'himachal pradesh',
  jk: 'jammu and kashmir',
  la: 'ladakh',
  as: 'assam',
};

/** Lower-case, `&` → `and`, punctuation/underscores → spaces, collapse whitespace. */
export function normalizeRegionState(raw: unknown): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalStateKey(raw: unknown): string {
  const key = normalizeRegionState(raw);
  if (!key) return '';
  return STATE_ALIASES[key] ?? key;
}

export function isNortheastState(raw: unknown): boolean {
  const key = canonicalStateKey(raw);
  return (NORTHEAST_STATES as readonly string[]).some((s) => canonicalStateKey(s) === key);
}
