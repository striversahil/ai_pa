// routes/crm-irp-keys.ts — root-only management of official IRP signing keys.
import type { Hono } from 'hono';
import { deps, notifyLive, type Bindings } from '../context';
import { LiveEvent } from '../../live';
import { ROOT_EMAIL } from '../../modules/auth/types';
import { getViewerMe } from '../viewer';
import { readBody } from '../http';
import { listManagedIrpKeys, validatePublicKeyPem } from '../../modules/crm/invoice-qr';
import { OFFICIAL_IRP_KEYS } from '../../modules/crm/invoice-qr/keys';

async function rootDenial(c: any): Promise<any | null> {
  try {
    const me = await getViewerMe(c);
    if ((me as any)?.isRoot || String((me as any)?.user?.email ?? '').toLowerCase() === String(ROOT_EMAIL).toLowerCase()) return null;
    return c.json({ ok: false, error: 'Root only' }, 403);
  } catch (e: any) {
    const status = typeof e?.status === 'number' ? e.status : 401;
    return c.json({ ok: false, error: e?.message ?? 'Authentication required' }, status);
  }
}

function dateOk(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

export function registerCrmIrpKeyRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/settings/crm-irp-keys', async (c) => {
    const denied = await rootDenial(c);
    if (denied) return denied;
    const { prisma } = deps();
    const managed = await listManagedIrpKeys(prisma);
    return c.json({
      managed,
      bundled: OFFICIAL_IRP_KEYS.map((k) => ({ ...k, source: 'bundled' })),
    });
  });

  app.post('/api/settings/crm-irp-keys', async (c) => {
    const denied = await rootDenial(c);
    if (denied) return denied;
    const body = await readBody(c);
    const kid = String(body?.kid ?? '').trim().toUpperCase();
    const irp = String(body?.irp ?? '').trim();
    const validFrom = String(body?.validFrom ?? '').trim();
    const validTo = String(body?.validTo ?? '').trim();
    const pem = String(body?.pem ?? '').trim();
    if (!kid || kid.length > 120) return c.json({ ok: false, error: 'Key id (kid) is required.' }, 400);
    if (!irp || irp.length > 120) return c.json({ ok: false, error: 'IRP name is required.' }, 400);
    if (!dateOk(validFrom) || !dateOk(validTo)) return c.json({ ok: false, error: 'Validity must use YYYY-MM-DD dates.' }, 400);
    if (validFrom > validTo) return c.json({ ok: false, error: 'Valid from must be on or before valid to.' }, 400);
    try { await validatePublicKeyPem(pem); }
    catch (e: any) { return c.json({ ok: false, error: e?.message || 'Invalid public key.' }, 400); }
    const { prisma } = deps();
    const model: any = (prisma as any).crmIrpSigningKey;
    const me: any = await getViewerMe(c).catch(() => null);
    const actor = String(me?.user?.name || me?.user?.email || 'root');
    const existing = await model.findUnique({ where: { kid } }).catch(() => null);
    const now = new Date();
    let row: any;
    try {
      row = existing
        ? await model.update({
            where: { id: existing.id },
            data: { irp, validFrom, validTo, pem, enabled: true, addedBy: actor, updatedAt: now },
          })
        : await model.create({
            data: { id: crypto.randomUUID(), kid, irp, validFrom, validTo, pem, enabled: true, source: 'owner', addedBy: actor, createdAt: now, updatedAt: now },
          });
    } catch (e: any) {
      return c.json({ ok: false, error: String(e?.message || 'Could not save key.').slice(0, 200) }, 500);
    }
    try { notifyLive(c, { type: LiveEvent.Settings }); } catch { /* non-fatal */ }
    return c.json({ ok: true, key: row }, existing ? 200 : 201);
  });

  app.patch('/api/settings/crm-irp-keys/:id', async (c) => {
    const denied = await rootDenial(c);
    if (denied) return denied;
    const body = await readBody(c);
    if (typeof body?.enabled !== 'boolean') return c.json({ ok: false, error: 'enabled boolean required' }, 400);
    const { prisma } = deps();
    const model: any = (prisma as any).crmIrpSigningKey;
    const id = String(c.req.param('id') || '');
    const existing = await model.findUnique({ where: { id } }).catch(() => null);
    if (!existing) return c.json({ ok: false, error: 'Key not found.' }, 404);
    const row = await model.update({ where: { id }, data: { enabled: body.enabled, updatedAt: new Date() } });
    try { notifyLive(c, { type: LiveEvent.Settings }); } catch { /* non-fatal */ }
    return c.json({ ok: true, key: row });
  });

  app.delete('/api/settings/crm-irp-keys/:id', async (c) => {
    const denied = await rootDenial(c);
    if (denied) return denied;
    const { prisma } = deps();
    const model: any = (prisma as any).crmIrpSigningKey;
    const id = String(c.req.param('id') || '');
    const existing = await model.findUnique({ where: { id } }).catch(() => null);
    if (!existing) return c.json({ ok: false, error: 'Key not found.' }, 404);
    await model.delete({ where: { id } });
    try { notifyLive(c, { type: LiveEvent.Settings }); } catch { /* non-fatal */ }
    return c.json({ ok: true });
  });
}
