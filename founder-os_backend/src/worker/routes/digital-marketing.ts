// ─────────────────────────────────────────────────────────────────────────────
// routes/digital-marketing.ts — Digital Marketing workspace API.
// The recurring taskbar/roster/template/Controller backend is retired.
// Remaining: live lead capture (→ Sales Quick Capture), historical metrics
// series (reporting-sheet autofill), ADS registry and Open Tasks.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { adminGuard, adminScopeError, notifyLive, LiveEvent, requireSecret, MAX_ATTACHMENT_BYTES, type Bindings } from '../context';
import { createDigitalLeadCapture, deleteDigitalLead } from '../../modules/dm-leads/service';
import { backfillApflowAttribution, getDigitalLeadAttribution } from '../../modules/dm-leads/attribution';
import { getDigitalMarketingMetricsSeries } from '../../automations/digital-marketing/metrics';
import { getDigitalMarketingAds, createAd, updateAd, deleteAd, createAdAttachment, getAdAttachment, deleteAdAttachment, toAdAttachmentJson } from '../../automations/digital-marketing/ads';
import { getDigitalMarketingOpenTasks, getOpenTaskById, createOpenTask, updateOpenTask, deleteOpenTask, upsertOpenTaskEntry, ensureEntryForDate, createOpenTaskAttachment, getOpenTaskAttachment, deleteOpenTaskAttachment, toOpenTaskAttachmentJson } from '../../automations/digital-marketing/open-tasks';
import { getViewerMe } from '../viewer';
import { readBody } from '../http';
import { registerDigitalMarketingProductDatabaseRoutes } from './digital-marketing-product-database';
import { requireDigitalMarketing } from './digital-marketing-guards';

async function actorName(c: any): Promise<string | null> {
  try {
    const me = await getViewerMe(c);
    return me?.user?.name ?? me?.user?.email ?? null;
  } catch { return null; }
}

export function registerDigitalMarketingRoutes(app: Hono<{ Bindings: Bindings }>): void {
  registerDigitalMarketingProductDatabaseRoutes(app);

  // ── Lead Capture: manual digital lead → Sales Quick Capture ──
  app.post('/api/digital-marketing/lead-capture', async (c) => {
    const me = await getViewerMe(c);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    const body = await readBody(c);
    const actor = {
      name: String(me.user?.name ?? me.user?.email ?? 'agent'),
      role: (me as any).isAdmin ? 'sales-head' : 'agent',
      regions: null as string[] | null,
    };
    try {
      const r = await createDigitalLeadCapture(c.env.DB, (body ?? {}) as any, actor);
      if (!r.ok) return c.json({ error: r.error ?? 'capture failed' }, 400);
      notifyLive(c, { type: LiveEvent.Leads, ...(r.digitalLead ? { digitalLead: r.digitalLead } : {}) });
      notifyLive(c, { type: LiveEvent.DigitalMarketing });
      return c.json({ ok: true, id: r.id }, 201);
    } catch (e: any) { return c.json({ error: e?.message ?? 'capture failed' }, 500); }
  });

  // ── Delete an unattended digital lead from the DM dashboard ──
  app.delete('/api/digital-marketing/leads/:id', async (c) => {
    try { await requireDigitalMarketing(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const me = await getViewerMe(c);
      const actor = {
        name: String(me?.user?.name ?? me?.user?.email ?? 'digital-marketing'),
        role: me?.isAdmin ? 'sales-head' : 'agent',
        regions: null as string[] | null,
      };
      const r = await deleteDigitalLead(c.env.DB, c.req.param('id') ?? '', actor);
      if (!r.ok) return c.json({ error: r.error ?? 'delete failed' }, r.notFound ? 404 : 400);
      notifyLive(c, { type: LiveEvent.Leads });
      notifyLive(c, { type: LiveEvent.DigitalMarketing });
      return c.json({ ok: true });
    } catch (e: any) { return c.json({ error: e?.message ?? 'delete failed' }, 500); }
  });

  // ── Campaign attribution for a digital lead (WhatsApp / Meta / Email) ──
  app.get('/api/digital-marketing/leads/:id/attribution', async (c) => {
    try { await requireDigitalMarketing(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const attribution = await getDigitalLeadAttribution(
        c.env.DB,
        (c.env as any).APFLOW_DB,
        c.req.param('id') ?? '',
        { force: false },
      );
      if (!attribution) return c.json({ error: 'Digital lead not found' }, 404);
      return c.json({ attribution });
    } catch (e: any) { return c.json({ error: e?.message ?? 'attribution failed' }, 500); }
  });

  app.post('/api/digital-marketing/leads/:id/attribution', async (c) => {
    try { await requireDigitalMarketing(c); } catch (e) { return adminScopeError(c, e); }
    try {
      const attribution = await getDigitalLeadAttribution(
        c.env.DB,
        (c.env as any).APFLOW_DB,
        c.req.param('id') ?? '',
        { force: true },
      );
      if (!attribution) return c.json({ error: 'Digital lead not found' }, 404);
      return c.json({ attribution });
    } catch (e: any) { return c.json({ error: e?.message ?? 'attribution failed' }, 500); }
  });

  // Runner: refresh attribution snapshots for existing ap_flow leads.
  app.post('/api/runner/apflow-attribution-backfill', async (c) => {
    if (!requireSecret(c)) return c.json({ error: 'Unauthorized' }, 401);
    try {
      const out = await backfillApflowAttribution(c.env.DB, (c.env as any).APFLOW_DB);
      return c.json({ ok: true, ...out });
    } catch (e: any) { return c.json({ error: e?.message ?? 'backfill failed' }, 500); }
  });

  // ── Historical KRA/KPI metrics series (reporting-sheet autofill) ──
  app.get('/api/digital-marketing/metrics-series', async (c) => {
    try {
      return c.json(await getDigitalMarketingMetricsSeries(c.req.query('days')));
    } catch (e: any) { return c.json({ error: e?.message ?? 'series failed' }, 400); }
  });

  // ── ADS registry: manual ad runs (migration 0113) ──
  app.get('/api/digital-marketing/ads', async (c) => {
    try {
      return c.json(await getDigitalMarketingAds());
    } catch (e: any) { return c.json({ error: e?.message ?? 'ads failed' }, 400); }
  });

  app.post('/api/digital-marketing/ads', async (c) => {
    const body = await readBody(c);
    try {
      const actor = await actorName(c);
      const row = await createAd(body || {}, actor);
      notifyLive(c, { type: LiveEvent.DigitalMarketing });
      return c.json(row, 201);
    } catch (e: any) { return c.json({ error: e?.message ?? 'create failed' }, 400); }
  });

  app.patch('/api/digital-marketing/ads/:id', async (c) => {
    const body = await readBody(c);
    try {
      const row = await updateAd(c.req.param('id'), body || {});
      notifyLive(c, { type: LiveEvent.DigitalMarketing });
      return c.json(row);
    } catch (e: any) { return c.json({ error: e?.message ?? 'update failed' }, 400); }
  });

  app.delete('/api/digital-marketing/ads/:id', async (c) => {
    const denied = await adminGuard(c); if (denied) return denied;
    try {
      const row: any = await deleteAd(c.req.param('id'));
      try {
        if (c.env.CHAT_FILES) {
          const files: any[] = Array.isArray((row as any)?.attachments) ? (row as any).attachments : [];
          for (const f of files) {
            try { if ((f as any)?.kvKey) await c.env.CHAT_FILES.delete(String((f as any).kvKey)); } catch { /* best-effort */ }
          }
        }
      } catch { /* bytes best-effort */ }
      notifyLive(c, { type: LiveEvent.DigitalMarketing });
      return c.json({ ok: true });
    } catch (e: any) { return c.json({ error: e?.message ?? 'delete failed' }, 400); }
  });

  app.post('/api/digital-marketing/ads/:id/files', async (c) => {
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      return c.json({ error: 'Expected multipart/form-data' }, 400);
    }
    const file = form.get('file');
    if (!(file instanceof File)) return c.json({ error: 'file field required' }, 400);
    const mime = file.type || 'application/octet-stream';
    if (!isDigitalMarketingMime(mime)) return c.json({ error: 'Only PDF, image, spreadsheet, CSV, text or ZIP files can be attached' }, 400);
    if (file.size > MAX_ATTACHMENT_BYTES) return c.json({ error: 'File too large (max 20MB)' }, 413);
    if (file.size <= 0) return c.json({ error: 'Empty file' }, 400);
    const actor = await actorName(c);
    const adId = c.req.param('id');
    const ext = (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
    const key = `dmads/${String(adId).replace(/[^A-Za-z0-9_-]/g, '_')}/${crypto.randomUUID()}${ext ? '.' + ext : ''}`;
    await c.env.CHAT_FILES.put(key, await file.arrayBuffer(), {
      metadata: { name: file.name, type: mime, ad: adId },
    });
    try {
      const row = await createAdAttachment({
        adId, fileName: file.name.slice(0, 200), mime, size: file.size, kvKey: key, uploadedBy: actor,
      });
      notifyLive(c, { type: LiveEvent.DigitalMarketing });
      return c.json({ ok: true, attachment: toAdAttachmentJson(row) }, 201);
    } catch (e: any) {
      try { await c.env.CHAT_FILES.delete(key); } catch { /* orphan bytes best-effort */ }
      return c.json({ error: e?.message ?? 'attach failed' }, 400);
    }
  });

  app.get('/api/digital-marketing/ads/files/:id', async (c) => {
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    const row: any = await getAdAttachment(c.req.param('id') ?? '').catch(() => null);
    if (!row?.kvKey) return c.json({ error: 'Attachment not found' }, 404);
    const obj = await c.env.CHAT_FILES.getWithMetadata(String(row.kvKey), 'arrayBuffer');
    if (obj.value === null) return c.json({ error: 'File not found' }, 404);
    const meta = (obj.metadata || {}) as { name?: string; type?: string };
    const type = String(row.mime || meta.type || 'application/octet-stream');
    const name = String(row.fileName || meta.name || 'file');
    const headers = new Headers();
    headers.set('Content-Type', type);
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    if (!/^image\/|^application\/pdf$|^text\//.test(type)) {
      headers.set('Content-Disposition', `attachment; filename="${name.replace(/["\\]/g, '')}"`);
    }
    return new Response(obj.value, { headers });
  });

  app.delete('/api/digital-marketing/ads/files/:id', async (c) => {
    const row: any = await getAdAttachment(c.req.param('id') ?? '').catch(() => null);
    if (!row) return c.json({ error: 'Attachment not found' }, 404);
    const actor = await actorName(c);
    let isRoot = false;
    try { if ((await adminGuard(c)) === null) isRoot = true; } catch { /* fall through */ }
    if (!isRoot && actor && String(row.uploadedBy) !== String(actor)) {
      return c.json({ error: 'Only the uploader or root can remove this file' }, 403);
    }
    try {
      if (c.env.CHAT_FILES && row.kvKey) await c.env.CHAT_FILES.delete(String(row.kvKey));
    } catch { /* bytes best-effort — row delete still proceeds */ }
    await deleteAdAttachment(String(row.id)).catch(() => {});
    notifyLive(c, { type: LiveEvent.DigitalMarketing });
    return c.json({ ok: true });
  });

  // ── Open Tasks: free-form tasks with start/end + per-day progress (migration 0120) ──
  app.get('/api/digital-marketing/open-tasks', async (c) => {
    try {
      return c.json(await getDigitalMarketingOpenTasks());
    } catch (e: any) { return c.json({ error: e?.message ?? 'open tasks failed' }, 400); }
  });

  app.post('/api/digital-marketing/open-tasks', async (c) => {
    const body = await readBody(c);
    try {
      const actor = await actorName(c);
      const row = await createOpenTask(body || {}, actor);
      notifyLive(c, { type: LiveEvent.DigitalMarketing });
      return c.json(row, 201);
    } catch (e: any) { return c.json({ error: e?.message ?? 'create failed' }, 400); }
  });

  app.patch('/api/digital-marketing/open-tasks/:id', async (c) => {
    const body = await readBody(c);
    try {
      const row = await updateOpenTask(c.req.param('id'), body || {});
      notifyLive(c, { type: LiveEvent.DigitalMarketing });
      return c.json(row);
    } catch (e: any) { return c.json({ error: e?.message ?? 'update failed' }, 400); }
  });

  app.delete('/api/digital-marketing/open-tasks/:id', async (c) => {
    const actor = await actorName(c);
    let isRoot = false;
    try { if ((await adminGuard(c)) === null) isRoot = true; } catch { /* fall through */ }
    try {
      const task: any = await getOpenTaskById(c.req.param('id')).catch(() => null);
      if (!task) return c.json({ error: 'Task not found' }, 404);
      if (!isRoot && !(actor && String((task as any)?.createdBy ?? '') === String(actor))) {
        return c.json({ error: 'Only the creator or root can delete this task' }, 403);
      }
      const row: any = await deleteOpenTask(c.req.param('id'));
      try {
        if (c.env.CHAT_FILES) {
          const files: any[] = Array.isArray((row as any)?.attachments) ? (row as any).attachments : [];
          for (const f of files) {
            try { if ((f as any)?.kvKey) await c.env.CHAT_FILES.delete(String((f as any).kvKey)); } catch { /* best-effort */ }
          }
        }
      } catch { /* bytes best-effort */ }
      notifyLive(c, { type: LiveEvent.DigitalMarketing });
      return c.json({ ok: true });
    } catch (e: any) { return c.json({ error: e?.message ?? 'delete failed' }, 400); }
  });

  app.put('/api/digital-marketing/open-tasks/:id/entries', async (c) => {
    const body = await readBody(c);
    try {
      const actor = await actorName(c);
      const row = await upsertOpenTaskEntry(c.req.param('id'), String((body as any)?.date ?? ''), (body as any)?.note ?? '', actor);
      notifyLive(c, { type: LiveEvent.DigitalMarketing });
      return c.json(row);
    } catch (e: any) { return c.json({ error: e?.message ?? 'save failed' }, 400); }
  });

  async function uploadOpenTaskFile(c: any, entryDate: string | null) {
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      return c.json({ error: 'Expected multipart/form-data' }, 400);
    }
    const file = form.get('file');
    if (!(file instanceof File)) return c.json({ error: 'file field required' }, 400);
    const mime = file.type || 'application/octet-stream';
    if (!isDigitalMarketingMime(mime)) return c.json({ error: 'Only PDF, image, spreadsheet, CSV, text or ZIP files can be attached' }, 400);
    if (file.size > MAX_ATTACHMENT_BYTES) return c.json({ error: 'File too large (max 20MB)' }, 413);
    if (file.size <= 0) return c.json({ error: 'Empty file' }, 400);
    const actor = await actorName(c);
    const taskId = c.req.param('id');
    let entryId: string | null = null;
    if (entryDate !== null) {
      try {
        const entry: any = await ensureEntryForDate(taskId, entryDate, actor);
        entryId = String(entry.id);
      } catch (e: any) {
        return c.json({ error: e?.message ?? 'entry failed' }, 400);
      }
    }
    const ext = (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
    const key = `dmopen/${String(taskId).replace(/[^A-Za-z0-9_-]/g, '_')}/${crypto.randomUUID()}${ext ? '.' + ext : ''}`;
    await c.env.CHAT_FILES.put(key, await file.arrayBuffer(), {
      metadata: { name: file.name, type: mime, task: taskId },
    });
    try {
      const row = await createOpenTaskAttachment({
        taskId, entryId, fileName: file.name.slice(0, 200), mime, size: file.size, kvKey: key, uploadedBy: actor,
      });
      notifyLive(c, { type: LiveEvent.DigitalMarketing });
      return c.json({ ok: true, attachment: toOpenTaskAttachmentJson(row) }, 201);
    } catch (e: any) {
      try { await c.env.CHAT_FILES.delete(key); } catch { /* orphan bytes best-effort */ }
      return c.json({ error: e?.message ?? 'attach failed' }, 400);
    }
  }

  app.post('/api/digital-marketing/open-tasks/:id/files', async (c) => {
    return uploadOpenTaskFile(c, null);
  });

  app.post('/api/digital-marketing/open-tasks/:id/entries/:date/files', async (c) => {
    return uploadOpenTaskFile(c, String(c.req.param('date') ?? ''));
  });

  app.get('/api/digital-marketing/open-tasks/files/:id', async (c) => {
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    const row: any = await getOpenTaskAttachment(c.req.param('id') ?? '').catch(() => null);
    if (!row?.kvKey) return c.json({ error: 'Attachment not found' }, 404);
    const obj = await c.env.CHAT_FILES.getWithMetadata(String(row.kvKey), 'arrayBuffer');
    if (obj.value === null) return c.json({ error: 'File not found' }, 404);
    const meta = (obj.metadata || {}) as { name?: string; type?: string };
    const type = String(row.mime || meta.type || 'application/octet-stream');
    const name = String(row.fileName || meta.name || 'file');
    const headers = new Headers();
    headers.set('Content-Type', type);
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    if (!/^image\/|^application\/pdf$|^text\//.test(type)) {
      headers.set('Content-Disposition', `attachment; filename="${name.replace(/["\\]/g, '')}"`);
    }
    return new Response(obj.value, { headers });
  });

  app.delete('/api/digital-marketing/open-tasks/files/:id', async (c) => {
    const row: any = await getOpenTaskAttachment(c.req.param('id') ?? '').catch(() => null);
    if (!row) return c.json({ error: 'Attachment not found' }, 404);
    const actor = await actorName(c);
    let isRoot = false;
    try { if ((await adminGuard(c)) === null) isRoot = true; } catch { /* fall through */ }
    if (!isRoot && actor && String(row.uploadedBy) !== String(actor)) {
      return c.json({ error: 'Only the uploader or root can remove this file' }, 403);
    }
    try {
      if (c.env.CHAT_FILES && row.kvKey) await c.env.CHAT_FILES.delete(String(row.kvKey));
    } catch { /* bytes best-effort — row delete still proceeds */ }
    await deleteOpenTaskAttachment(String(row.id)).catch(() => {});
    notifyLive(c, { type: LiveEvent.DigitalMarketing });
    return c.json({ ok: true });
  });
}

function isDigitalMarketingMime(mime: string): boolean {
  return mime === 'application/pdf'
    || mime.startsWith('image/')
    || mime.startsWith('text/')
    || mime === 'text/csv'
    || mime === 'application/zip'
    || mime === 'application/vnd.ms-excel'
    || mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
}
