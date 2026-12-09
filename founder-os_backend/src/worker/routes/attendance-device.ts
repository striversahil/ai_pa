// routes/attendance-device.ts — the employee phone's side of the scanner.
//
// No dashboard login: the phone holds a device token (Bearer) it got by
// redeeming an HR pairing code. Both paths are AUTH_EXEMPT and scoped by that
// token — exactly the dialer's pairing model, inside the same Pages app.
import { readBody } from '../http';
import { notifyLive, LiveEvent } from '../context';
import { HrError } from '../../automations/human-resources/errors';
import {
  authenticateAttendanceDevice, attendanceDeviceToday, redeemPairingCode, recordPunch,
} from '../../automations/human-resources/attendance-punch-service';
import { revokeAttendanceDevice } from '../../automations/human-resources/attendance-devices';
import { emitAttendanceEventSafe, attendanceEvent } from '../../automations/human-resources/attendance-queue';

const PUNCH_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;

function fail(c: any, e: unknown) {
  if (e instanceof HrError) {
    const code = (e as any).code ?? null;
    return c.json({ error: e.message, code }, 400);
  }
  return c.json({ error: 'Request failed' }, 500);
}

function unauthorized(c: any) {
  return c.json({ error: 'Pair this device again to continue.', code: 'device_unauthorized' }, 401);
}

export function registerAttendanceDeviceRoutes(app: any) {
  /** Redeem a 6-digit HR code → device token (stored on the phone). */
  app.post('/api/attendance/pair', async (c: any) => {
    const body = await readBody(c);
    try {
      const out = await redeemPairingCode(body?.code, { label: body?.label, platform: body?.platform });
      emitAttendanceEventSafe(c, c.env, attendanceEvent('attendance.device.paired', {
        member: out.member, device: out.device, by: 'employee',
      }));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(out);
    } catch (e) { return fail(c, e); }
  });

  /** Is this device still paired? Cheap check on app open. */
  app.get('/api/attendance/me', async (c: any) => {
    const auth = await authenticateAttendanceDevice(c);
    if (!auth) return unauthorized(c);
    try { return c.json(await attendanceDeviceToday(auth)); } catch (e) { return fail(c, e); }
  });

  /** Punch. Requires the office QR payload AND a fresh in-geofence GPS fix. */
  app.post('/api/attendance/punch', async (c: any) => {
    const auth = await authenticateAttendanceDevice(c);
    if (!auth) return unauthorized(c);
    const body = await readBody(c);
    const punchId = String(body?.punchId ?? '');
    const kind = String(body?.kind ?? '');
    if (!PUNCH_ID_RE.test(punchId)) return c.json({ error: 'punchId is invalid', code: 'bad_punch_id' }, 400);
    if (kind !== 'in' && kind !== 'out') return c.json({ error: 'kind must be in or out', code: 'bad_kind' }, 400);
    try {
      const out = await recordPunch(auth, {
        punchId, kind, qr: body?.qr, latitude: body?.latitude, longitude: body?.longitude,
        accuracyM: body?.accuracyM, capturedAt: String(body?.capturedAt ?? ''),
      }, String(auth.member?.name ?? auth.device?.memberId ?? 'device'));
      if (!out.replay && out.event) {
        emitAttendanceEventSafe(c, c.env, attendanceEvent('attendance.punch', { ...out.event, day: out.day }));
      }
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(out);
    } catch (e) { return fail(c, e); }
  });

  /** Unpair this phone (frees the slot; HR sees it revoked). */
  app.post('/api/attendance/unpair', async (c: any) => {
    const auth = await authenticateAttendanceDevice(c);
    if (!auth) return unauthorized(c);
    try {
      const out = await revokeAttendanceDevice(String(auth.device.id), String(auth.member?.name ?? ''), 'employee');
      emitAttendanceEventSafe(c, c.env, attendanceEvent('attendance.device.revoked', out.event));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return fail(c, e); }
  });

}
