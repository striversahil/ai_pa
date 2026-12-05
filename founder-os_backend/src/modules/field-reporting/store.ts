// store.ts — D1 persistence for configured sources and review drafts.
//
// Rows keep snapshots (mappingJson, rawJson, mappedJson) so the review desk
// sees what arrived even after Sales Controller changes the mapping.
import type {
  ExtraAnswer, FieldMapping, FieldReportDraft, FieldReportSource, MatchInfo,
} from "./types";

type Db = any;

function text(value: unknown): string {
  return value === null || value === undefined ? "" : String(value);
}

function parseArray<T>(raw: unknown): T[] {
  try {
    const value = JSON.parse(text(raw) || "[]");
    return Array.isArray(value) ? value as T[] : [];
  } catch {
    return [];
  }
}

function parseObject(raw: unknown): Record<string, any> {
  try {
    const value = JSON.parse(text(raw) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

export function parseMapping(raw: unknown): FieldMapping[] {
  return parseArray<FieldMapping>(raw).filter((row) => !!text(row?.sourceKey));
}

export function sourceFromRow(row: any): FieldReportSource {
  return {
    id: text(row.id),
    label: text(row.label),
    provider: text(row.provider),
    instanceKey: text(row.instanceKey),
    formId: text(row.formId),
    formName: text(row.formName),
    clientType: text(row.clientType),
    active: Number(row.active) === 1,
    mapping: parseMapping(row.mappingJson),
    regionOwners: parseObject(row.regionOwnersJson) as Record<string, string>,
    mappingVersion: Number(row.mappingVersion) || 1,
    lastDeliveryAt: text(row.lastDeliveryAt),
    createdBy: text(row.createdBy),
    createdByName: text(row.createdByName),
    createdAt: text(row.createdAt),
    updatedBy: text(row.updatedBy),
    updatedByName: text(row.updatedByName),
    updatedAt: text(row.updatedAt),
  };
}

export function draftFromRow(row: any): FieldReportDraft {
  const candidateRows = parseArray<any>(row.matchCandidatesJson);
  const match: MatchInfo = {
    kind: (text(row.matchKind) || "") as MatchInfo["kind"],
    source: (text(row.matchSource) || "") as MatchInfo["source"],
    masterId: text(row.matchMasterId),
    masterName: text(row.matchMasterName),
    candidates: candidateRows.map((candidate) => ({
      id: text(candidate.id), name: text(candidate.name),
      region: text(candidate.region), state: text(candidate.state),
      typeBase: text(candidate.typeBase),
    })),
  };
  return {
    id: text(row.id), sourceId: text(row.sourceId), sourceLabel: text(row.sourceLabel),
    provider: text(row.provider), instanceKey: text(row.instanceKey),
    formId: text(row.formId), formName: text(row.formName), clientType: text(row.clientType),
    externalSubmissionId: text(row.externalSubmissionId),
    submittedAt: text(row.submittedAt), receivedAt: text(row.receivedAt),
    day: text(row.day), raw: parseObject(row.rawJson),
    mapped: parseObject(row.mappedJson) as Record<string, string>,
    extra: parseArray<ExtraAnswer>(row.extraJson),
    mapping: parseMapping(row.mappingJson),
    mappingVersion: Number(row.mappingVersion) || 1,
    regionRaw: text(row.regionRaw), region: text(row.region),
    staffId: text(row.staffId), staffName: text(row.staffName),
    match, reviewReasons: parseArray<string>(row.reviewReasonsJson),
    status: (text(row.status) || "draft") as FieldReportDraft["status"],
    customerAction: (text(row.customerAction) || "") as FieldReportDraft["customerAction"],
    confirmedCustomerId: text(row.confirmedCustomerId),
    appliedPatch: parseObject(row.appliedPatchJson),
    discardReason: text(row.discardReason),
    confirmedBy: text(row.confirmedBy), confirmedByName: text(row.confirmedByName),
    confirmedAt: text(row.confirmedAt), updatedBy: text(row.updatedBy),
    updatedByName: text(row.updatedByName),
    createdAt: text(row.createdAt), updatedAt: text(row.updatedAt),
  };
}

export async function listSources(db: Db): Promise<FieldReportSource[]> {
  const res = await db.prepare('SELECT * FROM "FieldReportSource" ORDER BY "createdAt" DESC').all();
  return ((res?.results ?? []) as any[]).map(sourceFromRow);
}

export async function getSource(db: Db, id: string): Promise<FieldReportSource | null> {
  const row = await db.prepare('SELECT * FROM "FieldReportSource" WHERE "id" = ?').bind(id).first();
  return row ? sourceFromRow(row) : null;
}

export async function findSource(db: Db, provider: string, instanceKey: string, formId: string): Promise<FieldReportSource | null> {
  const row = await db.prepare(
    'SELECT * FROM "FieldReportSource" WHERE "provider" = ? AND "instanceKey" = ? AND "formId" = ?',
  ).bind(provider, instanceKey, formId).first();
  return row ? sourceFromRow(row) : null;
}

export async function sourcesForAccount(db: Db, provider: string, instanceKey: string): Promise<FieldReportSource[]> {
  const res = await db.prepare(
    'SELECT * FROM "FieldReportSource" WHERE "provider" = ? AND "instanceKey" = ? ORDER BY "createdAt" ASC',
  ).bind(provider, instanceKey).all();
  return ((res?.results ?? []) as any[]).map(sourceFromRow);
}

const SOURCE_INSERT = 'INSERT INTO "FieldReportSource" (' +
  '"id","label","provider","instanceKey","formId","formName","clientType","active",' +
  '"mappingJson","regionOwnersJson","mappingVersion","lastDeliveryAt",' +
  '"createdBy","createdByName","createdAt","updatedBy","updatedByName","updatedAt"' +
  ') VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)';

export async function insertSource(db: Db, source: FieldReportSource, actor: { id: string; name: string }, now: string): Promise<void> {
  await db.prepare(SOURCE_INSERT).bind(
    source.id, source.label, source.provider, source.instanceKey, source.formId,
    source.formName, source.clientType, source.active ? 1 : 0,
    JSON.stringify(source.mapping), JSON.stringify(source.regionOwners), source.mappingVersion,
    source.lastDeliveryAt, actor.id, actor.name, now, actor.id, actor.name, now,
  ).run();
}

const SOURCE_UPDATE = 'UPDATE "FieldReportSource" SET ' +
  '"label"=?, "formName"=?, "clientType"=?, "active"=?, "mappingJson"=?, ' +
  '"regionOwnersJson"=?, "mappingVersion"=?, "updatedBy"=?, "updatedByName"=?, "updatedAt"=? ' +
  'WHERE "id"=?';

export async function updateSourceRow(db: Db, source: FieldReportSource, actor: { id: string; name: string }, now: string): Promise<void> {
  await db.prepare(SOURCE_UPDATE).bind(
    source.label, source.formName, source.clientType, source.active ? 1 : 0,
    JSON.stringify(source.mapping), JSON.stringify(source.regionOwners), source.mappingVersion,
    actor.id, actor.name, now, source.id,
  ).run();
}

export async function touchSourceDelivery(db: Db, id: string, now: string): Promise<void> {
  await db.prepare('UPDATE "FieldReportSource" SET "lastDeliveryAt" = ? WHERE "id" = ?').bind(now, id).run();
}

export async function sourceDraftCounts(db: Db): Promise<Map<string, Record<string, number>>> {
  const out = new Map<string, Record<string, number>>();
  const res = await db.prepare(
    'SELECT "sourceId", "status", COUNT(*) AS n FROM "FieldReportDraft" GROUP BY "sourceId", "status"',
  ).all();
  for (const row of ((res?.results ?? []) as any[])) {
    const id = text(row.sourceId);
    if (!out.has(id)) out.set(id, {});
    out.get(id)![text(row.status)] = Number(row.n) || 0;
  }
  return out;
}

export interface DraftFilters {
  status?: string; staffId?: string; sourceId?: string; q?: string;
  from?: string; to?: string; page?: number; limit?: number;
}

function draftWhere(filters: DraftFilters): { sql: string; binds: unknown[] } {
  const where: string[] = [];
  const binds: unknown[] = [];
  if (filters.status === "pending") {
    where.push("\"status\" IN ('draft','needs_review')");
  } else if (filters.status && filters.status !== "all") {
    where.push('"status" = ?'); binds.push(filters.status);
  }
  if (filters.staffId) { where.push('"staffId" = ?'); binds.push(filters.staffId); }
  if (filters.sourceId) { where.push('"sourceId" = ?'); binds.push(filters.sourceId); }
  if (filters.from) { where.push('"day" >= ?'); binds.push(filters.from); }
  if (filters.to) { where.push('"day" <= ?'); binds.push(filters.to); }
  const q = text(filters.q).trim();
  if (q) {
    where.push('("mappedJson" LIKE ? OR "region" LIKE ? OR "sourceLabel" LIKE ?)');
    const like = "%" + q + "%";
    binds.push(like, like, like);
  }
  return { sql: where.length ? " WHERE " + where.join(" AND ") : "", binds };
}

export async function listDrafts(db: Db, filters: DraftFilters): Promise<{ rows: FieldReportDraft[]; total: number; page: number; limit: number }> {
  const where = draftWhere(filters);
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 50));
  const count = await db.prepare('SELECT COUNT(*) AS n FROM "FieldReportDraft"' + where.sql).bind(...where.binds).first();
  const res = await db.prepare(
    'SELECT * FROM "FieldReportDraft"' + where.sql + ' ORDER BY "receivedAt" DESC, "id" DESC LIMIT ? OFFSET ?',
  ).bind(...where.binds, limit, (page - 1) * limit).all();
  return {
    rows: ((res?.results ?? []) as any[]).map(draftFromRow),
    total: Number(count?.n) || 0, page, limit,
  };
}

export async function getDraft(db: Db, id: string): Promise<FieldReportDraft | null> {
  const row = await db.prepare('SELECT * FROM "FieldReportDraft" WHERE "id" = ?').bind(id).first();
  return row ? draftFromRow(row) : null;
}

const DRAFT_BY_EXTERNAL = 'SELECT * FROM "FieldReportDraft" WHERE "provider" = ? ' +
  'AND "instanceKey" = ? AND "formId" = ? AND "externalSubmissionId" = ?';

export async function getDraftByExternal(
  db: Db, provider: string, instanceKey: string, formId: string, externalSubmissionId: string,
): Promise<FieldReportDraft | null> {
  const row = await db.prepare(DRAFT_BY_EXTERNAL)
    .bind(provider, instanceKey, formId, externalSubmissionId).first();
  return row ? draftFromRow(row) : null;
}

const DRAFT_INSERT = 'INSERT OR IGNORE INTO "FieldReportDraft" (' +
  '"id","sourceId","sourceLabel","provider","instanceKey","formId","formName","clientType",' +
  '"externalSubmissionId","submittedAt","receivedAt","day","rawJson","mappedJson",' +
  '"extraJson","mappingJson","mappingVersion","regionRaw","region","staffId","staffName",' +
  '"matchMasterId","matchMasterName","matchKind","matchSource","matchCandidatesJson",' +
  '"status","reviewReasonsJson","customerAction","confirmedCustomerId","appliedPatchJson",' +
  '"discardReason","confirmedBy","confirmedByName","confirmedAt","updatedBy",' +
  '"updatedByName","createdAt","updatedAt"' +
  ') VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)';

export async function insertDraft(db: Db, draft: FieldReportDraft): Promise<boolean> {
  const res = await db.prepare(DRAFT_INSERT).bind(
    draft.id, draft.sourceId, draft.sourceLabel, draft.provider, draft.instanceKey,
    draft.formId, draft.formName, draft.clientType, draft.externalSubmissionId, draft.submittedAt,
    draft.receivedAt, draft.day, JSON.stringify(draft.raw), JSON.stringify(draft.mapped),
    JSON.stringify(draft.extra), JSON.stringify(draft.mapping), draft.mappingVersion,
    draft.regionRaw, draft.region, draft.staffId, draft.staffName,
    draft.match.masterId, draft.match.masterName, draft.match.kind, draft.match.source,
    JSON.stringify(draft.match.candidates), draft.status, JSON.stringify(draft.reviewReasons),
    draft.customerAction, draft.confirmedCustomerId, JSON.stringify(draft.appliedPatch),
    draft.discardReason, draft.confirmedBy, draft.confirmedByName, draft.confirmedAt,
    draft.updatedBy, draft.updatedByName, draft.createdAt, draft.updatedAt,
  ).run();
  return Number(res?.meta?.changes ?? 0) > 0;
}

const DRAFT_REVIEW_UPDATE = 'UPDATE "FieldReportDraft" SET ' +
  '"day"=?, "mappedJson"=?, "extraJson"=?, "regionRaw"=?, "region"=?, "staffId"=?, ' +
  '"staffName"=?, "matchMasterId"=?, "matchMasterName"=?, "matchKind"=?, ' +
  '"matchSource"=?, "matchCandidatesJson"=?, "status"=?, "reviewReasonsJson"=?, ' +
  '"updatedBy"=?, "updatedByName"=?, "updatedAt"=? ' +
  'WHERE "id"=? AND "status" IN (\'draft\',\'needs_review\')';

export async function updateDraftReview(db: Db, draft: FieldReportDraft, actor: { id: string; name: string }, now: string): Promise<void> {
  await db.prepare(DRAFT_REVIEW_UPDATE).bind(
    draft.day, JSON.stringify(draft.mapped), JSON.stringify(draft.extra),
    draft.regionRaw, draft.region, draft.staffId, draft.staffName,
    draft.match.masterId, draft.match.masterName, draft.match.kind, draft.match.source,
    JSON.stringify(draft.match.candidates), draft.status, JSON.stringify(draft.reviewReasons),
    actor.id, actor.name, now, draft.id,
  ).run();
}

const DRAFT_CONFIRM = 'UPDATE "FieldReportDraft" SET ' +
  '"status"=\'confirmed\', "customerAction"=?, "confirmedCustomerId"=?, "appliedPatchJson"=?, ' +
  '"confirmedBy"=?, "confirmedByName"=?, "confirmedAt"=?, "updatedBy"=?, "updatedByName"=?, ' +
  '"updatedAt"=? WHERE "id"=? AND "status" IN (\'draft\',\'needs_review\')';

export async function markDraftConfirmed(
  db: Db, id: string, action: "update" | "create", customerId: string,
  appliedPatch: Record<string, unknown>, actor: { id: string; name: string }, now: string,
): Promise<boolean> {
  const res = await db.prepare(DRAFT_CONFIRM).bind(
    action, customerId, JSON.stringify(appliedPatch), actor.id, actor.name, now,
    actor.id, actor.name, now, id,
  ).run();
  return Number(res?.meta?.changes ?? 0) > 0;
}

const DRAFT_DISCARD = 'UPDATE "FieldReportDraft" SET "status"=\'discarded\', ' +
  '"discardReason"=?, "updatedBy"=?, "updatedByName"=?, "updatedAt"=? ' +
  'WHERE "id"=? AND "status" IN (\'draft\',\'needs_review\')';

export async function markDraftDiscarded(
  db: Db, id: string, reason: string, actor: { id: string; name: string }, now: string,
): Promise<boolean> {
  const res = await db.prepare(DRAFT_DISCARD).bind(
    reason.slice(0, 500), actor.id, actor.name, now, id,
  ).run();
  return Number(res?.meta?.changes ?? 0) > 0;
}

export async function confirmedForCustomer(db: Db, customerId: string, limit = 20): Promise<FieldReportDraft[]> {
  const res = await db.prepare(
    'SELECT * FROM "FieldReportDraft" WHERE "confirmedCustomerId" = ? AND "status" = \'confirmed\' ' +
    'ORDER BY "confirmedAt" DESC LIMIT ?',
  ).bind(customerId, Math.min(50, limit)).all();
  return ((res?.results ?? []) as any[]).map(draftFromRow);
}
