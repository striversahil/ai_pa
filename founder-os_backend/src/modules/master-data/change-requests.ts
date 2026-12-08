// change-requests.ts — client edits by telecallers wait for approval (mig 0220).
//
// Founder request 2026-12-08: a telecaller may change ANY client field, but the
// master only changes once a team lead of the client's region or the sales head
// confirms. A non-editor's save is stored here (the patch verbatim + an
// old → new snapshot); approval re-applies it through updateCustomer — the same
// validation, audit and cache invalidation as an editor's save — so nothing
// bypasses the master's rules. Region-wide fields (region/state/country/…)
// stay sales-head-only even on approval (the long-standing manager-only rule).
import type { CampaignAccess } from '../campaigns/types';
import { canManageRegion } from '../campaigns/access';
import { regionForZone } from '../customer-push/pure';
import { getCustomerRow, insertAudit, masterDb, patchToColumns, PATCH_COLUMNS, MANAGER_ONLY_FIELDS } from './store';
import { MasterDataError, sanitizePatch, updateCustomer, type Actor } from './service';
import type { CustomerPatch } from './types';

export type ChangeStatus = 'pending' | 'approved' | 'rejected' | 'superseded';

export interface ChangeRequest {
  id: string;
  customerId: string;
  customerName: string;
  region: string;
  changes: { fields: string[]; before: Record<string, unknown>; after: Record<string, unknown> };
  note: string;
  status: ChangeStatus;
  requestedBy: string;
  requestedByName: string;
  createdAt: string;
  decidedByName: string;
  decisionNote: string;
  decidedAt: string;
  needsSalesHead: boolean;
  canDecide?: boolean;
}

const db = (): D1Database => {
  const d = masterDb();
  if (!d) throw new MasterDataError('database unavailable', 503);
  return d;
};

function toRequest(r: any): ChangeRequest {
  let changes = { fields: [] as string[], before: {}, after: {} };
  try { changes = { ...changes, ...JSON.parse(String(r.changesJson ?? '{}')) }; } catch { /* keep empty */ }
  return {
    id: String(r.id), customerId: String(r.customerId), customerName: String(r.customerName ?? ''),
    region: String(r.region ?? ''), changes, note: String(r.note ?? ''), status: String(r.status) as ChangeStatus,
    requestedBy: String(r.requestedBy ?? ''), requestedByName: String(r.requestedByName ?? ''),
    createdAt: String(r.createdAt ?? ''), decidedByName: String(r.decidedByName ?? ''),
    decisionNote: String(r.decisionNote ?? ''), decidedAt: String(r.decidedAt ?? ''),
    needsSalesHead: changes.fields.some((f) => MANAGER_ONLY_FIELDS.has(f)),
  };
}

/** The client's R1–R4: its own region, else the one its Zoho zone maps to. */
export function customerRegion(row: any): string {
  const own = String(row?.region ?? '').trim().toUpperCase();
  return /^R[1-4]$/.test(own) ? own : regionForZone(row?.zone);
}

export async function proposeChange(customerId: string, patch: CustomerPatch, note: string, by: Actor): Promise<ChangeRequest> {
  const existing: any = await getCustomerRow(customerId);
  if (!existing) throw new MasterDataError('customer not found', 404);
  const { clean, changed } = sanitizePatch(patch ?? {});
  const { columns, values } = patchToColumns(clean);
  const col = new Map(columns.map((c, i) => [c, values[i]]));
  const fields = changed.filter((k) => String(existing[PATCH_COLUMNS[k]] ?? '') !== String(col.get(PATCH_COLUMNS[k]) ?? ''));
  if (fields.length === 0) throw new MasterDataError('nothing changed', 400);
  const changes = {
    fields,
    before: Object.fromEntries(fields.map((k) => [k, existing[PATCH_COLUMNS[k]] ?? ''])),
    after: Object.fromEntries(fields.map((k) => [k, col.get(PATCH_COLUMNS[k]) ?? ''])),
  };
  const keep: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch ?? {})) if (fields.includes(k) || (k === 'typeTag' && fields.includes('customerTypeTag'))) keep[k] = v;
  const id = crypto.randomUUID();
  const at = new Date().toISOString();
  const name = String(existing.displayName || existing.companyName || '');
  const cleanNote = String(note ?? '').trim().slice(0, 500);
  await db().batch([
    // One open request per person per client: a newer one replaces theirs.
    db().prepare(`UPDATE CustomerChangeRequest SET status = 'superseded', decidedAt = ? WHERE customerId = ? AND requestedBy = ? AND status = 'pending'`)
      .bind(at, customerId, by.id),
    db().prepare(
      `INSERT INTO CustomerChangeRequest (id, customerId, customerName, region, patchJson, changesJson, note, status, requestedBy, requestedByName, createdAt)
       VALUES (?,?,?,?,?,?,?, 'pending', ?,?,?)`,
    ).bind(id, customerId, name, customerRegion(existing), JSON.stringify(keep), JSON.stringify(changes), cleanNote, by.id, by.name, at),
  ]);
  await insertAudit({ actorId: by.id, actorName: by.name, action: 'change-requested', entityId: customerId, label: name, note: cleanNote || null, detail: { ...changes, requestId: id } });
  return toRequest({ id, customerId, customerName: name, region: customerRegion(existing), changesJson: JSON.stringify(changes), note: cleanNote, status: 'pending', requestedBy: by.id, requestedByName: by.name, createdAt: at });
}

/** Pending (or all) requests. `access` set → only the ones this viewer may decide
 *  plus their own; null → no region filter (sales head / root). */
export async function listChangeRequests(q: { status?: string; customerId?: string; access: CampaignAccess; selfId: string }): Promise<ChangeRequest[]> {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (q.status !== 'all') { where.push(`status = 'pending'`); }
  if (q.customerId) { where.push('customerId = ?'); binds.push(q.customerId); }
  const res: any = await db().prepare(
    `SELECT * FROM CustomerChangeRequest ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY createdAt DESC LIMIT 200`,
  ).bind(...binds).all();
  return ((res?.results ?? []) as any[]).map(toRequest)
    .map((r) => ({ ...r, canDecide: r.status === 'pending' && canManageRegion(q.access, r.region) && (!r.needsSalesHead || q.access.manageAll) }))
    // One client's drawer (route-gated to its viewers) lists every request;
    // the queue lists what this viewer decides plus their own.
    .filter((r) => !!q.customerId || r.canDecide || r.requestedBy === q.selfId || q.access.manageAll);
}

async function loadPending(id: string): Promise<{ req: ChangeRequest; patch: CustomerPatch }> {
  const row: any = await db().prepare('SELECT * FROM CustomerChangeRequest WHERE id = ?').bind(id).first();
  if (!row) throw new MasterDataError('change request not found', 404);
  if (row.status !== 'pending') throw new MasterDataError(`this request is already ${row.status}`, 409);
  let patch: CustomerPatch = {};
  try { patch = JSON.parse(String(row.patchJson ?? '{}')); } catch { patch = {}; }
  return { req: toRequest(row), patch };
}

function assertDecider(req: ChangeRequest, access: CampaignAccess): void {
  if (!canManageRegion(access, req.region)) {
    throw new MasterDataError(`Only the sales head or a team lead of ${req.region || 'this client\'s region'} can decide this`, 403);
  }
  if (req.needsSalesHead && !access.manageAll) {
    throw new MasterDataError('This change touches region / state / country — only the sales head can approve it', 403);
  }
}

export async function approveChange(id: string, approver: Actor, access: CampaignAccess, note: string): Promise<ChangeRequest> {
  const { req, patch } = await loadPending(id);
  assertDecider(req, access);
  const cleanNote = String(note ?? '').trim().slice(0, 500);
  await updateCustomer(req.customerId, patch, approver, access.manageAll, 'customer-edit', {
    note: [`Approved change request from ${req.requestedByName}`, req.note && `Reason: ${req.note}`, cleanNote].filter(Boolean).join(' · '),
    meta: { changeRequestId: req.id, requestedBy: req.requestedBy, requestedByName: req.requestedByName },
  });
  const at = new Date().toISOString();
  await db().prepare(
    `UPDATE CustomerChangeRequest SET status = 'approved', decidedBy = ?, decidedByName = ?, decisionNote = ?, decidedAt = ? WHERE id = ?`,
  ).bind(approver.id, approver.name, cleanNote, at, id).run();
  return { ...req, status: 'approved', decidedByName: approver.name, decisionNote: cleanNote, decidedAt: at };
}

export async function rejectChange(id: string, approver: Actor, access: CampaignAccess, note: string): Promise<ChangeRequest> {
  const { req } = await loadPending(id);
  assertDecider(req, access);
  const cleanNote = String(note ?? '').trim().slice(0, 500);
  if (!cleanNote) throw new MasterDataError('a note is required — the agent sees why', 400);
  const at = new Date().toISOString();
  await db().prepare(
    `UPDATE CustomerChangeRequest SET status = 'rejected', decidedBy = ?, decidedByName = ?, decisionNote = ?, decidedAt = ? WHERE id = ?`,
  ).bind(approver.id, approver.name, cleanNote, at, id).run();
  await insertAudit({
    actorId: approver.id, actorName: approver.name, action: 'change-rejected', entityId: req.customerId,
    label: req.customerName, note: cleanNote, detail: { ...req.changes, requestId: id, requestedByName: req.requestedByName },
  });
  return { ...req, status: 'rejected', decidedByName: approver.name, decisionNote: cleanNote, decidedAt: at };
}
