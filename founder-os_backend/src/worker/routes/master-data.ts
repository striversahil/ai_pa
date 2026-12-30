// ─────────────────────────────────────────────────────────────────────────────
// routes/master-data.ts — Customer master (Zoho customer book) API.
//
// Worker-only: Express is frozen (founder decision), so there is no mirror.
// The list pages in SQL (`/customers`, `/summary`, `/duplicates`, `/export`
// below — founder paging standard 2026-11-21); the workspace data endpoint
// now serves only the whole-book summary. This module also owns the detail
// read and every write.
//
// Access:
//   read    → `master-data` (dashboard grant), `enquiry-tracker` (the sales
//             board the table is embedded in), or sales-head / root
//   edit    → a user the sales-head appointed (`master-data-edit` direct scope)
//             or sales-head / root
//   appoint → sales-head / root only
//   create  → sales-head / root only (manual new client); the sales desk
//             raises a ClientAccountRequest that a team lead / sales-head approves
//   import  → ROOT ONLY (2026-12-10: data transfer is a root capability)
//   export  → ROOT ONLY (plus the field picker endpoint)
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { authStore, notifyLive, LiveEvent, type Bindings } from '../context';
import { AuthError } from '../../modules/auth/types';
import {
 getCustomerDetail, updateCustomer, deleteCustomer, setDuplicateReview, importMasterData,
 getAllowedTypeBases, MasterDataError, type Actor,
} from '../../modules/master-data/service';
import {
 getCustomerExtraSchema, getCustomerTypeSchemas, saveCustomerTypeSchema, deleteCustomerTypeSchema,
} from '../../modules/master-data/customer-schema-service';
import {
  canEditMaster, canViewMaster, hasSalesDashboardAccess, isMasterManager, isSalesHead, listEditors, setEditor,
} from '../../modules/master-data/editors';
import type { CreateCustomerInput, CustomerPatch, DuplicateReview } from '../../modules/master-data/types';
import { createCustomer } from '../../modules/master-data/create';
import { listUnitsForCustomers } from '../../modules/master-data/units';
import {
  exportCustomers, getMasterSummary, listCustomersPaged, listDuplicateRows, parseCustomerFilters,
} from '../../modules/master-data/list-query';
import { getLedgerForMaster, getOutstandingForMaster, outstandingIndex, saveSituationForMaster } from '../../modules/master-data/outstanding';
import { requireRecordEdit, requireRecordView } from './master-data-access';
import { registerMasterDataAddressRoutes } from './master-data-addresses';
import { registerMasterDataUnitRoutes } from './master-data-units';
import { buildCustomerExport, exportFilename, exportFormat } from '../../modules/master-data/export';
import { exportFieldOptions, exportNeeds, resolveExportFields } from '../../modules/master-data/export-fields';
import { parsePageQuery } from '../../shared/paging';
import { requireViewer } from '../viewer';
import { readBody, writeError } from '../http';
function actorOf(me: any): Actor {
  return { id: String(me?.user?.id ?? ''), name: String(me?.user?.name ?? me?.user?.email ?? '') };
}
function fail(c: any, e: unknown) {
  return writeError(c, e, 'request failed', { rethrowUnknown: true });
}
async function requireView(c: any) {
  const me = await requireViewer(c);
  if (!canViewMaster(me)) throw new AuthError('FORBIDDEN', "Requires 'master-data' permission", 403);
  return me;
}
async function requireEdit(c: any) {
  const me = await requireView(c);
  if (!canEditMaster(me)) {
    throw new AuthError('FORBIDDEN', 'Only appointed customer-master editors can change records', 403);
  }
  return me;
}
async function requireManager(c: any) {
  const me = await requireViewer(c);
  if (!isMasterManager(me)) throw new AuthError('FORBIDDEN', 'sales-head or root only', 403);
  return me;
}
/** Root only — export/import are data-transfer capabilities (founder decision
 *  2026-12-10), not editor/manager powers. */
async function requireRoot(c: any) {
  const me = await requireViewer(c);
  if (!me.isRoot) throw new AuthError('FORBIDDEN', 'root only', 403);
  return me;
}
/** Customer Location edit / import: linked quotes, estimates and orders moved region. */
function notifyRegionDerived(c: any, id: string) {
  for (const type of ['core-quotes', 'estimates', 'crm']) notifyLive(c, { type, action: 'region', id });
  notifyLive(c, { type: LiveEvent.Telecalling });
}const requireOutstandingView = requireRecordView;
const requireOutstandingEdit = requireRecordEdit;
export function registerMasterDataRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── Paged list (founder paging standard 2026-11-21) ──────────────────────
  // ?page&limit&q + region/status/pipeline/typeBase/state/district/subArea/
  // owner/duplicates/hasEmail|hasPhone|hasGstin|hasPincode + sort/dir.
  app.get('/api/master-data/customers', async (c) => {
    try {
      await requireView(c);
      const get = (k: string) => c.req.query(k);
      return c.json(await listCustomersPaged(parsePageQuery(get), parseCustomerFilters(get)));
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Header, region tabs, KPI tiles + filter options (COUNT/GROUP BY) ─────
  app.get('/api/master-data/summary', async (c) => {
    try {
      await requireView(c);
      return c.json(await getMasterSummary(
        String(c.req.query('region') ?? ''),
        String(c.req.query('state') ?? ''),
        String(c.req.query('country') ?? ''),
      ));
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── State / city picker vocabulary (2026-12-11) ─────────────────────────
  // The manual New client form, the enquiry new-account request and the
  // record drawer must offer the SAME values the book holds, so state/city
  // are selection fields instead of free text. Any signed-in viewer may read
  // it: the enquiry form is used by agents without a Customer Master grant.
  // ── Duplicate review rows for a region (grouped + paged in the tab) ──────
  app.get('/api/master-data/duplicates', async (c) => {
    try {
      await requireView(c);
      return c.json({ rows: await listDuplicateRows(String(c.req.query('region') ?? '')) });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Export field registry (root only): groups, labels and the historical
  //  default selection. The UI never hardcodes this list.
  app.get('/api/master-data/export/fields', async (c) => {
    try {
      await requireRoot(c);
      return c.json(exportFieldOptions());
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Multi-format export: every row the current filters match (a download).
  // Root only. `fields` = the picker's selected keys (omitted = the historical
  // 22-column projection). Extra columns are read/joined only when requested.
  app.get('/api/master-data/export', async (c) => {
    try {
      await requireRoot(c);
      const get = (k: string) => c.req.query(k);
      const { keys, unknown } = resolveExportFields(get('fields'));
      if (unknown.length) {
        return c.json({ error: 'Unknown export field(s): ' + unknown.join(', ') }, 400);
      }
      const format = exportFormat(get('format'));
      const needs = exportNeeds(keys);
      const rows = await exportCustomers(parseCustomerFilters(get), parsePageQuery(get).q, needs);
      if (needs.outstanding) {
        const index = await outstandingIndex(rows);
        for (const row of rows) row.outstanding = index.get(row.id) ?? null;
      }
      if (needs.units) {
        const units = await listUnitsForCustomers(rows.map((r) => r.id));
        for (const row of rows) row.units = units.get(row.id) ?? [];
      }
      const built = buildCustomerExport(rows, format, keys);
      return c.body(built.body, 200, {
        'Content-Type': built.contentType,
        'Content-Disposition': `attachment; filename="${exportFilename(format)}"`,
        'Cache-Control': 'no-store',
        'X-Export-Rows': String(rows.length),
      });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Business outstanding (drawer section + live account) ─────────────────
  // Read: master viewers, or the agent whose phone is on this record right now.
  app.get('/api/master-data/customers/:id/outstanding', async (c) => {
    try {
      await requireOutstandingView(c, c.req.param('id'));
      return c.json(await getOutstandingForMaster(c.req.param('id')));
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get('/api/master-data/customers/:id/ledger', async (c) => {
    try {
      await requireOutstandingView(c, c.req.param('id'));
      return c.json(await getLedgerForMaster(c.req.param('id'), c.req.query('asOf') ?? null));
    } catch (e) {
      return fail(c, e);
    }
  });

  app.put('/api/master-data/customers/:id/situation', async (c) => {
    try {
      const me = await requireOutstandingEdit(c, c.req.param('id'));
      const body = await readBody(c);
      const result = await saveSituationForMaster(c.req.param('id'), (body ?? {}) as Record<string, unknown>, actorOf(me).name);
      notifyLive(c, { type: LiveEvent.Debtors });
      return c.json({ ok: true, ...result });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Detail (drawer) ───────────────────────────────────────────────────────
  app.get('/api/master-data/customers/:id', async (c) => {
    try {
      await requireView(c);
      const customer = await getCustomerDetail(c.req.param('id'));
      return c.json({ customer });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Allowed client-type bases (drawer dropdown; view-gated so appointed
  //  editors can see the sales-head's vocabulary). Writes stay manager-only
  //  in the Controller's client-type-rules endpoint.
  app.get('/api/master-data/type-bases', async (c) => {
    try {
      const me = await requireViewer(c);
      if (!canViewMaster(me) && !hasSalesDashboardAccess(me)) {
        throw new AuthError('FORBIDDEN', "Requires 'master-data' permission", 403);
      }
      const bases = await getAllowedTypeBases();
      return c.json({ bases });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Additional-information schemas (Controller-owned, one per client type) ─
  // ?types=a,b → the drawer's UNION schema (view). No query → the full
  // Controller config. Writes are sales-head/root only.
  app.get('/api/master-data/customer-schema', async (c) => {
    try {
      await requireView(c);
      const types = c.req.query('types');
      if (types !== undefined) return c.json(await getCustomerExtraSchema(types));
      return c.json({ types: await getCustomerTypeSchemas() });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.put('/api/master-data/customer-schema/:type', async (c) => {
    try {
      const me = await requireManager(c);
      const body = await readBody(c);
      const schema = await saveCustomerTypeSchema(c.req.param('type'), body || {}, actorOf(me));
      notifyLive(c, { type: LiveEvent.MasterData, schema: schema.typeKey });
      return c.json({ schema });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.delete('/api/master-data/customer-schema/:type', async (c) => {
    try {
      const me = await requireManager(c);
      const result = await deleteCustomerTypeSchema(c.req.param('type'), actorOf(me));
      notifyLive(c, { type: LiveEvent.MasterData, schema: result.typeKey, deleted: true });
      return c.json(result);
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Record edit (appointed editors + managers) ────────────────────────────
  app.patch('/api/master-data/customers/:id', async (c) => {
    try {
      const me = await requireEdit(c);
      const body = await readBody(c);
      const customer = await updateCustomer(
        c.req.param('id'),
        body as CustomerPatch,
        actorOf(me),
        isMasterManager(me),
      );
      notifyLive(c, { type: LiveEvent.MasterData, id: customer.id });
      if (body && ('state' in body || 'district' in body)) notifyRegionDerived(c, customer.id);
      return c.json({ customer });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Address-only edit (everyone with Sales dashboard access) ──────────────
  // Split into its own module (master-data-addresses.ts) to keep this route
  // file under the 400-line threshold; the SO inherits these at Accept.
  registerMasterDataAddressRoutes(app);
  registerMasterDataUnitRoutes(app);

  // ── Manual new client (sales-head / root only; agents raise a request) ────
  app.post('/api/master-data/customers', async (c) => {
    try {
      const me = await requireManager(c);
      const body = await readBody(c);
      const customer = await createCustomer((body ?? {}) as CreateCustomerInput, actorOf(me));
      notifyLive(c, { type: LiveEvent.MasterData, id: customer.id, created: true });
      return c.json({ customer }, 201);
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Record delete (sales-head only — even root delegates here) ─────────────
  app.delete('/api/master-data/customers/:id', async (c) => {
    try {
      const me = await requireManager(c);
      if (!isSalesHead(me)) throw new MasterDataError('only the sales-head can delete clients', 403);
      const result = await deleteCustomer(c.req.param('id'), actorOf(me), isSalesHead(me));
      notifyLive(c, { type: LiveEvent.MasterData, id: result.id, deleted: true });
      return c.json(result);
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Duplicate review (mark a whole group) ─────────────────────────────────
  app.patch('/api/master-data/duplicates/:group', async (c) => {
    try {
      const me = await requireEdit(c);
      const body = await readBody(c);
      const result = await setDuplicateReview(
        c.req.param('group'),
        String(body?.review ?? 'open') as DuplicateReview,
        actorOf(me),
      );
      notifyLive(c, { type: LiveEvent.MasterData, group: result.group, review: result.review });
      return c.json(result);
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Bulk re-import (root only) — a matching id overwrites what the file
  //  carries; business history, call logs and receivables are never touched.
  app.post('/api/master-data/import', async (c) => {
    try {
      const me = await requireRoot(c);
      let json: unknown;
      try {
        json = await c.req.json();
      } catch {
        return c.json({ error: 'Expected a JSON body (the master extract file)' }, 400);
      }
      const result = await importMasterData(json, actorOf(me));
      notifyLive(c, { type: LiveEvent.MasterData, import: true });
      notifyRegionDerived(c, 'import');
      return c.json(result);
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Editor appointments (sales-head appoints individuals) ─────────────────
  app.get('/api/master-data/editors', async (c) => {
    try {
      await requireManager(c);
      const editors = await listEditors(authStore(c));
      return c.json({ editors });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.put('/api/master-data/editors/:userId', async (c) => {
    try {
      const me = await requireManager(c);
      const body = await readBody(c);
      const canEdit = body?.canEdit === true;
      const entry = await setEditor(authStore(c), c.req.param('userId'), canEdit, actorOf(me));
      notifyLive(c, { type: LiveEvent.MasterData, editor: entry.userId, canEdit });
      return c.json({ editor: entry });
    } catch (e) {
      return fail(c, e);
    }
  });

  // ── Viewer capabilities (the UI hides what the server would reject) ───────
  app.get('/api/master-data/capabilities', async (c) => {
    try {
      const me = await requireView(c);
      return c.json({
        canEdit: canEditMaster(me),
        canEditAddresses: canEditMaster(me) || hasSalesDashboardAccess(me),
        canAppoint: isMasterManager(me),
        canCreate: isMasterManager(me),
        canImport: !!me.isRoot,
        canExport: !!me.isRoot,
        canDelete: isSalesHead(me),
      });
    } catch (e) {
      return fail(c, e);
    }
  });
}
