// ── Client link: orchestration ───────────────────────────────────────────────
// Founder decisions (2026-12-08 / 2026-12-30): every NEW enquiry names its
// Customer Master account — an existing one (picked) or a new one. Approved
// users (canEditMaster: appointed editors + sales-head/root) create the new
// client directly from the complete popup; everyone else submits the FULL
// payload as a ClientAccountRequest for team-lead/sales-head approval.
import { createCustomer } from '../master-data/create';
import { canEditMaster } from '../master-data/editors';
import { resolveClientLocation } from '../master-data/location-resolve';
import { validateAccountMandatory } from '../master-data/account-fields';
import { getAllowedTypeBases } from '../master-data/type-bases';
import { normalizeCustomerTypes } from '../master-data/customer-schema';
import { prepareUnit, type PreparedUnit } from '../master-data/units';
import {
  cleanBlock, cleanText, normalizeEmail, normalizePhone, uniqueList,
} from '../master-data/parse';
import { syncEnquiryLinkRegion } from '../sales-regions/region-sync';
import { canManageRegion } from '../campaigns/access';
import type { CampaignAccess } from '../campaigns/types';
import { resolveSelfTelecallerId } from '../telecalling/self-roster';
import {
  customerExists, decideStatement, getLink, getRequest, insertRequest, linkStatement, listRequests,
  requestForEnquiry, updateRequestFieldsStatement,
} from './store';
import {
  ClientLinkError, type AccountPayload, type AccountRequest, type ClientLinkRow,
} from './types';
import type { CreateCustomerInput, CustomerUnit, CustomerUnitInput } from '../master-data/types';

type Db = D1Database;
type Actor = { id: string; name: string };

const clean = (v: unknown, max: number): string => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export type LinkPlan =
  | { mode: 'existing'; customerId: string; name: string; unitId: string; unitName: string }
  | { mode: 'request'; account: AccountPayload };

async function resolveCustomerUnit(
  db: Db, customerId: string, unitIdRaw: unknown,
): Promise<{ unitId: string; unitName: string }> {
  const unitId = clean(unitIdRaw, 60);
  const res: any = await db.prepare(
    `SELECT id, name FROM "CustomerUnit" WHERE customerId = ? ORDER BY name COLLATE NOCASE, id`,
  ).bind(customerId).all().catch(() => ({ results: [] }));
  const units = (res?.results ?? []) as Array<{ id: string; name: string }>;
  if (units.length === 0) return { unitId: '', unitName: '' };
  if (!unitId) {
    if (units.length === 1) return { unitId: String(units[0].id), unitName: String(units[0].name ?? '') };
    throw new ClientLinkError('Choose which unit / location this enquiry is for', 400);
  }
  const hit = units.find((u) => String(u.id) === unitId);
  if (!hit) throw new ClientLinkError('That unit is not part of this client — pick again', 400);
  return { unitId: String(hit.id), unitName: String(hit.name ?? '') };
}

function preparedUnitInput(unit: PreparedUnit): CustomerUnitInput {
  const o = unit.overrides as any;
  return {
    id: unit.id, name: unit.name, country: unit.country, state: unit.state, district: unit.district,
    pincode: unit.pincode, latitude: unit.latitude, longitude: unit.longitude,
    contactPerson: o.contactPerson ?? null, designation: o.designation ?? null,
    phones: o.phones ?? null, emails: o.emails ?? null, secondaryContacts: o.secondaryContacts ?? null,
    gstin: o.gstin ?? null, notes: o.notes ?? null, shippingAddress: o.shippingAddress ?? null,
    billingAddress: o.billingAddress ?? null, officeAddress: o.officeAddress ?? null,
    factoryAddress: o.factoryAddress ?? null, extra: o.extra ?? null,
  };
}

async function normalizeNewAccount(db: Db, n: any): Promise<AccountPayload> {
  if (!n || typeof n !== 'object') {
    throw new ClientLinkError("Pick the client's account from Customer Master, or request a new account", 400);
  }
  const name = clean(n.name ?? n.companyName, 200);
  const contactName = clean(n.contactName ?? n.contactPerson, 120);
  const designation = clean(n.designation, 80);
  const phoneRaw = Array.isArray(n.phones) && n.phones.length ? n.phones[0] : n.phone;
  const phones = uniqueList([
    ...(Array.isArray(n.phones) ? n.phones : []),
    ...(typeof n.phone === 'string' ? n.phone.split(/[,;\n]/) : []),
  ].map(normalizePhone).filter(Boolean)).slice(0, 20);
  if (phones.length === 0 && phoneRaw) {
    const one = normalizePhone(phoneRaw);
    if (one) phones.push(one);
  }
  const required = validateAccountMandatory({
    companyName: name, contactPerson: contactName, designation, phone: phones[0] ?? clean(phoneRaw, 40),
    state: clean(n.state, 80),
  });
  if (!required.ok) throw new ClientLinkError(`New account: ${required.message}`, 400);
  const emailList = uniqueList([
    ...(Array.isArray(n.emails) ? n.emails : []),
    ...(typeof n.email === 'string' ? n.email.split(/[,;\n]/) : []),
  ].map(normalizeEmail).filter(Boolean)).slice(0, 20);
  const rawTypes = Array.isArray(n.customerTypes) && n.customerTypes.length
    ? n.customerTypes
    : (n.customerType ? [n.customerType] : []);
  const requested = normalizeCustomerTypes(rawTypes);
  if (requested.length === 0) throw new ClientLinkError('New account: choose at least one client type', 400);
  const allowed = await getAllowedTypeBases();
  const canonical: string[] = [];
  for (const base of requested) {
    const hit = allowed.find((a) => a.base.toLowerCase() === base.toLowerCase());
    if (!hit) throw new ClientLinkError(`New account: unknown client type "${base}"`, 400);
    if (!canonical.some((b) => b.toLowerCase() === hit.base.toLowerCase())) canonical.push(hit.base);
  }
  const country = clean(n.country, 80) || 'India';
  const location = await resolveClientLocation(db, {
    country, state: required.value.state, district: clean(n.district, 80),
    pincode: clean(n.pincode, 12).replace(/\s+/g, ''),
    latitude: clean(n.latitude, 20), longitude: clean(n.longitude, 20),
  });
  if (!location.ok) {
    if (location.code === 'district_required') throw new ClientLinkError('New account: district / city is required for this state', 400);
    throw new ClientLinkError(`New account: ${location.message}`, 400);
  }
  const rawUnits = Array.isArray(n.units) ? n.units : [];
  if (rawUnits.length > 20) throw new ClientLinkError('New account: at most 20 units per client', 400);
  const units: CustomerUnitInput[] = [];
  const seenNames = new Set<string>();
  for (const raw of rawUnits) {
    const prepared = await prepareUnit(db, {
      id: 'pending', country, customerTypes: canonical,
    }, raw, null);
    if (seenNames.has(prepared.nameKey)) {
      throw new ClientLinkError(`New account: unit "${prepared.name}" appears twice`, 400);
    }
    seenNames.add(prepared.nameKey);
    units.push(preparedUnitInput(prepared));
  }
  let enquiryUnitName = clean(n.enquiryUnitName, 120);
  if (units.length > 0) {
    if (!enquiryUnitName && units.length === 1) enquiryUnitName = units[0].name || '';
    const hit = units.find((u) => String(u.name).toLowerCase() === enquiryUnitName.toLowerCase());
    if (!hit) throw new ClientLinkError('New account: choose which unit this enquiry is for', 400);
    enquiryUnitName = String(hit.name);
  } else {
    enquiryUnitName = '';
  }
  const account: AccountPayload = {
    name: required.value.companyName, contactName: required.value.contactPerson,
    designation: required.value.designation, phone: phones[0] ?? required.value.phones[0] ?? '',
    phones, email: emailList[0] ?? '', customerType: canonical[0] ?? '',
    customerTypes: canonical, emails: emailList, gstin: clean(n.gstin, 20).toUpperCase(),
    country, state: location.state, district: location.district, pincode: location.pincode,
    latitude: location.latitude, longitude: location.longitude,
    shippingAddress: cleanBlock(n.shippingAddress, 600), billingAddress: cleanBlock(n.billingAddress, 600),
    officeAddress: cleanBlock(n.officeAddress, 600), factoryAddress: cleanBlock(n.factoryAddress, 600),
    notes: cleanBlock(n.notes, 2000), units, enquiryUnitName,
  };
  const dup: any = await db.prepare(
    `SELECT id, COALESCE(NULLIF(TRIM(displayName),''), companyName) AS name FROM core_customer
      WHERE (LOWER(TRIM(companyName)) = LOWER(?) OR LOWER(TRIM(displayName)) = LOWER(?)) AND (status IS NULL OR status <> 'DELETED') LIMIT 1`,
  ).bind(account.name, account.name).first().catch(() => null);
  if (dup) throw new ClientLinkError(`"${dup.name}" is already in Customer Master — pick it instead of requesting a new account`, 409);
  return account;
}

/** Validate the form's `clientLink` BEFORE the enquiry is written. */
export async function planClientLink(db: Db, raw: any): Promise<LinkPlan> {
  const customerId = clean(raw?.customerId, 120);
  if (customerId) {
    const hit = await customerExists(db, customerId);
    if (!hit) throw new ClientLinkError('That client is no longer in Customer Master — search again', 400);
    const unit = await resolveCustomerUnit(db, hit.id, raw?.unitId);
    return { mode: 'existing', customerId: hit.id, name: hit.name, ...unit };
  }
  return { mode: 'request', account: await normalizeNewAccount(db, raw?.newAccount) };
}

function accountToCreateInput(account: AccountPayload): CreateCustomerInput {
  return {
    companyName: account.name,
    customerTypes: account.customerTypes.length ? account.customerTypes : (account.customerType ? [account.customerType] : []),
    contactPerson: account.contactName,
    designation: account.designation,
    phones: account.phones.length ? account.phones : (account.phone ? [account.phone] : []),
    emails: account.emails.length ? account.emails : (account.email ? [account.email] : []),
    gstin: account.gstin,
    country: account.country || 'India',
    state: account.state, district: account.district, pincode: account.pincode,
    latitude: account.latitude, longitude: account.longitude,
    shippingAddress: account.shippingAddress, billingAddress: account.billingAddress,
    officeAddress: account.officeAddress, factoryAddress: account.factoryAddress,
    notes: account.notes,
    units: account.units,
  };
}

function pickUnitId(units: CustomerUnit[], unitName: string): string {
  if (!units.length) return '';
  const hit = units.find((u) => u.name.toLowerCase() === unitName.toLowerCase());
  if (hit) return hit.id;
  return units.length === 1 ? units[0].id : '';
}

/** The creator's region (their roster row) — the request goes to that region's approvers. */
export async function creatorRegion(db: Db, me: any): Promise<string> {
  const selfId = await resolveSelfTelecallerId(me).catch(() => null);
  if (!selfId) return '';
  const r: any = await db.prepare('SELECT region FROM Telecaller WHERE id = ? LIMIT 1').bind(selfId).first().catch(() => null);
  return clean(r?.region, 8);
}

/** Team leads review account requests; a normal sales agent raises them. */
export async function assertCanRaiseAccountRequest(db: Db, me: any): Promise<void> {
  const selfId = await resolveSelfTelecallerId(me).catch(() => null);
  if (!selfId) return;
  const staff: any = await db.prepare('SELECT type FROM Telecaller WHERE id = ? LIMIT 1').bind(selfId).first().catch(() => null);
  if (String(staff?.type ?? '') === 'team_lead') {
    throw new ClientLinkError('Team leads review account requests — ask a sales agent to raise it', 403);
  }
}

/** Write the planned link for an enquiry that now exists. */
export async function applyClientLink(db: Db, enquiryId: string, plan: LinkPlan, me: any): Promise<{ link: ClientLinkRow | null; request: AccountRequest | null }> {
  const actor: Actor = { id: String(me?.user?.id ?? ''), name: String(me?.user?.name ?? me?.user?.email ?? '') };
  if (plan.mode === 'existing') {
    await linkStatement(db, {
      kind: 'enquiry', refId: enquiryId, customerId: plan.customerId, unitId: plan.unitId,
      matchKind: 'picked', score: 1, by: actor.id, byName: actor.name,
    }).run();
    await syncEnquiryLinkRegion(db, enquiryId).catch(() => null);
    return { link: await getLink(db, 'enquiry', enquiryId), request: null };
  }
  if (canEditMaster(me)) {
    const created = await createCustomer(accountToCreateInput(plan.account), actor);
    const unitId = pickUnitId(created.units ?? [], plan.account.enquiryUnitName);
    await linkStatement(db, {
      kind: 'enquiry', refId: enquiryId, customerId: created.id, unitId,
      matchKind: 'picked', score: 1, by: actor.id, byName: actor.name,
    }).run();
    await syncEnquiryLinkRegion(db, enquiryId).catch(() => null);
    return { link: await getLink(db, 'enquiry', enquiryId), request: null };
  }
  await assertCanRaiseAccountRequest(db, me);
  const open = await requestForEnquiry(db, enquiryId);
  if (open?.status === 'pending') throw new ClientLinkError('A new-account request is already waiting for approval', 409);
  const request = await insertRequest(db, {
    ...plan.account, enquiryId, region: await creatorRegion(db, me), by: actor.id, byName: actor.name,
  });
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

function legacyPayload(req: AccountRequest): AccountPayload {
  const type = req.customerType || '';
  return {
    name: req.name, contactName: req.contactName, designation: req.designation,
    phone: req.phone, phones: req.phone ? [req.phone] : [], email: req.email,
    customerType: type, customerTypes: type ? [type] : [], emails: req.email ? [req.email] : [],
    gstin: '', country: 'India', state: req.state, district: req.district, pincode: req.pincode,
    latitude: req.latitude, longitude: req.longitude,
    shippingAddress: '', billingAddress: '', officeAddress: '', factoryAddress: '',
    notes: '', units: [], enquiryUnitName: '',
  };
}

/** Approve: create the account (or link an existing one) and map the enquiry. */
export async function approveRequest(db: Db, id: string, body: any, access: CampaignAccess, me: any): Promise<AccountRequest> {
  const req = await pendingFor(db, id, access);
  const actor: Actor = { id: String(me?.user?.id ?? access.id), name: access.name };
  const linkTo = clean(body?.linkTo, 120);
  let customerId: string;
  let status: 'approved' | 'linked';
  let linkUnitId = '';
  const stmts: D1PreparedStatement[] = [];
  if (linkTo) {
    const hit = await customerExists(db, linkTo);
    if (!hit) throw new ClientLinkError('That client is no longer in Customer Master', 400);
    customerId = hit.id;
    status = 'linked';
    const unit = await resolveCustomerUnit(db, customerId, body?.unitId);
    linkUnitId = unit.unitId;
  } else {
    const base = req.payload ?? legacyPayload(req);
    const reviewedType = clean(body?.customerType, 80) || base.customerType;
    const customerTypes = reviewedType
      ? uniqueList([reviewedType, ...(base.customerTypes ?? [])])
      : base.customerTypes;
    const reviewed = {
      name: clean(body?.name, 200) || base.name,
      contactName: clean(body?.contactName, 120) || base.contactName,
      designation: clean(body?.designation, 80) || base.designation,
      phone: clean(body?.phone, 40) || base.phone,
      email: clean(body?.email, 160).toLowerCase() || base.email,
      state: clean(body?.state, 80) || base.state,
      district: clean(body?.district, 80) || base.district,
      pincode: clean(body?.pincode, 12).replace(/\s+/g, '') || base.pincode,
      customerType: reviewedType,
    };
    if (!reviewed.customerType) throw new ClientLinkError('Choose the client type before approving', 400);
    const locationChanged = reviewed.state !== req.state || reviewed.district !== req.district || reviewed.pincode !== req.pincode;
    const payload: AccountPayload = {
      ...base,
      name: reviewed.name, contactName: reviewed.contactName, designation: reviewed.designation,
      phone: reviewed.phone, phones: base.phones.length ? base.phones : (reviewed.phone ? [reviewed.phone] : []),
      email: reviewed.email, emails: base.emails.length ? base.emails : (reviewed.email ? [reviewed.email] : []),
      customerType: reviewed.customerType, customerTypes,
      state: reviewed.state, district: reviewed.district, pincode: reviewed.pincode,
      latitude: locationChanged ? '' : base.latitude, longitude: locationChanged ? '' : base.longitude,
      notes: base.notes || `Created from enquiry account request (approved by ${actor.name})`,
    };
    const created = await createCustomer(accountToCreateInput(payload), actor);
    customerId = String((created as any)?.id ?? '');
    if (!customerId) throw new ClientLinkError('Account creation returned no id', 500);
    linkUnitId = pickUnitId(created.units ?? [], payload.enquiryUnitName);
    status = 'approved';
    stmts.push(updateRequestFieldsStatement(db, id, reviewed));
  }
  stmts.push(decideStatement(db, id, status, customerId, actor.id, actor.name, clean(body?.note, 500)));
  if (req.enquiryId) {
    stmts.push(linkStatement(db, {
      kind: 'enquiry', refId: req.enquiryId, customerId, unitId: linkUnitId,
      matchKind: 'approved', score: 1, by: actor.id, byName: actor.name,
    }));
  }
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
