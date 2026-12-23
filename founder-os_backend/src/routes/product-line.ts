import { Router } from 'express';
import { prisma } from '../shared/prisma';
import { asyncHandler } from '../middleware/asyncHandler';
import { requireUser } from '../modules/auth/service';
import { AuthError } from '../modules/auth/types';
import { PrismaAuthStore } from '../modules/auth/store-prisma';
import {
  canReadCatalogue, canWriteCatalogue, catalogueCapability, isFullCatalogue,
  type CatalogueCapability,
} from '../automations/product-line/capability';
import {
  createProduct, updateProduct, deleteProduct,
  createGuide, updateGuide, deleteGuide,
  createVendor, updateVendor, deleteVendor,
  createRate, updateRate, setRateActive, deleteRate,
} from '../automations/product-line/update';

// Legacy Express alt-runtime subset (Express is frozen): the same tiered
// capability gates as the Worker for these older routes. The newer Product
// Line panel/import/batch/Sales Rate/request/price-chat/category endpoints are
// Worker-only by policy — do not mirror them here.

void prisma;

const router = Router();
const store = new PrismaAuthStore(prisma);

type Gate = 'read' | 'write' | 'full';
const requireCatalogue = (mode: Gate) => asyncHandler(async (req: any, res: any, next: any) => {
  try {
    const me = await requireUser(store as any, req.headers.cookie || null);
    if (mode === 'full') {
      if (!isFullCatalogue(me)) {
        throw new AuthError('FORBIDDEN', 'Management Panel (or product-line) access required', 403);
      }
      req.catalogueCap = 'full';
    } else if (mode === 'read') {
      if (!canReadCatalogue(me)) {
        throw new AuthError('FORBIDDEN', "Requires 'product-line', 'procurement' or 'enquiry-management' permission", 403);
      }
    } else {
      if (!canWriteCatalogue(me)) {
        throw new AuthError('FORBIDDEN', 'Requires product-line, procurement or Management Panel access', 403);
      }
      req.catalogueCap = catalogueCapability(me);
    }
    next();
  } catch (e) {
    if (e instanceof AuthError) return res.status(e.status).json({ error: e.message });
    throw e;
  }
});
const capOf = (req: any): CatalogueCapability => (req.catalogueCap === 'restricted' ? 'restricted' : 'full');

// Mirror of worker/routes/product-line-guards.ts#writeError — keep the two in
// step (Express is the frozen alt runtime, same messages).
const writeError = (res: any, e: any) => {
  const raw = e && typeof e === 'object' && 'message' in e ? (e as any).message : e;
  const msg = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || 'write failed';
  if (/already exists/i.test(msg)) return res.status(409).json({ error: msg });
  const nn = msg.match(/NOT NULL constraint failed:\s*[\w"]+\.([\w"]+)/i);
  if (nn) return res.status(400).json({ error: `${nn[1]} is required (${msg})` });
  const uq = msg.match(/UNIQUE constraint failed:\s*[\w"]+\.([\w"]+)/i);
  if (uq) return res.status(409).json({ error: `this ${uq[1]} already exists (${msg})` });
  if (/no such table|no such column/i.test(msg)) return res.status(503).json({ error: `database not ready — ${msg}` });
  res.status(400).json({ error: msg });
};

router.get('/products/:id', requireCatalogue('read'), asyncHandler(async (req, res) => {
  try {
    const { getProductDetail } = await import('../automations/product-line/service');
    res.json(await getProductDetail(String(req.params.id)));
  } catch (e: any) {
    res.status(404).json({ error: String(e?.message ?? 'not found').slice(0, 300) });
  }
}));

router.get('/photos', (_req, res) => res.status(501).json({ error: 'Photo storage is only available on the Cloudflare Worker runtime' }));
router.post('/photos', (_req, res) => res.status(501).json({ error: 'Photo upload is only available on the Cloudflare Worker runtime' }));

router.post('/products', requireCatalogue('full'), asyncHandler(async (req, res) => {
  try { res.status(201).json(await createProduct(req.body || {})); }
  catch (e: any) { writeError(res, e); }
}));
router.patch('/products/:id', requireCatalogue('write'), asyncHandler(async (req: any, res) => {
  try { res.json(await updateProduct(String(req.params.id), req.body || {}, capOf(req))); }
  catch (e: any) { writeError(res, e); }
}));
router.delete('/products/:id', requireCatalogue('full'), asyncHandler(async (req, res) => {
  try { res.json(await deleteProduct(String(req.params.id))); }
  catch (e: any) { writeError(res, e); }
}));
router.post('/guide', requireCatalogue('write'), asyncHandler(async (req: any, res) => {
  try { res.status(201).json(await createGuide(req.body || {}, undefined, capOf(req))); }
  catch (e: any) { writeError(res, e); }
}));
router.patch('/guide/:id', requireCatalogue('write'), asyncHandler(async (req: any, res) => {
  try { res.json(await updateGuide(String(req.params.id), req.body || {}, undefined, capOf(req))); }
  catch (e: any) { writeError(res, e); }
}));
router.delete('/guide/:id', requireCatalogue('write'), asyncHandler(async (req: any, res) => {
  try { res.json(await deleteGuide(String(req.params.id), capOf(req))); }
  catch (e: any) { writeError(res, e); }
}));
router.post('/vendors', requireCatalogue('write'), asyncHandler(async (req, res) => {
  try { res.status(201).json(await createVendor(req.body || {})); }
  catch (e: any) { writeError(res, e); }
}));
router.patch('/vendors/:id', requireCatalogue('write'), asyncHandler(async (req, res) => {
  try { res.json(await updateVendor(String(req.params.id), req.body || {})); }
  catch (e: any) { writeError(res, e); }
}));
router.delete('/vendors/:id', requireCatalogue('write'), asyncHandler(async (req, res) => {
  try { res.json(await deleteVendor(String(req.params.id))); }
  catch (e: any) { writeError(res, e); }
}));
router.post('/rates', requireCatalogue('write'), asyncHandler(async (req, res) => {
  try { res.status(201).json(await createRate(req.body || {})); }
  catch (e: any) { writeError(res, e); }
}));
router.patch('/rates/:id', requireCatalogue('write'), asyncHandler(async (req, res) => {
  try {
    const body = (req.body || {}) as any;
    if (body?.active !== undefined && Object.keys(body).length === 1) {
      res.json(await setRateActive(String(req.params.id), body.active !== false));
    } else {
      res.json(await updateRate(String(req.params.id), body));
    }
  } catch (e: any) { writeError(res, e); }
}));
// Hard delete: the quote row is gone completely.
router.delete('/rates/:id', requireCatalogue('write'), asyncHandler(async (req, res) => {
  try { res.json(await deleteRate(String(req.params.id))); }
  catch (e: any) { writeError(res, e); }
}));

export default router;
