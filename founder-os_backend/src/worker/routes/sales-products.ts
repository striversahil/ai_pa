// routes/sales-products.ts — Sales → Products encyclopedia (Sales dashboard).
// Worker-only (Express is frozen — no Express mirror).
import type { Hono } from 'hono';
import { adminScopeError, type Bindings } from '../context';
import { writeError } from './product-line-guards';
import { getSalesEncyclopedia } from '../../automations/product-line/sales-encyclopedia';
import { requireSalesRead } from './sales-read-access';

export function registerSalesProductRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/sales/products', async (c) => {
    try { await requireSalesRead(c); } catch (e) { return adminScopeError(c, e); }
    try { return c.json(await getSalesEncyclopedia()); } catch (e) { return writeError(c, e); }
  });
}
