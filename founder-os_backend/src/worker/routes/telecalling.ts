// ─────────────────────────────────────────────────────────────────────────────
// routes/telecalling.ts — roster (tlLevel/region), region set, history
// reset, call tags, next steps.
//
// Region model (extract, Phase-R): the roster carries each staff member's
// hierarchy level + region; region fixes and roster writes are sales-head
// writes. The old assignment overrides, bulk moves, effort
// shields, absentee cover and penalty toggles are retired — estimates are
// owned by regions, never individuals.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { deps, adminGuard, notifyLive, LiveEvent, authStore, isApproved, type Bindings } from '../context';
import { ScopeKeys } from '../../modules/auth/types';
import {
  setEstimateCallTag,
  invalidateRiskCache,
  deleteCloseHistory,
  isValidRegion,
  listSalesHolidays,
  markSalesHoliday,
  unmarkSalesHoliday,
} from '../../automations/telecalling/service';
import {
  loadClientQueue,
  setManualSegment,
  setTypeRule,
} from '../../automations/telecalling/client-segments';
import { loadSegmentOverrides, setEstimateSegment } from '../../modules/estimates/segment-override';
import { linkEstimateToCustomer, EstimateRegionError } from '../../modules/estimates/client-region';
import { syncEstimateLinkRegion } from '../../modules/sales-regions/region-sync';
import { getEstimateSegments } from '../../modules/estimates/segments';
import { requireViewer } from '../viewer';
import { listActiveTelecallers } from '../../modules/telecalling/self-roster';
import { readBody } from '../http';
import { displayNameForEmail } from '../../shared/employee-name';
import { loadEmployeeNameIndex } from '../../shared/employee-name-store';
import { requireSalesManager } from './sales-access';

/** Roster-mapping gate (founder decision 2026-11-12: HR owns employment
 *  mapping). Sales-head keeps its existing power; HR holders gain the
 *  same Map/Link power so the register can become the single writer. */
async function requireRosterManager(c: any): Promise<boolean> {
  if (await requireSalesManager(c)) return true;
  const me: any = await requireViewer(c).catch(() => null);
  if (!me) return false;
  if (!isApproved(me)) return false;
  const scopes: string[] = me.scopes ?? [];
  return scopes.includes(ScopeKeys.HumanResources) || !!me.isAdmin;
}


export function registerTelecallingRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── Telecaller roster READ (staff ↔ hierarchy ↔ region) ───────────────────────
  // Root + sales-head + HR. Writes moved to the Organization chart
  // (worker/routes/org.ts — PUT /api/org/people/:id); this module keeps the
  // read for the leaderboard, Export section and field-staff picker.
  app.get('/api/telecallers', async (c) => {
    const denied = await adminGuard(c);
    if (denied && !(await requireRosterManager(c))) return denied;
    const { prisma } = deps();
    const showDeleted = c.req.query('deleted') === '1';
    const [tcs, employees] = await Promise.all([
      prisma.telecaller.findMany({
        where: { deleted: showDeleted },
        orderBy: { order: 'asc' },
      }),
      loadEmployeeNameIndex(),
    ]);
    // Signed-up users by email — lets you see which roster agent is a real
    // platform user (for incentive/payout mapping).
    let usersByEmail = new Map<string, { id: string; email: string; name: string; isRoot: boolean }>();
    let usersByName = new Map<string, { id: string; email: string; name: string; isRoot: boolean }>();
    try {
      const users = await authStore(c).listUsers();
      for (const u of users as any[]) {
        const rec = { id: u.id, email: u.email, name: u.name, isRoot: !!u.isRoot };
        if (u.email) usersByEmail.set(String(u.email).toLowerCase(), rec);
        if (u.name) usersByName.set(String(u.name).toLowerCase().replace(/\s+/g, ''), rec);
      }
    } catch { /* user table unavailable — linkedUser stays null */ }

    // Resolve the signed-up user for a roster entry: exact email first, then a
    // loose NAME match ("muskan" → "Muskan", "samar" → "Samarjeet"). Some
    // agents signed up with an email different from their roster email, so the
    // name fallback keeps the "Signed-up platform user" badge accurate.
    const resolveLinkedUser = (t: any): { id: string; email: string; name: string; isRoot: boolean } | null => {
      if (t.email) {
        const byEmail = usersByEmail.get(String(t.email).toLowerCase().trim());
        if (byEmail) return byEmail;
      }
      if (t.name) {
        const norm = String(t.name).toLowerCase().replace(/\s+/g, '');
        const exact = usersByName.get(norm);
        if (exact) return exact;
        // prefix: roster name prefixes a signed-up name ("samar" → "Samarjeet")
        for (const [uname, u] of usersByName) {
          if (uname.startsWith(norm) && norm.length >= 3) return u;
        }
        // short form: signed-up name prefixes the roster name
        for (const [uname, u] of usersByName) {
          if (norm.startsWith(uname) && uname.length >= 3) return u;
        }
      }
      return null;
    };

    const withCounts = await Promise.all(
      tcs.map(async (t: any) => {
        const [totalAssigned, activeAssigned] = await Promise.all([
          prisma.estimateAssignment.count({ where: { telecallerId: t.id } }),
          prisma.estimateAssignment.count({ where: { telecallerId: t.id, status: 'assigned' } }),
        ]);
        const linkedUser = resolveLinkedUser(t);
        return { ...t, displayName: displayNameForEmail(employees, t.email, t.name), totalAssigned, activeAssigned, linkedUser };
      }),
    );
    return c.json({ telecallers: withCounts });
  });

  // ── Estimate region search (sales-head): find ANY active/past deal ───
  // The Controller uses this to re-home an estimate by number/customer across
  // sent, accepted (incl. confirmed) and declined — the region is authoritative
  // for points/wins regardless of status.
  app.get('/api/telecalling/estimates', async (c) => {
    if (!(await requireSalesManager(c))) {
      return c.json({ error: 'sales-head or root only' }, 403);
    }
    const q = String(c.req.query('q') ?? '').trim();
    const statusRaw = String(c.req.query('status') ?? 'all').trim().toLowerCase();
    const limit = Math.min(100, Math.max(1, Number(c.req.query('limit') ?? 50) || 50));
    const where: string[] = [];
    const params: unknown[] = [];
    if (statusRaw === 'accepted') {
      where.push("status IN ('accepted','confirmed')");
    } else if (statusRaw === 'sent' || statusRaw === 'declined' || statusRaw === 'confirmed') {
      where.push('status = ?');
      params.push(statusRaw);
    } else if (statusRaw !== 'all' && statusRaw !== '') {
      return c.json({ error: 'status must be all, sent, accepted or declined' }, 400);
    } else {
      where.push("status IN ('sent','accepted','confirmed','declined')");
    }
    if (q) {
      where.push('(estimateNumber LIKE ? OR customerName LIKE ?)');
      params.push(`%${q}%`, `%${q}%`);
    }
    params.push(limit);
    const sql = `SELECT e.estimateId, e.estimateNumber, e.customerName, e.total, e.status, e.region, e.createdBy,
        e.organizationId, e.date, e.lastSyncTime,
        (SELECT l.customerId FROM ClientLink l WHERE l.kind = 'estimate' AND l.refId = e.estimateId AND l.customerId <> '' LIMIT 1) AS customerId,
        (SELECT COALESCE(NULLIF(TRIM(c.displayName), ''), TRIM(c.companyName), '') FROM ClientLink l JOIN core_customer c ON c.id = l.customerId
          WHERE l.kind = 'estimate' AND l.refId = e.estimateId AND l.customerId <> '' LIMIT 1) AS linkedCustomerName
      FROM "Estimate" e
      WHERE ${where.map((w) => w.replace(/\b(estimateNumber|customerName|status)\b/g, 'e.$1')).join(' AND ')}
      ORDER BY e.lastSyncTime DESC, e.estimateNumber DESC
      LIMIT ?`;
    try {
      const { results } = await c.env.DB.prepare(sql).bind(...params).all();
      // Each hit carries the type it counts as RIGHT NOW (client decision, or
      // the estimate's own pin) so the Controller can show it and pre-fill the
      // picker beside the region — one resolver, never a second rule.
      const rows = (results ?? []) as any[];
      const [segments, pins] = await Promise.all([getEstimateSegments(), loadSegmentOverrides()]);
      const items = rows.map((r) => ({
        ...r,
        segment: segments[r.estimateId] ?? '',
        segmentSource: pins.has(r.estimateId) ? 'manual' : 'client',
      }));
      return c.json({ items });
    } catch (e: any) {
      return c.json({ error: e?.message || 'estimate search failed' }, 500);
    }
  });

  // ── Region mapping (sales-head): link an estimate to an ACTIVE client ─────
  // Region always derives from the Customer Master client's district/state;
  // region-only assignment is refused (it gives no client input).
  app.put('/api/estimates/:id/region', async (c) => {
    if (!(await requireSalesManager(c))) {
      return c.json({ error: 'sales-head or root can set estimate regions' }, 403);
    }
    const me: any = await requireViewer(c).catch(() => null);
    const actor = { id: String(me?.user?.id ?? ''), name: String(me?.user?.name ?? me?.user?.email ?? '') };
    const body = await readBody(c);
    const estimateId = c.req.param('id');
    if (!String(body?.customerId ?? '').trim()) {
      return c.json({ error: 'Map an active Customer Master client first — region alone is not accepted' }, 400);
    }
    try {
      const result = await linkEstimateToCustomer(c.env.DB, estimateId, body.customerId, actor);
      await syncEstimateLinkRegion(c.env.DB, estimateId, result.customerId).catch(() => null);
      try { await invalidateRiskCache(); } catch { /* non-fatal */ }
      try {
        const { mirrorSales } = await import('../../modules/core/sales');
        await mirrorSales([estimateId]);
      } catch { /* non-fatal */ }
      try {
        const { mirrorLeadsForEstimates } = await import('../../modules/core/leads');
        await mirrorLeadsForEstimates([estimateId]);
      } catch { /* non-fatal */ }
      notifyLive(c, { type: LiveEvent.Telecalling });
      notifyLive(c, { type: LiveEvent.MasterData, action: 'estimate-linked', id: result.customerId });
      notifyLive(c, { type: LiveEvent.Estimates });
      return c.json({ ...result, estimateId, region: result.region, wasUnmapped: result.wasUnmapped });
    } catch (e) {
      if (e instanceof EstimateRegionError) return c.json({ error: e.message }, e.status as any);
      return c.json({ error: (e as any)?.message || 'estimate region mapping failed' }, 500);
    }
  });

  // ── History reset (root only, founder-approved): purge close credits ──
  // dry=1 counts what would go without deleting; omitting it runs the purge
  // (deletes every close-credit ledger row, stamps the epoch, leaves all other
  // data untouched).
  app.post('/api/telecalling/reset-history', async (c) => {
    if (!(await requireSalesManager(c))) {
      return c.json({ error: 'sales-head or root can reset history' }, 403);
    }
    const dryRun = c.req.query('dry') === '1';
    const result = await deleteCloseHistory(dryRun);
    if (!dryRun) {
      try { await invalidateRiskCache(); } catch { /* non-fatal */ }
      notifyLive(c, { type: LiveEvent.Telecalling });
    }
    return c.json({ ok: true, ...result });
  });

  // ── National holidays (sales-head): days with ₹0 target ────────────
  // A holiday accrues no target like a Sunday, so it shrinks that week's due
  // and the carry-out deficit. Past or future dates both allowed — the ledger
  // recomputes from the start, so backdated marks retroactively reduce dues.
  app.get('/api/telecalling/holidays', async (c) => {
    if (!(await requireSalesManager(c))) {
      return c.json({ error: 'sales-head or root only' }, 403);
    }
    try {
      const holidays = await listSalesHolidays();
      return c.json({ holidays });
    } catch (e: any) {
      return c.json({ error: e?.message || 'failed to load holidays' }, 500);
    }
  });

  app.post('/api/telecalling/holidays', async (c) => {
    if (!(await requireSalesManager(c))) {
      return c.json({ error: 'sales-head or root only' }, 403);
    }
    const me: any = await requireViewer(c).catch(() => null);
    const body = await readBody(c);
    try {
      const { holiday, created } = await markSalesHoliday({
        day: body?.day,
        label: body?.label,
        markedBy: String((me as any)?.user?.id ?? ''),
        markedByName: String((me as any)?.user?.name ?? (me as any)?.user?.email ?? ''),
      });
      try { await invalidateRiskCache(); } catch { /* non-fatal */ }
      notifyLive(c, { type: LiveEvent.Telecalling });
      return c.json({ ok: true, created, holiday });
    } catch (e: any) {
      return c.json({ error: e?.message || 'failed to mark holiday' }, (e?.status ?? 400) as any);
    }
  });

  app.delete('/api/telecalling/holidays/:day', async (c) => {
    if (!(await requireSalesManager(c))) {
      return c.json({ error: 'sales-head or root only' }, 403);
    }
    try {
      await unmarkSalesHoliday(c.req.param('day'));
      try { await invalidateRiskCache(); } catch { /* non-fatal */ }
      notifyLive(c, { type: LiveEvent.Telecalling });
      return c.json({ ok: true });
    } catch (e: any) {
      return c.json({ error: e?.message || 'failed to remove holiday' }, (e?.status ?? 400) as any);
    }
  });

  // ── Client segments (sales-head): final-consumer vs reseller ───────
  // The queue groups accepted + declined estimates by client with the auto
  // match (or up to 5 candidates when unclear); type rules map a whole master
  // family at once; manual marks always win and are the only stored rows.
  // Writes bust the dashboard cache + go live (target bars read segments).
  app.get('/api/telecalling/client-segments', async (c) => {
    if (!(await requireSalesManager(c))) {
      return c.json({ error: 'sales-head or root only' }, 403);
    }
    try {
      const { DEFAULT_TARGET_START } = await import('../../automations/telecalling/targets');
      const from = typeof c.req.query('from') === 'string' && c.req.query('from') ? String(c.req.query('from')) : DEFAULT_TARGET_START;
      const to = typeof c.req.query('to') === 'string' && c.req.query('to') ? String(c.req.query('to')) : new Date().toISOString().slice(0, 10);
      const queue = await loadClientQueue(from, to);
      return c.json({ ...queue, from, to });
    } catch (e: any) {
      return c.json({ error: e?.message || 'failed to load client queue' }, 500);
    }
  });

  app.put('/api/telecalling/client-segments', async (c) => {
    if (!(await requireSalesManager(c))) {
      return c.json({ error: 'sales-head or root only' }, 403);
    }
    const me: any = await requireViewer(c).catch(() => null);
    const body = await readBody(c);
    try {
      const result = await setManualSegment(body?.clientKey ?? body?.key, body?.segment, {
        masterCustomerId: body?.masterCustomerId,
        masterName: body?.masterName,
        decidedBy: String((me as any)?.user?.id ?? ''),
        decidedByName: String((me as any)?.user?.name ?? (me as any)?.user?.email ?? ''),
      });
      notifyLive(c, { type: LiveEvent.Telecalling });
      return c.json({ ok: true, ...result });
    } catch (e: any) {
      return c.json({ error: e?.message || 'failed to save client segment' }, 400);
    }
  });

  // Per-ESTIMATE segment pin (Controller): one deal that is not its client's
  // type. Same sales-head/root gate as the client-wide mark; '' clears it.
  app.put('/api/telecalling/estimate-segments', async (c) => {
    if (!(await requireSalesManager(c))) {
      return c.json({ error: 'sales-head or root only' }, 403);
    }
    const me: any = await requireViewer(c).catch(() => null);
    const body = await readBody(c);
    try {
      const result = await setEstimateSegment(body?.estimateId, body?.segment, {
        decidedBy: String((me as any)?.user?.id ?? ''),
        decidedByName: String((me as any)?.user?.name ?? (me as any)?.user?.email ?? ''),
      });
      notifyLive(c, { type: LiveEvent.Telecalling });
      notifyLive(c, { type: LiveEvent.Estimates });
      return c.json({ ok: true, ...result });
    } catch (e: any) {
      return c.json({ error: e?.message || 'failed to save the estimate segment' }, 400);
    }
  });

  app.put('/api/telecalling/client-type-rules', async (c) => {
    if (!(await requireSalesManager(c))) {
      return c.json({ error: 'sales-head or root only' }, 403);
    }
    const me: any = await requireViewer(c).catch(() => null);
    const body = await readBody(c);
    const rules = Array.isArray(body?.rules) ? body.rules : [{ typeBase: body?.typeBase, segment: body?.segment }];
    try {
      const saved: Array<{ base: string; segment: unknown }> = [];
      for (const r of rules) {
        saved.push(await setTypeRule(r?.typeBase, r?.segment,
          String((me as any)?.user?.id ?? ''),
          String((me as any)?.user?.name ?? (me as any)?.user?.email ?? '')));
      }
      notifyLive(c, { type: LiveEvent.Telecalling });
      return c.json({ ok: true, rules: saved });
    } catch (e: any) {
      return c.json({ error: e?.message || 'failed to save type rules' }, 400);
    }
  });

  // ── Manual connected-call log ─────────────────────────────────────────
  // Hand-counted connected calls per agent per day + screenshot proof. Used
  // when Setting `call_source` = 'manual'; historic rows are never deleted.

  app.get('/api/telecalling/manual-calls', async (c) => {
    const me: any = await requireViewer(c).catch(() => null);
    if (!me) return c.json({ error: 'authentication required' }, 401);
    const { prisma } = deps();
    const dayQ = String(c.req.query('day') ?? '').trim();
    const fromQ = String(c.req.query('from') ?? '').trim();
    const toQ = String(c.req.query('to') ?? '').trim();
    const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
    const day = DAY_RE.test(dayQ) ? dayQ : new Date().toISOString().slice(0, 10);
    const from = DAY_RE.test(fromQ) ? fromQ : day;
    const to = DAY_RE.test(toQ) ? toQ : day;
    try {
      const { listManualCallRows } = await import('../../automations/telecalling/manual-calls');
      const agents: any[] = await listActiveTelecallers(prisma, { id: true, name: true, region: true, type: true });
      const rows = await listManualCallRows(from, to);
      return c.json({ day, from, to, agents, entries: rows });
    } catch (e: any) {
      return c.json({ error: e?.message || 'failed to load manual calls' }, 500);
    }
  });

  app.post('/api/telecalling/manual-calls', async (c) => {
    const { prisma } = deps();
    const body = await readBody(c);
    const telecallerId = String(body?.telecallerId ?? '').trim();
    const day = String(body?.day ?? '').trim();
    const connected = Math.floor(Number(body?.connectedCalls ?? NaN));
    const note = String(body?.note ?? '').slice(0, 500);
    if (!telecallerId) return c.json({ error: 'telecallerId required' }, 400);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return c.json({ error: 'day must be YYYY-MM-DD' }, 400);
    if (!Number.isFinite(connected) || connected < 0 || connected > 10000) {
      return c.json({ error: 'connectedCalls must be 0–10000' }, 400);
    }
    // Managers may log any agent; a signed-in agent may log her OWN row.
    let isManager = false;
    try { if ((await adminGuard(c)) === null) isManager = true; } catch { isManager = await requireSalesManager(c); }
    if (!isManager) {
      try {
        const { resolveSelfTelecaller } = require('./automations') as typeof import('./automations');
        const selfId = await resolveSelfTelecaller(c);
        if (!selfId || selfId !== telecallerId) return c.json({ error: 'you can only log your own calls' }, 403);
      } catch { return c.json({ error: 'only sales managers or the agent herself can log calls' }, 403); }
    }
    const tc: any = await prisma.telecaller.findUnique({ where: { id: telecallerId } }).catch(() => null);
    if (!tc || (tc as any).deleted) return c.json({ error: 'agent not found' }, 404);
    const me: any = await requireViewer(c).catch(() => null);
    const now = new Date();
    try {
      const row: any = await (prisma as any).manualCallLog.upsert({
        where: { telecallerId_day: { telecallerId, day } },
        update: { connectedCalls: connected, note, updatedAt: now },
        create: {
          telecallerId, day, connectedCalls: connected, note,
          createdBy: String((me as any)?.user?.id ?? ''),
          createdByName: String((me as any)?.user?.name ?? (me as any)?.user?.email ?? ''),
          createdAt: now, updatedAt: now,
        },
      });
      try {
        const { invalidateManualCallsCache } = await import('../../automations/telecalling/manual-calls');
        await invalidateManualCallsCache();
      } catch { /* non-fatal */ }
      notifyLive(c, { type: LiveEvent.Telecalling });
      return c.json({ ok: true, entry: row });
    } catch (e: any) {
      return c.json({ error: e?.message || 'save failed' }, 400);
    }
  });

  app.delete('/api/telecalling/manual-calls', async (c) => {
    if (!(await requireSalesManager(c))) return c.json({ error: 'sales-head or root only' }, 403);
    const { prisma } = deps();
    const telecallerId = String(c.req.query('telecallerId') ?? '').trim();
    const day = String(c.req.query('day') ?? '').trim();
    if (!telecallerId || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return c.json({ error: 'telecallerId + day required' }, 400);
    try {
      const row: any = await (prisma as any).manualCallLog.findUnique({
        where: { telecallerId_day: { telecallerId, day } },
      }).catch(() => null);
      if (row?.screenshotKvKey && c.env.CHAT_FILES) {
        try { await c.env.CHAT_FILES.delete(String(row.screenshotKvKey)); } catch { /* bytes best-effort */ }
      }
      await (prisma as any).manualCallLog.delete({ where: { telecallerId_day: { telecallerId, day } } }).catch(() => null);
      try {
        const { invalidateManualCallsCache } = await import('../../automations/telecalling/manual-calls');
        await invalidateManualCallsCache();
      } catch { /* non-fatal */ }
      notifyLive(c, { type: LiveEvent.Telecalling });
      return c.json({ ok: true });
    } catch (e: any) {
      return c.json({ error: e?.message || 'delete failed' }, 400);
    }
  });

  // Screenshot proof upload (multipart `file` + `telecallerId` + `day` fields).
  // Bytes live in CHAT_FILES KV (`manualcalls/...`); the row holds metadata.
  app.post('/api/telecalling/manual-calls/file', async (c) => {
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    let form: FormData;
    try { form = await c.req.formData(); } catch { return c.json({ error: 'Expected multipart/form-data' }, 400); }
    const file = form.get('file');
    const telecallerId = String(form.get('telecallerId') ?? '').trim();
    const day = String(form.get('day') ?? '').trim();
    if (!(file instanceof File)) return c.json({ error: 'file field required' }, 400);
    if (!telecallerId || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return c.json({ error: 'telecallerId + day required' }, 400);
    const mime = file.type || 'application/octet-stream';
    if (!mime.startsWith('image/') && mime !== 'application/pdf') {
      return c.json({ error: 'Only image or PDF screenshots can be attached' }, 400);
    }
    if (file.size > 20 * 1024 * 1024) return c.json({ error: 'File too large (max 20MB)' }, 413);
    if (file.size <= 0) return c.json({ error: 'Empty file' }, 400);
    let isManager = false;
    try { if ((await adminGuard(c)) === null) isManager = true; } catch { isManager = await requireSalesManager(c); }
    if (!isManager) {
      try {
        const { resolveSelfTelecaller } = require('./automations') as typeof import('./automations');
        const selfId = await resolveSelfTelecaller(c);
        if (!selfId || selfId !== telecallerId) return c.json({ error: 'you can only attach your own proof' }, 403);
      } catch { return c.json({ error: 'only sales managers or the agent herself can attach proof' }, 403); }
    }
    const { prisma } = deps();
    const me: any = await requireViewer(c).catch(() => null);
    const ext = (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
    const key = `manualcalls/${day}/${String(telecallerId).replace(/[^A-Za-z0-9_-]/g, '_')}/${crypto.randomUUID()}${ext ? '.' + ext : ''}`;
    try {
      await c.env.CHAT_FILES.put(key, await file.arrayBuffer(), {
        metadata: { name: file.name, type: mime, day, agent: telecallerId },
      });
    } catch (e: any) {
      return c.json({ error: 'upload failed' }, 500);
    }
    try {
      const now = new Date();
      const prev: any = await (prisma as any).manualCallLog.findUnique({
        where: { telecallerId_day: { telecallerId, day } },
      }).catch(() => null);
      if (prev?.screenshotKvKey && c.env.CHAT_FILES) {
        try { await c.env.CHAT_FILES.delete(String(prev.screenshotKvKey)); } catch { /* orphan best-effort */ }
      }
      const row: any = prev
        ? await (prisma as any).manualCallLog.update({
            where: { telecallerId_day: { telecallerId, day } },
            data: {
              screenshotKvKey: key, screenshotName: file.name.slice(0, 200),
              screenshotMime: mime, screenshotSize: file.size, updatedAt: now,
            },
          })
        : await (prisma as any).manualCallLog.create({
            data: {
              telecallerId, day, connectedCalls: 0,
              screenshotKvKey: key, screenshotName: file.name.slice(0, 200),
              screenshotMime: mime, screenshotSize: file.size,
              createdBy: String((me as any)?.user?.id ?? ''),
              createdByName: String((me as any)?.user?.name ?? (me as any)?.user?.email ?? ''),
              createdAt: now, updatedAt: now,
            },
          });
      try {
        const { invalidateManualCallsCache } = await import('../../automations/telecalling/manual-calls');
        await invalidateManualCallsCache();
      } catch { /* non-fatal */ }
      notifyLive(c, { type: LiveEvent.Telecalling });
      return c.json({ ok: true, entry: row }, 201);
    } catch (e: any) {
      try { await c.env.CHAT_FILES.delete(key); } catch { /* orphan bytes best-effort */ }
      return c.json({ error: e?.message ?? 'attach failed' }, 400);
    }
  });

  // Serve screenshot bytes (never exposes raw KV keys).
  app.get('/api/telecalling/manual-calls/file', async (c) => {
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    const me: any = await requireViewer(c).catch(() => null);
    if (!me) return c.json({ error: 'authentication required' }, 401);
    const { prisma } = deps();
    const telecallerId = String(c.req.query('telecallerId') ?? '').trim();
    const day = String(c.req.query('day') ?? '').trim();
    if (!telecallerId || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return c.json({ error: 'telecallerId + day required' }, 400);
    const row: any = await (prisma as any).manualCallLog.findUnique({
      where: { telecallerId_day: { telecallerId, day } },
    }).catch(() => null);
    if (!row?.screenshotKvKey) return c.json({ error: 'No screenshot for this entry' }, 404);
    const obj = await c.env.CHAT_FILES.getWithMetadata(String(row.screenshotKvKey), 'arrayBuffer');
    if (obj.value === null) return c.json({ error: 'File not found' }, 404);
    const type = String(row.screenshotMime || 'application/octet-stream');
    const headers = new Headers();
    headers.set('Content-Type', type);
    headers.set('Cache-Control', 'public, max-age=3600');
    if (!/^image\/|^application\/pdf$/.test(type)) {
      headers.set('Content-Disposition', `attachment; filename="${String(row.screenshotName || 'proof').replace(/["\\]/g, '')}"`);
    }
    return new Response(obj.value, { headers });
  });
  // ── Agent call-disposition tags (region follow-ups view) ─────────────────
  // The sales team tags each follow-up: NO_ANSWER (not picking up), BUSY, or
  // CALLBACK with a follow-up date (capped at +10 days IST, enforced in
  // setEstimateCallTag). Sales managers (sales-head) may tag any estimate;
  // signed-in sales staff may tag estimates in THEIR region (staff work their
  // whole region now — no personal assignment).
  app.put('/api/estimates/:id/call-tag', async (c) => {
    const { prisma } = deps();
    const body = await readBody(c);
    let actorTelecallerId: string | null = null;
    let isManager = false;
    try {
      if ((await adminGuard(c)) === null) isManager = true;
    } catch {
      // Sales-head holds complete authority inside sales: same bypass as root.
      if (await requireSalesManager(c)) {
        isManager = true;
      } else {
        const { resolveSelfTelecaller } = require('./automations') as typeof import('./automations');
        try {
          actorTelecallerId = await resolveSelfTelecaller(c);
        } catch { actorTelecallerId = null; }
        if (!actorTelecallerId) return c.json({ error: 'only sales managers or region staff can tag estimates' }, 403);
      }
    }
    const estimateId = c.req.param('id');
    if (!isManager) {
      const current: any = await prisma.estimate.findUnique({
        where: { estimateId },
        select: { region: true },
      });
      if (!current) return c.json({ error: 'estimate not found' }, 404);
      const self: any = await prisma.telecaller.findUnique({ where: { id: actorTelecallerId }, select: { region: true } });
      const selfRegion = String(self?.region ?? '');
      if (!selfRegion || String(current.region ?? '') !== selfRegion) {
        return c.json({ error: 'you can only tag estimates in your region' }, 403);
      }
    }
    const result = await setEstimateCallTag({
      estimateId,
      tag: body.tag ?? null,
      callbackDate: body.callbackDate ?? null,
      actorTelecallerId: isManager ? null : actorTelecallerId,
    });
    if (!result.ok) return c.json({ error: result.error }, (result.status ?? 400) as any);
    const saved: any = result.estimate ?? {};
    // Sheets-style delta push: carry the changed row fields IN the event so
    // every open tab patches its local model instantly instead of waiting for
    // a full dashboard refetch (the overlay guarantees the refetch agrees).
    let callTagByName: string | null = null;
    try {
      const by = saved.callTagBy ? String(saved.callTagBy) : '';
      if (by) {
        const t = await prisma.telecaller.findUnique({ where: { id: by }, select: { name: true } });
        callTagByName = (t as any)?.name ? String((t as any).name) : null;
      }
    } catch { /* name best-effort */ }
    notifyLive(c, {
      type: LiveEvent.TelecallingTag,
      callTag: {
        estimateId,
        callTag: saved.callTag ?? null,
        callbackDate: saved.callbackDate ?? null,
        callTagBy: saved.callTagBy ?? null,
        callTagByName,
        callTagAt: saved.callTagAt ?? null,
      },
    });
    return c.json({
      ok: true,
      estimateId,
      callTag: (result.estimate as any)?.callTag ?? null,
      callbackDate: (result.estimate as any)?.callbackDate ?? null,
    });
  });

  // ── Dated next steps (region follow-ups view) ─────────────────────────────
  // Staff or sales managers set a concrete customer commitment + date on a
  // follow-up. While the date is today-or-future the estimate reads "on
  // record" in the risk model; a past date reads red until chased. Same
  // region-or-manager scoping as call tags above.
  app.put('/api/estimates/:id/next-step', async (c) => {
    const { prisma } = deps();
    const body = await readBody(c);
    let isManager = false;
    let actorTelecallerId: string | null = null;
    try {
      if ((await adminGuard(c)) === null) isManager = true;
    } catch {
      // Sales-head holds complete authority inside sales: same bypass as root.
      if (await requireSalesManager(c)) {
        isManager = true;
      } else {
        const { resolveSelfTelecaller } = require('./automations') as typeof import('./automations');
        try {
          actorTelecallerId = await resolveSelfTelecaller(c);
        } catch { actorTelecallerId = null; }
        if (!actorTelecallerId) return c.json({ error: 'only sales managers or region staff can set next steps' }, 403);
      }
    }
    const estimateId = c.req.param('id');
    if (!isManager) {
      const current: any = await prisma.estimate.findUnique({
        where: { estimateId },
        select: { region: true },
      });
      if (!current) return c.json({ error: 'estimate not found' }, 404);
      const self: any = await prisma.telecaller.findUnique({ where: { id: actorTelecallerId }, select: { region: true } });
      const selfRegion = String(self?.region ?? '');
      if (!selfRegion || String(current.region ?? '') !== selfRegion) {
        return c.json({ error: 'you can only set next steps on estimates in your region' }, 403);
      }
    }
    const { setEstimateNextStep } = require('../../automations/telecalling/service') as typeof import('../../automations/telecalling/service');
    const result = await setEstimateNextStep({
      estimateId,
      date: body.date ?? null,
      note: body.note ?? null,
    });
    if (!result.ok) return c.json({ error: result.error }, (result.status ?? 400) as any);
    try {
      await invalidateRiskCache();
    } catch { /* non-fatal */ }
    const saved: any = result.estimate ?? {};
    notifyLive(c, { type: LiveEvent.Telecalling, nextStep: { estimateId, nextStep: saved.nextStep ?? null, nextStepDate: saved.nextStepDate ?? null } });
    return c.json({
      ok: true,
      estimateId,
      nextStep: saved.nextStep ?? null,
      nextStepDate: saved.nextStepDate ?? null,
    });
  });
}
