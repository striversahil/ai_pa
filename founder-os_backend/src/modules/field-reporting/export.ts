// export.ts — region-scoped CSV of field visit reports and applied changes.
//
// One row per report/change. Confirmed reports expand their changeSummary
// (new data vs update to existing data, with before/after and an activity
// remark); historical confirmed drafts without a snapshot fall back to
// appliedPatchJson + the confirmed audit trail. Pending/discarded reports keep
// one row with zero applied-change counts. Reports with no change never vanish.
import { listAllDrafts } from "./store";
import { canAccessFieldRegion, type FieldReportScope } from "./scope-pure";
import {
  DRAFT_FIELD_LABELS, STANDARD_TARGET_LABELS, type ChangeSummaryItem,
  type FieldReportDraft, type ReportContact,
} from "./types";

export interface ExportFilters {
  region?: string;
  status?: string;
  staffId?: string;
  from?: string;
  to?: string;
}

const HEADERS = [
  "Region", "Visit date", "Report ID", "Client", "Field staff", "Status",
  "Customer action", "Customer", "Field", "Change type", "Previous value",
  "New value", "Activity remark", "New additions", "Updates",
  "Confirmed by", "Confirmed at",
];

export function csvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  return `"${raw.replace(/"/g, '""')}"`;
}

export function csvLine(values: unknown[]): string {
  return values.map(csvCell).join(",");
}

function contactsText(value: unknown): string {
  if (!Array.isArray(value)) return valueText(value);
  return (value as ReportContact[]).map((contact) => {
    const label = [contact.name, contact.designation].filter(Boolean).join(" — ");
    return [label, (contact.phones ?? []).join(" / "), (contact.emails ?? []).join(" / ")].filter(Boolean).join(" / ");
  }).filter(Boolean).join(" | ");
}

function valueText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) {
    if (value.length > 0 && typeof value[0] === "object" && value[0] !== null && "name" in (value[0] as any)) {
      return contactsText(value);
    }
    return value.map((row) => valueText(row)).join("; ");
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function labelFor(target: string): string {
  if (target.startsWith("extra.")) return target.slice(6).replace(/[_-]+/g, " ");
  return STANDARD_TARGET_LABELS[target] || DRAFT_FIELD_LABELS[target as keyof typeof DRAFT_FIELD_LABELS] || target;
}

function fallbackSummary(draft: FieldReportDraft, auditNote: string): ChangeSummaryItem[] {
  if (draft.status !== "confirmed") return [];
  const items: ChangeSummaryItem[] = [];
  const patch = draft.appliedPatch ?? {};
  for (const [key, value] of Object.entries(patch)) {
    if (key === "extra" && value && typeof value === "object" && !Array.isArray(value)) {
      for (const [extraKey, extraValue] of Object.entries(value as Record<string, unknown>)) {
        items.push({
          target: `extra.${extraKey}`, label: labelFor(`extra.${extraKey}`),
          before: "", after: extraValue, policy: "fill",
          kind: "new",
          remark: `Applied from historical confirmation${auditNote ? ` (${auditNote})` : ""}: ${labelFor(`extra.${extraKey}`)}`,
        });
      }
      continue;
    }
    const kind: "new" | "update" = draft.customerAction === "create" ? "new" : "update";
    items.push({
      target: key, label: labelFor(key), before: "", after: value,
      policy: key === "phones" || key === "emails" || key === "secondaryContacts" ? "merge"
        : key === "notes" ? "append" : "fill",
      kind,
      remark: `Applied from historical confirmation${auditNote ? ` (${auditNote})` : ""}: ${labelFor(key)}`,
    });
  }
  return items;
}

async function auditNotes(db: any, ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  for (let i = 0; i < ids.length; i += 80) {
    const slice = ids.slice(i, i + 80);
    const res: any = await db.prepare(
      `SELECT entityId, note, fromValue FROM core_log
        WHERE domain = 'fieldvisit' AND action = 'confirmed'
          AND entityId IN (${slice.map(() => "?").join(",")})
        ORDER BY createdAt ASC`,
    ).bind(...slice).all().catch(() => ({ results: [] }));
    for (const row of (res?.results ?? []) as any[]) {
      const id = String(row.entityId ?? "");
      const note = String(row.note ?? row.fromValue ?? "").trim();
      if (id && note) out.set(id, out.has(id) ? `${out.get(id)}; ${note}` : note);
    }
  }
  return out;
}

export async function buildFieldReportCsv(
  db: any, scope: FieldReportScope, filters: ExportFilters,
): Promise<{ csv: string; count: number; region: string }> {
  const requestedRegion = String(filters.region ?? "").trim().toUpperCase();
  if (requestedRegion && !canAccessFieldRegion(scope, requestedRegion)) {
    throw Object.assign(new Error("That region is outside your regions"), { status: 403 });
  }
  const regions = scope.allRegions ? undefined : (requestedRegion ? [requestedRegion] : scope.regions);
  if (!scope.allRegions && (!regions || regions.length === 0)) {
    throw Object.assign(new Error("No field-report region is assigned to your login"), { status: 403 });
  }
  const drafts = await listAllDrafts(db, {
    status: filters.status && filters.status !== "all" ? filters.status : "all",
    staffId: filters.staffId || undefined,
    region: scope.allRegions ? (requestedRegion || undefined) : undefined,
    regions,
    from: filters.from || undefined,
    to: filters.to || undefined,
  });
  const needsAudit = drafts.filter((draft) => draft.status === "confirmed" && draft.changeSummary.length === 0).map((d) => d.id);
  const notes = await auditNotes(db, needsAudit);
  const lines = [csvLine(HEADERS)];
  for (const draft of drafts) {
    const summary = draft.changeSummary.length > 0 ? draft.changeSummary : fallbackSummary(draft, notes.get(draft.id) ?? "");
    const newCount = summary.filter((item) => item.kind === "new").length;
    const updateCount = summary.filter((item) => item.kind === "update").length;
    const clientName = draft.mapped.millName || "";
    const customerName = draft.match.masterName || draft.confirmedCustomerId || "";
    const base = [
      draft.region, draft.day, draft.id, clientName, draft.staffName || draft.staffId,
      draft.status, draft.customerAction || "", customerName,
    ];
    const tail = [newCount, updateCount, draft.confirmedByName || draft.confirmedBy || "", draft.confirmedAt || ""];
    if (summary.length === 0) {
      lines.push(csvLine([
        ...base, "", "", "", "",
        draft.status === "discarded" ? draft.discardReason || "Report not applied"
          : draft.reviewReasons.length > 0 ? draft.reviewReasons.join("; ")
            : draft.status === "confirmed" ? "Confirmed with no applied changes" : "Awaiting review",
        ...tail,
      ]));
      continue;
    }
    for (const item of summary) {
      lines.push(csvLine([
        ...base,
        item.label || labelFor(item.target),
        item.kind === "new" ? "New data" : "Update to existing data",
        valueText(item.before),
        valueText(item.after),
        item.remark || "",
        ...tail,
      ]));
    }
  }
  return { csv: lines.join("\r\n") + "\r\n", count: drafts.length, region: requestedRegion || "all" };
}
