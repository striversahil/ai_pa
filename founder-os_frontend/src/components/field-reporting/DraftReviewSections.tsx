"use client";

// DraftReviewSections — the readable left column of the field-report review:
// collected details, primary + additional contacts, requirement/follow-up/notes,
// immutable check-in/out evidence and visit attachments.
import { Download, FileText, Image as ImageIcon, MapPin, Plus, Trash2 } from "lucide-react";
import { attachmentUrl } from "@/field-reporting/api";
import {
  DRAFT_FIELDS, REGION_CODES, draftFieldLabel,
  type DraftField, type ExtraAnswer, type FieldVisitAttachment, type ReportContact,
} from "@/field-reporting/types";

const input = "h-9 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-1.5 text-sm text-[var(--text-primary)] outline-none focus:border-indigo-500";
const area = "w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-indigo-500";
const smallBtn = "inline-flex items-center gap-1 rounded-lg border border-[var(--border-card)] px-2.5 py-1.5 text-xs font-bold text-[var(--text-secondary)] transition hover:bg-[var(--bg-input)] disabled:opacity-40";
const labelCls = "mb-1 block text-[11px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]";

const HIDDEN_FIELDS = new Set<DraftField>(["keyContact", "designation", "phone", "email", "requirement", "nextFollowUpAt", "remarks"]);
const MAIN_FIELDS = DRAFT_FIELDS.filter((field) => !HIDDEN_FIELDS.has(field));
const EVIDENCE_LABELS: Record<string, string> = {
  checkinAt: "Check-in time", checkinReceivedAt: "Check-in received",
  checkinLatitude: "Check-in latitude", checkinLongitude: "Check-in longitude",
  checkinAccuracy: "Check-in accuracy (m)",
  checkoutAt: "Check-out time", checkoutReceivedAt: "Check-out received",
  checkoutLatitude: "Check-out latitude", checkoutLongitude: "Check-out longitude",
  checkoutAccuracy: "Check-out accuracy (m)", checkoutGps: "Check-out GPS",
  visitSessionId: "Visit session", clientId: "Client ID",
};
const EVIDENCE_ORDER = Object.keys(EVIDENCE_LABELS);

function listText(value: unknown): string {
  if (Array.isArray(value)) return value.join(", ");
  return value === null || value === undefined ? "" : String(value);
}

function splitList(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  return String(value ?? "").split(/[,;\n]+/).map((row) => row.trim()).filter(Boolean);
}

function isImage(mime: string): boolean {
  return /^image\//i.test(mime || "");
}

function isPdf(mime: string): boolean {
  return /pdf/i.test(mime || "");
}

function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface DraftReviewSectionsProps {
  draftId: string;
  editable: boolean;
  mapped: Record<string, string>;
  setMapped: (next: Record<string, string>) => void;
  extra: ExtraAnswer[];
  setExtra: (next: ExtraAnswer[]) => void;
  region: string;
  setRegion: (next: string) => void;
  staffId: string;
  setStaffId: (next: string) => void;
  regionStaff: Array<{ id: string; name: string; region: string }>;
  additionalContacts: ReportContact[];
  setAdditionalContacts: (next: ReportContact[]) => void;
  canAddContact: boolean;
  evidence: ExtraAnswer[];
  attachments: FieldVisitAttachment[];
  attachmentsLoading: boolean;
  onEdited: () => void;
}

export default function DraftReviewSections({
  draftId, editable, mapped, setMapped, extra, setExtra, region, setRegion,
  staffId, setStaffId, regionStaff, additionalContacts, setAdditionalContacts,
  canAddContact, evidence, attachments, attachmentsLoading, onEdited,
}: DraftReviewSectionsProps) {
  const setField = (field: string, value: string) => {
    setMapped({ ...mapped, [field]: value });
    onEdited();
  };

  const setContact = (index: number, patch: Partial<ReportContact>) => {
    setAdditionalContacts(additionalContacts.map((row, i) => (i === index ? { ...row, ...patch } : row)));
    onEdited();
  };

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-extrabold text-[var(--text-primary)]">Collected information</h4>
          <span className="text-xs text-[var(--text-tertiary)]">Correct anything the field staff typed incorrectly.</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {MAIN_FIELDS.map((field) => (
            <label key={field} className={field === "remarks" ? "sm:col-span-2" : undefined}>
              <span className={labelCls}>{draftFieldLabel(field)}</span>
              {field === "region" ? (
                <select className={input} value={region} disabled={!editable}
                  onChange={(event) => { setRegion(event.target.value); setMapped({ ...mapped, region: event.target.value }); setStaffId(""); onEdited(); }}>
                  <option value="">— pick region —</option>
                  {REGION_CODES.map((code) => <option key={code} value={code}>{code}</option>)}
                </select>
              ) : (
                <input className={input} value={mapped[field] ?? ""} disabled={!editable}
                  onChange={(event) => setField(field, event.target.value)} />
              )}
            </label>
          ))}
          <label>
            <span className={labelCls}>Responsible field staff</span>
            <select className={input} value={staffId} disabled={!editable}
              onChange={(event) => { setStaffId(event.target.value); onEdited(); }}>
              <option value="">— auto from region —</option>
              {regionStaff.map((row) => <option key={row.id} value={row.id}>{row.name}{row.region ? ` · ${row.region}` : ""}</option>)}
            </select>
          </label>
        </div>
        {extra.length > 0 ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {extra.map((row, index) => (
              <label key={row.key}>
                <span className={labelCls}>{row.label || row.key}</span>
                <input className={input} value={row.value} disabled={!editable}
                  onChange={(event) => {
                    const next = [...extra]; next[index] = { ...row, value: event.target.value };
                    setExtra(next); onEdited();
                  }} />
              </label>
            ))}
          </div>
        ) : null}
      </section>

      <section className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-extrabold text-[var(--text-primary)]">Contacts</h4>
          <span className="text-xs text-[var(--text-tertiary)]">Primary contact plus any additional people met.</span>
        </div>
        <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/5 p-3">
          <p className="mb-2 text-xs font-extrabold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">Primary contact</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className={labelCls}>Name</span>
              <input className={input} value={mapped.keyContact ?? ""} disabled={!editable}
                onChange={(event) => setField("keyContact", event.target.value)} />
            </label>
            <label>
              <span className={labelCls}>Designation</span>
              <input className={input} value={mapped.designation ?? ""} disabled={!editable}
                onChange={(event) => setField("designation", event.target.value)} />
            </label>
            <label>
              <span className={labelCls}>Phone</span>
              <input className={input} value={mapped.phone ?? ""} disabled={!editable}
                onChange={(event) => setField("phone", event.target.value)} />
            </label>
            <label>
              <span className={labelCls}>Email (optional)</span>
              <input className={input} value={mapped.email ?? ""} disabled={!editable}
                onChange={(event) => setField("email", event.target.value)} />
            </label>
          </div>
        </div>
        <div className="mt-3 space-y-3">
          {additionalContacts.map((contact, index) => (
            <div key={index} className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/50 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-extrabold uppercase tracking-wide text-[var(--text-tertiary)]">Additional contact {index + 1}</p>
                {editable ? (
                  <button type="button" className="inline-flex items-center gap-1 text-xs font-bold text-rose-600 hover:underline"
                    onClick={() => { setAdditionalContacts(additionalContacts.filter((_, i) => i !== index)); onEdited(); }}>
                    <Trash2 size={12} /> Remove
                  </button>
                ) : null}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label>
                  <span className={labelCls}>Name</span>
                  <input className={input} value={contact.name} disabled={!editable}
                    onChange={(event) => setContact(index, { name: event.target.value })} />
                </label>
                <label>
                  <span className={labelCls}>Designation</span>
                  <input className={input} value={contact.designation} disabled={!editable}
                    onChange={(event) => setContact(index, { designation: event.target.value })} />
                </label>
                <label>
                  <span className={labelCls}>Phones</span>
                  <input className={input} value={listText(contact.phones)} disabled={!editable}
                    onChange={(event) => setContact(index, { phones: splitList(event.target.value) })} />
                </label>
                <label>
                  <span className={labelCls}>Emails</span>
                  <input className={input} value={listText(contact.emails)} disabled={!editable}
                    onChange={(event) => setContact(index, { emails: splitList(event.target.value) })} />
                </label>
              </div>
            </div>
          ))}
          {editable && canAddContact ? (
            <button type="button" className={smallBtn}
              onClick={() => { setAdditionalContacts([...additionalContacts, { name: "", designation: "", phones: [], emails: [], primary: false }]); onEdited(); }}>
              <Plus size={13} /> Add additional contact
            </button>
          ) : null}
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4">
        <h4 className="mb-1 text-sm font-extrabold text-[var(--text-primary)]">Requirement, follow-up &amp; notes</h4>
        <p className="mb-3 text-xs text-[var(--text-tertiary)]">Requirement stays separate from Notes; a visit without a requirement needs a follow-up date.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="sm:col-span-2">
            <span className={labelCls}>Requirement</span>
            <textarea className={area} rows={3} value={mapped.requirement ?? ""} disabled={!editable}
              placeholder="Active requirement — leave blank when there is none"
              onChange={(event) => setField("requirement", event.target.value)} />
          </label>
          <label>
            <span className={labelCls}>Next follow-up date</span>
            <input type="date" className={input} value={mapped.nextFollowUpAt ?? ""} disabled={!editable}
              onChange={(event) => setField("nextFollowUpAt", event.target.value)} />
          </label>
          <label className="sm:col-span-2">
            <span className={labelCls}>Notes</span>
            <textarea className={area} rows={3} value={mapped.remarks ?? ""} disabled={!editable}
              placeholder="Visit notes (appended to Customer Master notes on merge)"
              onChange={(event) => setField("remarks", event.target.value)} />
          </label>
        </div>
      </section>

      {evidence.length > 0 ? (
        <section className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4">
          <div className="mb-2 flex items-center gap-2">
            <MapPin size={14} className="text-[var(--text-tertiary)]" />
            <h4 className="text-sm font-extrabold text-[var(--text-primary)]">Check-in / check-out evidence</h4>
            <span className="ml-auto rounded-full bg-zinc-500/10 px-2 py-0.5 text-[10px] font-bold text-[var(--text-tertiary)]">Read-only · immutable</span>
          </div>
          <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {evidence.map((row) => (
              <div key={row.key} className="rounded-lg bg-[var(--bg-input)]/60 px-3 py-2">
                <dt className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{row.label}</dt>
                <dd className="mt-0.5 break-words text-xs font-semibold text-[var(--text-primary)]">{row.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      <section className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h4 className="text-sm font-extrabold text-[var(--text-primary)]">Visit attachments</h4>
          <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-400">{attachments.length}</span>
          <span className="text-xs text-[var(--text-tertiary)]">Photos, visiting cards and files from the phone.</span>
        </div>
        {attachmentsLoading ? <p className="text-xs text-[var(--text-tertiary)]">Loading attachments…</p> : null}
        {!attachmentsLoading && attachments.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--border-card)] px-3 py-4 text-center text-xs text-[var(--text-tertiary)]">No attachments on this visit.</p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {attachments.map((att) => {
            const src = attachmentUrl(draftId, att.id);
            return (
              <div key={att.id} className="overflow-hidden rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/40">
                {isImage(att.mime) ? (
                  <a href={src} target="_blank" rel="noreferrer" className="block bg-black/5">
                    <img src={src} alt={att.name} className="h-36 w-full object-cover" loading="lazy" />
                  </a>
                ) : (
                  <a href={src} target="_blank" rel="noreferrer" className="flex h-36 flex-col items-center justify-center gap-2 bg-[var(--bg-input)] text-[var(--text-secondary)] hover:text-indigo-600">
                    {isPdf(att.mime) ? <FileText size={34} /> : <ImageIcon size={34} />}
                    <span className="px-3 text-center text-xs font-bold">{isPdf(att.mime) ? "Open PDF" : "Open file"}</span>
                  </a>
                )}
                <div className="space-y-1.5 p-2.5">
                  <p className="truncate text-xs font-bold text-[var(--text-primary)]" title={att.name}>{att.name}</p>
                  <p className="text-[11px] text-[var(--text-tertiary)]">{att.kind === "card" ? "Visiting card" : att.kind === "photo" ? "Photo" : "File"} · {sizeLabel(att.bytes)}</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <a href={src} target="_blank" rel="noreferrer" className={smallBtn}>Preview</a>
                    <a href={attachmentUrl(draftId, att.id, true)} className={smallBtn}><Download size={12} /> Download</a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

export function isEvidenceKey(key: string): boolean {
  return !!EVIDENCE_LABELS[key] || /^check(in|out)/i.test(key);
}

export function evidenceRows(draft: { extra: ExtraAnswer[] }): ExtraAnswer[] {
  const map = new Map<string, ExtraAnswer>();
  for (const row of draft.extra ?? []) {
    if (!row?.key) continue;
    if (isEvidenceKey(row.key)) {
      map.set(row.key, { ...row, label: EVIDENCE_LABELS[row.key] ?? row.label ?? row.key });
    }
  }
  return [...map.values()].sort((a, b) => {
    const ai = EVIDENCE_ORDER.indexOf(a.key); const bi = EVIDENCE_ORDER.indexOf(b.key);
    return (ai < 0 ? 99 : ai) - (bi < 0 ? 99 : bi);
  });
}

export function primaryFromMapped(mapped: Record<string, string>): ReportContact {
  return {
    name: mapped.keyContact ?? "", designation: mapped.designation ?? "",
    phones: splitList(mapped.phone), emails: splitList(mapped.email), primary: true,
  };
}

export function additionalFromDraft(contacts: ReportContact[] | undefined): ReportContact[] {
  return (contacts ?? []).filter((row, index) => !(row.primary ?? index === 0))
    .map((row) => ({
      name: row.name ?? "", designation: row.designation ?? "",
      phones: Array.isArray(row.phones) ? row.phones : [], emails: Array.isArray(row.emails) ? row.emails : [],
      primary: false,
    }));
}
