// visits.ts — phone-native visit intake for the Field Logger.
//
// The phone IS the source: there is no form, no mapping to configure, no
// account. The visit lands in the SAME FieldReportDraft pipeline as a
// configured form (matcher → review → preview → promote), so one approval
// flow, one audit trail, no duplicate tables.
//
// The region/city always come from the staffer's posting (never the phone),
// the staffer is always the submitter, and the visit carries its own UUID so
// a retried submit can never double-record. A visit can be filed before or
// after check-out and edited while the draft is still pending review; the
// check-in/check-out evidence always comes from the immutable session row.
import { employeeDisplayName } from '../../shared/employee-name';
import { createDraftFromSubmission } from '../field-reporting/drafts';
import { getDraft, getDraftByExternal, updateDraftVisit } from '../field-reporting/store';
import { buildReviewReasons, mapSubmission, rawSnapshot } from '../field-reporting/parse';
import {
  normalizeReportContacts, primaryContactFromMapped, syncContactsWithMapped,
} from '../field-reporting/contacts';
import { validateRequirementFollowUp } from '../field-reporting/requirement';
import { logFieldVisit } from '../field-reporting/audit';
import type {
  FieldMapping, FieldReportSource, FieldSubmission, FieldReportDraft, ReportContact,
} from '../field-reporting/types';
import { getAllowedTypeBases, listTypeSchemas } from '../master-data/type-bases';
import { sectionsForTypes } from '../master-data/customer-schema';
import { FieldError } from './pairing';
import { checkinVisitFields, checkoutVisitFields, getVisitSession, linkVisitToSession, type FieldVisitSessionRow } from './sessions';

export interface VisitInput {
  visitId: string;
  sessionId?: string;
  day: string;
  millName?: string;
  keyContact?: string;
  designation?: string;
  phone?: string;
  email?: string;
  clientType: string;
  fields?: Record<string, string>;
  extra?: Record<string, string>;
  requirement?: string;
  nextFollowUpAt?: string;
  remarks?: string;
  contacts?: unknown;
  customerId?: string;
}

/** Draft vocabulary → Customer Master target, same as a mapped form. */
const VISIT_TARGETS: Record<string, string> = {
  day: '', region: '', city: 'district', millName: 'companyName',
  keyContact: 'contactPerson', designation: 'designation', phone: 'phones', email: 'emails',
  rollerPlantNos: '', attaChakkiNos: '', chakkiSize: '', runningTime: '',
  products: '', millAgeYrs: '', machineBrand: '', requirement: '',
  nextFollowUpAt: '', remarks: 'notes',
};

const RESERVED_KEYS = new Set([
  'checkinAt', 'checkinReceivedAt', 'checkinLatitude', 'checkinLongitude', 'checkinAccuracy',
  'checkoutAt', 'checkoutReceivedAt', 'checkoutLatitude', 'checkoutLongitude',
  'checkoutAccuracy', 'checkoutGps', 'visitSessionId', 'clientId',
  'millName', 'region', 'city', 'day', 'keyContact', 'designation', 'phone', 'email',
  'requirement', 'nextFollowUpAt', 'remarks',
]);

function cleanDay(raw: unknown): string {
  const day = String(raw ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) {
    throw new FieldError('Pick the visit date');
  }
  return day;
}

function cleanVisitId(raw: unknown): string {
  const id = String(raw ?? '').trim().slice(0, 80);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) throw new FieldError('Visit id is missing — resubmit from the visit form');
  return id;
}

/** Identity mapping: phone keys already speak the draft vocabulary, plus one
 *  `extra.<key>` row per schema field of the chosen client type. */
export async function buildVisitMapping(clientType: string): Promise<FieldMapping[]> {
  const allowed = (await getAllowedTypeBases().catch(() => [])) as Array<{ base: string }>;
  if (!allowed.some((row) => String(row?.base ?? '').toLowerCase() === clientType.toLowerCase())) {
    throw new FieldError(`Unknown client type ${clientType || '(blank)'}`);
  }
  const schemas = await listTypeSchemas().catch(() => []);
  const rows: FieldMapping[] = Object.entries(VISIT_TARGETS).map(([field, target]) => ({
    sourceKey: field, sourceLabel: field, sourceType: 'text',
    draftField: field as FieldMapping['draftField'], customerTarget: target,
    transform: 'text' as const, required: field === 'day' || field === 'millName',
  }));
  const seen = new Set(rows.map((r) => r.sourceKey));
  for (const section of sectionsForTypes(schemas, [clientType])) {
    for (const field of section.fields ?? []) {
      if (!field?.key || seen.has(field.key)) continue;
      seen.add(field.key);
      rows.push({
        sourceKey: field.key, sourceLabel: field.label || field.key, sourceType: 'text',
        draftField: '', customerTarget: `extra.${field.key}`,
        transform: 'text' as const, required: !!field.required,
      });
    }
  }
  return rows;
}

function cleanContacts(input: VisitInput, mapped: Record<string, string>): ReportContact[] {
  const explicit = input?.contacts !== undefined;
  const phoneVal = String(input?.phone ?? mapped.phone ?? "").trim();
  const emailVal = String(input?.email ?? mapped.email ?? "").trim();
  const contacts = normalizeReportContacts(
    input?.contacts,
    explicit ? undefined : {
      name: input?.keyContact ?? mapped.keyContact ?? "",
      designation: input?.designation ?? mapped.designation ?? "",
      phones: phoneVal ? [phoneVal] : [],
      emails: emailVal ? [emailVal] : [],
    },
  );
  if (explicit) {
    for (const contact of contacts) {
      if (!String(contact.designation ?? "").trim()) {
        throw new FieldError("Designation is required for every contact");
      }
    }
  }
  return contacts;
}

function buildSubmission(
  session: FieldVisitSessionRow,
  input: VisitInput,
  day: string,
  mapping: FieldMapping[],
  contacts: ReportContact[],
): FieldSubmission {
  const region = String(session.region || '').trim().toUpperCase();
  const city = String(session.city || '').trim();
  const millName = session.clientName;
  const primary = contacts[0];
  const keyContact = contacts.length > 0 ? primary.name : String(input?.keyContact ?? "").slice(0, 200);
  const designation = contacts.length > 0 ? primary.designation : String(input?.designation ?? "").slice(0, 120);
  const phone = contacts.length > 0 ? primary.phones.join(", ") : String(input?.phone ?? "").slice(0, 40);
  const email = contacts.length > 0 ? primary.emails.join(", ") : String(input?.email ?? "").slice(0, 200);
  const requirement = String(input?.requirement ?? "").slice(0, 4000);
  const nextFollowUpAt = String(input?.nextFollowUpAt ?? "").slice(0, 10);
  const fields: FieldSubmission['fields'] = [
    { key: 'day', label: 'Visit date', type: 'date', value: day },
    { key: 'region', label: 'Region', type: 'text', value: region },
    { key: 'city', label: 'City', type: 'text', value: city },
    { key: 'millName', label: 'Mill name', type: 'text', value: millName },
    { key: 'keyContact', label: 'Key contact', type: 'text', value: keyContact },
    { key: 'designation', label: 'Designation', type: 'text', value: designation },
    { key: 'phone', label: 'Phone', type: 'phone', value: phone },
    { key: 'email', label: 'E-mail', type: 'email', value: email },
    { key: 'requirement', label: 'Requirement', type: 'text', value: requirement },
    { key: 'nextFollowUpAt', label: 'Next follow-up date', type: 'date', value: nextFollowUpAt },
    { key: 'remarks', label: 'Remarks', type: 'text', value: String(input?.remarks ?? "").slice(0, 4000) },
    ...(session.clientId ? [{ key: 'clientId', label: 'Client ID', type: 'text', value: session.clientId }] : []),
    ...checkinVisitFields(session),
    ...checkoutVisitFields(session),
  ];
  const added = new Set(fields.map((f) => f.key));
  for (const source of [input?.fields, input?.extra]) {
    for (const [key, value] of Object.entries(source ?? {})) {
      const text = String(value ?? "").slice(0, 20000);
      if (!text || RESERVED_KEYS.has(key) || added.has(key)) continue;
      added.add(key);
      fields.push({ key, label: key, type: 'text', value: text });
    }
  }
  return {
    provider: 'field-logger', formId: 'visit', formName: 'Field visit',
    externalSubmissionId: input.visitId, submittedAt: new Date().toISOString(), fields,
  };
}

function sourceFor(member: any, mapping: FieldMapping[], clientType: string): FieldReportSource {
  return {
    id: `field-logger:${member.id}`, label: 'Field Logger', provider: 'field-logger',
    instanceKey: String(member.id), formId: 'visit', formName: 'Field visit',
    clientType, active: true, mapping,
    regionOwners: {}, mappingVersion: 1, lastDeliveryAt: '',
    createdBy: '', createdByName: '', createdAt: '', updatedBy: '', updatedByName: '', updatedAt: '',
  };
}

function validateVisitInput(input: VisitInput): { day: string; requirement: string; nextFollowUpAt: string } {
  const day = cleanDay(input?.day);
  const check = validateRequirementFollowUp({
    requirement: input?.requirement,
    nextFollowUpAt: input?.nextFollowUpAt,
  });
  if (!check.ok) throw new FieldError(check.error, 400);
  return { day, requirement: check.requirement, nextFollowUpAt: check.nextFollowUpAt };
}

/** A visit is always filed by its collector, into their posted region/city. */
export async function submitVisit(
  db: any, member: any, posting: { region: string; city: string } | null, input: VisitInput,
) {
  const visitId = cleanVisitId(input?.visitId);
  const checked = validateVisitInput(input);
  const sessionId = String(input?.sessionId ?? '').trim();
  const session = sessionId ? await getVisitSession(db, sessionId) : null;
  if (!session || session.memberId !== String(member.id)) {
    throw new FieldError('Check in at the client before filing this visit', 409);
  }
  if (session.status === 'cancelled') {
    throw new FieldError('This check-in was cancelled — check in again to file a visit', 409);
  }
  if (session.visitId && session.visitId !== visitId) {
    throw new FieldError('A visit is already filed for this check-in', 409);
  }
  const region = String(session.region || posting?.region || '').trim().toUpperCase();
  const city = String(session.city || posting?.city || '').trim();
  if (!region || !city) throw new FieldError('Location not detected — check in again from the client');
  const clientType = String(input?.clientType || session.clientType || '').trim();
  const mapping = await buildVisitMapping(clientType);
  const mappedBase: Record<string, string> = {
    keyContact: String(input?.keyContact ?? ''), designation: String(input?.designation ?? ''),
    phone: String(input?.phone ?? ''), email: String(input?.email ?? ''),
  };
  const contacts = cleanContacts(input, mappedBase);
  const normalizedInput: VisitInput = {
    ...input, day: checked.day, requirement: checked.requirement,
    nextFollowUpAt: checked.nextFollowUpAt,
  };
  const submission = buildSubmission(session, normalizedInput, checked.day, mapping, contacts);
  const source = sourceFor(member, mapping, clientType);
  const { draft, created } = await createDraftFromSubmission(db, source, submission, new Date().toISOString());
  const actor = { id: String(member.id), name: employeeDisplayName(member) };
  if (created) {
    const mapped = mapSubmission(submission, mapping);
    draft.clientType = clientType;
    draft.day = checked.day;
    draft.mapped = mapped.mapped;
    draft.extra = mapped.extra;
    draft.raw = rawSnapshot(submission);
    draft.mapping = mapping;
    draft.contacts = syncContactsWithMapped(contacts, draft.mapped);
    if (!draft.staffId) draft.staffId = String(member.id);
    draft.staffName = employeeDisplayName(member);
    draft.reviewReasons = buildReviewReasons({
      mapped: draft.mapped, region: draft.region, staffId: draft.staffId,
      matchKind: draft.match.kind,
    });
    draft.status = draft.reviewReasons.length > 0 ? 'needs_review' : 'draft';
    draft.updatedBy = actor.id;
    draft.updatedByName = actor.name;
    draft.updatedAt = new Date().toISOString();
    await updateDraftVisit(db, draft, actor, draft.updatedAt);
  }
  await linkVisitToSession(db, String(member.id), session.id, visitId);
  const fresh = created ? ((await getDraft(db, draft.id)) ?? draft) : draft;
  return { draft: fresh, created };
}

/** Post-checkout / pending-review edit. Session evidence fields are re-read
 *  from the immutable session row and never accepted from the phone body. */
export async function updateVisit(
  db: any, member: any, rawVisitId: unknown, input: VisitInput,
): Promise<FieldReportDraft> {
  const visitId = cleanVisitId(rawVisitId ?? input?.visitId);
  const draft = await getDraftByExternal(db, 'field-logger', String(member.id), 'visit', visitId);
  if (!draft) throw new FieldError('Visit not found', 404);
  if (draft.status !== 'draft' && draft.status !== 'needs_review') {
    throw new FieldError(`This visit is already ${draft.status} and cannot be edited`, 409);
  }
  const sessionId = String(input?.sessionId ?? draft.extra.find((e) => e.key === 'visitSessionId')?.value ?? '').trim();
  const session = sessionId ? await getVisitSession(db, sessionId) : null;
  if (!session || session.memberId !== String(member.id) || (session.visitId && session.visitId !== visitId)) {
    throw new FieldError('Visit session not found', 404);
  }
  if (session.status === 'cancelled') throw new FieldError('This check-in was cancelled', 409);
  const day = input?.day || draft.day;
  const requirement = input?.requirement !== undefined ? input.requirement : (draft.mapped.requirement ?? '');
  const nextFollowUpAt = input?.nextFollowUpAt !== undefined ? input.nextFollowUpAt : (draft.mapped.nextFollowUpAt ?? '');
  const checked = validateVisitInput({ ...input, day, requirement, nextFollowUpAt });
  const clientType = String(input?.clientType || draft.clientType || session.clientType || '').trim();
  const mapping = await buildVisitMapping(clientType);
  const mappedBase = {
    keyContact: String(input?.keyContact ?? draft.mapped.keyContact ?? ''),
    designation: String(input?.designation ?? draft.mapped.designation ?? ''),
    phone: String(input?.phone ?? draft.mapped.phone ?? ''),
    email: String(input?.email ?? draft.mapped.email ?? ''),
  };
  const contacts = cleanContacts(input, mappedBase);
  const previousExtra = Object.fromEntries(
    (draft.extra ?? []).filter((row) => row?.key && !RESERVED_KEYS.has(row.key)).map((row) => [row.key, row.value]),
  );
  const normalizedInput: VisitInput = {
    ...input, visitId, sessionId: session.id, day: checked.day,
    keyContact: mappedBase.keyContact, designation: mappedBase.designation,
    phone: mappedBase.phone, email: mappedBase.email,
    requirement: checked.requirement, nextFollowUpAt: checked.nextFollowUpAt,
    remarks: input?.remarks !== undefined ? input.remarks : (draft.mapped.remarks ?? ''),
    extra: { ...previousExtra, ...(input?.extra ?? {}) },
  };
  const submission = buildSubmission(session, normalizedInput, checked.day, mapping, contacts);
  const mapped = mapSubmission(submission, mapping);
  draft.clientType = clientType;
  draft.day = checked.day;
  draft.mapped = mapped.mapped;
  draft.extra = mapped.extra;
  draft.raw = rawSnapshot(submission);
  draft.mapping = mapping;
  draft.contacts = syncContactsWithMapped(contacts, draft.mapped);
  draft.reviewReasons = buildReviewReasons({
    mapped: draft.mapped, region: draft.region, staffId: draft.staffId,
    matchKind: draft.match.kind,
  });
  draft.status = draft.reviewReasons.length > 0 ? 'needs_review' : 'draft';
  const actor = { id: String(member.id), name: employeeDisplayName(member) };
  const now = new Date().toISOString();
  if (!draft.staffId) draft.staffId = actor.id;
  if (!draft.staffName) draft.staffName = actor.name;
  draft.updatedBy = actor.id;
  draft.updatedByName = actor.name;
  draft.updatedAt = now;
  const changed = await updateDraftVisit(db, draft, actor, now);
  if (!changed) {
    const fresh = await getDraft(db, draft.id);
    if (fresh && fresh.status !== 'draft' && fresh.status !== 'needs_review') {
      throw new FieldError(`This visit is already ${fresh.status} and cannot be edited`, 409);
    }
    throw new FieldError('Visit could not be updated', 409);
  }
  await logFieldVisit({
    draftId: draft.id, sourceLabel: draft.sourceLabel, eventType: 'fieldvisit.reviewed',
    actorName: actor.name, source: 'API', note: 'Visit details edited from field phone',
  }).catch(() => undefined);
  return (await getDraft(db, draft.id)) ?? draft;
}

/** Compact draft projection for the phone bootstrap / session read. */
export function visitForPhone(draft: FieldReportDraft) {
  return {
    visitId: draft.externalSubmissionId,
    draftId: draft.id,
    status: draft.status,
    day: draft.day,
    clientType: draft.clientType,
    mapped: draft.mapped,
    extra: draft.extra,
    contacts: draft.contacts,
    updatedAt: draft.updatedAt,
  };
}

export function contactsFromDraft(draft: FieldReportDraft): ReportContact[] {
  return draft.contacts.length > 0 ? draft.contacts : syncContactsWithMapped([], draft.mapped);
}

export function primaryFromDraft(draft: FieldReportDraft): ReportContact {
  return contactsFromDraft(draft)[0] ?? primaryContactFromMapped(draft.mapped);
}
