// contacts.ts — phone mirror of the visit contact contract (primary first).
import type { VisitContact } from "./types";
import type { VisitFormContact } from "./offline";

export function emptyContact(primary = false): VisitFormContact {
  return { name: "", designation: "", phone: "", email: "", primary };
}

export function contactsFromClient(contacts: VisitContact[] | undefined): VisitFormContact[] {
  return (contacts ?? []).map((contact, index) => ({
    name: contact.name ?? "",
    designation: contact.designation ?? "",
    phone: (contact.phones ?? [])[0] ?? "",
    email: (contact.emails ?? [])[0] ?? "",
    primary: contact.primary ?? index === 0,
  }));
}

export function formContactsToPayload(rows: VisitFormContact[]): VisitContact[] {
  const cleaned = rows.map((row, index) => {
    const phone = row.phone.trim();
    const email = row.email.trim();
    return {
      name: row.name.trim(),
      designation: row.designation.trim(),
      phones: phone ? [phone] : [],
      emails: email ? [email] : [],
      primary: row.primary || index === 0,
    };
  }).filter((row) => row.name || row.designation || row.phones.length || row.emails.length);
  const primary = cleaned.find((row) => row.primary) ?? cleaned[0];
  const rest = cleaned.filter((row) => row !== primary);
  const out: VisitContact[] = [];
  if (primary) out.push({ ...primary, primary: true });
  rest.forEach((row) => out.push({ ...row, primary: false }));
  return out;
}

export function contactKey(contact: { name?: string; phone?: string; phones?: string[]; email?: string; emails?: string[] }): string {
  const name = String(contact.name ?? "").trim().toLowerCase();
  const phone = String(contact.phone ?? (contact.phones ?? [])[0] ?? "").trim().toLowerCase();
  const email = String(contact.email ?? (contact.emails ?? [])[0] ?? "").trim().toLowerCase();
  return `${name}|${phone}|${email}`;
}

export function sameContact(a: VisitFormContact, b: VisitContact): boolean {
  const nameA = a.name.trim().toLowerCase();
  const nameB = (b.name ?? "").trim().toLowerCase();
  const phoneB = (b.phones ?? [])[0] ?? "";
  const emailB = (b.emails ?? [])[0] ?? "";
  return nameA === nameB && a.phone.trim().toLowerCase() === phoneB.trim().toLowerCase()
    && a.email.trim().toLowerCase() === emailB.trim().toLowerCase();
}

export function validateContacts(rows: VisitFormContact[]): string | null {
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const hasAny = row.name.trim() || row.designation.trim() || row.phone.trim() || row.email.trim();
    if (!hasAny) continue;
    if (!row.name.trim()) return `${row.primary ? "Primary contact" : `Contact ${i + 1}`}: name is required`;
    if (!row.designation.trim()) return `${row.primary ? "Primary contact" : `Contact ${i + 1}`}: designation is required`;
  }
  return null;
}
