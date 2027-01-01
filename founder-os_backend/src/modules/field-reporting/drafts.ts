// drafts.ts — ingest, review and re-match field submissions.
//
// The matcher is the existing Customer Master matcher (classifyClients via
// suggestMillMatch). There is deliberately no second fuzzy implementation:
// a manual pick stores matchSource='manual' and confirmation never silently
// changes it.
import { suggestMillMatch } from "../field-visits/service";
import { fieldStaffDisplay, listFieldStaff, resolveFieldStaffRow } from "../field-visits/store";
import { getCustomerRow } from "../master-data/store";
import {
  buildReviewReasons, mapSubmission, normalizeDay, normalizeFieldRegion, rawSnapshot,
} from "./parse";
import { normalizeReportContacts, primaryContactFromMapped, syncContactsWithMapped } from "./contacts";
import { validateRequirementFollowUp } from "./requirement";
import { logFieldVisit, fieldVisitEntry } from "./audit";
import { commitGated } from "../../shared/commit";
import { logStatementIfRow } from "../../shared/core-log";
import {
  getDraft, getDraftByExternal, insertDraftStatement, markDraftConfirmed,
  markDraftDiscarded, updateDraftReview,
} from "./store";
import {
  DRAFT_FIELDS, isDraftField, type ChangeSummaryItem, type FieldReportDraft, type FieldReportSource,
  type FieldSubmission, type MatchInfo,
} from "./types";

type Db = any;
type Actor = { id: string; name: string };

function text(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

function staffNameOf(staff: any[]): Map<string, string> {
  return new Map(staff.map((row) => [text(row.id), fieldStaffDisplay(row)]));
}

function matchFromSuggestion(suggestion: {
  matchMasterId: string; matchMasterName: string; matchKind: string; candidates: any[];
}): MatchInfo {
  const kind = (text(suggestion.matchKind) || (suggestion.matchMasterId ? "exact" : "none")) as MatchInfo["kind"];
  return {
    kind,
    source: kind === "none" || kind === "ambiguous" ? "none" : "auto",
    masterId: text(suggestion.matchMasterId),
    masterName: text(suggestion.matchMasterName),
    candidates: (Array.isArray(suggestion.candidates) ? suggestion.candidates : []).map((candidate) => ({
      id: text(candidate.id), name: text(candidate.name), region: text(candidate.region),
      state: text(candidate.state), typeBase: text(candidate.typeBase),
    })),
  };
}

export async function createDraftFromSubmission(
  db: Db, source: FieldReportSource, submission: FieldSubmission, receivedAt: string,
): Promise<{ draft: FieldReportDraft; created: boolean }> {
  const existing = await getDraftByExternal(
    db, source.provider, source.instanceKey, source.formId, submission.externalSubmissionId,
  );
  if (existing) return { draft: existing, created: false };
  const mapped = mapSubmission(submission, source.mapping);
  const staff = await listFieldStaff(db).catch(() => []);
  const staffId = mapped.region ? await sourceStaffId(db, source, mapped.region) : "";
  const suggestion = await suggestMillMatch(mapped.mapped.millName ?? "");
  const match = matchFromSuggestion(suggestion);
  const reasons = buildReviewReasons({
    mapped: mapped.mapped, region: mapped.region, staffId,
    matchKind: match.kind, extraErrors: mapped.errors,
  });
  const now = new Date().toISOString();
  const draft: FieldReportDraft = {
    id: crypto.randomUUID(), sourceId: source.id, sourceLabel: source.label,
    provider: source.provider, instanceKey: source.instanceKey,
    formId: source.formId, formName: submission.formName || source.formName,
    clientType: source.clientType,
    externalSubmissionId: submission.externalSubmissionId,
    submittedAt: submission.submittedAt || receivedAt, receivedAt,
    day: mapped.day, raw: rawSnapshot(submission), mapped: mapped.mapped,
    extra: mapped.extra, mapping: source.mapping, mappingVersion: source.mappingVersion,
    regionRaw: mapped.regionRaw, region: mapped.region,
    staffId, staffName: staffNameOf(staff as any[]).get(staffId) ?? "",
    match, reviewReasons: reasons,
    status: reasons.length > 0 ? "needs_review" : "draft",
    customerAction: "", confirmedCustomerId: "", appliedPatch: {},
    contacts: [], changeSummary: [], discardReason: "",
    confirmedBy: "", confirmedByName: "", confirmedAt: "",
    updatedBy: "", updatedByName: "", createdAt: now, updatedAt: now,
  };
  const entry = fieldVisitEntry({
    draftId: draft.id, sourceLabel: source.label, eventType: 'fieldvisit.received',
    source: 'API', note: draft.mapped.millName || draft.formName || undefined,
  });
  // Conditional log: the draft id is minted per attempt and the insert is
  // `INSERT OR IGNORE`, so the row exists iff THIS submission created it. The
  // entry is gated on that row and commits in the same batch — a duplicate
  // submission writes neither row, and `created` comes from meta.changes.
  const { changed: created } = await commitGated(
    { env: { DB: db } }, entry, insertDraftStatement(db, draft),
    (row) => logStatementIfRow(db, row, { table: 'FieldReportDraft', id: draft.id }),
  );
  if (created) return { draft, created: true };
  const duplicate = await getDraftByExternal(
    db, source.provider, source.instanceKey, source.formId, submission.externalSubmissionId,
  );
  return { draft: duplicate ?? draft, created: false };
}

/** Region → staffer from the source's owner override, else the unique active
 *  staffer. Phone visits carry an empty owner map, so they resolve here and
 *  the collector is stamped on top in visits.ts. */
export async function sourceStaffId(db: Db, source: FieldReportSource, region: string): Promise<string> {
  const override = text(source.regionOwners[region]);
  if (override) {
    const member = await resolveFieldStaffRow(db, override).catch(() => null);
    return member ? text((member as any).id) : "";
  }
  const staff = await listFieldStaff(db).catch(() => []);
  const matching = (staff as any[]).filter((row) => text(row.region) === region);
  return matching.length === 1 ? text(matching[0].id) : "";
}

async function resolveStaff(
  db: Db, region: string, preferred: string,
): Promise<{ id: string; name: string; error: string }> {
  if (preferred) {
    const row: any = await resolveFieldStaffRow(db, preferred).catch(() => null);
    if (!row) return { id: "", name: "", error: "Chosen field staff is not active" };
    if (region && text(row.region) && text(row.region) !== region) {
      return { id: "", name: "", error: fieldStaffDisplay(row) + " belongs to " + text(row.region) + ", not " + region };
    }
    return { id: text(row.id), name: fieldStaffDisplay(row), error: "" };
  }
  if (!region) return { id: "", name: "", error: "" };
  const staff = await listFieldStaff(db).catch(() => []);
  const matching = (staff as any[]).filter((row) => text(row.region) === region);
  if (matching.length !== 1) return { id: "", name: "", error: "" };
  return { id: text(matching[0].id), name: fieldStaffDisplay(matching[0]), error: "" };
}

function recomputeStatus(draft: FieldReportDraft, extraReasons: string[]): void {
  draft.reviewReasons = [...new Set([...buildReviewReasons({
    mapped: draft.mapped, region: draft.region, staffId: draft.staffId,
    matchKind: draft.match.kind,
  }), ...extraReasons])];
  draft.status = draft.reviewReasons.length > 0 ? "needs_review" : "draft";
}

export interface DraftReviewInput {
  mapped?: unknown; extra?: unknown; region?: unknown; staffId?: unknown;
  customerId?: unknown; rematch?: unknown; contacts?: unknown;
}

export async function reviewDraft(
  db: Db, draft: FieldReportDraft, input: DraftReviewInput, actor: Actor,
): Promise<FieldReportDraft> {
  if (draft.status === "confirmed" || draft.status === "discarded") {
    throw Object.assign(new Error("This report is already " + draft.status), { status: 409 });
  }
  const extraReasons: string[] = [];
  const millBefore = text(draft.mapped.millName);
  const mappedIn = input.mapped && typeof input.mapped === "object" && !Array.isArray(input.mapped)
    ? input.mapped as Record<string, unknown> : null;
  if (mappedIn) {
    for (const key of Object.keys(mappedIn)) {
      if (!isDraftField(key)) continue;
      draft.mapped[key] = text(mappedIn[key]).slice(0, 20_000);
    }
    if (Object.prototype.hasOwnProperty.call(mappedIn, "requirement")
      || Object.prototype.hasOwnProperty.call(mappedIn, "nextFollowUpAt")) {
      const check = validateRequirementFollowUp({
        requirement: draft.mapped.requirement,
        nextFollowUpAt: draft.mapped.nextFollowUpAt,
      });
      if (!check.ok) throw Object.assign(new Error(check.error), { status: 400 });
      draft.mapped.requirement = check.requirement;
      draft.mapped.nextFollowUpAt = check.nextFollowUpAt;
    }
    draft.day = normalizeDay(draft.mapped.day ?? "");
    if (draft.mapped.day && !draft.day) extraReasons.push("Visit date is not readable");
    if (draft.day) draft.mapped.day = draft.day;
  }
  if (input.contacts !== undefined) {
    const normalized = normalizeReportContacts(input.contacts, primaryContactFromMapped(draft.mapped));
    const primary = normalized.find((row) => row.primary);
    if (primary) {
      draft.mapped.keyContact = primary.name;
      draft.mapped.designation = primary.designation;
      draft.mapped.phone = primary.phones.join(", ");
      draft.mapped.email = primary.emails.join(", ");
    }
    draft.contacts = normalized;
  } else {
    draft.contacts = syncContactsWithMapped(draft.contacts, draft.mapped);
    if (Object.prototype.hasOwnProperty.call(draft.mapped, "email")) {
      draft.mapped.email = text(draft.mapped.email);
    }
  }
  if (input.extra && typeof input.extra === "object" && !Array.isArray(input.extra)) {
    const extraIn = input.extra as Record<string, unknown>;
    draft.extra = draft.extra.map((row) => (
      Object.prototype.hasOwnProperty.call(extraIn, row.key)
        ? { ...row, value: text(extraIn[row.key]).slice(0, 20_000) } : row
    ));
  }
  const hasRegion = Object.prototype.hasOwnProperty.call(input, "region");
  if (hasRegion) {
    draft.regionRaw = text(input.region);
    draft.region = normalizeFieldRegion(draft.regionRaw);
    draft.mapped.region = draft.regionRaw;
    if (draft.region && draft.regionRaw.toUpperCase() !== draft.region) draft.mapped.region = draft.region;
  }
  const hasStaff = Object.prototype.hasOwnProperty.call(input, "staffId");
  if (hasStaff || hasRegion) {
    const chosen = hasStaff ? text(input.staffId) : "";
    const resolved = await resolveStaff(db, draft.region, chosen);
    if (resolved.error) extraReasons.push(resolved.error);
    draft.staffId = resolved.id;
    draft.staffName = resolved.name;
  }
  const matchProvided = input.customerId !== undefined;
  if (matchProvided) {
    const customerId = text(input.customerId);
    if (!customerId) {
      // Clearing a fuzzy suggestion must KEEP its kind/candidates: the
      // new-customer confirmation is explicit, and a cleared exact/ambiguous
      // hit must still be re-checked against the live book at create time.
      const keptKind = draft.match.kind === "fuzzy-unique" || draft.match.kind === "fuzzy-best"
        ? draft.match.kind : "none";
      draft.match = {
        kind: keptKind, source: "none", masterId: "", masterName: "",
        candidates: draft.match.candidates,
      };
    } else {
      const customer: any = await getCustomerRow(customerId);
      if (!customer) throw Object.assign(new Error("Customer not found"), { status: 404 });
      draft.match = {
        kind: "manual", source: "manual", masterId: text(customer.id),
        masterName: text(customer.companyName || customer.name), candidates: [],
      };
    }
  }
  // An explicit customer choice (including "clear") wins over the auto-rematch
  // on millName. Otherwise the UI, which sends every mapped field on save,
  // would restore the match the reviewer just cleared.
  const millChanged = mappedIn !== null && Object.prototype.hasOwnProperty.call(mappedIn, "millName")
    && text(draft.mapped.millName) !== millBefore;
  const shouldRematch = !matchProvided && (!!input.rematch || millChanged);
  if (shouldRematch && (!!input.rematch || draft.match.source !== "manual")) {
    const suggestion = await suggestMillMatch(draft.mapped.millName ?? "");
    draft.match = matchFromSuggestion(suggestion);
  }
  recomputeStatus(draft, extraReasons);
  const now = new Date().toISOString();
  draft.updatedBy = actor.id;
  draft.updatedByName = actor.name;
  draft.updatedAt = now;
  await updateDraftReview(db, draft, actor, now);
  await logFieldVisit({
    draftId: draft.id, customerId: draft.confirmedCustomerId || draft.match.masterId || undefined,
    sourceLabel: draft.sourceLabel, eventType: 'fieldvisit.reviewed', actorName: actor.name, source: 'UI',
    note: draft.status,
  }).catch(() => {});
  return (await getDraft(db, draft.id)) ?? draft;
}

export async function setDraftCustomer(
  db: Db, draft: FieldReportDraft, customerId: string, actor: Actor,
): Promise<FieldReportDraft> {
  return reviewDraft(db, draft, { customerId }, actor);
}

export async function discardDraft(
  db: Db, draft: FieldReportDraft, reason: string, actor: Actor,
): Promise<void> {
  if (draft.status === "confirmed") throw Object.assign(new Error("A confirmed report cannot be discarded"), { status: 409 });
  const changed = await markDraftDiscarded(db, draft.id, reason || "No reason given", actor, new Date().toISOString());
  if (!changed) throw Object.assign(new Error("This report is already closed"), { status: 409 });
  await logFieldVisit({
    draftId: draft.id, sourceLabel: draft.sourceLabel, eventType: 'fieldvisit.discarded',
    actorName: actor.name, source: 'UI', note: reason || undefined,
  }).catch(() => {});
}

export async function confirmDraftRow(
  db: Db, draft: FieldReportDraft, action: "update" | "create", customerId: string,
  appliedPatch: Record<string, unknown>, actor: Actor, changeSummary: ChangeSummaryItem[] = [],
): Promise<FieldReportDraft> {
  if (draft.status === "confirmed") return draft;
  if (draft.status === "discarded") throw Object.assign(new Error("A discarded report cannot be confirmed"), { status: 409 });
  const changed = await markDraftConfirmed(
    db, draft.id, action, customerId, appliedPatch, changeSummary, actor, new Date().toISOString(),
  );
  if (!changed) {
    const fresh = await getDraft(db, draft.id);
    if (fresh?.status === "confirmed") return fresh;
    throw Object.assign(new Error("This report is already closed"), { status: 409 });
  }
  await logFieldVisit({
    draftId: draft.id, customerId, sourceLabel: draft.sourceLabel, eventType: 'fieldvisit.confirmed',
    actorName: actor.name, source: 'UI', note: action,
  }).catch(() => {});
  return (await getDraft(db, draft.id)) ?? draft;
}

export function draftDraftFields() {
  return DRAFT_FIELDS;
}
