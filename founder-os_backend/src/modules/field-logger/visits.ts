// visits.ts — phone-native visit intake for the Field Logger.
//
// The phone IS the source: there is no form, no mapping to configure, no
// account. The visit lands in the SAME FieldReportDraft pipeline as a
// configured form (matcher → review → preview → promote), so one approval
// flow, one audit trail, no duplicate tables.
//
// The region/city always come from the staffer's posting (never the phone),
// the staffer is always the submitter, and the visit carries its own UUID so
// a retried submit can never double-record.
import { employeeDisplayName } from '../../shared/employee-name';
import { createDraftFromSubmission } from '../field-reporting/drafts';
import { updateDraftReview } from '../field-reporting/store';
import { buildReviewReasons } from '../field-reporting/parse';
import type { FieldMapping, FieldReportSource, FieldSubmission } from '../field-reporting/types';
import { getAllowedTypeBases, listTypeSchemas } from '../master-data/type-bases';
import { sectionsForTypes } from '../master-data/customer-schema';
import { FieldError } from './pairing';
import { checkinVisitFields, getVisitSession, linkVisitToSession } from './sessions';

export interface VisitInput {
  visitId: string;
  sessionId?: string;
  day: string;
  millName: string;
  keyContact?: string;
  designation?: string;
  phone?: string;
  clientType: string;
  fields?: Record<string, string>;
  extra?: Record<string, string>;
  remarks?: string;
  customerId?: string;
}

/** Draft vocabulary → Customer Master target, same as a mapped form. */
const VISIT_TARGETS: Record<string, string> = {
  day: '', region: '', city: 'district', millName: 'companyName',
  keyContact: 'contactPerson', designation: 'designation', phone: 'phones',
  rollerPlantNos: '', attaChakkiNos: '', chakkiSize: '', runningTime: '',
  products: '', millAgeYrs: '', machineBrand: '', requirement: '', remarks: 'notes',
};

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

/** A visit is always filed by its collector, into their posted region/city. */
export async function submitVisit(
  db: any, member: any, posting: { region: string; city: string } | null, input: VisitInput,
) {
  const visitId = cleanVisitId(input?.visitId);
  const day = cleanDay(input?.day);
  const sessionId = String(input?.sessionId ?? '').trim();
  const session = sessionId ? await getVisitSession(db, sessionId) : null;
  if (!session || session.memberId !== String(member.id)) {
    throw new FieldError('Check in at the client before filing this visit', 409);
  }
  if (session.status !== 'active') {
    throw new FieldError('This check-in is already closed — check in again to file another visit', 409);
  }
  if (session.visitId && session.visitId !== visitId) {
    throw new FieldError('A visit is already filed for this check-in', 409);
  }
  const region = String(session.region || posting?.region || '').trim().toUpperCase();
  const city = String(session.city || posting?.city || '').trim();
  if (!region || !city) throw new FieldError('Location not detected — check in again from the client');
  const millName = session.clientName;
  const clientType = String(input?.clientType || session.clientType || '').trim();
  const mapping = await buildVisitMapping(clientType);

  const fields: FieldSubmission['fields'] = [
    { key: 'day', label: 'Visit date', type: 'date', value: day },
    { key: 'region', label: 'Region', type: 'text', value: region },
    { key: 'city', label: 'City', type: 'text', value: city },
    { key: 'millName', label: 'Mill name', type: 'text', value: millName },
    { key: 'keyContact', label: 'Key contact', type: 'text', value: String(input?.keyContact ?? '').slice(0, 200) },
    { key: 'designation', label: 'Designation', type: 'text', value: String(input?.designation ?? '').slice(0, 120) },
    { key: 'phone', label: 'Phone', type: 'phone', value: String(input?.phone ?? '').slice(0, 40) },
    ...(session.clientId ? [{ key: 'clientId', label: 'Client ID', type: 'text', value: session.clientId }] : []),
    ...checkinVisitFields(session),
  ];
  for (const [key, value] of Object.entries(input?.fields ?? {})) {
    const text = String(value ?? '').slice(0, 20000);
    if (!text) continue;
    fields.push({ key, label: key, type: 'text', value: text });
  }
  for (const [key, value] of Object.entries(input?.extra ?? {})) {
    const text = String(value ?? '').slice(0, 20000);
    if (!text) continue;
    fields.push({ key, label: key, type: 'text', value: text });
  }
  if (input?.remarks) fields.push({ key: 'remarks', label: 'Remarks', type: 'text', value: String(input.remarks).slice(0, 4000) });

  const submission: FieldSubmission = {
    provider: 'field-logger', formId: 'visit', formName: 'Field visit',
    externalSubmissionId: visitId, submittedAt: new Date().toISOString(), fields,
  };
  const source: FieldReportSource = {
    id: `field-logger:${member.id}`, label: 'Field Logger', provider: 'field-logger',
    instanceKey: String(member.id), formId: 'visit', formName: 'Field visit',
    clientType, active: true, mapping,
    regionOwners: {}, mappingVersion: 1, lastDeliveryAt: '',
    createdBy: '', createdByName: '', createdAt: '', updatedBy: '', updatedByName: '', updatedAt: '',
  };
  const { draft, created } = await createDraftFromSubmission(db, source, submission, new Date().toISOString());
  await linkVisitToSession(db, String(member.id), session.id, visitId);
  // The collector is always the submitter: the legacy staff table does not
  // know HR-seated field staff, so stamp them directly and recompute.
  if (!draft.staffId) {
    draft.staffId = String(member.id);
    draft.staffName = employeeDisplayName(member);
    draft.reviewReasons = buildReviewReasons({
      mapped: draft.mapped, region: draft.region, staffId: draft.staffId,
      matchKind: draft.match.kind,
    });
    draft.status = draft.reviewReasons.length > 0 ? 'needs_review' : 'draft';
    draft.updatedAt = new Date().toISOString();
    await updateDraftReview(db, draft, { id: String(member.id), name: employeeDisplayName(member) }, draft.updatedAt);
  }
  return { draft, created };
}
