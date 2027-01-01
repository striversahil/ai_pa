// store.ts — D1 persistence for configured sources and review drafts.
//
// Rows keep snapshots (mappingJson, rawJson, mappedJson) so the review desk
// sees what arrived even after Sales Controller changes the mapping.
import type {
  ChangeSummaryItem, ExtraAnswer, FieldMapping, FieldReportDraft, MatchInfo, ReportContact,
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
    contacts: parseArray<ReportContact>(row.contactsJson),
    changeSummary: parseArray<ChangeSummaryItem>(row.changeSummaryJson),
    discardReason: text(row.discardReason),
    confirmedBy: text(row.confirmedBy), confirmedByName: text(row.confirmedByName),
    confirmedAt: text(row.confirmedAt), updatedBy: text(row.updatedBy),
    updatedByName: text(row.updatedByName),
    createdAt: text(row.createdAt), updatedAt: text(row.updatedAt),
  };
}

export interface DraftFilters {
  status?: string; staffId?: string; sourceId?: string; q?: string;
  from?: string; to?: string; page?: number; limit?: number;
  region?: string; regions?: string[];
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
  if (filters.region) { where.push('"region" = ?'); binds.push(String(filters.region).toUpperCase()); }
  if (filters.regions) {
    const regions = [...new Set(filters.regions.map((r) => String(r ?? "").trim().toUpperCase()).filter(Boolean))];
    if (regions.length === 0) where.push("1 = 0");
    else {
      where.push(`"region" IN (${regions.map(() => "?").join(",")})`);
      binds.push(...regions);
    }
  }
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

export async function listAllDrafts(db: Db, filters: DraftFilters): Promise<FieldReportDraft[]> {
  const where = draftWhere(filters);
  const res = await db.prepare(
    'SELECT * FROM "FieldReportDraft"' + where.sql + ' ORDER BY "day" DESC, "receivedAt" DESC, "id" DESC LIMIT 5000',
  ).bind(...where.binds).all();
  return ((res?.results ?? []) as any[]).map(draftFromRow);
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
  '"updatedByName","createdAt","updatedAt","contactsJson","changeSummaryJson"' +
  ') VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)';

/** The draft INSERT (INSERT OR IGNORE), prepared for a gated log batch.
 *  Because `draft.id` is minted per attempt, a duplicate leaves no row with that
 *  id — so the gated entry in logStatementIfRow() writes nothing. */
export function insertDraftStatement(db: Db, draft: FieldReportDraft): any {
  return db.prepare(DRAFT_INSERT).bind(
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
    JSON.stringify(draft.contacts ?? []), JSON.stringify(draft.changeSummary ?? []),
  );
}

const DRAFT_REVIEW_UPDATE = 'UPDATE "FieldReportDraft" SET ' +
  '"day"=?, "mappedJson"=?, "extraJson"=?, "regionRaw"=?, "region"=?, "staffId"=?, ' +
  '"staffName"=?, "matchMasterId"=?, "matchMasterName"=?, "matchKind"=?, ' +
  '"matchSource"=?, "matchCandidatesJson"=?, "status"=?, "reviewReasonsJson"=?, ' +
  '"contactsJson"=?, "updatedBy"=?, "updatedByName"=?, "updatedAt"=? ' +
  'WHERE "id"=? AND "status" IN (\'draft\',\'needs_review\')';

export async function updateDraftReview(db: Db, draft: FieldReportDraft, actor: { id: string; name: string }, now: string): Promise<void> {
  await db.prepare(DRAFT_REVIEW_UPDATE).bind(
    draft.day, JSON.stringify(draft.mapped), JSON.stringify(draft.extra),
    draft.regionRaw, draft.region, draft.staffId, draft.staffName,
    draft.match.masterId, draft.match.masterName, draft.match.kind, draft.match.source,
    JSON.stringify(draft.match.candidates), draft.status, JSON.stringify(draft.reviewReasons),
    JSON.stringify(draft.contacts ?? []), actor.id, actor.name, now, draft.id,
  ).run();
}

const DRAFT_VISIT_UPDATE = 'UPDATE "FieldReportDraft" SET ' +
  '"clientType"=?, "day"=?, "mappedJson"=?, "extraJson"=?, "rawJson"=?, "contactsJson"=?, ' +
  '"mappingJson"=?, "status"=?, "reviewReasonsJson"=?, "staffId"=?, "staffName"=?, ' +
  '"updatedBy"=?, "updatedByName"=?, "updatedAt"=? ' +
  'WHERE "id"=? AND "status" IN (\'draft\',\'needs_review\')';

/** Phone-side visit edit (post-check-in/check-out). Never touches match or session evidence. */
export async function updateDraftVisit(
  db: Db, draft: FieldReportDraft, actor: { id: string; name: string }, now: string,
): Promise<boolean> {
  const res = await db.prepare(DRAFT_VISIT_UPDATE).bind(
    draft.clientType, draft.day, JSON.stringify(draft.mapped), JSON.stringify(draft.extra),
    JSON.stringify(draft.raw), JSON.stringify(draft.contacts ?? []), JSON.stringify(draft.mapping),
    draft.status, JSON.stringify(draft.reviewReasons), draft.staffId, draft.staffName,
    actor.id, actor.name, now, draft.id,
  ).run();
  return Number(res?.meta?.changes ?? 0) > 0;
}

const DRAFT_CONFIRM = 'UPDATE "FieldReportDraft" SET ' +
  '"status"=\'confirmed\', "customerAction"=?, "confirmedCustomerId"=?, "appliedPatchJson"=?, ' +
  '"changeSummaryJson"=?, "confirmedBy"=?, "confirmedByName"=?, "confirmedAt"=?, ' +
  '"updatedBy"=?, "updatedByName"=?, "updatedAt"=? WHERE "id"=? AND "status" IN (\'draft\',\'needs_review\')';

export async function markDraftConfirmed(
  db: Db, id: string, action: "update" | "create", customerId: string,
  appliedPatch: Record<string, unknown>, changeSummary: ChangeSummaryItem[],
  actor: { id: string; name: string }, now: string,
): Promise<boolean> {
  const res = await db.prepare(DRAFT_CONFIRM).bind(
    action, customerId, JSON.stringify(appliedPatch), JSON.stringify(changeSummary ?? []),
    actor.id, actor.name, now, actor.id, actor.name, now, id,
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
