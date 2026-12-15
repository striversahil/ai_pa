// ─────────────────────────────────────────────────────────────────────────────
// routes/stock.ts — Stock API on the Product Line catalogue. Worker-only.
//
// Reads are `stock`-scoped too (the workspace is scope-gated): the sheet, one
// variant, the movement ledger, the catalogue picker and the overview. Writes
// are `stock`-scoped (root/admin bypass). Legacy /backfill is retired — 0193
// copied the old book aside and Stock no longer accepts invented items.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { adminScopeError, notifyLive, LiveEvent, type Bindings } from '../context';
import { AuthError } from '../../modules/auth/types';
import { getViewerMe } from '../viewer';
import { readBody } from '../http';
import { getStockCatalog } from '../../automations/stock/catalog';
import { createStockItem, updateStockItem } from '../../automations/stock/items';
import { listLocations, createLocation, updateLocation, assertLocationUsable } from '../../automations/stock/locations';
import { postMovements, approveMovement, voidMovement, reserveStock, releaseReservation } from '../../automations/stock/movements';
import { recalcStock } from '../../automations/stock/recalc';
import { exportItems, getItemDetail, getOverview, listItems, listMovements, parseItemQuery, parseMovementQuery } from '../../automations/stock/service';

async function requireStockScope(c: any): Promise<void> {
  const me = await getViewerMe(c);
  if (!me) throw new AuthError('UNAUTHENTICATED', 'Authentication required', 401);
  if (me.isAdmin) return;
  const scopes = (me as any).scopes ?? [];
  if (!scopes.includes('stock')) throw new AuthError('FORBIDDEN', "Requires 'stock' permission", 403);
}

function writeError(c: any, e: any) {
  const msg = String(e?.message ?? 'write failed');
  if (/already exists/i.test(msg)) return c.json({ error: msg.slice(0, 300) }, 409);
  if (/not found/i.test(msg)) return c.json({ error: msg.slice(0, 300) }, 404);
  if (/required|must be|YYYY-MM-DD|different locations|locked|inactive|cannot be voided/i.test(msg)) {
    return c.json({ error: msg.slice(0, 300) }, 400);
  }
  return c.json({ error: msg.slice(0, 300) }, 400);
}

async function actorOf(c: any): Promise<{ name: string; id: string }> {
  const me = await getViewerMe(c);
  const u = (me as any)?.user ?? {};
  return { name: String(u.name || u.email || ''), id: String(u.id || '') };
}

/** The batch + reaction context the stock write paths need (commitWith). */
function commitCtx(c: any) {
  return { env: c.env, waitUntil: c.executionCtx?.waitUntil?.bind(c.executionCtx) };
}

const csvCell = (v: unknown): string => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function registerStockRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // ── reads ─────────────────────────────────────────────────────────────────
  app.get('/api/stock/overview', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    return c.json(await getOverview());
  });

  app.get('/api/stock/catalog', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    return c.json(await getStockCatalog());
  });

  app.get('/api/stock/items', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    try { return c.json(await listItems(parseItemQuery(new URL(c.req.url)))); }
    catch (e: any) { return writeError(c, e); }
  });

  app.get('/api/stock/items/:id', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    try { return c.json(await getItemDetail(c.req.param('id') ?? '')); }
    catch (e: any) { return writeError(c, e); }
  });

  app.get('/api/stock/movements', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    try { return c.json(await listMovements(parseMovementQuery(new URL(c.req.url)))); }
    catch (e: any) { return writeError(c, e); }
  });

  app.get('/api/stock/locations', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    return c.json({ rows: await listLocations() });
  });

  app.get('/api/stock/export', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const rows = await exportItems(parseItemQuery(new URL(c.req.url)));
      const head = ['SKU', 'Product', 'Specs', 'Category', 'Unit', 'On hand', 'Reserved', 'Available', 'Avg cost',
        'Value', 'Reorder', 'Max', 'To order', 'Status', 'Last move', 'Missing specs'];
      const body = rows.map((r) => [r.sku, r.productName, r.specLabel, r.category, r.unit, r.onHand, r.reserved,
        r.available, r.avgCost, r.stockValue, r.reorderLevel, r.maxLevel, r.pendingToOrder, r.status,
        r.lastMoveDay, r.missingSpecs.join(' ')]);
      const csv = [head, ...body].map((cols) => cols.map(csvCell).join(',')).join('\n');
      return c.body(csv, 200, {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="stock-${new Date().toISOString().slice(0, 10)}.csv"`,
      });
    } catch (e: any) { return writeError(c, e); }
  });

  // ── item writes ───────────────────────────────────────────────────────────
  app.post('/api/stock/items', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const actor = await actorOf(c);
      const row = await createStockItem(await readBody(c), actor.name);
      notifyLive(c, { type: LiveEvent.Stock });
      return c.json(row, 201);
    } catch (e: any) { return writeError(c, e); }
  });

  app.patch('/api/stock/items/:id', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const row = await updateStockItem(c.req.param('id') ?? '', await readBody(c));
      notifyLive(c, { type: LiveEvent.Stock });
      return c.json(row);
    } catch (e: any) { return writeError(c, e); }
  });

  // ── movements ─────────────────────────────────────────────────────────────
  app.post('/api/stock/movements', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const actor = await actorOf(c);
      const result = await postMovements(await readBody(c), actor, commitCtx(c));
      notifyLive(c, { type: LiveEvent.Stock });
      return c.json(result, 201);
    } catch (e: any) { return writeError(c, e); }
  });

  app.post('/api/stock/movements/:id/approve', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const actor = await actorOf(c);
      const out = await approveMovement(c.req.param('id') ?? '', actor, commitCtx(c));
      notifyLive(c, { type: LiveEvent.Stock });
      return c.json(out);
    } catch (e: any) { return writeError(c, e); }
  });

  app.delete('/api/stock/movements/:id', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    try {
      await voidMovement(c.req.param('id') ?? '', await actorOf(c), commitCtx(c));
      notifyLive(c, { type: LiveEvent.Stock });
      return c.json({ ok: true });
    } catch (e: any) { return writeError(c, e); }
  });

  // ── locations ─────────────────────────────────────────────────────────────
  app.post('/api/stock/locations', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const row = await createLocation(await readBody(c));
      notifyLive(c, { type: LiveEvent.Stock });
      return c.json(row, 201);
    } catch (e: any) { return writeError(c, e); }
  });

  app.patch('/api/stock/locations/:id', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const body = await readBody(c);
      if (body?.active === false) await assertLocationUsable(c.req.param('id') ?? '');
      await updateLocation(c.req.param('id') ?? '', body);
      notifyLive(c, { type: LiveEvent.Stock });
      return c.json({ ok: true });
    } catch (e: any) { return writeError(c, e); }
  });

  // ── reservations ──────────────────────────────────────────────────────────
  app.post('/api/stock/reserve', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const actor = await actorOf(c);
      const row = await reserveStock(await readBody(c), actor);
      notifyLive(c, { type: LiveEvent.Stock });
      return c.json(row, 201);
    } catch (e: any) { return writeError(c, e); }
  });

  app.post('/api/stock/reserve/:id/:mode', async (c) => {
    try { await requireStockScope(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const actor = await actorOf(c);
      const mode = c.req.param('mode') === 'consumed' ? 'consumed' : 'released';
      await releaseReservation(c.req.param('id') ?? '', mode, actor);
      notifyLive(c, { type: LiveEvent.Stock });
      return c.json({ ok: true, mode });
    } catch (e: any) { return writeError(c, e); }
  });

  // ── repair hatch (root/admin only) ────────────────────────────────────────
  app.post('/api/stock/recalc', async (c) => {
    try {
      const me = await getViewerMe(c);
      if (!me) throw new AuthError('UNAUTHENTICATED', 'Authentication required', 401);
      if (!me.isAdmin) throw new AuthError('FORBIDDEN', 'Requires admin', 403);
    } catch (e) { return adminScopeError(c, e); }
    try {
      const report = await recalcStock();
      notifyLive(c, { type: LiveEvent.Stock });
      return c.json(report);
    } catch (e: any) { return writeError(c, e); }
  });
}
