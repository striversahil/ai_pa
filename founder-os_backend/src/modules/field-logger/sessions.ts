// sessions.ts — client check-in / check-out lifecycle for field visits.
//
// Offline phones create the session UUID themselves, so every write here is
// idempotent: replaying a queued check-in/check-out returns the stored row
// instead of creating a duplicate. The phone sends captured timestamps; the
// server stores both capture time and receipt time. Region/city always come
// from the staffer's posting, never the phone.
import { FieldError } from './pairing';
import { cleanCapturedAt, cleanCoord } from './location';
import { logFieldVisit } from '../field-reporting/audit';
import { employeeDisplayName } from '../../shared/employee-name';
import { detectDistrictForMember } from './district-detect';

type Db = any;

export interface FieldVisitSessionRow {
  id: string;
  memberId: string;
  deviceId: string;
  region: string;
  city: string;
  clientId: string;
  clientName: string;
  clientType: string;
  unitId: string;
  unitName: string;
  status: 'active' | 'completed' | 'cancelled';
  checkinAt: string;
  checkinReceivedAt: string;
  checkinLat: number;
  checkinLon: number;
  checkinAccuracy: number;
  checkoutAt: string;
  checkoutReceivedAt: string;
  checkoutLat: number | null;
  checkoutLon: number | null;
  checkoutAccuracy: number | null;
  checkoutGps: 'ok' | 'unavailable' | '';
  visitId: string;
  visitFiledAt: string;
  createdAt: string;
  updatedAt: string;
}

const COLUMNS = `id, memberId, deviceId, region, city, clientId, clientName, clientType, unitId, unitName, status,
  checkinAt, checkinReceivedAt, checkinLat, checkinLon, checkinAccuracy,
  checkoutAt, checkoutReceivedAt, checkoutLat, checkoutLon, checkoutAccuracy, checkoutGps,
  visitId, visitFiledAt, createdAt, updatedAt`;

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function sessionJson(row: any): FieldVisitSessionRow {
  return {
    id: String(row?.id ?? ''),
    memberId: String(row?.memberId ?? ''),
    deviceId: String(row?.deviceId ?? ''),
    region: String(row?.region ?? ''),
    city: String(row?.city ?? ''),
    clientId: String(row?.clientId ?? ''),
    clientName: String(row?.clientName ?? ''),
    clientType: String(row?.clientType ?? ''),
    unitId: String(row?.unitId ?? ''),
    unitName: String(row?.unitName ?? ''),
    status: (String(row?.status ?? 'active') as FieldVisitSessionRow['status']),
    checkinAt: String(row?.checkinAt ?? ''),
    checkinReceivedAt: String(row?.checkinReceivedAt ?? ''),
    checkinLat: Number(row?.checkinLat ?? 0),
    checkinLon: Number(row?.checkinLon ?? 0),
    checkinAccuracy: Number(row?.checkinAccuracy ?? 0),
    checkoutAt: String(row?.checkoutAt ?? ''),
    checkoutReceivedAt: String(row?.checkoutReceivedAt ?? ''),
    checkoutLat: numOrNull(row?.checkoutLat),
    checkoutLon: numOrNull(row?.checkoutLon),
    checkoutAccuracy: numOrNull(row?.checkoutAccuracy),
    checkoutGps: (String(row?.checkoutGps ?? '') as FieldVisitSessionRow['checkoutGps']),
    visitId: String(row?.visitId ?? ''),
    visitFiledAt: String(row?.visitFiledAt ?? ''),
    createdAt: String(row?.createdAt ?? ''),
    updatedAt: String(row?.updatedAt ?? ''),
  };
}

function cleanId(raw: unknown, label: string): string {
  const value = String(raw ?? '').trim().slice(0, 80);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(value)) throw new FieldError(`${label} is missing — retry from the app`);
  return value;
}

function cleanAccuracy(raw: unknown): number {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.max(0, Math.min(100000, Math.round(n * 10) / 10)) : 0;
}

export async function getVisitSession(db: Db, id: string): Promise<FieldVisitSessionRow | null> {
  const row: any = await db.prepare(
    `SELECT ${COLUMNS} FROM "FieldVisitSession" WHERE id = ? LIMIT 1`,
  ).bind(String(id)).first();
  return row ? sessionJson(row) : null;
}

export async function getActiveVisitSession(db: Db, memberId: string): Promise<FieldVisitSessionRow | null> {
  const row: any = await db.prepare(
    `SELECT ${COLUMNS} FROM "FieldVisitSession"
      WHERE memberId = ? AND status = 'active' ORDER BY createdAt DESC LIMIT 1`,
  ).bind(String(memberId)).first();
  return row ? sessionJson(row) : null;
}

export async function listVisitSessionsForMember(db: Db, memberId: string, limit = 20): Promise<FieldVisitSessionRow[]> {
  const res: any = await db.prepare(
    `SELECT ${COLUMNS} FROM "FieldVisitSession"
      WHERE memberId = ? ORDER BY createdAt DESC LIMIT ?`,
  ).bind(String(memberId), Math.max(1, Math.min(100, limit))).all().catch(() => ({ results: [] }));
  return ((res?.results ?? []) as any[]).map(sessionJson);
}

export async function listVisitSessions(db: Db, memberIds: string[], limit = 200): Promise<FieldVisitSessionRow[]> {
  if (!memberIds.length) return [];
  const ids = memberIds.slice(0, 80);
  const res: any = await db.prepare(
    `SELECT ${COLUMNS} FROM "FieldVisitSession"
      WHERE memberId IN (${ids.map(() => '?').join(',')})
      ORDER BY createdAt DESC LIMIT ?`,
  ).bind(...ids, Math.max(1, Math.min(500, limit))).all().catch(() => ({ results: [] }));
  return ((res?.results ?? []) as any[]).map(sessionJson);
}

export interface CheckInInput {
  sessionId?: unknown;
  clientId?: unknown;
  clientName?: unknown;
  clientType?: unknown;
  unitId?: unknown;
  unitName?: unknown;
  lat?: unknown;
  lon?: unknown;
  accuracy?: unknown;
  capturedAt?: unknown;
}

export async function startVisitSession(
  db: Db,
  member: any,
  device: any,
  posting: { region: string; city: string } | null,
  input: CheckInInput,
): Promise<{ session: FieldVisitSessionRow; created: boolean }> {
  const sessionId = cleanId(input?.sessionId, 'Visit session id');
  const existing = await getVisitSession(db, sessionId).catch(() => null);
  if (existing) {
    if (existing.memberId !== String(member.id)) throw new FieldError('Visit session not found', 404);
    return { session: existing, created: false };
  }
  const clientName = String(input?.clientName ?? '').trim().slice(0, 200);
  if (!clientName) throw new FieldError('Pick the client you are visiting');
  const clientId = String(input?.clientId ?? '').trim().slice(0, 80);
  const clientType = String(input?.clientType ?? '').trim().slice(0, 80);
  let unitId = String(input?.unitId ?? '').trim().slice(0, 80);
  let unitName = String(input?.unitName ?? '').trim().slice(0, 120);
  if (unitId) {
    if (!clientId) throw new FieldError('Pick the client before its unit');
    const unit: any = await db.prepare(
      `SELECT id, name FROM "CustomerUnit" WHERE id = ? AND customerId = ? LIMIT 1`,
    ).bind(unitId, clientId).first().catch(() => null);
    if (!unit) throw new FieldError('That unit does not belong to this client — pick again', 400);
    unitId = String(unit.id);
    unitName = String(unit.name ?? '');
  } else {
    unitName = '';
  }
  const lat = cleanCoord(input?.lat, -90, 90, 'Latitude');
  const lon = cleanCoord(input?.lon, -180, 180, 'Longitude');
  const accuracy = cleanAccuracy(input?.accuracy);
  const detected = await detectDistrictForMember(db, member, lat, lon).catch(() => null);
  let region = detected?.ok ? detected.region : String(posting?.region ?? '').trim().toUpperCase();
  let city = detected?.ok ? detected.district : String(posting?.city ?? '').trim();
  if (!region || !city) {
    if (detected && !detected.ok && detected.reason === 'no-region') {
      throw new FieldError('No region is assigned to you — ask the Sales Controller to seat you on a region', 403);
    }
    if (detected && !detected.ok && detected.reason === 'outside-region') {
      throw new FieldError('You are outside your assigned region — visit a district in your region', 403);
    }
    throw new FieldError('Could not detect your district — capture your location and try again', 422);
  }
  const now = new Date().toISOString();
  const checkinAt = cleanCapturedAt(input?.capturedAt, now);

  const active = await getActiveVisitSession(db, String(member.id));
  if (active && active.id !== sessionId) {
    throw new FieldError(`You are already checked in at ${active.clientName}. Check out there first.`, 409);
  }
  try {
    await db.prepare(
      `INSERT INTO "FieldVisitSession"
        (id, memberId, deviceId, region, city, clientId, clientName, clientType, unitId, unitName, status,
         checkinAt, checkinReceivedAt, checkinLat, checkinLon, checkinAccuracy, visitId, visitFiledAt, createdAt, updatedAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      sessionId, String(member.id), String(device?.id ?? ''), region, city,
      clientId, clientName, clientType, unitId, unitName, 'active',
      checkinAt, now, lat, lon, accuracy, '', '', now, now,
    ).run();
  } catch (e: any) {
    // The partial unique index closes the race between two concurrent check-ins.
    const raced = await getActiveVisitSession(db, String(member.id)).catch(() => null);
    if (raced && raced.id === sessionId) return { session: raced, created: false };
    if (raced) throw new FieldError(`You are already checked in at ${raced.clientName}. Check out there first.`, 409);
    throw e;
  }
  const session = sessionJson({
    id: sessionId, memberId: member.id, deviceId: device?.id, region, city,
    clientId, clientName, clientType, unitId, unitName, status: 'active', checkinAt, checkinReceivedAt: now,
    checkinLat: lat, checkinLon: lon, checkinAccuracy: accuracy, createdAt: now, updatedAt: now,
  });
  await logFieldVisit({
    draftId: sessionId, sourceLabel: 'Field Logger', eventType: 'fieldvisit.checked_in',
    actorName: employeeDisplayName(member), note: `Checked in at ${clientName} (${lat}, ${lon})`,
  }).catch(() => undefined);
  return { session, created: true };
}

export async function linkVisitToSession(
  db: Db, memberId: string, sessionId: string, visitId: string,
): Promise<FieldVisitSessionRow> {
  const session = await getVisitSession(db, sessionId);
  if (!session || session.memberId !== String(memberId)) {
    throw new FieldError('Check in at the client before filing this visit', 409);
  }
  if (session.status === 'cancelled') {
    throw new FieldError('This check-in was cancelled — check in again to file a visit', 409);
  }
  if (session.visitId && session.visitId !== visitId) {
    throw new FieldError('A visit is already filed for this check-in', 409);
  }
  if (!session.visitId) {
    const now = new Date().toISOString();
    await db.prepare(
      `UPDATE "FieldVisitSession" SET visitId = ?, visitFiledAt = ?, updatedAt = ?
        WHERE id = ? AND memberId = ? AND status IN ('active','completed') AND visitId = ''`,
    ).bind(visitId, now, now, sessionId, String(memberId)).run();
  }
  return (await getVisitSession(db, sessionId)) ?? session;
}

function sessionFields(session: FieldVisitSessionRow, phase: 'checkin' | 'checkout'): Array<{ key: string; label: string; type: string; value: string }> {
  const prefix = phase === 'checkin' ? 'checkin' : 'checkout';
  const label = phase === 'checkin' ? 'Check-in' : 'Check-out';
  const out = [
    { key: `${prefix}At`, label: `${label} time`, type: 'text', value: session.status === 'active' && phase === 'checkout' ? '' : session[phase === 'checkin' ? 'checkinAt' : 'checkoutAt'] },
    { key: `${prefix}Latitude`, label: `${label} latitude`, type: 'text', value: String(session[phase === 'checkin' ? 'checkinLat' : 'checkoutLat'] ?? '') },
    { key: `${prefix}Longitude`, label: `${label} longitude`, type: 'text', value: String(session[phase === 'checkin' ? 'checkinLon' : 'checkoutLon'] ?? '') },
    { key: `${prefix}Accuracy`, label: `${label} accuracy (m)`, type: 'text', value: String(session[phase === 'checkin' ? 'checkinAccuracy' : 'checkoutAccuracy'] ?? '') },
  ];
  return out.filter((row) => row.value !== '');
}

export function checkinVisitFields(session: FieldVisitSessionRow) {
  return [
    ...sessionFields(session, 'checkin'),
    { key: 'checkinReceivedAt', label: 'Check-in received at', type: 'text', value: session.checkinReceivedAt },
    { key: 'visitSessionId', label: 'Visit session', type: 'text', value: session.id },
  ].filter((row) => row.value !== '');
}

export function checkoutVisitFields(session: FieldVisitSessionRow) {
  if (session.status !== 'completed') return [];
  return [
    ...sessionFields(session, 'checkout'),
    { key: 'checkoutReceivedAt', label: 'Check-out received at', type: 'text', value: session.checkoutReceivedAt },
    { key: 'checkoutGps', label: 'Check-out GPS', type: 'text', value: session.checkoutGps },
  ].filter((row) => row.value !== '');
}

/** Append checkout data to the linked draft while it is still editable. */
async function appendCheckoutToDraft(db: Db, memberId: string, visitId: string, fields: Array<{ key: string; label: string; type: string; value: string }>) {
  if (!visitId || !fields.length) return;
  const row: any = await db.prepare(
    `SELECT id, rawJson, extraJson FROM "FieldReportDraft"
      WHERE provider = 'field-logger' AND instanceKey = ? AND formId = 'visit'
        AND externalSubmissionId = ? LIMIT 1`,
  ).bind(String(memberId), visitId).first().catch(() => null);
  if (!row) return;
  let raw: any = {};
  let extra: any[] = [];
  try { raw = JSON.parse(String(row.rawJson || '{}')); } catch { raw = {}; }
  try { extra = JSON.parse(String(row.extraJson || '[]')); } catch { extra = []; }
  if (!Array.isArray(extra)) extra = [];
  if (!Array.isArray(raw.fields)) raw.fields = [];
  for (const field of fields) {
    if (!extra.some((e) => e?.key === field.key)) extra.push(field);
    if (!raw.fields.some((e: any) => e?.key === field.key)) raw.fields.push(field);
  }
  await db.prepare(
    `UPDATE "FieldReportDraft" SET rawJson = ?, extraJson = ?, updatedAt = ?
      WHERE id = ? AND status IN ('draft', 'needs_review')`,
  ).bind(JSON.stringify(raw), JSON.stringify(extra), new Date().toISOString(), String(row.id)).run();
}

export interface CheckOutInput {
  sessionId?: unknown;
  lat?: unknown;
  lon?: unknown;
  accuracy?: unknown;
  capturedAt?: unknown;
  gps?: unknown;
}

export async function finishVisitSession(
  db: Db, member: any, input: CheckOutInput,
): Promise<{ session: FieldVisitSessionRow; created: boolean }> {
  const sessionId = cleanId(input?.sessionId, 'Visit session id');
  const session = await getVisitSession(db, sessionId);
  if (!session || session.memberId !== String(member.id)) throw new FieldError('Visit session not found', 404);
  if (session.status === 'completed') return { session, created: false };
  if (session.status === 'cancelled') throw new FieldError('This check-in was cancelled', 409);
  const now = new Date().toISOString();
  let lat: number | null = null;
  let lon: number | null = null;
  let accuracy: number | null = null;
  let gps: 'ok' | 'unavailable' = 'unavailable';
  if (input?.lat !== undefined && input?.lat !== null && input?.lon !== undefined && input?.lon !== null) {
    lat = cleanCoord(input.lat, -90, 90, 'Latitude');
    lon = cleanCoord(input.lon, -180, 180, 'Longitude');
    accuracy = cleanAccuracy(input.accuracy);
    gps = 'ok';
  }
  let checkoutAt = cleanCapturedAt(input?.capturedAt, now);
  if (Date.parse(checkoutAt) < Date.parse(session.checkinAt)) checkoutAt = now;
  await db.prepare(
    `UPDATE "FieldVisitSession"
        SET status = 'completed', checkoutAt = ?, checkoutReceivedAt = ?,
            checkoutLat = ?, checkoutLon = ?, checkoutAccuracy = ?, checkoutGps = ?, updatedAt = ?
      WHERE id = ? AND memberId = ? AND status = 'active'`,
  ).bind(checkoutAt, now, lat, lon, accuracy, gps, now, sessionId, String(member.id)).run();
  const next = (await getVisitSession(db, sessionId)) ?? session;
  await appendCheckoutToDraft(db, String(member.id), next.visitId, checkoutVisitFields(next)).catch(() => undefined);
  await logFieldVisit({
    draftId: sessionId, sourceLabel: 'Field Logger', eventType: 'fieldvisit.checked_out',
    actorName: employeeDisplayName(member),
    note: `Checked out from ${next.clientName} (${lat ?? 'no GPS'}, ${lon ?? 'no GPS'})`,
  }).catch(() => undefined);
  return { session: next, created: true };
}

export async function cancelVisitSession(db: Db, memberId: string, rawSessionId: unknown): Promise<{ session: FieldVisitSessionRow; created: boolean }> {
  const sessionId = cleanId(rawSessionId, 'Visit session id');
  const session = await getVisitSession(db, sessionId);
  if (!session || session.memberId !== String(memberId)) throw new FieldError('Visit session not found', 404);
  if (session.status !== 'active') return { session, created: false };
  if (session.visitId) throw new FieldError('A visit is already filed — check out instead', 409);
  const now = new Date().toISOString();
  await db.prepare(
    `UPDATE "FieldVisitSession" SET status = 'cancelled', updatedAt = ?
      WHERE id = ? AND memberId = ? AND status = 'active'`,
  ).bind(now, sessionId, String(memberId)).run();
  return { session: (await getVisitSession(db, sessionId)) ?? session, created: true };
}
