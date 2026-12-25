// location.ts — latest foreground GPS fix from a paired field phone.
//
// One row per staffer (FieldStaffLocation, mig 0261). The paired `fl_` token
// proves who is sending; the dashboard scopes reads by region like postings.
import { FieldError } from './pairing';
import { detectDistrictForMember } from './district-detect';
import { reverseGeocodeArea } from './reverse-geocode';

type Db = any;

export interface FieldLocation {
  memberId: string;
  lat: number;
  lon: number;
  accuracy: number;
  capturedAt: string;
  updatedAt: string;
  deviceId: string;
  district: string;
  region: string;
  state: string;
  area: string;
}

export function cleanCoord(raw: unknown, min: number, max: number, label: string): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) throw new FieldError(`${label} is invalid`, 400);
  return Math.round(n * 1e7) / 1e7;
}

export function cleanCapturedAt(raw: unknown, nowIso: string): string {
  const text = String(raw ?? '').trim();
  if (!text) return nowIso;
  const t = Date.parse(text);
  if (!Number.isFinite(t)) return nowIso;
  // Never accept a far-future timestamp from a bad device clock.
  const iso = new Date(Math.min(t, Date.parse(nowIso))).toISOString();
  return iso;
}

export function locationJson(row: any): FieldLocation {
  return {
    memberId: String(row?.memberId ?? ''),
    lat: Number(row?.lat || 0),
    lon: Number(row?.lon || 0),
    accuracy: Number(row?.accuracy || 0),
    capturedAt: String(row?.capturedAt ?? ''),
    updatedAt: String(row?.updatedAt ?? ''),
    deviceId: String(row?.deviceId ?? ''),
    district: String(row?.district ?? ''),
    region: String(row?.region ?? ''),
    state: String(row?.state ?? ''),
    area: String(row?.area ?? ''),
  };
}

export async function saveFieldLocation(
  db: Db,
  memberId: string,
  deviceId: string,
  input: { lat?: unknown; lon?: unknown; accuracy?: unknown; capturedAt?: unknown },
  member?: any,
): Promise<FieldLocation> {
  const lat = cleanCoord(input?.lat, -90, 90, 'Latitude');
  const lon = cleanCoord(input?.lon, -180, 180, 'Longitude');
  const rawAcc = Number(input?.accuracy);
  const accuracy = Number.isFinite(rawAcc) ? Math.max(0, Math.min(100000, Math.round(rawAcc * 10) / 10)) : 0;
  const now = new Date().toISOString();
  const capturedAt = cleanCapturedAt(input?.capturedAt, now);
  let district = '';
  let region = '';
  let state = '';
  if (member) {
    const detected = await detectDistrictForMember(db, member, lat, lon).catch(() => null);
    if (detected?.ok) {
      district = detected.district;
      region = detected.region;
      state = detected.state;
    }
  }
  // Best-effort locality/area; never block a location write on it.
  const area = district ? await reverseGeocodeArea(lat, lon).catch(() => '') : '';
  await db.prepare(
    `INSERT INTO "FieldStaffLocation"
       (memberId, lat, lon, accuracy, capturedAt, updatedAt, deviceId, district, region, state, area)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(memberId) DO UPDATE SET
       lat = excluded.lat, lon = excluded.lon, accuracy = excluded.accuracy,
       capturedAt = excluded.capturedAt, updatedAt = excluded.updatedAt, deviceId = excluded.deviceId,
       district = excluded.district, region = excluded.region, state = excluded.state, area = excluded.area`,
  ).bind(String(memberId), lat, lon, accuracy, capturedAt, now, String(deviceId ?? ''), district, region, state, area).run();
  return { memberId: String(memberId), lat, lon, accuracy, capturedAt, updatedAt: now, deviceId: String(deviceId ?? ''), district, region, state, area };
}

export async function getFieldLocation(db: Db, memberId: string): Promise<FieldLocation | null> {
  const row: any = await db.prepare(
    `SELECT memberId, lat, lon, accuracy, capturedAt, updatedAt, deviceId, district, region, state, area
       FROM "FieldStaffLocation" WHERE memberId = ? LIMIT 1`,
  ).bind(String(memberId)).first();
  return row ? locationJson(row) : null;
}

export async function listFieldLocations(db: Db, memberIds?: string[]): Promise<FieldLocation[]> {
  if (memberIds && memberIds.length === 0) return [];
  if (memberIds) {
    const out: FieldLocation[] = [];
    for (let i = 0; i < memberIds.length; i += 80) {
      const ids = memberIds.slice(i, i + 80);
      const res: any = await db.prepare(
        `SELECT memberId, lat, lon, accuracy, capturedAt, updatedAt, deviceId, district, region, state, area
           FROM "FieldStaffLocation" WHERE memberId IN (${ids.map(() => '?').join(',')})`,
      ).bind(...ids).all().catch(() => ({ results: [] }));
      for (const r of (res?.results ?? []) as any[]) out.push(locationJson(r));
    }
    return out;
  }
  const res: any = await db.prepare(
    `SELECT memberId, lat, lon, accuracy, capturedAt, updatedAt, deviceId, district, region, state, area
       FROM "FieldStaffLocation" ORDER BY updatedAt DESC LIMIT 500`,
  ).all().catch(() => ({ results: [] }));
  return ((res?.results ?? []) as any[]).map(locationJson);
}
