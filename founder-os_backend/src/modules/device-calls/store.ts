// ── Persistence for device registrations + call rows (D1) ───────────────────
import { employeeDisplayName } from '../../shared/employee-name';
import { sha256Hex } from './parse';
import { PAIR_CODE_TTL_MS, type ParsedCall } from './types';

type Db = D1Database;

/**
 * HR display columns for a joined register row. The migration-0240 column
 * may be absent on an old local DB — every reader below falls back to the
 * legacy raw-name query when the extended select fails.
 */
const HR_DISPLAY_COLS = `h.name AS agentRegisterName, h.characterName AS hCharacterName,
  h.useCharacterName AS hUseCharacterName, h.displayNameMode AS hDisplayNameMode,
  h.designation AS hDesignation`;

/** Dashboard label: the HR display choice when the register row is present. */
export function agentDisplayName(row: any): string {
  if (row && (row.agentRegisterName !== undefined || row.hCharacterName !== undefined)) {
    const display = employeeDisplayName({
      name: row.agentRegisterName,
      characterName: row.hCharacterName,
      useCharacterName: !!row.hUseCharacterName,
      displayNameMode: row.hDisplayNameMode,
      designation: row.hDesignation,
    });
    if (display) return display;
  }
  return String(row?.agentName ?? row?.agentRegisterName ?? '');
}

export async function createPairCode(db: Db, telecallerId: string, createdBy: string): Promise<{ code: string; expiresAt: string }> {
  const { randomPairCode } = await import('./tokens');
  let code = randomPairCode();
  for (let i = 0; i < 5; i++) {
    const exists: any = await db.prepare('SELECT code FROM DevicePairCode WHERE code = ?').bind(code).first();
    if (!exists) break;
    code = randomPairCode();
  }
  const now = new Date();
  const expiresAt = new Date(now.getTime() + PAIR_CODE_TTL_MS).toISOString();
  await db.prepare(
    'INSERT INTO DevicePairCode(code, telecallerId, expiresAt, createdBy, createdAt) VALUES(?,?,?,?,?)',
  ).bind(code, telecallerId, expiresAt, createdBy, now.toISOString()).run();
  return { code, expiresAt };
}

export async function findPairCode(db: Db, code: string): Promise<any | null> {
  const row: any = await db.prepare('SELECT * FROM DevicePairCode WHERE code = ? LIMIT 1').bind(code).first();
  if (!row || row.usedAt) return null;
  if (Date.parse(row.expiresAt) < Date.now()) return null;
  return row;
}

export async function createDevice(db: Db, args: {
  telecallerId: string; deviceId: string; tokenHash: string; label: string;
  appVersion: string; pairedBy: string; pairedByName: string; pairCode: string;
}): Promise<string> {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.batch([
    db.prepare(
      `UPDATE DeviceRegistration SET status='revoked', revokedAt=?, revokedBy=?, updatedAt=? WHERE deviceId=? AND status='active'`,
    ).bind(now, args.pairedBy, now, args.deviceId),
    db.prepare(
      `INSERT INTO DeviceRegistration(id, telecallerId, tokenHash, deviceId, label, status, loggingOnly, consentAt, lastSeenAt, appVersion, pairedBy, pairedByName, createdAt, updatedAt)
       VALUES(?,?,?,?,?,'active',0,?,?,?,?,?,?,?)`,
    ).bind(id, args.telecallerId, args.tokenHash, args.deviceId, args.label.slice(0, 120), null, now, args.appVersion.slice(0, 40), args.pairedBy, args.pairedByName, now, now),
    db.prepare('UPDATE DevicePairCode SET usedAt=? WHERE code=?').bind(now, args.pairCode),
  ]);
  return id;
}

export async function consumePairCode(db: Db, code: string): Promise<void> {
  await db.prepare('UPDATE DevicePairCode SET usedAt=? WHERE code=?').bind(new Date().toISOString(), code).run();
}

export async function listDevices(db: Db): Promise<any[]> {
  let res: any = await db.prepare(
    `SELECT d.id, d.telecallerId, d.deviceId, d.label, d.status, d.loggingOnly, d.consentAt, d.lastSeenAt,
            d.appVersion, d.createdAt, coalesce(t.name, h.name) AS agentName, t.region AS region,
            ${HR_DISPLAY_COLS}
       FROM DeviceRegistration d
       LEFT JOIN Telecaller t ON t.id = d.telecallerId
       LEFT JOIN HumanResourcesMember h ON h.id = d.telecallerId AND coalesce(h.deleted, 0) = 0
      ORDER BY CASE d.status WHEN 'active' THEN 0 ELSE 1 END, d.createdAt DESC`,
  ).all().catch(() => null);
  if (!res) {
    res = await db.prepare(
      `SELECT d.id, d.telecallerId, d.deviceId, d.label, d.status, d.loggingOnly, d.consentAt, d.lastSeenAt,
              d.appVersion, d.createdAt, coalesce(t.name, h.name) AS agentName, t.region AS region
         FROM DeviceRegistration d
         LEFT JOIN Telecaller t ON t.id = d.telecallerId
         LEFT JOIN HumanResourcesMember h ON h.id = d.telecallerId AND coalesce(h.deleted, 0) = 0
        ORDER BY CASE d.status WHEN 'active' THEN 0 ELSE 1 END, d.createdAt DESC`,
    ).all();
  }
  return (((res as any)?.results ?? []) as any[]).map((r) => ({ ...r, agentName: agentDisplayName(r) }));
}

export async function getDevice(db: Db, id: string): Promise<any | null> {
  return db.prepare('SELECT * FROM DeviceRegistration WHERE id = ? LIMIT 1').bind(id).first();
}

export async function revokeDevice(db: Db, id: string, by: string): Promise<boolean> {
  const now = new Date().toISOString();
  const { meta } = await db.prepare(
    `UPDATE DeviceRegistration SET status='revoked', revokedAt=?, revokedBy=?, updatedAt=? WHERE id=? AND status='active'`,
  ).bind(now, by, now, id).run();
  return (meta as any)?.changes > 0;
}

export async function setLoggingOnly(db: Db, id: string, value: boolean): Promise<boolean> {
  const { meta } = await db.prepare('UPDATE DeviceRegistration SET loggingOnly=?, updatedAt=? WHERE id=?')
    .bind(value ? 1 : 0, new Date().toISOString(), id).run();
  return (meta as any)?.changes > 0;
}

export async function touchDevice(db: Db, id: string, appVersion?: string): Promise<void> {
  await db.prepare('UPDATE DeviceRegistration SET lastSeenAt=?, appVersion=COALESCE(?, appVersion) WHERE id=?')
    .bind(new Date().toISOString(), appVersion ?? null, id).run();
}

/**
 * Display name of a paired person. The roster view is the first source; a
 * sales head has no sales seat, so the register row (id = roster id) is the
 * fallback that keeps the board and pairing response from printing a raw id.
 */
export async function findAgentName(db: Db, telecallerId: string): Promise<string | null> {
  const agent: any = await db.prepare(
    `SELECT coalesce(
       (SELECT name FROM Telecaller WHERE id = ? LIMIT 1),
       (SELECT name FROM HumanResourcesMember WHERE id = ? AND coalesce(deleted, 0) = 0 LIMIT 1)
     ) AS agentName,
     (SELECT characterName FROM HumanResourcesMember WHERE id = ? AND coalesce(deleted, 0) = 0 LIMIT 1) AS hCharacterName,
     (SELECT useCharacterName FROM HumanResourcesMember WHERE id = ? AND coalesce(deleted, 0) = 0 LIMIT 1) AS hUseCharacterName,
     (SELECT displayNameMode FROM HumanResourcesMember WHERE id = ? AND coalesce(deleted, 0) = 0 LIMIT 1) AS hDisplayNameMode,
     (SELECT designation FROM HumanResourcesMember WHERE id = ? AND coalesce(deleted, 0) = 0 LIMIT 1) AS hDesignation,
     (SELECT name FROM HumanResourcesMember WHERE id = ? AND coalesce(deleted, 0) = 0 LIMIT 1) AS agentRegisterName`,
  ).bind(telecallerId, telecallerId, telecallerId, telecallerId, telecallerId, telecallerId, telecallerId).first().catch(() => null);
  if (!agent) {
    const legacy: any = await db.prepare(
      `SELECT coalesce(
         (SELECT name FROM Telecaller WHERE id = ? LIMIT 1),
         (SELECT name FROM HumanResourcesMember WHERE id = ? AND coalesce(deleted, 0) = 0 LIMIT 1)
       ) AS name`,
    ).bind(telecallerId, telecallerId).first().catch(() => null);
    return legacy?.name ? String(legacy.name) : null;
  }
  const display = agentDisplayName(agent);
  return display ? String(display) : null;
}

/**
 * Who may own a phone. A dialer agent is a roster seat (telecaller / team
 * lead) OR an active SALES HEAD employee — the sales head works their own
 * phone (report 2026-12-07) and owns no sales seat. Not every employee: an HR
 * or accounts login must never become a dialer target by id. The id space is
 * shared: mig 0177 re-pointed every history table at the employee id.
 */
export async function findActiveAgent(db: Db, telecallerId: string): Promise<{ id: string } | null> {
  const tc: any = await db.prepare('SELECT id, deleted FROM Telecaller WHERE id = ? LIMIT 1').bind(telecallerId).first();
  if (tc && !tc.deleted) return { id: String(tc.id) };
  const emp: any = await db.prepare(
    `SELECT id FROM HumanResourcesMember
      WHERE id = ? AND coalesce(deleted, 0) = 0 AND coalesce(active, 1) = 1
        AND lower(trim(coalesce(designation, ''))) LIKE '%sales head%' LIMIT 1`,
  ).bind(telecallerId).first().catch(() => null);
  return emp ? { id: String(emp.id) } : null;
}

/** Consent accept + audit row (best-effort callers swallow failures). */
export async function recordConsent(db: Db, args: { deviceId: string; telecallerId: string; appVersion: string | null }): Promise<void> {
  const now = new Date().toISOString();
  await db.prepare('UPDATE DeviceRegistration SET consentAt=? WHERE id=?').bind(now, args.deviceId).run();
  await db.prepare(
    'INSERT INTO AuditLog(id, action, entityType, entityId, metadata, createdAt) VALUES(?,?,?,?,?,?)',
  ).bind(
    crypto.randomUUID(), 'device.consent', 'DeviceRegistration', args.deviceId,
    JSON.stringify({ telecallerId: args.telecallerId, appVersion: args.appVersion }), now,
  ).run();
}

/**
 * The phone's call id is `<device>-c<local row id>`, and the local row id restarts
 * at 1 when the app is reinstalled or its data cleared (every 1.2.5 → 1.2.6+ phone
 * reinstalled for the signing-key change). A NEW call (new idempotency key) that
 * reuses an old id is stored as `<id>@<key hash>`: before this, its INSERT failed on
 * the primary key, the whole sync 500'd, and the phone's live state + every later
 * call sat behind that one row.
 */
export async function reusedIdAlias(phoneId: string, idempotencyKey: string): Promise<string> {
  return `${phoneId}@${(await sha256Hex(idempotencyKey)).slice(0, 10)}`;
}

/** A phone-addressed call (recording upload): the newest row for that phone id. */
export async function getPhoneCall(db: Db, phoneId: string): Promise<any | null> {
  return db.prepare(
    `SELECT * FROM DeviceCall WHERE id = ?1 OR substr(id, 1, length(?1) + 1) = ?1 || '@'
      ORDER BY receivedAt DESC LIMIT 1`,
  ).bind(phoneId).first();
}

export async function insertCalls(db: Db, calls: ParsedCall[], telecallerId: string): Promise<number> {
  if (calls.length === 0) return 0;
  const now = new Date().toISOString();
  const aliases = await Promise.all(calls.map((call) => reusedIdAlias(call.id, call.idempotencyKey)));
  const statements = calls.map((call, i) =>
    db.prepare(
      `INSERT INTO DeviceCall(
         id, deviceId, telecallerId, idempotencyKey, direction, numberE164, numberHash, contactName,
         attemptAt, ringStartAt, connectAt, endAt, status, callLogType, durationSec, ringSec, simSlot,
         day, recordingState, recordingBytes, recordingParts, audioSource, receivedAt, createdAt, updatedAt
       ) VALUES(CASE WHEN EXISTS(SELECT 1 FROM DeviceCall WHERE id = ? AND idempotencyKey <> ?) THEN ? ELSE ? END,
         ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(idempotencyKey) DO UPDATE SET
         status=excluded.status,
         connectAt=COALESCE(excluded.connectAt, DeviceCall.connectAt),
         endAt=COALESCE(excluded.endAt, DeviceCall.endAt),
         durationSec=MAX(DeviceCall.durationSec, excluded.durationSec),
         ringSec=MAX(DeviceCall.ringSec, excluded.ringSec),
         callLogType=COALESCE(excluded.callLogType, DeviceCall.callLogType),
         recordingState=CASE WHEN excluded.recordingState != 'none' THEN excluded.recordingState ELSE DeviceCall.recordingState END,
         recordingParts=MAX(DeviceCall.recordingParts, excluded.recordingParts),
         audioSource=CASE WHEN excluded.audioSource != '' THEN excluded.audioSource ELSE DeviceCall.audioSource END,
         updatedAt=excluded.updatedAt`,
    ).bind(
      call.id, call.idempotencyKey, aliases[i], call.id, call.deviceId, telecallerId, call.idempotencyKey, call.direction, call.numberE164, call.numberHash,
      call.contactName, call.attemptAt, call.ringStartAt, call.connectAt, call.endAt, call.status, call.callLogType,
      call.durationSec, call.ringSec, call.simSlot, call.day, call.recordingState, 0, call.recordingParts,
      call.audioSource, now, now, now,
    ),
  );
  const results = await db.batch(statements);
  return results.length;
}

export async function getCall(db: Db, id: string): Promise<any | null> {
  return db.prepare('SELECT * FROM DeviceCall WHERE id = ? LIMIT 1').bind(id).first();
}

export async function setRecording(db: Db, callId: string, args: {
  key?: string; bytes?: number; parts?: number; state: string;
}): Promise<void> {
  const now = new Date().toISOString();
  await db.prepare(
    `UPDATE DeviceCall SET recordingState=?, recordingKey=COALESCE(?, recordingKey),
       recordingBytes=MAX(recordingBytes, ?), recordingParts=MAX(recordingParts, ?),
       recordingMp3Error=CASE WHEN ? IS NOT NULL THEN '' ELSE recordingMp3Error END,
       recordingUploadedAt=?, updatedAt=? WHERE id=?`,
  ).bind(args.state, args.key ?? null, args.bytes ?? 0, args.parts ?? 0, args.key ?? null, now, now, callId).run();
}

export interface ListFilters {
  telecallerId?: string | null;
  agentId?: string | null;
  from?: string | null;
  to?: string | null;
  direction?: string | null;
  status?: string | null;
  q?: string | null;
  before?: string | null;
  /** Only calls whose audio reached storage. */
  recorded?: boolean;
  limit: number;
}

function whereFor(f: ListFilters): { sql: string; params: any[] } {
  const clauses = ['1 = 1'];
  const params: any[] = [];
  const agent = f.telecallerId || f.agentId;
  if (agent) { clauses.push('telecallerId = ?'); params.push(agent); }
  if (f.from) { clauses.push('day >= ?'); params.push(f.from); }
  if (f.to) { clauses.push('day <= ?'); params.push(f.to); }
  if (f.direction) { clauses.push('direction = ?'); params.push(f.direction.toUpperCase()); }
  if (f.status) {
    const list = f.status.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    if (list.length) { clauses.push(`status IN (${list.map(() => '?').join(',')})`); params.push(...list); }
  }
  if (f.q) {
    const needle = `%${f.q.trim()}%`;
    clauses.push('(numberE164 LIKE ? OR contactName LIKE ?)');
    params.push(needle, needle);
  }
  if (f.before) { clauses.push('attemptAt < ?'); params.push(f.before); }
  if (f.recorded) clauses.push("recordingKey IS NOT NULL AND recordingKey != ''");
  return { sql: clauses.join(' AND '), params };
}

function view(row: any) {
  return {
    id: row.id,
    telecallerId: row.telecallerId,
    agentName: row.agentName ?? row.agentRegisterName ?? '',
    deviceLabel: row.deviceLabel ?? '',
    direction: row.direction,
    number: row.numberE164,
    contactName: row.contactName,
    attemptAt: row.attemptAt,
    connectAt: row.connectAt,
    endAt: row.endAt,
    status: row.status,
    callLogType: row.callLogType,
    durationSec: row.durationSec,
    ringSec: row.ringSec,
    day: row.day,
    audioSource: row.audioSource,
    recordingState: row.recordingState,
    recordingBytes: row.recordingBytes,
    hasRecording: !!row.recordingKey,
    // Auto-dialer columns (mig 0147); empty for plain call-log rows.
    disposition: row.disposition ?? '',
    remarks: row.remarks ?? '',
    manual: !!row.manual,
  };
}

export async function listCalls(db: Db, f: ListFilters): Promise<any[]> {
  const where = whereFor(f);
  const res: any = await db.prepare(
    `SELECT c.*, t.name AS agentName, ${HR_DISPLAY_COLS}, d.label AS deviceLabel
       FROM DeviceCall c
       LEFT JOIN Telecaller t ON t.id = c.telecallerId
       LEFT JOIN HumanResourcesMember h ON h.id = c.telecallerId AND coalesce(h.deleted, 0) = 0
       LEFT JOIN DeviceRegistration d ON d.deviceId = c.deviceId
      WHERE ${where.sql}
      ORDER BY c.attemptAt DESC
      LIMIT ?`,
  ).bind(...where.params, Math.max(1, Math.min(f.limit, 500))).all().catch(() => null);
  const rows = res
    ? ((res as any)?.results ?? [])
    : await db.prepare(
      `SELECT c.*, t.name AS agentName, h.name AS agentRegisterName, d.label AS deviceLabel
         FROM DeviceCall c
         LEFT JOIN Telecaller t ON t.id = c.telecallerId
         LEFT JOIN HumanResourcesMember h ON h.id = c.telecallerId AND coalesce(h.deleted, 0) = 0
         LEFT JOIN DeviceRegistration d ON d.deviceId = c.deviceId
        WHERE ${where.sql}
        ORDER BY c.attemptAt DESC
        LIMIT ?`,
    ).bind(...where.params, Math.max(1, Math.min(f.limit, 500))).all().then((r: any) => r?.results ?? []);
  return (rows as any[]).map((row: any) => view({ ...row, agentName: agentDisplayName(row) }));
}

export async function summary(db: Db, f: ListFilters): Promise<Record<string, number>> {
  const where = whereFor(f);
  const row: any = await db.prepare(
    `SELECT COUNT(*) AS attempts,
            SUM(CASE WHEN status='CONNECTED' THEN 1 ELSE 0 END) AS connected,
            SUM(CASE WHEN status='MISSED' THEN 1 ELSE 0 END) AS missed,
            SUM(CASE WHEN status='REJECTED' THEN 1 ELSE 0 END) AS rejected,
            SUM(CASE WHEN status='BLOCKED' THEN 1 ELSE 0 END) AS blocked,
            SUM(CASE WHEN status='FAILED' THEN 1 ELSE 0 END) AS failed,
            SUM(durationSec) AS talkSec
       FROM DeviceCall c WHERE ${where.sql}`,
  ).bind(...where.params).first();
  const repeat: any = await db.prepare(
    `SELECT COUNT(*) AS repeated FROM (
       SELECT numberE164 FROM DeviceCall c WHERE ${where.sql} AND numberE164 != ''
       GROUP BY numberE164 HAVING COUNT(*) > 1)`,
  ).bind(...where.params).first();
  const attempts = Number(row?.attempts ?? 0);
  return {
    attempts,
    connected: Number(row?.connected ?? 0),
    missed: Number(row?.missed ?? 0),
    rejected: Number(row?.rejected ?? 0),
    blocked: Number(row?.blocked ?? 0),
    failed: Number(row?.failed ?? 0),
    talkSec: Number(row?.talkSec ?? 0),
    connectRate: attempts ? Math.round((Number(row?.connected ?? 0) / attempts) * 1000) / 10 : 0,
    repeatedNumbers: Number(repeat?.repeated ?? 0),
  };
}

export async function expireRecordings(db: Db): Promise<number> {
  const { meta } = await db.prepare(
    `UPDATE DeviceCall SET recordingState='expired', recordingKey='', updatedAt=?
      WHERE recordingState='uploaded' AND recordingUploadedAt IS NOT NULL
        AND recordingUploadedAt < datetime('now','-90 days')`,
  ).bind(new Date().toISOString()).run();
  return (meta as any)?.changes ?? 0;
}
