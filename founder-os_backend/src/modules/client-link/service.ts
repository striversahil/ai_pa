// ── Client link: orchestration ───────────────────────────────────────────────
// Founder decision 2026-12-08: every NEW enquiry names its Customer Master
// account — an existing one (picked) or a request for a new one, which a team
// lead of that region or the sales head approves (creates the account through
// master-data/create.ts) or links to an existing account instead.
import { createCustomer } from '../master-data/create';
import { resolveClientLocation } from '../master-data/location-resolve';
import { zoneForRegion } from '../customer-push/pure';
import { syncEnquiryLinkRegion } from '../sales-regions/region-sync';
import { canManageRegion } from '../campaigns/access';
import type { CampaignAccess } from '../campaigns/types';
import { resolveSelfTelecallerId } from '../telecalling/self-roster';
import {
  customerExists, decideStatement, getLink, getRequest, insertRequest, linkStatement, listRequests, requestForEnquiry,
} from './store';
import { ClientLinkError, type AccountRequest, type ClientLinkRow, type NewAccountInput } from './types';

type Db = D1Database;
type Actor = { id: string; name: string };

const clean = (v: unknown, max: number): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export type LinkPlan =
  | { mode: 'existing'; customerId: string; name: string }
  | { mode: 'request'; account: Required<NewAccountInput> };

/** Validate the form's `clientLink` BEFORE the enquiry is written. */
export async function planClientLink(db: Db, raw: any): Promise<LinkPlan> {
  const customerId = clean(raw?.customerId, 120);
  if (customerId) {
    const hit = await customerExists(db, customerId);
    if (!hit) throw new ClientLinkError('That client is no longer in Customer Master — search again', 400);
    return { mode: 'existing', customerId: hit.id, name: hit.name };
  }
  const n = raw?.newAccount;
  if (!n || typeof n !== 'object') {
    throw new ClientLinkError("Pick the client's account from Customer Master, or request a new account", 400);
  }
  const account: Required<NewAccountInput> = {
    name: clean(n.name, 200), contactName: clean(n.contactName, 120), phone: clean(n.phone, 40),
    email: clean(n.email, 160).toLowerCase(), district: clean(n.district, 80), state: clean(n.state, 80),
    pincode: clean(n.pincode, 12).replace(/\s+/g, ''), latitude: clean(n.latitude, 20), longitude: clean(n.longitude, 20),
    customerType: clean(n.customerType, 80),
  };
  if (account.name.length < 2) throw new ClientLinkError('New account: enter the company name', 400);
  if (account.phone.replace(/\D/g, '').length < 10) throw new ClientLinkError('New account: enter a 10-digit phone number', 400);
  const location = await resolveClientLocation(db, { country: 'India', ...account });
  if (!location.ok) {
    if (location.code === 'district_required') throw new ClientLinkError('New account: choose the district', 400);
    throw new ClientLinkError(`New account: ${location.message}`, 400);
  }
  account.state = location.state;
  account.district = location.district;
  account.pincode = location.pincode;
  account.latitude = location.latitude;
  account.longitude = location.longitude;
  const dup: any = await db.prepare(
    `SELECT id, COALESCE(NULLIF(TRIM(displayName),''), companyName) AS name FROM core_customer
      WHERE (LOWER(TRIM(companyName)) = LOWER(?) OR LOWER(TRIM(displayName)) = LOWER(?)) AND (status IS NULL OR status <> 'DELETED') LIMIT 1`,
  ).bind(account.name, account.name).first().catch(() => null);
  if (dup) throw new ClientLinkError(`"${dup.name}" is already in Customer Master — pick it instead of requesting a new account`, 409);
  return { mode: 'request', account };
}

/** The creator's region (their roster row) — the request goes to that region's approvers. */
export async function creatorRegion(db: Db, me: any): Promise<string> {
  const selfId = await resolveSelfTelecallerId(me).catch(() => null);
  if (!selfId) return '';
  const r: any = await db.prepare('SELECT region FROM Telecaller WHERE id = ? LIMIT 1').bind(selfId).first().catch(() => null);
  return clean(r?.region, 8);
}

/** Write the planned link for an enquiry that now exists. */
export async function applyClientLink(db: Db, enquiryId: string, plan: LinkPlan, me: any): Promise<{ link: ClientLinkRow | null; request: AccountRequest | null }> {
  const actor: Actor = { id: String(me?.user?.id ?? ''), name: String(me?.user?.name ?? me?.user?.email ?? '') };
  if (plan.mode === 'existing') {
    await linkStatement(db, { kind: 'enquiry', refId: enquiryId, customerId: plan.customerId, matchKind: 'picked', score: 1, by: actor.id, byName: actor.name }).run();
    await syncEnquiryLinkRegion(db, enquiryId).catch(() => null);
    return { link: await getLink(db, 'enquiry', enquiryId), request: null };
  }
  const open = await requestForEnquiry(db, enquiryId);
  if (open?.status === 'pending') throw new ClientLinkError('A new-account request is already waiting for approval', 409);
  const request = await insertRequest(db, { ...plan.account, enquiryId, region: await creatorRegion(db, me), by: actor.id, byName: actor.name });
  return { link: null, request };
}

export async function enquiryLinkState(db: Db, enquiryId: string): Promise<{ link: ClientLinkRow | null; request: AccountRequest | null }> {
  const [link, request] = await Promise.all([getLink(db, 'enquiry', enquiryId), requestForEnquiry(db, enquiryId)]);
  return { link: link?.customerId ? link : null, request };
}

export function requestsFor(db: Db, access: CampaignAccess, status: string): Promise<AccountRequest[]> {
  return listRequests(db, status, access.manageAll ? null : access.regions);
}

async function pendingFor(db: Db, id: string, access: CampaignAccess): Promise<AccountRequest> {
  const req = await getRequest(db, id);
  if (!req) throw new ClientLinkError('Request not found', 404);
  if (!canManageRegion(access, req.region)) throw new ClientLinkError(`Only the sales head or a team lead of ${req.region || 'the region'} can decide this`, 403);
  if (req.status !== 'pending') throw new ClientLinkError('This request was already decided', 409);
  return req;
}

/** Approve: create the account (or link an existing one) and map the enquiry. */
export async function approveRequest(db: Db, id: string, body: any, access: CampaignAccess, me: any): Promise<AccountRequest> {
  const req = await pendingFor(db, id, access);
  const actor: Actor = { id: String(me?.user?.id ?? access.id), name: access.name };
  const linkTo = clean(body?.linkTo, 120);
  let customerId: string;
  let status: 'approved' | 'linked';
  if (linkTo) {
    const hit = await customerExists(db, linkTo);
    if (!hit) throw new ClientLinkError('That client is no longer in Customer Master', 400);
    customerId = hit.id;
    status = 'linked';
  } else {
    const type = clean(body?.customerType, 80) || req.customerType;
    if (!type) throw new ClientLinkError('Choose the client type before approving', 400);
    const created = await createCustomer({
      companyName: clean(body?.name, 200) || req.name,
      customerTypes: [type],
      contactPerson: req.contactName,
      phones: req.phone ? [req.phone] : [],
      emails: req.email ? [req.email] : [],
      zone: zoneForRegion(req.region) || '',
      state: req.state,
      district: req.district,
      pincode: req.pincode,
      latitude: req.latitude,
      longitude: req.longitude,
      notes: `Created from enquiry account request (approved by ${actor.name})`,
    }, actor);
    customerId = String((created as any)?.id ?? (created as any)?.customer?.id ?? '');
    if (!customerId) throw new ClientLinkError('Account creation returned no id', 500);
    status = 'approved';
  }
  const stmts = [decideStatement(db, id, status, customerId, actor.id, actor.name, clean(body?.note, 500))];
  if (req.enquiryId) stmts.push(linkStatement(db, { kind: 'enquiry', refId: req.enquiryId, customerId, matchKind: 'approved', score: 1, by: actor.id, byName: actor.name }));
  await db.batch(stmts);
  if (req.enquiryId) await syncEnquiryLinkRegion(db, req.enquiryId).catch(() => null);
  return (await getRequest(db, id))!;
}

export async function rejectRequest(db: Db, id: string, body: any, access: CampaignAccess, me: any): Promise<AccountRequest> {
  await pendingFor(db, id, access);
  const note = clean(body?.note, 500);
  if (!note) throw new ClientLinkError('Say why — the agent sees this note', 400);
  await decideStatement(db, id, 'rejected', '', String(me?.user?.id ?? access.id), access.name, note).run();
  return (await getRequest(db, id))!;
}
