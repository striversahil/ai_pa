// ─────────────────────────────────────────────────────────────────────────────
// routes/debtors-tracker.ts — Debtors Tracker automation API (paste imports +
// KV-cached dashboard payload). Worker-only: Express is frozen.
//
// Access (founder decision):
//   read + sales follow-up edits + customer phone/email/notes + daily remarks
//     + region mapping (review/remap/contact/invoice region)
//     → `debtors-tracker` OR the legacy `accounts`
//   imports / reset / deletes / WhatsApp opt-in / reminder run
//     → `accounts` only
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { authStore, requireScope, notifyLive, LiveEvent, type Bindings } from '../context';
import { AuthError, ScopeKeys } from '../../modules/auth/types';
import {
  importCollections, importDebtors, getDebtorsTrackerData,
  updateInvoiceFields, deleteInvoice, deleteCollection, resetDebtorsTracker,
  INVOICE_EDITABLE_FIELDS, TRACKER_EDITABLE_FIELDS, updateCustomerSituation, runReminderDryRun, updateCustomerContact, getCustomerLedger,
  recordReceivablesExport, addCustomerRemark, deleteCustomerRemark, listCustomerRemarks, addTopPick, removeTopPick, setTopN,
  addInvoiceAttachment, deleteInvoiceAttachment, listInvoiceAttachments, planZipMatches,
} from '../../automations/debtors-tracker/service';
import { remapDebtorRegions, regionMapState } from '../../automations/debtors-tracker/region-map-parts/service';
import { parseCollectionsTsv, parseDebtorsTsv } from '../../automations/debtors-tracker/parse';
import { IMPORT_ROWS_PER_CALL } from '../../automations/debtors-tracker/imports-parts/types';
import { requireViewer } from '../viewer';
import { readBody, writeError } from '../http';

const TRACKER_SCOPES = [ScopeKeys.DebtorsTracker, ScopeKeys.PaymentTracker, ScopeKeys.Accounts];

function heldScopes(me: any): Set<string> {
  return new Set(((me?.scopes ?? []) as string[]).map((s) => String(s).toLowerCase()));
}



/**
 * Phase 5a dual-write: refresh the core receivable rows after a paste.
 * Runs ONCE per paste (the last slice) and behind `waitUntil` — the mirror costs
 * two queries per OPEN invoice, so awaiting it is what turned a big paste into a
 * bare 503 (the handler never got to answer). Batched mirror = core change
 * request; until then it must never sit in the request path.
 */
async function scheduleReceivableMirror(c: any, report: { done?: boolean; parsed?: number }): Promise<void> {
  // Only the LAST slice mirrors, and only when the paste actually had rows.
  if (report.done === false || !report.parsed) return;
  const run = (async () => {
    try {
      const { mirrorReceivables } = await import('../../modules/core/finance');
      await mirrorReceivables();
    } catch { /* non-fatal */ }
  })();
  if (c.executionCtx?.waitUntil) c.executionCtx.waitUntil(run);
  else await run;
}

/** Any tracker viewer: sales (`debtors-tracker`) or accounts. */
async function requireTrackerRead(c: any) {
  const me = await requireViewer(c);
  if (me.isAdmin) return me;
  const held = heldScopes(me);
  if (!TRACKER_SCOPES.some((s) => held.has(s))) {
    throw new AuthError('FORBIDDEN', "Requires 'debtors-tracker' permission", 403);
  }
  return me;
}

/** Accounts-only mutations (imports, deletes, contacts, reminder run). */
async function requireAccountsScope(c: any) {
  return requireScope(authStore(c), c.req.header('cookie') ?? null, ScopeKeys.Accounts);
}

function hasAccounts(me: any): boolean {
  return !!me?.isAdmin || heldScopes(me).has(ScopeKeys.Accounts);
}

function scopeError(c: any, e: unknown) {
  return writeError(c, e, 'request failed', { rethrowUnknown: true });
}

async function actorName(c: any): Promise<string> {
  try {
    const me = await requireViewer(c);
    return me?.user?.name ?? me?.user?.email ?? 'accounts';
  } catch { return 'accounts'; }
}

function errorResponse(c: any, e: unknown) {
  return writeError(c, e, 'request failed');
}

const ROUTE_PREFIXES = ['/api/debtors-tracker', '/api/payment-tracker'] as const;

export function registerDebtorsTrackerRoutes(app: Hono<{ Bindings: Bindings }>): void {
  for (const prefix of ROUTE_PREFIXES) registerDebtorsTrackerPrefix(app, prefix);
}

/** Register the same handlers under the canonical and legacy prefixes. */
function registerDebtorsTrackerPrefix(app: Hono<{ Bindings: Bindings }>, prefix: string): void {
  // ── Data: KV-cached payload (sales or accounts) ──
  // `?asOf=YYYY-MM-DD&from=YYYY-MM-DD` = historical (read-only) snapshot;
  // `?perfFrom=&perfTo=` = inclusive collection-performance period (defaults
  // to last completed week, or follows `from` when a historical range is set).
  app.get(`${prefix}/data`, async (c) => {
    try {
      await requireTrackerRead(c);
    } catch (e) { return scopeError(c, e); }
    try {
      return c.json(await getDebtorsTrackerData({
        asOf: c.req.query('asOf') ?? null,
        from: c.req.query('from') ?? null,
        perfFrom: c.req.query('perfFrom') ?? null,
        perfTo: c.req.query('perfTo') ?? null,
      }));
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Export log: global "Count" stamped into every receivables CSV row ──
  // POST (not GET) because it increments; any tracker viewer may download.
  app.post(`${prefix}/exports`, async (c) => {
    try {
      await requireTrackerRead(c);
    } catch (e) { return scopeError(c, e); }
    const body = await readBody(c);
    const rowCount = Number((body as any)?.rowCount) || 0;
    try {
      const stats = await recordReceivablesExport({
        actor: await actorName(c),
        rowCount,
      });
      return c.json(stats);
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Preview: parse a paste without persisting (dashboard confirm UI) ──
  app.post(`${prefix}/preview`, async (c) => {
    try {
      await requireAccountsScope(c);
    } catch (e) { return scopeError(c, e); }
    const body = await readBody(c);
    const text = String((body as any)?.text ?? '');
    const kind = (body as any)?.kind === 'collections' ? 'collections' : 'debtors';
    try {
      const out = kind === 'collections' ? parseCollectionsTsv(text) : parseDebtorsTsv(text);
      const { rows, ...rest } = out;
      return c.json({ ...rest, kind, sample: rows.slice(0, 10), count: rows.length });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Debtors ageing-sheet paste import ──
  app.post(`${prefix}/import/debtors`, async (c) => {
    try {
      await requireAccountsScope(c);
    } catch (e) { return scopeError(c, e); }
    const body = await readBody(c);
    const text = String((body as any)?.text ?? '');
    if (text.trim().length < 8) return c.json({ error: 'Nothing pasted' }, 400);
    const importedBy = await actorName(c);
    const cursor = Number((body as any)?.cursor) || 0;
    try {
      // Bounded slice: the client re-POSTs the same text with `cursor` until
      // report.done, so work per invocation stays flat at any sheet size.
      const report = await importDebtors(text, importedBy, { cursor, limit: IMPORT_ROWS_PER_CALL });
      await scheduleReceivableMirror(c, report);
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true, report });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Collections receipts-sheet paste import ──
  app.post(`${prefix}/import/collections`, async (c) => {
    try {
      await requireAccountsScope(c);
    } catch (e) { return scopeError(c, e); }
    const body = await readBody(c);
    const text = String((body as any)?.text ?? '');
    if (text.trim().length < 8) return c.json({ error: 'Nothing pasted' }, 400);
    const importedBy = await actorName(c);
    const cursor = Number((body as any)?.cursor) || 0;
    try {
      const report = await importCollections(text, importedBy, { cursor, limit: IMPORT_ROWS_PER_CALL });
      await scheduleReceivableMirror(c, report);
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true, report });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Fresh start: wipe ledgers (hard delete) + reminders + KV cache ──
  // Invoice PDFs are deliberately NOT wiped (founder decision 2026-11-13):
  // attachment rows + KV bytes survive, and the next ageing-sheet paste
  // re-links them to the new invoice rows (see relinkOrphanAttachments).
  app.delete(`${prefix}/data`, async (c) => {
    try {
      await requireAccountsScope(c);
    } catch (e) { return scopeError(c, e); }
    try {
      const report = await resetDebtorsTracker();
      // Phase 5a dual-write: wipe converges core (paid/deleted rows leave).
      try {
        const { mirrorReceivables } = await import('../../modules/core/finance');
        await mirrorReceivables();
      } catch { /* non-fatal */ }
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true, report });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Row editor: accounts edit all; tracker viewers edit follow-up + region ──
  app.patch(`${prefix}/invoices/:id`, async (c) => {
    let me: any;
    try {
      me = await requireTrackerRead(c);
    } catch (e) { return scopeError(c, e); }
    const allowed = hasAccounts(me) ? INVOICE_EDITABLE_FIELDS : TRACKER_EDITABLE_FIELDS;
    const body = await readBody(c);
    const patch: Record<string, unknown> = {};
    for (const field of allowed) {
      if (body && typeof body === 'object' && field in (body as any)) {
        patch[field] = (body as any)[field];
      }
    }
    try {
      await updateInvoiceFields(c.req.param('id'), patch, allowed);
      // Phase 5a dual-write: refresh this receivable.
      try {
        const { mirrorReceivables } = await import('../../modules/core/finance');
        await mirrorReceivables([c.req.param('id')]);
      } catch { /* non-fatal */ }
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Correct a mis-imported invoice (soft delete; its collections unlink) ──
  app.delete(`${prefix}/invoices/:id`, async (c) => {
    try {
      await requireAccountsScope(c);
    } catch (e) { return scopeError(c, e); }
    try {
      await deleteInvoice(c.req.param('id'));
      // Phase 5a dual-write: soft-deleted rows leave core on refresh.
      try {
        const { mirrorReceivables } = await import('../../modules/core/finance');
        await mirrorReceivables();
      } catch { /* non-fatal */ }
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Correct a mis-imported collection (soft delete) ──
  app.delete(`${prefix}/collections/:id`, async (c) => {
    try {
      await requireAccountsScope(c);
    } catch (e) { return scopeError(c, e); }
    try {
      await deleteCollection(c.req.param('id'));
      // Phase 5a dual-write: balances change on collection delete.
      try {
        const { mirrorReceivables } = await import('../../modules/core/finance');
        await mirrorReceivables();
      } catch { /* non-fatal */ }
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Customer contact master: phone/email/notes/region for any tracker viewer; opt-in accounts ──
  app.put(`${prefix}/customers/contact`, async (c) => {
    let me: any;
    try {
      me = await requireTrackerRead(c);
    } catch (e) { return scopeError(c, e); }
    const body = await readBody(c);
    const key = String((body as any)?.customerKey ?? '');
    const patch: Record<string, unknown> = {};
    const allowed = hasAccounts(me)
      ? ['phone', 'email', 'region', 'notes', 'whatsappOptIn']
      : ['phone', 'email', 'region', 'notes'];
    for (const field of allowed) {
      if (body && typeof body === 'object' && field in (body as any)) patch[field] = (body as any)[field];
    }
    try {
      const contact = await updateCustomerContact(key, patch, await actorName(c));
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true, contact });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Region map: review, dry-run and apply the Sales-master region ──
  // Any dashboard viewer may map regions (founder decision 2026-12-19).
  app.get(`${prefix}/customers/regions`, async (c) => {
    try { await requireTrackerRead(c); } catch (e) { return scopeError(c, e); }
    try {
      const url = new URL(c.req.url);
      return c.json(await regionMapState({
        page: Number(url.searchParams.get('page') || 1),
        limit: Number(url.searchParams.get('limit') || 50),
        q: url.searchParams.get('q') || '',
        status: url.searchParams.get('status') || 'needs_review',
      }));
    } catch (e) { return errorResponse(c, e); }
  });

  app.post(`${prefix}/customers/regions/remap`, async (c) => {
    try { await requireTrackerRead(c); } catch (e) { return scopeError(c, e); }
    const body = await readBody(c) as any;
    try {
      const report = await remapDebtorRegions({
        dryRun: body?.dryRun !== false,
        includeManual: !!body?.includeManual,
      });
      if (!report.dryRun && report.provenanceUpdated) notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true, report });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── CRM situation + promise + legacy remarks (sales or accounts) ──
  app.put(`${prefix}/customers/situation`, async (c) => {
    try {
      await requireTrackerRead(c);
    } catch (e) { return scopeError(c, e); }
    const body = await readBody(c);
    const key = String((body as any)?.customerKey ?? '');
    const patch: Record<string, unknown> = {};
    for (const field of ['situation', 'situationRemarks', 'promisedDays', 'promisedDate']) {
      if (body && typeof body === 'object' && field in (body as any)) patch[field] = (body as any)[field];
    }
    try {
      const contact = await updateCustomerSituation(key, patch, await actorName(c));
      // Phase 5b dual-write: structured promise converges in core.
      try {
        const { mirrorSituationPromise } = await import('../../modules/core/finance');
        await mirrorSituationPromise(key);
      } catch { /* non-fatal */ }
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true, contact });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Dated CRM remarks: append-only (sales or accounts) ──
  app.get(`${prefix}/customers/:customerKey/remarks`, async (c) => {
    try {
      await requireTrackerRead(c);
    } catch (e) { return scopeError(c, e); }
    try {
      return c.json({ remarks: await listCustomerRemarks(c.req.param('customerKey'), 100) });
    } catch (e) { return errorResponse(c, e); }
  });

  app.post(`${prefix}/customers/:customerKey/remarks`, async (c) => {
    try {
      await requireTrackerRead(c);
    } catch (e) { return scopeError(c, e); }
    const body = await readBody(c);
    try {
      const remark = await addCustomerRemark({
        customerKey: c.req.param('customerKey'),
        customerName: String((body as any)?.customerName ?? ''),
        remark: String((body as any)?.remark ?? ''),
        actor: await actorName(c),
      });
      // Phase 5b dual-write: parse the new remark into a promise row (or drop).
      try {
        const { mirrorRemarkPromise } = await import('../../modules/core/finance');
        await mirrorRemarkPromise(String((remark as any)?.id ?? ''));
      } catch { /* non-fatal */ }
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true, remark });
    } catch (e) { return errorResponse(c, e); }
  });

  // Accounts cleanup only: append-only means nobody edits history, but a wrong
  // entry can be soft-deleted by accounts.
  app.delete(`${prefix}/customers/:customerKey/remarks/:remarkId`, async (c) => {
    try {
      await requireAccountsScope(c);
    } catch (e) { return scopeError(c, e); }
    try {
      await deleteCustomerRemark(c.req.param('remarkId'), await actorName(c));
      // Phase 5b dual-write: deleted remarks leave core promises.
      try {
        const { mirrorRemarkPromise } = await import('../../modules/core/finance');
        await mirrorRemarkPromise(c.req.param('remarkId'));
      } catch { /* non-fatal */ }
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── TEMPORARY Top pins (2026-11-13): accounts-only pin/unpin. Drop with 0140. ──
  app.post(`${prefix}/top-picks`, async (c) => {
    try {
      await requireAccountsScope(c);
    } catch (e) { return scopeError(c, e); }
    const body = await readBody(c);
    try {
      const pick = await addTopPick(String((body as any)?.customerKey ?? ''), await actorName(c));
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true, pick });
    } catch (e) { return errorResponse(c, e); }
  });

  app.delete(`${prefix}/top-picks/:customerKey`, async (c) => {
    try {
      await requireAccountsScope(c);
    } catch (e) { return scopeError(c, e); }
    try {
      await removeTopPick(c.req.param('customerKey'));
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });

  // TEMPORARY Top-N size (2026-11-13): accounts-only shared config. Drop with 0140.
  app.put(`${prefix}/top-config`, async (c) => {
    try {
      await requireAccountsScope(c);
    } catch (e) { return scopeError(c, e); }
    const body = await readBody(c);
    try {
      const topN = await setTopN((body as any)?.topN);
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true, topN });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Complete customer statement (sales or accounts) ──
  // `?asOf=` rebuilds the statement at that date (same rules as the payload).
  app.get(`${prefix}/customers/:customerKey/ledger`, async (c) => {
    try {
      await requireTrackerRead(c);
    } catch (e) { return scopeError(c, e); }
    try {
      return c.json(await getCustomerLedger(c.req.param('customerKey'), {
        asOf: c.req.query('asOf') ?? null,
      }));
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Manual dry-run trigger (accounts); daily cron does this automatically ──
  app.post(`${prefix}/reminders/run`, async (c) => {
    let me: any;
    try {
      me = await requireAccountsScope(c);
    } catch (e) { return scopeError(c, e); }
    try {
      const report = await runReminderDryRun({
        trigger: 'manual',
        actor: me?.user?.name ?? me?.user?.email ?? 'accounts',
      });
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true, report });
    } catch (e) { return errorResponse(c, e); }
  });

  // ── Invoice PDF attachments (bulk-zip + manual; Worker-only) ──
  // Reads: any tracker viewer. Writes: accounts only.
  app.get(`${prefix}/invoices/:id/attachments`, async (c) => {
    try { await requireTrackerRead(c); } catch (e) { return scopeError(c, e); }
    try {
      return c.json({ attachments: await listInvoiceAttachments(c.req.param('id')) });
    } catch (e) { return errorResponse(c, e); }
  });

  app.post(`${prefix}/invoices/:id/attachment`, async (c) => {
    try { await requireAccountsScope(c); } catch (e) { return scopeError(c, e); }
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    let form: FormData;
    try { form = await c.req.formData(); } catch { return c.json({ error: 'Expected multipart/form-data' }, 400); }
    const file = form.get('file');
    if (!(file instanceof File)) return c.json({ error: 'file field required' }, 400);
    const mime = file.type || 'application/pdf';
    if (mime !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      return c.json({ error: 'Invoice attachment must be a PDF file' }, 400);
    }
    if (file.size > 20 * 1024 * 1024) return c.json({ error: 'File too large (max 20MB)' }, 413);
    if (file.size <= 0) return c.json({ error: 'Empty file' }, 400);
    const invoiceId = c.req.param('id');
    const key = `inv/${String(invoiceId).replace(/[^A-Za-z0-9_-]/g, '_')}/${crypto.randomUUID()}.pdf`;
    await c.env.CHAT_FILES.put(key, await file.arrayBuffer(), {
      metadata: { name: file.name, type: mime, invoice: invoiceId },
    });
    try {
      const row = await addInvoiceAttachment({
        invoiceId, fileName: file.name.slice(0, 200), mime, size: file.size,
        kvKey: key, source: 'manual', uploadedBy: await actorName(c),
      });
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true, attachment: row }, 201);
    } catch (e) {
      try { await c.env.CHAT_FILES.delete(key); } catch { /* orphan bytes */ }
      return errorResponse(c, e);
    }
  });

  // Bulk ZIP import, step 1 (planning): the dashboard unzips locally (browser)
  // and POSTs `{ files: [fileName...] }`. Matching is FY + trailing number
  // (serials restart every FY, so the number alone is not unique);
  // ambiguous/unmapped entries are reported for manual follow-up — the client
  // then uploads only the matched PDFs one by one to the single-attach route
  // above. Server-side zip parsing is avoided on purpose (Worker-safe).
  app.post(`${prefix}/invoices/plan-zip`, async (c) => {
    try { await requireAccountsScope(c); } catch (e) { return scopeError(c, e); }
    const body = await readBody(c);
    const files = Array.isArray((body as any)?.files) ? (body as any).files : [];
    if (files.length === 0) return c.json({ error: 'files[] required (unzip the archive in the browser first)' }, 400);
    if (files.length > 2000) return c.json({ error: 'Too many files (max 2000)' }, 400);
    try {
      const plan = await planZipMatches(
        files.slice(0, 2000).map((f: any) => ({ fileName: String(typeof f === 'string' ? f : f?.fileName ?? '').slice(0, 200) })),
      );
      return c.json({ ok: true, ...plan });
    } catch (e) { return errorResponse(c, e); }
  });

  // Serve PDF bytes by attachment id (never exposes raw KV keys). Open bearer
  // URL like /api/crm/files/:id so View/Download links just work.
  app.get(`${prefix}/invoice-files/:id`, async (c) => {
    try { await requireTrackerRead(c); } catch (e) { return scopeError(c, e); }
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    const { deps } = await import('../context');
    const { prisma } = deps();
    const row: any = await (prisma as any).debtorInvoiceAttachment.findUnique({
      where: { id: c.req.param('id') ?? '' },
    }).catch(() => null);
    if (!row?.kvKey) return c.json({ error: 'Attachment not found' }, 404);
    const obj = await c.env.CHAT_FILES.getWithMetadata(String(row.kvKey), 'arrayBuffer');
    if (obj.value === null) return c.json({ error: 'File not found' }, 404);
    const headers = new Headers();
    headers.set('Content-Type', 'application/pdf');
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    if (String(c.req.query('download') || '') === '1') {
      headers.set('Content-Disposition', `attachment; filename="${String(row.fileName || 'invoice.pdf').replace(/["\\]/g, '')}"`);
    }
    return new Response(obj.value, { headers });
  });

  app.delete(`${prefix}/attachments/:id`, async (c) => {
    try { await requireAccountsScope(c); } catch (e) { return scopeError(c, e); }
    try {
      const { kvKey } = await deleteInvoiceAttachment(c.req.param('id'));
      if (c.env.CHAT_FILES && kvKey) {
        try { await c.env.CHAT_FILES.delete(String(kvKey)); } catch { /* best-effort */ }
      }
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true });
    } catch (e) { return errorResponse(c, e); }
  });
}
