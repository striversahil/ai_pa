// promote.ts — one pure promotion builder shared by preview and confirm.
//
// Confirmation is an explicit act: a differing existing value is BLOCKED by
// default and only changes when the operator selects that target. Phones and
// e-mails merge; notes append; addresses fill the factory address. Additional
// contacts append new people and only fill missing details unless explicitly
// selected. Every change carries a new/update classification + activity remark
// for the confirmation snapshot and the CSV export.
import { normalizeEmail, normalizePhone } from "../master-data/parse";
import type { CustomerPatch, MasterCustomerDetail, MasterContact } from "../master-data/types";
import type { CustomerTypeSchema } from "../master-data/customer-schema";
import { valueForTarget } from "./parse";
import { additionalContacts, cleanReportContact } from "./contacts";
import { emptyBusinessHistory } from "../master-data/business-history";
import {
  STANDARD_TARGET_LABELS, isStandardTarget, type FieldReportDraft,
  type PromotionChange, type PromotionPreview, type ReportContact,
} from "./types";

export interface PromoteOptions {
  createNew: boolean;
  selectedTargets?: string[];
  isManager: boolean;
  /** Source client type — defines the extra-field vocabulary for a new row. */
  clientType?: string;
}

function text(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

function splitList(value: string): string[] {
  return value.split(/[,;\n]/).map((row) => row.trim()).filter(Boolean);
}

function uniq(list: string[]): string[] {
  const out: string[] = [];
  for (const value of list) if (value && !out.includes(value)) out.push(value);
  return out;
}

function blankCustomer(): MasterCustomerDetail {
  return {
    id: "", zohoCustomerId: "", name: "", company: "", customerType: "",
    customerTypes: [], typeBase: "", typeTag: "", status: "Active",
    contact: "", designation: "", region: "", zone: "", subArea: "",
    state: "", district: "", city: "", pincode: "", phones: [], emails: [],
    gstin: "", billingAddress: "", shippingAddress: "", officeAddress: "",
    factoryAddress: "", latitude: "", longitude: "", secondaryContacts: [],
    secondaryContactCount: 0, owner: "", pipeline: "", estCount: 0,
    lastEstimateDate: "", soCount: 0, lastSalesOrderDate: "",
    duplicateGroup: "", duplicateConfidence: "", duplicateAction: "",
    duplicateReview: "open", hasNote: false, extra: {}, cityZoho: "",
    cityVerified: "", citySource: "", locationBasis: "", notes: "",
    reviewedBy: "", reviewedAt: "", updatedAt: "", country: "",
    businessHistory: emptyBusinessHistory(), units: [],
  } as MasterCustomerDetail;
}

function extraKeysFor(schemas: CustomerTypeSchema[], types: string[]): Set<string> {
  const allowed = new Set(types.map((type) => type.toLowerCase()));
  const keys = new Set<string>();
  for (const schema of schemas) {
    if (!allowed.has(schema.typeKey.toLowerCase())) continue;
    for (const section of schema.sections ?? []) {
      for (const field of section.fields ?? []) keys.add(text(field.key));
    }
  }
  return keys;
}

function currentValue(customer: MasterCustomerDetail, target: string): unknown {
  if (target === "companyName") return customer.company;
  if (target === "contactPerson") return customer.contact;
  if (target === "phones") return customer.phones;
  if (target === "emails") return customer.emails;
  if (target === "addresses") return customer.factoryAddress;
  if (target === "notes") return customer.notes;
  if (target === "secondaryContacts") return customer.secondaryContacts ?? [];
  if (target.startsWith("extra.")) return customer.extra[target.slice(6)] ?? "";
  return (customer as any)[target] ?? "";
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a ?? []) === JSON.stringify(b ?? []);
  return text(a) === text(b);
}

function displayValue(value: unknown): string {
  if (Array.isArray(value)) return value.join(", ");
  if (value && typeof value === "object") return JSON.stringify(value);
  return text(value);
}

function kindOf(before: unknown, createNew: boolean): "new" | "update" {
  if (createNew) return "new";
  if (Array.isArray(before)) return before.length === 0 ? "new" : "update";
  return text(before) === "" ? "new" : "update";
}

function standardRemark(
  label: string, before: unknown, after: unknown, kind: "new" | "update", target: string,
): string {
  if (kind === "new") return `Added ${label.toLowerCase()}: ${displayValue(after)}`;
  if (Array.isArray(before) && Array.isArray(after)) {
    const added = after.filter((row) => !before.includes(row));
    if (added.length > 0) return `Added ${added.join(", ")} to ${label.toLowerCase()}`;
    return `Updated ${label.toLowerCase()}: ${displayValue(after)}`;
  }
  if (target === "notes") return "Appended visit note to existing notes";
  return `Changed ${label.toLowerCase()} from "${displayValue(before)}" to "${displayValue(after)}"`;
}

function standardChange(
  target: string, label: string, before: unknown, after: unknown, createNew: boolean,
  explicit: boolean, isManager: boolean,
): PromotionChange | null {
  if (sameValue(before, after)) return null;
  const managerOnly = target === "state" || target === "district";
  const isList = target === "phones" || target === "emails";
  const isNotes = target === "notes";
  const conflicting = !createNew && !isList && !isNotes
    && !sameValue(before, "") && !sameValue(before, after);
  const blocked = (managerOnly && !isManager) || (conflicting && !explicit);
  const policy: PromotionChange["policy"] = isList ? "merge" : isNotes ? "append" : conflicting ? "overwrite" : "fill";
  const kind = kindOf(before, createNew);
  return {
    target, label: label || STANDARD_TARGET_LABELS[target] || target,
    before, after, policy,
    selected: !blocked,
    blocked,
    reason: managerOnly && !isManager
      ? "State is editable by sales-head / root only"
      : blocked ? "Existing value differs — select this row to replace it" : "",
    kind,
    remark: standardRemark(label || STANDARD_TARGET_LABELS[target] || target, before, after, kind, target),
  };
}

function normalName(value: unknown): string {
  return text(value).toLowerCase().replace(/\s+/g, " ");
}

function mergeAdditionalContacts(
  existingRaw: MasterContact[], incomingRaw: ReportContact[], explicit: boolean,
): { contacts: MasterContact[]; changed: boolean; updated: number; added: number; conflict: string[] } {
  const existing = existingRaw.map((row) => ({
    name: text(row?.name), designation: text(row?.designation),
    phones: uniq((Array.isArray(row?.phones) ? row.phones : []).map(String).filter(Boolean)),
    emails: uniq((Array.isArray(row?.emails) ? row.emails : []).map(String).filter(Boolean)),
  }));
  const merged = existing.map((row) => ({ ...row }));
  let updated = 0;
  let added = 0;
  const conflict: string[] = [];
  for (const raw of incomingRaw) {
    const contact = cleanReportContact(raw);
    if (!contact.name && contact.phones.length === 0 && contact.emails.length === 0) continue;
    const name = normalName(contact.name);
    let index = merged.findIndex((row) => name && normalName(row.name) === name);
    if (index < 0) {
      index = merged.findIndex((row) =>
        contact.phones.some((phone) => row.phones.includes(phone))
        || contact.emails.some((email) => row.emails.includes(email)));
    }
    if (index < 0) {
      merged.push({
        name: contact.name, designation: contact.designation,
        phones: [...contact.phones], emails: [...contact.emails],
      });
      added++;
      continue;
    }
    const target = merged[index];
    let touched = false;
    const phones = uniq([...target.phones, ...contact.phones]);
    const emails = uniq([...target.emails, ...contact.emails]);
    if (!sameValue(target.phones, phones)) { target.phones = phones; touched = true; }
    if (!sameValue(target.emails, emails)) { target.emails = emails; touched = true; }
    const incomingDesig = text(contact.designation);
    if (incomingDesig) {
      if (!text(target.designation)) {
        target.designation = incomingDesig;
        touched = true;
      } else if (text(target.designation).toLowerCase() !== incomingDesig.toLowerCase()) {
        if (explicit) {
          target.designation = incomingDesig;
          touched = true;
        } else {
          conflict.push(target.name || incomingDesig);
        }
      }
    }
    if (touched) updated++;
  }
  return {
    contacts: merged,
    changed: updated > 0 || added > 0,
    updated,
    added,
    conflict,
  };
}

function additionalRemark(updated: number, added: number, conflict: string[]): string {
  const parts: string[] = [];
  if (added > 0) parts.push(`added ${added} new contact${added === 1 ? "" : "s"}`);
  if (updated > 0) parts.push(`updated ${updated} existing contact${updated === 1 ? "" : "s"}`);
  if (conflict.length > 0 && updated === 0 && added === 0) {
    parts.push(`designation differs for ${conflict.join(", ")}`);
  }
  return parts.join("; ") || "Additional contacts unchanged";
}

export function buildPromotionPreview(
  draft: FieldReportDraft,
  customer: MasterCustomerDetail | null,
  schemas: CustomerTypeSchema[],
  options: PromoteOptions,
): PromotionPreview {
  const current = customer ?? blankCustomer();
  const createNew = options.createNew;
  const types = createNew ? [options.clientType ?? ""].filter(Boolean) : (current.customerTypes ?? []);
  const existingTypes = createNew ? types : (types.length ? types : [current.typeBase].filter(Boolean));
  const allowedExtra = extraKeysFor(schemas, existingTypes);
  const explicit = new Set(options.selectedTargets ?? []);
  const hasExplicit = Array.isArray(options.selectedTargets);
  const changes: PromotionChange[] = [];
  const errors: string[] = [];
  const targets = [...new Set(draft.mapping.map((row) => row.customerTarget).filter(Boolean))];
  for (const target of targets) {
    if (target === "secondaryContacts") continue;
    const value = text(valueForTarget(draft, target));
    if (!value) continue;
    if (target.startsWith("extra.")) {
      const key = target.slice(6);
      if (!allowedExtra.has(key)) {
        errors.push((createNew
          ? "Additional-information field is not authored for the source client type: "
          : "Additional-information field is not on this customer: ") + key);
        continue;
      }
      const before = current.extra[key] ?? "";
      const conflict = !sameValue(before, "") && !sameValue(before, value);
      const blocked = conflict && !explicit.has(target);
      const kind = kindOf(before, createNew);
      changes.push({
        target, label: key, before, after: value,
        policy: conflict ? "overwrite" : "fill",
        selected: !blocked && (!hasExplicit || explicit.has(target)), blocked,
        reason: blocked ? "Existing value differs — select this row to replace it" : "",
        kind,
        remark: standardRemark(key, before, value, kind, target),
      });
      continue;
    }
    if (!isStandardTarget(target)) {
      errors.push("Unknown Customer Master target: " + target);
      continue;
    }
    if (target === "phones" || target === "emails") {
      const incoming = target === "phones"
        ? splitList(value).map(normalizePhone).filter(Boolean)
        : splitList(value).map(normalizeEmail).filter(Boolean);
      const before = Array.isArray(currentValue(current, target)) ? currentValue(current, target) as string[] : [];
      const after = uniq([...before, ...incoming]);
      const change = standardChange(target, STANDARD_TARGET_LABELS[target], before, after, createNew, explicit.has(target), options.isManager);
      if (change) changes.push(hasExplicit && !explicit.has(target) ? { ...change, selected: false } : change);
      continue;
    }
    const before = currentValue(current, target);
    const after = target === "notes" && !createNew && text(before)
      ? text(before) + "\n\n[Field report " + (draft.day || draft.submittedAt.slice(0, 10)) + "] " + value
      : value;
    const change = standardChange(target, STANDARD_TARGET_LABELS[target], before, after, createNew, explicit.has(target), options.isManager);
    if (change) changes.push(hasExplicit && !explicit.has(target) ? { ...change, selected: false } : change);
  }
  const incomingAdditional = additionalContacts(draft.contacts);
  if (incomingAdditional.length > 0) {
    const before = Array.isArray(current.secondaryContacts) ? current.secondaryContacts : [];
    const merge = mergeAdditionalContacts(before, incomingAdditional, hasExplicit && explicit.has("secondaryContacts"));
    if (merge.changed || merge.conflict.length > 0) {
      const blocked = merge.conflict.length > 0 && !explicit.has("secondaryContacts");
      const kind: "new" | "update" = createNew || before.length === 0 ? "new" : "update";
      const remark = additionalRemark(merge.updated, merge.added, merge.conflict);
      changes.push({
        target: "secondaryContacts", label: "Additional contacts",
        before, after: merge.contacts,
        policy: blocked ? "overwrite" : merge.updated > 0 ? "merge" : "append",
        selected: !blocked && (!hasExplicit || explicit.has("secondaryContacts")),
        blocked,
        reason: blocked ? "Existing contact designation differs — select this row to replace it" : "",
        kind, remark,
      });
    }
  }
  const selected = changes.filter((change) => change.selected && !change.blocked).map((change) => change.target);
  const nextExtra = { ...current.extra };
  for (const change of changes) {
    if (!change.target.startsWith("extra.") || !change.selected || change.blocked) continue;
    nextExtra[change.target.slice(6)] = change.after;
  }
  if (changes.length === 0) errors.push("No mapped Customer Master values to apply");
  return {
    customerId: current.id, customerName: current.company || current.name || draft.mapped.millName || "",
    createNew, changes, errors, selectedTargets: selected, nextExtra,
  };
}

export function buildPromotionPatch(preview: PromotionPreview): { patch: CustomerPatch; applied: Record<string, unknown> } {
  const patch: CustomerPatch = {};
  const extra: Record<string, unknown> = {};
  for (const change of preview.changes) {
    if (!change.selected || change.blocked) continue;
    if (change.target.startsWith("extra.")) {
      extra[change.target.slice(6)] = change.after;
      continue;
    }
    if (change.target === "addresses") (patch as any).factoryAddress = text(change.after);
    else if (change.target === "phones" || change.target === "emails") (patch as any)[change.target] = change.after;
    else if (change.target === "secondaryContacts") (patch as any).secondaryContacts = change.after;
    else (patch as any)[change.target] = change.after;
  }
  if (Object.keys(extra).length > 0) patch.extra = extra;
  return { patch, applied: { ...patch } };
}
