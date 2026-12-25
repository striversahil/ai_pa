// reverse-geocode.ts — best-effort locality/area name for a GPS fix.
//
// Uses OSM Nominatim (no key) with a short timeout and a rounded-coordinate
// cache. Failure/blocked upstream returns '' — the dashboard still shows the
// detected district/state + exact coordinates.
import { cached } from '../../shared/cache';

const USER_AGENT = 'BrindavanUdyog-FieldLogger/1.0 (+https://field-logger.pages.dev)';
const TIMEOUT_MS = 1800;
const TTL_MS = 6 * 60 * 60 * 1000;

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

export async function reverseGeocodeArea(lat: number, lon: number): Promise<string> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '';
  const key = `field-revgeo:${lat.toFixed(3)},${lon.toFixed(3)}`;
  try {
    return await cached<string>(key, TTL_MS, async () => {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=14&addressdetails=1`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) return '';
      const data: any = await res.json().catch(() => null);
      return labelFromAddress(data?.address);
    });
  } catch {
    return '';
  }
}
