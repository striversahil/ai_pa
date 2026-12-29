// ─────────────────────────────────────────────────────────────────────────────
// routes/sales-products.ts — Sales → Products encyclopedia (Sales dashboard).
// Worker-only (Express is frozen — no Express mirror).
//
// Read-only: catalogue identity, every spec, resolved required specs per type
// and attachment counts. No rates, no pricing and no management rule formulas.
// Any approved Sales workspace login (telecalling / sales-head / sales / root)
// may read; writes stay on Product Line's capability-gated routes. Product
// media preview/download rides the shared attachment read gate, which admits
// the same Sales audience read-only.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { isApproved, adminScopeError, type Bindings } from '../context';
import { AuthError, ScopeKeys } from '../../modules/auth/types';
import { requireViewer } from '../viewer';
import { writeError } from './product-line-guards';
import { getSalesEncyclopedia } from '../../automations/product-line/sales-encyclopedia';

async function requireSalesProductsRead(c: any): Promise<void> {
  const me: any = await requireViewer(c);
  if (!isApproved(me) && !me?.isAdmin && !me?.isRoot) {
    throw new AuthError('FORBIDDEN', 'Approved sales access required', 403);
  }
  if (me?.isAdmin || me?.isRoot) return;
  const scopes: string[] = ((me?.scopes ?? []) as string[]).map((s) => String(s).toLowerCase());
  const ok = scopes.includes(ScopeKeys.SalesHead) || scopes.includes(ScopeKeys.Telecalling) || scopes.includes(ScopeKeys.Sales);
  if (!ok) throw new AuthError('FORBIDDEN', "Requires 'telecalling' or Sales access", 403);
}

export function registerSalesProductRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/sales/products', async (c) => {
    try { await requireSalesProductsRead(c); } catch (e) { return adminScopeError(c, e); }
    try { return c.json(await getSalesEncyclopedia()); } catch (e) { return writeError(c, e); }
  });
}
