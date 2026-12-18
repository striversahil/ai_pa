// ── Field route map: which district a client sits in, and where on the route ─
// `route-districts.json` is a byte-identical copy of
// resources/json/field_route_districts_by_region.json (guard
// `dialer-campaigns`): per Zoho zone, the districts in the order the field
// staff visit them. A district may appear more than once (the route passes
// back through it); its rank is its FIRST stop.
//
// The Customer Master carries the City (`cityVerified` / `cityZoho`); most
// cities ARE district names ("Faridabad"), the rest need an alias ("Central
// Delhi" → Delhi, "Sahibzada Ajit Singh Nagar (Mohali)" → S.A.S. Nagar).
// Pure + sync: the district backfill script and the campaign selector share it.
import ROUTE from './route-districts.json';

export type RouteZone = 'North' | 'Central' | 'East' | 'West & South';
export const ROUTE_ZONES: RouteZone[] = ['North', 'Central', 'East', 'West & South'];
const ROUTES = ROUTE as Record<string, string[]>;

/** Lower-case letters only — "S.A.S. Nagar" and "sas nagar" compare equal. */
export function routeKey(raw: unknown): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/\bdistrict\b|\bdist\.?\b/g, ' ')
    .replace(/[^a-z]+/g, '');
}

/**
 * City spellings that are NOT the route's district name. Keys are routeKey()
 * forms; values are the route's own spelling. Only unambiguous renames
 * (official district renames, a city that is its district's HQ under another
 * name) belong here — never a guess between two districts.
 */
const ALIASES: Record<string, string> = {
  centraldelhi: 'Delhi', newdelhi: 'Delhi', northdelhi: 'Delhi', southdelhi: 'Delhi', eastdelhi: 'Delhi',
  westdelhi: 'Delhi', northwestdelhi: 'Delhi', northeastdelhi: 'Delhi', southwestdelhi: 'Delhi',
  southeastdelhi: 'Delhi', shahdara: 'Delhi', delhincr: 'Delhi',
  gurgaon: 'Gurugram', noida: 'Gautam Buddha Nagar', greaternoida: 'Gautam Buddha Nagar',
  mohali: 'S.A.S. Nagar', sahibzadaajitsinghnagarmohali: 'S.A.S. Nagar', sahibzadaajitsinghnagar: 'S.A.S. Nagar',
  sasnagarmohali: 'S.A.S. Nagar', allahabad: 'Prayagraj', faizabad: 'Ayodhya', mewat: 'Nuh',
  bangalore: 'Bengaluru Urban', bengaluru: 'Bengaluru Urban', bangaloreurban: 'Bengaluru Urban',
  bangalorerural: 'Bengaluru Rural', mysore: 'Mysuru', belgaum: 'Belagavi', gulbarga: 'Kalaburagi',
  bellary: 'Ballari', shimoga: 'Shivamogga', tumkur: 'Tumakuru', hubli: 'Dharwad', hublidharwad: 'Dharwad',
  mangalore: 'Dakshina Kannada', calcutta: 'Kolkata', bombay: 'Mumbai', mumbaicity: 'Mumbai',
  mumbaisuburban: 'Mumbai Suburban', poona: 'Pune', baroda: 'Vadodara', vizag: 'Visakhapatnam',
  trivandrum: 'Thiruvananthapuram', cochin: 'Ernakulam', kochi: 'Ernakulam', madras: 'Chennai',
  trichy: 'Tiruchirappalli', tiruchirapalli: 'Tiruchirappalli', pondicherry: 'Puducherry',
  aurangabad: 'Chhatrapati Sambhajinagar', osmanabad: 'Dharashiv', ahmednagar: 'Ahilyanagar',
  hoshangabad: 'Narmadapuram', gondia: 'Gondiya', jamshedpur: 'East Singhbhum', bokarosteelcity: 'Bokaro',
  // Spelling slips and towns seen in the live book (2026-12-08), each inside one district.
  merrut: 'Meerut', jamshedur: 'East Singhbhum', modinagar: 'Ghaziabad', sahibabad: 'Ghaziabad',
  khurja: 'Bulandshahr', rudrapur: 'Udham Singh Nagar', bhubneshwar: 'Khordha', bhubaneswar: 'Khordha',
  bettiah: 'West Champaran', chhapra: 'Saran',
};

interface ZoneIndex { byKey: Map<string, { name: string; rank: number }>; total: number }
const INDEX = new Map<string, ZoneIndex>();
const ALL_ZONES = new Map<string, { name: string; zone: string; rank: number }>();
for (const zone of ROUTE_ZONES) {
  const byKey = new Map<string, { name: string; rank: number }>();
  (ROUTES[zone] ?? []).forEach((name, i) => {
    const key = routeKey(name);
    if (key && !byKey.has(key)) byKey.set(key, { name, rank: i });
    if (key && !ALL_ZONES.has(key)) ALL_ZONES.set(key, { name, zone, rank: i });
  });
  INDEX.set(zone, { byKey, total: (ROUTES[zone] ?? []).length });
}

/** The route stops of one zone, in visiting order (repeats kept). */
export function routeFor(zone: string): string[] {
  return [...(ROUTES[zone] ?? [])];
}

export interface RouteMatch {
  /** The route's own district spelling ('' when the city is not on any route). */
  district: string;
  /** First stop index on the zone's route; Infinity when off-route. */
  rank: number;
  /** How the match was made — 'exact' | 'alias' | 'paren' | 'other_zone' | ''. */
  via: string;
}

const OFF: RouteMatch = { district: '', rank: Number.POSITIVE_INFINITY, via: '' };

function lookup(zone: string, key: string): { name: string; rank: number } | null {
  return INDEX.get(zone)?.byKey.get(key) ?? null;
}

/**
 * Resolve one client's city (or an already-synced district) to its route
 * district. Tries the zone's route first; a district that only exists on
 * ANOTHER zone's route keeps its spelling (so the master is consistent) but
 * ranks off-route for this zone.
 */
export function resolveRouteDistrict(zone: unknown, city: unknown): RouteMatch {
  const z = String(zone ?? '').trim();
  const raw = String(city ?? '').trim();
  if (!raw) return OFF;
  const candidates: Array<[string, string]> = [[routeKey(raw), 'exact']];
  const paren = raw.match(/^(.*?)\s*\((.*?)\)\s*$/);
  if (paren) candidates.push([routeKey(paren[2]), 'paren'], [routeKey(paren[1]), 'paren']);
  for (const [key, via] of candidates) {
    if (!key) continue;
    const hit = lookup(z, key);
    if (hit) return { district: hit.name, rank: hit.rank, via };
    const alias = ALIASES[key];
    if (alias) {
      const aliased = lookup(z, routeKey(alias));
      if (aliased) return { district: aliased.name, rank: aliased.rank, via: 'alias' };
      return { district: alias, rank: Number.POSITIVE_INFINITY, via: 'alias' };
    }
  }
  for (const [key] of candidates) {
    const other = key ? ALL_ZONES.get(key) : null;
    if (other) return { district: other.name, rank: Number.POSITIVE_INFINITY, via: 'other_zone' };
  }
  return OFF;
}

/** Rank used for ordering: the synced district first, the city as fallback. */
export function routeRank(zone: unknown, district: unknown, city: unknown): number {
  const byDistrict = resolveRouteDistrict(zone, district);
  if (Number.isFinite(byDistrict.rank)) return byDistrict.rank;
  return resolveRouteDistrict(zone, city).rank;
}

/** Canonical route spelling for a district/city (aliases + known route names). */
export function canonicalRouteDistrict(raw: unknown): string {
  const value = String(raw ?? '').trim();
  const key = routeKey(value);
  if (!key) return '';
  const alias = ALIASES[key];
  if (alias) return alias;
  const hit = ALL_ZONES.get(key);
  return hit ? hit.name : value.replace(/\s+/g, ' ');
}

/** Normalised comparison key for a district (aliases canonicalised first). */
export function districtLookupKey(raw: unknown): string {
  return routeKey(canonicalRouteDistrict(raw));
}

/** Every district on the bundled zone routes, in first-seen order. */
export function allRouteDistricts(): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const zone of ROUTE_ZONES) {
    for (const d of ROUTE[zone] ?? []) {
      const key = districtLookupKey(d);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(d);
    }
  }
  return out;
}
