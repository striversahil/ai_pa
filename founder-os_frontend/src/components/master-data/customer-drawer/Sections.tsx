"use client";

// Sections — the Customer Drawer body, rebuilt EXACTLY around
// resources/json/master_transformed.json: company, client types, primary
// contact, secondary contacts, valid emails, the four addresses (with a
// same-as control), zone/state/city/pincode/latitude/longitude, GSTIN, the
// union of every selected family's Controller-authored extra information, and
// notes. No display name, owner,
// pipeline, estimate / sale-order counters, region, sub-area or district.
import { useEffect, useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { MasterCustomer, MasterCustomerDetail, TypeBaseEntry, CustomerSectionDef } from "@/master-data/types";
import { formatPhone, telHref } from "@/master-data/normalize";
import { Field, ReadOnlyValue, SectionTitle, inputClass } from "../ui";
import type { Draft } from "./types";
import ExtraFields from "./ExtraFields";
import BusinessHistorySection from "./BusinessHistory";
import CustomerCallLog from "@/components/telecalling/auto-dialer/CustomerCallLog";
import {
  ADDRESS_FIELDS, ADDRESS_KEYS, ADDRESS_LABELS,
  deriveAddressLinks, type AddressKey,
} from "./addresses";

function RO({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div>
      <p className="text-[9px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">{label}</p>
      <ReadOnlyValue>{children}</ReadOnlyValue>
    </div>
  );
}

const splitList = (text: string) => text.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean);

export default function Sections({
  shown, detail, draft, editing, set, typeBases, canManage, extraSections, typeError,
}: {
  shown: MasterCustomer & Partial<MasterCustomerDetail>;
  detail: MasterCustomerDetail | null;
  draft: Draft | null;
  editing: boolean;
  set: (key: keyof Draft, value: unknown) => void;
  typeBases: TypeBaseEntry[];
  canManage: boolean;
  extraSections: CustomerSectionDef[];
  typeError: string | null;
}) {
  const types = Array.isArray(shown.customerTypes) && shown.customerTypes.length > 0
    ? shown.customerTypes
    : (shown.typeBase ? [shown.typeBase] : []);
  const selected = draft?.customerTypes ?? types;
  const toggle = (base: string) => {
    const on = selected.some((b) => b.toLowerCase() === base.toLowerCase());
    set("customerTypes", on
      ? selected.filter((b) => b.toLowerCase() !== base.toLowerCase())
      : [...selected, base]);
  };

  const [links, setLinks] = useState<Partial<Record<AddressKey, AddressKey>>>({});
  useEffect(() => {
    if (!editing || !draft) { setLinks({}); return; }
    const values = Object.fromEntries(ADDRESS_KEYS.map((key) => [key, draft[ADDRESS_FIELDS[key]] ?? ""])) as Record<AddressKey, string>;
    setLinks(deriveAddressLinks(values));
  }, [editing, detail?.id]);

  const addressValues = Object.fromEntries(
    ADDRESS_KEYS.map((key) => [key, draft?.[ADDRESS_FIELDS[key]] ?? ""]),
  ) as Record<AddressKey, string>;

  const changeAddress = (key: AddressKey, value: string) => {
    set(ADDRESS_FIELDS[key], value);
    const affected: AddressKey[] = [];
    const queue = [key];
    while (queue.length > 0) {
      const source = queue.shift() as AddressKey;
      for (const target of ADDRESS_KEYS) {
        if (links[target] === source && !affected.includes(target)) {
          affected.push(target);
          queue.push(target);
        }
      }
    }
    for (const target of affected) set(ADDRESS_FIELDS[target], value);
  };

  const linkAddress = (target: AddressKey, source: AddressKey | "") => {
    const next = { ...links };
    if (!source) delete next[target];
    else next[target] = source;
    setLinks(next);
    if (source) changeAddress(source, addressValues[source]);
  };

  const contacts = draft?.secondaryContacts ?? [];
  const updateContact = (index: number, key: "name" | "designation" | "phones", value: string) => {
    set("secondaryContacts", contacts.map((c, i) => (i === index ? { ...c, [key]: value } : c)));
  };

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
        <SectionTitle hint={editing ? "Exactly the company-name in the master extract" : undefined}>Company</SectionTitle>
        {editing && draft ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Company name">
              <input className={inputClass} value={draft.companyName} onChange={(e) => set("companyName", e.target.value)} maxLength={200} />
            </Field>
            <Field label="Client status" hint="Inactive clients stay in the book and can be re-activated any time.">
              <select className={inputClass} value={String(draft.status).toLowerCase() === "inactive" ? "Inactive" : "Active"}
                onChange={(e) => set("status", e.target.value)}>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </Field>
          </div>
        ) : (
          <p className="text-[15px] font-bold text-zinc-900 dark:text-zinc-100">{shown.company || "—"}</p>
        )}
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
        <SectionTitle hint={editing ? "Pick every family this client falls in" : undefined}>Client type</SectionTitle>
        {editing && draft ? (
          <div className="space-y-2">
            {typeBases.length === 0 ? (
              <p className="text-xs text-zinc-400 dark:text-zinc-500">The sales-head owns this list.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {typeBases.map((t) => {
                  const on = selected.some((b) => b.toLowerCase() === t.base.toLowerCase());
                  return (
                    <label key={t.base}
                      className={on
                        ? "flex cursor-pointer items-center gap-1.5 rounded-full border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300"
                        : "flex cursor-pointer items-center gap-1.5 rounded-full border border-zinc-200 px-2.5 py-1 text-[11px] font-semibold text-zinc-500 dark:border-zinc-800 dark:text-zinc-400"}>
                      <input type="checkbox" checked={on} onChange={() => toggle(t.base)} className="h-3 w-3 accent-indigo-600" />
                      {t.base}
                    </label>
                  );
                })}
              </div>
            )}
            {typeError && <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">{typeError}</p>}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {types.length === 0 && <span className="text-sm text-zinc-400 dark:text-zinc-500">Unspecified</span>}
            {types.map((t) => (
              <span key={t} className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">{t}</span>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
        <SectionTitle hint={editing ? "One per line — normalised on save" : undefined}>Contact</SectionTitle>
        {editing && draft ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Contact person"><input className={inputClass} value={draft.contactPerson} onChange={(e) => set("contactPerson", e.target.value)} /></Field>
            <Field label="Designation"><input className={inputClass} value={draft.designation} onChange={(e) => set("designation", e.target.value)} /></Field>
            <Field label="Phone numbers"><textarea rows={2} className={inputClass} value={draft.phones} onChange={(e) => set("phones", e.target.value)} /></Field>
            <Field label="Valid emails"><textarea rows={2} className={inputClass} value={draft.emails} onChange={(e) => set("emails", e.target.value)} /></Field>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <RO label="Contact person">{[shown.contact, shown.designation].filter(Boolean).join(" · ")}</RO>
            <div>
              <p className="text-[9px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">Phone</p>
              {shown.phones.length ? (
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {shown.phones.map((p) => <a key={p} href={telHref(p)} className="text-sm font-semibold text-indigo-600 hover:underline dark:text-indigo-400">{formatPhone(p)}</a>)}
                </div>
              ) : <ReadOnlyValue />}
            </div>
            <div className="sm:col-span-2">
              <p className="text-[9px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">Valid emails</p>
              {shown.emails.length ? (
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {shown.emails.map((m) => <a key={m} href={`mailto:${m}`} className="break-all text-sm text-zinc-900 hover:underline dark:text-zinc-100">{m}</a>)}
                </div>
              ) : <ReadOnlyValue />}
            </div>
          </div>
        )}
      </section>

      <BusinessHistorySection history={detail?.businessHistory} />

      <section className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
        <SectionTitle hint={editing ? "Every additional contact in the extract" : undefined}>Additional contacts</SectionTitle>
        {editing && draft ? (
          <div className="space-y-2.5">
            {contacts.length === 0 && <p className="text-xs text-zinc-400 dark:text-zinc-500">No additional contacts in the extract.</p>}
            {contacts.map((contact, i) => (
              <div key={i} className="grid gap-2 rounded-xl border border-zinc-200 p-2.5 sm:grid-cols-2 dark:border-zinc-800">
                <Field label={`Name ${i + 1}`}><input className={inputClass} value={contact.name} onChange={(e) => updateContact(i, "name", e.target.value)} /></Field>
                <Field label="Designation"><input className={inputClass} value={contact.designation} onChange={(e) => updateContact(i, "designation", e.target.value)} /></Field>
                <Field label="Phone numbers" className="sm:col-span-2"><textarea rows={2} className={inputClass} value={contact.phones} onChange={(e) => updateContact(i, "phones", e.target.value)} placeholder="One per line" /></Field>
                <div className="sm:col-span-2">
                  <button type="button" onClick={() => set("secondaryContacts", contacts.filter((_, index) => index !== i))}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400">
                    <Trash2 className="h-3 w-3" /> Remove contact
                  </button>
                </div>
              </div>
            ))}
            {contacts.length < 10 && (
              <button type="button" onClick={() => set("secondaryContacts", [...contacts, { name: "", designation: "", phones: "" }])}
                className="inline-flex items-center gap-1 rounded-lg border border-dashed border-zinc-300 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800">
                <Plus className="h-3 w-3" /> Add contact
              </button>
            )}
          </div>
        ) : shown.secondaryContacts.length === 0 ? (
          <p className="text-xs text-zinc-400 dark:text-zinc-500">No additional contacts in the extract.</p>
        ) : (
          <div className="space-y-2">
            {shown.secondaryContacts.map((contact, i) => (
              <div key={i} className="rounded-xl border border-zinc-100 px-3 py-2 dark:border-zinc-800">
                <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{contact.name || "Unnamed"} {contact.designation && <span className="font-normal text-zinc-500">· {contact.designation}</span>}</p>
                <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                  {contact.phones.map((p) => <a key={p} href={telHref(p)} className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400">{formatPhone(p)}</a>)}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
        <SectionTitle hint={editing ? "All four addresses — tick same-as instead of retyping" : undefined}>Addresses</SectionTitle>
        {editing && draft ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {ADDRESS_KEYS.map((key) => (
              <div key={key} className="rounded-xl border border-zinc-200 p-2.5 dark:border-zinc-800">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">{ADDRESS_LABELS[key]}</p>
                  <select
                    value={links[key] ?? ""}
                    onChange={(e) => linkAddress(key, e.target.value as AddressKey | "")}
                    className="max-w-[132px] rounded-md border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-zinc-600 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300"
                    aria-label={`${ADDRESS_LABELS[key]} same as`}
                  >
                    <option value="">Independent</option>
                    {ADDRESS_KEYS.filter((other) => other !== key).map((other) => (
                      <option key={other} value={other}>Same as {ADDRESS_LABELS[other].replace(" address", "")}</option>
                    ))}
                  </select>
                </div>
                <textarea
                  rows={3}
                  className={inputClass}
                  value={addressValues[key]}
                  disabled={!!links[key]}
                  onChange={(e) => changeAddress(key, e.target.value)}
                  placeholder="Not in the extract"
                />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {ADDRESS_KEYS.map((key) => {
              const value = shown[ADDRESS_FIELDS[key]];
              return (
                <div key={key}>
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">{ADDRESS_LABELS[key]}</p>
                  <p className="whitespace-pre-line break-words text-sm text-zinc-900 dark:text-zinc-100">{value || "—"}</p>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
        <SectionTitle hint="State is manager-only; the rest is the extract's location block">Location & tax</SectionTitle>
        {editing && draft ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Zone"><input className={inputClass} value={draft.zone} onChange={(e) => set("zone", e.target.value)} /></Field>
            <Field label="State" hint={canManage ? undefined : "Sales-head / root only"}>
              <input className={inputClass} value={draft.state} disabled={!canManage} onChange={(e) => set("state", e.target.value)} />
            </Field>
            <Field label="City"><input className={inputClass} value={draft.cityZoho} onChange={(e) => set("cityZoho", e.target.value)} /></Field>
            <Field label="Pincode"><input className={inputClass} value={draft.pincode} onChange={(e) => set("pincode", e.target.value)} /></Field>
            <Field label="Latitude"><input className={inputClass} value={draft.latitude} onChange={(e) => set("latitude", e.target.value)} /></Field>
            <Field label="Longitude"><input className={inputClass} value={draft.longitude} onChange={(e) => set("longitude", e.target.value)} /></Field>
            <Field label="GSTIN" className="sm:col-span-2"><input className={inputClass} value={draft.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} /></Field>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <RO label="Zone / state">{[shown.zone, shown.state].filter(Boolean).join(" · ")}</RO>
            <RO label="City / pincode">{[shown.city, shown.pincode].filter(Boolean).join(" · ")}</RO>
            <RO label="Latitude / longitude">{[shown.latitude, shown.longitude].filter(Boolean).join(" , ")}</RO>
            <RO label="GSTIN">{shown.gstin || "Not on file"}</RO>
          </div>
        )}
      </section>

      {extraSections.length > 0 ? (
        editing && draft ? (
          <ExtraFields sections={extraSections} values={draft.extra} onChange={(next) => set("extra", next)} />
        ) : (
          <ExtraFields sections={extraSections} values={(detail?.extra ?? {}) as Record<string, unknown>} readOnly />
        )
      ) : (
        <p className="rounded-xl border border-dashed border-zinc-200 px-3 py-2 text-[11px] text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
          No additional information is configured for the selected client type(s) yet — the sales-head adds it in the Controller.
        </p>
      )}

      <section>
        <SectionTitle hint={editing ? "Saved with the record" : undefined}>Notes</SectionTitle>
        {editing && draft ? (
          <textarea rows={3} className={inputClass} value={draft.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Corrections, call context, anything the next person should know…" />
        ) : (
          <p className="whitespace-pre-line break-words rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-100">
            {shown.notes || <span className="text-zinc-400 dark:text-zinc-500">No notes yet.</span>}
          </p>
        )}
      </section>

      {/* Every dialer / phone call to this customer, per number tried. */}
      {detail ? <CustomerCallLog customerId={detail.id} /> : null}
    </div>
  );
}
