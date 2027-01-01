// ─────────────────────────────────────────────────────────────────────────────
// routes/crm-attachments.ts — SO document attachments.
//
// Invoice PDFs, packing photos, LR copies, PODs attached to a sales order from
// the CRM dashboard. Metadata is durable in D1 (SoAttachment, keyed by SO
// number — snapshot refreshes can never wipe it); file bytes live in Workers
// KV (CHAT_FILES, same locker as team-chat files).
//
// Auth: uploads are root *or* any floor reader (founder decision 2026-12-02
// — the floor is not role-gated; the same read gate as the floor, so whoever
// can open the floor can attach its paperwork). Deletes stay root-only below.
// Listing stays gated (SO numbers are guessable). Non-invoice proof bytes
// remain open by unguessable id (2026-11-06), but invoice PDFs are restricted:
// `/api/crm/files/:id` refuses them and the proof invoice routes require the
// dispatch/accounts viewer allowlist. Invoice uploads also verify the GST QR
// before the file or attachment row is stored.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import {
  authStore, getMe, isApproved, requireAdminScope, adminGuard,
  notifyLive, broadcastLive, LiveEvent, MAX_ATTACHMENT_BYTES, deps,
  type Bindings,
} from '../context';
import { requireRead as requireFloorRead, requireDispatchInvoiceRead } from './crm';
import {
  allIrpKeys,
  assertIrnUnused,
  createInvoiceRecord,
  extractVerifiedInvoice,
  invoiceByProofId,
  InvoiceQrError,
  invoiceJson,
} from '../../modules/crm/invoice-qr';

const VALID_KINDS = new Set([
  'invoice', 'packing_before', 'packing_after',
  'transport_receipt', 'courier_receipt', 'packing_list',
  'lr', 'pod', 'other',
]);

function isAllowedMime(mime: string): boolean {
  return mime === 'application/pdf' || mime.startsWith('image/');
}

import {
  createSoAttachment,
  deleteSoAttachment,
  findSoAttachment,
  listSoAttachments,
  toSoAttachmentJson,
} from '../../modules/crm/attachments';

export function registerCrmAttachmentRoutes(app: Hono<{ Bindings: Bindings }>): void {
  // Upload: root, or anyone who can read the floor (no role gate).
  app.post('/api/crm/attachments', async (c) => {
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    let form: FormData;
    try {
      form = await c.req.formData();
    } catch {
      return c.json({ error: 'Expected multipart/form-data' }, 400);
    }
    const soNumber = String(form.get('soNumber') || '').trim();
    const kind = String(form.get('kind') || 'other').trim().toLowerCase();
    const file = form.get('file');
    if (!soNumber) return c.json({ error: 'soNumber required' }, 400);
    if (!VALID_KINDS.has(kind)) return c.json({ error: 'kind must be one of invoice|packing_before|packing_after|transport_receipt|courier_receipt|packing_list|lr|pod|other' }, 400);
    try {
      await requireAdminScope(c);
    } catch {
      // Not root — the floor is not role-gated: the same read gate that opens
      // the floor opens its paperwork (founder decision 2026-12-02).
      const floor = await requireFloorRead(c);
      if (floor instanceof Response) return floor;
    }
    if (!(file instanceof File)) return c.json({ error: 'file field required' }, 400);
    const mime = file.type || 'application/octet-stream';
    if (!isAllowedMime(mime)) return c.json({ error: 'Only PDF and image files can be attached' }, 400);
    if (kind === 'invoice' && mime !== 'application/pdf' && !/\.pdf$/i.test(file.name)) {
      return c.json({ error: 'Invoice proof must be a PDF file.' }, 400);
    }
    if (
      (kind === 'packing_before' || kind === 'packing_after') &&
      !mime.startsWith('image/') &&
      !/\.(png|jpe?g|webp|gif)$/i.test(file.name)
    ) {
      return c.json({ error: 'Packing proof must be a photo (image file).' }, 400);
    }
    if (file.size > MAX_ATTACHMENT_BYTES) return c.json({ error: 'File too large (max 20MB)' }, 413);
    if (file.size <= 0) return c.json({ error: 'Empty file' }, 400);
    const bytes = await file.arrayBuffer();
    const { prisma } = deps();
    let invoiceRecord: Awaited<ReturnType<typeof extractVerifiedInvoice>> | null = null;
    if (kind === 'invoice') {
      try {
        invoiceRecord = await extractVerifiedInvoice(bytes, await allIrpKeys(prisma));
        await assertIrnUnused(prisma, invoiceRecord.invoice.Irn);
      } catch (e) {
        if (e instanceof InvoiceQrError) return c.json({ error: e.message, code: e.code }, e.status as any);
        return c.json({ error: 'The invoice PDF could not be verified. Upload a valid GST e-invoice PDF.' }, 422);
      }
    }
    const me = await getMe(authStore(c), c.req.header('cookie') ?? null);
    const actor = me?.user?.name || me?.user?.email || 'root';
    const ext = (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
    const key = `so/${soNumber.replace(/[^A-Za-z0-9_-]/g, '_')}/${crypto.randomUUID()}${ext ? '.' + ext : ''}`;
    await c.env.CHAT_FILES.put(key, bytes, {
      metadata: { name: file.name, type: mime, so: soNumber },
    });
    let row: any;
    try {
      row = await createSoAttachment(prisma, {
        soNumber,
        kind,
        fileName: file.name,
        mime,
        size: file.size,
        kvKey: key,
        uploadedBy: actor,
      });
      if (invoiceRecord) {
        const order = await prisma.crmSalesOrder.findFirst({ where: { soNumber } }).catch(() => null);
        await createInvoiceRecord(prisma, {
          invoiceId: String(row.id),
          soId: String((order as any)?.id ?? ''),
          soNumber,
          uploadedBy: actor,
          record: invoiceRecord,
        });
      }
    } catch (e) {
      try { await c.env.CHAT_FILES.delete(key); } catch { /* best effort */ }
      if (row?.id) {
        try { await deleteSoAttachment(prisma, String(row.id)); } catch { /* best effort */ }
      }
      if (e instanceof InvoiceQrError) return c.json({ error: e.message, code: e.code }, e.status as any);
      const msg = String((e as any)?.message || '');
      if (/unique|constraint/i.test(msg)) {
        return c.json({ error: 'This e-invoice IRN is already attached to another invoice.', code: 'invoice_irn_duplicate' }, 409);
      }
      return c.json({ error: 'Could not save the verified invoice — please retry.' }, 500);
    }
    broadcastLive(c, LiveEvent.Crm, { soNumber, attachmentsChanged: true });
    return c.json({ ok: true, attachment: toSoAttachmentJson(row), invoice: invoiceRecord ? invoiceRecord.invoice : null }, 201);
  });

  // List attachments for one SO — any approved member.
  app.get('/api/crm/attachments', async (c) => {
    const me = await getMe(authStore(c), c.req.header('cookie') ?? null);
    if (!me) return c.json({ error: 'Authentication required' }, 401);
    if (!isApproved(me)) return c.json({ error: 'Approval required' }, 403);
    const so = String(c.req.query('so') || '').trim();
    if (!so) return c.json({ error: 'so query required' }, 400);
    const { prisma } = deps();
    const rows = await listSoAttachments(prisma, so);
    return c.json({ attachments: ((rows as any[]) ?? []).map(toSoAttachmentJson) });
  });

  // Serve file bytes by attachment id (never exposes raw KV keys).
  // Images + PDFs render inline (native big-view); anything else downloads.
  // No auth (2026-11-06): ids are crypto-random UUIDs — the URL is the bearer
  // token (mirrors /api/chat/files/:key), so proofs are shareable without a
  // session. Listing/upload/delete above stay gated.
  app.get('/api/crm/files/:id', async (c) => {
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    if (/^wa-[0-9a-f-]{36}\.pdf$/.test(c.req.param('id'))) {
      const { serveMedia } = await import('../../modules/ap-flow/messaging/documents');
      return serveMedia(c.env, c.req.param('id'));
    }
    const { prisma } = deps();
    const row: any = await findSoAttachment(prisma, c.req.param('id') ?? '');
    if (!row?.kvKey) return c.json({ error: 'Attachment not found' }, 404);
    if (String(row.kind || '') === 'invoice') {
      return c.json({ error: 'Dispatch invoice PDFs require authorised access.' }, 403);
    }
    const obj = await c.env.CHAT_FILES.getWithMetadata(String(row.kvKey), 'arrayBuffer');
    if (obj.value === null) return c.json({ error: 'File not found' }, 404);
    const meta = (obj.metadata || {}) as { name?: string; type?: string };
    const type = String(row.mime || meta.type || 'application/octet-stream');
    const name = String(row.fileName || meta.name || 'file');
    const headers = new Headers();
    headers.set('Content-Type', type);
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    // `?download=1` forces a download (used by the dispatch-proof buttons);
    // otherwise images + PDFs render inline and anything else downloads.
    if (String(c.req.query('download') || '') === '1' || !/^image\/|^application\/pdf$/.test(type)) {
      headers.set('Content-Disposition', `attachment; filename="${name.replace(/["\\]/g, '')}"`);
    }
    return new Response(obj.value, { headers });
  });

  // Protected dispatch invoice details + PDF. Authorisation is enforced here,
  // not by hiding the UI dropdown.
  const loadInvoiceForProof = async (c: any) => {
    const denied = await requireDispatchInvoiceRead(c);
    if (denied instanceof Response) return { denied };
    const { prisma } = deps();
    const proofId = String(c.req.param('proofId') || '');
    const proof: any = await prisma.crmDispatchProof.findUnique({ where: { id: proofId } }).catch(() => null);
    if (!proof) return { error: c.json({ error: 'Dispatch proof not found.' }, 404) };
    const idOrSo = String(c.req.param('id') || '');
    const order: any = (await prisma.crmSalesOrder.findFirst({ where: { id: idOrSo } }).catch(() => null))
      || (await prisma.crmSalesOrder.findFirst({ where: { soNumber: idOrSo } }).catch(() => null));
    if (!order || String(proof.soId) !== String(order.id)) return { error: c.json({ error: 'Dispatch proof not found on this sales order.' }, 404) };
    const invoice = await invoiceByProofId(prisma, proofId);
    if (!invoice) return { error: c.json({ error: 'This dispatch has no verified invoice QR details.' }, 404) };
    return { prisma, proof, order, invoice };
  };

  app.get('/api/crm/orders/:id/proofs/:proofId/invoice', async (c) => {
    const found: any = await loadInvoiceForProof(c);
    if (found.denied) return found.denied;
    if (found.error) return found.error;
    return c.json({
      invoice: invoiceJson(found.invoice),
      file: {
        name: String((await findSoAttachment(found.prisma, found.invoice.invoiceId))?.fileName || 'invoice.pdf'),
        url: `/api/crm/orders/${encodeURIComponent(String(c.req.param('id')))}/proofs/${encodeURIComponent(String(c.req.param('proofId')))}/invoice/file`,
      },
    });
  });

  app.get('/api/crm/orders/:id/proofs/:proofId/invoice/file', async (c) => {
    if (!c.env.CHAT_FILES) return c.json({ error: 'File storage is not configured' }, 501);
    const found: any = await loadInvoiceForProof(c);
    if (found.denied) return found.denied;
    if (found.error) return found.error;
    const att: any = await findSoAttachment(found.prisma, found.invoice.invoiceId);
    if (!att?.kvKey) return c.json({ error: 'Invoice file not found.' }, 404);
    const obj = await c.env.CHAT_FILES.getWithMetadata(String(att.kvKey), 'arrayBuffer');
    if (obj.value === null) return c.json({ error: 'Invoice file not found.' }, 404);
    const name = String(att.fileName || 'invoice.pdf').replace(/["\\]/g, '');
    const headers = new Headers();
    headers.set('Content-Type', 'application/pdf');
    headers.set('Cache-Control', 'private, no-store');
    headers.set('X-Content-Type-Options', 'nosniff');
    if (String(c.req.query('download') || '') === '1') headers.set('Content-Disposition', `attachment; filename="${name}"`);
    return new Response(obj.value, { headers });
  });

  // Delete attachment (row + bytes) — root only.
  app.delete('/api/crm/attachments/:id', async (c) => {
    const denied = await adminGuard(c); if (denied) return denied;
    const { prisma } = deps();
    const row: any = await findSoAttachment(prisma, c.req.param('id') ?? '');
    if (!row) return c.json({ error: 'Attachment not found' }, 404);
    try {
      if (c.env.CHAT_FILES && row.kvKey) await c.env.CHAT_FILES.delete(String(row.kvKey));
    } catch { /* bytes best-effort — row delete still proceeds */ }
    await deleteSoAttachment(prisma, String(row.id));
    notifyLive(c, { type: LiveEvent.Crm, soNumber: String(row.soNumber || ''), attachmentsChanged: true });
    return c.json({ ok: true });
  });
}
