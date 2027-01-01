// ─────────────────────────────────────────────────────────────────────────────
// routes/crm.ts — dispatch floor + unified Sales → Dispatch API.
//
// Thin orchestrators only: validation + state transitions live in
// src/modules/crm/scheduling.ts, persistence in src/modules/crm/store.ts.
//
// Authz (founder decisions):
//   READ   — `crm` / `dispatch` (the desk) + `telecalling` (the sales team, via
//            the unified Sales workspace) + root/sales-head.
//   FLOOR  — schedule/reschedule/dispatch/addresses/amend/confirm/cancel/promise:
//            NOT role-gated (founder decision 2026-12-02, removing the last desk
//            flag). Whoever can read the floor may operate it — `crm`/`dispatch`
//            was one more way to say "you are on this desk". Agents stay
//            region-locked to their OWN region server-side, so `isManager` is a
//            visibility scope, never a write permission. Reopen of a
//            floor-cancelled SO stays root-only.
//
// Region scoping: READS are open to every region for every reader (founder
// decision 2026-12-08 — anyone in Sales may view any region's dispatch detail;
// the optional `?region=` chip only filters). WRITES keep the own-region rule:
// an agent acts only on the region of their Telecaller roster row.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { deps, isApproved, requireAdminScope, adminScopeError, notifyLive, type Bindings } from '../context';
import { ScopeKeys } from '../../modules/auth/types';
import {
  CrmError,
  amendOrderItems,
  attachProofDocs,
  cancelOrderItems,
  cancelOrderLocal,
  confirmSourceDeletion,
  dispatchOrder,
  dispatchSummary,
  getOrder,
  orderRegion,
  reopenOrderLocal,
  rescheduleOrder,
  scheduleOrder,
  updateAddresses,
} from '../../modules/crm/store';
import { normalizeView } from '../../modules/crm/types';
import { parseDetailsBody } from '../../modules/crm/details-parse';
import { listOrdersPaged } from '../../modules/crm/list-page';
import { scheduleWindow } from '../../modules/crm/schedule-window';
import { parsePageQuery } from '../../shared/paging';
import { normalizeRegionFilter } from '../../modules/crm/region';
import { normalizeOrgFilter } from '../../modules/sales-organizations/pure';
import { resolveRosterMatch } from '../../modules/telecalling/self';
import { listActiveTelecallers } from '../../modules/telecalling/self-roster';
import { getViewerMe } from '../viewer';
import { readBody } from '../http';
import { getAppSetting } from '../../shared/app-settings';
import { redactOrderForSales, isSalesSurface } from '../../modules/crm/sales-redact';
import { findSoAttachment } from '../../modules/crm/attachments';
import { invoiceByInvoiceId, sha256Hex } from '../../modules/crm/invoice-qr';
import { loadLabelResolver, resolvePlatformActorName } from '../../shared/employee-name-store';

interface Viewer {
  id: string;
  scopes: string[];
  roles: string[];
  isAdmin: boolean;
  name: string;
  /** Telecaller roster row of the signed-in user (agents only). */
  staffId: string | null;
  /** Roster region (R1–R4; '' = not mapped). Managers keep ''. */
  region: string;
  /** All-region visibility: root/sales-head/crm/dispatch. Agents are locked to
   * their roster region, and that is ALL it decides — never a write permission
   * (the floor is not role-gated). */
  isManager: boolean;
  /** Invoice-PDF gate (Setting `crm:invoice_gate`): `off` = dispatch without one. */
  invoiceGate: 'enforce' | 'off';
}

const lower = (v: unknown) => String(v ?? '').toLowerCase();

async function viewer(c: any): Promise<Viewer | null> {
  try {
    const me: any = await getViewerMe(c);
    if (!me || !isApproved(me)) return null;
    const scopes = (Array.isArray(me.scopes) ? me.scopes : []).map(lower);
    const roles = (Array.isArray(me.roles) ? me.roles : []).map(lower);
    const isAdmin = !!me.isAdmin || !!me.isRoot;
    const isManager =
      isAdmin ||
      scopes.includes(ScopeKeys.SalesHead) ||
      roles.includes('sales-head') ||
      scopes.includes(ScopeKeys.Crm) ||
      scopes.includes(ScopeKeys.Dispatch);

    let staffId: string | null = null;
    let region = '';
    if (!isManager) {
      // Sales agent identity = the roster row matched to the session. The
      // region comes from the SERVER row, never from the request.
      const { prisma } = deps();
      const tcs = (await listActiveTelecallers(prisma)) as any[];
      const hit = resolveRosterMatch(tcs, me);
      if (hit) {
        staffId = String((hit as any).id ?? '') || null;
        region = String((hit as any).region ?? '').trim();
      }
    }

    // Active platform name (HR display name → auth displayName → message name).
    let name = String(me.user?.name || me.user?.email || '');
    try { name = await resolvePlatformActorName(me.user); } catch { /* keep fallback */ }

    // Runtime switch (Setting `crm:invoice_gate`, default `enforce`): one tiny
    // keyed read per CRM request keeps a flip instant — no cache to invalidate.
    const invoiceGate = (await getAppSetting('crm:invoice_gate')) === 'off' ? 'off' : 'enforce';
    return {
      id: String(me.user?.id ?? ''),
      scopes,
      roles,
      isAdmin,
      name,
      staffId,
      region,
      isManager,
      invoiceGate,
    };
  } catch {
    return null;
  }
}

function denial(c: any, message: string, status = 403) {
  return c.json({ error: message }, status as any);
}

/** Read access: the dispatch desk, sales agents, and sales leadership.
 * Exported so the SO document locker (crm-attachments) asks the same question. */
export async function requireRead(c: any): Promise<Viewer | Response> {
  try {
    // Root grants everything — fast, explicit path.
    await requireAdminScope(c);
  } catch (e) {
    const v = await viewer(c);
    if (!v) return adminScopeError(c, e);
    if (!v.isManager && !v.scopes.includes(ScopeKeys.Telecalling)) {
      return denial(c, 'CRM read access required (crm, dispatch or telecalling scope).');
    }
    return v;
  }
  // Root passed — still returns the full viewer so region chips + write flags work.
  const v = await viewer(c);
  return v || {
    id: '', scopes: [], roles: [], isAdmin: true, name: 'root',
      staffId: null, region: '', isManager: true,
    invoiceGate: 'enforce',
  };
}

/** Invoice QR details and the invoice PDF are restricted to dispatch/accounts
 *  leadership. Plain sales agents (`telecalling`) can operate the floor but
 *  cannot read the invoice metadata or file bytes. */
export function canViewDispatchInvoice(v: Viewer | null | undefined): boolean {
  if (!v) return false;
  if (v.isAdmin) return true;
  if (v.roles.includes('sales-head')) return true;
  return v.scopes.includes(ScopeKeys.Crm)
    || v.scopes.includes(ScopeKeys.Dispatch)
    || v.scopes.includes(ScopeKeys.Accounts)
    || v.scopes.includes(ScopeKeys.SalesHead);
}

export async function requireDispatchInvoiceRead(c: any): Promise<Viewer | Response> {
  const v = await requireRead(c);
  if (v instanceof Response) return v;
  if (!canViewDispatchInvoice(v)) {
    return denial(c, 'You are not authorised to view dispatch invoice details or files.');
  }
  return v;
}

/** Agents act on their OWN region's orders only; managers (all-region
 * visibility) are never narrowed, and a request-supplied region is never read. */
async function ownRegionDenial(c: any, v: Viewer, idOrSo: string): Promise<Response | null> {
  if (v.isManager) return null;
  if (!v.region) {
    return denial(c, 'No sales region is mapped to your login — ask the sales-head to map you on the roster.');
  }
  const region = await orderRegion(idOrSo);
  if (region === null) return c.json({ error: 'Sales order not found.' }, 404);
  if (region !== v.region) return denial(c, 'This sales order belongs to another region.');
  return null;
}

/** Floor writes = floor READ, no desk role (founder decision 2026-12-02):
 * anyone who can open the floor may schedule, reschedule and dispatch it. */
async function requireDispatchWrite(c: any): Promise<Viewer | Response> {
  const v = await requireRead(c);
  if (v instanceof Response) return v;
  const denied = await ownRegionDenial(c, v, c.req.param('id') ?? '');
  return denied ?? v;
}

/** Sales-dashboard detail writes (addresses, amend, cancel items/order,
 *  packaging): EVERY reader who passed requireRead, across regions. The
 *  founder ask (2026-12-21) separates these client-facing edits from the
 *  region-locked scheduling/dispatch transitions above. */
async function requireSalesDetailWrite(c: any): Promise<Viewer | Response> {
  return requireRead(c);
}

/** Floor-cancel reversal is root-only. */
async function requireRootWrite(c: any): Promise<Viewer | Response> {
  const v = await viewer(c);
  if (!v) return c.json({ error: 'Sign-in required.' }, 401);
  if (v.isAdmin) return v;
  return denial(c, 'Root access required to reopen a cancelled sales order.');
}

/** Promise dates are floor writes now — same gate, same region rule. */
const requirePromiseWrite = requireDispatchWrite;

/** The region a read applies: the caller's own chip filter, for EVERY reader
 *  (founder decision 2026-12-08 — dispatch detail is viewable across regions;
 *  the UI opens an agent on their own region by default). */
function scopedRegion(c: any): string {
  return normalizeRegionFilter(c.req.query('region'));
}

/** The BU filter the read applies — the caller's own chip, for EVERY reader
 *  (same read-open rule as region). 'all' when unset. */
function scopedOrg(c: any): string {
  return normalizeOrgFilter(c.req.query('org'));
}

function viewerMeta(v: Viewer) {
  return {
    staffId: v.staffId,
    name: v.name,
    region: v.region,
    isManager: v.isManager,
    // No desk role gates the floor (founder decision 2026-12-02). Kept on the
    // wire — always true — so a shell never has to guess the capability.
    canWrite: true,
    canPromise: true,
    // Sales-dashboard detail writes (addresses, amend, cancel, packaging) are
    // open to every floor/sales reader, across regions (2026-12-21).
    canEditDetails: true,
    canViewInvoice: canViewDispatchInvoice(v),
    invoiceGate: v.invoiceGate,
  };
}

/** Sales → Dispatch projection: redact CRM-internal notes/reasons/audit for the
 *  sales surface (explicit `surface=sales` or any non-manager) and resolve the
 *  stored salesperson label to the person's active platform name. One name
 *  index load per response. */
async function sanitizeOrders(c: any, v: Viewer, orders: any[]): Promise<any[]> {
  const redacted = isSalesSurface(v, c.req.query('surface'));
  let fix: ((label: unknown) => string) | null = null;
  if (orders.some((o) => o?.salesperson)) {
    try { fix = await loadLabelResolver(); } catch { fix = null; }
  }
  return orders.map((o) => {
    let safe: any = redacted ? redactOrderForSales(o) : o;
    if (Array.isArray(safe?.proofs) && !canViewDispatchInvoice(v)) {
      safe = {
        ...safe,
        proofs: safe.proofs.map((p: any) => ({
          ...p,
          invoiceId: '',
          invoiceRestricted: true,
          hasInvoiceQr: false,
          files: p?.files ? { ...p.files, invoice: null } : p?.files,
        })),
      };
    }
    return fix && safe?.salesperson ? { ...safe, salesperson: fix(safe.salesperson) } : safe;
  });
}

async function sanitizeOrder(c: any, v: Viewer, order: any): Promise<any> {
  if (!order) return order;
  const [safe] = await sanitizeOrders(c, v, [order]);
  return safe;
}

function bucketQuery(c: any): 'incomplete' | 'completed' | '' {
  const b = String(c.req.query('bucket') ?? '').trim();
  return b === 'completed' ? 'completed' : b === 'incomplete' ? 'incomplete' : '';
}

function fail(c: any, e: unknown) {
  if (e instanceof CrmError) return c.json({ error: e.message, code: e.code }, e.status as any);
  throw e;
}

export function registerCrmRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── Sales Order document template (the Quote template, read-only) ──────────
  // The floor prints the SAME sheet the quote used. Reading the design is not
  // a sales action, so every floor reader may ask for it.
  app.get('/api/crm/so-template', async (c) => {
    const v = await requireRead(c);
    if (v instanceof Response) return v;
    try {
      const { getTemplate } = await import('../../modules/core-quote/admin');
      return c.json({ template: await getTemplate(String(c.req.query('org') ?? '')) });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── List (one tab at a time) ────────────────────────────────────────────────
  app.get('/api/crm/orders', async (c) => {
    const v = await requireRead(c);
    if (v instanceof Response) return v;
    const view = normalizeView(c.req.query('view'));
    const region = scopedRegion(c);
    const org = scopedOrg(c);
    const bucket = bucketQuery(c);
    try {
      const paged = await listOrdersPaged({ view, region, org, bucket }, parsePageQuery((k) => c.req.query(k)));
      const rows = await sanitizeOrders(c, v, paged.rows);
      return c.json({ ...paged, rows, view, region, org, bucket, viewer: viewerMeta(v) });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Headline counters (tab badges + region/BU chips) ────────────────────────
  app.get('/api/crm/summary', async (c) => {
    const v = await requireRead(c);
    if (v instanceof Response) return v;
    const region = scopedRegion(c);
    const org = scopedOrg(c);
    try {
      // The region + BU facets feed every reader's filter popover (both are
      // viewable). `view` scopes the facet counts to the selected status.
      const view = normalizeView(c.req.query('view'));
      const bucket = bucketQuery(c);
      const counts = await dispatchSummary(undefined, region, org, view, bucket);
      return c.json({ counts, region, org, view, bucket, viewer: viewerMeta(v) });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Schedule calendar (today's dispatches → floating window) ────────────────
  // Every live scheduled line in an inclusive IST day window, uncapped: the
  // calendar renders the WHOLE window, so this read is never paged. requireRead
  // + the caller's own region is the same gate as the floor list it floats over.
  app.get('/api/crm/schedule', async (c) => {
    const v = await requireRead(c);
    if (v instanceof Response) return v;
    try {
      const window = await scheduleWindow({
        from: c.req.query('from'),
        to: c.req.query('to'),
        region: scopedRegion(c),
      });
      const orders = await sanitizeOrders(c, v, window.orders);
      return c.json({ ...window, orders });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── One order + its audit trail ─────────────────────────────────────────────
  app.get('/api/crm/orders/:id', async (c) => {
    const v = await requireRead(c);
    if (v instanceof Response) return v;
    try {
      const order = await getOrder(c.req.param('id'));
      if (!order) return c.json({ error: 'Sales order not found.' }, 404);
      // Any reader may open any region's order (2026-12-08); writes stay own-region.
      return c.json({ order: await sanitizeOrder(c, v, order), viewer: viewerMeta(v) });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Schedule / partially schedule (floor) ───────────────────────────────────
  app.post('/api/crm/orders/:id/schedule', async (c) => {
    const v = await requireDispatchWrite(c);
    if (v instanceof Response) return v;
    const body = await readBody(c);
    const entries = Array.isArray(body?.items) ? body.items : [];
    try {
      const res = await scheduleOrder({
        idOrSo: c.req.param('id'),
        entries: entries.map((e: any) => ({
          itemId: String(e?.itemId ?? e?.id ?? ''),
          date: e?.date === undefined || e?.date === null || e?.date === '' ? null : String(e.date),
          reason: e?.reason === undefined || e?.reason === null ? null : String(e.reason),
        })),
        soReason: body?.soReason ? String(body.soReason) : null,
        actor: v.name,
      });
      notifyLive(c, { type: 'crm', action: 'scheduled', so: res.order?.soNumber });
      return c.json({ ok: true, lifecycle: res.lifecycle, order: await sanitizeOrder(c, v, res.order) });
    } catch (e) {
      return fail(c, e);
    }
  });

 // ── Promise dates (any floor reader; own region only) ───────────────
  // Same lifecycle as a schedule: dates move an item to `scheduled`, an undated
 // selection records the delay reason; the region gate rides on the write gate.
  app.patch('/api/crm/orders/:id/promise', async (c) => {
    const v = await requirePromiseWrite(c);
    if (v instanceof Response) return v;
    const idOrSo = c.req.param('id');
    try {
      const body = await readBody(c);
      const entries = Array.isArray(body?.items) ? body.items : [];
      const res = await scheduleOrder({
        idOrSo,
        entries: entries.map((e: any) => ({
          itemId: String(e?.itemId ?? e?.id ?? ''),
          date: e?.date === undefined || e?.date === null || e?.date === '' ? null : String(e.date),
          reason: e?.reason === undefined || e?.reason === null ? null : String(e.reason),
        })),
        soReason: body?.soReason ? String(body.soReason) : null,
        actor: v.name,
      });
      notifyLive(c, { type: 'crm', action: 'promised', so: res.order?.soNumber, region: v.region });
      return c.json({ ok: true, lifecycle: res.lifecycle, order: await sanitizeOrder(c, v, res.order) });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Reschedule (mandatory reason) ───────────────────────────────────────────
  app.post('/api/crm/orders/:id/reschedule', async (c) => {
    const v = await requireDispatchWrite(c);
    if (v instanceof Response) return v;
    const body = await readBody(c);
    const entries = Array.isArray(body?.items) ? body.items : [];
    try {
      const res = await rescheduleOrder({
        idOrSo: c.req.param('id'),
        entries: entries.map((e: any) => ({
          itemId: String(e?.itemId ?? e?.id ?? ''),
          date: e?.date === undefined || e?.date === null || e?.date === '' ? null : String(e.date),
        })),
        reason: body?.reason ? String(body.reason) : null,
        actor: v.name,
      });
      notifyLive(c, { type: 'crm', action: 'rescheduled', so: res.order?.soNumber });
      return c.json({ ok: true, lifecycle: res.lifecycle, order: await sanitizeOrder(c, v, res.order) });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Dispatch (full or partial) ──────────────────────────────────────────────
  // PROOF GATE (2026-11-04, liftable 2026-11-26): every dispatch consumes a
  // fresh invoice PDF (packing photos optional) — unless Setting
  // `crm:invoice_gate` is `off`, when the batch records a `no-invoice:` marker
  // instead. The store verifies ownership/kind/mime/freshness of every document
  // that IS supplied; a missing or reused invoice fails the whole dispatch and
  // consumes nothing.
  app.post('/api/crm/orders/:id/dispatch', async (c) => {
    const v = await requireDispatchWrite(c);
    if (v instanceof Response) return v;
    const body = await readBody(c);
    const entries = Array.isArray(body?.items) ? body.items : [];
    const proof = body?.proof && typeof body.proof === 'object' ? body.proof : null;
    // Mandatory invoice + verified QR (the old gate-off bypass is retired).
    const requireInvoice = true;
    try {
      const invoiceId = String(proof?.invoiceId ?? '').trim();
      if (invoiceId && !invoiceId.startsWith('no-invoice:')) {
        const att = await findSoAttachment(deps().prisma, invoiceId);
        const inv = await invoiceByInvoiceId(deps().prisma, invoiceId);
        if (!att || !inv) {
          return c.json({ error: 'Attach a valid GST invoice PDF before dispatching.', code: 'invoice_qr_missing' }, 400);
        }
        const bytes = c.env.CHAT_FILES ? await c.env.CHAT_FILES.get(String(att.kvKey), 'arrayBuffer') : null;
        if (!bytes || (await sha256Hex(bytes)) !== inv.pdfSha256) {
          return c.json({ error: 'The invoice PDF changed after verification. Upload it again.', code: 'invoice_pdf_changed' }, 400);
        }
      }
      const res = await dispatchOrder({
        idOrSo: c.req.param('id'),
        requireInvoice,
        entries: entries.map((e: any) => ({
          itemId: String(e?.itemId ?? e?.id ?? ''),
          qty: e?.qty === undefined || e?.qty === null || e?.qty === '' ? null : Number(e.qty),
        })),
        proof: proof
          ? {
              invoiceId: String(proof?.invoiceId ?? ''),
              beforeId: String(proof?.beforeId ?? ''),
              afterId: String(proof?.afterId ?? ''),
              transportId: String(proof?.transportId ?? ''),
              courierId: String(proof?.courierId ?? ''),
              packingListId: String(proof?.packingListId ?? ''),
            }
          : null,
        actor: v.name,
      });
      notifyLive(c, { type: 'crm', action: 'dispatched', so: res.order?.soNumber });
      return c.json({ ok: true, lifecycle: res.lifecycle, credited: res.credited, order: await sanitizeOrder(c, v, res.order) });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Attach documents to an existing proof (floor, after the dispatch) ──────
  // The floor may dispatch invoice-only and add the rest later from the same
  // panel: before/after packing photos plus the transport receipt, courier
  // receipt and packing list. First-write-wins per slot; consumed-file rules
  // match the dispatch gate. `/photos` is the original photos-only path kept
  // for older clients — both hit the same handler. Returns the refreshed order.
  const attachProofHandler = async (c: any) => {
    const v = await requireDispatchWrite(c);
    if (v instanceof Response) return v;
    const body = await readBody(c);
    try {
      const res = await attachProofDocs({
        idOrSo: c.req.param('id'),
        proofId: c.req.param('proofId'),
        beforeId: body?.beforeId ?? null,
        afterId: body?.afterId ?? null,
        transportId: body?.transportId ?? null,
        courierId: body?.courierId ?? null,
        packingListId: body?.packingListId ?? null,
        actor: v.name,
      });
      notifyLive(c, { type: 'crm', action: 'proof-docs', so: res.order?.soNumber });
      return c.json({ ok: true, order: await sanitizeOrder(c, v, res.order) });
    } catch (e) {
      return fail(c, e);
    }
  };
  app.post('/api/crm/orders/:id/proofs/:proofId/documents', attachProofHandler);
  app.post('/api/crm/orders/:id/proofs/:proofId/photos', attachProofHandler);

 // ── Edit Details (client-confirmed floor overlay — any floor reader) ───────
  // The whole sales-order document in one save: items & sections (qty, name,
  // description, unit, net rate, GST), line removals/additions, the transaction
  // discount, Packaging & Forwarding (+GST), round-off and the customer
  // notes/terms. Every change needs a reason (≥10 chars) and is audit-logged;
  // `CrmSalesOrder.value` is re-derived so the SO PDF always matches. Nothing
  // is written back to Zoho Books (read-only). The slim `/details` alias keeps
  // the editor's own naming honest.
  const editDetailsHandler = async (c: any) => {
    const v = await requireSalesDetailWrite(c);
    if (v instanceof Response) return v;
    const body = await readBody(c);
    try {
      const res = await amendOrderItems({
        idOrSo: c.req.param('id'),
        ...parseDetailsBody(body),
        actor: v.name,
      });
      notifyLive(c, { type: 'crm', action: 'amended', so: res.order?.soNumber });
      return c.json({ ok: true, lifecycle: res.lifecycle, order: await sanitizeOrder(c, v, res.order) });
    } catch (e) {
      return fail(c, e);
    }
  };
  app.put('/api/crm/orders/:id/items', editDetailsHandler);
  app.put('/api/crm/orders/:id/details', editDetailsHandler);

  // ── Cancel the whole SO (client-confirmed — anyone with CRM read; agents
  // own-region only, enforced from the session like promise dates). Reopen
  // stays root-only.
  app.post('/api/crm/orders/:id/cancel-local', async (c) => {
    const v = await requireSalesDetailWrite(c);
    if (v instanceof Response) return v;
    const idOrSo = c.req.param('id');
    const body = await readBody(c);
    try {
      const res = await cancelOrderLocal({
        idOrSo,
        reason: body?.reason ? String(body.reason) : null,
        actor: v.name,
      });
      notifyLive(c, { type: 'crm', action: 'cancelled_local', so: res.order?.soNumber });
      return c.json({ ok: true, lifecycle: res.lifecycle, order: await sanitizeOrder(c, v, res.order) });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Cancel pending quantities (partial SO cancel — anyone with CRM read;
  // agents own-region only, enforced from the session like promise dates).
  // unavailable stock only: each entry cancels qty (omitted = full remaining);
  // a full remainder removes the line, a partial qty shrinks it. Nothing left
  // to cancel is rejected, and cancelling every live line in full stays a
  // whole-SO cancel so partial vs full stays unambiguous.
  app.post('/api/crm/orders/:id/cancel-items', async (c) => {
    const v = await requireSalesDetailWrite(c);
    if (v instanceof Response) return v;
    const idOrSo = c.req.param('id');
    const body = await readBody(c);
    const legacyIds = Array.isArray(body?.itemIds)
      ? body.itemIds.map((e: any) => String((e as any)?.itemId ?? e ?? ''))
      : [];
    const entries = Array.isArray(body?.entries)
      ? body.entries.map((e: any) => ({
          itemId: String((e as any)?.itemId ?? ''),
          qty: (e as any)?.qty === undefined || (e as any)?.qty === null || (e as any)?.qty === '' ? null : Number((e as any)?.qty),
        }))
      : legacyIds.map((itemId: string) => ({ itemId }));
    try {
      const res = await cancelOrderItems({
        idOrSo,
        itemIds: legacyIds,
        entries,
        reason: body?.reason ? String(body.reason) : null,
        actor: v.name,
      });
      notifyLive(c, { type: 'crm', action: 'items_cancelled', so: res.order?.soNumber });
      return c.json({ ok: true, lifecycle: res.lifecycle, order: await sanitizeOrder(c, v, res.order) });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Reopen a floor-cancelled SO (root only) ────────────────────────────────
  app.post('/api/crm/orders/:id/reopen', async (c) => {
    const v = await requireRootWrite(c);
    if (v instanceof Response) return v;
    try {
      const res = await reopenOrderLocal({ idOrSo: c.req.param('id'), actor: v.name });
      notifyLive(c, { type: 'crm', action: 'reopened_local', so: res.order?.soNumber });
      return c.json({ ok: true, lifecycle: res.lifecycle, order: await sanitizeOrder(c, v, res.order) });
    } catch (e) {
      return fail(c, e);
    }
  });

 // ── Confirm a source deletion (destructive — any floor reader) ────────────
  app.post('/api/crm/orders/:id/confirm-source-deletion', async (c) => {
    const v = await requireDispatchWrite(c);
    if (v instanceof Response) return v;
    try {
      const res = await confirmSourceDeletion({ idOrSo: c.req.param('id'), actor: v.name });
      notifyLive(c, { type: 'crm', action: 'removed', so: res.soNumber });
      return c.json({ ok: true, ...res });
    } catch (e) {
      return fail(c, e);
    }
  });

 // ── Correct the client addresses (floor edit — any floor reader) ───────────
  // The edit sets the edited marker, so the Zoho sync leaves that address
  // alone afterwards. Nothing is written back to Zoho Books (read-only).
  app.put('/api/crm/orders/:id/addresses', async (c) => {
    const v = await requireSalesDetailWrite(c);
    if (v instanceof Response) return v;
    const body = await readBody(c);
    try {
      const res = await updateAddresses({
        idOrSo: c.req.param('id'),
        billingAddress: body?.billingAddress === undefined ? undefined : String(body.billingAddress ?? ''),
        shippingAddress: body?.shippingAddress === undefined ? undefined : String(body.shippingAddress ?? ''),
        actor: v.name,
      });
      notifyLive(c, { type: 'crm', action: 'addresses_updated', so: res.order?.soNumber });
      return c.json({ ok: true, order: await sanitizeOrder(c, v, res.order) });
    } catch (e) {
      return fail(c, e);
    }
  });

}
