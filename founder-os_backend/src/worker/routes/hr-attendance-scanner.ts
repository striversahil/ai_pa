// routes/hr-attendance-scanner.ts — HR side of the attendance scanner.
//
// Office location + QR, single-use pairing codes and the paired phones. These
// live INSIDE HR → Attendance, so the standalone attendance app is retired:
// the employee's phone is the same Pages app in device mode.
import { access, actorLabel, errorResponse } from './hr-route-shared';
import { readBody } from '../http';
import { notifyLive, LiveEvent } from '../context';
import {
  cancelPairingCode, createPairingCode, getAttendanceSite, getOfficeQr, listAttendanceDevices,
  listPendingPairingCodes, listPunches, revokeAttendanceDevice, rotateOfficeQr, saveAttendanceSite,
} from '../../automations/human-resources/attendance-devices';
import { emitAttendanceEventSafe, attendanceEvent } from '../../automations/human-resources/attendance-queue';

export function registerHrAttendanceScannerRoutes(app: any) {
  // ── Office location + QR ────────────────────────────────────────────────
  app.get('/api/human-resources/attendance/site', async (c: any) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      const [site, qr] = await Promise.all([getAttendanceSite(), getOfficeQr(actorLabel(a.me))]);
      return c.json({ site, qr: qr.qr });
    } catch (e) { return errorResponse(c, e); }
  });

  app.put('/api/human-resources/attendance/site', async (c: any) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const site = await saveAttendanceSite(body, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ site });
    } catch (e) { return errorResponse(c, e); }
  });

  // Rotate: the printed code stops working and a fresh one starts.
  app.post('/api/human-resources/attendance/qr', async (c: any) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      const out = await rotateOfficeQr(actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ site: out.site, qr: out.qr });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Pairing codes ───────────────────────────────────────────────────────
  app.get('/api/human-resources/attendance/pairing-codes', async (c: any) => {
    const a = await access(c);
    if (a.error) return a.error;
    try { return c.json({ codes: await listPendingPairingCodes() }); } catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/attendance/pairing-codes', async (c: any) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const out = await createPairingCode(String(body?.memberId ?? ''), actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(out);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete('/api/human-resources/attendance/pairing-codes/:id', async (c: any) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      const out = await cancelPairingCode(String(c.req.param('id')));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(out);
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Paired phones ───────────────────────────────────────────────────────
  app.get('/api/human-resources/attendance/devices', async (c: any) => {
    const a = await access(c);
    if (a.error) return a.error;
    try { return c.json({ devices: await listAttendanceDevices() }); } catch (e) { return errorResponse(c, e); }
  });

  app.delete('/api/human-resources/attendance/devices/:id', async (c: any) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      const out = await revokeAttendanceDevice(String(c.req.param('id')), actorLabel(a.me), 'hr');
      emitAttendanceEventSafe(c, c.env, attendanceEvent('attendance.device.revoked', { ...out.event, actor: actorLabel(a.me) }));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Punch evidence ──────────────────────────────────────────────────────
  app.get('/api/human-resources/attendance/punches', async (c: any) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      const from = String(c.req.query('from') ?? '').slice(0, 10);
      const to = String(c.req.query('to') ?? from).slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
        return c.json({ error: 'from/to must be YYYY-MM-DD' }, 400);
      }
      return c.json({ punches: await listPunches(from, to, c.req.query('memberId') || null) });
    } catch (e) { return errorResponse(c, e); }
  });
}