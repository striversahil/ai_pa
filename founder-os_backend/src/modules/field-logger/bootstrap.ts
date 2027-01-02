// bootstrap.ts — everything the phone needs to work through a visit offline.
//
// State catalogue + per-client-type form sections + active/recent/pending
// sessions. The phone stores this in IndexedDB and falls back to it when the
// network disappears; the server still re-validates every queued write.
import { getAllowedTypeBases, listTypeSchemas } from '../master-data/type-bases';
import { sectionsForTypes } from '../master-data/customer-schema';
import { listCustomerChoicesForCity } from '../field-reporting/customers';
import { allDistrictStops, memberRegions, stateChoices } from './district-detect';
import { getFieldLocation } from './location';
import {
  getActiveVisitSession, listPendingVisitSessionsForMember, listVisitSessionsForMember,
} from './sessions';
import { listDrafts } from '../field-reporting/store';
import { visitForPhone } from './visits';

type Db = any;

export interface FieldSchemaSection {
  key: string;
  title: string;
  fields: Array<{ key: string; label: string; type: string; options: unknown[]; required: boolean }>;
}

export function schemaSections(schemas: any[], clientType: string): FieldSchemaSection[] {
  return sectionsForTypes(schemas, [clientType]).map((s: any) => ({
    key: String(s.key ?? ''),
    title: String(s.title ?? ''),
    fields: (s.fields ?? []).map((f: any) => ({
      key: String(f.key ?? ''),
      label: String(f.label || f.key || ''),
      type: String(f.type ?? 'text'),
      options: Array.isArray(f.options) ? f.options : [],
      required: !!f.required,
    })),
  }));
}

export async function fieldMePayload(db: Db, member: any, device: any, posting: any) {
  const [bases, stops, states] = await Promise.all([
    getAllowedTypeBases().catch(() => []) as Promise<Array<{ base: string }>>,
    allDistrictStops(db).catch(() => []),
    stateChoices(db).catch(() => [] as string[]),
  ]);
  return {
    device: { id: String(device.id), label: device.label ?? null },
    member: { id: String(member.id), name: member.name ?? '' },
    posting,
    regions: memberRegions(member),
    districts: stops,
    states,
    clientTypes: bases.map((b) => String(b.base)),
    today: new Date().toISOString().slice(0, 10),
  };
}

export async function buildFieldBootstrap(db: Db, member: any, device: any, posting: any) {
  const me = await fieldMePayload(db, member, device, posting);
  const [clients, schemas, active, sessions, pendingVisits, location, drafts, attachments] = await Promise.all([
    // Legacy fallback for an existing posting; new phones fetch by active state.
    posting?.city ? listCustomerChoicesForCity(String(posting.city)) : Promise.resolve([]),
    listTypeSchemas().catch(() => [] as any[]),
    getActiveVisitSession(db, String(member.id)).catch(() => null),
    listVisitSessionsForMember(db, String(member.id), 20).catch(() => []),
    listPendingVisitSessionsForMember(db, String(member.id), 100).catch(() => []),
    getFieldLocation(db, String(member.id)).catch(() => null),
    listDrafts(db, { staffId: String(member.id), status: "all", limit: 20, page: 1 })
      .then((page) => page.rows.filter((row) => row.provider === "field-logger" && row.formId === "visit"))
      .catch(() => []),
    db.prepare(
      `SELECT * FROM "FieldVisitAttachment" WHERE "memberId" = ? ORDER BY "createdAt" DESC LIMIT 100`,
    ).bind(String(member.id)).all()
      .then((res: any) => (res?.results ?? []).map((row: any) => ({
        id: String(row.id ?? ""), draftId: String(row.draftId ?? ""),
        sessionId: String(row.sessionId ?? ""), memberId: String(row.memberId ?? ""),
        visitId: String(row.visitId ?? ""), name: String(row.name ?? ""),
        mime: String(row.mime ?? ""), bytes: Number(row.bytes ?? 0),
        kind: String(row.kind ?? "file"), createdAt: String(row.createdAt ?? ""),
      })))
      .catch(() => []),
  ]);
  const byType: Record<string, FieldSchemaSection[]> = {};
  for (const type of me.clientTypes) byType[type] = schemaSections(schemas as any[], type);
  return {
    me,
    clients,
    schemas: byType,
    active,
    sessions,
    pendingVisits,
    visits: drafts.map(visitForPhone),
    attachments,
    location,
    generatedAt: new Date().toISOString(),
  };
}
