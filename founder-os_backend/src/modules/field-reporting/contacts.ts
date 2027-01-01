// contacts.ts — structured primary + additional visit contacts.
//
// Stored as JSON on FieldReportDraft.contactsJson; primary is always first
// (flagged primary: true). Old rows normalize to [] and derive the primary
// from the mapped contact fields, so existing drafts never break.
import { normalizeEmail, normalizePhone } from "../master-data/parse";
import type { ReportContact } from "./types";

function text(value: unknown, max = 200): string {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function uniq(list: string[]): string[] {
  const out: string[] = [];
  for (const value of list) if (value && !out.includes(value)) out.push(value);
  return out;
}

function list(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.flatMap((v) => list(v));
  if (typeof raw === "string" && raw.trim()) return raw.split(/[,;\n]+/).map((v) => v.trim()).filter(Boolean);
  return [];
}

export function cleanReportContact(raw: any, primary = false): ReportContact {
  const phones = uniq(list(raw?.phones ?? raw?.phone).map(normalizePhone).filter(Boolean)).slice(0, 20);
  const emails = uniq(list(raw?.emails ?? raw?.email).map(normalizeEmail).filter(Boolean)).slice(0, 20);
  return {
    name: text(raw?.name ?? raw?.keyContact, 200),
    designation: text(raw?.designation, 120),
    phones,
    emails,
    ...(primary ? { primary: true } : {}),
  };
}

export function isEmptyContact(contact: ReportContact): boolean {
  return !contact.name && !contact.designation && contact.phones.length === 0 && contact.emails.length === 0;
}

/** Normalize a phone/CRM contacts input. Always returns primary first. */
export function normalizeReportContacts(raw: unknown, fallbackPrimary?: Partial<ReportContact>): ReportContact[] {
  const incoming = Array.isArray(raw) ? raw : [];
  const cleaned = incoming
    .map((row: any, index: number) => cleanReportContact(row, !!(row?.primary || index === 0)))
    .filter((contact) => !isEmptyContact(contact));
  const primaryRow = cleaned.find((row) => row.primary) ?? (fallbackPrimary ? cleanReportContact(fallbackPrimary, true) : null);
  const primary = primaryRow && !isEmptyContact(primaryRow)
    ? { ...primaryRow, primary: true as const }
    : null;
  const rest = cleaned.filter((row) => row !== primaryRow && !row.primary && row !== primary);
  const out: ReportContact[] = [];
  if (primary) out.push({ ...primary, primary: true });
  for (const row of rest) {
    const duplicate = out.some((existing) =>
      existing.name.toLowerCase() === row.name.toLowerCase()
      && (existing.phones.some((phone) => row.phones.includes(phone))
        || existing.emails.some((email) => row.emails.includes(email))
        || (!existing.phones.length && !row.phones.length && !existing.emails.length && !row.emails.length)));
    if (!duplicate) out.push({ ...row, primary: false });
  }
  return out.slice(0, 10);
}

export function primaryContactFromMapped(mapped: Record<string, string>): ReportContact {
  return cleanReportContact({
    name: mapped.keyContact,
    designation: mapped.designation,
    phones: mapped.phone,
    emails: mapped.email,
  }, true);
}

export function additionalContacts(contacts: ReportContact[] | undefined): ReportContact[] {
  return (contacts ?? []).filter((contact, index) => !(contact.primary ?? index === 0));
}

/** Primary comes from the mapped fields (canonical); additional stay intact. */
export function syncContactsWithMapped(
  contacts: ReportContact[] | undefined, mapped: Record<string, string>,
): ReportContact[] {
  const primary = primaryContactFromMapped(mapped);
  const existingPrimary = (contacts ?? []).find((contact, index) => contact.primary ?? index === 0);
  const chosen = isEmptyContact(primary) && existingPrimary ? existingPrimary : primary;
  const additions = additionalContacts(contacts);
  return [
    ...(isEmptyContact(chosen) ? [] : [{ ...chosen, primary: true }]),
    ...additions.map((row) => ({ ...row, primary: false })),
  ];
}
