// Express legacy mirror — DM taskbar/roster/template/Controller routes retired.
// Kept only for the ADS registry + historical metrics series.
import { Router } from 'express';
import { prisma } from '../shared/prisma';
import { asyncHandler } from '../middleware/asyncHandler';
import { requireScope, getMe } from '../modules/auth/service';
import { AuthError } from '../modules/auth/types';
import { PrismaAuthStore } from '../modules/auth/store-prisma';
import { getDigitalMarketingMetricsSeries } from '../automations/digital-marketing/metrics';
import { getDigitalMarketingAds, createAd, updateAd, deleteAd } from '../automations/digital-marketing/ads';

void prisma;

const router = Router();
const store = new PrismaAuthStore(prisma);
const misGuard = asyncHandler(async (req, res, next) => {
  try {
    await requireScope(store as any, req.headers.cookie || null, 'admin');
    next();
  } catch (e) {
    if (e instanceof AuthError) return res.status(e.status).json({ error: e.message });
    throw e;
  }
});

router.get('/metrics-series', asyncHandler(async (req, res) => {
  try { res.json(await getDigitalMarketingMetricsSeries((req.query as any)?.days)); }
  catch (e: any) { res.status(400).json({ error: e?.message ?? 'series failed' }); }
}));

router.get('/ads', asyncHandler(async (_req, res) => {
  try { res.json(await getDigitalMarketingAds()); }
  catch (e: any) { res.status(400).json({ error: e?.message ?? 'ads failed' }); }
}));

router.post('/ads', asyncHandler(async (req, res) => {
  const me = await getMe(store as any, req.headers.cookie || null).catch(() => null);
  const actor = (me as any)?.user?.name ?? (me as any)?.user?.email ?? null;
  try { res.status(201).json(await createAd(req.body || {}, actor)); }
  catch (e: any) { res.status(400).json({ error: e?.message ?? 'create failed' }); }
}));

router.patch('/ads/:id', asyncHandler(async (req, res) => {
  try { res.json(await updateAd(String(req.params.id), req.body || {})); }
  catch (e: any) { res.status(400).json({ error: e?.message ?? 'update failed' }); }
}));

router.delete('/ads/:id', misGuard, asyncHandler(async (req, res) => {
  try { await deleteAd(String(req.params.id)); res.json({ ok: true }); }
  catch (e: any) { res.status(400).json({ error: e?.message ?? 'delete failed' }); }
}));

router.post('/ads/:id/files', (_req, res) => res.status(501).json({ error: 'Ad file upload is only available on the Cloudflare Worker runtime' }));
router.get('/ads/files/:id', (_req, res) => res.status(501).json({ error: 'Ad file serving is only available on the Cloudflare Worker runtime' }));
router.delete('/ads/files/:id', (_req, res) => res.status(501).json({ error: 'Ad file delete is only available on the Cloudflare Worker runtime' }));

export default router;
