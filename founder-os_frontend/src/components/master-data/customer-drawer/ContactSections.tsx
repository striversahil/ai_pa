"use client";

// ContactSections — who to ask for and every number/email on the client.
// Kept beside the business-history ledger because this is the telecaller's
// primary working surface; the ordinary profile fields come after the
// conversation context in the drawer.
import { Mail, PhoneCall, Plus, Trash2, UserRound, Users } from "lucide-react";
import type { MasterCustomer, MasterCustomerDetail } from "@/master-data/types";
import { formatPhone, initials, telHref } from "@/master-data/normalize";
import { Field, inputClass } from "../ui";
import SectionCard from "./SectionCard";
import type { Draft } from "./types";

type Shown = MasterCustomer & Partial<MasterCustomerDetail>;
type Props = {
  shown: Shown;
  draft: Draft | null;
  editing: boolean;
  set: (key: keyof Draft, value: unknown) => void;
};

const LABEL = "text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400";

export function PrimaryContactSection({ shown, draft, editing, set }: Props) {
  if (editing && draft) {
    return (
      <SectionCard icon={UserRound} tone="indigo" title="Contact" hint="Who to ask for and how to reach them">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Contact person"><input className={inputClass} value={draft.contactPerson} onChange={(e) => set("contactPerson", e.target.value)} /></Field>
          <Field label="Designation"><input className={inputClass} value={draft.designation} onChange={(e) => set("designation", e.target.value)} /></Field>
          <Field label="Phone numbers" hint="One per line — normalised on save"><textarea rows={2} className={inputClass} value={draft.phones} onChange={(e) => set("phones", e.target.value)} /></Field>
          <Field label="Valid emails" hint="One per line"><textarea rows={2} className={inputClass} value={draft.emails} onChange={(e) => set("emails", e.target.value)} /></Field>
        </div>
      </SectionCard>
    );
  }

  return (
    <SectionCard icon={UserRound} tone="indigo" title="Contact" hint="Who to ask for and how to reach them">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] sm:gap-6">
        <div className="min-w-0">
          <p className={LABEL}>Contact person</p>
          <p className="mt-1 text-[15px] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            {shown.contact || "No contact person on file"}
          </p>
          {shown.designation ? <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-zinc-400">{shown.designation}</p> : null}
          <div className="mt-2.5">
            <p className={LABEL}>Valid emails</p>
            {shown.emails.length > 0 ? (
              <div className="mt-1 flex flex-col gap-1">
                {shown.emails.map((email) => (
                  <a
                    key={email}
                    href={`mailto:${email}`}
                    className="inline-flex items-center gap-1.5 break-all text-[12px] font-medium text-zinc-700 hover:text-indigo-600 hover:underline dark:text-zinc-300 dark:hover:text-indigo-300"
                  >
                    <Mail className="h-3 w-3 shrink-0 text-zinc-400" /> {email}
                  </a>
                ))}
              </div>
            ) : <p className="mt-1 text-[12px] text-zinc-400 dark:text-zinc-500">Not on file</p>}
          </div>
        </div>

        <div className="min-w-0 sm:border-l sm:border-zinc-100 sm:pl-5 dark:sm:border-zinc-800">
          <p className={LABEL}>Phone numbers</p>
          {shown.phones.length > 0 ? (
            <div className="mt-1.5 flex flex-col gap-2">
              {shown.phones.map((phone, index) => (
                <a
                  key={phone}
                  href={telHref(phone)}
                  aria-label={`Call ${formatPhone(phone)}`}
                  className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 py-2 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 ${
                    index === 0
                      ? "border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:border-emerald-300 hover:bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-emerald-300"
                      : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900/60 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  }`}
                >
                  <PhoneCall className="h-4 w-4 shrink-0" />
                  <span className="tabular-nums">{formatPhone(phone)}</span>
                  {index === 0 ? <span className="ml-auto rounded-full bg-emerald-600/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">Call</span> : null}
                </a>
              ))}
            </div>
          ) : (
            <p className="mt-1.5 rounded-xl border border-dashed border-zinc-200 px-3 py-2 text-[12px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              No phone number on file.
            </p>
          )}
        </div>
      </div>
    </SectionCard>
  );
}

export function AdditionalContactsSection({ shown, draft, editing, set }: Props) {
  const contacts = draft?.secondaryContacts ?? [];
  const updateContact = (index: number, key: "name" | "designation" | "phones" | "emails", value: string) => {
    set("secondaryContacts", contacts.map((c, i) => (i === index ? { ...c, [key]: value } : c)));
  };

  if (editing && draft) {
    return (
      <SectionCard icon={Users} title="Additional contacts" hint="Every additional contact in the extract">
        <div className="space-y-2.5">
          {contacts.length === 0 && <p className="text-[12px] text-zinc-500 dark:text-zinc-400">No additional contacts in the extract.</p>}
          {contacts.map((contact, i) => (
            <div key={i} className="grid gap-2.5 rounded-xl border border-zinc-200 p-3 sm:grid-cols-2 dark:border-zinc-800">
              <Field label={`Name ${i + 1}`}><input className={inputClass} value={contact.name} onChange={(e) => updateContact(i, "name", e.target.value)} /></Field>
              <Field label="Designation"><input className={inputClass} value={contact.designation} onChange={(e) => updateContact(i, "designation", e.target.value)} /></Field>
              <Field label="Phone numbers" className="sm:col-span-2"><textarea rows={2} className={inputClass} value={contact.phones} onChange={(e) => updateContact(i, "phones", e.target.value)} placeholder="One per line" /></Field>
              <Field label="E-mails" className="sm:col-span-2"><textarea rows={2} className={inputClass} value={contact.emails ?? ""} onChange={(e) => updateContact(i, "emails", e.target.value)} placeholder="One per line (optional)" /></Field>
              <div className="sm:col-span-2">
                <button type="button" onClick={() => set("secondaryContacts", contacts.filter((_, index) => index !== i))}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400">
                  <Trash2 className="h-3 w-3" /> Remove contact
                </button>
              </div>
            </div>
          ))}
          {contacts.length < 10 && (
            <button type="button" onClick={() => set("secondaryContacts", [...contacts, { name: "", designation: "", phones: "", emails: "" }])}
              className="inline-flex items-center gap-1 rounded-lg border border-dashed border-zinc-300 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">
              <Plus className="h-3 w-3" /> Add contact
            </button>
          )}
        </div>
      </SectionCard>
    );
  }

  return (
    <SectionCard
      icon={Users}
      title="Additional contacts"
      hint={shown.secondaryContacts.length > 0 ? `${shown.secondaryContacts.length} more people on this account` : undefined}
    >
      {shown.secondaryContacts.length === 0 ? (
        <p className="text-[12px] text-zinc-500 dark:text-zinc-400">No additional contacts in the extract.</p>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {shown.secondaryContacts.map((contact, i) => (
            <div key={i} className="rounded-xl border border-zinc-200/80 bg-zinc-50/40 p-3 dark:border-zinc-800 dark:bg-zinc-900/30">
              <div className="flex items-start gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-500/10 text-[10px] font-bold text-indigo-600 dark:text-indigo-300">
                  {initials(contact.name || "?")}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">{contact.name || "Unnamed"}</p>
                  {contact.designation ? <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">{contact.designation}</p> : null}
                </div>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {contact.phones.length > 0 ? contact.phones.map((phone) => (
                  <a
                    key={phone}
                    href={telHref(phone)}
                    aria-label={`Call ${formatPhone(phone)}`}
                    className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-semibold tabular-nums text-zinc-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:border-zinc-700 dark:bg-zinc-900/60 dark:text-zinc-200 dark:hover:bg-emerald-950/20 dark:hover:text-emerald-300"
                  >
                    <PhoneCall className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> {formatPhone(phone)}
                  </a>
                )) : <span className="text-[11px] text-zinc-400">No number on file</span>}
              </div>
              {(contact.emails ?? []).length > 0 ? (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {(contact.emails ?? []).map((email) => (
                    <a key={email} href={`mailto:${email}`} className="inline-flex items-center gap-1 break-all text-[11px] font-medium text-zinc-600 hover:text-indigo-600 hover:underline dark:text-zinc-300 dark:hover:text-indigo-300">
                      <Mail className="h-3 w-3 shrink-0 text-zinc-400" /> {email}
                    </a>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </SectionCard>
  );
}