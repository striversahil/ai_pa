"use client";

// Sections — the Customer Drawer body, rebuilt EXACTLY around
// resources/json/master_transformed.json. The header owns the read-only
// identity; this file orchestrates the working record in telecaller order:
// contact, business history, notes, call log, additional people, then the
// lower-frequency address/location/additional-information blocks. The
// additional-information schema is the union of every selected family, so a
// client carrying two types never answers the same field twice.
import { Building2, StickyNote, Tags } from "lucide-react";
import type { MasterCustomer, MasterCustomerDetail, TypeBaseEntry, CustomerSectionDef } from "@/master-data/types";
import { Field, inputClass } from "../ui";
import type { Draft } from "./types";
import ExtraFields from "./ExtraFields";
import BusinessHistorySection from "./BusinessHistory";
import CurrentEstimates from "./CurrentEstimates";
import SectionCard from "./SectionCard";
import { AdditionalContactsSection, PrimaryContactSection } from "./ContactSections";
import { AddressesSection, LocationTaxSection } from "./ProfileSections";
import CustomerCallLog from "@/components/telecalling/auto-dialer/CustomerCallLog";
import BusinessOutstanding from "@/components/master-data/BusinessOutstanding";
import UnitsSection from "@/components/master-data/UnitsSection";

export default function Sections({
  shown, detail, draft, editing, addressEditing = false, set, typeBases, canManage, extraSections, typeError, canEdit = false,
  canDelete = false, onUnitsChanged,
}: {
  shown: MasterCustomer & Partial<MasterCustomerDetail>;
  detail: MasterCustomerDetail | null;
  draft: Draft | null;
  editing: boolean;
  /** Address-only mode: billing + shipping editable, everything else read-only. */
  addressEditing?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  onUnitsChanged?: () => void;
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
    <div className="space-y-3">
      {editing && draft ? (
        <>
          <SectionCard icon={Building2} tone="indigo" title="Company record" hint="The name and lifecycle status on the master book">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Company name" hint="Exactly the company-name in the master extract">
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
          </SectionCard>

          <SectionCard icon={Tags} tone="indigo" title="Client type" hint="Pick every family this client falls in">
            <div className="space-y-2">
              {typeBases.length === 0 ? (
                <p className="text-[12px] text-zinc-500 dark:text-zinc-400">The sales-head owns this list.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {typeBases.map((t) => {
                    const on = selected.some((b) => b.toLowerCase() === t.base.toLowerCase());
                    return (
                      <label key={t.base}
                        className={on
                          ? "flex cursor-pointer items-center gap-1.5 rounded-full border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300"
                          : "flex cursor-pointer items-center gap-1.5 rounded-full border border-zinc-200 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-500 dark:border-zinc-800 dark:text-zinc-400"}>
                        <input type="checkbox" checked={on} onChange={() => toggle(t.base)} className="h-3 w-3 accent-indigo-600" />
                        {t.base}
                      </label>
                    );
                  })}
                </div>
              )}
              {typeError && <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">{typeError}</p>}
            </div>
          </SectionCard>
        </>
      ) : null}

      <PrimaryContactSection shown={shown} draft={draft} editing={editing} set={set} />

      {/* Open Zoho estimates with items + prices, above Business History —
          a concluded one leaves here and is appended to the history below. */}
      {detail ? <CurrentEstimates customerId={detail.id} /> : null}

      <BusinessHistorySection history={detail?.businessHistory} />

      {/* Business outstanding sits directly below Business history and renders
          only while this client still owes us money (overdue receivables). */}
      {detail ? <BusinessOutstanding customerId={detail.id} allowSituation={canEdit} /> : null}

      <SectionCard icon={StickyNote} tone="amber" title="Notes" hint={editing ? "Saved with the record" : "Context the next caller should know"}>
        {editing && draft ? (
          <textarea rows={4} className={inputClass} value={draft.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Corrections, call context, anything the next person should know…" />
        ) : (
          <div className="rounded-xl border border-amber-200/60 bg-amber-50/40 px-3.5 py-3 dark:border-amber-900/40 dark:bg-amber-950/10">
            <p className="whitespace-pre-line break-words text-[13px] leading-relaxed text-zinc-800 dark:text-zinc-200">
              {shown.notes || <span className="text-zinc-500 dark:text-zinc-400">No notes yet. Add call context so the next person can pick up the conversation.</span>}
            </p>
          </div>
        )}
      </SectionCard>

      {/* Every dialer / phone call to this customer, per number tried. */}
      {detail ? <CustomerCallLog customerId={detail.id} /> : null}

      {/* Additional contacts — everyone else the extract carries for this client. */}
      <AdditionalContactsSection shown={shown} draft={draft} editing={editing} set={set} />

      <AddressesSection shown={shown} draft={draft} editing={editing || addressEditing} onlyShippingBilling={addressEditing} set={set} canManage={canManage} />

      <LocationTaxSection shown={shown} draft={draft} editing={editing} set={set} canManage={canManage} />

      {detail && !editing ? (
        <UnitsSection
          customer={detail}
          canEdit={canEdit}
          canManage={canManage}
          canDelete={canDelete}
          extraSections={extraSections}
          onChanged={() => onUnitsChanged?.()}
        />
      ) : null}

      {extraSections.length > 0 ? (
        editing && draft ? (
          <ExtraFields sections={extraSections} values={draft.extra} onChange={(next) => set("extra", next)} />
        ) : (
          <ExtraFields sections={extraSections} values={(detail?.extra ?? {}) as Record<string, unknown>} readOnly />
        )
      ) : editing ? (
        <p className="rounded-xl border border-dashed border-zinc-200 px-3 py-2 text-[11px] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          No additional information is configured for the selected client type(s) yet — the sales-head adds it in the Controller.
        </p>
      ) : null}
    </div>
  );
}
