"use client";

// SourceWizard — connect a form that already delivered once and map its
// answer keys to the draft + Customer Master. The form label/id are data; a
// future provider adapter needs no new screen.
import { useMemo, useState } from "react";
import { Drawer } from "@/components/ui/Drawer";
import { createSource, updateSource } from "@/field-reporting/api";
import {
  DRAFT_FIELDS, MAPPING_TRANSFORMS, REGION_CODES, STANDARD_CUSTOMER_TARGETS,
  STANDARD_TARGET_LABELS, draftFieldLabel, type DraftField, type FieldMapping,
  type FieldReportOptions, type FieldReportSource, type MappingTransform,
  type SubmissionField,
} from "@/field-reporting/types";

const input = "w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-[11px] text-[var(--text-primary)] outline-none focus:border-indigo-500";
const smallBtn = "rounded-lg border border-[var(--border-card)] px-2.5 py-1 text-[10px] font-bold text-[var(--text-secondary)] transition hover:bg-[var(--bg-input)] disabled:opacity-40";
const primaryBtn = "rounded-lg bg-brand-indigo px-3 py-1.5 text-[11px] font-bold text-white transition disabled:opacity-40";

const DRAFT_HINTS: Array<[RegExp, DraftField]> = [
  [/visit\s*date|report\s*date|^date$|dated/, "day"],
  [/region|zone|territory/, "region"],
  [/mill|firm|company|client|plant/, "millName"],
  [/key\s*contact|contact\s*person|owner|proprietor/, "keyContact"],
  [/designation|position/, "designation"],
  [/phone|mobile|contact\s*no|whatsapp/, "phone"],
  [/roller/, "rollerPlantNos"],
  [/atta|chakki\s*(nos|count|qty)/, "attaChakkiNos"],
  [/chakki\s*size|^size$/, "chakkiSize"],
  [/running|hours/, "runningTime"],
  [/product|manufactur/, "products"],
  [/age|years?/, "millAgeYrs"],
  [/brand|machine/, "machineBrand"],
  [/requirement|need/, "requirement"],
  [/remark|note|comment/, "remarks"],
  [/city|district|location/, "city"],
];

const TARGET_HINTS: Array<[RegExp, string]> = [
  [/mill|firm|company|client|plant/, "companyName"],
  [/key\s*contact|contact\s*person|owner|proprietor/, "contactPerson"],
  [/designation|position/, "designation"],
  [/phone|mobile|contact\s*no|whatsapp/, "phones"],
  [/e-?mail/, "emails"],
  [/city|district|location/, "cityZoho"],
  [/state/, "state"],
  [/pin\s*code|pincode/, "pincode"],
  [/gst/, "gstin"],
  [/address/, "addresses"],
  [/remark|note|comment/, "notes"],
];

function firstHint(text: string, hints: Array<[RegExp, string]>): string {
  for (const [pattern, value] of hints) if (pattern.test(text)) return value;
  return "";
}

function transformFor(field: SubmissionField, draft: string, target: string): MappingTransform {
  if (draft === "day") return "date";
  if (draft === "phone" || target === "phones") return "phone";
  if (target === "emails" || /email/i.test(field.type)) return "email";
  if (["rollerPlantNos", "attaChakkiNos", "runningTime", "millAgeYrs"].includes(draft)) return "number";
  return "text";
}

function defaultMapping(fields: SubmissionField[]): FieldMapping[] {
  const usedDraft = new Set<string>();
  const usedTarget = new Set<string>();
  return fields.map((field) => {
    const haystack = `${field.label} ${field.key}`.toLowerCase();
    let draftField = firstHint(haystack, DRAFT_HINTS);
    if (usedDraft.has(draftField)) draftField = "";
    if (draftField) usedDraft.add(draftField);
    let customerTarget = firstHint(haystack, TARGET_HINTS);
    if (customerTarget && customerTarget !== "phones" && customerTarget !== "emails" && usedTarget.has(customerTarget)) customerTarget = "";
    if (customerTarget) usedTarget.add(customerTarget);
    return {
      sourceKey: field.key, sourceLabel: field.label || field.key,
      sourceType: field.type || "text", draftField: draftField as DraftField | "",
      customerTarget, transform: transformFor(field, draftField, customerTarget),
      required: ["day", "region", "millName"].includes(draftField),
    };
  });
}

export default function SourceWizard({
  source, options, onClose, onSaved,
}: {
  source: FieldReportSource | null; options: FieldReportOptions | null;
  onClose: () => void; onSaved: () => void;
}) {
  const [label, setLabel] = useState(source?.label ?? "");
  const [account, setAccount] = useState(source ? `${source.provider}::${source.instanceKey}` : "");
  const [formKey, setFormKey] = useState(source ? `${source.provider}::${source.instanceKey}::${source.formId}` : "");
  const [formName, setFormName] = useState(source?.formName ?? "");
  const [clientType, setClientType] = useState(source?.clientType ?? "");
  const [active, setActive] = useState(source?.active ?? true);
  const [mapping, setMapping] = useState<FieldMapping[]>(source?.mapping ?? []);
  const [owners, setOwners] = useState<Record<string, string>>(source?.regionOwners ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accounts = options?.accounts ?? [];
  const forms = useMemo(() => (options?.forms ?? []).filter((form) => `${form.provider}::${form.instanceKey}` === account), [options, account]);
  const chosenForm = forms.find((form) => `${form.provider}::${form.instanceKey}::${form.formId}` === formKey) ?? null;
  const staff = options?.staff ?? [];
  const extraFields = options?.extraFields ?? [];

  const pickAccount = (value: string) => {
    setAccount(value); setFormKey(""); setFormName("");
    if (!source) setMapping([]);
  };
  const pickForm = (value: string) => {
    setFormKey(value);
    const form = forms.find((row) => `${row.provider}::${row.instanceKey}::${row.formId}` === value);
    if (!form) return;
    setFormName(form.formName);
    if (!source || form.formId !== source.formId) setMapping(defaultMapping(form.fields));
  };
  const setRow = (index: number, patch: Partial<FieldMapping>) => {
    setMapping((prev) => prev.map((row, i) => i === index ? { ...row, ...patch } : row));
  };

  const submit = async () => {
    if (!options) return;
    setBusy(true); setError(null);
    try {
      const [provider, instanceKey] = account.split("::");
      const formId = chosenForm?.formId ?? (formKey.split("::")[2] ?? "");
      const body = {
        label, provider, instanceKey, formId, formName, clientType, active, mapping,
        regionOwners: Object.fromEntries(Object.entries(owners).filter(([, id]) => !!id)),
      };
      if (source) await updateSource(source.id, body);
      else await createSource(body);
      onSaved(); onClose();
    } catch (e: any) { setError(String(e?.message ?? e)); }
    finally { setBusy(false); }
  };

  return (
    <Drawer title={source ? "Edit field-report source" : "Connect a field-report form"}
      subtitle="Pick an existing integration account and the form it delivers. Nothing new is exposed publicly."
      onClose={onClose} width="max-w-4xl">
      {!options ? <p className="animate-pulse text-sm text-[var(--text-tertiary)]">Loading accounts, forms and client types…</p> : null}
      {error ? <p className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400">{error}</p> : null}
      {options ? (
        <div className="space-y-4">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-0.5">
              <span className="text-[9px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Source name</span>
              <input className={input} value={label} placeholder="e.g. Daily mill visits" onChange={(e) => setLabel(e.target.value)} />
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[9px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Integration account</span>
              <select className={input} value={account} disabled={!!source} onChange={(e) => pickAccount(e.target.value)}>
                <option value="">— pick an enabled account —</option>
                {accounts.map((row) => (
                  <option key={`${row.provider}::${row.instanceKey}`} value={`${row.provider}::${row.instanceKey}`}>
                    {row.label} · {row.providerLabel}{row.enabled ? "" : " (disabled)"}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[9px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Form</span>
              <select className={input} value={formKey} disabled={!account || !!source} onChange={(e) => pickForm(e.target.value)}>
                <option value="">— pick a form that already delivered —</option>
                {forms.map((row) => (
                  <option key={`${row.provider}::${row.instanceKey}::${row.formId}`} value={`${row.provider}::${row.instanceKey}::${row.formId}`}>
                    {row.formName} · {row.formId}
                  </option>
                ))}
              </select>
              {account && forms.length === 0 ? <span className="text-[9px] text-amber-600 dark:text-amber-400">No submission has reached this account yet — send one test response, then reopen.</span> : null}
            </label>
            <label className="flex flex-col gap-0.5">
              <span className="text-[9px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Client type this form creates</span>
              <select className={input} value={clientType} onChange={(e) => setClientType(e.target.value)}>
                <option value="">— pick client type —</option>
                {(options.clientTypes ?? []).map((row) => <option key={row.base} value={row.base}>{row.base}</option>)}
                {clientType && !(options.clientTypes ?? []).some((row) => row.base === clientType) ? <option value={clientType}>{clientType}</option> : null}
              </select>
            </label>
          </div>

          <div>
            <div className="mb-1 flex items-center gap-2">
              <h4 className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-tertiary)]">Column mapping</h4>
              <span className="text-[10px] text-[var(--text-tertiary)]">{mapping.length} columns</span>
              {chosenForm ? <span className="flex-1" /> : null}
              {chosenForm ? <button type="button" className={smallBtn} onClick={() => setMapping(defaultMapping(chosenForm.fields))}>Reset suggestions</button> : null}
            </div>
            {mapping.length === 0 ? <p className="rounded-xl border border-dashed border-[var(--border-card)] p-3 text-[11px] text-[var(--text-tertiary)]">Pick a form above — its columns appear here.</p> : null}
            <div className="space-y-1.5">
              {mapping.map((row, index) => (
                <div key={row.sourceKey} className="grid items-center gap-1 rounded-lg border border-[var(--border-card)] p-1.5 sm:grid-cols-[1.2fr_1fr_1fr_0.8fr_auto]">
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-bold text-[var(--text-primary)]">{row.sourceLabel || row.sourceKey}</p>
                    <p className="truncate text-[9px] text-[var(--text-tertiary)]">{row.sourceKey} · {row.sourceType}</p>
                  </div>
                  <select className={input} value={row.draftField} onChange={(e) => setRow(index, { draftField: e.target.value as DraftField | "" })}>
                    <option value="">— no draft field —</option>
                    {DRAFT_FIELDS.map((field) => <option key={field} value={field}>{draftFieldLabel(field)}</option>)}
                  </select>
                  <select className={input} value={row.customerTarget} onChange={(e) => setRow(index, { customerTarget: e.target.value })}>
                    <option value="">— no customer field —</option>
                    <optgroup label="Customer Master">
                      {STANDARD_CUSTOMER_TARGETS.map((target) => <option key={target} value={target}>{STANDARD_TARGET_LABELS[target]}</option>)}
                    </optgroup>
                    {extraFields.length > 0 ? (
                      <optgroup label="Additional information">
                        {extraFields.map((field) => <option key={field.key} value={`extra.${field.key}`}>{field.label}</option>)}
                      </optgroup>
                    ) : null}
                  </select>
                  <select className={input} value={row.transform} onChange={(e) => setRow(index, { transform: e.target.value as MappingTransform })}>
                    {MAPPING_TRANSFORMS.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                  <label className="flex items-center gap-1 text-[9px] font-bold text-[var(--text-tertiary)]">
                    <input type="checkbox" checked={row.required} onChange={(e) => setRow(index, { required: e.target.checked })} />
                    Required
                  </label>
                </div>
              ))}
            </div>
            <p className="mt-1 text-[9px] text-[var(--text-tertiary)]">Visit date, region and mill name are mandatory draft fields. Map at least one Customer Master field — phones and e-mails may come from more than one column.</p>
          </div>

          <div>
            <h4 className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-tertiary)]">Region owners (optional)</h4>
            <div className="grid gap-2 sm:grid-cols-4">
              {REGION_CODES.map((code) => (
                <label key={code} className="flex flex-col gap-0.5">
                  <span className="text-[9px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{code}</span>
                  <select className={input} value={owners[code] ?? ""} onChange={(e) => setOwners((prev) => ({ ...prev, [code]: e.target.value }))}>
                    <option value="">— unique region staff —</option>
                    {staff.filter((row) => !row.region || row.region === code).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <p className="mt-1 text-[9px] text-[var(--text-tertiary)]">Leave a region blank and the report goes to that region’s only field staff member. If the region has two, map an owner here or the draft waits for review.</p>
          </div>

          <label className="flex items-center gap-2 text-[11px] font-semibold text-[var(--text-secondary)]">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            Active — accept submissions and create review drafts
          </label>
          <div className="flex items-center gap-2 border-t border-[var(--border-card)] pt-3">
            <button type="button" className={primaryBtn} disabled={busy || !label.trim() || !account || !formKey} onClick={() => void submit()}>
              {busy ? "Saving…" : source ? "Save source" : "Connect source"}
            </button>
            <button type="button" className={smallBtn} onClick={onClose}>Cancel</button>
          </div>
        </div>
      ) : null}
    </Drawer>
  );
}
