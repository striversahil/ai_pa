// ─────────────────────────────────────────────────────────────────────────────
// routes/human-resources.ts — Human Resources automation API.
// Worker-only: Express is frozen (no parallel mirror for new endpoints).
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { notifyLive, LiveEvent, type Bindings } from '../context';
import {
  createExpense, createFundTxn, createTask, deleteExpense, deleteFundTxn, deleteTask,
  resolveSelfHumanResourcesMember, updateExpense, updateFundTxn, updateTask,
} from '../../automations/human-resources/service';
import {
  applySalaryPlan, createEmployee, deleteEmployee, getEmployee, listEmployees,
  reapplySalaryPlan, saveSalaryComponents, updateEmployee,
} from '../../automations/human-resources/employees';
import {
  createTemplate, deleteTemplate, getTemplate, listTemplates, previewSalary,
  setDefaultTemplate, updateTemplate,
} from '../../automations/human-resources/templates';
import { attendanceSummary, listAttendance, saveAttendance } from '../../automations/human-resources/attendance';
import { attendanceRangeSummary } from '../../automations/human-resources/attendance-summary';
import { listLeaveTypes } from '../../automations/human-resources/leave-types';
import { attendanceEvent, emitAttendanceEventSafe } from '../../automations/human-resources/attendance-queue';
import { createShift, deleteShift, listShifts, updateShift } from '../../automations/human-resources/shifts';
import { createLeave, deleteLeave, listLeaves, updateLeave } from '../../automations/human-resources/leaves';
import {
  decideLeaveRequest, listLeaveRequests,
} from '../../automations/human-resources/leave-requests';
import { createHoliday, deleteHoliday, listHolidays, updateHoliday } from '../../automations/human-resources/holidays';
import {
  getPolicyPdfRow, policyPayload, previewLeaveRequestAllowance, removePolicyPdf, savePolicy, savePolicyPdf,
} from '../../automations/human-resources/policy';
import { generatePayroll, listPayroll, PAYROLL_ACTIVE, setSlipStatus, updateSlipLines } from '../../automations/human-resources/payroll';
import { isPdfUpload, MAX_HIRING_DOC_BYTES } from '../../automations/human-resources/hiring-positions-parse';
import {
  createInventoryItem, deleteInventoryItem, deleteInventoryTransaction,
  getInventorySnapshot, listInventoryItems, listInventoryTransactions,
  recordInventoryTransaction, updateInventoryItem,
} from '../../automations/human-resources/inventory';
import {
  createHiringPosition, deleteHiringPosition, deletePositionDoc, getPositionDoc,
  importHiringPositions, listHiringPositions, saveHiringDoc, updateHiringPosition,
} from '../../automations/human-resources/hiring-positions';
import { readBody } from '../http';
import { access, actorLabel, errorResponse } from './hr-route-shared';

function payrollInactive(c: any) {
  return c.json({ error: 'Payroll is inactive', code: 'PAYROLL_INACTIVE' }, 409);
}

export function registerHumanResourcesRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── Employee master (HR/root full access) ────────────────────────────────
  app.get('/api/human-resources/members', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json({ members: await listEmployees(c.req.query('deleted') === '1') });
    } catch (e) { return errorResponse(c, e); }
  });

  app.get('/api/human-resources/members/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json(await getEmployee(c.req.param('id') ?? ''));
    } catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/members', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const row = await createEmployee(body || {});
      notifyLive(c, { type: LiveEvent.HumanResources, accessChanged: true });
      return c.json(row, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.patch('/api/human-resources/members/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const row = await updateEmployee(c.req.param('id') ?? '', body || {});
      notifyLive(c, { type: LiveEvent.HumanResources, accessChanged: true });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete('/api/human-resources/members/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      await deleteEmployee(c.req.param('id') ?? '');
      notifyLive(c, { type: LiveEvent.HumanResources, accessChanged: true });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  app.put('/api/human-resources/members/:id/salary-components', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!PAYROLL_ACTIVE) return payrollInactive(c);
    const body = await readBody(c);
    try {
      const row = await saveSalaryComponents(c.req.param('id') ?? '', body?.salaryComponents);
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.put('/api/human-resources/members/:id/salary-plan', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!PAYROLL_ACTIVE) return payrollInactive(c);
    const body = await readBody(c);
    try {
      const row = await applySalaryPlan(c.req.param('id') ?? '', body || {});
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/members/:id/salary-plan/reapply', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!PAYROLL_ACTIVE) return payrollInactive(c);
    try {
      const row = await reapplySalaryPlan(c.req.param('id') ?? '');
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Salary templates + formula preview ──────────────────────────────────
  app.get('/api/human-resources/salary-templates', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!PAYROLL_ACTIVE) return payrollInactive(c);
    try { return c.json({ templates: await listTemplates() }); }
    catch (e) { return errorResponse(c, e); }
  });

  app.get('/api/human-resources/salary-templates/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!PAYROLL_ACTIVE) return payrollInactive(c);
    try { return c.json(await getTemplate(c.req.param('id') ?? '')); }
    catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/salary-templates', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!PAYROLL_ACTIVE) return payrollInactive(c);
    const body = await readBody(c);
    try {
      const row = await createTemplate(body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/salary-templates/preview', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!PAYROLL_ACTIVE) return payrollInactive(c);
    const body = await readBody(c);
    try { return c.json(await previewSalary(body || {})); }
    catch (e) { return errorResponse(c, e); }
  });

  app.patch('/api/human-resources/salary-templates/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!PAYROLL_ACTIVE) return payrollInactive(c);
    const body = await readBody(c);
    try {
      const row = await updateTemplate(c.req.param('id') ?? '', body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/salary-templates/:id/default', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!PAYROLL_ACTIVE) return payrollInactive(c);
    try {
      const row = await setDefaultTemplate(c.req.param('id') ?? '', actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete('/api/human-resources/salary-templates/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!PAYROLL_ACTIVE) return payrollInactive(c);
    try {
      await deleteTemplate(c.req.param('id') ?? '', actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Attendance ──────────────────────────────────────────────────────────
  app.get('/api/human-resources/attendance', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      const date = String(c.req.query('date') ?? '').slice(0, 10);
      return c.json(await listAttendance(date));
    } catch (e) { return errorResponse(c, e); }
  });

  app.get('/api/human-resources/attendance/summary', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      const from = c.req.query('from');
      const to = c.req.query('to');
      if (from || to) {
        return c.json(await attendanceRangeSummary({ from, to }));
      }
      const month = String(c.req.query('month') ?? '');
      return c.json({ rows: await attendanceSummary(month) });
    } catch (e) { return errorResponse(c, e); }
  });

  app.put('/api/human-resources/attendance', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const out = await saveAttendance(body?.rows, actorLabel(a.me));
      // HR typing a time is an attendance event too: the crm queue records the
      // edit beside the device punches, so an audit can tell them apart.
      emitAttendanceEventSafe(c, c.env, attendanceEvent('attendance.hr-edit', {
        actor: actorLabel(a.me),
        saved: out?.saved ?? 0,
        date: String((body?.rows?.[0] as any)?.date ?? '').slice(0, 10),
        memberIds: Array.isArray(body?.rows) ? [...new Set(body.rows.map((r: any) => String(r?.memberId ?? '')))] : [],
      }));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(out);
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Shifts (the expected check-in / check-out window) ──────────────────
  app.get('/api/human-resources/shifts', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json({ shifts: await listShifts() });
    } catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/shifts', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const row = await createShift(body || {});
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.patch('/api/human-resources/shifts/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const row = await updateShift(c.req.param('id') ?? '', body || {});
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete('/api/human-resources/shifts/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      await deleteShift(c.req.param('id') ?? '');
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Leave + holiday calendar ────────────────────────────────────────────
  app.get('/api/human-resources/leaves', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      const [leaves, leaveTypes] = await Promise.all([
        listLeaves({
          month: c.req.query('month'), memberId: c.req.query('memberId'), status: c.req.query('status'),
        }),
        listLeaveTypes(),
      ]);
      return c.json({ leaves, leaveTypes });
    } catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/leaves', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const row = await createLeave(body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.patch('/api/human-resources/leaves/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const row = await updateLeave(c.req.param('id') ?? '', body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete('/api/human-resources/leaves/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      await deleteLeave(c.req.param('id') ?? '', actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Employee leave applications: queue + approve/reject ─────────────────
  // Month-free on purpose: a pending request must never hide because HR is
  // looking at another month. Employees apply from /leave (routes/my-leave.ts).
  app.get('/api/human-resources/leave-requests', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json({ requests: await listLeaveRequests(c.req.query('status')) });
    } catch (e) { return errorResponse(c, e); }
  });

  app.get('/api/human-resources/leave-requests/:id/allowance', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json(await previewLeaveRequestAllowance(c.req.param('id') ?? ''));
    } catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/leave-requests/:id/decide', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const self = await resolveSelfHumanResourcesMember(null, a.me as any).catch(() => null);
      const row = await decideLeaveRequest({
        id: c.req.param('id') ?? '',
        action: body?.action,
        note: body?.note,
        actor: actorLabel(a.me),
        approverMemberId: self?.selfId ?? null,
        isRoot: !!(a.me as any)?.isRoot,
      });
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.get('/api/human-resources/holidays', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json({ holidays: await listHolidays(c.req.query('year')) });
    } catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/holidays', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const row = await createHoliday(body || {});
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.patch('/api/human-resources/holidays/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const row = await updateHoliday(c.req.param('id') ?? '', body || {});
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete('/api/human-resources/holidays/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      await deleteHoliday(c.req.param('id') ?? '');
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Leave & attendance policy (migration 0188) ──────────────────────────
  app.get('/api/human-resources/policy', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json(await policyPayload());
    } catch (e) { return errorResponse(c, e); }
  });

  app.put('/api/human-resources/policy', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'only HR can change the policy' }, 403);
    const body = await readBody(c);
    try {
      const payload = await savePolicy(body?.policy ?? body ?? {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(payload);
    } catch (e) { return errorResponse(c, e); }
  });

  // Policy PDF copy (mig 0265): one PDF in CHAT_FILES KV, HR-only writes,
  // session-gated inline viewing.
  app.post('/api/human-resources/policy/pdf', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'only HR can change the policy' }, 403);
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      return c.json({ error: 'Expected multipart/form-data' }, 400);
    }
    const file = form.get('file');
    if (!(file instanceof File)) return c.json({ error: 'file field required' }, 400);
    if (!isPdfUpload(file.name, file.type)) return c.json({ error: 'Only PDF files are accepted' }, 400);
    if (file.size > MAX_HIRING_DOC_BYTES) return c.json({ error: 'File too large (max 20MB)' }, 413);
    if (file.size <= 0) return c.json({ error: 'Empty file' }, 400);
    const key = `hrdocs/policy/${crypto.randomUUID()}.pdf`;
    try {
      await c.env.CHAT_FILES.put(key, await file.arrayBuffer(), {
        metadata: { name: file.name, type: 'application/pdf' },
      });
    } catch {
      return c.json({ error: 'Could not store the PDF — please retry' }, 502);
    }
    try {
      const out = await savePolicyPdf({
        fileName: file.name.slice(0, 200),
        size: file.size,
        kvKey: key,
        uploadedBy: actorLabel(a.me),
      });
      if (out.oldKvKey && out.oldKvKey !== key) {
        try { await c.env.CHAT_FILES.delete(out.oldKvKey); } catch { /* stale bytes best-effort */ }
      }
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true, pdf: out.pdf });
    } catch (e) {
      try { await c.env.CHAT_FILES.delete(key); } catch { /* orphan bytes best-effort */ }
      return errorResponse(c, e);
    }
  });

  app.delete('/api/human-resources/policy/pdf', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'only HR can change the policy' }, 403);
    try {
      const { oldKvKey } = await removePolicyPdf();
      if (oldKvKey && c.env.CHAT_FILES) {
        try { await c.env.CHAT_FILES.delete(oldKvKey); } catch { /* best-effort */ }
      }
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  app.get('/api/human-resources/policy/pdf/file', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    const row = await getPolicyPdfRow().catch(() => null);
    if (!row?.kvKey) return c.json({ error: 'Policy PDF not found' }, 404);
    const obj = await c.env.CHAT_FILES.getWithMetadata(String(row.kvKey), 'arrayBuffer');
    if (obj.value === null) return c.json({ error: 'Policy PDF file is missing' }, 404);
    const headers = new Headers();
    headers.set('Content-Type', 'application/pdf');
    const safeName = String(row.fileName || 'policy.pdf')
      .replace(/[^\x20-\x7E]/g, '_')
      .replace(/["\\]/g, '') || 'policy.pdf';
    headers.set('Content-Disposition', `inline; filename="${safeName}"`);
    headers.set('Cache-Control', 'private, max-age=300');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(obj.value, { headers });
  });

  // ── Payroll ─────────────────────────────────────────────────────────────
  app.get('/api/human-resources/payroll', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!PAYROLL_ACTIVE) return payrollInactive(c);
    try {
      return c.json(await listPayroll(c.req.query('month')));
    } catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/payroll/generate', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!PAYROLL_ACTIVE) return payrollInactive(c);
    const body = await readBody(c);
    try {
      const out = await generatePayroll(body?.month, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(out);
    } catch (e) { return errorResponse(c, e); }
  });

  app.patch('/api/human-resources/payroll/slips/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!PAYROLL_ACTIVE) return payrollInactive(c);
    const body = await readBody(c);
    try {
      const id = c.req.param('id') ?? '';
      const row = body?.action
        ? await setSlipStatus(id, String(body.action), actorLabel(a.me))
        : await updateSlipLines(id, body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Delegated tasks ─────────────────────────────────────────────────────
  app.post('/api/human-resources/tasks', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'Only HR/root users can create or assign HR tasks' }, 403);
    const body = await readBody(c);
    try {
      const row = await createTask(body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.patch('/api/human-resources/tasks/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const self = a.canManage
        ? null
        : await resolveSelfHumanResourcesMember(null, a.me as any).catch(() => null);
      const row = await updateTask(
        c.req.param('id') ?? '', body || {}, actorLabel(a.me),
        { canManage: a.canManage, selfId: self?.selfId ?? null },
      );
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete('/api/human-resources/tasks/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'Only HR/root users can delete HR tasks' }, 403);
    try {
      await deleteTask(c.req.param('id') ?? '', actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });


  // ── Inventory / daily-item stock ────────────────────────────────────────
  app.get('/api/human-resources/inventory/items', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const includeDeleted = c.req.query('deleted') === '1';
    if (includeDeleted && !a.canManage) return c.json({ error: 'Only HR/root users can view removed inventory items' }, 403);
    try {
      return c.json({ items: await listInventoryItems(includeDeleted) });
    } catch (e) { return errorResponse(c, e); }
  });

  app.get('/api/human-resources/inventory/snapshot', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json(await getInventorySnapshot(c.req.query('month') ?? undefined));
    } catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/inventory/items', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'Only HR/root users can add inventory items' }, 403);
    const body = await readBody(c);
    try {
      const row = await createInventoryItem(body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.patch('/api/human-resources/inventory/items/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'Only HR/root users can edit inventory items' }, 403);
    const body = await readBody(c);
    try {
      const row = await updateInventoryItem(c.req.param('id') ?? '', body || {});
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete('/api/human-resources/inventory/items/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'Only HR/root users can remove inventory items' }, 403);
    try {
      await deleteInventoryItem(c.req.param('id') ?? '');
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  app.get('/api/human-resources/inventory/items/:id/transactions', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json({ transactions: await listInventoryTransactions(c.req.param('id') ?? '', c.req.query('month')) });
    } catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/inventory/transactions', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const out = await recordInventoryTransaction(body || {}, actorLabel(a.me), { canManage: a.canManage });
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(out, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete('/api/human-resources/inventory/transactions/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'Only HR/root users can delete stock movements' }, 403);
    try {
      await deleteInventoryTransaction(c.req.param('id') ?? '');
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Expense ledger ──────────────────────────────────────────────────────
  app.post('/api/human-resources/expenses', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const row = await createExpense(body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.patch('/api/human-resources/expenses/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const row = await updateExpense(
        c.req.param('id') ?? '', body || {}, actorLabel(a.me), { canManage: a.canManage },
      );
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete('/api/human-resources/expenses/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      await deleteExpense(c.req.param('id') ?? '', actorLabel(a.me), { canManage: a.canManage });
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Office fund ledger (funding HR receives; balance = top-ups − office spend)
  app.post('/api/human-resources/fund-topups', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const row = await createFundTxn(body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.patch('/api/human-resources/fund-topups/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    const body = await readBody(c);
    try {
      const row = await updateFundTxn(
        c.req.param('id') ?? '', body || {}, actorLabel(a.me), { canManage: a.canManage },
      );
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete('/api/human-resources/fund-topups/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      await deleteFundTxn(c.req.param('id') ?? '', actorLabel(a.me), { canManage: a.canManage });
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Hiring kit: one editable markdown JD / SOP / questionnaire per role ──
  // D1 holds the markdown; legacy PDF rows stay readable until the backfill
  // converts and deletes them. Read/upload/delete/save are all HR/root-only
  // (same `access()` gate as the rest of the HR dashboard).
  app.get('/api/human-resources/hiring-positions', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    try {
      return c.json({ positions: await listHiringPositions(), canManage: a.canManage });
    } catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/hiring-positions', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'Only HR/root users can add positions' }, 403);
    const body = await readBody(c);
    try {
      const row = await createHiringPosition(body || {}, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row, 201);
    } catch (e) { return errorResponse(c, e); }
  });

  app.post('/api/human-resources/hiring-positions/import', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'Only HR/root users can add positions' }, 403);
    const body = await readBody(c);
    try {
      const out = await importHiringPositions(body?.names, actorLabel(a.me));
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(out);
    } catch (e) { return errorResponse(c, e); }
  });

  app.patch('/api/human-resources/hiring-positions/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'Only HR/root users can edit positions' }, 403);
    const body = await readBody(c);
    try {
      const row = await updateHiringPosition(c.req.param('id') ?? '', body || {});
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json(row);
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete('/api/human-resources/hiring-positions/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'Only HR/root users can remove positions' }, 403);
    try {
      const { kvKeys } = await deleteHiringPosition(c.req.param('id') ?? '');
      if (c.env.CHAT_FILES) {
        for (const key of kvKeys) {
          try { await c.env.CHAT_FILES.delete(key); } catch { /* bytes best-effort */ }
        }
      }
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // Save the editable markdown document for one kind (empty clears it).
  app.put('/api/human-resources/hiring-positions/:id/docs/:kind', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'Only HR/root users can edit hiring documents' }, 403);
    const body = await readBody(c);
    try {
      const doc = await saveHiringDoc(
        c.req.param('id') ?? '',
        c.req.param('kind') ?? '',
        body?.content,
        actorLabel(a.me),
      );
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true, doc });
    } catch (e) { return errorResponse(c, e); }
  });

  // Legacy PDF upload is retired: documents are markdown now. The route stays
  // as a 410 so old clients fail loudly instead of silently dropping files.
  app.post('/api/human-resources/hiring-positions/:id/docs', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    return c.json({ error: 'PDF uploads are retired — edit the markdown document instead' }, 410);
  });

  app.delete('/api/human-resources/position-docs/:id', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!a.canManage) return c.json({ error: 'Only HR/root users can remove hiring documents' }, 403);
    try {
      const { kvKey } = await deletePositionDoc(c.req.param('id') ?? '');
      if (kvKey && c.env.CHAT_FILES) {
        try { await c.env.CHAT_FILES.delete(kvKey); } catch { /* best-effort */ }
      }
      notifyLive(c, { type: LiveEvent.HumanResources });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // Serve the PDF inline (never exposes the raw KV key). Session-gated, so the
  // dashboard's iframe viewer works while direct links stay private.
  app.get('/api/human-resources/position-docs/:id/file', async (c) => {
    const a = await access(c);
    if (a.error) return a.error;
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    const row = await getPositionDoc(c.req.param('id') ?? '').catch(() => null);
    if (!row?.kvKey) return c.json({ error: 'Document not found' }, 404);
    const obj = await c.env.CHAT_FILES.getWithMetadata(String(row.kvKey), 'arrayBuffer');
    if (obj.value === null) return c.json({ error: 'Document file is missing' }, 404);
    const headers = new Headers();
    headers.set('Content-Type', 'application/pdf');
    // Header values must be byte-safe: strip non-ASCII/quote characters so a
    // unicode filename can never throw while serving the PDF.
    const safeName = String(row.fileName || 'document.pdf')
      .replace(/[^\x20-\x7E]/g, '_')
      .replace(/["\\]/g, '') || 'document.pdf';
    headers.set('Content-Disposition', `inline; filename="${safeName}"`);
    headers.set('Cache-Control', 'private, max-age=300');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(obj.value, { headers });
  });
}
