// reverse-geocode.ts — best-effort locality/state names for a GPS fix.
//
// Uses OSM Nominatim (no key) with a short timeout and a rounded-coordinate
// cache. Failure/blocked upstream returns empty strings — field logging never
// blocks on it. State is the access scope; district is a display label only.
import { cached } from '../../shared/cache';

const USER_AGENT = 'BrindavanUdyog-FieldLogger/1.0 (+https://field-logger.pages.dev)';
const TIMEOUT_MS = 1800;
const TTL_MS = 6 * 60 * 60 * 1000;

export interface ReversePlace {
  state: string;
  district: string;
  area: string;
}

function labelFromAddress(address: any): string {
  if (!address || typeof address !== 'object') return '';
  const keys = [
    'neighbourhood', 'suburb', 'village', 'town', 'city_district',
    'city', 'municipality', 'county',
  ];
  const parts: string[] = [];
  for (const key of keys) {
    const value = String(address[key] ?? '').trim();
    if (value && !parts.some((p) => p.toLowerCase() === value.toLowerCase())) parts.push(value);
    if (parts.length >= 2) break;
  }
  return parts.join(', ').slice(0, 120);
}

function districtFromAddress(address: any): string {
  if (!address || typeof address !== 'object') return '';
  for (const key of ['state_district', 'county', 'city_district', 'city', 'town', 'village']) {
    const value = String(address[key] ?? '').trim();
    if (value) return value.slice(0, 120);
  }
  return '';
}

export async function reverseGeocodePlace(lat: number, lon: number): Promise<ReversePlace> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { state: '', district: '', area: '' };
  const key = `field-revgeo:${lat.toFixed(3)},${lon.toFixed(3)}`;
  try {
    return await cached<ReversePlace>(key, TTL_MS, async () => {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=14&addressdetails=1`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) return { state: '', district: '', area: '' };
      const data: any = await res.json().catch(() => null);
      const address = data?.address ?? {};
      return {
        state: String(address.state ?? '').trim(),
        district: districtFromAddress(address),
        area: labelFromAddress(address),
      };
    });
  } catch {
    return { state: '', district: '', area: '' };
  }
}

export async function reverseGeocodeArea(lat: number, lon: number): Promise<string> {
  return (await reverseGeocodePlace(lat, lon)).area;
}
