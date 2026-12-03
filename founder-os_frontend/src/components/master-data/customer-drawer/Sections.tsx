"use client";

// Sections — the Customer Drawer body: identity, client type (MULTI-TYPE),
// contact, location, the Controller-authored additional information (the UNION
// of the selected types schemas) and notes. Split out of CustomerDrawer.tsx to
// stay under the 400-line cap; CustomerDrawer keeps header/footer/danger.

import type { ReactNode } from "react";
import type { MasterCustomer, MasterCustomerDetail, TypeBaseEntry, CustomerSectionDef } from "@/master-data/types";
import { REVIEW_LABELS, countHint, formatDate, formatPhone, regionLabel, telHref } from "@/master-data/normalize";
import { Field, ReadOnlyValue, SectionTitle, inputClass } from "../ui";
import type { Draft } from "./types";
import { REGIONS } from "./helpers";
import ExtraFields from "./ExtraFields";

/** Small helper: a read-only label/value pair. */
function RO({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div>
      <p className="text-[9px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">{label}</p>
      <ReadOnlyValue>{children}</ReadOnlyValue>
    </div>
  );
}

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

  return (
    <div className="space-y-4">
      {/* Identity */}
      <section className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
        <SectionTitle hint={editing ? "Shown everywhere — keep it recognisable" : undefined}>Identity</SectionTitle>
        {editing && draft ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Display name" hint="The main name">
              <input className={inputClass} value={draft.displayName} onChange={(e) => set("displayName", e.target.value)} maxLength={200} />
            </Field>
            <Field label="Company name" hint="Leave blank if same as above">
              <input className={inputClass} value={draft.companyName} onChange={(e) => set("companyName", e.target.value)} maxLength={200} />
            </Field>
          </div>
        ) : (
          <div>
            <p className="text-[15px] font-bold text-zinc-900 dark:text-zinc-100">{shown.name || "—"}</p>
            {shown.company && shown.company !== shown.name && (
              <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">{shown.company}</p>
            )}
          </div>
        )}
      </section>

      {/* Client type — a client may be Flour Mill AND Conveyor Belt. */}
      <section className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
        <SectionTitle hint={editing ? "Pick every family this client falls in" : undefined}>Client type</SectionTitle>
        {editing && draft ? (
          <div className="space-y-3">
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                Types {selected.length > 0 ? `· ${selected.length} selected` : "· pick at least one"}
              </p>
              {typeBases.length === 0 ? (
                <p className="text-xs text-zinc-400 dark:text-zinc-500">The sales-head owns this list. Free text type: {draft.typeTag || "none"}.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {typeBases.map((t) => {
                    const on = selected.some((b) => b.toLowerCase() === t.base.toLowerCase());
                    return (
                      <label key={t.base} title={t.segment === "consumer" ? "Maps to end consumer" : t.segment === "reseller" ? "Maps to reseller" : "No leaderboard segment mapped"}
                        className={on
                          ? "flex cursor-pointer items-center gap-1.5 rounded-full border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300"
                          : "flex cursor-pointer items-center gap-1.5 rounded-full border border-zinc-200 px-2.5 py-1 text-[11px] font-semibold text-zinc-500 dark:border-zinc-800 dark:text-zinc-400"}>
                        <input type="checkbox" checked={on} onChange={() => toggle(t.base)} className="h-3 w-3 accent-indigo-600" />
                        {t.base}
                        {t.segment && <span className="text-[9px] font-bold uppercase opacity-60">{t.segment === "consumer" ? "C" : "R"}</span>}
                      </label>
                    );
                  })}
                </div>
              )}
              {typeError && <p className="mt-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">{typeError}</p>}
            </div>
            <Field label="Qualifier" hint="State/tag, e.g. MP — applies to the primary (first) type">
              <input className={inputClass} value={draft.typeTag} onChange={(e) => set("typeTag", e.target.value.toUpperCase())} maxLength={12} />
            </Field>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Additional information below is the union of every selected family — a Flour Mill + Conveyor Belt client records both sets of fields.
            </p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {types.length === 0 && <span className="text-sm text-zinc-400 dark:text-zinc-500">Unspecified</span>}
            {types.map((t) => {
              const seg = typeBases.find((b) => b.base.toLowerCase() === t.toLowerCase())?.segment ?? "";
              return (
                <span key={t} className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                  {t}{seg ? ` · ${seg === "consumer" ? "end consumer" : "reseller"}` : ""}
                </span>
              );
            })}
            {shown.typeTag && <span className="rounded bg-zinc-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-500 dark:text-zinc-400">{shown.typeTag}</span>}
          </div>
        )}
      </section>

      {/* Contact */}
      <section className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
        <SectionTitle hint={editing ? "One per line" : undefined}>Contact</SectionTitle>
        {editing && draft ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Contact person"><input className={inputClass} value={draft.contactPerson} onChange={(e) => set("contactPerson", e.target.value)} /></Field>
            <Field label="Designation"><input className={inputClass} value={draft.designation} onChange={(e) => set("designation", e.target.value)} /></Field>
            <Field label="Phone numbers" hint="One per line — normalised on save"><textarea rows={2} className={inputClass} value={draft.phones} onChange={(e) => set("phones", e.target.value)} /></Field>
            <Field label="Email addresses" hint="One per line"><textarea rows={2} className={inputClass} value={draft.emails} onChange={(e) => set("emails", e.target.value)} /></Field>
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
              <p className="text-[9px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">Email</p>
              {shown.emails.length ? (
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {shown.emails.map((m) => <a key={m} href={`mailto:${m}`} className="break-all text-sm text-zinc-900 hover:underline dark:text-zinc-100">{m}</a>)}
                </div>
              ) : <ReadOnlyValue />}
            </div>
          </div>
        )}
      </section>

      {/* Location */}
      <section className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
        <SectionTitle hint="Region reassignment is manager-only">Location</SectionTitle>
        {editing && draft ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Region" hint={canManage ? undefined : "Sales-head / root only"}>
              <select className={inputClass} value={draft.region} disabled={!canManage} onChange={(e) => set("region", e.target.value)}>
                <option value="">Unmapped</option>
                {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            </Field>
            <Field label="Sub-area"><input className={inputClass} value={draft.subArea} disabled={!canManage} onChange={(e) => set("subArea", e.target.value)} /></Field>
            <Field label="State"><input className={inputClass} value={draft.state} disabled={!canManage} onChange={(e) => set("state", e.target.value)} /></Field>
            <Field label="District" hint={canManage ? undefined : "Sales-head / root only"}><input className={inputClass} value={draft.district} disabled={!canManage} onChange={(e) => set("district", e.target.value)} /></Field>
            <Field label="Pincode"><input className={inputClass} value={draft.pincode} onChange={(e) => set("pincode", e.target.value)} /></Field>
            <Field label="City (verified)" hint={detail?.cityZoho ? `Zoho says: ${detail.cityZoho}` : undefined}>
              <input className={inputClass} value={draft.cityVerified} onChange={(e) => set("cityVerified", e.target.value)} />
            </Field>
            <Field label="GSTIN"><input className={inputClass} value={draft.gstin} onChange={(e) => set("gstin", e.target.value.toUpperCase())} /></Field>
            <Field label="Billing address" className="sm:col-span-2">
              <textarea rows={3} className={inputClass} value={draft.billingAddress} onChange={(e) => set("billingAddress", e.target.value)} />
            </Field>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <RO label="Region / zone">{[regionLabel(shown.region), shown.zone, shown.subArea].filter(Boolean).join(" · ")}</RO>
            <RO label="City / district / state / pincode">{[shown.city, shown.district, shown.state, shown.pincode].filter(Boolean).join(" · ")}</RO>
            <RO label="GSTIN">{shown.gstin || "Not on file"}</RO>
            <RO label="City source">{[shown.citySource, shown.locationBasis].filter(Boolean).join(" · ") || "—"}</RO>
            <div className="sm:col-span-2">
              <p className="text-[9px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">Billing address</p>
              <p className="whitespace-pre-line break-words text-sm text-zinc-900 dark:text-zinc-100">{shown.billingAddress || "—"}</p>
            </div>
          </div>
        )}
      </section>

      {/* Additional information — Controller-authored per client type, the
          UNION of everything the selected families require. */}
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

      {/* Notes */}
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
    </div>
  );
}
