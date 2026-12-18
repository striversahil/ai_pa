// geography-preview.ts — client-side preview of the pasted India geography
// JSON before it is sent to the Sales Controller save endpoint.
// mirror: founder-os_backend/src/modules/sales-regions/geography-parse.ts
// (same region labels, uniqueness rule and pincode/coordinate validation).

export interface GeographyPreview {
  ok: boolean;
  errors: string[];
  stateCount: number;
  cityCount: number;
  pincodeCount: number;
  uniqueStates: number;
  sharedStates: Array<{ state: string; zones: string[] }>;
  flagMismatches: Array<{ state: string; provided: boolean; computed: boolean }>;
  summary: string[];
}

const ZONE_BY_KEY: Record<string, string> = {
  north: "North",
  central: "Central",
  east: "East",
  "west and south": "West & South",
  south: "West & South",
};

function zoneFor(raw: unknown): string {
  const key = String(raw ?? "").trim().toLowerCase().replace(/&/g, "and").replace(/[^a-z]+/g, " ").replace(/\s+/g, " ").trim();
  return ZONE_BY_KEY[key] ?? "";
}

function displayState(raw: unknown): string {
  return String(raw ?? "").replace(/_+/g, " ").replace(/\s+/g, " ").trim();
}

export function previewGeographyJson(text: string): GeographyPreview {
  const fail = (errors: string[]): GeographyPreview => ({
    ok: false, errors, stateCount: 0, cityCount: 0, pincodeCount: 0,
    uniqueStates: 0, sharedStates: [], flagMismatches: [], summary: [],
  });
  let raw: unknown;
  try { raw = JSON.parse(text); } catch (e: any) {
    return fail([`Invalid JSON: ${String(e?.message ?? e)}`]);
  }
  if (!Array.isArray(raw) || raw.length === 0) return fail(["Expected a non-empty JSON array of state objects"]);
  const errors: string[] = [];
  const sharedStates: Array<{ state: string; zones: string[] }> = [];
  const flagMismatches: Array<{ state: string; provided: boolean; computed: boolean }> = [];
  const summary: string[] = [];
  const seenStates = new Set<string>();
  const seenPins = new Set<string>();
  let cityCount = 0;
  let pincodeCount = 0;
  let uniqueStates = 0;

  raw.forEach((item: any, index: number) => {
    const state = displayState(item?.state);
    if (!state) { errors.push(`Item ${index + 1}: state name is required`); return; }
    const key = state.toLowerCase().replace(/&/g, "and").replace(/[^a-z]+/g, " ").trim();
    if (seenStates.has(key)) { errors.push(`Item ${index + 1}: duplicate state "${state}"`); return; }
    seenStates.add(key);
    if (!Array.isArray(item?.payload) || item.payload.length === 0) {
      errors.push(`${state}: payload must be a non-empty array of city hubs`);
      return;
    }
    const zones = new Set<string>();
    item.payload.forEach((entry: any, entryIndex: number) => {
      const city = String(entry?.city_hub?.name ?? "").replace(/\s+/g, " ").trim();
      const label = `${state} city ${entryIndex + 1}`;
      if (!city) { errors.push(`${label}: city_hub.name is required`); return; }
      const lat = Number(entry?.city_hub?.latitude);
      const lng = Number(entry?.city_hub?.longitude);
      if (!Number.isFinite(lat) || Math.abs(lat) > 90) { errors.push(`${label} (${city}): latitude must be between -90 and 90`); return; }
      if (!Number.isFinite(lng) || Math.abs(lng) > 180) { errors.push(`${label} (${city}): longitude must be between -180 and 180`); return; }
      const zone = zoneFor(entry?.region);
      if (!zone) { errors.push(`${label} (${city}): region must be North, Central, East or West & South`); return; }
      if (!Array.isArray(entry?.pincode_range)) {
        errors.push(`${label} (${city}): pincode_range must be an array (may be empty for a new district)`);
        return;
      }
      const cityPins = new Set<string>();
      for (const p of entry.pincode_range) {
        const pin = String(p ?? "").replace(/\s+/g, "").trim();
        if (!/^\d{6}$/.test(pin)) { errors.push(`${label} (${city}): pincode "${p}" must be 6 digits`); continue; }
        if (cityPins.has(pin)) continue;
        cityPins.add(pin);
        if (seenPins.has(pin)) { errors.push(`Pincode ${pin} is duplicated across the map`); continue; }
        seenPins.add(pin);
        pincodeCount += 1;
      }
      cityCount += 1;
      zones.add(zone);
    });
    const computed = zones.size === 1;
    if (computed) uniqueStates += 1;
    else sharedStates.push({ state, zones: [...zones] });
    if (typeof item?.is_unique_among_region === "boolean" && item.is_unique_among_region !== computed) {
      flagMismatches.push({ state, provided: item.is_unique_among_region, computed });
    }
    summary.push(`${state}: ${item.payload.length} cities, ${zones.size === 1 ? [...zones][0] : `shared (${[...zones].join(" + ")})`}`);
  });

  return {
    ok: errors.length === 0,
    errors: errors.slice(0, 20),
    stateCount: seenStates.size,
    cityCount,
    pincodeCount,
    uniqueStates,
    sharedStates,
    flagMismatches,
    summary,
  };
}
