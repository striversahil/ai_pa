// session-place.ts — where a field check-in belongs (state is the scope).
//
// Extracted from sessions.ts to keep the visit-session lifecycle under the
// 400-line module limit. A check-in may carry a state hint and optional GPS;
// no assigned-region gate blocks a staffer visiting another district/state.
import { FieldError } from './pairing';
import { cleanCoord, getFieldLocation } from './location';
import {
  detectFieldLocation, pickDistrictForState, resolveAnyDistrict, resolveStateName,
} from './district-detect';

type Db = any;

export interface PlaceInput {
  lat?: unknown;
  lon?: unknown;
  accuracy?: unknown;
  state?: unknown;
  district?: unknown;
  region?: unknown;
}

export interface VisitPlace {
  lat: number;
  lon: number;
  accuracy: number;
  region: string;
  city: string;
  state: string;
}

function cleanAccuracy(raw: unknown): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(0, Math.min(100000, Math.round(n * 10) / 10)) : 0;
}

export async function resolveVisitPlace(
  db: Db,
  memberId: string,
  posting: { region: string; city: string } | null,
  input: PlaceInput,
): Promise<VisitPlace> {
  const hasCoords = input?.lat !== undefined && input?.lat !== null && input?.lat !== ''
    && input?.lon !== undefined && input?.lon !== null && input?.lon !== '';
  let lat = 0;
  let lon = 0;
  let accuracy = 0;
  let detected: Awaited<ReturnType<typeof detectFieldLocation>> | null = null;
  const hintedState = await resolveStateName(db, input?.state).catch(() => '');
  if (hasCoords) {
    lat = cleanCoord(input?.lat, -90, 90, 'Latitude');
    lon = cleanCoord(input?.lon, -180, 180, 'Longitude');
    accuracy = cleanAccuracy(input?.accuracy);
    // The phone already sent its active state; only reverse-geocode when it did not.
    if (!hintedState) detected = await detectFieldLocation(db, lat, lon).catch(() => null);
  }
  const locationRow = await getFieldLocation(db, memberId).catch(() => null);
  let state = hintedState || (detected?.ok ? detected.state : '') || String(locationRow?.state ?? '').trim();
  const stop = state
    ? await pickDistrictForState(db, state, hasCoords ? lat : null, hasCoords ? lon : null, input?.district).catch(() => null)
    : null;
  let district = String(input?.district ?? '').trim()
    || (detected?.ok ? detected.district : '')
    || (hasCoords && stop ? stop.district : '')
    || String(locationRow?.district ?? '').trim()
    || String(posting?.city ?? '').trim();
  let region = String(stop?.region || (detected?.ok ? detected.region : '') || '').trim().toUpperCase()
    || String(locationRow?.region ?? '').trim().toUpperCase()
    || String(input?.region ?? '').trim().toUpperCase()
    || String(posting?.region ?? '').trim().toUpperCase();
  if (state && !stop && district) {
    const named = await resolveAnyDistrict(db, district, state).catch(() => null);
    if (named) region = region || named.region;
  }
  if (!state && district) {
    const named = await resolveAnyDistrict(db, district).catch(() => null);
    if (named) {
      state = named.state;
      region = region || named.region;
    }
  }
  if (!(district || state).trim() || !region) {
    throw new FieldError('Could not determine your state — pick your state and try again', 422);
  }
  return { lat, lon, accuracy, region, city: district || state, state };
}
